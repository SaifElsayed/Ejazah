// 006:T003: the `programme` namespace of the user surface (specs/006-programme/contracts/
// app-surface.md; ADR 0024; FR-701 to FR-733; R-501 to R-517).
//
// An ijazah programme is an `ijazah_track` enrollment an assessment created: the assessment is its
// session 1, then the teacher's offer (a count, a length and a total), then the rest paid in full
// or month by month. Every mutation takes the kernel's idempotency key, its scope listed in
// `idempotent-procedures.ts`; every refusal answers `CONFLICT` with one of the causes below as
// `details.cause`, writes nothing and logs one line of ids and a reason (FR-733). Inputs name the
// enrollment and never who asks (R-GENDER-4): only its two parties reach it, anyone else NOT_FOUND.
// Money crosses as `_piasters` integers computed by `packages/money` (R-MONEY-1, K-5); no card
// detail crosses but the student's own card's last four digits and brand (SC-707). Additive only
// once merged (R-API-9).
import { z } from 'zod';

import { MAX_WEEKLY_TIMES } from './booking.js';
import { checkoutPaid, checkoutQuotedSummary, checkoutUrl } from './checkout.js';
import { idempotencyKey } from './idempotency-key.js';
import { calendarDate } from './onboarding.js';
import { packageTrack, programmePrices, sessionLengthMinutes } from './packages.js';
import { termsVersion } from './platform.js';
import { moneyAmount } from './pricing.js';
import { slotDayOfWeek, slotStartTimeLocal } from './slots.js';
import { typedText } from './text.js';

/**
 * The most offer sessions a programme may have (R-506, analyze U-6): a definition of the contract,
 * not an operational number. The offer's count is 1 to this; the enrollment holds it plus the
 * assessment.
 */
export const MAX_PROGRAMME_SESSION_COUNT = 200;

/**
 * 006:T035 (FR-765; the owner's «التسميع بيبقى بالشهر», 2026-12-01): a recitation offer is one month,
 * and a month is 4 weeks, so 4 sessions per weekly time of the enrollment. A definition of the
 * contract, as `MAX_PROGRAMME_SESSION_COUNT` is (the magic-number gate keeps such units outside the
 * modules), not an operational number.
 */
export const RECITATION_SESSIONS_PER_WEEKLY_TIME = 4;

/** The longest text of the offer and of a request, in characters (ERD section 15 rules 78 and 80). */
export const PROGRAMME_TEXT_MAX_LENGTH = 500;

const programmeText = typedText({ min: 1, max: PROGRAMME_TEXT_MAX_LENGTH });

/**
 * 006:T046 (SRS DEC-128; FR-794; ERD §15 rule 101): the longest «ملاحظات التقييم», in characters.
 */
export const PROGRAMME_NOTES_MAX_LENGTH = 1000;

/**
 * 006:T046 (FR-794): the notes, trimmed, 1 to 1,000 characters, not blank, as the answers carry
 * them; 002:T218: what a teacher sends is `typedNotes`, so a text already stored is always read.
 */
const assessmentNotes = z.string().trim().min(1).max(PROGRAMME_NOTES_MAX_LENGTH);
const typedNotes = typedText({ min: 1, max: PROGRAMME_NOTES_MAX_LENGTH });

/**
 * 006:T046 (FR-797; the reviewer's ruling of 2026-12-03): the old `level`, `readiness` and
 * `expectedLength` on the reads. `contract:snapshot --check` refuses an output field that stops being
 * required, so each stays required and carries the notes' text (up to 1,000), which an old build
 * parses and shows. Removed in a later task, after the store's minimum build moves.
 */
const deprecatedOfferText = assessmentNotes;

/** A whole number of piasters above zero (ERD section 0). */
/** 006:T061 (FR-815): 0 is a programme wholly discounted in the student's country. */
const programmePiasters = z.int().nonnegative();

/** ERD `programme_state`: where a programme stands (data-model.md, «State transitions»). */
export const programmeState = z.enum(['awaiting_offer', 'offered', 'active', 'paused', 'closed']);

/** ERD `programme_plan`: how the student pays the rest; absent until the first payment. */
export const programmePlan = z.enum(['in_full', 'monthly']);

/**
 * ERD `programme_request_kind`: `stop` and `refusal` are the teacher's; the sweep raises the others.
 * 006:T014 (SRS DEC-113, ERD changelog row 80): `charge_unknown`, an automatic charge the gateway has
 * not answered after `programme_charge_inquiry_tries` asks.
 */
export const programmeRequestKind = z.enum([
  'stop',
  'refusal',
  'no_offer',
  'pay_blocked',
  'charge_unknown',
]);

/**
 * ERD `programme_request_status`: `extended` on a `no_offer`, `pay_blocked` or `charge_unknown` item
 * only (rule 80).
 */
export const programmeRequestStatus = z.enum([
  'open',
  'approved',
  'declined',
  'withdrawn',
  'extended',
]);

/**
 * Why a programme cannot start (R-503, R-515; I-3, Q-5 (a)): the switch `programme_enabled` is off
 * (`checkout.hold` and `checkout.pay` on a programme package), or the assessment's price is not set
 * (§3.14 `assessment_price_piasters` 0: creating or activating a programme package, a draft allowed,
 * and the hold). A programme already running goes on whatever the switch says.
 */
export const programmeStartRefusal = z.enum(['programme_disabled', 'assessment_fee_unset']);

/** One enrollment's programme: the input of `programme.get` and of the student's actions on it. */
export const programmeGetInput = z.object({ enrollmentId: z.uuid() });

/**
 * 006:T040 (B-MW lane d; SRS DEC-121): one weekly time as the offer's reads show it, the slot's
 * stored day (the teacher's zone) and its `HH:MM` start.
 */
export const programmeWeeklyTime = z.object({
  slotId: z.uuid(),
  dayOfWeek: slotDayOfWeek,
  startTimeLocal: slotStartTimeLocal,
  durationMinutes: z.int().positive(),
});

/**
 * 006:T048 (R4; SRS DEC-139, FR-BOOK-14's note; FR-799, FR-800): whether a weekly time shorter than
 * `durationMinutes` holds a lesson of that length by stretching over the `addedMinutes` after it.
 * `free`: they are free on every week read. When they are not, `blockedBy` is what stands there in
 * the teacher's own week: its day and start, with the student's name when it is the booked time of
 * one of his students («لديك حلقة مع {الاسم} {الوقت}»), and no name for a make-up time, a booking not
 * paid yet or a time held for a request; null when nothing of his week does (a session of either
 * party: the student's own other bookings are never described). Information: the offer decides again
 * when it is sent.
 */
