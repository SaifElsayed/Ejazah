// 006:T025 of specs/006-programme (B-FA; SRS DEC-115; FR-735 to FR-737, FR-759, FR-760; the
// conflict check's §2.5 to §2.7; the owner's Q-1 (a), Q-2 (c), Q-12 (a), Q-14 (a) of 2026-12-01):
// a track's free assessment offer, an administrator's, and its end at its end date.
//
// THE SWITCH (`freeOffers.start`, `.end`), on the administrator kind's transaction, keyed there
// (`runOn`, scopes `freeOffers.start` and `.end`). The typed word is the schema's (FR-736). Under
// `lockKey('free-assessment', <track>)` (kernel.md's `freeOffers` row), so two turn-ons, a turn-on
// and a turn-off, the end-date job and a free booking of the track never interleave, the track's
// open offer is read, then:
//   - a turn-on refuses `free_offer_open` while one is open, then `assessment_fee_unset` while the
//     track's fee is 0 (Q-12 (a)); otherwise it writes a new offer at the database's clock with the
//     period chosen in the dialog (Q-2 (c)), the optional end date (Q-1 (a), after the start, else
//     VALIDATION_FAILED `endsOn`; the offer ends at the end of that Cairo day, by
//     `packages/time`), and the count, the days and the daily cap then in force as
//     `started_with`, evidence only (plan-3 point 12). The partial unique (rule 88) stands behind
//     the key;
//   - a turn-off refuses `free_offer_not_open` with no open offer; otherwise it ends the offer
//     (`end_reason = 'admin'`, the administrator named) after locking its row.
// The stored outcome is the offer and the numbers in force, which the router writes into the call's
// audit entry (`free_offer.started` / `.ended`, the `admin` target as `payouts.listed` names its
// reader, the offer's id in `after`). Every refusal writes nothing (the kind rolls the call back)
// and logs one line of ids and its cause (FR-760).
//
// THE CORRECTION (`freeOffers.returnAllowance`, `.countAgain`; Q-14 (a)), keyed the same way. The
// programme read with no lock for its track (never changing), then the track's key and the
// programme's row (`lockRows(tx, 'programmes', …)`), read again: a programme that is no free
// assessment NOT_FOUND; a return of one already returned `already_returned`, a re-count of one
// counted `not_returned`. A return writes `admin_returned` (the owner's Q-f5 (b), migration
// `20261201012010_free_return_admin_returned`) with the database's instant (rule 89); the typed
// reason is the audit entry's. A re-count clears both.
//
// THE END DATE (`endDue`, run by the `end-free-offers` job every minute). The open offers whose
// `ends_at` has passed by the database's clock are read with no lock; each is ended in its own
// transaction under the track's key and the offer's row, read again (still open, still past), with
// `end_reason = 'end_date'` and no administrator (rule 88), one info line of ids (FR-737), and,
// on the same transaction, one `audit_logs` row `free_offer.ended_on_date` whose actor is the
// offer's `started_by`, the administrator who set the date (the owner's change to lane f's Q-f4,
// 2026-12-01: «مهو تاريخ النهاية ده اللي حاطه ادمن»), a distinct action so it never reads as an end
// by hand; its target the `admin` as the switch's, the offer's id and end in `after`. Run twice,
// the second run finds the offer ended and writes nothing (R-API-14).
import type { PackageTrack } from '@ijazah/contracts';
import type {
  FreeOfferItem,
  FreeOffersAllowanceInput,
  FreeOffersAllowanceOutput,
  FreeOffersEndInput,
  FreeOffersListInput,
  FreeOffersListOutput,
  FreeOffersStartInput,
} from '@ijazah/contracts/admin';
import { endOfLocalDay } from '@ijazah/time';
import { z } from 'zod';

import type { AuditWriter } from '../../platform/audit/audit-writer.js';
import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockKey, lockRows } from '../../platform/db/row-lock.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { Logger } from '../../platform/logging/logger.js';
import {
  freeAssessmentCount,
  freeAssessmentDailyCap,
  freeAssessmentEveryDays,
} from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { assessmentFeesOf } from '../catalog/index.js';
import {
  countFreeAgain,
  endOffer,
  type FreeOfferNumbers,
  type FreeOfferRow,
  type FreeProgrammeRow,
  freeProgrammeOf,
  insertOffer,
  type NewFreeOffer,
  type OfferEnd,
  offersDueToEnd,
  offersPage,
  openOfferOf,
  returnFree,
} from './free-offers.repository.js';
import { LIST_PAGE_SIZE_SETTING } from './enrollment-side.service.js';

/** The zone the free offer's and allowance's days are counted in (SRS DEC-115: Cairo days). */
export const FREE_ASSESSMENT_ZONE = 'Africa/Cairo';

