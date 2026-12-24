// T011 of specs/004-sessions: the `sessions` namespace of the user surface, `sessions.get` and
// `sessions.join` (specs/004-sessions/contracts/app-surface.md, "`sessions`"; FR-431, FR-432,
// FR-434, FR-435, FR-494, FR-499).
//
// The caller names the session, never who asks or of what gender (R-GENDER-4): a session the caller
// is not a party of, one whose counterparty is of the other gender by the server's records, and one
// that does not exist answer one `NOT_FOUND` (R-GENDER-2). A session carries its local date, local
// start and zone beside its instants, so the phone shows it in the session's zone and the viewer's
// (FR-494, ADR 0009 D5); the join's period is answered as two instants. The counterparty is named as
// every new output of this phase names a party, `{ displayName: string | null, deleted: boolean }`
// (contracts/README.md, "A deleted party"; the note under T007), with its user id for the report
// and flag sheet (005:T021, Q-T4 (a)), and by nothing else: no date of
// birth, minor flag, document or dispute history reaches the other party (R-HONEST-4, FR-499).
//
// `cancellation`, `remedy`, `dispute`, `canRaiseDispute` and `disputeClosesAt` are optional: T021,
// T028 and T026 fill them, so an answer without them parses today and after (R-API-9).
// `RemedyView` is declared here, as the contract defines it, for `remedy` and for T028's procedures.
//
// `sessions.join` answers the provider's address (`serverUrl`, from the video adapter: the note
// under T011, K1), the token the phone presents there, and the instant the token stops opening a
// connection: the session's scheduled end (R-302). The token is never logged (R-SEC-2).
import { z } from 'zod';

import { idempotencyKey } from './idempotency-key.js';
import { calendarDate, timeZone } from './onboarding.js';
import { sessionPostponement, sessionStatus } from './enrollments.js';
import { sessionLengthMinutes } from './packages.js';
import { slotStartTimeLocal } from './slots.js';
import { typedText } from './text.js';

/** A session, as the caller names it. */
export const sessionsGetInput = z.object({ sessionId: z.uuid() });

/** The session to join, as the caller names it. */
export const sessionsJoinInput = z.object({ sessionId: z.uuid() });

/**
 * A party of a session as this phase names it (contracts/README.md, "A deleted party"; FR-426): a
 * deleted account has no name, and the phone draws its stand-in.
 */
export const sessionParty = z.object({
  /**
   * 005:T021 (FR-611, FR-614; Q-T4 (a)): the party's user id, which the report and flag sheet names;
   * the server still checks the pairing. A deleted party's too: an id is no name, as a student's
   * `teacher.teacherId` stays (`enrollments.ts:123`). Additive (R-API-9).
   */
  userId: z.uuid(),
  /** The party's display name; null for a deleted party. */
  displayName: z.string().nullable(),
  /** The party's account was deleted (FR-426). */
  deleted: z.boolean(),
});

/** A time a remedy offers, in the session's terms (FR-494). */
const remedyTime = z.object({
  localDate: calendarDate,
  startTimeLocal: slotStartTimeLocal,
  timezone: timeZone,
  startsAt: z.iso.datetime(),
});

/**
 * 003:T130 (SRS DEC-111; ERD §15 rule 87): where a remedy's make-up is placed, on the teacher's
 * make-up-only times (booked at once, `sessions.remedy.book`) or on the system's proposal (FR-464),
 * and why one offered from B-MK on fell back to the proposal (FR-MAKEUP-3 as amended).
 */
export const remedyPlacement = z.enum(['makeup_times', 'proposal']);
// 004:T091 (R3; the owner's B2 (a) of 2026-12-14): `teacher_absent_none_free`, a Teacher-No-Show's
// with no free make-up time at all, recorded against the teacher; added, additively (R-API-9).
export const remedyFallbackReason = z.enum([
  'no_free_occurrence',
  'too_few_times',
  'teacher_absent_none_free',
]);

/** A remedy as the parties see it (app-surface.md, `RemedyView`); never a `lapsed` one. */
export const remedyView = z.object({
  status: z.enum([
    'awaiting_choice',
    'proposed',
    'counter_proposed',
    'frozen',
    'booked',
    'refund_case',
    // 003:T131 (SRS FR-MAKEUP-1 as amended, Q-8a): the teacher's dispute withdrew its make-up; the
    // ruling offers it again or lets it lapse. Added, additively (R-API-9).
    'held',
  ]),
  kind: z.enum(['makeup', 'refund']),
  offeredAt: z.iso.datetime(),
  choiceClosesAt: z.iso.datetime(),
  proposal: remedyTime.optional(),
  /** The pending counter-proposal only; `answerClosesAt` computed when read (D1). */
  counter: remedyTime.extend({ answerClosesAt: z.iso.datetime() }).optional(),
  canChooseRefund: z.boolean(),
  makeupSessionId: z.uuid().optional(),
  /** 003:T130 (Q-9 (a)): where the make-up is placed; optional, additive (R-API-9). */
  placement: remedyPlacement.optional(),
  /** 003:T130: why a `proposal` remedy offered from B-MK on fell back; absent otherwise. */
  fallbackReason: remedyFallbackReason.optional(),
});

/**
 * 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-756; the owner's Q-10 (a) of 2026-12-01):
 * an agreed «the session did not happen» on this session (`programmes.not_held_session_id` the
 * session and `not_held_answer = 'agreed'`). The session keeps `cancelled_by_agreement`; the phones
 * and the panel label it «ماتمّتش (باتفاق الطرفين)» from this field: the party who said it did not
 * happen (`by`), the reason they wrote (1 to 500 characters, as a postponement's) and when the other
 * party agreed. Null or absent on any other session.
 */
