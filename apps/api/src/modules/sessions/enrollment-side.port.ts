// T008 of specs/004-sessions/tasks.md (research R-301; contracts/kernel.md, "The composition root"):
// what sessions needs of an enrollment that only booking can answer. Booking imports sessions, so
// sessions may not import booking; sessions' services take this port instead, and `main.ts` and
// `worker.ts` bind it to booking's `createEnrollmentSide()`, as catalog's `CatalogUse` is bound
// (Phase 2's R-207); T015, its first user, writes that binding (the owner's decision of 2026-11-07
// on lane C's questions). Sessions reads no booking table (R-API-6): an enrollment's number and length of
// sessions come from its snapshot through `enrollmentFor`, never from its package (FR-424), and
// nothing here assumes every session of an enrollment was generated at once.
//
// THE LOCKS (T005's rules; `platform/db/row-lock.ts`). Every function runs on the caller's
// transaction and takes no lock it does not name. `lockEnrollments` is the one that names one: the
// `enrollments` rows, `FOR UPDATE`, id order, one statement, in the enrollments' place of the one
// order. The four moves expect the caller to hold the enrollment's lock taken so, and every lock
// earlier in the order before it: the move's own update and its `enrollment_events` row (which
// references the enrollment and no account) then touch only the row already held. The reads take
// no lock; a path that decides on what they answer locks first and reads again (rule 1).
//
// THE MOVES (data-model.md §3, "Enrollment, this phase's moves"). Each is conditional on the state
// the caller read under its locks: the update is applied only from its source states, and a call
// from any other state changes nothing, writes no event and answers `false`, so the caller refuses
// with its own error and log line. A move applied writes its one `enrollment_events` row in the
// same transaction and answers `true`.
//
// The enums are written out, since only a repository may import the database client (R-API-2);
// booking's repository answers the database's values as these types, so a member the schema gains
// and these lack fails the typecheck there.
import type { LocalDate } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { AssessmentSide } from './assessment-not-held.port.js';

/** `enrollments.status` (ERD §5, `enrollment_status`). */
export type EnrollmentStatus =
  'pending_payment' | 'confirmed' | 'completed' | 'terminated_no_show' | 'cancelled';

/** `cancellation_reason`, of an enrollment and of its `cancelled` row (ADR 0010 D7). */
export type EnrollmentCancellationReason =
  | 'payment_expired'
  | 'payment_failed'
  | 'admin'
  | 'gender_correction'
  | 'teacher_suspended'
  | 'slot_unavailable'
  | 'checkout_abandoned'
  | 'account_deleted'
  // 006:T001: the programme's closings (R-510).
  | 'offer_declined'
  | 'offer_lapsed'
  | 'assessment_refused'
  | 'programme_stopped'
  // 006:T024 (B-FA; SRS DEC-118): the student's «no suitable time» after the teacher postponed the
  // assessment (written by T029).
  | 'assessment_not_suitable';

/** `snapshot_track`, the package's track frozen at purchase (ADR 0018 D1, `package_track`). */
export type EnrollmentTrack = 'recitation' | 'ijazah_track';

/**
 * `enrollment_events.kind` (data-model.md §2.8, `enrollment_event_kind`); `slot_released` and
 * `slot_hold_ended` since T069's migration (data-model.md §2.13; Q-69-1 (a)).
 */
export type EnrollmentEventKind =
  | 'confirmed'
  | 'order_failed'
  | 'cancelled'
  | 'completed'
  | 'terminated_no_show'
  | 'restored'
  | 'slot_released'
  | 'slot_hold_ended'
  // 006:T001: the programme's four kinds.
  | 'programme_offered'
  | 'programme_paused'
  | 'programme_resumed'
  | 'programme_reopened';

/** 006:T010: `programmes.state` (data-model.md, `programme_state`). */
export type ProgrammeState = 'awaiting_offer' | 'offered' | 'active' | 'paused' | 'closed';

/** 006:T010: `programmes.payment_plan` (data-model.md, `programme_plan`). */
export type ProgrammePlan = 'in_full' | 'monthly';

/**
 * 006:T010 of specs/006-programme (FR-712; research R-501, V-1): what the completion gate reads of
 * an enrollment's `programmes` row, through `enrollmentFor` (B-P2's conflict check, Q-8 (a)).
 */