/** The suffix of a track's free settings (SRS §3.14's rows of 2026-12-01). */
const TRACK_SUFFIX: Readonly<Record<PackageTrack, string>> = {
  recitation: 'recitation',
  ijazah_track: 'ijazah',
};

/** The track's count, days between two free assessments and daily cap, read live (plan-3 point 12). */
export async function freeNumbersOf(
  settings: SettingsReader,
  track: PackageTrack,
): Promise<FreeOfferNumbers> {
  const suffix = TRACK_SUFFIX[track];
  const [count, everyDays, dailyCap] = await Promise.all([
    settings.read(`free_assessment_count_${suffix}`, freeAssessmentCount),
    settings.read(`free_assessment_every_days_${suffix}`, freeAssessmentEveryDays),
    settings.read(`free_assessment_daily_cap_${suffix}`, freeAssessmentDailyCap),
  ]);
  return { count, everyDays, dailyCap };
}

/** The offer as the panel reads it. */
export function freeOfferItemOf(row: FreeOfferRow): FreeOfferItem {
  return {
    offerId: row.id,
    track: row.track,
    startedAt: row.startedAt.toISOString(),
    startedBy: row.startedBy,
    endsAt: row.endsAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    endedBy: row.endedBy,
    endReason: row.endReason,
    periodMode: row.periodMode,
    periodDays: row.periodDays,
    startedWith: row.startedWith,
    // B-FA lane x (Q-a2): the names, where the read carried them (the list's page).
    ...(row.startedByName === undefined ? {} : { startedByName: row.startedByName }),
    ...(row.endedByName === undefined ? {} : { endedByName: row.endedByName }),
  };
}

/** A `CONFLICT` with its cause as `details.cause`. */
function refused(cause: string): DomainError {
  return new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] });
}

/** What the offers' paths read and write; booking's rows unless a spec stands in. */
export interface FreeOfferStore {
  lockTrack(tx: Transaction, track: PackageTrack): Promise<void>;
  lockOffer(tx: Transaction, offerId: string): Promise<void>;
  lockProgramme(tx: Transaction, enrollmentId: string): Promise<void>;
  clock(tx: Transaction): Promise<Date>;
  openOfferOf(tx: Transaction, track: PackageTrack): Promise<FreeOfferRow | null>;
  insertOffer(tx: Transaction, offer: NewFreeOffer): Promise<FreeOfferRow>;
  endOffer(tx: Transaction, offerId: string, end: OfferEnd): Promise<boolean>;
  offersPage(
    tx: Transaction,
    cursor: string | undefined,
    size: number,
  ): Promise<readonly FreeOfferRow[]>;
  offersDueToEnd(
    tx: Transaction,
    at: Date,
  ): Promise<readonly { readonly id: string; readonly track: PackageTrack }[]>;
  freeProgrammeOf(tx: Transaction, enrollmentId: string): Promise<FreeProgrammeRow | null>;
  returnFree(tx: Transaction, enrollmentId: string, at: Date): Promise<boolean>;
  countFreeAgain(tx: Transaction, enrollmentId: string): Promise<boolean>;
}

export const freeOfferStore: FreeOfferStore = {
  lockTrack: (tx, track) => lockKey(tx, 'free-assessment', track),
  lockOffer: (tx, offerId) => lockRows(tx, 'free_assessment_offers', [offerId]),
  lockProgramme: (tx, enrollmentId) => lockRows(tx, 'programmes', [enrollmentId]),
  clock: clockTimestamp,
  openOfferOf,
  insertOffer,
  endOffer,
  offersPage,
  offersDueToEnd,
  freeProgrammeOf,
  // Q-f5 (b): an administrator's hand return has its own value.
  returnFree: (tx, enrollmentId, at) => returnFree(tx, enrollmentId, at, 'admin_returned'),
  countFreeAgain,
};

/** A switch's stored outcome: the offer, and the numbers in force for the audit entry. */
export interface FreeOfferSwitched {
  readonly offer: FreeOfferItem;
  readonly inForce: FreeOfferNumbers;
}

/** A correction's stored outcome: the answer, and the columns before and after for the audit entry. */
export interface FreeAllowanceCorrected {
  readonly answer: FreeOffersAllowanceOutput;
  readonly before: {
    readonly freeReturnedAt: string | null;
    readonly freeReturnReason: string | null;
  };
  readonly after: {
    readonly freeReturnedAt: string | null;
    readonly freeReturnReason: string | null;
  };
}

type Keyed<T> = Promise<{ readonly outcome: T; readonly replayed: boolean }>;