export const programmeStretch = z.object({
  durationMinutes: sessionLengthMinutes,
  addedMinutes: z.int().positive(),
  free: z.boolean(),
  blockedBy: z
    .object({
      studentName: z.string().nullable(),
      dayOfWeek: slotDayOfWeek,
      startTimeLocal: slotStartTimeLocal,
    })
    .nullable(),
});

/**
 * 006:T048: a weekly time on the offer form with, for each longer length, whether it holds it by
 * stretching. Absent while `offer_stretch_enabled` is off: a length longer than the time is then
 * refused `length_exceeds_slot`. Additive (R-API-9).
 */
export const programmeOfferTime = programmeWeeklyTime.extend({
  stretches: z.array(programmeStretch).optional(),
});

/**
 * 006:T048: a weekly time of an enrollment with its offer sent: the minutes it was stretched by to
 * hold the lesson, null for none; and the time it replaced by a swap, null for one the student chose.
 */
export const programmeOfferedTime = programmeWeeklyTime.extend({
  stretchedMinutes: z.int().positive().nullable(),
  swappedFrom: programmeWeeklyTime.nullable(),
});

/** The offer as the teacher sent it, frozen after (R-506). */
export const programmeOffer = z.object({
  /** 006:T046 (SRS DEC-128; FR-794, FR-795): the teacher's «ملاحظات التقييم». Additive (R-API-9). */
  assessmentNotes,
  /** @deprecated 006:T046 (FR-797): the notes' text; read `assessmentNotes`. */
  level: deprecatedOfferText,
  /** @deprecated 006:T046 (FR-797): the notes' text; read `assessmentNotes`. */
  readiness: deprecatedOfferText,
  /** @deprecated 006:T046 (FR-797): the notes' text; read `assessmentNotes`. */
  expectedLength: deprecatedOfferText,
  durationMinutes: sessionLengthMinutes,
  sessionCount: z.int().min(1).max(MAX_PROGRAMME_SESSION_COUNT),
  /** The count × the package's price for that length, read under the package's lock (R-506). */
  total_piasters: programmePiasters,
  sessionPrice_piasters: programmePiasters,
  /**
   * 006:T060 (FR-808): the offer in the student's currency, to the student alone: a session, the total,
   * the assessment's fee as paid and the rest. The two fields above stay, its worth in pounds. Absent
   * on an offer from before the country batch. Additive (R-API-9).
   */
  price: z
    .object({
      unit: moneyAmount,
      total: moneyAmount,
      assessmentPaid: moneyAmount,
      rest: moneyAmount,
      /**
       * 006:T061 (FR-811): paid by months: how many, what each charges, the last, and what
       * is left to pay by months, their sum, beside `rest` in full. Nothing of either is explained further. Absent
       * where it is paid in full only, and on a renewal. Additive (R-API-9).
       */
      months: z
        .object({
          count: z.int().positive(),
          month: moneyAmount,
          last: moneyAmount,
          total: moneyAmount,
        })
        .exactOptional(),
    })
    .exactOptional(),
  /**
   * 006:T060 (FR-808): the teacher's expected share of the rest, in pounds, to the teacher alone; the
   * two `_piasters` fields above then carry it and a session's part, never the price. Additive.
   */
  expectedShare_piasters: z.int().nonnegative().exactOptional(),
  offeredAt: z.iso.datetime(),
  /**
   * 006:T040 (owner-decisions §H 45, the owner's «تمام موافق» of 2026-12-03): each time the offer
   * swapped, from the time the student chose to the teacher's free time, which the student sees as
   * «تم تبديل [old] بـ [new]»; paying is the agreement. Absent when nothing was swapped. Additive
   * (R-API-9).
   */
  swaps: z.array(z.object({ from: programmeWeeklyTime, to: programmeWeeklyTime })).optional(),
  /**
   * 006:T048 (FR-799, FR-800): the enrollment's weekly times, in the student's order, each with its
   * stretch and the time it replaced, to both parties and the administrator's panel. Additive
   * (R-API-9).
   */
  times: z.array(programmeOfferedTime).optional(),
  /**
   * 006:T049 (FR-795, FR-801; the owner's «أ» of 2026-12-15): the administration hid these notes, so
   * the student's read carries «—» in each of the four fields above in their place (each stays
   * required, R-API-9) and the phone leaves the section out; absent otherwise and to the teacher.
   * Additive (R-API-9).
   */
  notesWithheld: z.literal(true).optional(),
});

/** The student's saved card, to the student only; never its token (R-510, SC-707). */
export const programmeCard = z.object({
  last4: z.string().regex(/^\d{4}$/),
  brand: z.string().min(1),
});

/**
 * B-P4 round 2 (Q-B2 (a)): the offer form's terms: the reserved weekly time's length in minutes (the
 * offer's length is at most it, `length_exceeds_slot`) and the programme package's three session
 * prices (the offer's total is the count × the chosen length's price).
 */
export const programmeOfferTerms = z.object({
  slotMinutes: z.int().positive(),
  prices: programmePrices,
  /**
   * 006:T035 (B-FA lane k; FR-765; the owner's show-the-state rule): the most sessions the offer takes
   * now, the server's own cap (a recitation month: 4 per weekly time; the ijazah track's 200), so the
   * form shows it before a press. Additive (R-API-9).
   */
  maxSessionCount: z.int().positive().optional(),
  /**
   * 006:T040 (B-MW lane d; SRS DEC-121; FR-771; the owner's §A 2): the enrollment's current weekly
   * times, in the student's order, which the offer confirms or removes some of (`removedSlotIds`);
   * `slotMinutes` is then the shortest of them. Additive (R-API-9). 006:T048: each with the longer
   * lengths it can stretch to.
   */
  times: z.array(programmeOfferTime).optional(),
  /**
   * 006:T040 (owner-decisions §H 45, 2026-12-03): the teacher's own regular times free now, which the
   * offer may swap a chosen time to (`swappedTimes`), the enrollment's current times left out; a
   * day already among the kept times is refused `weekly_times_same_day`. Additive (R-API-9). 006:T048:
   * each with the longer lengths it can stretch to.
   */
  freeTimes: z.array(programmeOfferTime).optional(),
  /**
   * 006:T040 (SRS DEC-121; FR-771; the owner's Q-9 and §A 3): the length the student preferred at the
   * booking (`programmes.preferred_duration_minutes`), information only, never binding; null when
   * not stated. 006:T042 (§H 58): the count preference removed.
   */
  preferences: z
    .object({
      durationMinutes: sessionLengthMinutes.nullable(),
    })
    .optional(),
  /**
   * 006:T046 (SRS DEC-128; FR-796; the owner's «موافق» on (a), owner-decisions §I 51); 006:T049 (SRS
   * DEC-140, «a new offer prefills them»): the pair's notes on the same track, as they stand, which
   * every new offer's form prefills, editable; null when the pair has none. They always come from an
   * earlier programme of the pair («من اشتراككما السابق. عدّلها إن تغيّر شيء.»): this one has sent no
   * offer yet. Null too while the administration hides them, so a hidden text is not sent again by
   * habit. Additive (R-API-9).
   */
  lastNotes: assessmentNotes.nullable().optional(),
  /**
   * 006:T060 (FR-808): the teacher's expected share in pounds of one session of each length, and the
   * part the assessment already paid: the form shows sessions × a session's less that part. Absent
   * on a programme from before the country batch. Additive (R-API-9).
   */
  expectedShares: z
    .object({
      session30_piasters: z.int().nonnegative(),
      session45_piasters: z.int().nonnegative(),
      session60_piasters: z.int().nonnegative(),
      assessmentPaid_piasters: z.int().nonnegative(),
    })
    .exactOptional(),
});

