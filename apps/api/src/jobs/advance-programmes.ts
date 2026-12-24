// 006:T015 of specs/006-programme/tasks.md (FR-714, FR-717, FR-721; research R-508, R-509; SRS
// DEC-110, DEC-113; B-P3's conflict check, Q-1 (a), Q-3 (a), Q-8 (a); contracts/jobs.md, the
// `advance-programmes` row; kernel.md, 006:T015's row): the programmes' sweep, every minute,
// registered by `worker.ts` through `scheduleSweeps` (its `006:` block).
//
// EACH RUN, a page at a time (`PROGRAMME_PAGE_SIZE`, by enrollment id): booking's page of the
// programmes the sweep may act on (`awaiting_offer`; `offered` past `pay_by_at`; a monthly `active`
// or `paused` one with a month to pay whose due point is unset or reached), its enrollment
// `confirmed`; those with an open `teacher_suspended` or `student_suspended` case left out (a
// suspension pauses, analyze N-1; every step reads it again under its locks). Then each programme on
// its own, its failure caught, logged by its id and reported, so one programme never stops the run:
// - `awaiting_offer` or `offered`: booking's windows' step (T008's `createProgrammeWindows`): the
//   `no_offer` item, the `pay_blocked` item or the lapse, none while a programme order is payable or
//   paid and not yet processed («pending», A-1; Q-8 (a));
// - `active` or `paused`: booking's month steps (`createProgrammeMonths`). Their survey (no lock)
//   names the month's automatic order to ask about on this minute: the gateway is asked through
//   payments' `inquire` with no lock held (at the order's expiry, then every 10 minutes; a failure's
//   kind on the next minute), its answer recorded by payments through the webhook's own branch; the
//   survey is read again; then each step the survey names (`item`, `retry`, `due`, `pause`), each in
//   a transaction of its own under the programme's row lock; a step that recorded an automatic order
//   hands back its gateway call, which runs here after that step's commit, once, never under a lock
//   (R-509).
// THEN THE RENEWALS AT A MONTH'S END (006:T028, PR #165 r1 Major 1; 006:T047: its last regular
// session's end, whatever make-ups remain; kernel.md's renewal-at-the-end
// row), a page at a time by the ended enrollment's id: booking's page of recitation months ended
// within `renewal_late_open_days`, their switch on, not renewed since (`renewals.due`),
// those with an open suspension case left out as above; then each row's `renewals.openAtEnd` in a
// transaction of its own, under `programme.setRenewal`'s locks, its failure caught, logged by its id
// and reported. The completion's transaction writes no renewal. A refusal is logged here, not by the
// step: `time_taken`, `package_inactive`, `payee_unverified`, `party_suspended` and `gender_mismatch`
// (003:T144) bring the row back every minute, so each is logged once per row and reason by this process (the review session's
// decision 3 (b), `loggedRefusals`), the others each time.
//
// THEN THE WEEKLY TIMES GIVEN BACK (006:T047 (14); SRS FR-BOOK-10 as amended 2026-12-12), after the
// renewals, so a month that may still open has had its turn: booking's page of ended recitation
// months whose time is not released (`renewals.releasesDue`), those with an open suspension case left
// out, each row's `releaseEndedMonth` in a transaction of its own. A month not due yet is no refusal:
// it writes nothing and logs nothing.
//
// ⚠️ AUTOMATIC, every minute: a charge started (due, retry), an inquiry's answer applied, the
// `charge_unknown` item opened or withdrawn, a first failure written, a pause, a lapse, a renewal
// opened at a month's end, a weekly time given back. Each writes one info line of ids and a reason in its own module (no
// card detail, no amount, no name).
//
// IDEMPOTENT (R-API-14): every step reads the state it moves from under its lock (an order recorded
// for the month, the failure written, the item open or withdrawn, the programme paused or closed, a
// renewal written since the end), so a second run, or two runs at once, change nothing more; an
// automatic order's gateway call is sent once by payments (the order's id recorded before the
// payment).
import { z } from 'zod';

import * as booking from '../modules/booking/index.js';
import { compensationCasesAmong } from '../modules/moderation/index.js';
import type { AutomaticCharges } from '../modules/payments/index.js';
import { clockTimestamp } from '../platform/db/db-clock.js';
import type { Database } from '../platform/db/prisma.repository.js';
import { transactionsOver } from '../platform/db/transaction.repository.js';
import { reportError } from '../platform/errors/reporting.js';
import type { SettingsReader } from '../platform/settings/settings-reader.js';
import { EVERY_MINUTE } from './expire-cancellation-requests.js';
import { defineJob, type Job } from './job.js';

