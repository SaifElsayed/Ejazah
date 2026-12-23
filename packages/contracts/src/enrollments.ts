// T049: the `enrollments` namespace of the user surface (specs/003-booking/contracts/app-surface.md
// "`enrollments` and the teacher's lists"; FR-390, FR-392, FR-393, FR-395), and the shapes the
// teacher's lists share with it (`teacher-students.ts`).
//
// A list has two tabs: active (awaiting payment or confirmed) and ended (completed, ended by the
// teacher's absence, or cancelled after it was confirmed). The student names the tab, the page or
// the enrollment, never who asks (R-GENDER-4). Each item carries its next and its last session and
// three counts the server derives from the sessions, never stored (FR-392, R-DB-4): upcoming,
// completed (consumed) and remaining. Every session carries its local date, local start and zone
// beside its instants (R-TIME-6), so the phone shows it in the teacher's zone and the viewer's
// (FR-393). An item carries what `Enrollments`, `EnrollmentDetail` and `Main` draw and nothing else
// (FR-395): the package line without its price, the teacher's name, the status.
import { z } from 'zod';

import { subjectSummary } from './catalog.js';
import { enrollmentIjazahRequest } from './ijazah-requests.js';
import { enrollmentSession, enrollmentStatus } from './checkout.js';
import { packageTrack, riwayaSummary, sessionLengthMinutes } from './packages.js';
import { enrollmentProgramme, MAX_PROGRAMME_SESSION_COUNT } from './programme.js';

/** The two tabs of «اشتراكاتي» and «طلابي» (FR-390, FR-391). */
export const enrollmentListTab = z.enum(['active', 'ended']);

/** ERD `session_status` (SRS §3.7.5 and §3.8); this phase writes only `scheduled`. */
export const sessionStatus = z.enum([
  'scheduled',
  'done',
  'student_no_show',
  'teacher_no_show',
  'both_no_show',
  'under_threshold',
  'provider_outage',
  'cancelled_by_agreement',
  'cancelled_by_admin',
  'disputed',
  // 003:T112 (SRS FR-POSTPONE-1, DEC-90; Q-2 (a)): a session its party postponed, never evaluated,
  // freeing both parties' time and owed a make-up at once; added, additively (R-API-9).
  'postponed',
  // 003:T131 (SRS DEC-111, FR-MAKEUP-1 as amended, Q-8a): a make-up the teacher's dispute, or a
  // ruling that left nothing owed, withdrew before it started; it frees both parties' time, is never
  // evaluated and owes nothing. Added, additively (R-API-9).
  'makeup_withdrawn',
]);

/** A remedy's status as the lists show it: `RemedyView`'s, never `lapsed` (004:T028). */
export const listedRemedyStatus = z.enum([
  'awaiting_choice',
  'proposed',
  'counter_proposed',
  'frozen',
  'booked',
  'refund_case',
  // 003:T131 (Q-8a): its make-up withdrawn by the teacher's dispute, until the ruling; additive.
  'held',
]);

/**
 * 003:T112 (FR-POSTPONE-5, DEC-90): the postponement that moved a session, as `sessions.get` and the
 * lists show it: which party postponed it, its reason (the party's own text, 1 to 500 characters,
 * as a cancellation request's) and when. Both parties read it; the other party is shown it on
 * screen through the live channel, with no push.
 */
export const sessionPostponement = z.object({
  by: z.enum(['teacher', 'student']),
  reason: z.string().min(1).max(500),
  at: z.iso.datetime(),
});

/**
 * One session as a list shows it: `checkout.status`' session with its status (FR-393), and its id
 * (004:T020; specs/004-sessions/contracts/app-surface.md, "Phase 2's lists, widened additively"), so
 * the phone opens the session's pre-session screen from it. A disputed session's status is
 * `disputed`; the outcome frozen beside it is never answered (R-308).
 */
