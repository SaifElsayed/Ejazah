// 002:T221 (the owner's decision 17 of 2026-12-16): the worker's beat, every 5 minutes, to the outside
// service that mails the owner when it stops coming (docs/RUNBOOK.md, «Alarms»). It goes through the
// queue, so it stops when Redis does, which `/ready` does not see.
//
// A call that fails writes one warn line of its reason and does not throw: the missing beat is the
// alarm, and a failed job would report the same outage twice. The address is a secret of its service,
// so it is in no line. Run twice, it calls twice and changes nothing of ours (R-API-14).
import { z } from 'zod';

import type { Logger } from '../platform/logging/logger.js';
import { defineJob, type Job } from './job.js';

/** The job's name. */
export const BEAT_HEARTBEAT = 'beat-heartbeat';

/** Every five minutes: the period the outside check is set to. */
export const EVERY_FIVE_MINUTES = '*/5 * * * *';

const BEAT_TIMEOUT_MS = 10_000;

export interface BeatHeartbeatDependencies {
  /** `WORKER_HEARTBEAT_URL`; unset, the job is not registered. */
  readonly url: string | undefined;
  readonly log: Pick<Logger, 'warn'>;
  /** The global `fetch` unless a spec sets one. */
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
}

/** The job, alone in its list, or no job without an address. */
export function beatHeartbeat({
  url,
  log,
  fetch: call = (input, init) => fetch(input, init),
  timeoutMs = BEAT_TIMEOUT_MS,
}: BeatHeartbeatDependencies): readonly Job[] {
  if (url === undefined) return [];
  return [
    defineJob({
      name: BEAT_HEARTBEAT,
      payload: z.object({}),
      schedule: EVERY_FIVE_MINUTES,
      run: async () => {
        const reason = await failureOf(url, call, timeoutMs);
        if (reason !== null) log.warn({ reason }, 'The worker’s beat did not arrive');
      },
    }),
  ];
}

/** Why one beat failed: the answer's status, or that none came; null when it arrived. */
async function failureOf(
  url: string,
  call: typeof fetch,
  timeoutMs: number,
): Promise<number | 'timeout' | 'unreachable' | null> {
  try {
    const response = await call(url, { method: 'GET', signal: AbortSignal.timeout(timeoutMs) });
    await response.body?.cancel();
    return response.ok ? null : response.status;
  } catch (error: unknown) {
    return error instanceof DOMException && error.name === 'TimeoutError'
      ? 'timeout'
      : 'unreachable';
  }
}