export const sessionNotHeldAgreed = z.object({
  by: z.enum(['teacher', 'student']),
  reason: z.string().trim().min(1).max(500),
  answeredAt: z.iso.datetime(),
});

/**
 * B-FA lane x (T030; Q-p1, the owner's «موافق», 2026-12-01): a «did not happen» claim still waiting
 * for the other party's answer, as `sessions.get` shows it (`programmes.not_held_*`, rule 91).
 */
export const sessionNotHeldClaim = z.object({
  by: z.enum(['teacher', 'student']),
  reason: z.string().trim().min(1).max(500),
  claimedAt: z.iso.datetime(),
  answerBy: z.iso.datetime(),
  /**
   * 002:T247 (batch DC-B; SRS DEC-118 as amended): the new time the claim asks for, held for it until
   * `answerBy`; absent on a claim that names none. Additive (R-API-9).
   */
  requested: z
    .object({
      localDate: calendarDate,
      startTimeLocal: slotStartTimeLocal,
      timezone: timeZone,
      startsAt: z.iso.datetime(),
    })
    .optional(),
});

// ---------------------------------------------------------------------------------------------
// R3 004:T095 (SRS DEC-146; FR-453, FR-476, FR-495 as amended; the owner's decision of 2026-12-11
// and Q-E2 (a) of 2026-12-14): the administration's note, shown to both parties with the outcome.
// A session's latest dispute carries, once closed, whether the raiser's dispute was accepted
// (`upheld` and a dismissal are not; `re_marked`, `no_show_recorded` and `compensation_ordered`
// are) and the administrator's note; neither while it is open. An enrollment's latest decided
// complaint, read by either party (`sessions.complaint.decision`): the enrollment goes on (a
// dismissal) or ended, with the note. Additive only once merged (R-API-9).
// ---------------------------------------------------------------------------------------------

/** A ruling's outcome as the parties read it, for the dispute's raiser. */
export const disputeOutcome = z.enum(['accepted', 'not_accepted']);

/** A session's latest dispute (T026), with R3 T095's outcome and note once it is closed. */
export const sessionDisputeView = z.object({
  status: z.enum(['open', 'resolved', 'dismissed']),
  raisedByMe: z.boolean(),
  closesAt: z.iso.datetime(),
  /** R3 T095: absent while open, and on a ruling that names a party (`party_*`). */
  outcome: disputeOutcome.optional(),
  /** R3 T095: the administrator's note, absent while open. */
  note: z.string().min(1).optional(),
});

/** `sessions.complaint.decision`: the enrollment whose complaint. */
export const sessionsComplaintDecisionInput = z.object({ enrollmentId: z.uuid() });

/** The enrollment's latest decided complaint; absent while none is decided. */
export const sessionsComplaintDecisionOutput = z.object({
  decision: z
    .object({
      /** `continued`: closed with the enrollment going on; `ended`: the enrollment ended. */
      outcome: z.enum(['continued', 'ended']),
      note: z.string().min(1),
      decidedAt: z.iso.datetime(),
    })
    .optional(),
});

export type DisputeOutcome = z.infer<typeof disputeOutcome>;
export type SessionDisputeView = z.infer<typeof sessionDisputeView>;
export type SessionsComplaintDecisionInput = z.infer<typeof sessionsComplaintDecisionInput>;
export type SessionsComplaintDecisionOutput = z.infer<typeof sessionsComplaintDecisionOutput>;

/** The pre-session screen's data (FR-434), and what the session's later screens add to it. */
/**
 * 004:T090 (R3, the owner's (أ) of 12/14): the reason both reads answer for a move request sent
 * with none, so the field stays required (R-API-9); never an empty string.
 */
export const MOVE_REQUEST_NO_REASON_TEXT = 'لم يُذكر سبب';