export const listedSession = enrollmentSession.extend({
  sessionId: z.uuid(),
  status: sessionStatus,
  // 004:T021 (FR-456, FR-495): a cancellation request is pending on the session now, its session
  // still scheduled and not started (specs/004-sessions/contracts/app-surface.md, "Phase 2's lists").
  pendingCancellation: z.boolean(),
  // 004:T026 (FR-473, FR-495): the session is disputed, its status `disputed`
  // (specs/004-sessions/contracts/app-surface.md, "Phase 2's lists").
  disputed: z.boolean(),
  // 004:T028 (FR-495): the session's remedy, by its status, absent while it has none; a `lapsed`
  // one is never shown (specs/004-sessions/contracts/app-surface.md, "Phase 2's lists", `remedyStatus?`).
  remedyStatus: listedRemedyStatus.optional(),
  // 003:T112 (FR-POSTPONE-5; the coordinator's Q1 (a), 2026-11-19): the postponement that moved the
  // session, absent while none did, so both enrollment screens show it from their own read.
  // Additive (R-API-9).
  postponement: sessionPostponement.optional(),
  // 006:T029 (B-FA; the owner's Q-p9 (a), «موافق», 2026-12-01; SRS DEC-118, Q-10 (a)): true on the
  // assessment session whose «did not happen» claim was agreed, by `sessions.get`'s own rule
  // (`notHeldAgreedOf`), so a list shows «لم تتم (باتفاق الطرفين)»; absent on every other session.
  // Additive (R-API-9).
  notHeldAgreed: z.boolean().optional(),
  // 003:T140 (SRS DEC-134; FR-390, FR-391 as amended; the notes item 50أ2 ب6): the time both parties
  // were connected together, `sessions.simultaneous_connected_seconds` once the session is evaluated
  // (FR-SESS-18), so the past session's page shows it; absent before the evaluation and on a disputed
  // session (R-308). Additive (R-API-9).
  attendedSeconds: z.int().nonnegative().optional(),
  // 003:T140 B5 (the owner's (ب) of 2026-12-13): whether the session counts towards the package, by
  // sessions' one rule (`sessionConsumed`: `done`, `student_no_show`, a disputed session by its frozen
  // outcome), so the details' bar counts as `completed` and `remaining` do. It reveals nothing new: both
  // parties already read those totals. Absent from an older server. Additive (R-API-9).
  counts: z.boolean().optional(),
});

/**
 * The most sessions an enrollment holds: a programme's offer and its assessment (006, B-P4's
 * conflict check, Q-4 (a), the owner, 2026-11-25). A fixed package's count stays bounded by
 * `MAX_SESSION_COUNT` where it is written; the outputs only read the snapshot.
 */
export const MAX_ENROLLMENT_SESSION_COUNT = MAX_PROGRAMME_SESSION_COUNT + 1;

/** The package line an enrollment shows, from its snapshot: subject, track, sessions, minutes. */
export const enrollmentTerms = z.object({
  subject: subjectSummary,
  track: packageTrack,
  // 006 (Q-4 (a)): was `MAX_SESSION_COUNT` (52), which refused a programme of more than 51 offered
  // sessions on every read that answers it (the enrollment reads, the admin payment detail).
  sessionCount: z.int().min(1).max(MAX_ENROLLMENT_SESSION_COUNT),
  sessionDurationMinutes: sessionLengthMinutes,
  /**
   * 003:T135 (FR-358 as amended): the riwaya of the list of the approved ijazah the enrollment's
   * package names, which the line says «إجازة برواية …»; absent otherwise. Additive.
   */
  riwaya: riwayaSummary.exactOptional(),
});

/** A count of sessions the server derived (FR-392). */
const sessionTally = z.int().nonnegative();

/**
 * Where an enrollment stands, derived from its sessions (FR-392): the next session not yet over
 * and the last by sequence number, absent while it has none; the sessions not yet over, those
 * consumed, and those the package still owes.
 */
export const enrollmentProgress = z.object({
  next: listedSession.optional(),
  last: listedSession.optional(),
  upcoming: sessionTally,
  completed: sessionTally,
  remaining: sessionTally,
});

/** A page of the ended tab starts after this enrollment; the active tab is one page. */
export const enrollmentListCursor = z.uuid();

export const enrollmentsListInput = z.object({
  tab: enrollmentListTab,
  cursor: enrollmentListCursor.optional(),
});

/**
 * The other party of an enrollment as Phase 2's lists name them (T007, `003:T090`; FR-426;
 * specs/004-sessions/contracts/README.md, "A deleted party"). A party whose account was deleted
 * has no name (FR-141 erased it): `displayNameOrNull` null and `deleted` true, and the phone draws
 * its stand-in. Added beside `displayName`, which the contract gate keeps a string (R-API-9; the
 * note under T007 of specs/004-sessions/tasks.md). A later output naming a party is new and
 * answers `{ displayName: string | null, deleted: boolean }` instead.
 */
export const listedPartyName = z.object({
  /**
   * @deprecated Since T007: read `displayNameOrNull` and `deleted`. `''` for a deleted party, so
   * an older phone draws no name; it stays published until the contract gate has a path to
   * deprecate and then remove a field (R-API-9).
   */
  displayName: z.string(),
  /** The party's display name; null for a deleted party. */
  displayNameOrNull: z.string().nullable(),
  /** The party's account was deleted (FR-426). */
  deleted: z.boolean(),
});