/**
 * 006:T049 (R4; SRS DEC-140; FR-801): «ملاحظات التقييم» as the student–teacher pair keeps them on one
 * track: the text as it stands, the track it belongs to (never the other's), the instant of its last
 * edit («آخر تعديل {التاريخ}») and whether the caller may edit it, true to the teacher alone. The
 * offer's own `assessmentNotes` stay as sent. `hidden` (the owner's «أ» of 2026-12-15): the
 * administration hid the text from the student; the teacher alone reads it so, and may write another,
 * which the student sees at once. The student's read has no notes then.
 */
export const programmeNotes = z.object({
  text: assessmentNotes,
  track: packageTrack,
  editedAt: z.iso.datetime(),
  canEdit: z.boolean(),
  hidden: z.boolean(),
});

/**
 * 006:T049 (FR-801): `programme.notes.update`, the teacher's edit of the pair's notes at any time,
 * named by one of the pair's enrollments, whose track it is. Keyed (scope `programme.notes.update`).
 * Strict: the teacher, the student and the track are the server's, never the input's (R-GENDER-4).
 */
export const programmeNotesUpdateInput = z
  .object({ enrollmentId: z.uuid(), text: typedNotes, idempotencyKey })
  .strict();

/** Its answer: the notes as `programme.get` then answers them. */
export const programmeNotesUpdateOutput = programmeNotes;

/**
 * `programme.notes.update`'s `CONFLICT` cause: the pair has no notes on the track yet; the offer
 * writes the first ones.
 */
export const programmeNotesUpdateRefusal = z.enum([
  'notes_not_written',
  // 005:T043 (batch A1): the pair may not meet since a gender correction; a block by the student
  // stands. Additive.
  'gender_mismatch',
  'chat_blocked',
]);

/** B-FA lane x (Q-p3): ERD `assessment_kind`, how the programme's assessment was taken. */
export const assessmentKind = z.enum(['paid', 'free', 'none']);

/**
 * `programme.get`'s answer (FR-726). `card` is the student's alone, null to the teacher;
 * `payeePending` is true only in live mode with the teacher's payout account unverified (FR-716);
 * `payBlocked` while a `pay_blocked` item is open (FR-706b); `teacherUnavailable` as FR-BOOK-19.
 */