/** The job's name. */
export const ADVANCE_PROGRAMMES = 'advance-programmes';

/** How many programmes each page of the sweep takes (as `REMEDY_PAGE_SIZE`). */
export const PROGRAMME_PAGE_SIZE = 200;

/** A programme the sweep may act on, as booking's page answers it. */
export interface SweptRow {
  readonly enrollmentId: string;
  readonly state: 'awaiting_offer' | 'offered' | 'active' | 'paused' | 'closed';
}

/** What the sweep runs, bound in `worker.ts` over booking's, moderation's and payments' entries. */
export interface ProgrammeSweep {
  /** Booking's page after `after`, at most `take` (the database's clock). */
  page(after: string | undefined, take: number): Promise<readonly SweptRow[]>;
  /** Of `enrollmentIds`, those with an open suspension case (moderation's, no lock). */
  suspended(enrollmentIds: readonly string[]): Promise<ReadonlySet<string>>;
  /** Booking's windows' step, one programme in a transaction of its own. */
  readonly windows: { step(enrollmentId: string): Promise<string> };
  /** Booking's month steps. */
  readonly months: {
    survey(
      enrollmentId: string,
    ): Promise<{ readonly ask: string | null; readonly steps: readonly string[] } | null>;
    step(
      step: string,
      enrollmentId: string,
      context: { readonly askedNoAnswer: boolean },
    ): Promise<{ readonly action: string; readonly charge?: () => Promise<unknown> }>;
  };
  /** Payments' inquiry about an automatic order, with no lock (lane b's `inquire`). */
  inquire(paymentId: string): Promise<string>;
  /** PR #165 r1 Major 1: booking's renewals at a package's end, each read and step on its own transaction. */
  readonly renewals: {
    /** The page of renewals due after `after`, at most `take` candidates, and the next cursor. */
    due(
      after: string | undefined,
      take: number,
    ): Promise<{ readonly due: readonly string[]; readonly next: string | undefined }>;
    /** The step for one ended enrollment: opened, or the refusal's reason. */
    openAtEnd(endedEnrollmentId: string): Promise<string>;
    /** 006:T047 (14): the page of ended months whose weekly time is not released, as `due`. */
    releasesDue(
      after: string | undefined,
      take: number,
    ): Promise<{ readonly due: readonly string[]; readonly next: string | undefined }>;
    /** 006:T047 (14): the step for one ended month: released, or why not yet. */
    releaseEndedMonth(enrollmentId: string): Promise<string>;
  };
}

export interface AdvanceProgrammesOptions {
  readonly sweep: ProgrammeSweep;
  readonly log: {
    error(fields: Readonly<Record<string, unknown>>, message: string): void;
    /** A renewal at the end not opened: its line of ids and the reason. */
    info(fields: Readonly<Record<string, unknown>>, message: string): void;
  };
  /** Error tracking; `reportError` unless a spec sets one. */
  readonly report?: (error: Error) => void;
  readonly pageSize?: number;
}

const WINDOW_STATES: ReadonlySet<SweptRow['state']> = new Set(['awaiting_offer', 'offered']);
const MONTH_STATES: ReadonlySet<SweptRow['state']> = new Set(['active', 'paused']);

/**
 * PR #165 r1, the review session's decision 3 (b): the renewal's refusals a later minute can clear,
 * so the row comes back on the due page every minute within `renewal_late_open_days`; each is logged
 * once per row and reason by this process, then retried silently.
 */
const RETRIED_REFUSALS: ReadonlySet<string> = new Set([
  'time_taken',
  'package_inactive',
  'payee_unverified',
  'party_suspended',
  'gender_mismatch',
]);