/** One of the student's enrollments (FR-390). */
export const studentEnrollmentItem = z.object({
  enrollmentId: z.uuid(),
  teacher: z.object({ teacherId: z.uuid(), ...listedPartyName.shape }),
  summary: enrollmentTerms,
  status: enrollmentStatus,
  ...enrollmentProgress.shape,
  /**
   * 004:T074 (FR-506; DEC-69, Q11 (a); the note under T074, Q-O1 (a), Q-R7 (a), N3, N4): the
   * enrollment is paused to the other party: by a teacher's suspension (`confirmed`, its
   * `teacher_suspended` case open), or closed by a ban or a revocation while its slot is held. A
   * paused item carries no reason and no session (no `next`, no `last`, the detail's `sessions`
   * empty), its three counts kept; its status and its tab are unchanged. Additive (R-API-9).
   */
  paused: z.boolean(),
  /**
   * 004:T082 (FR-513; SRS FR-CANCEL-10, DEC-68): present on an enrollment an administrator ended
   * directly, with the reason both parties are shown; never the internal note. Additive (R-API-9).
   */
  endedByAdmin: z.object({ reason: z.string() }).optional(),
  /**
   * 006:T019 (B-P4's conflict check, Q-3 (a), Q-5 (b), the owner, 2026-11-25): present on a
   * programme's enrollment, its state, `payBy` and the reminder's instant, so the card and the detail
   * know it and read `programme.get`. Additive (R-API-9).
   */
  programme: enrollmentProgramme.optional(),
  /**
   * 006:T052 (SRS DEC-146; FR-803): on the ended tab's items, whether the student may book this
   * teacher again on this enrollment's track with no assessment now: the track's book-again switch on,
   * the teacher open to this student's booking with an active programme package on the track, and an
   * assessment already held (FR-761, FR-791). It says no reason when false; absent elsewhere, and from
   * a server that does not answer it: the button is hidden then. Additive (R-API-9).
   */
  bookAgainOpen: z.boolean().optional(),
});

/** The tab's items, active ones by next session; a cursor while more ended ones remain. */
export const enrollmentsListOutput = z.object({
  items: z.array(studentEnrollmentItem),
  nextCursor: enrollmentListCursor.optional(),
});

export const enrollmentsGetInput = z.object({ enrollmentId: z.uuid() });

/** The enrollment and every session of it by sequence number (FR-390). */
export const enrollmentsGetOutput = studentEnrollmentItem.extend({
  sessions: z.array(listedSession),
  /**
   * 004:T060 (FR-452; app-surface.md, `complaintOpen`): whether the student's complaint of the
   * teacher's absence is open, so the button reads «شكوتك قيد المراجعة»; additive (R-API-9).
   */
  complaintOpen: z.boolean(),
  /**
   * 005:T006 (FR-608; app-surface.md, «Enrollment reads gain»): the enrollment's latest ijazah
   * request, null without one; the rejection's reason is the teacher's, never the student's.
   */
  ijazahRequest: enrollmentIjazahRequest.omit({ reason: true }).nullable(),
});

// 003:T137 (SRS DEC-134; FR-390, FR-415, FR-416 as amended and new; the notes items 15, 16, 47, 53,
// 54): `enrollments.home`, the student's home in one read over the student's own active enrollments.
// «مطلوب منك» (FR-415): every row waiting on the student with its real deadline, a payment first and
// then the nearest deadline; the phone shows its first 3 (`NEEDS_YOU_ROWS`) and «عرض الكل (n)» the rest.
// The hero: the one nearest session, until it ends, with its enrollment's sessions as T140's count
// reads them («الحلقة N من M», Q2 (a)) and its join period. «مواعيدك القادمة»: the next
// `HOME_NEXT_SESSIONS` after it. `enrolled` false draws the first-time home (FR-416). Additive.

/** The sessions «مواعيدك القادمة» shows after the hero (the notes items 53, 54; a code constant). */
export const HOME_NEXT_SESSIONS = 3;

/** A session's join period, as `sessions.get` answers it: from the early-join lead to its end. */
export const sessionJoinPeriod = z.object({
  opensAt: z.iso.datetime(),
  closesAt: z.iso.datetime(),
});

/**
 * What waits on the student (FR-415): the rest after the assessment (`pay_offer`) and a renewal
 * (`pay_renewal`), each by its `pay_by_at`; a make-up time to pick (`pick_makeup`), by when the
 * choice closes; the teacher's move request (`answer_move`) and weekly-time change
 * (`answer_time_change`), each by when it lapses.
 */
export const studentHomeRowKind = z.enum([
  'pay_offer',
  'pay_renewal',
  'pick_makeup',
  'answer_move',
  'answer_time_change',
  // R3 integration (Q-D1 (a), the owner's word): a month's instalment, by its due point, while the
  // student may pay it by hand (`programme.get`'s `renewOpen`); a payment, shown first.
  'pay_month',
]);

