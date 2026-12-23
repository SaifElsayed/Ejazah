// 003:T105 (ADR 0025 D2, SRS DEC-81; the notes under T105): what the releases of a teacher's share
// are computed from, gathered for some enrollments in one read of each owner, and the due sweep that
// writes them. The rules are `share-release.rules.ts`'s, the amounts `packages/money`'s.
//
// THE OWNERS (R-API-6): the orders (006:T011: every paid one, with its kind) and the written
// releases are payments' own; the enrollment's parties, track, status and count, and (006:T011) its
// cancellation reason and programme, are booking's (`enrollmentsAmong`); its sessions' outcomes sessions'
// (`sessionsOfEnrollments`, a disputed one by its frozen outcome); its compensation cases and its
// open matters moderation's (`compensationCasesAmong`, `enrollmentsWithOpenMatterAmong`; 003:T125: the
// records of the suspension cases an `admin_ended` end may have covered, `caseRecordOf`). Each read
// is bounded by the enrollments asked and takes no lock: a release is a record an administrator acts
// on by hand, and its once-only write is the database's unique (rule 62), not a lock.
//
// THE SWEEP. A page of the paid orders with a share at a time, in id order, each page's enrollments
// judged on one transaction, then each enrollment's due releases written on a transaction of its own
// (`INSERT … ON CONFLICT DO NOTHING`), its failure caught and reported on its own, so one bad row
// never stops the run. One info line per release written: its ids and its milestone, never an amount
// a name or a text. Run twice, or by two workers at once, it leaves one row per enrollment and
// milestone (R-API-14). A programme's enrollment, met on each page that holds one of its orders, is
// judged again there and writes nothing more (006:T011).
import type { Piasters } from '@ijazah/money';

import type { EnrollmentSessionRow } from '../sessions/index.js';
import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { READ_PAGE_SIZE } from '../../platform/db/read-page.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { reportError } from '../../platform/errors/reporting.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { enrollmentsAmong, laterMonthsWithTeacherAmong } from '../booking/index.js';
import { additionOf, offerQuotesOf, type Quote } from '../pricing/index.js';
import {
  type CaseRecord,
  caseRecordOf,
  compensationCasesAmong,
  type EnrollmentCase,
  enrollmentsWithOpenMatterAmong,
} from '../moderation/index.js';
import {
  DISPUTE_WINDOW_SETTING,
  disputeWindowHours,
  makeupOriginsAmong,
  sessionsOfEnrollments,
} from '../sessions/index.js';
import {
  type DueRelease,
  insertDueReleases,
  lockForExcuse,
  offersPaidAmong,
  type ReleaseRow,
  releasesOf,
  type ShareOrderRow,
  shareOrdersAfter,
  shareOrdersOf,
  unmarkedReleasesAfter,
} from './share-release.repository.js';
import {
  asksRenewal,
  type PlannedRelease,
  plannedReleases,
  programmeRowMissing,
  type ReleaseEnrollment,
  type ReleaseFacts,
  type ReleaseSession,
  type RenewalPaid,
  SUSPENSION_COVERING_END,
  withheldBy,
} from './share-release.rules.js';

