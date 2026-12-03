// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-125; owner-decisions §C3 24): the sweep,
// every minute, registered by `worker.ts` through `scheduleSweeps` (`queue.upsertJobScheduler` under
// its name, as every sweep is).
//
// ⚠️ Automatic. Each run steps every open time request once, each in its own transaction under
// kernel.md's T041 locks (booking's `createTimeRequests().sweep`, whose head holds the rules):
//   - an unanswered request is closed `expired` at the end of its window, and its proposed time is
//     freed (`time_request_answer_hours` after the send, 48 by default);
//   - while a `teacher_suspended` or `student_suspended` case is open on the enrollment, the window is
//     paused; on the restore it restarts in full;
//   - a request whose enrollment is no longer a subscription (ended for any reason, a final ban
//     after its restore window included) or whose proposed time the teacher deactivated is closed as
//     refused, its time freed.
// One info line of ids and the reason per request it changes; no amount, no push (v1.0: the
// phone's in-app mark).
//
// Run twice, it leaves what one run leaves (R-API-14): every write is guarded by `state = 'open'`
// (and the pause by `paused_at IS NULL`), read under the request's lock.
import { z } from 'zod';

import type { TimeRequestSweep } from '../modules/booking/index.js';
import { defineJob, type Job } from './job.js';

/** The job's name. */
export const EXPIRE_TIME_REQUESTS = 'expire-time-requests';

/** Every minute: a request expires within a minute of its window's end. */
export const EVERY_MINUTE = '* * * * *';

/** The sweep's page: open requests are few (one per enrollment at most). */
export const TIME_REQUEST_PAGE_SIZE = 100;

export function expireTimeRequests({
  requests,
}: {
  readonly requests: Pick<TimeRequestSweep, 'sweep'>;
}): Job {
  return defineJob({
    name: EXPIRE_TIME_REQUESTS,
    payload: z.object({}),
    schedule: EVERY_MINUTE,
    run: async () => {
      await requests.sweep(TIME_REQUEST_PAGE_SIZE);
    },
  });
}
