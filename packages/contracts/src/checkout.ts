// T031: the `checkout` namespace of the user surface (specs/003-booking/contracts/app-surface.md
// "`checkout` — payments"; FR-351 to FR-358, FR-380 to FR-386, FR-BOOK-12).
//
// `hold` places the slot hold, `pay` writes the enrollment and hands over the gateway's hosted
// checkout, `retry` creates a new order on the same hold; the three are keyed and return the first
// outcome on a repeat (FR-357), so each carries the kernel's idempotency key and is listed in
// `idempotent-procedures.ts`. `current` is what `CheckoutPrevious` shows, `continue` reopens the
// payable order's page (FR-BOOK-12 (c)), `status` is the enrollment as the server holds it: the phone
// renders success only from `confirmed` there (FR-380, R-HONEST-1). Every input names what is asked
// for and never who asks (R-GENDER-4). Money crosses as `_piasters` integers (R-MONEY-1); instants as
// UTC, a session with its local date, local start and zone beside them (R-TIME-6). The hosted
// checkout's address leaves the server only on `pay`, `retry` and `continue` (data-model §2.4.1).
import { z } from 'zod';

import { holdPreferences, MAX_WEEKLY_TIMES, sessionPreview, weeklySlotIds } from './booking.js';
import { subjectSummary } from './catalog.js';
import { idempotencyKey } from './idempotency-key.js';
import { calendarDate, timeZone } from './onboarding.js';
import {
  MAX_SESSION_COUNT,
  packagePricePiasters,
  packageTrack,
  riwayaSummary,
  sessionLengthMinutes,
} from './packages.js';
import { moneyAmount, pricingCountryRefusal } from './pricing.js';
import { slotDayOfWeek, slotStartTimeLocal } from './slots.js';

/** ERD `enrollment_status`; `confirmed` is written only by `confirm-enrollment` (FR-366). */
export const enrollmentStatus = z.enum([
  'pending_payment',
  'confirmed',
  'completed',
  'terminated_no_show',
  'cancelled',
]);

/** ERD `cancellation_reason`: why an enrollment was cancelled (FR-363, SRS FR-PAYG-6). */
export const enrollmentCancellationReason = z.enum([
  'payment_expired',
  'payment_failed',
  'admin',
  'gender_correction',
  'teacher_suspended',
  'slot_unavailable',
  'checkout_abandoned',
  'account_deleted',
  // 006:T003 (ADR 0024; ERD changelog row 65): a programme's closings, the student's declined
  // offer, the offer lapsed unpaid, an approved refusal and an approved stop; added, additively
  // (R-API-9).
  'offer_declined',
  'offer_lapsed',
  'assessment_refused',
  'programme_stopped',
  // 006:T024 (B-FA; SRS DEC-118; ERD changelog row 89): the student's «no suitable time» after the
  // teacher postponed the assessment closes the programme; added, additively (R-API-9).
  'assessment_not_suitable',
]);

/** ERD `payment_status`: a gateway order's status, moved only by its signed events (FR-365). */
export const paymentStatus = z.enum(['created', 'paid', 'failed', 'expired', 'refunded']);

/**
 * The gateway's hosted checkout: a web address the phone opens in the browser, never a scheme the
 * phone would run (`javascript:`, `file:`, the app's own). The stand-in serves it on the API's
 * origin, plain HTTP in development (contracts/gateway.md).
 */
export const checkoutUrl = z.url({ protocol: /^https?$/ });

/**
 * The one payment summary (FR-358): the teacher, then the package as subject, sessions and minutes
 * with its track, then the price. On `hold` and `current` the package's; on `status` the
 * enrollment's snapshot (FR-354).
 */
export const checkoutSummary = z.object({
  teacher: z.object({ teacherId: z.uuid(), displayName: z.string() }),
  subject: subjectSummary,
  track: packageTrack,
  sessionCount: z.int().min(1).max(MAX_SESSION_COUNT),
  sessionDurationMinutes: sessionLengthMinutes,
  price_piasters: packagePricePiasters,
  /**
   * 003:T135 (FR-358 as amended): the riwaya of the list of the approved ijazah the package names,
   * which the line says «إجازة برواية …»; absent otherwise. Additive.
   */
  riwaya: riwayaSummary.exactOptional(),
  /**
   * 006:T059 (FR-805, FR-807): what the student pays, in their own currency, which the screen draws.
   * `price_piasters` stays, its worth in pounds (R-API-9). Absent where no country priced it.
   */
  price: moneyAmount.exactOptional(),
  /** 006:T059 (FR-805): in its place where the hold's country can no longer be paid from. */
  notPayable: z
    .object({ cause: pricingCountryRefusal, price_usd_cents: z.int().positive() })
    .exactOptional(),
});