/** What the releases are computed from, each read on the caller's transaction; faked in a spec. */
export interface ReleaseReads {
  /** 006:T011: each enrollment's paid orders with a share, oldest first. */
  shareOrdersOf(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly ShareOrderRow[]>>;
  releasesOf(tx: Transaction, enrollmentIds: readonly string[]): Promise<readonly ReleaseRow[]>;
  /**
   * Booking's: each enrollment's parties, track, status and count, and (006:T011) its cancellation
   * reason and programme; an unknown one absent.
   */
  enrollmentsAmong(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, ReleaseEnrollment>>;
  /** Sessions': each enrollment's sessions by sequence number. */
  sessionsAmong(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly EnrollmentSessionRow[]>>;
  /** Moderation's: each enrollment's compensation cases, newest first. */
  casesAmong(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly EnrollmentCase[]>>;
  /** Moderation's: the enrollments with an open dispute, case or complaint. */
  openMattersAmong(tx: Transaction, enrollmentIds: readonly string[]): Promise<ReadonlySet<string>>;
  /** Sessions': each make-up's id to the id of the session it makes up (Q-B1-4 (a)). */
  makeupsAmong(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>>;
  /**
   * 003:T149 as amended: of the recitation months asked, those whose student went on with the same
   * teacher, each with when the next month was paid; asked only where it decides an amount
   * (`asksRenewal`).
   */
  renewedAmong(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, RenewalPaid>>;
  /** 003:T125: moderation's, a case by its id, any kind, or null (the covered suspension). */
  caseRecordOf(tx: Transaction, caseId: string): Promise<CaseRecord | null>;
  /** 006:T062: pricing's, each enrollment's offer as frozen; asked only where the platform adds. */
  offerQuotesOf(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, Quote>>;
}

/** 006:T012: sessions' `PAUSED_CASE_REASON` (`teacher-suspension.service.ts`). */
const PAUSED_CASE_REASON = 'teacher_suspended';
/** 006:T012: sessions' `ENDED_MEANWHILE_NOTE`, the note an end closes a paused case with. */
const ENDED_MEANWHILE_NOTE = 'ended_meanwhile';

/**
 * 006:T012, 003:T125 (T012 as amended): of the enrollments whose cases (newest first) hold an
 * `admin_ended` end, those whose `teacher_suspended` case that end closed `ended_meanwhile` (a
 * reinstatement's note is `reinstated`; an enrollment ends once, so the end that closed it is this
 * one). Moderation's record of each such suspension case, at once, bounded by those enrollments'
 * cases; none read for an enrollment with no such end. The case's amount and the release read it alike.
 */
export async function suspensionsCoveredAmong(
  tx: Transaction,
  cases: ReadonlyMap<string, readonly EnrollmentCase[]>,
  recordOf: (tx: Transaction, caseId: string) => Promise<CaseRecord | null>,
): Promise<ReadonlySet<string>> {
  const suspensions = [...cases].flatMap(([enrollmentId, own]) =>
    own.some(({ reason }) => reason === SUSPENSION_COVERING_END)
      ? own
          .filter(({ reason }) => reason === PAUSED_CASE_REASON)
          .map(({ caseId }) => ({ enrollmentId, caseId }))
      : [],
  );
  const records = await Promise.all(suspensions.map(({ caseId }) => recordOf(tx, caseId)));
  return new Set(
    suspensions
      .filter((_, index) => records[index]?.resolutionNotes === ENDED_MEANWHILE_NOTE)
      .map(({ enrollmentId }) => enrollmentId),
  );
}

/**
 * Booking's enrollments through its public entry, in one read (Q-B1-6 (a)), each with its
 * cancellation reason and its programme (006:T011, R-512).
 */
async function enrollmentsThroughBooking(
  tx: Transaction,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, ReleaseEnrollment>> {
  const rows = await enrollmentsAmong(tx, [...new Set(enrollmentIds)]);
  return new Map(
    rows.map(
      (row) =>
        [
          row.id,
          {
            enrollmentId: row.id,
            teacherUserId: row.teacherUserId,
            studentUserId: row.studentUserId,
            track: row.snapshotTrack,
            status: row.status,
            sessionCount: row.snapshotSessionCount,
            cancellationReason: row.cancellationReason,
            programme: row.programme,
          },
        ] as const,
    ),
  );
}

/**
 * 003:T149 as amended (SRS DEC-182): of the recitation months, each one the student went on from with
 * the same teacher (booking's `laterMonthsWithTeacherAmong`), with when the first of the later months
 * was paid (`offersPaidAmong`), and since when one is paid that the confirm step has not settled yet.
 */
async function renewalsPaidAmong(
  tx: Transaction,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, RenewalPaid>> {
  const later = await laterMonthsWithTeacherAmong(tx, enrollmentIds);
  const paid = await offersPaidAmong(tx, [...new Set([...later.values()].flat())]);
  const firstOf = (months: readonly string[], settled: boolean): Date | undefined =>
    paid
      .filter((one) => one.settled === settled && months.includes(one.enrollmentId))
      .map(({ paidAt }) => paidAt)
      .toSorted((a, b) => a.getTime() - b.getTime())[0];
  return new Map(
    [...later].map(([enrollmentId, months]) => {
      const renewedAt = firstOf(months, true);
      const renewalUnsettledAt = firstOf(months, false);
      return [
        enrollmentId,
        {
          ...(renewedAt === undefined ? {} : { renewedAt }),
          ...(renewalUnsettledAt === undefined ? {} : { renewalUnsettledAt }),
        },
      ] as const;
    }),
  );
}

/** The reads over payments' own queries and the owners' entries (R-API-6). */
export const releaseReads: ReleaseReads = {
  shareOrdersOf,
  releasesOf,
  enrollmentsAmong: enrollmentsThroughBooking,
  sessionsAmong: sessionsOfEnrollments,
  casesAmong: compensationCasesAmong,
  openMattersAmong: enrollmentsWithOpenMatterAmong,
  makeupsAmong: makeupOriginsAmong,
  renewedAmong: renewalsPaidAmong,
  caseRecordOf,
  offerQuotesOf,
};

/** 006:T062: the orders of an offer, whose rate its half is at. */
const OFFER_KINDS: ReadonlySet<ShareOrderRow['kind']> = new Set(['rest_in_full', 'instalment']);

/**
 * 006:T062 (FR-814): the platform's addition on each enrollment's whole offer, at the rate its orders
 * keep, its half's base; absent where no order has an addition.
 */
async function offerAdditionsAmong(
  tx: Transaction,
  orders: ReadonlyMap<string, readonly ShareOrderRow[]>,
  reads: Pick<ReleaseReads, 'offerQuotesOf'>,
): Promise<ReadonlyMap<string, Piasters>> {
  const added = new Map(
    [...orders].flatMap(([enrollmentId, own]) => {
      const one = own.find(
        ({ kind, topup_piasters }) => OFFER_KINDS.has(kind) && topup_piasters > 0,
      );
      return one === undefined ? [] : [[enrollmentId, one.sharePercent] as const];
    }),
  );
  if (added.size === 0) return new Map();
  const quotes = await reads.offerQuotesOf(tx, [...added.keys()]);
  return new Map(
    [...quotes].map(([enrollmentId, quote]) => [
      enrollmentId,
      additionOf(quote, added.get(enrollmentId) ?? 0),
    ]),
  );
}

/**
 * The enrollment's sessions as the rules read them: a disputed one by its frozen outcome, as
 * `progress.ts` counts it, and a make-up with the sequence number of the original it makes up,
 * followed through a chain of make-ups (Q-B1-4 (a)); bounded by the enrollment's sessions.
 */
export function releaseSessionsOf(
  rows: readonly EnrollmentSessionRow[],
  makeups: ReadonlyMap<string, string>,
): ReleaseSession[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const originOf = (row: EnrollmentSessionRow): EnrollmentSessionRow | undefined => {
    let found: EnrollmentSessionRow | undefined;
    let next = makeups.get(row.id);
    for (let step = 0; next !== undefined && step < rows.length; step += 1) {
      found = byId.get(next);
      next = found === undefined ? undefined : makeups.get(found.id);
    }
    return found;
  };
  return rows.map((row) => {
    const origin = originOf(row);
    return {
      sequenceNumber: row.sequenceNumber,
      endsAt: row.endsAt,
      outcome: row.status === 'disputed' ? row.outcomeUnderDispute : row.status,
      ...(origin === undefined ? {} : { madeUpSequence: origin.sequenceNumber }),
      // 006:T012: an offer session's month, for its value by its own order (R-512).
      ...(row.programmeMonth === undefined ? {} : { programmeMonth: row.programmeMonth }),
    };
  });
}

/** One enrollment's facts, its written releases and its cases, for the sweep and the reads. */
export interface EnrollmentReleases {
  readonly facts: ReleaseFacts;
  readonly written: readonly ReleaseRow[];
  readonly cases: readonly EnrollmentCase[];
}

/**
 * Of `enrollmentIds`, those with a share and a known enrollment, with what their releases are
 * computed from: one read of each owner for them all, the independent ones at once.
 */
export async function releasesAmong(
  tx: Transaction,
  enrollmentIds: readonly string[],
  reads: ReleaseReads = releaseReads,
): Promise<readonly EnrollmentReleases[]> {
  const ids = [...new Set(enrollmentIds)];
  if (ids.length === 0) return [];
  const [orders, written, enrollments, sessions, cases, open, makeups] = await Promise.all([
    reads.shareOrdersOf(tx, ids),
    reads.releasesOf(tx, ids),
    reads.enrollmentsAmong(tx, ids),
    reads.sessionsAmong(tx, ids),
    reads.casesAmong(tx, ids),
    reads.openMattersAmong(tx, ids),
    reads.makeupsAmong(tx, ids),
  ]);
  // 003:T125: after the cases, which tell which suspension cases to read.
  const covered = await suspensionsCoveredAmong(tx, cases, reads.caseRecordOf);
  const additions = await offerAdditionsAmong(tx, orders, reads);
  const among = ids.flatMap((enrollmentId): EnrollmentReleases[] => {
    const paid = orders.get(enrollmentId) ?? [];
    const [order] = paid;
    const enrollment = enrollments.get(enrollmentId);
    if (order === undefined || enrollment === undefined) return [];
    const own = written.filter((row) => row.enrollmentId === enrollmentId);
    const enrollmentCases = cases.get(enrollmentId) ?? [];
    const offerAddition_piasters = additions.get(enrollmentId);
    return [
      {
        facts: {
          enrollment,
          order,
          orders: paid,
          sessions: releaseSessionsOf(sessions.get(enrollmentId) ?? [], makeups),
          caseReasons: enrollmentCases.map(({ reason }) => reason),
          caseOpen: open.has(enrollmentId),
          coversSuspension: covered.has(enrollmentId),
          written: own.map(({ milestone, amount_piasters, topup_piasters }) => ({
            milestone,
            amount_piasters,
            topup_piasters,
          })),
          ...(offerAddition_piasters === undefined ? {} : { offerAddition_piasters }),
        },
        written: own,
        cases: enrollmentCases,
      },
    ];
  });
  // 003:T149 as amended: the few whose amount rests on it, on the same transaction.
  const asked = among.filter(({ facts }) => asksRenewal(facts));
  if (asked.length === 0) return among;
  const renewed = await reads.renewedAmong(
    tx,
    asked.map(({ facts }) => facts.enrollment.enrollmentId),
  );
  return among.map((one) => ({
    ...one,
    facts: { ...one.facts, ...renewed.get(one.facts.enrollment.enrollmentId) },
  }));
}

/**
 * 004:T102 (L10-7, the third deep review): the admin home's card of the payouts: the written releases
 * neither marked nor cancelled (rule 94) that `payouts.mark` would pay now, by its own rule
 * (`withheldBy`), and when the oldest fell due. One withdrawn, or waiting for an open case, is no work
 * here: the case has its own count. No lock.
 */
export async function readPayableReleaseQueue(
  tx: Transaction,
  reads: ReleaseReads = releaseReads,
): Promise<{ readonly open: number; readonly oldestAt: Date | null }> {
  let open = 0;
  let oldestAt: Date | null = null;
  let after: string | undefined;
  for (;;) {
    const rows = await unmarkedReleasesAfter(tx, after, READ_PAGE_SIZE);
    const among = await releasesAmong(
      tx,
      rows.map(({ enrollmentId }) => enrollmentId),
      reads,
    );
    const factsOf = new Map(among.map(({ facts }) => [facts.enrollment.enrollmentId, facts]));
    for (const { enrollmentId, milestone, dueAt } of rows) {
      const facts = factsOf.get(enrollmentId);
      if (facts !== undefined && withheldBy(facts, milestone) !== undefined) continue;
      open += 1;
      if (oldestAt === null || dueAt < oldestAt) oldestAt = dueAt;
    }
    if (rows.length < READ_PAGE_SIZE) return { open, oldestAt };
    after = rows.at(-1)?.id;
  }
}

/** The dispute window (SRS §3.14, 72 hours by default), read with sessions' own rule. */
export function windowHoursOf(settings: SettingsReader): Promise<number> {
  return settings.read(DISPUTE_WINDOW_SETTING, disputeWindowHours);
}

/** What a run wrote and what failed, by release and by enrollment id. */
export interface ShareReleaseRun {
  readonly written: readonly string[];
  readonly failed: readonly string[];
}

export interface ShareReleaseSweep {
  run(): Promise<ShareReleaseRun>;
}

export interface ShareReleaseSweepDependencies {
  readonly transactions: Transactions;
  readonly settings: SettingsReader;
  /**
   * 006:T011 FU-E3: `warn` for a programme's enrollment read with no programme row (Q-E4 (a), the owner, 2026-11-23:
   * the job's type names it, so the line is never lost).
   */
  readonly log: Pick<Logger, 'info' | 'error' | 'warn'>;
  /** How many orders each page reads (the job's). */
  readonly pageSize: number;
  readonly report?: (error: Error) => void;
  /** The database's clock on the transaction. */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly reads?: ReleaseReads;
  /**
   * 006:T062: the teacher's account and the enrollment locked before its releases are judged again and
   * written (`lockForExcuse`), so none is written on pounds an administrator has corrected since.
   */
  readonly lock?: (
    tx: Transaction,
    ids: { readonly teacherUserId: string; readonly enrollmentId: string },
  ) => Promise<void>;
  /** Payments' insert, `ON CONFLICT DO NOTHING`; a spec may narrow it. */
  readonly insert?: (
    tx: Transaction,
    releases: readonly DueRelease[],
  ) => Promise<readonly ReleaseRow[]>;
  /** Payments' page of candidate orders; a spec may narrow it. */
  readonly ordersAfter?: (
    tx: Transaction,
    after: string | undefined,
    take: number,
  ) => Promise<readonly ShareOrderRow[]>;
}

function dueOf(one: EnrollmentReleases, planned: readonly PlannedRelease[]): DueRelease[] {
  return planned.flatMap(
    ({ milestone, amount_piasters, topup_piasters, dueAt, due, refundTakenOff_piasters }) =>
      due && dueAt !== undefined && amount_piasters !== null
        ? [
            {
              enrollmentId: one.facts.enrollment.enrollmentId,
              teacherUserId: one.facts.enrollment.teacherUserId,
              milestone,
              amount_piasters,
              topup_piasters,
              dueAt,
              // 003:T127: the refund share an end release took off, written with it (rule 83).
              refundTakenOff_piasters,
            },
          ]
        : [],
  );
}

export function createShareReleaseSweep({
  transactions,
  settings,
  log,
  pageSize,
  report = reportError,
  clock = clockTimestamp,
  reads = releaseReads,
  insert = insertDueReleases,
  lock = lockForExcuse,
  ordersAfter = shareOrdersAfter,
}: ShareReleaseSweepDependencies): ShareReleaseSweep {
  return {
    run: async () => {
      const windowHours = await windowHoursOf(settings);
      const written: string[] = [];
      const failed: string[] = [];
      // FU-E3: each programme enrollment with no programme row warned once a run, bounded by it.
      const warned = new Set<string>();
      let after: string | undefined;
      for (;;) {
        const { page, due, rowless, at } = await transactions.run(async (tx) => {
          const orders = await ordersAfter(tx, after, pageSize);
          const [now, among] = await Promise.all([
            clock(tx),
            releasesAmong(
              tx,
              orders.map(({ enrollmentId }) => enrollmentId),
              reads,
            ),
          ]);
          return {
            at: { windowHours, now },
            page: orders,
            due: among
              .map((one) => dueOf(one, plannedReleases(one.facts, { windowHours, now })))
              .filter((releases) => releases.length > 0),
            rowless: among
              .filter(({ facts }) => programmeRowMissing(facts))
              .map(({ facts }) => facts.enrollment.enrollmentId),
          };
        });
        for (const enrollmentId of rowless) {
          if (warned.has(enrollmentId)) continue;
          warned.add(enrollmentId);
          log.warn(
            { enrollmentId, reason: 'programme_row_missing' },
            'A programme enrollment has no programme row: no half is owed',
          );
        }
        for (const releases of due) {
          const [first] = releases;
          if (first === undefined) continue;
          try {
            const { enrollmentId, teacherUserId } = first;
            const rows = await transactions.run(async (tx) => {
              await lock(tx, { teacherUserId, enrollmentId });
              const [one] = await releasesAmong(tx, [enrollmentId], reads);
              if (one === undefined) return [];
              const again = dueOf(one, plannedReleases(one.facts, at));
              return again.length === 0 ? [] : insert(tx, again);
            });
            for (const row of rows) {
              written.push(row.id);
              log.info(
                {
                  releaseId: row.id,
                  enrollmentId: row.enrollmentId,
                  teacherUserId: row.teacherUserId,
                  milestone: row.milestone,
                },
                "A release of the teacher's share fell due",
              );
            }
          } catch (error: unknown) {
            failed.push(first.enrollmentId);
            log.error(
              { enrollmentId: first.enrollmentId },
              "A release of the teacher's share failed",
            );
            report(error instanceof Error ? error : new Error(String(error)));
          }
        }
        if (page.length < pageSize) break;
        after = page.at(-1)?.paymentId;
      }
      return { written, failed };
    },
  };
}