/** The administrators' `freeOffers` services, each on the kind's transaction. */
export interface FreeOfferAdmin {
  list(tx: Transaction, input: FreeOffersListInput): Promise<FreeOffersListOutput>;
  start(tx: Transaction, adminId: string, input: FreeOffersStartInput): Keyed<FreeOfferSwitched>;
  end(tx: Transaction, adminId: string, input: FreeOffersEndInput): Keyed<FreeOfferSwitched>;
  returnAllowance(
    tx: Transaction,
    adminId: string,
    input: FreeOffersAllowanceInput,
  ): Keyed<FreeAllowanceCorrected>;
  countAgain(
    tx: Transaction,
    adminId: string,
    input: FreeOffersAllowanceInput,
  ): Keyed<FreeAllowanceCorrected>;
}

export interface FreeOfferDependencies {
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'runOn'>;
  readonly settings: SettingsReader;
  readonly log: Pick<Logger, 'info'>;
  readonly store?: FreeOfferStore;
}

const pageSize = z.int().positive();

/** The administrators' `freeOffers` services (this file's head). */
export function createFreeOfferAdmin({
  idempotency,
  settings,
  log,
  store = freeOfferStore,
}: FreeOfferDependencies): FreeOfferAdmin {
  const refuse = (fields: Record<string, unknown>, cause: string): never => {
    log.info({ ...fields, cause }, 'A free offer action was refused');
    throw refused(cause);
  };

  const startLocked = async (
    tx: Transaction,
    adminId: string,
    input: Omit<FreeOffersStartInput, 'idempotencyKey'>,
  ): Promise<FreeOfferSwitched> => {
    const { track, period } = input;
    await store.lockTrack(tx, track);
    const open = await store.openOfferOf(tx, track);
    if (open !== null) refuse({ adminId, track, offerId: open.id }, 'free_offer_open');
    if ((await assessmentFeesOf(settings, track)) === null) {
      refuse({ adminId, track }, 'assessment_fee_unset');
    }
    const at = await store.clock(tx);
    const endsAt =
      input.endsOn === undefined
        ? null
        : new Date(endOfLocalDay(input.endsOn, FREE_ASSESSMENT_ZONE));
    if (endsAt !== null && endsAt.getTime() <= at.getTime()) {
      throw new DomainError('VALIDATION_FAILED', undefined, {
        details: [{ path: 'endsOn', code: 'not_after_start' }],
      });
    }
    const inForce = await freeNumbersOf(settings, track);
    const offer = await store.insertOffer(tx, {
      track,
      startedAt: at,
      startedBy: adminId,
      endsAt,
      periodMode: period.mode,
      periodDays: period.mode === 'none' ? null : period.days,
      startedWith: inForce,
    });
    log.info({ adminId, track, offerId: offer.id }, 'A free offer was turned on');
    return { offer: freeOfferItemOf(offer), inForce };
  };

  const endLocked = async (
    tx: Transaction,
    adminId: string,
    track: PackageTrack,
  ): Promise<FreeOfferSwitched> => {
    await store.lockTrack(tx, track);
    const open = await store.openOfferOf(tx, track);
    if (open === null) return refuse({ adminId, track }, 'free_offer_not_open');
    await store.lockOffer(tx, open.id);
    const at = await store.clock(tx);
    if (!(await store.endOffer(tx, open.id, { reason: 'admin', by: adminId, at }))) {
      throw new Error(`Free offer ${open.id} was open under the track's key and did not end`);
    }
    const inForce = await freeNumbersOf(settings, track);
    log.info({ adminId, track, offerId: open.id }, 'A free offer was turned off');
    return {
      offer: freeOfferItemOf({
        ...open,
        endedAt: at,
        endedBy: adminId,
        endReason: 'admin',
      }),
      inForce,
    };
  };

  const correct = async (
    tx: Transaction,
    adminId: string,
    enrollmentId: string,
    direction: 'return' | 'count',
  ): Promise<FreeAllowanceCorrected> => {
    const first = await store.freeProgrammeOf(tx, enrollmentId);
    if (first === null || first.assessmentKind !== 'free') throw new DomainError('NOT_FOUND');
    await store.lockTrack(tx, first.track);
    await store.lockProgramme(tx, enrollmentId);
    const row = await store.freeProgrammeOf(tx, enrollmentId);
    if (row === null || row.assessmentKind !== 'free') throw new DomainError('NOT_FOUND');
    const before = {
      freeReturnedAt: row.freeReturnedAt?.toISOString() ?? null,
      freeReturnReason: row.freeReturnReason,
    };
    const fields = { adminId, enrollmentId, offerId: row.freeOfferId };
    if (direction === 'return') {
      if (row.freeReturnedAt !== null) refuse(fields, 'already_returned');
      const at = await store.clock(tx);
      if (!(await store.returnFree(tx, enrollmentId, at))) {
        throw new Error(
          `Free assessment ${enrollmentId} was counted under its lock and not returned`,
        );
      }
      log.info({ ...fields, action: 'returned' }, 'A free assessment was corrected');
      const after = { freeReturnedAt: at.toISOString(), freeReturnReason: 'admin_returned' };
      return { answer: { returnedAt: after.freeReturnedAt }, before, after };
    }
    if (row.freeReturnedAt === null) refuse(fields, 'not_returned');
    if (!(await store.countFreeAgain(tx, enrollmentId))) {
      throw new Error(
        `Free assessment ${enrollmentId} was returned under its lock and not counted`,
      );
    }
    log.info({ ...fields, action: 'counted_again' }, 'A free assessment was corrected');
    return {
      answer: { returnedAt: null },
      before,
      after: { freeReturnedAt: null, freeReturnReason: null },
    };
  };

  return {
    list: async (tx, { cursor }) => {
      const size = await settings.read(LIST_PAGE_SIZE_SETTING, pageSize);
      const rows = await store.offersPage(tx, cursor, size);
      const page = rows.slice(0, size);
      const last = page.at(-1);
      return {
        items: page.map(freeOfferItemOf),
        ...(rows.length > size && last !== undefined ? { nextCursor: last.id } : {}),
      };
    },
    start: (tx, adminId, { idempotencyKey, ...input }) =>
      idempotency.runOn<FreeOfferSwitched & Record<string, never>>(
        tx,
        { scope: 'freeOffers.start', key: idempotencyKey, actorId: adminId, input },
        async (keyed) => (await startLocked(keyed, adminId, input)) as never,
      ),
    end: (tx, adminId, { idempotencyKey, ...input }) =>
      idempotency.runOn<FreeOfferSwitched & Record<string, never>>(
        tx,
        { scope: 'freeOffers.end', key: idempotencyKey, actorId: adminId, input },
        async (keyed) => (await endLocked(keyed, adminId, input.track)) as never,
      ),
    returnAllowance: (tx, adminId, { idempotencyKey, ...input }) =>
      idempotency.runOn<FreeAllowanceCorrected & Record<string, never>>(
        tx,
        { scope: 'freeOffers.returnAllowance', key: idempotencyKey, actorId: adminId, input },
        async (keyed) => (await correct(keyed, adminId, input.enrollmentId, 'return')) as never,
      ),
    countAgain: (tx, adminId, { idempotencyKey, ...input }) =>
      idempotency.runOn<FreeAllowanceCorrected & Record<string, never>>(
        tx,
        { scope: 'freeOffers.countAgain', key: idempotencyKey, actorId: adminId, input },
        async (keyed) => (await correct(keyed, adminId, input.enrollmentId, 'count')) as never,
      ),
  };
}