const homeTeacher = z.object({ teacherId: z.uuid(), ...listedPartyName.shape });

/** One row of the student's «مطلوب منك»: its kind, enrollment, teacher, package and deadline. */
export const studentHomeRow = z.object({
  kind: studentHomeRowKind,
  enrollmentId: z.uuid(),
  teacher: homeTeacher,
  summary: enrollmentTerms,
  /** The session the row is about: the one asked to be moved, or the one a make-up is owed for. */
  session: listedSession.optional(),
  dueAt: z.iso.datetime(),
});

/** A session of the student's home, with its enrollment, teacher and package line. */
export const studentHomeSession = listedSession.extend({
  enrollmentId: z.uuid(),
  teacher: homeTeacher,
  summary: enrollmentTerms,
});

/** What T140's count reads of a session (`enrollmentProgress`): its start, status, and if it counts. */
export const homePlacedSession = z.object({
  startsAt: z.iso.datetime(),
  status: sessionStatus,
  counts: z.boolean().optional(),
});

/** The hero: the nearest session, its enrollment's sessions, and its join period. */
export const studentHomeHero = studentHomeSession.extend({
  placed: z.array(homePlacedSession),
  join: sessionJoinPeriod,
});

export const enrollmentsHomeOutput = z.object({
  /** An enrollment is on the student's active tab; false draws the first-time home (FR-416). */
  enrolled: z.boolean(),
  /**
   * 005:T047 (decision 11): the oldest ijazah request waiting for the student's name, with or without
   * a running enrollment. A field of its own: an installed app stops at a row kind it does not know.
   */
  certificateNameWanted: z.object({ enrollmentId: z.uuid(), teacher: homeTeacher }).optional(),
  /**
   * 004:T106 (decision 7; M7): the teacher's claim that the assessment did not happen, waiting on the
   * student's answer until `answerBy` (`assessment_not_held_answer_hours` after the claim); the one
   * nearest its end. A field of its own, as `certificateNameWanted`, never a row kind.
   */
  assessmentClaimWaiting: z
    .object({
      enrollmentId: z.uuid(),
      sessionId: z.uuid(),
      startsAt: z.iso.datetime(),
      teacher: homeTeacher,
      answerBy: z.iso.datetime(),
    })
    .optional(),
  /**
   * 002:T233 (diff A G10; the owner's yes, round 2, 1): the programme waiting on the teacher's offer
   * (the assessment held, `awaiting_offer`) and the instant the offer is due by; the one due first. A
   * field of its own, as `certificateNameWanted`, never a row kind (R-API-9).
   * 006:T079 (SRS DEC-183): it stays past `offerDueAt`, the offer late, while one may still be sent;
   * `offerClosesAt`, absent while its time is open; `reportedAt`, the student's report. Additive.
   */
  awaitingOffer: z
    .object({
      enrollmentId: z.uuid(),
      teacher: homeTeacher,
      offerDueAt: z.iso.datetime(),
      offerClosesAt: z.iso.datetime().optional(),
      reportedAt: z.iso.datetime().optional(),
    })
    .optional(),
  required: z.array(studentHomeRow),
  hero: studentHomeHero.optional(),
  upcoming: z.array(studentHomeSession).max(HOME_NEXT_SESSIONS),
});

export type EnrollmentListTab = z.infer<typeof enrollmentListTab>;
export type SessionStatus = z.infer<typeof sessionStatus>;
export type SessionPostponement = z.infer<typeof sessionPostponement>;
export type ListedSession = z.infer<typeof listedSession>;
export type EnrollmentTerms = z.infer<typeof enrollmentTerms>;
export type ListedPartyName = z.infer<typeof listedPartyName>;
export type EnrollmentProgress = z.infer<typeof enrollmentProgress>;
export type EnrollmentsListInput = z.infer<typeof enrollmentsListInput>;
export type StudentEnrollmentItem = z.infer<typeof studentEnrollmentItem>;
export type EnrollmentsListOutput = z.infer<typeof enrollmentsListOutput>;
export type EnrollmentsGetInput = z.infer<typeof enrollmentsGetInput>;
export type EnrollmentsGetOutput = z.infer<typeof enrollmentsGetOutput>;
export type SessionJoinPeriod = z.infer<typeof sessionJoinPeriod>;
export type StudentHomeRowKind = z.infer<typeof studentHomeRowKind>;
export type StudentHomeRow = z.infer<typeof studentHomeRow>;
export type StudentHomeSession = z.infer<typeof studentHomeSession>;
export type HomePlacedSession = z.infer<typeof homePlacedSession>;
export type StudentHomeHero = z.infer<typeof studentHomeHero>;
export type EnrollmentsHomeOutput = z.infer<typeof enrollmentsHomeOutput>;