export const sessionsGetOutput = z.object({
  sessionId: z.uuid(),
  enrollmentId: z.uuid(),
  sequenceNumber: z.int().positive(),
  /** The session this one makes up for, when it is a make-up (ADR 0018 D3). */
  makeupFor: z.object({ sequenceNumber: z.int().positive() }).optional(),
  localDate: calendarDate,
  startTimeLocal: slotStartTimeLocal,
  timezone: timeZone,
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  lengthMinutes: sessionLengthMinutes,
  /** `disputed` while disputed: the frozen outcome is not shown to the parties. */
  status: sessionStatus,
  counterparty: sessionParty,
  /** From `startsAt − early_join_lead_minutes` until `endsAt` (FR-431). */
  join: z.object({ opensAt: z.iso.datetime(), closesAt: z.iso.datetime() }),
  /**
   * T021. 004:T090 (SRS DEC-132; FR-495 as amended): the move request. `reason` always, required as
   * before (R-API-9): `MOVE_REQUEST_NO_REASON_TEXT` when none was sent; `requested`, its new time («القديم ← الجديد», the old being the session's own), once
   * chosen; `expiresAt` its lapse (`move_request_notice_hours` before the earlier of the two
   * times), the answer's deadline («ردّ قبل …»).
   */
  cancellation: z
    .object({
      requestId: z.uuid(),
      requestedByMe: z.boolean(),
      reason: z.string().min(1).max(500),
      status: z.enum(['pending', 'accepted', 'declined', 'expired']),
      expiresAt: z.iso.datetime(),
      requested: z
        .object({
          localDate: calendarDate,
          startTimeLocal: slotStartTimeLocal,
          timezone: timeZone,
          startsAt: z.iso.datetime(),
        })
        .optional(),
    })
    .optional(),
  /** T028. */
  remedy: remedyView.optional(),
  /** T026. */
  dispute: sessionDisputeView.optional(),
  /** T026. */
  canRaiseDispute: z.boolean().optional(),
  /** T026. */
  disputeClosesAt: z.iso.datetime().optional(),
  /**
   * T065: whether the counterparty is in the room by the recorded participant events (R-304's
   * per-connection rule; research R-324, item 6); a hint, never a decision, and no provider call.
   */
  counterpartyInRoom: z.boolean(),
  /**
   * 004:T109 (SRS DEC-189): what the room tells a party who is alone in it; absent once the session is
   * no longer `scheduled`. An entry counts until `entryUntil`; whoever is alone is counted present when
   * still there at `stayUntil`. `enteredInTime` and `stayed` are the caller's own, `met` whether the two
   * have been together long enough for the session to count. A hint: the evaluation decides. Additive.
   * 004:T110 (SRS DEC-193): `countsIfMet`, the caller entered by `stayUntil`, the last entry that holds
   * the session with the other; absent from an older server. Additive (R-API-9).
   */
  attendance: z
    .object({
      entryUntil: z.iso.datetime(),
      stayUntil: z.iso.datetime(),
      enteredInTime: z.boolean(),
      countsIfMet: z.boolean().optional(),
      stayed: z.boolean(),
      met: z.boolean(),
    })
    .optional(),
  /**
   * 003:T112 (FR-POSTPONE-5, DEC-90): the postponement that moved this session, absent while none
   * did (`sessionPostponement`, the lists' shape). Additive (R-API-9).
   */
  postponement: sessionPostponement.optional(),
  /** 006:T029 (Q-10 (a)): the agreed claim, `sessionNotHeldAgreed`. Additive (R-API-9). */
  notHeldAgreed: sessionNotHeldAgreed.nullable().optional(),
  /**
   * 006:T029 (SRS DEC-118, FR-755): on a programme's assessment awaiting the offer, whether the
   * caller's party may still postpone it (once per party); absent on other sessions. Additive (R-API-9).
   */
  assessmentPostponeOpen: z.boolean().optional(),
  /**
   * B-FA lane x (T030; Q-p1): the «did not happen» claim on this session still waiting for its
   * answer, to both parties: who made it, the reason, when, and the answer's deadline (`answerBy`,
   * the claim + `assessment_not_held_answer_hours`, or 002:T247 `first_session_lead_hours` before the
   * new time it asks for when that is earlier: the answer's own window); null once answered or from
   * `answerBy`, and on any other session. Additive (R-API-9).
   */
  notHeldClaim: sessionNotHeldClaim.nullable().optional(),
  /**
   * 006:T029 (B-FA lane k; the owner's «أيوة الاتنين» on lane p's Q-p10 (a), 2026-12-01): whether a
   * «did not happen» claim by the caller on this session would be admitted now, by the claim's own
   * rules (`claimRefusalOf`): a held session of the assessment's chain, before
   * `assessment_not_held_claim_hours` from its scheduled end by the database's clock and before the
   * awaited offer's deadline (review 3, L2-3), the programme awaiting its offer, no claim yet on the assessment (waiting, refused or agreed), no open dispute,
   * both accounts active; false on any other session. Additive (R-API-9).
   */
  notHeldClaimOpen: z.boolean().optional(),
  /**
   * B-FA lane x (T030; Q-p2): to the student of a programme's assessment awaiting its offer, after
   * the teacher's postponement with no new time booked, the instant `programme.noSuitableTime` is
   * admitted from (the start of the Cairo day `assessment_no_time_cancel_days` after the
   * postponement's; the server's `no_time_wait_not_passed` rule), so the phone reads no setting;
   * null otherwise and to the teacher. Additive (R-API-9).
   */
  noTimeCancelOpensAt: z.iso.datetime().nullable().optional(),
});

/**
 * 004:T084: 32 bytes in base64, read without decoding (the phone has no `Buffer`): 43 characters and
 * one `=`, which only a 32-byte value gives (31 bytes end `==`, 33 bytes in no `=`).
 */
const MEDIA_KEY_BASE64 = /^[A-Za-z0-9+/]{43}=$/;

/** What the phone connects with (FR-431): bound to this session and this caller (R-GENDER-7). */
export const sessionsJoinOutput = z.object({
  sessionId: z.uuid(),
  /** The provider's address, from the server (R-302): never built into the app. */
  serverUrl: z.string().min(1),
  /** Opaque to the app; never logged (R-SEC-2). */
  token: z.string().min(1),
  /** The session's scheduled end: the token opens no connection after it (R-302). */
  validUntil: z.iso.datetime(),
  /**
   * 004:T084 (SRS DEC-102, NFR-SEC-13): the session's media key, 32 bytes in base64, the same for
   * both participants and no other session's; the phone encrypts the room's media with it, so the
   * provider forwards frames it cannot read. Kept in memory only; never logged (R-SEC-2).
   * Additive (R-API-9).
   */
  mediaKey: z.base64().regex(MEDIA_KEY_BASE64),
});

// 004:T084 (SRS DEC-105; the note under T084, Q-5 (a)): `sessions.encryptionFailed`, a participant's
// phone that could not set the session's media key or turn its encryption on, said once per failed
// join. The caller names the session and nothing else: the side that failed is the server's reading
// of the caller (R-GENDER-4). It answers nothing.
export const sessionsEncryptionFailedInput = z.object({ sessionId: z.uuid() });
export const sessionsEncryptionFailedOutput = z.void();