/** One session of an enrollment, as every output carries it (FR-393, R-TIME-6). */
export const enrollmentSession = z.object({
  sequenceNumber: z.int().positive(),
  localDate: calendarDate,
  startTimeLocal: slotStartTimeLocal,
  timezone: timeZone,
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
});

/**
 * 006:T039 (B-MW lane c1; SRS DEC-121; FR-766): the package and the student's weekly times,
 * `slotIds`, one to seven. An app built before sends one `slotId`, read as one time (R-API-9: the
 * field stays, now optional); never both. The server reads them through `holdSlotIdsOf`. 006:T040
 * (§H 52 (3)): the student's optional preferences, carried on the hold to the programme.
 */
export const checkoutHoldInput = z
  .object({
    packageId: z.uuid(),
    slotIds: weeklySlotIds.optional(),
    slotId: z.uuid().optional(),
    // 006:T040 (owner-decisions §H 52 (3), Q-d2 (a)): optional, additive (R-API-9).
    preferences: holdPreferences.optional(),
    idempotencyKey,
  })
  .refine(({ slotIds, slotId }) => (slotIds === undefined) !== (slotId === undefined), {
    message: 'Name the times as `slotIds`, or one as `slotId`',
  });

/** 006:T039: the hold's weekly times as sent: `slotIds`, or an old app's one `slotId` as one time. */
export function holdSlotIdsOf(
  input: Pick<z.infer<typeof checkoutHoldInput>, 'slotIds' | 'slotId'>,
): readonly string[] {
  if (input.slotIds !== undefined) return input.slotIds;
  return input.slotId === undefined ? [] : [input.slotId];
}

/**
 * Pay is accepted before this instant and refused from it (`HOLD_EXPIRED`): the hold's expiry minus
 * the grace, which is also the expiry of the order Pay creates (FR-355, FR-PAYG-6). The checkout's
 * countdown runs to it (FR-358). B30, additive (R-API-9).
 */
const checkoutPayBy = z.iso.datetime();

/** The hold, until when it lasts, and what the checkout screen shows (FR-358, FR-386). */
export const checkoutHoldOutput = z.object({
  holdId: z.uuid(),
  expiresAt: z.iso.datetime(),
  payBy: checkoutPayBy,
  summary: checkoutSummary,
  firstSession: sessionPreview,
  lastSession: sessionPreview,
});

/**
 * What the student saw on the summary when they pressed Pay (the owner's decisions of 2026-11-03):
 * the price, the session count, the length and the track, under the summary's own names. A package
 * that no longer matches refuses `SUMMARY_CHANGED` before any order, with nothing written.
 */
export const checkoutQuotedSummary = z.object({
  price_piasters: packagePricePiasters,
  /** 006:T060 (FR-808): the summary's `price` as the student saw it, sent where it came. */
  price: moneyAmount.exactOptional(),
  sessionCount: z.int().min(1).max(MAX_SESSION_COUNT),
  sessionDurationMinutes: sessionLengthMinutes,
  track: packageTrack,
});

/** Pay on the hold, with the summary the student saw. */
export const checkoutPayInput = z.object({
  holdId: z.uuid(),
  quoted: checkoutQuotedSummary,
  idempotencyKey,
});

/**
 * 006:T061 (FR-815): the order was of 0 and is settled: the app opens no page and reads the enrollment.
 * `checkoutUrl` then names one where nothing is paid, for an app built before. Additive (R-API-9).
 */
export const checkoutPaid = z.literal(true).exactOptional();

/** The hosted checkout handed over, and the order's expiry the countdown runs to (FR-358). */
export const checkoutHandover = z.object({
  checkoutUrl,
  paid: checkoutPaid,
  orderExpiresAt: z.iso.datetime(),
});

export const checkoutPayOutput = checkoutHandover.extend({ enrollmentId: z.uuid() });

export const checkoutRetryInput = z.object({ enrollmentId: z.uuid(), idempotencyKey });

export const checkoutRetryOutput = checkoutHandover;

/**
 * 002:T236 (the owner's round 2, 1): one weekly time of the hold's group, the slot's stored day (the
 * teacher's zone) and `HH:MM` start, and `startsAt`, its next start the student would get, which the
 * app draws as a weekday and a time in the student's own zone.
 */
export const checkoutWeeklyTime = z.object({
  slotId: z.uuid(),
  dayOfWeek: slotDayOfWeek,
  startTimeLocal: slotStartTimeLocal,
  startsAt: z.iso.datetime(),
});