export const programmeGetOutput = z.object({
  state: programmeState,
  /**
   * The delivered assessment's end + `programme_offer_hours` (R-505). 006:T079 (SRS DEC-183): after it
   * the offer is late, and it may still be sent until `offerClosesAt`.
   */
  offerDueAt: z.iso.datetime().nullable(),
  /**
   * 006:T079 (SRS DEC-183): the instant after which no offer is accepted; absent while its time is open
   * (`programme_offer_limit_hours` = 0). Additive (R-API-9).
   */
  offerClosesAt: z.iso.datetime().optional(),
  /**
   * 006:T079 (SRS DEC-183): the student's alone, while the offer is awaited on an assessment held (or on
   * none): when `programme.reportLateOffer` is admitted from, and the report, null before one. Additive
   * (R-API-9).
   */
  offerReport: z
    .object({ from: z.iso.datetime(), reportedAt: z.iso.datetime().nullable() })
    .optional(),
  /** The offer + `programme_pay_rest_hours`, the first payment's deadline (R-505). */
  payBy: z.iso.datetime().nullable(),
  offer: programmeOffer.nullable(),
  plan: programmePlan.nullable(),
  monthsPaid: z.int().nonnegative(),
  monthCount: z.int().positive().nullable(),
  /** The paid month's last session's end (`lastToEnd`, R-507). */
  nextDueAt: z.iso.datetime().nullable(),
  /**
   * 006:T073 (PR #176 r2): `cause`, to the student alone: the month could not be charged because the
   * payment gateway takes neither his currency nor the pound now, which no other card changes. Absent
   * otherwise. Additive (R-API-9).
   */
  paused: z
    .object({
      since: z.iso.datetime(),
      cause: z.enum(['currency_not_chargeable']).exactOptional(),
    })
    .nullable(),
  /**
   * 006:T018 (Q-f3 (a), the owner, 2026-11-24): `programme.renew` would be accepted now. With a card
   * saved, true only after the month's automatic charge failed or expired («pay now», «change
   * card»); with none, «renew now» from `programme_renew_early_days` before the due point. False
   * while `payeePending`, `chargePending` or a suspension holds. A payable manual checkout of the
   * month is not read here: `programme.renew` then answers `PREVIOUS_CHECKOUT` (PR #160 r1 nit).
   */
  renewOpen: z.boolean(),
  /**
   * 006:T018 (Q-f2 (a), the owner, 2026-11-24): the month's automatic order is `created`, until the
   * gateway answers it, expired or not (FR-716, SRS DEC-113).
   */
  chargePending: z.boolean(),
  payeePending: z.boolean(),
  payBlocked: z.boolean(),
  teacherUnavailable: z.boolean(),
  card: programmeCard.nullable(),
  /**
   * 006:T020 (B-P4's conflict check, Q-2 (a), the owner, 2026-11-25; SRS DEC-112): the instant the
   * teacher's stop button shows from, `paused_at` + `programme_stop_request_days`, the rule of
   * `programme.request`'s `too_early` (the server's guard). Null unless paused, and to the student.
   */
  stopRequestFrom: z.iso.datetime().nullable(),
  /**
   * 006:T019 (Q-5 (b), SRS DEC-114, FR-708): the instant the «pay before» line shows from,
   * `payBy` − `programme_pay_reminder_hours`; null unless `offered`. The phone reads no setting.
   */
  payReminderFrom: z.iso.datetime().nullable(),
  /**
   * B-P4 round 2 (the owner's delegation to the review session, 2026-11-25; Q-B2 (a)): what the
   * teacher's offer form needs, the teacher's alone, while the offer is open to send (`awaiting_offer`,
   * the assessment delivered, before `programme.offer`'s deadline); null otherwise and to the student.
   */
  offerTerms: programmeOfferTerms.nullable(),
  /** B-P4 round 2 (Q-B3 (a)): a `stop` request is open; the teacher's, false to the student. */
  stopRequestOpen: z.boolean(),
  /**
   * B-FA lane x (T030; Q-p3, the owner's «موافق», 2026-12-01): how the assessment was taken, to both
   * parties, so the phone words the refund «paid» or «free». Additive (R-API-9).
   */
  assessmentKind: assessmentKind.optional(),
  /**
   * 006:T049 (SRS DEC-140; FR-795, FR-801): the pair's notes on this programme's track, to both
   * parties at any time; null while the pair has none, and to the student while the administration
   * hides them. Additive (R-API-9).
   */
  notes: programmeNotes.nullable().optional(),
  /**
   * 006:T050 (R4): the programme closed because its offer was not paid in time (`offer_lapsed`), the
   * student's alone; absent on every other closing, whose reason is never said, and to the teacher.
   * `bookAgainOpen`: booking this teacher again on the track with no assessment is open now, by the
   * ended tab's own rule (FR-803). Additive (R-API-9).
   */
  offerLapsed: z.object({ bookAgainOpen: z.boolean() }).optional(),
  /**
   * 006:T080 (SRS DEC-186): whether the assessment's fee taken off this offer comes off the next package
   * the student books with this teacher on the track, should this one go unpaid (`offered`) or as it did
   * (`offerLapsed`); 006:T083: and, while a package booked again awaits its offer, should the student
   * cancel it; the student's alone, absent elsewhere. Additive (R-API-9).
   */
  feeCarries: z.boolean().optional(),
  /**
   * 006:T082 (SRS DEC-199): the programme closed with its assessment's fee to go back whole, the teacher
   * not having gone on: the administration is reviewing it (`open`) or has decided (`settled`); the
   * student's alone, absent on every other closing. Additive (R-API-9).
   */
  feeReview: z.enum(['open', 'settled']).exactOptional(),
  /**
   * B-MW lane h (Q-h2 / Q-h4 (a); owner-decisions §H 68): the assessment's fee as paid, the processed
   * assessment order's gross (`_piasters`, `packages/money`), to both parties, so the offer and the
   * months split read it; 0 when the assessment was free or there was none. Additive (R-API-9).
   * Round 7 (the reviewer's ruling): null, unknown, while the paid order is not processed yet (a late
   * webhook); the phone then shows no months split.
   */
  assessmentPaid_piasters: z.int().nonnegative().nullable().optional(),
  /**
   * B-FA lane x (Q-p3): `programme.requestRefund` would be admitted now (the programme awaits its
   * offer, its assessment paid or free, the teacher absent at it and at its make-up: the server's
   * `closed` and `not_absent_twice` rules); the student's, false to the teacher. Additive (R-API-9).
   */
  refundRequestOpen: z.boolean().optional(),
  /**
   * 006:T048's follow-up (1): the paid months that hold no session yet, whose generation was refused
   * and whose case is open, to the student alone; absent with none. The words are the app's. Additive
   * (R-API-9).
   */
  paidMonthsWithoutSessions: z.array(z.int().positive()).min(1).exactOptional(),
  /**
   * 006:T028 amended (B-FA lane r2; SRS DEC-116's note of 2026-12-01; the owner's «لا انا عايز زر
   * التجديد يكون لكل اشتراك»): the enrollment's renewal switch (`programmes.renewal_enabled`), the
   * teacher's, on a recitation programme only; absent otherwise and to the student. Additive (R-API-9).
   */
  renewalEnabled: z.boolean().optional(),
  /** While this enrollment's renewal is open: its window's end, before which the switch stays on. */
  renewalLockedUntil: z.iso.datetime().optional(),
  /**
   * The owner's «موافق» (2026-12-01): a late turn-on's outcome, shown before the teacher presses it,
   * by the rule `programme.setRenewal` decides with (`renewalLateOpenOf`); present only while the
   * enrollment has ended (completed), not renewed since, with its switch off. `until` is its end +
   * `renewal_late_open_days`.
   */
  renewalLateOpen: z
    .object({
      // PR #165 r1, the owner's «موافق ب» (2026-12-02): Follow-up 1's three, added (R-API-9).
      state: z.enum([
        'can_open',
        'late_open_passed',
        'time_taken',
        'package_inactive',
        'payee_unverified',
        // The review session (2026-12-02): either party's account not active, never named, so the
        // teacher never learns the student is suspended.
        'renewal_unavailable',
      ]),
      endedAt: z.iso.datetime(),
      until: z.iso.datetime(),
    })
    .optional(),
});

/**
 * 006:T019, T020 (B-P4's conflict check, Q-3 (a), Q-5 (b), the owner, 2026-11-25): a programme's
 * enrollment as the two parties' enrollment reads mark it, so the card and the detail know it and
 * show «pay before» (`payBy`, `payReminderFrom` as `programme.get` answers them). Absent on an
 * enrollment that is no programme. Additive (R-API-9).
 */
export const enrollmentProgramme = z.object({
  state: programmeState,
  payBy: z.iso.datetime().nullable(),
  payReminderFrom: z.iso.datetime().nullable(),
});

