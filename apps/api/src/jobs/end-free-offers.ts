// 006:T025 of specs/006-programme (B-FA; SRS DEC-115; FR-737; the conflict check's §2.5, §2.7; the
// owner's change to lane f's Q-f4 of 2026-12-01): the sweep, every minute, registered by `worker.ts`
// through `scheduleSweeps` (`queue.upsertJobScheduler` under its name, as every sweep is).
//
// ⚠️ Automatic. Each run ends every open free offer whose end date (`ends_at`, typed in its turn-on
// dialog) has passed by the database's clock, each in its own transaction under the track's
// `lockKey('free-assessment', …)` and the offer's row: `end_reason = 'end_date'`, no administrator,
// one info line of ids, and one `audit_logs` row `free_offer.ended_on_date` by the offer's
// `started_by`, who set the date: booking's `createFreeOfferEnds`, whose head holds the rules.
//
// Run twice, it leaves what one run leaves (R-API-14): an offer ends once, by the `ended_at IS NULL`
// guard read under its locks, with one audit row.
import { z } from 'zod';

import type { FreeOfferEnds } from '../modules/booking/index.js';
import { defineJob, type Job } from './job.js';

/** The job's name. */
export const END_FREE_OFFERS = 'end-free-offers';

/** Every minute (the conflict check's §2.5): an offer ends within a minute of its end date. */
export const EVERY_MINUTE = '* * * * *';

export function endFreeOffers({ ends }: { readonly ends: FreeOfferEnds }): Job {
  return defineJob({
    name: END_FREE_OFFERS,
    payload: z.object({}),
    schedule: EVERY_MINUTE,
    run: async () => {
      await ends.endDue();
    },
  });
}