/**
 * The student's unexpired hold, if any: what `Checkout` and `CheckoutPrevious` show (FR-BOOK-12,
 * FR-358). `firstSession` and `lastSession` are the sessions the student would get if confirmed at
 * the read's instant, by FR-368's rule, as `booking.slots` previews them (FR-386; T085, additive).
 */
export const checkoutCurrentHold = z.object({
  holdId: z.uuid(),
  expiresAt: z.iso.datetime(),
  payBy: checkoutPayBy,
  /** Absent before Pay. */
  enrollmentId: z.uuid().optional(),
  summary: checkoutSummary,
  firstSession: sessionPreview,
  lastSession: sessionPreview,
  /** The enrollment's last order; `canContinue` while it is still payable. */
  lastOrder: z
    .object({ status: paymentStatus, expiresAt: z.iso.datetime(), canContinue: z.boolean() })
    .optional(),
  /** 002:T236: the group's weekly times in the order the student chose them. Additive (R-API-9). */
  weeklyTimes: z.array(checkoutWeeklyTime).min(1).max(MAX_WEEKLY_TIMES).exactOptional(),
  /** 002:T236: a programme package's assessment, the one session both previews name. Additive. */
  assessment: sessionPreview.exactOptional(),
});

/**
 * 006:T009 (the owner's Q-C2 (a); R-509, FR-BOOK-12): the student's programme order still payable
 * (`programme.pay`'s, which has no hold), so `CheckoutPrevious` shows it and `checkout.continue` with
 * its enrollment hands its page back. Not a hold: it shows the payable order only. Additive.
 */
export const checkoutCurrentProgrammeOrder = z.object({
  enrollmentId: z.uuid(),
  expiresAt: z.iso.datetime(),
  canContinue: z.boolean(),
});

/**
 * `checkout.current`'s answer; an empty object when the student holds nothing and has no payable
 * programme order.
 */
export const checkoutCurrentOutput = z.object({
  hold: checkoutCurrentHold.optional(),
  programmeOrder: checkoutCurrentProgrammeOrder.optional(),
});

export const checkoutContinueInput = z.object({ enrollmentId: z.uuid() });

export const checkoutContinueOutput = checkoutHandover;

export const checkoutStatusInput = z.object({ enrollmentId: z.uuid() });

/**
 * The enrollment as the server holds it (FR-380 to FR-386): its status and reason, its last order
 * with the reference FR-384's message gives, its snapshot, its sessions once generated, and the
 * first session's quoted and actual local dates when they differ (FR-386). The order carries no
 * amount: the gateway's gross, fee and net stay in `modules/payments` (R-MONEY-6, ADR 0007), and
 * the price the student was charged is the snapshot's, `summary.price_piasters` (ERD `payments`).
 */
export const checkoutStatusOutput = z.object({
  status: enrollmentStatus,
  cancellationReason: enrollmentCancellationReason.optional(),
  lastOrder: z.object({
    status: paymentStatus,
    reference: z.string().min(1),
  }),
  summary: checkoutSummary,
  sessions: z.array(enrollmentSession).optional(),
  firstSessionMoved: z.object({ quoted: calendarDate, actual: calendarDate }).optional(),
});

export type EnrollmentStatus = z.infer<typeof enrollmentStatus>;
export type EnrollmentCancellationReason = z.infer<typeof enrollmentCancellationReason>;
export type PaymentStatus = z.infer<typeof paymentStatus>;
export type CheckoutSummary = z.infer<typeof checkoutSummary>;
export type EnrollmentSession = z.infer<typeof enrollmentSession>;
export type CheckoutHoldInput = z.infer<typeof checkoutHoldInput>;
export type CheckoutHoldOutput = z.infer<typeof checkoutHoldOutput>;
export type CheckoutQuotedSummary = z.infer<typeof checkoutQuotedSummary>;
export type CheckoutPayInput = z.infer<typeof checkoutPayInput>;
export type CheckoutHandover = z.infer<typeof checkoutHandover>;
export type CheckoutPayOutput = z.infer<typeof checkoutPayOutput>;
export type CheckoutRetryInput = z.infer<typeof checkoutRetryInput>;
export type CheckoutRetryOutput = z.infer<typeof checkoutRetryOutput>;
export type CheckoutWeeklyTime = z.infer<typeof checkoutWeeklyTime>;
export type CheckoutCurrentHold = z.infer<typeof checkoutCurrentHold>;
export type CheckoutCurrentOutput = z.infer<typeof checkoutCurrentOutput>;
export type CheckoutContinueInput = z.infer<typeof checkoutContinueInput>;
export type CheckoutContinueOutput = z.infer<typeof checkoutContinueOutput>;
export type CheckoutStatusInput = z.infer<typeof checkoutStatusInput>;
export type CheckoutStatusOutput = z.infer<typeof checkoutStatusOutput>;