/** `programme.offer`: the teacher's offer after the delivered assessment (FR-705, R-506). */
export const programmeOfferInput = z
  .object({
    enrollmentId: z.uuid(),
    /**
     * 006:T046 (SRS DEC-128; FR-794): the teacher's «ملاحظات التقييم», required: the refinement
     * below refuses its absence (VALIDATION_FAILED), since `contract:snapshot --check` refuses a new
     * required field on a published input. Additive (R-API-9).
     */
    assessmentNotes: typedNotes.optional(),
    /** @deprecated 006:T046 (FR-797): accepted and ignored; send `assessmentNotes`. */
    level: programmeText.optional(),
    /** @deprecated 006:T046 (FR-797): accepted and ignored; send `assessmentNotes`. */
    readiness: programmeText.optional(),
    /** @deprecated 006:T046 (FR-797): accepted and ignored; send `assessmentNotes`. */
    expectedLength: programmeText.optional(),
    /**
     * At most the reserved weekly time's length (`length_exceeds_slot`); 006:T040: every kept time's.
     * 006:T048 (SRS DEC-139): a longer one stretches each shorter time over the minutes after it while
     * `offer_stretch_enabled` is on, or is refused `time_cannot_stretch`.
     */
    durationMinutes: sessionLengthMinutes,
    sessionCount: z.int().min(1).max(MAX_PROGRAMME_SESSION_COUNT),
    /**
     * 006:T040 (B-MW lane d; SRS DEC-121; FR-771; the owner's §A 2, «يشيل بس»): the weekly times the
     * teacher removes, each freed at once; absent or empty, the offer confirms every time. The offer
     * never adds one (2026-12-03, §H 45: it may swap one, `swappedTimes`). At most six, so one of
     * seven is kept. Additive (R-API-9).
     */
    removedSlotIds: z
      .array(z.uuid())
      .max(MAX_WEEKLY_TIMES - 1)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'A slot is named twice' })
      .optional(),
    /**
     * 006:T040 (owner-decisions §H 45, the owner's «تمام موافق» of 2026-12-03): the times the teacher
     * swaps, each from a time the enrollment holds to one of the teacher's own free regular times;
     * the new time is held from the offer, the old freed at once. The count of times is unchanged, so
     * the price and the months are. Each time swapped once, to a time named once, never to itself.
     * Additive (R-API-9).
     */
    swappedTimes: z
      .array(z.object({ fromSlotId: z.uuid(), toSlotId: z.uuid() }))
      .max(MAX_WEEKLY_TIMES)
      .refine(
        (swaps) =>
          new Set(swaps.map(({ fromSlotId }) => fromSlotId)).size === swaps.length &&
          new Set(swaps.map(({ toSlotId }) => toSlotId)).size === swaps.length &&
          swaps.every(({ fromSlotId, toSlotId }) => fromSlotId !== toSlotId),
        {
          message:
            'A time is swapped twice, two swaps name one time, or a time is swapped to itself',
        },
      )
      .optional(),
    idempotencyKey,
  })
  .refine(
    ({ removedSlotIds = [], swappedTimes = [] }) =>
      swappedTimes.every(({ fromSlotId }) => !removedSlotIds.includes(fromSlotId)),
    { message: 'A time is both removed and swapped' },
  )
  .refine(({ assessmentNotes: notes }) => notes !== undefined, {
    path: ['assessmentNotes'],
    message: 'The assessment notes are required',
  });

export const programmeOfferOutput = z.object({
  total_piasters: programmePiasters,
  sessionPrice_piasters: programmePiasters,
  monthCount: z.int().positive(),
  /** 006:T060: the teacher's expected share, which the two fields above then carry. Additive. */
  expectedShare_piasters: z.int().nonnegative().exactOptional(),
});

/** `programme.offer`'s refusals (FR-705, R-506; app-surface.md). */
export const programmeOfferRefusal = z.enum([
  'assessment_not_delivered',
  'not_awaiting_offer',
  'offer_due_passed',
  'length_exceeds_slot',
  'count_out_of_bounds',
  'teacher_not_active',
  // 006:T035 (B-FA lane k; FR-765): a recitation offer above its month, 4 sessions per weekly time of
  // the enrollment (006:T040: 4 × N, N the times the offer keeps). Additive.
  'recitation_sessions_above_month',
  // 006:T040 (B-MW lane d; FR-771): a removed time the enrollment does not hold; every time removed.
  // Additive. (The interim `first_time_kept`, never released, went with owner-decisions §H 52 (2),
  // Q-d1 (a): the first time's removal or swap moves `enrollments.slot_id` to the first kept time.)
  'time_not_held',
  'times_all_removed',
  // 006:T040 (owner-decisions §H 45, 2026-12-03): a swap to a time that is not one of the teacher's
  // own active regular times; to a day among the kept times' (the teacher's zone); to a time in
  // another zone (ADR 0028 D5). A time taken stays `SLOT_TAKEN` with its id. Additive.
  'swap_time_not_offered',
  'weekly_times_same_day',
  'weekly_times_mixed_zones',
  // 006:T048 (R4; SRS DEC-139; FR-799): a time shorter than the length whose minutes after it are not
  // free in every week of the sessions; `details` carries its `slotId`. Additive.
  'time_cannot_stretch',
]);

/**
 * 006:T051 (SRS DEC-145; FR-713 as amended): the version of the first tick's text, `programme.student.
 * autoRenewConsent` in the phone's catalogues, the Arabic and its English together. A changed text
 * takes a new version here, and the older ones stay in the list while a build that shows them is out.
 * 006:T061 (FR-811): the amount in the student's own currency, the currency's name where «جنيه» was; the
 * text of before named pounds alone, in no released build, so it is refused.
 */
export const AUTO_RENEW_CONSENT_VERSION = '2026-12-16';
export const AUTO_RENEW_CONSENT_VERSIONS: readonly string[] = [AUTO_RENEW_CONSENT_VERSION];

/**
 * 006:T051 (the owner's «موافق على الكل» of 2026-12-15): whether a month is charged after `month` of
 * `monthCount`. A card is saved only for later months, so on the last month, and on a programme of one
 * month, the phone asks for no consent and offers no «change card», and the server refuses `saveCard`.
 */
export function laterMonthFollows(month: number, monthCount: number): boolean {
  return month < monthCount;
}

/**
 * 006:T051 (SRS DEC-145): the automatic renewal's consent, two separate ticks, sent beside `saveCard:
 * true`. The first agrees to a charge of `amount` every 4 weeks, the amount the student read, in their
 * currency (006:T061; FR-811), which must be what this order charges; the second to the Terms and the privacy policy, at the Terms'
 * version in force. Each is optional here so that one tick alone reaches the server's own refusal
 * (`consent_required`). Never a card's number or token (SC-707).
 */
export const programmeConsents = z.object({
  autoRenew: z
    .object({
      textVersion: termsVersion,
      /** 006:T061: additive (R-API-9); it stands before the pounds beside it. */
      amount: moneyAmount.exactOptional(),
      /** @deprecated 006:T061: the amount in pounds, from a text that named them. */
      amount_piasters: z.int().positive().exactOptional(),
    })
    .refine(({ amount, amount_piasters }) => (amount ?? amount_piasters) !== undefined, {
      message: 'The first tick names the amount the student read.',
    })
    .optional(),
  terms: z.object({ termsVersion }).optional(),
});