export interface ProgrammeTerms {
  readonly state: ProgrammeState;
  /** `month_count`, ⌈N ÷ 4⌉, set at the offer; null before it. */
  readonly monthCount: number | null;
  /** `months_paid`, the highest paid month; in full, `month_count`. */
  readonly monthsPaid: number;
  /** `payment_plan`, null until the first payment. */
  readonly paymentPlan: ProgrammePlan | null;
}

/**
 * What `enrollmentFor` answers: the enrollment's snapshot, its slot, its status (R-301) and its two
 * parties (the note under T064, B34).
 */
export interface EnrollmentTerms {
  readonly id: string;
  readonly status: EnrollmentStatus;
  /** Its weekly slot, `enrollments.slot_id`; the slot's own columns are catalog's. */
  readonly slotId: string;
  /**
   * 006:T039 of specs/006-programme (ADR 0028 D1; SRS DEC-121): every current weekly time
   * (`enrollment_slots`, no swap having replaced it), in the student's order, `slotId` the first;
   * booking's side always answers it, and absent (a spec's terms) it is read as `[slotId]`.
   */
  readonly slotIds?: readonly string[];
  /**
   * 006:T041 (Q-e1-2; owner-decisions §H 59 group 3, §H 61): the weekly times a swap replaced that
   * stay held (`held_until_at` after the database's clock: a session still stands on each), named only
   * when there is one. Never offered; a remedy's or a make-up's date on one reads it (`weeklyTimeOn`).
   */
  readonly heldSlotIds?: readonly string[];
  /** `snapshot_track` (ADR 0018 D1). */
  readonly track: EnrollmentTrack;
  /** `snapshot_slot_timezone`, the zone every session of it is resolved in (R-TIME-2). */
  readonly timezone: string;
  /** `snapshot_duration_minutes`, each session's length (FR-424). */
  readonly durationMinutes: number;
  /** `snapshot_session_count`, the number of sessions bought (FR-424). */
  readonly sessionCount: number;
  /** `student_user_id`, the enrollment's student; it never changes. */
  readonly studentUserId: string;
  /** `teacher_user_id`, the enrollment's teacher; it never changes. */
  readonly teacherUserId: string;
  /** 006:T010: its `programmes` row; absent on an enrollment that is no programme. */
  readonly programme?: ProgrammeTerms;
}

/** 006:T039 (ADR 0028 D1): the enrollment's current weekly times, `[slotId]` when none is named. */
export function weeklySlotIdsOf(terms: Pick<EnrollmentTerms, 'slotId' | 'slotIds'>): string[] {
  return [...(terms.slotIds ?? [terms.slotId])];
}

/**
 * One `enrollment_events` row as the monitor's timeline shows it (T024; research R-323, GAP-1):
 * its kind, its reason when it is a cancellation, and its instant. No `payment_id` crosses (FR-497):
 * the orders stay on `/payments`.
 */
export interface EnrollmentEventEntry {
  readonly kind: EnrollmentEventKind;
  readonly cancellationReason?: EnrollmentCancellationReason;
  readonly occurredAt: Date;
}

/**
 * Which enrollments `enrollmentPage` lists (T024; the third analysis, U3): every condition given
 * holds at once; one left out does not filter. An empty list of ids matches no enrollment.
 */
export interface EnrollmentPageFilter {
  readonly status?: EnrollmentStatus;
  readonly studentUserIds?: readonly string[];
  readonly teacherUserIds?: readonly string[];
  readonly enrollmentIds?: readonly string[];
  /**
   * T074 FU4 (the note under T074, Q-O3 (a)): only an enrollment a payment once confirmed
   * (`confirmed_at` set), never a checkout abandoned, expired, failed or refused before it.
   */
  readonly everConfirmed?: true;
}

/**
 * One enrollment of a page: its parties, its status, its track and its snapshot count; and (T074
 * FU4) its last cancellation's reason and its slot's release, which the one closing rule reads.
 */
