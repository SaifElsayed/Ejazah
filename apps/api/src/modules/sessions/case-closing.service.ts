// T035 of specs/004-sessions/tasks.md (FR-422, FR-478, FR-480; R-MONEY-6; research R-312, R-322;
// contracts/admin-surface.md, `cases.resolve` and `cases.dismiss`; the notes under T035): an
// administrator's closing of a compensation case, on the administrator call's transaction, through
// moderation's `closeCase` (the enrollment's row lock first, then one conditional update writing the
// closing and `resolved_at` by the database's clock). `cases.resolve` closes it `resolved` with
// `compensation_ordered`, the note saying what Platform Administration did outside the platform;
// `cases.dismiss` closes it `dismissed` with no resolution. Nothing here computes or moves an
// amount (FR-DISPUTE-6, R-MONEY-6). The audit entry, with the note, is the router's.
//
// WHAT IS REFUSED, each writing nothing. NOT_FOUND for no such case, a session dispute
// (`disputes.*`'), and a complaint of a teacher's absence, which `cases.decideComplaint` alone
// decides (R-322). CONFLICT with `details.cause` `not_open` for a case no longer open: the
// conditional update changed no row (the note under T035, Q2).
//
// A SUSPENDED STUDENT'S CASE (T036). A `student_suspended` case is handed to the suspension service
// (`suspension-case.service.ts`): `cases.resolve` is the student cleared, its sessions offered,
// and `cases.dismiss` the fault confirmed, an enrollment's end; that service takes its own row's
// locks, refuses its own causes and closes the case through `closeCase` itself.
//
// A PAUSED ENROLLMENT'S CASE (T071 of specs/004-sessions; the first note under T071, Q5 (a) widened).
// A `teacher_suspended` case is closed only by the teacher's reinstatement or by an end of its
// enrollment (`teacher-suspension.service.ts`), so a stray close cannot release the completion's
// hold with nothing offered: `cases.resolve` and `cases.dismiss` refuse it `CONFLICT` with
// `details.cause` `closed_by_reinstatement`, writing nothing, with one info line of ids.
//
// A PAID MONTH WITH NO SESSION (006:T048's follow-up (2)). `cases.resolve` with `generateMonths`
// writes the months whose generation was refused, then closes the case, on the one transaction: both
// or neither, so a month is generated once and its case never closes with the month still owed. On a
// case of that refusal alone (`slot_unavailable`, `party_restricted`); any other, and an application
// that composes none, is refused `no_month_to_generate`. The generation is the confirm job's own
// (`jobs/confirm-enrollment.ts`, handed in as `months`), which takes every lock first: the users, the
// weekly times, the holds, the programme, the enrollment and its orders, then the case here.
//
// NO COMPLETION CHECK (the note under T035, F9). Closing a case that holds an enrollment's
// completion (`student_suspended`, `admin_cancellation`) releases the hold, and `advance-remedies`'
// completion step completes the enrollment on its next run, within a minute.
//
// THE LOG (the owner's rule). A refusal writes one info line of ids and a reason code, through this
// file's one `refusal`, marked «logged»; the closing itself is the audit entry's.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import {
  DomainError,
  type ErrorCode,
  type FieldIssue,
} from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { Logger } from '../../platform/logging/logger.js';
import { type CaseClosing, closeCase, type CaseRecord, caseRecordOf } from '../moderation/index.js';
import type { SuspensionCase } from './suspension-case.service.js';

/** What the closing reads and writes, each through moderation's entry; faked in a spec. */
export interface CaseClosingStore {
  caseRecordOf(tx: Transaction, caseId: string): Promise<CaseRecord | null>;
  /** The enrollment's lock, then the conditional update; the closing instant, null if not open. */
  closeCase(tx: Transaction, caseId: string, closing: CaseClosing): Promise<Date | null>;
}

/** The store over moderation's entry (R-API-6). */
export const caseClosingStore: CaseClosingStore = { caseRecordOf, closeCase };

export interface CaseClosingInput {
  readonly caseId: string;
  /** The administrator's mandatory note, written to `resolution_notes` and the audit entry. */
  readonly note: string;
}

/**
 * 006:T048's follow-up (2): a programme's paid months that hold no session, through the confirm
 * job's own step (`createUngeneratedMonths`, which `main.ts` hands in).
 */
export interface UngeneratedMonths {
  /** Those of the enrollment, in order, read with no lock. */
  of(tx: Transaction, enrollmentId: string): Promise<readonly number[]>;
  /**
   * Generates them under its own locks, or throws `CONFLICT` with its cause
   * (`casesGenerateRefusal`), logged there. The caller holds no lock.
   */
  generate(tx: Transaction, enrollmentId: string): Promise<readonly number[]>;
}

/** The reasons the confirm job opens a paid month's case by (`#ungenerated`). */
export const UNGENERATED_REASONS: ReadonlySet<string> = new Set([
  'slot_unavailable',
  'party_restricted',
]);

