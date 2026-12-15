// 005:T036 (the owner's approval of 2026-12-15, option A, and the reviewer's conditions): the store a
// preview waits in. What it asks of Redis, over a scripted client; the rules it keeps, over the
// in-memory stand-in the preview's specs use. The same rules run over a real Redis in
// `tests/db-integrity/certificate-preview.spec.ts`.
import { describe, expect, it, vi } from 'vitest';

import { ColumnCipher } from '../crypto/encryption.js';
import { MemoryCertificatePreviews, previewRules } from './__fixtures__/certificate-previews.js';
import {
  PREVIEW_LIFE_MS,
  PREVIEW_POLL_MS,
  PREVIEW_WAIT_MS,
  PREVIEW_WAITING_MAX,
  type PreviewCommands,
  RedisCertificatePreviews,
} from './certificate-previews.js';

const OWNER = {
  teacherUserId: '0199d0a0-0000-7000-8000-0000000036a1',
  enrollmentId: '0199d0a0-0000-7000-8000-0000000036e1',
};
const CIPHER = new ColumnCipher(Buffer.alloc(32, 7).toString('base64'));
const NOW = 1_800_000_000_000;

function scripted(answers: Partial<Record<'eval' | 'get' | 'getBuffer' | 'exists', unknown>>) {
  const commands = {
    eval: vi.fn(async (..._sent: unknown[]) => answers.eval),
    get: vi.fn(async () => answers.get ?? null),
    getBuffer: vi.fn(async () => answers.getBuffer ?? null),
    exists: vi.fn(async () => answers.exists ?? 0),
    disconnect: vi.fn(),
  };
  return {
    commands,
    previews: new RedisCertificatePreviews(
      commands as unknown as PreviewCommands,
      CIPHER,
      () => NOW,
    ),
  };
}

describe('the preview’s four fixed numbers (R-MONEY-12)', () => {
  it('waits 10 s, lives 60 s, looks every 250 ms, eight reads at once', () => {
    expect([PREVIEW_WAIT_MS, PREVIEW_LIFE_MS, PREVIEW_POLL_MS, PREVIEW_WAITING_MAX]).toEqual([
      10_000, 60_000, 250, 8,
    ]);
  });
});

describe('RedisCertificatePreviews over a scripted client', () => {
  it('asks under the pair’s key, ending 60 s after it was made', async () => {
    const { commands, previews } = scripted({ eval: `t|2026-11-01|${String(NOW + 60_000)}` });
    expect(await previews.ask(OWNER, '2026-11-01')).toEqual({
      token: 't',
      completionDate: '2026-11-01',
      expiresAt: NOW + 60_000,
    });
    const [, , key, , , date, end] = commands.eval.mock.calls[0] ?? [];
    expect(key).toBe(`ijazah:certificate-preview:ask:${OWNER.teacherUserId}:${OWNER.enrollmentId}`);
    expect([date, end]).toEqual(['2026-11-01', NOW + 60_000]);
  });

  it('keeps the picture encrypted, bound to its ask, until the ask’s own end', async () => {
    const { commands, previews } = scripted({ eval: 1 });
    const ask = { token: 'tok', completionDate: '2026-11-01', expiresAt: NOW + 5 };
    const page = Buffer.from('a page with a name on it').toString('base64');
    expect(await previews.finish(ask, { kind: 'drawn', pages: [page] })).toBe(true);
    const [, , , , value, end] = commands.eval.mock.calls[0] ?? [];
    expect(end).toBe(NOW + 5);
    const held = value as Buffer;
    expect(held.includes(page)).toBe(false);
    expect(CIPHER.decrypt(held, 'certificate_previews.pages', 'tok')).toBe(JSON.stringify([page]));
    expect(() => CIPHER.decrypt(held, 'certificate_previews.pages', 'other')).toThrow();
    const reading = scripted({ getBuffer: held });
    expect(await reading.previews.outcomeOf(OWNER, ask)).toEqual({ kind: 'drawn', pages: [page] });
  });

  it('closes its client', () => {
    const { commands, previews } = scripted({});
    previews.close();
    expect(commands.disconnect).toHaveBeenCalledOnce();
  });
});

describe('the previews’ rules, in memory', () => {
  previewRules(async () => {
    let now = NOW;
    const previews = new MemoryCertificatePreviews(() => now);
    return {
      previews,
      held: async () => previews.held,
      pastTheEnd: async () => {
        now += PREVIEW_LIFE_MS;
      },
    };
  });
});
