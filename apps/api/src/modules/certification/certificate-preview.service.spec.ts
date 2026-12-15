// 005:T036 (the owner's approval of 2026-12-15; the reviewer's conditions): the read that waits for
// the preview's picture, over the in-memory store and a stand-in worker. What it must never do: hold a
// transaction while it waits, show another date's picture or an old name, outlast its time or the
// phone, or turn a failure into an error that stops the send.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import { MemoryCertificatePreviews } from '../../platform/redis/__fixtures__/certificate-previews.js';
import {
  type CertificatePreviews,
  PREVIEW_WAIT_MS,
  PREVIEW_WAITING_MAX,
  type PreviewOwner,
} from '../../platform/redis/certificate-previews.js';
import { CertificatePreviewService } from './certificate-preview.service.js';

const TEACHER = '0199d0a0-0000-7000-8000-0000000036a1';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000036e1';
const INPUT = { enrollmentId: ENROLLMENT, completionDate: '2026-11-01' };
const OWNER = { teacherUserId: TEACHER, enrollmentId: ENROLLMENT };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** The world: a worker that draws `name` at once, unless `worker` says otherwise. */
function world(
  options: {
    readonly worker?: 'draws' | 'down' | 'fails' | 'slow';
    readonly previews?: CertificatePreviews;
    readonly enqueue?: (owner: PreviewOwner) => Promise<void>;
  } = {},
) {
  const memory = new MemoryCertificatePreviews(() => Date.now());
  const previews = options.previews ?? memory;
  const steps: string[] = [];
  const lines: { fields: Record<string, unknown>; message: string }[] = [];
  const state = {
    name: 'يوسف',
    drawings: 0,
    open: 0,
    refusal: undefined as DomainError | undefined,
  };
  const push = (fields: Record<string, unknown>, message: string) =>
    void lines.push({ fields, message });
  const draw = async (owner: PreviewOwner): Promise<void> => {
    const ask = await memory.pending(owner);
    if (ask === null) return;
    state.drawings += 1;
    const page = Buffer.from(`${state.name} ${ask.completionDate}`).toString('base64');
    await memory.finish(
      ask,
      options.worker === 'fails' ? { kind: 'failed' } : { kind: 'drawn', pages: [page] },
    );
  };
  const service = new CertificatePreviewService({
    requests: {
      checkPreview: async () => {
        state.open += 1;
        steps.push('checks open');
        // Longer than an ask and an add take, so a read that did not wait for it would be seen.
        for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
        state.open -= 1;
        steps.push('checks closed');
        if (state.refusal !== undefined) throw state.refusal;
      },
    },
    previews,
    queue: {
      enqueue:
        options.enqueue ??
        (async (owner) => {
          steps.push(`queued, ${String(state.open)} open`);
          if (options.worker === 'down') return;
          if (options.worker === 'slow') setTimeout(() => void draw(owner), 1_000);
          else await draw(owner);
        }),
    },
    log: { info: push, warn: push },
  });
  return { memory, steps, lines, state, service };
}

const read = (value: { pages: readonly string[] | null }): string[] | null =>
  value.pages?.map((page) => Buffer.from(page, 'base64').toString()) ?? null;