/** `programme.pay`: the first payment of the rest, within `payBy`; no hold (FR-710 to FR-713). */
export const programmePayInput = z.object({
  enrollmentId: z.uuid(),
  plan: programmePlan,
  /** The student's consent to save the card for the later months (FR-713, R-510). */
  saveCard: z.boolean(),
  /**
   * 006:T060 (FR-808): the offer's total as the student saw it (`offer.price.total`); another amount
   * now refuses `SUMMARY_CHANGED`. Additive (R-API-9).
   */
  quotedTotal: moneyAmount.exactOptional(),
  /** 006:T051: both ticks with `saveCard: true`, none without it. Additive (R-API-9). */
  consents: programmeConsents.optional(),
  idempotencyKey,
});

/** `programme.renew`: the next month by hand (FR-713a, FR-715, FR-716). */
export const programmeRenewInput = z.object({
  enrollmentId: z.uuid(),
  saveCard: z.boolean(),
  /** 006:T051: as on `programme.pay`. Additive (R-API-9). */
  consents: programmeConsents.optional(),
  idempotencyKey,
});

/** `programme.pay`'s and `programme.renew`'s answer: the gateway's hosted checkout. */
export const programmeCheckoutOutput = z.object({ checkoutUrl, paid: checkoutPaid });

/**
 * `programme.pay`'s refusals; `payee_unverified` before the gateway, in live mode only (FR-716),
 * and `rest_not_positive` in full with a total not above the assessment's price (U-6). 006:T028
 * (B-FA; SRS DEC-116, FR-753): `in_full_only`, a recitation offer paid by months; 006:T051
 * (2026-12-15): or a rest too small to split by months. Additive.
 * 006:T051 (SRS DEC-145), before the gateway: `consent_required`, the card asked to be saved without
 * both ticks, or one tick alone; `consent_not_asked`, a consent with `saveCard: false`, or the card
 * asked to be saved where no later month follows (`laterMonthFollows`): a payment in full, the last
 * month, a programme of one month; `consent_outdated`, a text never
 * published, Terms not in force, or an amount this order does not charge. Additive.
 */
export const programmePayRefusal = z.enum([
  'not_offered',
  'pay_by_passed',
  'party_suspended',
  'payee_unverified',
  'rest_not_positive',
  'in_full_only',
  'consent_required',
  'consent_not_asked',
  'consent_outdated',
  // 003:T144 (batch A1; FR-GENDER-2): a gender corrected since, so the pair may not meet. Additive.
  'gender_mismatch',
]);

/**
 * `programme.renew`'s refusals (FR-713a, FR-715, FR-716); 006:T051: the consent's, as above, and
 * `nothing_due` also for a rest that does not split by months, which no programme starts with.
 */
export const programmeRenewRefusal = z.enum([
  'party_suspended',
  'payee_unverified',
  'not_due_yet',
  'charge_pending',
  'nothing_due',
  'closed',
  'consent_required',
  'consent_not_asked',
  'consent_outdated',
]);

/**
 * `programme.request`: the teacher's stop, for an administrator to decide (R-513). 006:T008 (SRS
 * DEC-112): no refusal request in the teacher's app; a teacher who refuses tells support, and the
 * refusal is an administrator's approval of the `no_offer` item. The kind stays a field, `stop` alone.
 */
export const programmeRequestInput = z.object({
  enrollmentId: z.uuid(),
  kind: z.enum(['stop']),
  reason: programmeText,
  idempotencyKey,
});

export const programmeRequestOutput = z.object({ requestId: z.uuid() });

/**
 * `programme.request`'s refusals: a stop before `programme_stop_request_days` of pause
 * (`too_early`) or while not paused, or while one is open (FR-723). 006:T008 (SRS DEC-112): no
 * refusal request any more, so nothing answers `assessment_not_delivered` or `offer_sent`; the two
 * members stay, unused, because the snapshot gate refuses a published enum member's removal (R-API-9:
 * deprecate, then remove) until the owner decides (B-P2 lane b, Q-B6).
 */
export const programmeRequestRefusal = z.enum([
  'not_paused',
  'too_early',
  'request_open',
  /** Unused since SRS DEC-112 (Q-B6). */
  'assessment_not_delivered',
  /** Unused since SRS DEC-112 (Q-B6). */
  'offer_sent',
]);

/**
 * 006:T008 (FR-706; B-P2 lane b, Q-B1 (a)): `programme.cancel`'s refusals: `rest_paid` once the rest
 * is paid (`active`, `paused`), `closed` once the programme is closed or its enrollment no longer
 * `confirmed`. PR #158 r1 Follow-up 1 (a), the owner, «صلح ومتابعة أ» (FR-BOOK-15, «after the
 * assessment»): `assessment_not_settled` until session 1's outcome chain is consumed (`done` or
 * `student_no_show`). Additive. 006:T015 (PR #158 r2 Follow-up 1; B-P3's conflict check, Q-8 (a)):
 * `payment_processing` while a programme order of the enrollment is payable or paid and not yet
 * processed by the confirm step. Additive. 006:T083 (SRS DEC-199): `offer_late` to a student who paid
 * the assessment's fee, once the offer is late: a cancellation would keep the fee, the report
 * (`programme.reportLateOffer`) gives it back. Additive.
 */
export const programmeCancelRefusal = z.enum([
  'rest_paid',
  'closed',
  'assessment_not_settled',
  'payment_processing',
  'offer_late',
]);

/**
 * 006:T016 (FR-713a, SRS DEC-95; B-P3's conflict check, B-P2 Q-B1's precedent: one refusal enum per
 * procedure): `programme.autoRenewOff`'s refusals: `party_suspended` while a `teacher_suspended` or
 * `student_suspended` case is open, `closed` once the programme is closed or its enrollment no longer
 * `confirmed`. Additive.
 */
export const programmeAutoRenewOffRefusal = z.enum(['party_suspended', 'closed']);

/** `programme.autoRenewOff` and `programme.cancel`: the student's, on the enrollment. */
export const programmeActionInput = z.object({
  enrollmentId: z.uuid(),
  idempotencyKey,
});

/** `programme.autoRenewOff`'s and `programme.cancel`'s answer. */
export const programmeActionOutput = z.object({ ok: z.literal(true) });