export type SessionsGetInput = z.infer<typeof sessionsGetInput>;
export type SessionsJoinInput = z.infer<typeof sessionsJoinInput>;
export type SessionParty = z.infer<typeof sessionParty>;
export type RemedyView = z.infer<typeof remedyView>;
export type SessionsGetOutput = z.infer<typeof sessionsGetOutput>;
export type SessionsJoinOutput = z.infer<typeof sessionsJoinOutput>;
export type SessionsEncryptionFailedInput = z.infer<typeof sessionsEncryptionFailedInput>;

// ---------------------------------------------------------------------------------------------
// T021: `sessions.cancellation` (contracts/app-surface.md, "`sessions.cancellation`"; FR-456 to
// FR-458). Either party asks to cancel a scheduled session not yet started, with a reason, keyed by
// the kernel's idempotency (`idempotent-procedures.ts`); the counterparty accepts or declines.
// The request expires at the session's start (`expiresAt`), read so from that instant whatever its
// row says (FR-458). The caller names the session or the request and nothing else (R-GENDER-4).
//
// 004:T090 (SRS DEC-132; FR-456, FR-458 and FR-515 as amended): the request is «طلب نقل حلقة
// واحدة». The student names its new time on sending, the teacher's request names none and the
// student names it on accepting, each by a make-up-only time and its local date, never an instant or
// a zone (R-TIME-6), from `moveOptions`; the reason is optional (kept when sent). `expiresAt` is its
// lapse: `move_request_notice_hours` before the earlier of the session's and the new time. Refused
// `CONFLICT` with `details.cause` one of `sessionsMoveRefusalCause`; a time not offered
// `SLOT_NOT_OFFERED`; sent later than the notice before the session, or answered at or after the
// lapse, `CANCELLATION_EXPIRED`.
// ---------------------------------------------------------------------------------------------

/**
 * A participant's reason, at most: a cancellation request's (FR-CANCEL-1) and a dispute's (T026),
 * one bound for both; never blank (ERD §15 rule 45).
 */
export const PARTICIPANT_REASON_MAX_LENGTH = 500;

export const sessionsCancellationRequestInput = z.object({
  sessionId: z.uuid(),
  /** 004:T090: optional, kept when sent. */
  reason: typedText({ min: 1, max: PARTICIPANT_REASON_MAX_LENGTH }).optional(),
  /** 004:T090: the new time, the student's request only: a make-up-only time and its local date. */
  makeupTimeId: z.uuid().optional(),
  localDate: calendarDate.optional(),
  idempotencyKey,
});

/** The request, pending until it is answered or the session starts. */
export const sessionsCancellationRequestOutput = z.object({
  requestId: z.uuid(),
  status: z.literal('pending'),
  expiresAt: z.iso.datetime(),
});

export const sessionsCancellationAnswerInput = z.object({
  requestId: z.uuid(),
  accept: z.boolean(),
  /** 004:T090: the new time the student picks on accepting the teacher's request. */
  makeupTimeId: z.uuid().optional(),
  localDate: calendarDate.optional(),
});

/** The answer: accepted cancels the session by agreement (FR-457); declined leaves it (FR-458). */
export const sessionsCancellationAnswerOutput = z.object({
  requestId: z.uuid(),
  status: z.enum(['accepted', 'declined']),
  sessionStatus: sessionStatus,
});

export type SessionsCancellationRequestInput = z.infer<typeof sessionsCancellationRequestInput>;
export type SessionsCancellationRequestOutput = z.infer<typeof sessionsCancellationRequestOutput>;
export type SessionsCancellationAnswerInput = z.infer<typeof sessionsCancellationAnswerInput>;
export type SessionsCancellationAnswerOutput = z.infer<typeof sessionsCancellationAnswerOutput>;

/**
 * 004:T090: why a move request was refused, as `CONFLICT`'s `details.cause`: the move request
 * turned off (`move_request_enabled` 0; requests already sent go on), the party's requests on the
 * enrollment in the rolling week at `move_requests_per_week`, or no free make-up-only occurrence
 * («لا توجد مواعيد تعويض متاحة الآن»).
 */
export const sessionsMoveRefusalCause = z.enum(['feature_off', 'weekly_limit', 'no_makeup_time']);
export type SessionsMoveRefusalCause = z.infer<typeof sessionsMoveRefusalCause>;

// T026 of specs/004-sessions: `sessions.dispute.raise` (contracts/app-surface.md, "`sessions.dispute`";
// FR-473, FR-474; research R-308). Either participant disputes a session of theirs with a reason,
// from its scheduled end, before the evaluation too, until `dispute_window_hours` after it; keyed by
// the client's idempotency key (`idempotent-procedures.ts`), so a retry answers the first result.
// The reason is the participant's own text, bounded as a cancellation request's is
// (`PARTICIPANT_REASON_MAX_LENGTH`, 1 to 500 characters), and trimmed before its bounds as a
// cancellation request's is, so a reason of spaces only is refused (the owner's decision of
// 2026-11-10).

/** The session disputed, the participant's reason and the client's idempotency key. */
export const sessionsDisputeRaiseInput = z.object({
  sessionId: z.uuid(),
  reason: typedText({ min: 1, max: PARTICIPANT_REASON_MAX_LENGTH }),
  idempotencyKey,
});

/** The dispute opened: `open` until an administrator resolves it (T034). */
export const sessionsDisputeRaiseOutput = z.object({
  disputeId: z.uuid(),
  status: z.literal('open'),
});

export type SessionsDisputeRaiseInput = z.infer<typeof sessionsDisputeRaiseInput>;
export type SessionsDisputeRaiseOutput = z.infer<typeof sessionsDisputeRaiseOutput>;

