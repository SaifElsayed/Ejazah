// T038: the `platform` namespace of the user surface (app-surface.md "`platform` and `catalog`";
// FR-145, ADR 0021 D4): the public configuration the apps read at start-up and cache.
import { z } from 'zod';

/** One email address, as the wire carries it; lower-casing is the service's. */
export const emailAddress = z.email();

/** The version of the Terms a person accepts: the `terms_version` setting's value (FR-127). */
export const termsVersion = z.string().min(1).max(32);

/** A whole number of seconds or minutes a setting holds, at least one. */
const settingCount = z.int().positive();

/**
 * The numbers the phone reads a pending checkout by (T002, FR-383), each from its setting:
 * Processing reads every `processingPollSeconds` until `confirmationTimeoutSeconds`; Confirming
 * reads every `confirmingPollSeconds` for at most `confirmingPollWindowMinutes`.
 */
export const checkoutPolling = z.object({
  confirmationTimeoutSeconds: settingCount,
  processingPollSeconds: settingCount,
  confirmingPollSeconds: settingCount,
  confirmingPollWindowMinutes: settingCount,
});

/**
 * 003:T104 (ADR 0025 D1, SRS DEC-80, §3.14): the teacher's share of each gateway order, a whole
 * percent from 0 to 100, an administrator's setting. Not secret: the Terms state the commission.
 */
export const teacherSharePercent = z.int().min(0).max(100);

/**
 * 003:T109 (SRS DEC-87, ADR 0025 D7): the server's payment mode. In `test` every app shows
 * «نسخة تجريبية»; flipping to `live` is the owner's environment value, never a code change.
 */
export const paymentMode = z.enum(['test', 'live']);

/**
 * `platform.publicConfig`'s answer: the support address, the current Terms version, (T002) the
 * checkout numbers, and (003:T104, Q-A3 (a)) the teacher's share rate the package editor shows the
 * share by while the price is typed.
 */
export const publicConfigOutput = z.object({
  supportEmail: emailAddress,
  termsVersion,
  checkout: checkoutPolling,
  teacherSharePercent,
  /** 003:T109: the payment mode, so every app shows «نسخة تجريبية» in test mode. */
  paymentMode,
  /**
   * B-P4 round 2 (the owner's delegation to the review session, 2026-11-25; Q-B1 (a); SRS §3.14,
   * DEC-94): the programme's switch, `programme_enabled` 1, so the phone shows the programme's
   * entries only while it is on. Additive (R-API-9). 006:T034 (FR-764): every package is a programme
   * one, so it is always true; creation is `packageCreation`'s.
   */
  programmeEnabled: z.boolean(),
  /**
   * 006:T034 (B-FA lane k; FR-764; the review session's decision of 2026-12-01): whether a teacher may
   * create a new package in each track now, the creation switches `programme_enabled` (`ijazah`) and
   * `recitation_programme_enabled` (`recitation`), so the phone disables «create package» before a
   * press. Replaces lane x's unreleased `recitationProgrammeEnabled`. Additive (R-API-9).
   */
  packageCreation: z.object({ ijazah: z.boolean(), recitation: z.boolean() }).optional(),
  /**
   * 006:T028 amended (B-FA lane r2; the review session's rule, 2026-12-01): `renewal_pay_days`, a
   * recitation renewal's days to pay from its opening, so the phone says «محجوزًا له {days}». Additive
   * (R-API-9).
   */
  renewalPayDays: z.int().positive().optional(),
  /**
   * 006:T043/T044 (B-MW lane h, Q-f5; owner-decisions §H 63): the four switches of the weekly times,
   * `multiple_weekly_times_enabled`, `time_change_add_enabled`, `time_change_swap_enabled` and
   * `time_change_remove_enabled`, so the phone hides an action while its switch is off; the server
   * refuses it as well (`feature_off`, `weekly_times_disabled`). Additive (R-API-9).
   */
  weeklyTimes: z
    .object({ multiple: z.boolean(), add: z.boolean(), swap: z.boolean(), remove: z.boolean() })
    .optional(),
  /**
   * 004:T086 (SRS §3.14, FR-SESS-7 as amended on 2026-12-08): `upload_max_bytes`, the largest file any
   * upload takes, so the phone refuses a larger one before it reads it. Additive (R-API-9).
   */
  uploadMaxBytes: z.int().positive().optional(),
  /**
   * 004:T089 (SRS §3.14, DEC-129): the chat's files turned on, `chat_attachments_enabled` 1, so the phone
   * hides the attach button while they are off; the server refuses a file as well (`feature_off`).
   * Additive (R-API-9).
   */
  chatAttachments: z.boolean().optional(),
  /**
   * 004:T090 (SRS §3.14, DEC-132, R3 (b)): the move request turned on, `move_request_enabled` 1, so
   * the phone hides «حلقة واحدة فقط» while it is off; the server refuses a new one as well
   * (`feature_off`). Additive (R-API-9).
   */
  moveRequest: z.boolean().optional(),
  /**
   * 005:T029 (SRS §3.14, DEC-142): the notification centre turned on, `notification_centre_enabled`
   * 1, so the phone hides the bell and its page while it is off; the server refuses the four calls as
   * well (`feature_off`). Additive (R-API-9).
   */
  notificationCentre: z.boolean().optional(),
  /**
   * 003:T138 (SRS §3.14, DEC-132): the postponement without consent turned on, `postponement_enabled`
   * 1, so both phones hide the postpone entry while it is off (the default); the server refuses a new
   * postponement as well (`feature_off`). Additive (R-API-9).
   */
  postponement: z.boolean().optional(),
  /**
   * 004:T093 (SRS DEC-144, FR-SESS-21 as amended; 004 FR-517): `room_end_warning_minutes`, the minutes
   * before the scheduled end in which the room's timer turns into the warning; 0 is no warning.
   * Additive (R-API-9).
   */
  roomEndWarningMinutes: z.int().nonnegative().optional(),
  /**
   * 002:T250 (SRS §3.14, DEC-165): new bookings turned on, `new_bookings_enabled` 1, so the phone says
   * they are not available in place of its booking buttons while they are off; the server refuses one as
   * well (`feature_off`, switch `new_bookings`). Absent reads as on. Additive (R-API-9).
   */
  newBookings: z.boolean().optional(),
});

export type PublicConfig = z.infer<typeof publicConfigOutput>;