export function advanceProgrammes({
  sweep,
  log,
  report = reportError,
  pageSize = PROGRAMME_PAGE_SIZE,
}: AdvanceProgrammesOptions): Job {
  /** One paid programme: the ask, the survey again, then its steps and their calls after commit. */
  async function month(enrollmentId: string): Promise<void> {
    let survey = await sweep.months.survey(enrollmentId);
    if (survey === null) return;
    let askedNoAnswer = false;
    if (survey.ask !== null) {
      askedNoAnswer = (await sweep.inquire(survey.ask)) === 'no_answer';
      survey = await sweep.months.survey(enrollmentId);
      if (survey === null) return;
    }
    for (const step of survey.steps) {
      const done = await sweep.months.step(step, enrollmentId, { askedNoAnswer });
      // The step's transaction has committed: the gateway is called with no lock held (R-509).
      if (done.charge !== undefined) await done.charge();
    }
  }

  async function one({ enrollmentId, state }: SweptRow): Promise<void> {
    try {
      if (WINDOW_STATES.has(state)) await sweep.windows.step(enrollmentId);
      if (MONTH_STATES.has(state)) await month(enrollmentId);
    } catch (error: unknown) {
      log.error({ enrollmentId }, 'A programme step failed');
      report(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Decision 3 (b): the ended enrollments whose retried refusal this process has logged, and the
   * reason logged; pruned to the due page at the end of each run (`renewals`). Not a time window, so a
   * sweep outage does not log a row again; a restart starts it empty, and a still-refused row then
   * logs once more.
   */
  const loggedRefusals = new Map<string, string>();

  /** A refusal's line: once per row and reason for a retried one, each time for any other. */
  function refused(enrollmentId: string, outcome: string): void {
    if (outcome === 'renewal_opened') {
      loggedRefusals.delete(enrollmentId);
      return;
    }
    if (RETRIED_REFUSALS.has(outcome)) {
      if (loggedRefusals.get(enrollmentId) === outcome) return;
      loggedRefusals.set(enrollmentId, outcome);
    }
    log.info(
      { endedEnrollmentId: enrollmentId, reason: outcome },
      'A recitation renewal was not opened at the package’s end',
    );
  }

  /** One renewal at a package's end, its failure caught as a programme's is. */
  async function renewal(enrollmentId: string): Promise<void> {
    try {
      refused(enrollmentId, await sweep.renewals.openAtEnd(enrollmentId));
    } catch (error: unknown) {
      log.error({ enrollmentId }, 'A renewal at the package’s end failed');
      report(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async function programmes(): Promise<void> {
    let after: string | undefined;
    for (;;) {
      const page = await sweep.page(after, pageSize);
      const paused = await sweep.suspended(page.map(({ enrollmentId }) => enrollmentId));
      // One programme at a time: each step holds one connection of the pool.
      for (const row of page) {
        if (!paused.has(row.enrollmentId)) await one(row);
      }
      if (page.length < pageSize) return;
      after = page.at(-1)?.enrollmentId;
    }
  }

  async function renewals(): Promise<void> {
    const onPage = new Set<string>();
    let after: string | undefined;
    for (;;) {
      const page = await sweep.renewals.due(after, pageSize);
      const paused = await sweep.suspended(page.due);
      for (const enrollmentId of page.due) {
        onPage.add(enrollmentId);
        if (!paused.has(enrollmentId)) await renewal(enrollmentId);
      }
      if (page.next === undefined) break;
      after = page.next;
    }
    // A complete run: what left the due page is forgotten, so the record never outgrows the page.
    for (const enrollmentId of loggedRefusals.keys()) {
      if (!onPage.has(enrollmentId)) loggedRefusals.delete(enrollmentId);
    }
  }

  /** 006:T047 (14): the ended months' weekly times, one at a time, each failure caught. */
  async function releases(): Promise<void> {
    let after: string | undefined;
    for (;;) {
      const page = await sweep.renewals.releasesDue(after, pageSize);
      const paused = await sweep.suspended(page.due);
      for (const enrollmentId of page.due) {
        if (paused.has(enrollmentId)) continue;
        try {
          await sweep.renewals.releaseEndedMonth(enrollmentId);
        } catch (error: unknown) {
          log.error({ enrollmentId }, 'An ended month’s weekly time was not released');
          report(error instanceof Error ? error : new Error(String(error)));
        }
      }
      if (page.next === undefined) return;
      after = page.next;
    }
  }

  return defineJob({
    name: ADVANCE_PROGRAMMES,
    payload: z.object({}),
    schedule: EVERY_MINUTE,
    run: async () => {
      await programmes();
      await renewals();
      await releases();
    },
  });
}

/** What `programmeSweepOver` composes the sweep from, bound in `worker.ts` (its `006:` block). */
export interface ProgrammeSweepDependencies {
  readonly database: Database;
  readonly settings: SettingsReader;
  readonly log: booking.ProgrammeWindowDependencies['log'];
  /** Payments' «unverified in live mode» over `config.PAYMENT_MODE` (`createProgrammePayee`). */
  readonly payee: booking.ProgrammeWindowDependencies['payee'];
  /** Payments' `deleteProgrammeCard`, the close hook's card entry. */
  readonly deleteProgrammeCard: booking.ProgrammeWindowDependencies['deleteProgrammeCard'];
  /** 006:T057: payments' `paidAdditionsOf`; where none is bound a lapsed offer's discount use is kept. */
  readonly paidAdditions?: booking.ProgrammeWindowDependencies['paidAdditions'];
  /** 006:T060 (FR-808): pricing's quotes, which a renewal is frozen by at its opening. */
  readonly quotes?: booking.RenewalDependencies['quotes'];
  /** 004:T099: chat's `enrollmentChatBlocks`, whose standing blocks a renewal carries. */
  readonly chatBlocks?: booking.RenewalDependencies['chatBlocks'];
  /** Payments' `checkoutOrdersAmong`: the windows' «pending». */
  readonly orders: booking.ProgrammeWindowDependencies['orders'];
  /** Payments' `programmeMonthOrdersOf`: a month's orders and whether a card is saved. */
  readonly monthOrders: booking.MonthOrdersOf;
  /**
   * 006:T079 (SRS DEC-183): the notifications writer, for the teacher's pushes of an awaited offer;
   * 005:T054 (SRS DEC-201): and the student's of an opened renewal.
   */
  readonly offerNotices?: booking.ProgrammeWindowDependencies['offerNotices'] &
    booking.RenewalDependencies['notices'];
  /** Payments' automatic charge (`createProgrammeCharges`): `record` and `inquire`. */
  readonly charges: Pick<AutomaticCharges, 'record' | 'inquire'>;
}

/**
 * The sweep over booking's page, windows and month steps, moderation's cases and payments' charge
 * (this file's head); each read and step on a transaction of its own.
 */
export function programmeSweepOver({
  database,
  settings,
  log,
  payee,
  deleteProgrammeCard,
  paidAdditions,
  quotes,
  chatBlocks,
  orders,
  monthOrders,
  offerNotices,
  charges,
}: ProgrammeSweepDependencies): ProgrammeSweep {
  const transactions = transactionsOver(database);
  const suspensions: ReadonlySet<string> = new Set(booking.SWEEP_SUSPENSIONS);
  // PR #165 r1 Major 1: the renewals at a package's end, payments' payee read as `programme.pay` reads it.
  const renewals = booking.createRenewals({
    settings,
    log,
    payee,
    ...(quotes === undefined ? {} : { quotes }),
    ...(chatBlocks === undefined ? {} : { chatBlocks }),
    notices: offerNotices,
  });
  return {
    page: (after, take) =>
      transactions.run(async (tx) =>
        booking.programmesToSweep(tx, await clockTimestamp(tx), after, take),
      ),
    suspended: async (enrollmentIds) => {
      if (enrollmentIds.length === 0) return new Set();
      const cases = await transactions.run((tx) => compensationCasesAmong(tx, enrollmentIds));
      return new Set(
        enrollmentIds.filter((id) =>
          (cases.get(id) ?? []).some(
            ({ status, reason }) => status === 'open' && suspensions.has(reason),
          ),
        ),
      );
    },
    windows: booking.createProgrammeWindows({
      transactions,
      settings,
      payee,
      deleteProgrammeCard,
      paidAdditions,
      orders,
      offerNotices,
      log,
    }),
    months: booking.createProgrammeMonths({
      transactions,
      settings,
      orders: monthOrders,
      charges,
      log,
    }),
    inquire: (paymentId) => charges.inquire(paymentId),
    renewals: {
      due: (after, take) => transactions.run((tx) => renewals.due(tx, after, take)),
      // 005:T054: with an after-commit list of its own, on which the renewal's push waits.
      openAtEnd: (endedEnrollmentId) =>
        booking.withOutcomeNotices(
          (work) => transactions.run(work),
          (tx) => renewals.openAtEnd(tx, endedEnrollmentId),
        ),
      releasesDue: (after, take) => transactions.run((tx) => renewals.releasesDue(tx, after, take)),
      releaseEndedMonth: (enrollmentId) =>
        transactions.run((tx) => renewals.releaseEndedMonth(tx, enrollmentId)),
    },
  };
}