// T031 and T032 of specs/004-sessions: `sessions.remedy` (contracts/app-surface.md,
// "`sessions.remedy`"; FR-463 to FR-469; research R-311). The student chooses a make-up or, where a
// refund is owed, a refund (`choose`), accepts the system's proposal (`accept`), reads the times a
// counter-proposal may name (`counterOptions`) and names one (`counter`, keyed by the client's
// idempotency key, `idempotent-procedures.ts`); the teacher accepts or declines it
// (`answerCounter`). The caller names the session and what they chose, never who asks or of what
// gender (R-GENDER-4); a counter names a slot and a local date, never an instant or a zone, which
// are the slot's (R-TIME-6, `003:T077`). Each answers the remedy as `sessions.get` shows it
// (`RemedyView`); `accept` always with its make-up's id.

/** The remedy's session, and the choice the student makes (`refund` only where one is owed, A1). */
export const sessionsRemedyChooseInput = z.object({
  sessionId: z.uuid(),
  choice: z.enum(['makeup', 'refund']),
});
export const sessionsRemedyChooseOutput = remedyView;

/** The remedy's session; its proposal is booked. */
export const sessionsRemedyAcceptInput = z.object({ sessionId: z.uuid() });
/** The remedy booked, with its make-up's session. */
export const sessionsRemedyAcceptOutput = remedyView.extend({ makeupSessionId: z.uuid() });

/** The remedy's session. */
export const sessionsRemedyCounterOptionsInput = z.object({ sessionId: z.uuid() });

/** One time a counter-proposal may name: a teacher's slot on a local date, in the slot's zone. */
export const counterOption = z.object({
  slotId: z.uuid(),
  localDate: calendarDate,
  startTimeLocal: slotStartTimeLocal,
  timezone: timeZone,
  startsAt: z.iso.datetime(),
});
/** Per active slot of the session's length, its first free occurrence at or after the bound (Q5 (a)). */
export const sessionsRemedyCounterOptionsOutput = z.object({ options: z.array(counterOption) });

/** One of the options, by its slot and local date, with the client's idempotency key. */
export const sessionsRemedyCounterInput = z.object({
  sessionId: z.uuid(),
  slotId: z.uuid(),
  localDate: calendarDate,
  idempotencyKey,
});
export const sessionsRemedyCounterOutput = remedyView;

/** The teacher's answer to the pending counter-proposal. */
export const sessionsRemedyAnswerCounterInput = z.object({
  sessionId: z.uuid(),
  accept: z.boolean(),
});
export const sessionsRemedyAnswerCounterOutput = remedyView;

export type SessionsRemedyChooseInput = z.infer<typeof sessionsRemedyChooseInput>;
export type SessionsRemedyChooseOutput = z.infer<typeof sessionsRemedyChooseOutput>;
export type SessionsRemedyAcceptInput = z.infer<typeof sessionsRemedyAcceptInput>;
export type SessionsRemedyAcceptOutput = z.infer<typeof sessionsRemedyAcceptOutput>;
export type CounterOption = z.infer<typeof counterOption>;
export type SessionsRemedyCounterOptionsInput = z.infer<typeof sessionsRemedyCounterOptionsInput>;
export type SessionsRemedyCounterOptionsOutput = z.infer<typeof sessionsRemedyCounterOptionsOutput>;
export type SessionsRemedyCounterInput = z.infer<typeof sessionsRemedyCounterInput>;
export type SessionsRemedyCounterOutput = z.infer<typeof sessionsRemedyCounterOutput>;
export type SessionsRemedyAnswerCounterInput = z.infer<typeof sessionsRemedyAnswerCounterInput>;
export type SessionsRemedyAnswerCounterOutput = z.infer<typeof sessionsRemedyAnswerCounterOutput>;

// 003:T130 (SRS DEC-111, FR-MAKEUP-3 and FR-MAKEUP-4 as amended; B-MK's conflict check §2.2 and
// §2.6, the owner's Q-2, Q-3, Q-6 and Q-11 (a) of 2026-11-29): a remedy placed on the teacher's
// make-up-only times. The student reads every occurrence of the teacher's kept make-up times at least
// the session's length, from the first-session lead (24 hours) or a postponement week's end to the
// horizon (14 days), nearest first (`makeupOptions`): `free` to pick, `taken` (another make-up holds
// it) or `busy` (the student's own session, open hold or programme weekly time, `withOtherTeacher`
// when it is another teacher's), the last two shown faded. Times inside the lead or a postponement's
// week are not answered at all. A `proposal` remedy answers no options. The student books one free
// occurrence at once (`book`, keyed), naming the time and its local date, never an instant or a zone,
// which are the time's (R-TIME-6): a stale or taken one is refused `SLOT_NOT_OFFERED`, the database's
// exclusion `MAKEUP_REFUSED`. Only the session's student asks; the teacher, a stranger and the other
// gender answer one `NOT_FOUND` (R-GENDER-2). No teacher-reachable output carries `busy`.

/** The remedy's session. */
export const sessionsRemedyMakeupOptionsInput = z.object({ sessionId: z.uuid() });

/** One occurrence of a teacher's make-up time, on a local date in the time's own zone. */
export const makeupOption = z.object({
  makeupTimeId: z.uuid(),
  localDate: calendarDate,
  startTimeLocal: slotStartTimeLocal,
  timezone: timeZone,
  startsAt: z.iso.datetime(),
  /** The make-up time's length; the make-up takes the session's, never longer (Q-2 (a)). */
  durationMinutes: sessionLengthMinutes,
  state: z.enum(['free', 'taken', 'busy']),
  /** On a `busy` occurrence only: the student's time there is with another teacher. */
  withOtherTeacher: z.boolean().optional(),
});
/** The occurrences, nearest first; none for a `proposal` remedy. */
export const sessionsRemedyMakeupOptionsOutput = z.object({ options: z.array(makeupOption) });