/**
 * 006:T079 (the owner, 2026-12-23; SRS DEC-183; FR-706a as amended): `programme.reportLateOffer`, the
 * student's report that the teacher's offer is late, keyed, taking `programmeActionInput`: the report
 * as it stands, the first one's instant when one was made already.
 */
export const programmeReportLateOfferOutput = z.object({ reportedAt: z.iso.datetime() });

/**
 * Why a report is refused, as `CONFLICT`'s `details.cause`: the programme no longer awaits its offer;
 * the assessment was not held, or is to be held again; the offer is not late yet (`offerReport.from`).
 */
export const programmeReportLateOfferRefusal = z.enum([
  'not_awaiting_offer',
  'assessment_not_delivered',
  'too_early',
]);

// 006:T028 amended (B-FA lane r2; SRS DEC-116's note, FR-754's note of 2026-12-01; the owner's «لا
// انا عايز زر التجديد يكون لكل اشتراك», «يبقى شغال ديفولت», «ايوة»): the renewal switch per enrollment,
// replacing the package's `teacher.packages.setRenewal` (never released).

/**
 * `programme.setRenewal`: the caller's own recitation enrollment's renewal switch on or off, keyed
 * (scope `programme.setRenewal`). Strict: the teacher is the session's, never the input's
 * (R-GENDER-4).
 */
export const programmeSetRenewalInput = z
  .object({ enrollmentId: z.uuid(), on: z.boolean(), idempotencyKey })
  .strict();

/**
 * Its answer: the switch as stored; on a late turn-on (the enrollment ended with it off), the one
 * renewal it opened. A late turn-on that cannot open is refused, the switch left off.
 */
export const programmeSetRenewalOutput = z.object({
  renewalEnabled: z.boolean(),
  lateOpen: z.object({ outcome: z.literal('opened'), enrollmentId: z.uuid() }).exactOptional(),
});

/**
 * `programme.setRenewal`'s `CONFLICT` causes: the programme is no recitation one; the switch turned
 * off while this enrollment's renewal is open (`until`: its window's end); a late turn-on past
 * `renewal_late_open_days` (`until`: the last instant) or with the weekly time taken.
 */
export const programmeSetRenewalRefusal = z.enum([
  'not_recitation_programme',
  'renewal_lock',
  'late_open_passed',
  'time_taken',
  // PR #165 r1, the owner's «موافق ب» (2026-12-02): a late turn-on with the package inactive, the
  // payee unverified in live mode, or either party's account not active (`renewal_unavailable`: the
  // party never named, the review session's decision of 2026-12-02).
  'package_inactive',
  'payee_unverified',
  'renewal_unavailable',
]);

// 006:T026 of specs/006-programme (B-FA; SRS DEC-115; FR-738 to FR-745; the conflict check's
// §2.2): the free assessment, `booking.assessment.bookFree` and `booking.assessment.freeStatus`.
// Additive (R-API-9).

/**
 * `booking.assessment.bookFree`: the student's own open hold of a programme package booked free
 * under the track's open offer, with what the checkout showed (the fee and the length, as Pay sends
 * it; the package is compared again under the locks, `SUMMARY_CHANGED`). Keyed. No gateway order
 * is created: the enrollment is confirmed and its session 1 written (FR-743).
 */
export const bookFreeInput = z.object({
  holdId: z.uuid(),
  quoted: checkoutQuotedSummary,
  idempotencyKey,
});

/** The confirmed enrollment the free booking wrote; its programme `awaiting_offer`, `free`. */
export const bookFreeOutput = z.object({ enrollmentId: z.uuid() });

/**
 * `booking.assessment.bookFree`'s `CONFLICT` causes (`details.cause`), in the order they are read
 * (FR-738 to FR-742): no open offer of the track or its end date passed; the student's counted free
 * assessments in the offer at the count; the offer's period over; fewer than N Cairo days since the
 * last counted one (`details.nextDay`, the next allowed Cairo day); the track's daily cap reached;
 * the track's fee unset. Today's hold refusals stand beside them (`HOLD_EXPIRED`, `SUMMARY_CHANGED`,
 * `SLOT_TAKEN`, `NOT_BOOKABLE`, `ACCOUNT_NOT_ACTIVE`).
 */
export const bookFreeRefusal = z.enum([
  'free_off',
  'free_used_up',
  'free_period_ended',
  'free_wait_days',
  'free_cap_today',
  'assessment_fee_unset',
]);

/** `booking.assessment.freeStatus`: the student's free allowance on a track, for the booking sheet. */
export const freeStatusInput = z.object({ track: packageTrack });

/**
 * The student's free allowance (FR-745), shown only while the track's offer is open: `off` shows
 * nothing (no open offer, or the fee unset); `available` with the free assessments left and the
 * instant the allowance lasts to (the period's end or the offer's end date, the earlier; null with
 * neither); `wait` with the next allowed Cairo day; `cap_today`; `used_up` and `period_ended`, the
 * pay option alone.
 */
export const freeStatusOutput = z.discriminatedUnion('state', [
  z.object({ state: z.literal('off') }),
  z.object({
    state: z.literal('available'),
    remaining: z.int().positive(),
    until: z.iso.datetime().nullable(),
  }),
  z.object({ state: z.literal('wait'), nextDay: calendarDate }),
  z.object({ state: z.literal('cap_today') }),
  z.object({ state: z.literal('used_up') }),
  z.object({ state: z.literal('period_ended') }),
]);

// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-761; the conflict check's §2.2a, §2.5):
// a later recitation package with the same teacher, booked with no assessment,
// `booking.programme.bookAgain`. Additive (R-API-9).

/**
 * `booking.programme.bookAgain`: the student's own open hold of a recitation programme package
 * whose teacher already held an assessment with them, with what the checkout showed (as Pay sends
 * it; compared again under the locks, `SUMMARY_CHANGED`). Keyed. No gateway order is created: the
 * enrollment is confirmed with no session, its programme `awaiting_offer` with no assessment.
 * 006:T046 (B-MW; SRS DEC-127; FR-791): or of an ijazah programme package, whose teacher already
 * held an ijazah-track assessment with them; its offer takes either plan, with no fee.
 */
export const bookAgainInput = z.object({
  holdId: z.uuid(),
  quoted: checkoutQuotedSummary,
  idempotencyKey,
});

/** The confirmed enrollment `bookAgain` wrote; its programme `awaiting_offer`, `none`. */
export const bookAgainOutput = z.object({ enrollmentId: z.uuid() });