describe('CertificatePreviewService.image (T036)', () => {
  it('answers the picture once drawn, and leaves nothing behind', async () => {
    const { service, memory, lines } = world();
    const answer = service.image(TEACHER, INPUT, undefined);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read(await answer)).toEqual(['يوسف 2026-11-01']);
    expect(memory.held).toBe(0);
    expect(lines).toEqual([]);
  });

  it('closes the checks’ transaction before it queues or waits', async () => {
    const { service, steps } = world();
    const answer = service.image(TEACHER, INPUT, undefined);
    await vi.advanceTimersByTimeAsync(1_000);
    await answer;
    expect(steps.slice(0, 3)).toEqual(['checks open', 'checks closed', 'queued, 0 open']);
  });

  it('raises the checks’ refusal and asks for nothing', async () => {
    const { service, state, steps, memory } = world();
    state.refusal = new DomainError('CONFLICT');
    await expect(service.image(TEACHER, INPUT, undefined)).rejects.toBe(state.refusal);
    expect(steps).toEqual(['checks open', 'checks closed']);
    expect(memory.held).toBe(0);
  });

  it('answers no picture after 10 s with the worker down, and leaves the job nothing to draw', async () => {
    const { service, memory, lines } = world({ worker: 'down' });
    let settled = false;
    const answer = service.image(TEACHER, INPUT, undefined).finally(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(PREVIEW_WAIT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await answer).toEqual({ pages: null });
    expect(await memory.pending(OWNER)).toBeNull();
    expect(memory.held).toBe(0);
    expect(lines).toEqual([
      { fields: { ...OWNER, reason: 'timeout' }, message: 'A certificate preview was not drawn' },
    ]);
  });

  it('answers no picture at once when the drawing failed', async () => {
    const { service, lines, memory } = world({ worker: 'fails' });
    const answer = service.image(TEACHER, INPUT, undefined);
    await vi.advanceTimersByTimeAsync(500);
    expect(await answer).toEqual({ pages: null });
    expect(lines.map(({ fields }) => fields['reason'])).toEqual(['not_drawn']);
    expect(memory.held).toBe(0);
  });

  it('draws once for two taps of one date', async () => {
    const { service, state } = world({ worker: 'slow' });
    const answers = Promise.all([
      service.image(TEACHER, INPUT, undefined),
      service.image(TEACHER, INPUT, undefined),
    ]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect((await answers).map(read)).toEqual([['يوسف 2026-11-01'], ['يوسف 2026-11-01']]);
    expect(state.drawings).toBe(1);
  });

  it('never answers a changed date with the earlier picture', async () => {
    const { service, lines } = world({ worker: 'slow' });
    const first = service.image(TEACHER, INPUT, undefined);
    await vi.advanceTimersByTimeAsync(100);
    const second = service.image(TEACHER, { ...INPUT, completionDate: '2026-11-02' }, undefined);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(read(await second)).toEqual(['يوسف 2026-11-02']);
    expect(await first).toEqual({ pages: null });
    expect(lines.map(({ fields }) => fields['reason'])).toEqual(['replaced']);
  });

  it('shows the student’s new name on the next look', async () => {
    const { service, state } = world();
    const first = service.image(TEACHER, INPUT, undefined);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read(await first)).toEqual(['يوسف 2026-11-01']);
    state.name = 'يوسف بن خالد';
    const second = service.image(TEACHER, INPUT, undefined);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read(await second)).toEqual(['يوسف بن خالد 2026-11-01']);
  });

  it('stops waiting when the phone leaves', async () => {
    const { service, memory, lines } = world({ worker: 'down' });
    const phone = new AbortController();
    const answer = service.image(TEACHER, INPUT, phone.signal);
    await vi.advanceTimersByTimeAsync(400);
    phone.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(await answer).toEqual({ pages: null });
    expect(memory.held).toBe(0);
    expect(lines.map(({ fields }) => fields['reason'])).toEqual(['reader_left']);
  });

  it('answers the ninth read at once with no picture and one line, then admits again', async () => {
    const { service, lines, steps } = world({ worker: 'down' });
    const waiting = Array.from({ length: PREVIEW_WAITING_MAX }, (_, index) =>
      service.image(TEACHER, { ...INPUT, enrollmentId: `e${String(index)}` }, undefined),
    );
    await vi.advanceTimersByTimeAsync(0);
    const queued = steps.length;
    expect(await service.image(TEACHER, INPUT, undefined)).toEqual({ pages: null });
    expect(lines).toEqual([
      {
        fields: { ...OWNER, reason: 'too_many_waiting' },
        message: 'A certificate preview was not drawn',
      },
    ]);
    // Its checks ran; nothing was queued for it.
    expect(steps.slice(queued)).toEqual(['checks open', 'checks closed']);
    await vi.advanceTimersByTimeAsync(PREVIEW_WAIT_MS);
    await Promise.all(waiting);
    const after = service.image(TEACHER, INPUT, undefined);
    await vi.advanceTimersByTimeAsync(PREVIEW_WAIT_MS);
    await after;
    expect(lines.at(-1)?.fields['reason']).toBe('timeout');
  });

  it.each([
    ['Redis refuses', { ask: () => Promise.reject(new Error('down')) }, 'unreachable', 0],
    ['Redis hangs', { ask: () => new Promise<never>(() => undefined) }, 'timeout', PREVIEW_WAIT_MS],
  ])('answers no picture and no error when %s', async (_case, broken, reason, after) => {
    const { service, lines } = world({ previews: broken as unknown as CertificatePreviews });
    const answer = service.image(TEACHER, INPUT, undefined);
    await vi.advanceTimersByTimeAsync(after);
    expect(await answer).toEqual({ pages: null });
    expect(lines.map(({ fields }) => fields['reason'])).toEqual([reason]);
  });

  it.each([
    ['refuses', () => Promise.reject(new Error('down')), 'unreachable', 0],
    ['hangs', () => new Promise<void>(() => undefined), 'timeout', PREVIEW_WAIT_MS],
  ])(
    'answers no picture and leaves nothing when the queue %s',
    async (_case, enqueue, reason, after) => {
      const { service, lines, memory } = world({ enqueue });
      const answer = service.image(TEACHER, INPUT, undefined);
      await vi.advanceTimersByTimeAsync(after);
      expect(await answer).toEqual({ pages: null });
      expect(lines.map(({ fields }) => fields['reason'])).toEqual([reason]);
      expect(memory.held).toBe(0);
    },
  );
});