/** One free occurrence, by its make-up time and local date, with the client's idempotency key. */
export const sessionsRemedyBookInput = z.object({
  sessionId: z.uuid(),
  makeupTimeId: z.uuid(),
  localDate: calendarDate,
  idempotencyKey,
});
/** The make-up booked. */
export const sessionsRemedyBookOutput = z.object({ makeupSessionId: z.uuid() });

export type RemedyPlacement = z.infer<typeof remedyPlacement>;
export type RemedyFallbackReason = z.infer<typeof remedyFallbackReason>;
export type SessionsRemedyMakeupOptionsInput = z.infer<typeof sessionsRemedyMakeupOptionsInput>;
export type MakeupOption = z.infer<typeof makeupOption>;
export type SessionsRemedyMakeupOptionsOutput = z.infer<typeof sessionsRemedyMakeupOptionsOutput>;
export type SessionsRemedyBookInput = z.infer<typeof sessionsRemedyBookInput>;
export type SessionsRemedyBookOutput = z.infer<typeof sessionsRemedyBookOutput>;

// T060 of specs/004-sessions: `sessions.complaint.raise` (contracts/app-surface.md,
// "`sessions.complaint`"; FR-452; research R-322, «The complaint»). The student of a `confirmed`
// enrollment complains of the teacher's absence with a mandatory reason, the participant's own
// text bounded as a dispute's is (1 to 500 characters, trimmed first). One open per enrollment, the
// database holding it: a second is refused `COMPLAINT_OPEN`, the open one's id in `details`. Not
// keyed: the one-open rule answers a retry. The procedure declares its own limit,
// `rate_limit_absence_complaint`, the student as subject.

/** The enrollment complained of and the student's reason. */
export const sessionsComplaintRaiseInput = z.object({
  enrollmentId: z.uuid(),
  reason: typedText({ min: 1, max: PARTICIPANT_REASON_MAX_LENGTH }),
});

/** The complaint opened: `open` until an administrator decides it (`cases.decideComplaint`). */
export const sessionsComplaintRaiseOutput = z.object({
  complaintId: z.uuid(),
  status: z.literal('open'),
});

export type SessionsComplaintRaiseInput = z.infer<typeof sessionsComplaintRaiseInput>;
export type SessionsComplaintRaiseOutput = z.infer<typeof sessionsComplaintRaiseOutput>;

// 003:T112 (SRS §3.8.6, FR-POSTPONE-1 to FR-POSTPONE-5, DEC-86, DEC-90; the owner's Q-1 (a), Q-2 (a)
// and Q-3 (a) of 2026-11-19): `sessions.postpone`. Either party of a `confirmed` enrollment
// postpones its sessions of that enrollment in the coming week, with a reason and without the other
// party's consent, keyed by the kernel's idempotency (`idempotent-procedures.ts`), as a cancellation
// request is. Q-1 (a): the week is the caller's `scheduled` sessions of the enrollment, make-ups
// included, starting from now + the postponement notice to now + 7 days; one nearer than the notice
// stands. Q-2 (a): each is moved to `postponed`, never evaluated, freeing both parties' time, and is
// owed a make-up at once. Q-3 (a): once per postponement interval per party per enrollment, from that
// party's last request on it. The caller names the enrollment and nothing of who asks (R-GENDER-4);
// the reason is bounded and trimmed as a cancellation request's. Refused `CONFLICT` with
// `details.cause` one of `sessionsPostponeRefusalCause`, and `ACCOUNT_RESTRICTED` while either
// party's account is not active (as `sessions.join`), each writing nothing.
//
// 002:T247 (DC-A; SRS DEC-118 as amended 2026-12-19; the owner's round 2, 2): the assessment's
// postponement in one step. On a programme awaiting its offer the caller may name the new time, one
// free occurrence of the teacher's make-up times from `sessions.assessmentPostponeOptions`
// (`makeupTimeId` and `localDate`, both or neither, never an instant or a zone, R-TIME-6); the
// postponement and the make-up on that time are then one request: both written or neither. Refused:
// one of the two without the other `VALIDATION_FAILED` (`details` `makeupTimeId` `required`); a time
// on a postponement that is no assessment's `VALIDATION_FAILED` (`makeupTimeId` `not_allowed`); a
// time not among the free ones inside the window at the request `SLOT_NOT_OFFERED`; a session
// written there meanwhile `MAKEUP_REFUSED`. Without a time (an app before T247) the make-up is
// offered as before.

/** The enrollment, the party's reason and the client's idempotency key. */
export const sessionsPostponeInput = z.object({
  enrollmentId: z.uuid(),
  reason: typedText({ min: 1, max: PARTICIPANT_REASON_MAX_LENGTH }),
  /** 002:T247: the assessment's new time, a make-up time and its local date (both or neither). */
  makeupTimeId: z.uuid().optional(),
  localDate: calendarDate.optional(),
  idempotencyKey,
});

/** The postponement written, and the sessions it moved to `postponed`: at least one. */
export const sessionsPostponeOutput = z.object({
  postponementId: z.uuid(),
  sessionIds: z.array(z.uuid()).min(1),
  /** 002:T247: the make-up booked on the time named; present exactly when one was named. */
  makeup: z.object({ makeupSessionId: z.uuid(), startsAt: z.iso.datetime() }).optional(),
});

/**
 * Why a postponement was refused, as `CONFLICT`'s `details.cause`: the enrollment not `confirmed`
 * (the cause `sessions.complaint.raise` and the administrator's end name), no session of the
 * caller's left to postpone in the week (FR-POSTPONE-1, FR-POSTPONE-3), or the caller's last
 * postponement on the enrollment inside the interval (FR-POSTPONE-4).
 */