export interface CaseClosingService {
  /** `cases.resolve` (this file's head). */
  resolve(
    tx: Transaction,
    adminId: string,
    input: CaseClosingInput & { readonly generateMonths?: true },
  ): Promise<{
    readonly caseId: string;
    readonly status: 'resolved';
    readonly generatedMonths?: number[];
  }>;
  /** `cases.dismiss` (this file's head). */
  dismiss(
    tx: Transaction,
    adminId: string,
    input: CaseClosingInput,
  ): Promise<{ readonly caseId: string; readonly status: 'dismissed' }>;
}

/** Why a closing was refused, as its one log line names it. */
type RefusalReason =
  'not_found' | 'complaint' | 'not_open' | 'closed_by_reinstatement' | 'no_month_to_generate';

/** The ids a refusal's line names. */
interface RefusalIds {
  readonly adminId: string;
  readonly caseId: string;
  readonly enrollmentId?: string;
}

/**
 * Logs the refusal with ids and its reason only, and answers the error to throw, marked «logged»
 * so `onError` writes no second line (PR #130's review, round 1, Minor 4).
 */
function refusal(
  log: Pick<Logger, 'info'>,
  ids: RefusalIds,
  errorCode: ErrorCode,
  reason: RefusalReason,
  details?: readonly FieldIssue[],
): DomainError {
  log.info({ ...ids, errorCode, reason }, 'A case closing was refused');
  return markRefusalLogged(
    new DomainError(errorCode, undefined, details === undefined ? undefined : { details }),
  );
}

export function createCaseClosing({
  log,
  suspension,
  months,
  store = caseClosingStore,
}: {
  readonly log: Pick<Logger, 'info'>;
  /** T036: a `student_suspended` case's two closings, with their effect. */
  readonly suspension: Pick<SuspensionCase, 'clear' | 'confirmFault'>;
  /** 006:T048's follow-up (2): undefined where the composition hands none in. */
  readonly months?: Pick<UngeneratedMonths, 'generate'> | undefined;
  readonly store?: CaseClosingStore;
}): CaseClosingService {
  /** The compensation case, or the refusal of anything else (this file's head). */
  const compensationCase = async (
    tx: Transaction,
    adminId: string,
    caseId: string,
  ): Promise<CaseRecord> => {
    const found = await store.caseRecordOf(tx, caseId);
    if (found === null || found.kind === 'session_dispute') {
      throw refusal(log, { adminId, caseId }, 'NOT_FOUND', 'not_found');
    }
    if (found.kind === 'absence_complaint') {
      throw refusal(log, { adminId, caseId }, 'NOT_FOUND', 'complaint');
    }
    // T071: a paused enrollment's case, closed only by the reinstatement or an end (this file's head).
    if (found.reason === 'teacher_suspended') {
      throw refusal(
        log,
        { adminId, caseId, enrollmentId: found.enrollmentId },
        'CONFLICT',
        'closed_by_reinstatement',
        [{ path: 'cause', code: 'closed_by_reinstatement' }],
      );
    }
    return found;
  };

  /** Closes the case as `closing` says, or refuses a case no longer open. */
  const close = async (tx: Transaction, found: CaseRecord, closing: CaseClosing) => {
    if ((await store.closeCase(tx, found.caseId, closing)) === null) {
      throw refusal(
        log,
        { adminId: closing.adminId, caseId: found.caseId, enrollmentId: found.enrollmentId },
        'CONFLICT',
        'not_open',
        [{ path: 'cause', code: 'not_open' }],
      );
    }
  };

  return {
    resolve: async (tx, adminId, { caseId, note, generateMonths }) => {
      const found = await compensationCase(tx, adminId, caseId);
      if (generateMonths && (months === undefined || !UNGENERATED_REASONS.has(found.reason))) {
        throw refusal(
          log,
          { adminId, caseId, enrollmentId: found.enrollmentId },
          'CONFLICT',
          'no_month_to_generate',
          [{ path: 'cause', code: 'no_month_to_generate' }],
        );
      }
      if (found.reason === 'student_suspended') {
        await suspension.clear(tx, adminId, { caseId, enrollmentId: found.enrollmentId }, note);
        return { caseId, status: 'resolved' };
      }
      const generated = generateMonths ? await months?.generate(tx, found.enrollmentId) : undefined;
      await close(tx, found, {
        status: 'resolved',
        resolution: 'compensation_ordered',
        note,
        adminId,
      });
      return {
        caseId,
        status: 'resolved',
        ...(generated === undefined ? {} : { generatedMonths: [...generated] }),
      };
    },

    dismiss: async (tx, adminId, { caseId, note }) => {
      const found = await compensationCase(tx, adminId, caseId);
      if (found.reason === 'student_suspended') {
        await suspension.confirmFault(
          tx,
          adminId,
          { caseId, enrollmentId: found.enrollmentId },
          note,
        );
        return { caseId, status: 'dismissed' };
      }
      await close(tx, found, { status: 'dismissed', resolution: null, note, adminId });
      return { caseId, status: 'dismissed' };
    },
  };
}