export interface EnrollmentPageItem {
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly status: EnrollmentStatus;
  readonly track: EnrollmentTrack;
  readonly sessionCount: number;
  /** `cancellation_reason`: the last cancellation's while `cancelled`, else null. */
  readonly cancellationReason: EnrollmentCancellationReason | null;
  /** `slot_released_at` (T070): an administrator released the held slot; a restore clears it. */
  readonly slotReleasedAt: Date | null;
  /** T098 (DEC-155): whether it is a programme, whose end is final. */
  readonly programme: boolean;
}

/** A page of `admin_list_page_size` enrollments, newest first; `nextCursor` while more follow. */
export interface EnrollmentPage {
  readonly items: readonly EnrollmentPageItem[];
  readonly nextCursor?: string;
}

/** One occurrence a hold would generate, as `heldTimesOf` answers it. */
export interface HeldTime {
  readonly startsAt: Date;
  readonly endsAt: Date;
}

/**
 * 006:T029 (B-FA; SRS DEC-118; the owner's approval of lane s's Q-s1 (a), 2026-12-01): the side also
 * answers the programme's assessment columns (`assessment-not-held.port.ts`), so the postponement,
 * the «did not happen» claim and an administrator's cancellation reach them through the one side the
 * composition root already hands in.
 */