/** The end date's step, run by `end-free-offers` (this file's head). */
export interface FreeOfferEnds {
  /** Ends every open offer whose end date has passed; how many it ended. */
  endDue(): Promise<number>;
}

export function createFreeOfferEnds({
  transactions,
  audit,
  log,
  store = freeOfferStore,
}: {
  readonly transactions: Transactions;
  /** The admin module's writer, bound by `worker.ts` (Q-f4 as the owner changed it). */
  readonly audit: AuditWriter;
  readonly log: Pick<Logger, 'info'>;
  readonly store?: FreeOfferStore;
}): FreeOfferEnds {
  const endOne = (offerId: string, track: PackageTrack): Promise<boolean> =>
    transactions.run(async (tx) => {
      await store.lockTrack(tx, track);
      await store.lockOffer(tx, offerId);
      const at = await store.clock(tx);
      const open = await store.openOfferOf(tx, track);
      if (open?.id !== offerId || open.endsAt === null || open.endsAt.getTime() > at.getTime()) {
        return false;
      }
      if (!(await store.endOffer(tx, offerId, { reason: 'end_date', at }))) return false;
      await audit.write(tx, {
        adminId: open.startedBy,
        action: 'free_offer.ended_on_date',
        targetType: 'admin',
        targetId: open.startedBy,
        after: {
          offerId,
          track,
          endsAt: open.endsAt.toISOString(),
          endedAt: at.toISOString(),
          endReason: 'end_date',
        },
      });
      log.info(
        { offerId, track, endsAt: open.endsAt.toISOString(), action: 'free_offer_ended_by_date' },
        'A free offer ended at its end date',
      );
      return true;
    });

  return {
    endDue: async () => {
      // Bounded by rule 88: at most one open offer per track, so at most two are read.
      const due = await transactions.run(async (tx) =>
        store.offersDueToEnd(tx, await store.clock(tx)),
      );
      // One transaction per offer, one at a time.
      let ended = 0;
      for (const { id, track } of due) {
        if (await endOne(id, track)) ended += 1;
      }
      return ended;
    },
  };
}