export const sessionsPostponeRefusalCause = z.enum([
  'enrollment_not_confirmed',
  'no_session_in_week',
  'interval_not_passed',
  // 006:T029 (SRS DEC-118, FR-755): a party's second postponement of the programme's assessment
  // (session 1 or its make-up, not yet held); once per party, never the 4-week interval.
  'assessment_postponed_once',
  // 003:T138 (R3; SRS DEC-132, FR-418): the postponement without consent turned off
  // (`postponement_enabled` 0); the assessment's own (FR-755) is not refused by it.
  'feature_off',
]);

export type SessionsPostponeInput = z.infer<typeof sessionsPostponeInput>;
export type SessionsPostponeOutput = z.infer<typeof sessionsPostponeOutput>;
export type SessionsPostponeRefusalCause = z.infer<typeof sessionsPostponeRefusalCause>;

// 002:T247 (DC-A; SRS DEC-118 as amended 2026-12-19; the owner's round 2, 2 and his answer (2) of
// 2026-12-19): `sessions.assessmentPostponeOptions`, the times «تأجيل حلقة التقييم» offers, to
// either party of a programme awaiting its offer: the free occurrences of the teacher's make-up
// times, each long enough for the session, from now + `first_session_lead_hours` to now +
// `assessment_reschedule_days`, nearest first, at the database's clock. Empty when none is free,
// when the enrollment is no assessment awaiting its offer, or when no session of it lies in the
// postponement's week: the sheet then says so and keeps «تأجيل الحلقة» off. Both parties read the
// free ones only, never a state (no teacher-reachable output carries the student's other times).
// `windowDays` and `noticeHours` (`assessment_reschedule_days`, `postponement_notice_hours`) are
// for the sheet's lines. A stranger and the other gender answer `NOT_FOUND` (R-GENDER-2).
export const sessionsAssessmentPostponeOptionsInput = z.object({ enrollmentId: z.uuid() });
export const assessmentPostponeTime = z.object({
  makeupTimeId: z.uuid(),
  localDate: calendarDate,
  startTimeLocal: slotStartTimeLocal,
  timezone: timeZone,
  startsAt: z.iso.datetime(),
  /** The make-up time's length; the make-up takes the session's. */
  durationMinutes: sessionLengthMinutes,
});
export const sessionsAssessmentPostponeOptionsOutput = z.object({
  times: z.array(assessmentPostponeTime),
  windowDays: z.int().positive(),
  noticeHours: z.int().positive(),
});
export type SessionsAssessmentPostponeOptionsInput = z.infer<
  typeof sessionsAssessmentPostponeOptionsInput
>;
export type AssessmentPostponeTime = z.infer<typeof assessmentPostponeTime>;
export type SessionsAssessmentPostponeOptionsOutput = z.infer<
  typeof sessionsAssessmentPostponeOptionsOutput
>;

// ---------------------------------------------------------------------------------------------
// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-756; the owner's Q-10 (a) and Q-13 (a) of
// 2026-12-01): «الجلسة ماتمّتش», `sessions.assessmentNotHeld.claim` and `.answer`, each keyed by the
// kernel's idempotency (`idempotent-procedures.ts`) under `rate_limit_assessment_not_held`. Either
// party of a programme's assessment (session 1 or its make-up) says it did not happen within
// `assessment_not_held_claim_hours` (48) of its scheduled end, with a reason, once per assessment and
// never while a dispute of the enrollment is open; the other party agrees or refuses within
// `assessment_not_held_answer_hours` (48) of the claim, both before the awaited offer's deadline
// (review 3, L2-3). Agreed, the session becomes
// `cancelled_by_agreement` and its make-up is offered; refused or unanswered, nothing changes. The
// caller names the session and nothing of who asks (R-GENDER-4); a session that is no assessment of
// the caller's answers `NOT_FOUND`. Refused `CONFLICT` with `details.cause` one of
// `sessionsAssessmentNotHeldRefusalCause`, each writing nothing.
//
// 002:T247 (batch DC-B; SRS DEC-118 as amended; the owner's answers of 2026-12-19 and 2026-12-22): THE
// NEW TIME. The claim may name one free occurrence of the teacher's make-up times from
// `sessions.assessmentNotHeld.options` (`makeupTimeId`, `localDate`, both or neither, else
// `VALIDATION_FAILED`; no longer free `SLOT_NOT_OFFERED`), held for it until the answer, whose window
// then ends `first_session_lead_hours` before that time when that is earlier. Agreed, the make-up is
// booked on it at once (`makeup`); a time taken or stopped meanwhile leaves the agreement standing
// and the make-up offered as without one (`timeUnavailable`). A claim without a time (an installed
// app's, or none free) is taken as before.

/** The session said not to have happened, the party's reason and the client's idempotency key. */
export const sessionsAssessmentNotHeldClaimInput = z.object({
  sessionId: z.uuid(),
  reason: typedText({ min: 1, max: PARTICIPANT_REASON_MAX_LENGTH }),
  /** 002:T247: the new time asked for, a make-up time and its local date (both or neither). */
  makeupTimeId: z.uuid().optional(),
  localDate: calendarDate.optional(),
  idempotencyKey,
});

/** The claim written: its instant and the other party's deadline to answer. */
export const sessionsAssessmentNotHeldClaimOutput = z.object({
  sessionId: z.uuid(),
  claimedAt: z.iso.datetime(),
  answerBy: z.iso.datetime(),
});