export interface EnrollmentSide extends AssessmentSide {
  /** The enrollment's snapshot, slot and status, with no lock; null when there is none (T148). */
  enrollmentFor(tx: Transaction, id: string): Promise<EnrollmentTerms | null>;
  /**
   * 006:T084 (SRS DEC-203): an administrator's ruling said that a lesson counted as taken was not, after
   * the enrollment ended: the case for its price opens now where the case of the end was closed already;
   * whether it did. The caller holds the enrollment's row and has written the outcome. `onlyFirst`, as
   * `openFeeCaseAfterRuling`'s.
   */
  openEndCaseAfterRuling(
    tx: Transaction,
    enrollmentId: string,
    options?: { readonly onlyFirst: boolean },
  ): Promise<boolean>;
  /** 006:T084: whether that case is open now. Takes no lock. */
  endCaseOpen(tx: Transaction, enrollmentId: string): Promise<boolean>;
  /** Locks the enrollments' rows, `FOR UPDATE`, id order, in one statement (T005). */
  lockEnrollments(tx: Transaction, ids: readonly string[]): Promise<void>;
  /**
   * `confirmed` → `terminated_no_show`, with one `terminated_no_show` row: an administrator's
   * decision (a) on a student's complaint (T060, FR-453). No count or threshold calls it (R-322).
   */
  terminateNoShow(tx: Transaction, id: string): Promise<boolean>;
  /** `confirmed` → `completed`, with one `completed` row (T015, FR-449). */
  complete(tx: Transaction, id: string): Promise<boolean>;
  /**
   * `terminated_no_show`, or `cancelled` with the reason `admin` or (T073) `teacher_suspended`,
   * → `confirmed`, with one `restored` row: an administrator's restore (T061, FR-454, R-322). `cancellation_reason` is
   * cleared and `confirmed_at` left as it is (R-HONEST-1); only an enrollment a payment once
   * confirmed (`confirmed_at` set) is restored, any other answering `false`. Which closing may be
   * restored (sessions' `closingOf`, its case open) is the caller's to check; T073 also clears
   * `slot_released_at`, so a later closing holds its slot again.
   */
  restore(tx: Transaction, id: string): Promise<boolean>;
  /**
   * `confirmed` → `cancelled` with the reason `admin`, with one `cancelled` row naming it: a
   * suspended student's fault confirmed (T036, R-313); and (T082, Q-R15 (a)) an administrator's
   * direct end, `partyReason` written as `admin_end_reason`, the reason both parties are shown (rule
   * 51). A restore clears it. 005:T014 of B47 (FR-616; research R-409): `gender_correction`, a
   * gender correction's end, with one `cancelled` row naming it; never restored (DEC-69).
   */
  cancel(
    tx: Transaction,
    id: string,
    reason: 'admin' | 'gender_correction',
    partyReason?: string,
  ): Promise<boolean>;
  /**
   * 006:T081 (SRS DEC-198): a suspension case of the enrollment closed at `at` with the enrollment
   * going on, on the same transaction: with no other open, an `offered` programme's `pay_by_at`
   * moves by the time paying was shut; whether it moved. The caller holds `lockEnrollments`.
   */
  resumePayWindow(tx: Transaction, id: string, at: Date): Promise<boolean>;
  /**
   * T082 (the note under T082, Q-R15 (a)): booking's release core (`slot-release.service.ts`'
   * `releaseHeldSlot`), with no key, audit, limit or log: T070's locks (`lockKey('teacher-slots')`,
   * the slot, the enrollment; a direct end holds them all already), the enrollment read again, and
   * for a closing the one closing rule holds (a programme's end too, T098) `slot_released_at` and one `slot_released` row at the
   * database's instant, which it answers; null when the slot is not held, nothing written.
   */
  releaseHeldSlot(tx: Transaction, id: string): Promise<Date | null>;
  /**
   * Whether the slot is taken on `localDate` (a date in the slot's zone) for `enrollmentId`'s
   * make-up or restore (T028, T061): held by any active hold (`released_at` NULL, even past
   * `expires_at`), or occupied under Phase 2's R-205 release by an enrollment other than
   * `enrollmentId`, whose own occupancy is left out (the owner's decision of 2026-11-07 on lane C's
   * questions). No lock.
   */
  slotWeekTaken(
    tx: Transaction,
    slotId: string,
    localDate: LocalDate,
    enrollmentId: string,
  ): Promise<boolean>;
  /**
   * `slotWeekTaken` for many slots in one read, for T031's counter options (the owner's decision of
   * 2026-11-10 on the follow-up under T031 and T029): of `slotIds`, the first local date (in the
   * slot's zone) each is free for `enrollmentId`'s make-up. A slot free on every date is absent; one
   * taken on every date (an active hold, an enrollment awaiting payment or confirmed) answers null;
   * one held only by completed enrollments answers the release date. No lock.
   */
  slotsFreeFrom(
    tx: Transaction,
    slotIds: readonly string[],
    enrollmentId: string,
  ): Promise<ReadonlyMap<string, LocalDate | null>>;
  /**
   * The occurrences every active hold of `userIds` would generate that overlap `window` (the
   * analysis's F5; T028's proposal and counter options, T061's restore): a student's own holds and
   * the holds on a teacher's slots; per hold, its `session_count` weekly occurrences of its slot
   * from the first at least `first_session_lead_hours` after the read's instant, together with
   * those from the first at least that lead after its `expires_at`, so a confirmation at any moment
   * of its payment window is covered. Each `{ startsAt, endsAt }` holds its start and not its end.
   * No lock: the caller holds both accounts first (T005's rule 2).
   */
  heldTimesOf(
    tx: Transaction,
    userIds: readonly string[],
    window: { readonly from: Date; readonly to: Date },
  ): Promise<readonly HeldTime[]>;
  /**
   * 006:T005 of specs/006-programme (FR-701, U-1, N-12): the occurrences of the weekly times of the
   * active programmes (`awaiting_offer`, `offered`, `active`, `paused`) of `studentUserIds` that
   * overlap `window`, `exceptEnrollmentId`'s own left out: the months still to come keep that time,
   * so a make-up's proposal, its counter options and a postponement's placement of another
   * enrollment never land on it. Each week resolved on its own date in the enrollment's zone, for
   * the slot's length. No lock: the caller holds both accounts first (T005's rule 2).
   */
  programmeTimesOf(
    tx: Transaction,
    studentUserIds: readonly string[],
    window: { readonly from: Date; readonly to: Date },
    exceptEnrollmentId: string,
  ): Promise<readonly HeldTime[]>;
  /** The enrollment's `enrollment_events` rows, oldest first, with no lock (T024, GAP-1). */
  eventsOf(tx: Transaction, enrollmentId: string): Promise<readonly EnrollmentEventEntry[]>;
  /**
   * A keyset page by id, newest first, of `admin_list_page_size` enrollments matching `filter`,
   * after `cursor` (the last id of the page before), with no lock (T024; R-API-6). `batchSize`,
   * when given, is the page's size in place of the setting: the monitor's name search reads in
   * batches, each twice the one before (the owner's decision of 2026-11-10 on B37 lane B's Q3).
   */
  enrollmentPage(
    tx: Transaction,
    filter: EnrollmentPageFilter,
    cursor?: string,
    batchSize?: number,
  ): Promise<EnrollmentPage>;
}
