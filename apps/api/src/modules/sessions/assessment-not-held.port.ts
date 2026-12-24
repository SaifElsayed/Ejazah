// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-755 to FR-758; ERD §15 rule 91): what
// sessions needs of a programme's assessment that only booking can answer. `programmes` is booking's
// table (R-API-6) and booking imports sessions, so sessions takes this port, which booking binds over
// its repository and the composition root hands in (the binding waits on lane s's Q-s1).
//
// THE LOCKS. Every function runs on the caller's transaction and takes no lock: the caller holds the
// programme's row first, through `EnrollmentSide.lockEnrollments`, which takes `programmes` before
// `enrollments` (kernel.md, 006:T008's row), and reads it again under that lock (T005's rule 1). Each
// write is conditional on the state the caller read under the lock, so a write that finds the row
// moved changes nothing and answers `false`.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { ProgrammeState } from './enrollment-side.port.js';
import type { RedoTime } from './not-held-deadline.js';

/** A party of the assessment, as the programme's columns name it (`role`). */
export type AssessmentParty = 'student' | 'teacher';

/** `programmes.assessment_kind` (ERD §5, rule 89). */
export type AssessmentKind = 'paid' | 'free' | 'none';

/** «The session did not happen», as `programmes.not_held_*` hold it (rule 91). */
export interface NotHeldClaim {
  readonly by: AssessmentParty;
  readonly at: Date;
  /** The claimant's own text, 1 to 500 characters; never logged. */
  readonly reason: string;
  /** Session 1 or its make-up, the session said not to have happened. */
  readonly sessionId: string;
  /** The other party's answer and its instant, null while it waits. */
  readonly answer: 'agreed' | 'refused' | null;
  readonly answeredAt: Date | null;
  /** 002:T247: the new time it asks for (`programmes.not_held_requested_*`); null or absent for none. */
  readonly requested?: RedoTime | null;
}

/** 002:T247: a new time a claim still unanswered asks for, with its parties and its session. */
export interface HeldRedoTime {
  readonly sessionId: string;
  readonly claimedAt: Date;
  readonly requested: RedoTime;
  readonly studentUserId: string;
  readonly teacherUserId: string;
}

/** The programme's assessment, as the postponement and the claim decide on it. */
export interface AssessmentFacts {
  readonly state: ProgrammeState;
  readonly kind: AssessmentKind;
  /** `student_postponed_at` / `teacher_postponed_at`: each party's one postponement (rule 91). */
  readonly studentPostponedAt: Date | null;
  readonly teacherPostponedAt: Date | null;
  readonly claim: NotHeldClaim | null;
}

export interface AssessmentSide {
  /** The enrollment's programme's assessment, or null for an enrollment that is no programme. */
  assessmentOf(tx: Transaction, enrollmentId: string): Promise<AssessmentFacts | null>;
  /** The party's postponement at `at`, only where that party has none yet; whether it wrote. */
  markPostponed(
    tx: Transaction,
    enrollmentId: string,
    party: AssessmentParty,
    at: Date,
  ): Promise<boolean>;
  /** The claim, only where the programme carries none yet; whether it wrote. */
  recordClaim(
    tx: Transaction,
    enrollmentId: string,
    claim: Pick<NotHeldClaim, 'by' | 'at' | 'reason' | 'sessionId' | 'requested'>,
  ): Promise<boolean>;
  /**
   * 002:T247: the new times the unanswered claims of either party's programmes ask for, whose local
   * date falls within a day of `window`, each programme awaiting its offer on a confirmed
   * enrollment; no lock. The caller resolves each and drops a lapsed one (`not-held-deadline.ts`).
   */
  heldRedoTimesAmong(
    tx: Transaction,
    parties: { readonly studentUserId: string; readonly teacherUserId: string },
    window: { readonly from: Date; readonly to: Date },
  ): Promise<readonly HeldRedoTime[]>;
  /**
   * FR-744: the programme's free assessment returned with `reason` at the database's instant, only
   * where the programme is free, awaits its offer (so the session in hand is its assessment) and is
   * not returned yet; whether it was (booking's `returnFreeAssessment`, one info line).
   */
  returnFreeAssessment(
    tx: Transaction,
    enrollmentId: string,
    reason:
      'teacher_cancelled' | 'admin_cancelled' | 'teacher_absent' | 'teacher_postponed_no_time',
  ): Promise<boolean>;
  /**
   * 006:T029 amended (B-FA; SRS DEC-118's note of 2026-12-01; FR-756's note; review 3, L2-3): when
   * the window of the offer the programme awaits closes (`programme.offer`'s own: session 1's outcome
   * as booking reads it, a later `no_offer` extension, `programme_offer_hours`), the claim's and its
   * answer's end when it is earlier than their own; null where no window runs (the outcome waits, or
   * no offer is awaited). Takes no lock: a write asks it under its lock on the programme's row.
   */
  offerWindowClosesAt(tx: Transaction, enrollmentId: string): Promise<Date | null>;
  /**
   * 006:T079 (SRS DEC-183): an administrator's ruling or correction found that the student did not miss
   * an assessment recorded as missed. Where its request was already closed for want of an offer, the
   * case that asks for the paid fee back opens now; whether it did. The caller holds the locks above
   * and the sessions', and has written the outcome. `onlyFirst` (the review's outcome, which no earlier
   * one stands beside): only where the enrollment never had that case, open or decided. `onlyNoOffer`
   * (a ruling that dismissed the system's case for a make-up): only where the close for want of an offer
   * left the fee to that case; a teacher's dropout has its own, which showed the fee already.
   */
  openFeeCaseAfterRuling(
    tx: Transaction,
    enrollmentId: string,
    options?: { readonly onlyFirst?: boolean; readonly onlyNoOffer?: boolean },
  ): Promise<boolean>;
  /** 006:T079: whether that case is open now (`disputes.revise` says what it leaves). Takes no lock. */
  feeCaseOpen(tx: Transaction, enrollmentId: string): Promise<boolean>;
  /** The answer at `at`, only where the claim waits; whether it wrote. */
  recordAnswer(
    tx: Transaction,
    enrollmentId: string,
    answer: 'agreed' | 'refused',
    at: Date,
  ): Promise<boolean>;
  /**
   * B-FA lane x (T030; Q-p2): the instant `programme.noSuitableTime` is admitted from, booking's own
   * rule (`noTimeCancelOpensAtFor`), or null where the cancel is refused otherwise; no lock.
   */
  noTimeCancelOpensAt(tx: Transaction, enrollmentId: string): Promise<Date | null>;
}