/** The other party's answer to the claim on the session. */
export const sessionsAssessmentNotHeldAnswerInput = z.object({
  sessionId: z.uuid(),
  answer: z.enum(['agreed', 'refused']),
  idempotencyKey,
});

/** The answer written and its instant. */
export const sessionsAssessmentNotHeldAnswerOutput = z.object({
  sessionId: z.uuid(),
  answer: z.enum(['agreed', 'refused']),
  answeredAt: z.iso.datetime(),
  /** 002:T247: the make-up booked on the claim's new time by an agreement. */
  makeup: z.object({ makeupSessionId: z.uuid(), startsAt: z.iso.datetime() }).optional(),
  /** 002:T247: agreed, and the claim's new time was no longer free: the time is chosen as without one. */
  timeUnavailable: z.literal(true).optional(),
});

/**
 * 002:T247: `sessions.assessmentNotHeld.options`, the new times a claim on the session may name, to
 * either party: the free occurrences of the teacher's make-up times long enough for the session, from
 * now + `move_request_earliest_lead_hours` to now + `assessment_reschedule_days` (`windowDays`),
 * nearest first; empty when none is free or when a claim would not be admitted now. A stranger, the
 * other gender and a session that does not exist answer `NOT_FOUND` (R-GENDER-2).
 */
export const sessionsAssessmentNotHeldOptionsInput = z.object({ sessionId: z.uuid() });
export const sessionsAssessmentNotHeldOptionsOutput = z.object({
  times: z.array(assessmentPostponeTime),
  windowDays: z.int().positive(),
});
export type SessionsAssessmentNotHeldOptionsInput = z.infer<
  typeof sessionsAssessmentNotHeldOptionsInput
>;
export type SessionsAssessmentNotHeldOptionsOutput = z.infer<
  typeof sessionsAssessmentNotHeldOptionsOutput
>;

/**
 * Why a claim or an answer was refused, as `CONFLICT`'s `details.cause`: past its window (the claim's
 * 48 h from the session's end, the answer's 48 h from the claim); a second claim on the assessment or
 * a second answer; a dispute of the enrollment open (a claim); the claimant answering their own claim.
 * 006:T029 amended (B-FA; SRS DEC-118's note of 2026-12-01; FR-756's note): an «agreed» answer once
 * the offer's stage is over, the programme no longer awaiting its offer (sent, closed) or its 24 h
 * passed (`not_held_offer_sent`); a «refused» one stays allowed. Additive.
 */
export const sessionsAssessmentNotHeldRefusalCause = z.enum([
  'not_held_window_passed',
  'not_held_once',
  'not_held_dispute_open',
  'not_held_not_yours',
  'not_held_offer_sent',
]);

export type SessionNotHeldAgreed = z.infer<typeof sessionNotHeldAgreed>;
export type SessionsAssessmentNotHeldClaimInput = z.infer<
  typeof sessionsAssessmentNotHeldClaimInput
>;
export type SessionsAssessmentNotHeldClaimOutput = z.infer<
  typeof sessionsAssessmentNotHeldClaimOutput
>;
export type SessionsAssessmentNotHeldAnswerInput = z.infer<
  typeof sessionsAssessmentNotHeldAnswerInput
>;
export type SessionsAssessmentNotHeldAnswerOutput = z.infer<
  typeof sessionsAssessmentNotHeldAnswerOutput
>;
export type SessionsAssessmentNotHeldRefusalCause = z.infer<
  typeof sessionsAssessmentNotHeldRefusalCause
>;

// 004:T090 of specs/004-sessions (SRS DEC-132; FR-456 and FR-515 as amended): `sessions.cancellation
// .moveOptions`, the times a move request may take, for either party of a scheduled session: the
// teacher's make-up-only occurrences from now to the make-up horizon, an earlier one at least
// `move_request_earliest_lead_hours` on and after the enrollment's previous session (`makeupOption`'s
// shape). `available` says whether one is free, so both phones disable the action before a press
// («لا توجد مواعيد تعويض متاحة الآن»). The student reads the occurrences with their states; the
// teacher reads none, only `available` (no teacher-reachable output carries `busy`). A stranger and
// the other gender answer `NOT_FOUND` (R-GENDER-2).
// 004:T114 (SRS DEC-197): `unavailable` says why none may be sent, in the sending's own order: the
// move request turned off, its time passed (the notice and the time to answer before the session),
// the caller's requests of the week sent (`nextRequestAt`: when another may be), or no free time;
// absent while one may be sent, while a request is pending on the session (it is answered, not sent)
// and on a session no longer scheduled. Both optional, so an older app reads `available` alone.
export const sessionsMoveUnavailable = z.enum([
  'feature_off',
  'too_late',
  'weekly_limit',
  'no_makeup_time',
]);
export type SessionsMoveUnavailable = z.infer<typeof sessionsMoveUnavailable>;
export const sessionsCancellationMoveOptionsInput = z.object({ sessionId: z.uuid() });
export const sessionsCancellationMoveOptionsOutput = z.object({
  available: z.boolean(),
  options: z.array(makeupOption),
  /**
   * How long before the session a request is sent, `move_request_notice_hours` and (T114)
   * `move_request_answer_hours` together, and `move_requests_per_week`, for the sheet's line.
   */
  noticeHours: z.int().positive(),
  perWeek: z.int().positive(),
  unavailable: sessionsMoveUnavailable.optional(),
  nextRequestAt: z.iso.datetime().optional(),
});
export type SessionsCancellationMoveOptionsInput = z.infer<
  typeof sessionsCancellationMoveOptionsInput
>;
export type SessionsCancellationMoveOptionsOutput = z.infer<
  typeof sessionsCancellationMoveOptionsOutput
>;
