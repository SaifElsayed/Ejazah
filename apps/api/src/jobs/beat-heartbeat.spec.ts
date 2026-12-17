// 002:T221 (the owner's decision 17 of 2026-12-16): the worker's beat. The outside service alarms when
// it stops coming, so a call that fails never throws, and its address is in no log line.
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { beatHeartbeat } from './beat-heartbeat.js';

const URL_OF_BEAT = 'https://beat.invalid/ping/0193d1b0-secret';

function beating(answer: (init: RequestInit | undefined) => Promise<Response>) {
  const calls: { url: string; method: string | undefined }[] = [];
  const lines: object[] = [];
  const [job, ...rest] = beatHeartbeat({
    url: URL_OF_BEAT,
    log: { warn: (fields: object) => void lines.push(fields) },
    fetch: async (url, init) => {
      calls.push({ url: String(url), method: init?.method });
      return answer(init);
    },
    timeoutMs: 20,
  });
  if (job === undefined || rest.length > 0) throw new Error('one job is expected');
  return { job, calls, lines };
}

describe('beat-heartbeat', () => {
  it('is registered only when its address is set', () => {
    const log = { warn: () => undefined };
    expect(beatHeartbeat({ url: undefined, log })).toEqual([]);
    expect(beatHeartbeat({ url: URL_OF_BEAT, log })).toMatchObject([
      { name: 'beat-heartbeat', schedule: '*/5 * * * *' },
    ]);
    // worker.ts hands it the configuration's key and spreads what it answers.
    expect(readFileSync(new URL('../worker.ts', import.meta.url), 'utf8')).toContain(
      '...beatHeartbeat({ url: config.WORKER_HEARTBEAT_URL, log }),',
    );
  });

  it('calls the address once a run, and says nothing when it answers', async () => {
    const { job, calls, lines } = beating(async () => new Response('OK'));
    await job.handle({});
    await job.handle({});
    expect(calls).toEqual([
      { url: URL_OF_BEAT, method: 'GET' },
      { url: URL_OF_BEAT, method: 'GET' },
    ]);
    expect(lines).toEqual([]);
  });

  it.each([
    ['an error answer', async () => new Response('', { status: 500 }), 500],
    [
      'no answer in time',
      (init: RequestInit | undefined) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
      'timeout',
    ],
    [
      'an address nothing answers at',
      () => Promise.reject(new TypeError(`fetch failed: ${URL_OF_BEAT}`)),
      'unreachable',
    ],
  ])(
    'writes one warn line of the reason alone and does not throw: %s',
    async (_name, answer, reason) => {
      const { job, lines } = beating(answer);
      await expect(job.handle({})).resolves.toBeUndefined();
      expect(lines).toEqual([{ reason }]);
    },
  );
});