/**
 * `booking.programme.bookAgain`'s `CONFLICT` causes (`details.cause`): no assessment this teacher
 * held with the student, or the package no recitation programme one (`assessment_needed`: the
 * ordinary booking applies). 006:T034 (FR-764): the creation switch closes no booking, so lane r's
 * unreleased `programme_disabled` is removed. Today's
 * hold refusals stand beside them (`HOLD_EXPIRED`, `SUMMARY_CHANGED`, `SLOT_TAKEN`, `NOT_BOOKABLE`,
 * `ACCOUNT_NOT_ACTIVE`). 006:T033 (B-FA; FR-763; the owner's top switches, 2026-12-01): its own
 * switch `book_again_enabled` off (`feature_off`); a programme booked before goes on. Additive.
 * 006:T046 (FR-791, FR-793): on the ijazah track, `assessment_needed` with no ijazah-track
 * assessment of the pair, `feature_off` with `ijazah_book_again_enabled` off; no new cause.
 */
export const bookAgainRefusal = z.enum(['assessment_needed', 'feature_off']);

export type ProgrammeState = z.infer<typeof programmeState>;
export type ProgrammePlan = z.infer<typeof programmePlan>;
export type ProgrammeRequestKind = z.infer<typeof programmeRequestKind>;
export type ProgrammeRequestStatus = z.infer<typeof programmeRequestStatus>;
export type ProgrammeStartRefusal = z.infer<typeof programmeStartRefusal>;
export type ProgrammeGetInput = z.infer<typeof programmeGetInput>;
export type ProgrammeOffer = z.infer<typeof programmeOffer>;
export type ProgrammeCard = z.infer<typeof programmeCard>;
export type ProgrammeGetOutput = z.infer<typeof programmeGetOutput>;
export type EnrollmentProgramme = z.infer<typeof enrollmentProgramme>;
export type ProgrammeOfferTerms = z.infer<typeof programmeOfferTerms>;
export type ProgrammeWeeklyTime = z.infer<typeof programmeWeeklyTime>;
export type ProgrammeStretch = z.infer<typeof programmeStretch>;
export type ProgrammeOfferTime = z.infer<typeof programmeOfferTime>;
export type ProgrammeOfferedTime = z.infer<typeof programmeOfferedTime>;
export type ProgrammeOfferInput = z.infer<typeof programmeOfferInput>;
export type ProgrammeOfferOutput = z.infer<typeof programmeOfferOutput>;
export type ProgrammeOfferRefusal = z.infer<typeof programmeOfferRefusal>;
export type ProgrammeConsents = z.infer<typeof programmeConsents>;
export type ProgrammePayInput = z.infer<typeof programmePayInput>;
export type ProgrammeRenewInput = z.infer<typeof programmeRenewInput>;
export type ProgrammeCheckoutOutput = z.infer<typeof programmeCheckoutOutput>;
export type ProgrammePayRefusal = z.infer<typeof programmePayRefusal>;
export type ProgrammeRenewRefusal = z.infer<typeof programmeRenewRefusal>;
export type ProgrammeRequestInput = z.infer<typeof programmeRequestInput>;
export type ProgrammeRequestOutput = z.infer<typeof programmeRequestOutput>;
export type ProgrammeRequestRefusal = z.infer<typeof programmeRequestRefusal>;
export type ProgrammeCancelRefusal = z.infer<typeof programmeCancelRefusal>;
export type ProgrammeAutoRenewOffRefusal = z.infer<typeof programmeAutoRenewOffRefusal>;
export type ProgrammeActionInput = z.infer<typeof programmeActionInput>;
export type ProgrammeActionOutput = z.infer<typeof programmeActionOutput>;
export type ProgrammeReportLateOfferOutput = z.infer<typeof programmeReportLateOfferOutput>;
export type ProgrammeReportLateOfferRefusal = z.infer<typeof programmeReportLateOfferRefusal>;
export type BookFreeInput = z.infer<typeof bookFreeInput>;
export type BookFreeOutput = z.infer<typeof bookFreeOutput>;
export type BookFreeRefusal = z.infer<typeof bookFreeRefusal>;
export type FreeStatusInput = z.infer<typeof freeStatusInput>;
export type FreeStatusOutput = z.infer<typeof freeStatusOutput>;
export type BookAgainInput = z.infer<typeof bookAgainInput>;
export type BookAgainOutput = z.infer<typeof bookAgainOutput>;
export type BookAgainRefusal = z.infer<typeof bookAgainRefusal>;

// 006:T029 of specs/006-programme (B-FA; SRS DEC-118's note; FR-757's and FR-758's notes; the owner's
// Q-s5.2 (a) and Q-s8 of 2026-12-01): the student's end of an assessment that will not happen,
// `programme.noSuitableTime` (admitted `assessment_no_time_cancel_days` Cairo days after the teacher's
// postponement with no new time booked) and `programme.requestRefund` (after the teacher's absence at
// the assessment and at its make-up), each keyed, taking `programmeActionInput`. The programme closes
// `assessment_not_suitable`; a paid one opens the administrator's `assessment_refund_request` case,
// a free one is returned. Refused `CONFLICT` with `details.cause` one of these, each writing nothing.

/** What the close did: the refund case opened (paid), or the free assessment returned (free). */
export const programmeAssessmentEndOutput = z.object({
  closed: z.literal(true),
  refund: z.enum(['case_opened', 'free_returned']),
});

/** Why the end was refused, as `CONFLICT`'s `details.cause`. */
export const programmeAssessmentEndRefusal = z.enum([
  'closed',
  'not_teacher_postponed',
  'no_time_wait_not_passed',
  'new_time_booked',
  'not_absent_twice',
]);

export type ProgrammeAssessmentEndOutput = z.infer<typeof programmeAssessmentEndOutput>;
export type ProgrammeAssessmentEndRefusal = z.infer<typeof programmeAssessmentEndRefusal>;
export type ProgrammeSetRenewalInput = z.infer<typeof programmeSetRenewalInput>;
export type ProgrammeSetRenewalOutput = z.infer<typeof programmeSetRenewalOutput>;
export type ProgrammeSetRenewalRefusal = z.infer<typeof programmeSetRenewalRefusal>;
export type ProgrammeNotes = z.infer<typeof programmeNotes>;
export type ProgrammeNotesUpdateInput = z.infer<typeof programmeNotesUpdateInput>;
export type ProgrammeNotesUpdateOutput = z.infer<typeof programmeNotesUpdateOutput>;
export type ProgrammeNotesUpdateRefusal = z.infer<typeof programmeNotesUpdateRefusal>;
