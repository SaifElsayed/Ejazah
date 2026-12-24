// T002 of specs/005-certification (research R-410; FR-624, FR-626): every settings key the seed
// plants, with its schema, its bounds, its unit, its group on the panel's settings page (T024) and the
// SRS §3.14 row it governs.
//
// THE DEFAULT IS THE SEED'S (005:T024, B49's Q-A1 (a); FR-624). Each entry carries the value
// `prisma/seed.ts` plants, which `settings.list` answers as the key's default; the spec asserts the
// two are equal, key by key, so a change to one is a red until the other follows.
//
// EXACTLY THE SEED'S KEYS (Q2 (a), B45's conflict check). `tests/seed/settings-registry.spec.ts`
// runs the real `prisma/seed.ts` and asserts the two lists are equal, both ways. A §3.14 row with no
// seed key yet joins with its seed row, in the batch that seeds it.
//
// THE SCHEMA IS THE READ SITE'S. Where the kernel or a shared package reads a key, its schema is
// imported here, never restated: `rateLimitSetting`, `uploadMaxBytes`, `documentLinkTtl`,
// `liveMaxConnections`, and the contracts' `termsVersion`, `checkoutPolling`, `teacherSharePercent`
// and `priceAverageMinTeachers` (track 2's two keys, joined at B45's merge of develop). A module's read
// site cannot be imported (the kernel depends on no module, docs/ARCHITECTURE.md:206), so the rule
// it reads with is stated once below and the spec checks it against every module schema a public
// entry exports.
//
// BOUNDS (Q3 (a)). The minimum is the read site's schema's: the spec asserts the schema admits it
// and refuses the value below it. A maximum stands only where a document or the unit names one:
// a percent is at most 100; the signed-in default's limit is at most 200 (SRS NFR-SEC-12);
// `price_average_min_teachers` is at most 100 (§3.14's row, «2–100»); a signed
// link lives at most `MAX_LINK_SECONDS` (the storage port refuses longer). No other number is
// chosen here; the full table of minima and maxima waits for the owner's signature after 11/27
// (the «Moved» line under T002).
import {
  checkoutPolling,
  makeupFallbackLookbackDays,
  makeupTimeHorizonDays,
  makeupTimesMinimum,
  priceAverageMinTeachers,
  sessionLengthMinutes,
  teacherSharePercent,
  termsVersion,
} from '@ijazah/contracts';
import { z } from 'zod';

import { rateLimitSetting } from '../guards/rate-limit.guard.js';
import { uploadMaxBytes } from '../guards/upload.middleware.js';
import { MAX_LINK_SECONDS } from '../ports/storage/storage.port.js';
import { documentLinkTtl, liveMaxConnections, minAppBuild } from './keys.js';

export type SettingUnit =
  | 'percent'
  | 'seconds'
  | 'minutes'
  | 'hours'
  | 'days'
  | 'weeks'
  | 'count'
  | 'bytes'
  // 006:T002 (R-515, Q-6): an amount in whole piasters, which the panel shows and takes in pounds.
  | 'piasters'
  // 006:T054 (DEC-148): an amount in whole US cents, which the panel shows and takes in dollars.
  | 'usd_cents'
  | 'rate_limit'
  | 'version';

/** The panel's sections; the first four are the catalogue's (`apps/admin/src/i18n/*.json`, `settings.groups`). */
export type SettingGroup =
  'booking' | 'sessions' | 'notifications' | 'general' | 'accounts' | 'admin' | 'rateLimits';

/** One number's range. `minExclusive` when the schema refuses the minimum itself (`positive()` on a decimal). */
export interface SettingBound {
  readonly min: number;
  readonly minExclusive: boolean;
  /** Only where a document or the unit names one (Q3 (a)); otherwise none. */
  readonly max: number | null;
}

/** Where the numbers of a value sit: the value, each offset of a list, or a rate limit's two fields. */
export type SettingBounds =
  | { readonly shape: 'number'; readonly value: SettingBound }
  | { readonly shape: 'list'; readonly each: SettingBound }
  | {
      readonly shape: 'rate_limit';
      readonly limit: SettingBound;
      readonly windowSeconds: SettingBound;
    }
  | { readonly shape: 'text' };

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** A setting's value as the seed plants it and the contract's `z.json()` reads it: never null. */
export type SettingValue = Exclude<Json, null>;

/** A rate limit's value, as `rateLimitSetting` reads it. */
type RateLimitValue = { readonly limit: number; readonly window_seconds: number };

export interface SettingEntry {
  readonly schema: z.ZodType;
  readonly bounds: SettingBounds;
  readonly unit: SettingUnit;
  readonly group: SettingGroup;
  /** The §3.14 row's setting cell, without its italic notes, or `OPERATIONAL_SETTINGS_ROW`. */
  readonly srsRow: string;
  /**
   * The value `prisma/seed.ts` plants, which `settings.list` answers as the key's default (FR-624;
   * B49's Q-A1 (a)). Required, so an entry without one fails the type check; the registry spec
   * asserts each equals the seed's.
   */
  readonly default: SettingValue;
}

/** A key of the paragraph after §3.14's table, read by a sweep or a service, not a person's decision. */
export const OPERATIONAL_SETTINGS_ROW = '§3.14, operational settings';

/** A whole number, at least one: the rule most read sites hold, each in its own module. */
export const positiveWhole = z.int().positive();

/** A whole number, zero included: a lead, a grace, a buffer or a window that may be none. */
export const wholeNonNegative = z.int().nonnegative();

/** `attendance_threshold_pct`, as `sessions/evaluation.service.ts` and `telemetry.ts` read it. */
export const attendancePercent = z.number().positive();

/**
 * `reminder_offsets_minutes`: read by `jobs/send-reminder.ts` (005:T017). Each
 * offset is a whole number of minutes ahead of the session (SRS FR-BOOK-8, «ahead of each session»).
 */
export const reminderOffsets = z.array(z.int().positive());

/**
 * `teacher_ijazahs_max` (002:T209): a whole count from 1 to 10, the owner's bound of 2026-12-14
 * (third round, 3 (a)); verification's read site imports it from here, the registry's bound refusing
 * a change above it.
 */
export const TEACHER_IJAZAHS_MAX = 10;
export const teacherIjazahsMax = z.int().min(1).max(TEACHER_IJAZAHS_MAX);

/** A percent's ceiling: the unit's. */
const PERCENT_MAX = 100;

/**
 * `ijazah_half_release_percent` (003:T105): a whole percent from 0 to 100, SRS §3.14's row. The read
 * site's schema: payments' checkout imports it from here (the kernel depends on no module).
 */
export const ijazahHalfReleasePercent = z.int().min(0).max(PERCENT_MAX);

/**
 * `programme_enabled` (006:T002; SRS §3.14, DEC-94; I-3): the programme's switch, 0 off or 1 on.
 * The bounds shapes hold no boolean (research R-515), so it is a `count` of 0 or 1. The read site's
 * schema: catalog's `teacher.packages.update` and the admin module's change of it import it from
 * here (the kernel depends on no module).
 */
export const programmeEnabled = z.int().min(0).max(1);

/** The switch's ceiling: on (006:T002). */
const PROGRAMME_ENABLED_MAX = 1;

/**
 * 002:T285 (SRS §3.14, DEC-190): the open device's answer to a sign-in. Fewer than 20 seconds is no time
 * to read the question; past two minutes the person signing in waits for nothing, the screen saying
 * about a minute. A first or second refusal holds the account's sign-ins an hour at most and a later one
 * three days: its owner may be the one held, and goes in once the app that refused is closed or signed
 * out, or by a reset.
 */
const SIGN_IN_APPROVAL_MIN_SECONDS = 20;
const SIGN_IN_APPROVAL_MAX_SECONDS = 120;
const SIGN_IN_DECLINED_WAIT_MAX_MINUTES = 60;
const SIGN_IN_DECLINED_WAIT_MAX_HOURS = 72;
export const signInApprovalSeconds = z
  .int()
  .min(SIGN_IN_APPROVAL_MIN_SECONDS)
  .max(SIGN_IN_APPROVAL_MAX_SECONDS);

/**
 * `assessment_price_usd_cents` (006:T054; SRS §3.14, DEC-148; before it in piasters, 006:T002): the
 * assessment's fee in whole US cents, 0 while an Administrator has not set it. 006:T085 (DEC-204): each
 * of a track's two, Egypt's and every other country's.
 */
export const assessmentPriceUsdCents = z.int().nonnegative();

/** `instalment_base_piasters` (006:T054; SRS §3.14, DEC-151): 0 = no fee. */
export const instalmentBasePiasters = z.int().nonnegative();

/** A factor's ceiling: SRS §3.14's rows, «whole number, 0 to 100» (006:T054, DEC-151). */
const INSTALMENT_FEE_FACTOR_MAX = 100;

/** `instalment_fee_factor_egypt` and `instalment_fee_factor_abroad` (006:T054): 0 to 100. */
export const instalmentFeeFactor = z.int().min(0).max(INSTALMENT_FEE_FACTOR_MAX);

/** SRS §3.14's row, «hours, 24 to 720» (006:T054, DEC-149). */
const EXCHANGE_RATE_STALE_HOURS_MIN = 24;
const EXCHANGE_RATE_STALE_HOURS_MAX = 720;

/** `exchange_rate_stale_hours` (006:T054; DEC-149): the source gives one rate a day, so not below 24. */
export const exchangeRateStaleHours = z
  .int()
  .min(EXCHANGE_RATE_STALE_HOURS_MIN)
  .max(EXCHANGE_RATE_STALE_HOURS_MAX);

/** `exchange_rate_jump_percent` (006:T054; DEC-149): 1 to 100. */
export const exchangeRateJumpPercent = z.int().min(1).max(PERCENT_MAX);

/** The retries' most (006:T002; SRS §3.14, DEC-92: «4, at 1, 3, 5 and 7»). */
const PROGRAMME_CHARGE_RETRIES_MAX = 4;

/**
 * `programme_charge_retry_days` (006:T002; SRS §3.14, DEC-92; research R-515): the days after a
 * soft-declined automatic charge on which it is retried, at most four, each a whole day, each later
 * than the one before it.
 */
export const programmeChargeRetryDays = z
  .array(z.int().positive())
  .max(PROGRAMME_CHARGE_RETRIES_MAX)
  .refine((days) => days.every((day, at) => at === 0 || day > (days[at - 1] as number)), {
    message: 'The retry days must increase',
  });

/**
 * The reminder's most hours (006:T019; SRS §3.14, DEC-114: «hours, 1 to 47»): below the 48 hours to
 * pay the rest by default, so the line never shows from the offer's own instant.
 */
// 006:T035 (B-FA lane k; FR-765): below the 72 hours to pay the rest (was 47 under the 48).
const PROGRAMME_PAY_REMINDER_HOURS_MAX = 71;

/**
 * `programme_pay_reminder_hours` (006:T019; SRS §3.14, DEC-114; B-P4's conflict check, Q-5 (b)): the
 * hours before `payBy` from which the student's «pay before» line shows, a whole number from 1 to 71
 * (006:T035; was 1 to 47).
 * The read site's schema: booking's `programme.get` and enrollment reads import it from here.
 */
export const programmePayReminderHours = z.int().min(1).max(PROGRAMME_PAY_REMINDER_HOURS_MAX);

/** The longest a ruling may stay open to its administrator: a week (004:T113; SRS §3.14, DEC-196). */
const RULING_REVISION_HOURS_MAX = 168;

/** `ruling_revision_hours` (004:T113; SRS §3.14, DEC-196): 0 leaves the dispute window alone. */
export const rulingRevisionHours = z.int().min(0).max(RULING_REVISION_HOURS_MAX);

/** The most a move request may leave to answer it: two days (004:T114; SRS §3.14, DEC-197). */
const MOVE_REQUEST_ANSWER_HOURS_MAX = 48;

/** `move_request_answer_hours` (004:T114; SRS §3.14, DEC-197): 0 lets it be sent until its lapse. */
export const moveRequestAnswerHours = z.int().min(0).max(MOVE_REQUEST_ANSWER_HOURS_MAX);

/** The assessment's shortest and longest lengths, the contract's 30, 45 or 60 (006:T002, DEC-93). */
const ASSESSMENT_LENGTH_MIN = 30;
const ASSESSMENT_LENGTH_MAX = 60;

/**
 * `assessment_teacher_share_percent` (006:T024; SRS §3.14, DEC-117; the owner's Q-4 (a)): the
 * teacher's share of a paid assessment's fee, one whole percent from 0 to 100 for both tracks,
 * copied to the programme at its start. The read site's schema: booking imports it from here.
 */
export const assessmentTeacherSharePercent = z.int().min(0).max(PERCENT_MAX);

/** The free allowance's most per student and offer: SRS §3.14's row, «count, 1 to 100» (006:T024). */
const FREE_ASSESSMENT_COUNT_MAX = 100;

/** The free offer's days between two free assessments: §3.14's row, «days, 0 to 365» (006:T024). */
const FREE_ASSESSMENT_EVERY_DAYS_MAX = 365;

/** The platform's free bookings per Cairo day: §3.14's row, «count, 0 to 10,000» (006:T024). */
const FREE_ASSESSMENT_DAILY_CAP_MAX = 10_000;

/**
 * `free_assessment_count_<track>` (006:T024; SRS §3.14, DEC-115): a student's free assessments in
 * one offer, a whole number from 1 to 100. The read site's schema: booking imports it from here.
 */
export const freeAssessmentCount = z.int().min(1).max(FREE_ASSESSMENT_COUNT_MAX);

/**
 * `free_assessment_every_days_<track>` (006:T024; SRS §3.14, DEC-115): at most one free assessment
 * every N Cairo days, a whole number from 0 to 365, 0 = no limit.
 */
export const freeAssessmentEveryDays = z.int().min(0).max(FREE_ASSESSMENT_EVERY_DAYS_MAX);

/**
 * `free_assessment_daily_cap_<track>` (006:T024; SRS §3.14, DEC-115): the track's free bookings per
 * Cairo day on the platform, a whole number from 0 to 10,000, 0 = no cap.
 */
export const freeAssessmentDailyCap = z.int().min(0).max(FREE_ASSESSMENT_DAILY_CAP_MAX);

/** A postponed assessment's new time lies within this many days: §3.14's row, «1 to 28» (006:T024). */
const ASSESSMENT_RESCHEDULE_DAYS_MAX = 28;

/**
 * `assessment_reschedule_days` (006:T024; SRS §3.14, DEC-118): the days within which a postponed
 * assessment's new time lies, a whole number from 1 to 28. The read site's schema: sessions imports
 * it from here.
 */
export const assessmentRescheduleDays = z.int().min(1).max(ASSESSMENT_RESCHEDULE_DAYS_MAX);

/** «The session did not happen»'s windows: §3.14's rows, «hours, 1 to 72» (006:T024, DEC-118). */
const ASSESSMENT_NOT_HELD_HOURS_MAX = 72;

/**
 * `assessment_not_held_claim_hours` and `assessment_not_held_answer_hours` (006:T024; SRS §3.14,
 * DEC-118; the owner's Q-13 (a)): each a whole number of hours from 1 to 72.
 */
export const assessmentNotHeldHours = z.int().min(1).max(ASSESSMENT_NOT_HELD_HOURS_MAX);

/** `makeup_times_minimum`'s ceiling: SRS §3.14's row, «count, 1 to 7» (003:T129, DEC-111). */
const MAKEUP_TIMES_MINIMUM_MAX = 7;

/** `makeup_time_horizon_days`' ceiling: SRS §3.14's row, «days, 1 to 28» (003:T129, DEC-111). */
const MAKEUP_TIME_HORIZON_DAYS_MAX = 28;

/** `makeup_fallback_lookback_days`' ceiling: SRS §3.14's row, «days, 1 to 365» (003:T134). */
const MAKEUP_FALLBACK_LOOKBACK_DAYS_MAX = 365;

/** `price_average_min_teachers`' ceiling: SRS §3.14's row, «2–100» (003:T113, DEC-88). */
const PRICE_AVERAGE_MIN_TEACHERS_MAX = 100;

/** The signed-in default's ceiling: «a result above 200 sets no number» (SRS NFR-SEC-12). */
const SIGNED_IN_DEFAULT_LIMIT_MAX = 200;

/** A track's most weekly times per Enrollment: SRS §3.14's rows, «1 to 7» (006:T037, DEC-121). */
const WEEKLY_TIMES_CAP_MAX = 7;

/**
 * `weekly_times_cap_<track>` (006:T037; SRS §3.14, DEC-121, DEC-124; the owner's §D 26): a track's
 * most weekly times per Enrollment, a whole number from 1 to 7. The read site's schema: booking
 * imports it from here (the kernel depends on no module).
 */
export const weeklyTimesCap = z.int().min(1).max(WEEKLY_TIMES_CAP_MAX);

/** The time requests' hour windows' most: SRS §3.14's rows, «hours, 1 to 168» (006:T037). */
const TIME_WINDOW_HOURS_MAX = 168;

/**
 * `time_request_answer_hours`, `time_swap_start_hours` and `next_month_cutoff_hours` (006:T037;
 * SRS §3.14, DEC-123, DEC-124): each a whole number of hours from 1 to 168.
 */
export const timeWindowHours = z.int().min(1).max(TIME_WINDOW_HOURS_MAX);

/** The next-month section's most days: SRS §3.14's row, «days, 1 to 27» (006:T037, DEC-124). */
const NEXT_MONTH_SECTION_DAYS_MAX = 27;

/**
 * `next_month_section_days` (006:T037; SRS §3.14, DEC-124): the days before the month's end the
 * next-month section shows, a whole number from 1 to 27.
 */
export const nextMonthSectionDays = z.int().min(1).max(NEXT_MONTH_SECTION_DAYS_MAX);

/** A party's requests before the wait: SRS §3.14's row, «count, 1 to 20» (006:T037, DEC-125). */
const TIME_REQUEST_COUNT_MAX = 20;

/** `time_request_count` (006:T037; SRS §3.14, DEC-125): a whole number from 1 to 20. */
export const timeRequestCount = z.int().min(1).max(TIME_REQUEST_COUNT_MAX);

/** The wait after the counted requests: SRS §3.14's row, «days, 1 to 60» (006:T037, DEC-125). */
const TIME_REQUEST_WAIT_DAYS_MAX = 60;

/** `time_request_wait_days` (006:T037; SRS §3.14, DEC-125): a whole number from 1 to 60. */
export const timeRequestWaitDays = z.int().min(1).max(TIME_REQUEST_WAIT_DAYS_MAX);

/** The uncounted edit or withdrawal's minutes: SRS §3.14's row, «1 to 60» (006:T037, DEC-125). */
const TIME_REQUEST_GRACE_MINUTES_MAX = 60;

/** `time_request_grace_minutes` (006:T037; SRS §3.14, DEC-125): a whole number from 1 to 60. */
export const timeRequestGraceMinutes = z.int().min(1).max(TIME_REQUEST_GRACE_MINUTES_MAX);

const atLeast = (min: number, max: number | null = null): SettingBound => ({
  min,
  minExclusive: false,
  max,
});

function whole(
  schema: z.ZodType,
  unit: SettingUnit,
  group: SettingGroup,
  srsRow: string,
  defaultValue: number,
  options: { readonly min?: number; readonly max?: number } = {},
): SettingEntry {
  return {
    schema,
    bounds: { shape: 'number', value: atLeast(options.min ?? 1, options.max ?? null) },
    unit,
    group,
    srsRow,
    default: defaultValue,
  };
}

function rateLimit(
  srsRow: string,
  defaultValue: RateLimitValue,
  limitMax: number | null = null,
): SettingEntry {
  return {
    schema: rateLimitSetting,
    bounds: { shape: 'rate_limit', limit: atLeast(1, limitMax), windowSeconds: atLeast(1) },
    unit: 'rate_limit',
    group: 'rateLimits',
    srsRow,
    default: defaultValue,
  };
}

const KEPT_DATA_LIMITS =
  'Kept data rate limits: the erasure date, the erasure now and the document link, each (per Administrator, per window)';

export const SETTINGS_REGISTRY: Readonly<Record<string, SettingEntry>> = {
  attendance_threshold_pct: {
    schema: attendancePercent,
    bounds: { shape: 'number', value: { min: 0, minExclusive: true, max: PERCENT_MAX } },
    unit: 'percent',
    group: 'sessions',
    srsRow: 'Attendance threshold (%)',
    default: 70,
  },
  join_window_minutes: whole(
    wholeNonNegative,
    'minutes',
    'sessions',
    'Join window (minutes after start)',
    10,
    { min: 0 },
  ),
  // 004:T109 (SRS DEC-189).
  attendance_wait_minutes: whole(
    wholeNonNegative,
    'minutes',
    'sessions',
    'Wait after the join window for a party who is alone (minutes)',
    5,
    { min: 0 },
  ),
  // 005:T052 (SRS DEC-192): 0 sends none.
  session_waiting_push_minutes: whole(
    wholeNonNegative,
    'minutes',
    'sessions',
    'Push to a party who has not entered while the other waits (minutes after start)',
    2,
    { min: 0 },
  ),
  minimum_connection_seconds: whole(
    wholeNonNegative,
    'seconds',
    'sessions',
    'Minimum connection duration (seconds)',
    60,
    { min: 0 },
  ),
  early_join_lead_minutes: whole(
    wholeNonNegative,
    'minutes',
    'sessions',
    'Early-join lead time (minutes)',
    2,
    { min: 0 },
  ),
  dispute_window_hours: whole(positiveWhole, 'hours', 'sessions', 'Dispute window (hours)', 72),
  // 004:T113 (SRS DEC-196): 0 leaves the dispute window alone.
  ruling_revision_hours: whole(
    rulingRevisionHours,
    'hours',
    'sessions',
    'Hours after an Administrator’s ruling or settled outcome in which it may still be revised, where they end after the dispute window (hours, 0 to 168; 0 leaves the dispute window alone)',
    24,
    { min: 0, max: RULING_REVISION_HOURS_MAX },
  ),
  slot_hold_ttl_minutes: whole(
    positiveWhole,
    'minutes',
    'booking',
    'Slot-hold and gateway-order TTL at checkout (minutes); the hold adds the grace below',
    15,
  ),
  slot_hold_grace_minutes: whole(
    wholeNonNegative,
    'minutes',
    'booking',
    'Slot-hold grace after the gateway order expires (minutes)',
    5,
    { min: 0 },
  ),
  checkout_confirmation_timeout_seconds: whole(
    checkoutPolling.shape.confirmationTimeoutSeconds,
    'seconds',
    'booking',
    'Checkout confirmation timeout (seconds)',
    15,
  ),
  idempotency_key_ttl_hours: whole(
    positiveWhole,
    'hours',
    'booking',
    'Idempotency key retention (hours)',
    24,
  ),
  slot_release_buffer_weeks: whole(
    wholeNonNegative,
    'weeks',
    'booking',
    'Slot release buffer (weeks)',
    0,
    { min: 0 },
  ),
  reminder_offsets_minutes: {
    schema: reminderOffsets,
    bounds: { shape: 'list', each: atLeast(1) },
    unit: 'minutes',
    group: 'notifications',
    srsRow: 'Session reminder offsets',
    default: [1440, 120, 15],
  },
  chat_retention_days: whole(
    wholeNonNegative,
    'days',
    'notifications',
    'Chat retention beyond dispute window (days)',
    30,
    { min: 0 },
  ),
  rate_limit_authentication: rateLimit('Authentication rate limit (per subject, per window)', {
    limit: 10,
    window_seconds: 900,
  }),
  rate_limit_one_time_code: rateLimit('One-time code rate limit (per subject, per window)', {
    limit: 5,
    window_seconds: 600,
  }),
  rate_limit_search: rateLimit('Search rate limit (per subject, per window)', {
    limit: 60,
    window_seconds: 60,
  }),
  rate_limit_payment_initiation: rateLimit(
    'Payment initiation rate limit (per subject, per window)',
    { limit: 10, window_seconds: 600 },
  ),
  rate_limit_one_time_code_budget: rateLimit('One-time code budget (platform-wide, per window)', {
    limit: 300,
    window_seconds: 3600,
  }),
  rate_limit_authentication_budget: rateLimit('Authentication budget (platform-wide, per window)', {
    limit: 1000,
    window_seconds: 900,
  }),
  admin_lockout_attempts: whole(
    positiveWhole,
    'count',
    'admin',
    'Admin failed sign-in attempts before lockout',
    5,
  ),
  admin_lockout_minutes: whole(
    positiveWhole,
    'minutes',
    'admin',
    'Admin lockout duration (minutes)',
    15,
  ),
  makeup_choice_window_days: whole(
    positiveWhole,
    'days',
    'sessions',
    'Make-up choice window (days)',
    // 004:T091 (R3; SRS §3.14 as amended 2026-12-12, DEC-132, Q3 (a)): was 7.
    3,
  ),
  otp_code_ttl_minutes: whole(
    positiveWhole,
    'minutes',
    'accounts',
    'One-time code validity (minutes)',
    10,
  ),
  otp_max_attempts: whole(
    positiveWhole,
    'count',
    'accounts',
    'One-time code attempts before it is void (count)',
    // 002:T203 (SRS DEC-135, Q4 (a)): was 5.
    3,
  ),
  // 002:T194 (the owner's decision of 2026-12-03): no new code for an address and purpose before it.
  otp_resend_wait_seconds: whole(
    positiveWhole,
    'seconds',
    'accounts',
    'Wait between one-time codes (seconds)',
    120,
  ),
  // 002:T203 (SRS DEC-135, Q4 (a)): no new code for this long after a code's attempts run out.
  otp_lockout_minutes: whole(
    positiveWhole,
    'minutes',
    'accounts',
    "Wait after a code's attempts run out (minutes)",
    2,
  ),
  otp_purge_after_hours: whole(positiveWhole, 'hours', 'accounts', OPERATIONAL_SETTINGS_ROW, 24),
  // 002:T206 (SRS DEC-136, FR-AUTH-14, FR-AUTH-15): a confirmed deletion closes the account at once;
  // the sweep erases it once these days have passed, and a sign-in before then may cancel it.
  account_deletion_grace_days: whole(
    positiveWhole,
    'days',
    'accounts',
    'Account deletion grace (days; the account closed at once and erased at its end; a sign-in during it may cancel)',
    30,
  ),
  // 002:T209 (SRS §3.14, DEC-131, FR-ISNAD-1, FR-VERIFY-1): the ijazahs a teacher may hold, one PDF
  // each; the add action hides at it and the server refuses one more.
  teacher_ijazahs_max: whole(
    // The schema admits any whole count; the bound (10) refuses 11 as `out_of_bounds`.
    positiveWhole,
    'count',
    'accounts',
    'Ijazahs a Teacher may hold, at most (count; the add action hides at it and the server refuses one more)',
    10,
    { max: TEACHER_IJAZAHS_MAX },
  ),
  onboarding_token_ttl_minutes: whole(
    positiveWhole,
    'minutes',
    'accounts',
    'Onboarding token validity (minutes)',
    15,
  ),
  session_access_ttl_minutes: whole(
    positiveWhole,
    'minutes',
    'accounts',
    'Access token validity (minutes)',
    15,
  ),
  session_refresh_ttl_days: whole(
    positiveWhole,
    'days',
    'accounts',
    'Refresh token validity (days)',
    30,
  ),
  // 002:T284 (SRS §3.14, DEC-188; the owner, 2026-12-23): one device at a time, 0 or 1 as the
  // programme's switches, OFF by default (settings 178 → 179); one of the top switches.
  one_device_enabled: whole(
    programmeEnabled,
    'count',
    'accounts',
    "One device at a time turned on (off: an account may be signed in on several devices at once; on: a sign-in ends the account's other sessions, once the device whose app is open has been asked, and the device it left says so)",
    0,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  // 002:T285 (SRS §3.14, DEC-190; the owner, 2026-12-23 and 24): while one device at a time is on, how
  // long a sign-in waits for the open device's answer, and how long after a first, a second and a third
  // refusal in a row another is refused unasked (settings 180 → 184).
  sign_in_approval_seconds: whole(
    signInApprovalSeconds,
    'seconds',
    'accounts',
    "Wait for the open device's answer to a sign-in on another (seconds; unanswered, the other device is refused while the app stays open; matters only while one device at a time is on)",
    60,
    { min: SIGN_IN_APPROVAL_MIN_SECONDS, max: SIGN_IN_APPROVAL_MAX_SECONDS },
  ),
  sign_in_declined_first_wait_minutes: whole(
    positiveWhole,
    'minutes',
    'accounts',
    'Wait after the open device refuses a sign-in the first time, refused again unasked meanwhile while the app is open (minutes; matters only while one device at a time is on)',
    2,
    { max: SIGN_IN_DECLINED_WAIT_MAX_MINUTES },
  ),
  sign_in_declined_second_wait_minutes: whole(
    positiveWhole,
    'minutes',
    'accounts',
    'The same wait after a second refusal in a row (minutes; matters only while one device at a time is on)',
    5,
    { max: SIGN_IN_DECLINED_WAIT_MAX_MINUTES },
  ),
  sign_in_declined_third_wait_hours: whole(
    positiveWhole,
    'hours',
    'accounts',
    'The same wait after a third refusal in a row and every one after it, and how long with no refusal starts the count again (hours; matters only while one device at a time is on)',
    24,
    { max: SIGN_IN_DECLINED_WAIT_MAX_HOURS },
  ),
  session_refresh_grace_seconds: whole(
    positiveWhole,
    'seconds',
    'accounts',
    OPERATIONAL_SETTINGS_ROW,
    30,
  ),
  session_purge_after_days: whole(positiveWhole, 'days', 'accounts', OPERATIONAL_SETTINGS_ROW, 30),
  admin_session_idle_minutes: whole(
    positiveWhole,
    'minutes',
    'admin',
    'Admin session idle timeout (minutes)',
    60,
  ),
  admin_session_max_hours: whole(
    positiveWhole,
    'hours',
    'admin',
    'Admin session maximum length (hours)',
    12,
  ),
  admin_invite_ttl_hours: whole(
    positiveWhole,
    'hours',
    'admin',
    'Admin invite link validity (hours)',
    48,
  ),
  push_token_stale_days: whole(
    positiveWhole,
    'days',
    'notifications',
    OPERATIONAL_SETTINGS_ROW,
    90,
  ),
  terms_version: {
    schema: termsVersion,
    bounds: { shape: 'text' },
    unit: 'version',
    group: 'general',
    srsRow: 'Terms of service version in force',
    // 002:T229 (batch B): the Terms of 2026-12-18; was 2026-12 (002:T208), 2026-10 before it.
    // 002:T247 (batch DC-A; the owner's answer (1) of 2026-12-19): the assessment fee's line, dated
    // the merge day; was 2026-12-18.
    // 004:T109 and 006:T080 (the owner, 2026-12-23): the attendance lines and the fee's; was 2026-12-19.
    // 006:T082 (the owner, 2026-12-24): the fee where the teacher does not go on; was 2026-12-23.
    default: '2026-12-24',
  },
  // 002:T205 as amended (SRS §3.14, FR-AUTH-11, DEC-143; the reviewer's refinements of 2026-12-13): a
  // raised `terms_version` takes effect this many days after its row's `updated_at`; before then
  // every account that has not accepted it is mailed once (`terms_notice_mail_enabled`, 0 or 1 as
  // `programme_enabled`, on), at most `terms_notice_mail_daily_cap` mails a day (cap × days = the
  // most accounts mailed before the effective day).
  terms_notice_days: whole(
    positiveWhole,
    'days',
    'general',
    'Days between raising the Terms version and its taking effect',
    14,
  ),
  terms_notice_mail_enabled: whole(
    programmeEnabled,
    'count',
    'general',
    'The Terms notice mail (switch)',
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  terms_notice_mail_daily_cap: whole(
    positiveWhole,
    'count',
    'general',
    'Terms notice mails a day, at most',
    50,
  ),
  upload_max_bytes: whole(
    uploadMaxBytes,
    'bytes',
    'general',
    'Upload size limit (bytes)',
    10_485_760,
  ),
  rate_limit_public_page: rateLimit('Public page rate limit (requests per window)', {
    limit: 60,
    window_seconds: 60,
  }),
  rate_limit_upload: rateLimit('Upload rate limit (requests per window)', {
    limit: 20,
    window_seconds: 600,
  }),
  admin_recovery_code_count: whole(
    positiveWhole,
    'count',
    'admin',
    'Admin recovery codes issued (count)',
    10,
  ),
  admin_home_latest_actions: whole(
    positiveWhole,
    'count',
    'admin',
    'Admin home: latest actions shown (count)',
    7,
  ),
  admin_list_page_size: whole(positiveWhole, 'count', 'admin', 'Admin list page size (rows)', 25),
  provider_nonce_ttl_minutes: whole(
    positiveWhole,
    'minutes',
    'accounts',
    'Provider sign-in nonce validity (minutes)',
    10,
  ),
  document_link_ttl_seconds: whole(
    documentLinkTtl,
    'seconds',
    'general',
    'Signed document link validity (seconds)',
    300,
    {
      max: MAX_LINK_SECONDS,
    },
  ),
  rate_limit_token_refresh: rateLimit('Token refresh rate limit (per token, per window)', {
    limit: 30,
    window_seconds: 60,
  }),
  rate_limit_provider_nonce: rateLimit(
    'Provider nonce rate limit (per client address, per window)',
    { limit: 20, window_seconds: 60 },
  ),
  document_unreferenced_purge_after_hours: whole(
    positiveWhole,
    'hours',
    'general',
    OPERATIONAL_SETTINGS_ROW,
    72,
  ),
  document_unreferenced_max_per_user: whole(
    positiveWhole,
    'count',
    'general',
    OPERATIONAL_SETTINGS_ROW,
    30,
  ),
  rate_limit_admin_authentication: rateLimit(
    'Admin authentication rate limit (per subject, per window)',
    { limit: 10, window_seconds: 900 },
  ),
  rate_limit_admin_authentication_budget: rateLimit(
    'Admin authentication budget (platform-wide, per window)',
    { limit: 1000, window_seconds: 900 },
  ),
  rate_limit_provider_nonce_budget: rateLimit('Provider nonce budget (platform-wide, per window)', {
    limit: 1000,
    window_seconds: 900,
  }),
  first_session_lead_hours: whole(
    wholeNonNegative,
    'hours',
    'booking',
    'First session lead after confirmation (hours)',
    // 006:T035 (B-FA lane k; FR-765; the owner's «موافق أ», 2026-12-01): was 24.
    12,
    { min: 0 },
  ),
  checkout_processing_poll_seconds: whole(
    checkoutPolling.shape.processingPollSeconds,
    'seconds',
    'booking',
    'Checkout Processing status read interval (seconds)',
    2,
  ),
  checkout_confirming_poll_seconds: whole(
    checkoutPolling.shape.confirmingPollSeconds,
    'seconds',
    'booking',
    'Checkout Confirming status read interval (seconds)',
    30,
  ),
  checkout_confirming_poll_window_minutes: whole(
    checkoutPolling.shape.confirmingPollWindowMinutes,
    'minutes',
    'booking',
    'Checkout Confirming read window from release (minutes)',
    10,
  ),
  discovery_page_size: whole(
    positiveWhole,
    'count',
    'booking',
    'Discovery page size (teachers)',
    20,
  ),
  // 003:T104 (ADR 0025 D1, SRS DEC-80): the read site's own bounds, 0 to 100, a percent's; on the
  // panel's general settings page, as DEC-80 and ADR 0025 D1 place it (#145 r1 nit 2).
  teacher_share_percent: whole(
    teacherSharePercent,
    'percent',
    'general',
    "Teacher's share of each gateway order (whole percent, 0–100)",
    70,
    { min: 0, max: PERCENT_MAX },
  ),
  // 003:T113 (SRS DEC-88): 2 to 100, the bounds §3.14's row names and the read site holds.
  price_average_min_teachers: whole(
    priceAverageMinTeachers,
    'count',
    'booking',
    "Fewest other Teachers for the average price (whole number, 2–100: at least 2, so no single Teacher's price is shown)",
    3,
    { min: 2, max: PRICE_AVERAGE_MIN_TEACHERS_MAX },
  ),
  // 003:T105 (SRS DEC-81): 0 to 100, a percent's; on the general settings page with the teacher's
  // share, as rule 16 places every rate (Q-B1-7).
  ijazah_half_release_percent: whole(
    ijazahHalfReleasePercent,
    'percent',
    'general',
    "Ijazah track: share released at half the sessions (percent of the Teacher's share, 0–100)",
    25,
    { min: 0, max: PERCENT_MAX },
  ),
  // 003:T105: the administrator's mark «تم الصرف» and its undo, §3.14's row of 2026-11-18 (Q-B1-12 (a)).
  rate_limit_payout_mark: rateLimit(
    'Payout release mark or unmark and EGP received rate limit (per Administrator, per window)',
    { limit: 10, window_seconds: 60 },
  ),
  // 003:T112 (SRS §3.8.6, DEC-86, DEC-90): a postponement's notice before each session it covers
  // (FR-POSTPONE-3) and its interval per party per enrollment (FR-POSTPONE-4), each at least 1.
  postponement_notice_hours: whole(
    positiveWhole,
    'hours',
    'sessions',
    'Postponement notice before a session (hours, at least 1)',
    12,
  ),
  postponement_interval_weeks: whole(
    positiveWhole,
    'weeks',
    'sessions',
    'Postponement interval per party (weeks, at least 1)',
    4,
  ),
  // 003:T129 (SRS §3.14, DEC-111): the make-up-only times. The read sites' schemas are the
  // contracts' (catalog reads the minimum; the remedy's offer and options the horizon, T130).
  makeup_times_minimum: whole(
    makeupTimesMinimum,
    'count',
    'sessions',
    'Make-up-only times: the fewest a Teacher keeps before adding package times (count, 1 to 7)',
    2,
    { max: MAKEUP_TIMES_MINIMUM_MAX },
  ),
  makeup_time_horizon_days: whole(
    makeupTimeHorizonDays,
    'days',
    'sessions',
    'Make-up-only times: the horizon of occurrences shown to the Student (days, 1 to 28)',
    14,
    { max: MAKEUP_TIME_HORIZON_DAYS_MAX },
  ),
  // 003:T134 (the owner's Q-p-4 (a) of 2026-11-29; SRS §3.14): the days back the teacher's record
  // counts the remedies that fell back from his make-up times; verification reads it with the
  // contracts' schema.
  makeup_fallback_lookback_days: whole(
    makeupFallbackLookbackDays,
    'days',
    'sessions',
    "Make-up-only times: the days back a Teacher's record counts the fallbacks (days, 1 to 365)",
    30,
    { max: MAKEUP_FALLBACK_LOOKBACK_DAYS_MAX },
  ),
  // 006:T002 (research R-515; spec.md FR-732; SRS §3.14's eight programme rows, DEC-92, DEC-93,
  // DEC-94; I-3, P1 (a)): track 2's programme block, on the panel's booking page. The switch is off;
  // the assessment's fee is 0 until an Administrator sets it, named `_price_` (B-P1 Q-B4 (a)).
  // 006:T034 (B-FA lane k; FR-764; SRS DEC-94's second note; the owner's «ايوة صح», 2026-12-01):
  // «creating new ijazah-track packages», on by default; off refuses a new package's creation only.
  programme_enabled: whole(
    programmeEnabled,
    'count',
    'booking',
    'Programme: creating new ijazah-track Packages turned on (off: no new ijazah-track Package is created; existing ones stay shown and booked)',
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  // 006:T085 (SRS DEC-204): Egypt's own; the key after it is every other country's.
  assessment_price_egypt_usd_cents: whole(
    assessmentPriceUsdCents,
    'usd_cents',
    'booking',
    "Programme: the assessment's fee in Egypt, ijazah track (US cents)",
    0,
    { min: 0 },
  ),
  assessment_price_usd_cents: whole(
    assessmentPriceUsdCents,
    'usd_cents',
    'booking',
    "Programme: the assessment's fee, ijazah track (US cents; replaces the EGP row above)",
    0,
    { min: 0 },
  ),
  assessment_duration_minutes: whole(
    sessionLengthMinutes,
    'minutes',
    'booking',
    "Programme: the assessment session's length (minutes: 30, 45 or 60)",
    30,
    { min: ASSESSMENT_LENGTH_MIN, max: ASSESSMENT_LENGTH_MAX },
  ),
  programme_offer_hours: whole(
    positiveWhole,
    'hours',
    'booking',
    'Programme: after it an offer not sent is late (hours; the Teacher reminded, the Student may report it)',
    24,
  ),
  // 006:T079 (SRS DEC-183): the offer's time, open by default, and the item nobody's report opened.
  programme_offer_limit_hours: whole(
    wholeNonNegative,
    'hours',
    'booking',
    'Programme: time for the Teacher to send the offer after the assessment (hours; 0: open)',
    0,
    { min: 0 },
  ),
  programme_offer_quiet_days: whole(
    positiveWhole,
    'days',
    'booking',
    'Programme: no offer and no report: an Administrator item by itself (days)',
    3,
  ),
  programme_pay_rest_hours: whole(
    positiveWhole,
    'hours',
    'booking',
    'Programme: time to pay the rest after the assessment (hours)',
    // 006:T035 (B-FA lane k; FR-765; the owner's «خليهم 72 ساعة», 2026-12-01): was 48.
    72,
  ),
  programme_stop_request_days: whole(
    positiveWhole,
    'days',
    'booking',
    'Programme: pause before a Teacher may request a stop (days)',
    7,
  ),
  programme_renew_early_days: whole(
    wholeNonNegative,
    'days',
    'booking',
    'Programme: days before a paid month ends that a Student without a saved card may renew (days)',
    3,
    { min: 0 },
  ),
  programme_charge_retry_days: {
    schema: programmeChargeRetryDays,
    bounds: { shape: 'list', each: atLeast(1) },
    unit: 'days',
    group: 'booking',
    srsRow:
      'Programme: retries of a failed automatic charge on a soft decline (count, and days after the failure)',
    default: [1, 3, 5, 7],
  },
  // 006:T014 (SRS §3.14, DEC-113; research R-515 as amended): the unanswered asks about an automatic
  // charge before the `charge_unknown` Administrator item; asked every `slot_hold_ttl_minutes`.
  programme_charge_inquiry_tries: whole(
    positiveWhole,
    'count',
    'booking',
    'Programme: unanswered asks about an automatic charge before an Administrator item (count; asked every checkout lifetime)',
    6,
  ),
  // 006:T019 (SRS §3.14, DEC-114; B-P4's conflict check, Q-5 (b)): the hours before `payBy` the
  // student's reminder line shows from; the server answers the instant, the phone reads no setting.
  programme_pay_reminder_hours: whole(
    programmePayReminderHours,
    'hours',
    'booking',
    "Programme: hours before the deadline to pay the rest that the Student's reminder line shows (hours, 1 to 71)",
    24,
    { min: 1, max: PROGRAMME_PAY_REMINDER_HOURS_MAX },
  ),
  // 006:T024 (B-FA; SRS §3.14's fourteen rows of 2026-12-01, DEC-115 to DEC-118; the conflict check's
  // §2.5): recitation's programme switch, fee and length on the ijazah track's schemas (off, 0 until
  // set, 30); the assessment's teacher percent for both tracks; per track the free allowance's
  // count, its days between two free assessments and the platform's daily cap (0 = no limit); the
  // postponed assessment's days; «did not happen»'s two windows; the late renewal's days.
  // 006:T034 (B-FA lane k; FR-764): «creating new recitation packages», on by default.
  recitation_programme_enabled: whole(
    programmeEnabled,
    'count',
    'booking',
    'Programme (recitation): creating new recitation Packages turned on (off: no new recitation Package is created; existing ones stay shown and booked)',
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  recitation_assessment_price_egypt_usd_cents: whole(
    assessmentPriceUsdCents,
    'usd_cents',
    'booking',
    "Programme (recitation): the assessment's fee in Egypt (US cents)",
    0,
    { min: 0 },
  ),
  recitation_assessment_price_usd_cents: whole(
    assessmentPriceUsdCents,
    'usd_cents',
    'booking',
    "Programme (recitation): the assessment's fee (US cents; replaces the EGP row above)",
    0,
    { min: 0 },
  ),
  recitation_assessment_duration_minutes: whole(
    sessionLengthMinutes,
    'minutes',
    'booking',
    "Programme (recitation): the assessment session's length (minutes: 30, 45 or 60)",
    30,
    { min: ASSESSMENT_LENGTH_MIN, max: ASSESSMENT_LENGTH_MAX },
  ),
  assessment_teacher_share_percent: whole(
    assessmentTeacherSharePercent,
    'percent',
    'booking',
    "The assessment: the Teacher's share of a paid assessment's fee (whole percent, 0–100; fixed for a programme at its start)",
    70,
    { min: 0, max: PERCENT_MAX },
  ),
  free_assessment_count_recitation: whole(
    freeAssessmentCount,
    'count',
    'booking',
    'Free assessment, recitation track: free assessments per Student in an offer (count, 1 to 100)',
    1,
    { max: FREE_ASSESSMENT_COUNT_MAX },
  ),
  free_assessment_every_days_recitation: whole(
    freeAssessmentEveryDays,
    'days',
    'booking',
    'Free assessment, recitation track: at most one free assessment every N Cairo days (days, 0 to 365; 0 = no limit)',
    1,
    { min: 0, max: FREE_ASSESSMENT_EVERY_DAYS_MAX },
  ),
  free_assessment_daily_cap_recitation: whole(
    freeAssessmentDailyCap,
    'count',
    'booking',
    'Free assessment, recitation track: free assessments booked per Cairo day on the platform (count, 0 to 10,000; 0 = no cap)',
    20,
    { min: 0, max: FREE_ASSESSMENT_DAILY_CAP_MAX },
  ),
  free_assessment_count_ijazah: whole(
    freeAssessmentCount,
    'count',
    'booking',
    'Free assessment, ijazah track: free assessments per Student in an offer (count, 1 to 100)',
    1,
    { max: FREE_ASSESSMENT_COUNT_MAX },
  ),
  free_assessment_every_days_ijazah: whole(
    freeAssessmentEveryDays,
    'days',
    'booking',
    'Free assessment, ijazah track: at most one free assessment every N Cairo days (days, 0 to 365; 0 = no limit)',
    1,
    { min: 0, max: FREE_ASSESSMENT_EVERY_DAYS_MAX },
  ),
  free_assessment_daily_cap_ijazah: whole(
    freeAssessmentDailyCap,
    'count',
    'booking',
    'Free assessment, ijazah track: free assessments booked per Cairo day on the platform (count, 0 to 10,000; 0 = no cap)',
    10,
    { min: 0, max: FREE_ASSESSMENT_DAILY_CAP_MAX },
  ),
  assessment_reschedule_days: whole(
    assessmentRescheduleDays,
    'days',
    'booking',
    "The assessment: days within which a postponed assessment's new time lies (days, 1 to 28)",
    7,
    { max: ASSESSMENT_RESCHEDULE_DAYS_MAX },
  ),
  assessment_not_held_claim_hours: whole(
    assessmentNotHeldHours,
    'hours',
    'booking',
    'The assessment: hours after its end in which a party may say it did not happen (hours, 1 to 72)',
    48,
    { max: ASSESSMENT_NOT_HELD_HOURS_MAX },
  ),
  assessment_not_held_answer_hours: whole(
    assessmentNotHeldHours,
    'hours',
    'booking',
    'The assessment: hours for the other party to agree that it did not happen (hours, 1 to 72)',
    48,
    { max: ASSESSMENT_NOT_HELD_HOURS_MAX },
  ),
  // The read site's schema is `programme_stop_request_days`' (the conflict check's §2.5, round 4).
  renewal_late_open_days: whole(
    positiveWhole,
    'days',
    'booking',
    "Programme (recitation): days after a Package's end within which the Teacher's renewal switch, turned on late, still opens its renewal (days, 1 or more)",
    7,
  ),
  // 006:T025 (B-FA; SRS §3.14's row of 2026-12-01, DEC-115; the review session's answer (a) on the
  // open limit): the free offer's switch, `freeOffers.start` and `.end`, per administrator, as
  // `rate_limit_payout_mark` is (settings 128 → 129).
  rate_limit_free_offer_switch: rateLimit(
    'Free assessment offer turn-on or turn-off rate limit (per Administrator, per window)',
    { limit: 5, window_seconds: 3600 },
  ),
  // 006:T029 (B-FA; SRS §3.14's row of 2026-12-01, DEC-118, FR-760; the review session's answer (a)
  // of 2026-12-01): «الجلسة ماتمّتش», `sessions.assessmentNotHeld.claim` and `.answer`, per caller,
  // as `rate_limit_encryption_failure` is (settings 129 → 130).
  rate_limit_assessment_not_held: rateLimit(
    "The assessment's «did not happen» claim or answer rate limit (per caller, per window)",
    { limit: 5, window_seconds: 3600 },
  ),
  // 006:T029 (B-FA; SRS §3.14's row of 2026-12-01, DEC-118's note; the owner's Q-s8): the Cairo days
  // after the teacher's postponement, with no new time booked, before the student may cancel the
  // assessment; bounded as `assessment_reschedule_days` (settings 130 → 131).
  assessment_no_time_cancel_days: whole(
    assessmentRescheduleDays,
    'days',
    'booking',
    "The assessment: Cairo days after the Teacher's postponement, with no new time booked, before the Student may cancel it (days, 1 to 28)",
    3,
    { max: ASSESSMENT_RESCHEDULE_DAYS_MAX },
  ),
  // 006:T028 (B-FA; SRS §3.14's row of 2026-12-01, DEC-116; the owner's addition 1 and «موافق عالكل»):
  // the days a recitation renewal stays payable from its opening, its weekly time held; bounded as
  // `assessment_no_time_cancel_days` (settings 131 → 132).
  renewal_pay_days: whole(
    assessmentRescheduleDays,
    'days',
    'booking',
    'Programme (recitation): days a renewal stays payable from its opening, its weekly time held (days, 1 to 28)',
    5,
    { max: ASSESSMENT_RESCHEDULE_DAYS_MAX },
  ),
  // 006:T033 (B-FA; SRS §3.14's row and DEC-116's note of 2026-12-01; FR-763; the owner's top
  // switches, «موافق على كله»): a later recitation package booked with no assessment
  // (`booking.programme.bookAgain`), 0 or 1 as the programme's switches, on by default; one of the
  // top switches, changed with its typed word (settings 132 → 133).
  book_again_enabled: whole(
    programmeEnabled,
    'count',
    'booking',
    'Programme (recitation): a later Package with the same Teacher booked with no assessment turned on (off: the phone hides it and the server refuses a new one; one booked before stays and is paid)',
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  // 002:T250 (SRS §3.14, DEC-165; the owner's «كل الحجوزات الجديدة», 2026-12-22): every new booking, 0
  // or 1 as the programme's switches, on by default; the first of the top switches (settings 175 → 176).
  new_bookings_enabled: whole(
    programmeEnabled,
    'count',
    'booking',
    'New bookings turned on (off: the phone shows no booking button and the server refuses every new booking, the paid assessment, the free assessment and a Package booked again; Packages already booked, their sessions, payments and renewals go on)',
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  // 006:T037 (B-MW; SRS §3.14's fifteen rows of 2026-12-02, DEC-121 to DEC-125; the owner's §D 26–29
  // and §G 35; settings 133 → 148): the four top switches, 0 or 1 as the programme's, on by default
  // (multiple weekly times; adding, swapping and removing a time); the two caps per track, 1 to 7,
  // 7; the swap's answer window and its start, the next month's cut-off (below the section's days ×
  // 24, `settings.service.ts`) and its section's days; a party's requests before the wait, the wait
  // and the uncounted grace; and the time requests' two rate limits, against automated use.
  multiple_weekly_times_enabled: whole(
    programmeEnabled,
    'count',
    'booking',
    'Multiple weekly times turned on (off: a booking takes one time and the server refuses more; running Enrollments keep theirs)',
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  time_change_add_enabled: whole(
    programmeEnabled,
    'count',
    'booking',
    'Changing times: adding a time (next month) turned on',
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  time_change_swap_enabled: whole(
    programmeEnabled,
    'count',
    'booking',
    'Changing times: swapping a time (mid-subscription and next month, either party) turned on',
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  time_change_remove_enabled: whole(
    programmeEnabled,
    'count',
    'booking',
    'Changing times: removing a time (next month) turned on',
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  weekly_times_cap_recitation: whole(
    weeklyTimesCap,
    'count',
    'booking',
    'Weekly times per Enrollment, recitation: the most (1 to 7; lowered, a running recitation Enrollment follows it at its next renewal)',
    7,
    { max: WEEKLY_TIMES_CAP_MAX },
  ),
  weekly_times_cap_ijazah: whole(
    weeklyTimesCap,
    'count',
    'booking',
    'Weekly times per Enrollment, ijazah track: the most (1 to 7; lowered, new Students only)',
    7,
    { max: WEEKLY_TIMES_CAP_MAX },
  ),
  time_request_answer_hours: whole(
    timeWindowHours,
    'hours',
    'booking',
    'A mid-subscription swap request: hours for the other party to answer (hours, 1 to 168; a next-month request stays open until the renewal opens, DEC-124)',
    48,
    { max: TIME_WINDOW_HOURS_MAX },
  ),
  time_swap_start_hours: whole(
    timeWindowHours,
    'hours',
    'booking',
    'A swap: hours after its acceptance before it applies (hours, 1 to 168)',
    24,
    { max: TIME_WINDOW_HOURS_MAX },
  ),
  next_month_cutoff_hours: whole(
    timeWindowHours,
    'hours',
    'booking',
    "Next month: hours before the month's last session after which no add or swap request is sent (hours, 1 to 168; must be below the section's days × 24, a change breaking it refused `CONFLICT` `next_month_cutoff_outside_window`, and the same for a change of the days)",
    48,
    { max: TIME_WINDOW_HOURS_MAX },
  ),
  next_month_section_days: whole(
    nextMonthSectionDays,
    'days',
    'booking',
    "Next month: days before the month's end the next-month section shows (days, 1 to 27)",
    7,
    { max: NEXT_MONTH_SECTION_DAYS_MAX },
  ),
  time_request_count: whole(
    timeRequestCount,
    'count',
    'booking',
    'Time requests: requests per party per Enrollment before the wait (count, 1 to 20)',
    2,
    { max: TIME_REQUEST_COUNT_MAX },
  ),
  time_request_wait_days: whole(
    timeRequestWaitDays,
    'days',
    'booking',
    'Time requests: days to wait after the last counted request (days, 1 to 60)',
    7,
    { max: TIME_REQUEST_WAIT_DAYS_MAX },
  ),
  time_request_grace_minutes: whole(
    timeRequestGraceMinutes,
    'minutes',
    'booking',
    'Time requests: minutes after sending in which the sender edits or withdraws uncounted (minutes, 1 to 60)',
    10,
    { max: TIME_REQUEST_GRACE_MINUTES_MAX },
  ),
  rate_limit_time_request: rateLimit(
    'Time request rate limit (per caller, per window; against automated use or an attack, never reached by a person; separate from the two-request count)',
    { limit: 10, window_seconds: 3600 },
  ),
  rate_limit_time_request_admin: rateLimit(
    'Time request administrator action rate limit (per Administrator, per window; against automated use or an attack)',
    { limit: 30, window_seconds: 3600 },
  ),
  // 006:T046 (B-MW; SRS §3.14's row of 2026-12-03, DEC-127; FR-793; the owner's A3): the ijazah
  // track's later package booked with no assessment (`booking.programme.bookAgain`), 0 or 1 as
  // `book_again_enabled`, on by default; a top switch beside it (settings 148 → 149).
  ijazah_book_again_enabled: whole(
    programmeEnabled,
    'count',
    'booking',
    'Programme (ijazah track): a later Package with the same Teacher booked with no assessment turned on (off: the phone hides it and the server refuses a new one; one booked before stays and is paid)',
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  // 004:T089 (SRS §3.14's row of 2026-12-08, DEC-129): the chat's files, a top switch, 0 or 1, on.
  chat_attachments_enabled: whole(
    programmeEnabled,
    'count',
    'notifications',
    'Chat files turned on (off: the phone hides the attach button and the server refuses a new file; text goes on and files already sent still open)',
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  // R3 004:T094 (SRS §3.14's row of 2026-12-12, DEC-137, FR-SESS-22): the chat's block, a top switch,
  // 0 or 1, on; read by `chat.block` and `chat.list` (`chat.service.ts`).
  chat_block_enabled: whole(
    programmeEnabled,
    'count',
    'notifications',
    'Chat block turned on (off: «حظر» is hidden and the server refuses a new block; blocks in place stand and may be lifted)',
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  // 006:T048 (R4; SRS §3.14's row of 2026-12-12, DEC-139, FR-BOOK-14): the offer's stretch, a top
  // switch, 0 or 1, on; read by booking's `offer-stretch.service.ts` (settings 167 → 168).
  offer_stretch_enabled: whole(
    programmeEnabled,
    'count',
    'booking',
    "Offer stretch turned on (off: the offer's length fits the time held, as DEC-93 said; stretched times already accepted stand)",
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  // 005:T029 (SRS §3.14's row of 2026-12-12, DEC-142, FR-NOTIF-2): the notification centre, a top
  // switch, 0 or 1, on; read by `notifications.*` and `platform.publicConfig`
  // (`notification-centre.service.ts`).
  notification_centre_enabled: whole(
    programmeEnabled,
    'count',
    'notifications',
    'Notification centre turned on (off: the bell and the page are hidden and the list and count refuse; notifications are still recorded and pushed)',
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  // 006:T054 (SRS §3.14's rows of 2026-12-15, DEC-149, DEC-151): the instalment fee's base and two
  // factors, the exchange rates' two bounds and the pricing acts' limit (169 → 175, with the two
  // assessment fees now in dollars).
  instalment_base_piasters: whole(
    instalmentBasePiasters,
    'piasters',
    'booking',
    'Instalment fee: the base amount (EGP, per month, before the factor; 0 = no fee)',
    300,
    { min: 0 },
  ),
  instalment_fee_factor_egypt: whole(
    instalmentFeeFactor,
    'count',
    'booking',
    'Instalment fee: the factor in Egypt (whole number, 0 to 100)',
    3,
    { min: 0, max: INSTALMENT_FEE_FACTOR_MAX },
  ),
  instalment_fee_factor_abroad: whole(
    instalmentFeeFactor,
    'count',
    'booking',
    'Instalment fee: the factor in every other country (whole number, 0 to 100)',
    5,
    { min: 0, max: INSTALMENT_FEE_FACTOR_MAX },
  ),
  exchange_rate_stale_hours: whole(
    exchangeRateStaleHours,
    'hours',
    'booking',
    'Exchange rates: hours without a new rate before Administrators are alerted (hours, 24 to 720)',
    48,
    { min: EXCHANGE_RATE_STALE_HOURS_MIN, max: EXCHANGE_RATE_STALE_HOURS_MAX },
  ),
  exchange_rate_jump_percent: whole(
    exchangeRateJumpPercent,
    'percent',
    'booking',
    'Exchange rates: the move from the last rate past which a new one waits for an Administrator (percent, 1 to 100)',
    10,
    { max: PERCENT_MAX },
  ),
  rate_limit_pricing_action: rateLimit(
    "Pricing action rate limit: a country, a rate, a discount and a User's country (per Administrator, per window)",
    { limit: 10, window_seconds: 60 },
  ),
  session_evaluation_delay_minutes: whole(
    wholeNonNegative,
    'minutes',
    'sessions',
    'Session evaluation delay after scheduled end (minutes)',
    2,
    { min: 0 },
  ),
  rate_limit_chat_message: rateLimit('Chat message rate limit (per subject, per window)', {
    limit: 30,
    window_seconds: 60,
  }),
  makeup_counter_answer_hours: whole(
    positiveWhole,
    'hours',
    'sessions',
    'Make-up counter-proposal answer window (hours)',
    72,
  ),
  chat_page_size: whole(positiveWhole, 'count', 'notifications', 'Chat page size (messages)', 50),
  cancellation_requests_recent_days: whole(
    positiveWhole,
    'days',
    'sessions',
    'Cancellation requests recent period (days)',
    30,
  ),
  video_empty_timeout_seconds: whole(
    positiveWhole,
    'seconds',
    'sessions',
    'Video room empty timeout (seconds)',
    300,
  ),
  video_departure_timeout_seconds: whole(
    positiveWhole,
    'seconds',
    'sessions',
    'Video room departure timeout (seconds)',
    20,
  ),
  repeated_absence_flag_count: whole(
    positiveWhole,
    'count',
    'sessions',
    'Repeated-absence flag count (Teacher-No-Shows per Enrollment)',
    2,
  ),
  enrollment_restore_window_days: whole(
    positiveWhole,
    'days',
    'sessions',
    'Enrollment restore window (days)',
    14,
  ),
  rate_limit_absence_complaint: rateLimit(
    'Absence complaint rate limit (per subject, per window)',
    { limit: 5, window_seconds: 3600 },
  ),
  rate_limit_signed_in_default: rateLimit(
    'Signed-in default rate limit (per signed-in User or Administrator, per window)',
    { limit: 150, window_seconds: 60 },
    SIGNED_IN_DEFAULT_LIMIT_MAX,
  ),
  rate_limit_dispute_revision: rateLimit(
    'Dispute ruling revision rate limit (per Administrator, per window)',
    { limit: 10, window_seconds: 60 },
  ),
  rate_limit_enrollment_restore: rateLimit(
    'Enrollment restore rate limit (per Administrator, per window)',
    { limit: 10, window_seconds: 60 },
  ),
  rate_limit_manual_compensation_case: rateLimit(
    'Manual compensation case rate limit (per Administrator, per window)',
    { limit: 10, window_seconds: 60 },
  ),
  rate_limit_outcome_correction: rateLimit(
    'Outcome correction rate limit (per Administrator, per window)',
    { limit: 10, window_seconds: 60 },
  ),
  rate_limit_live_channel: rateLimit('Live channel open rate limit (per User, per window)', {
    limit: 10,
    window_seconds: 60,
  }),
  live_channel_max_connections_per_user: whole(
    liveMaxConnections,
    'count',
    'general',
    'Live channel connections per User',
    3,
  ),
  room_close_grace_minutes: whole(
    wholeNonNegative,
    'minutes',
    'sessions',
    'Session room close grace after the scheduled end (minutes)',
    0,
    { min: 0 },
  ),
  room_close_retry_minutes: whole(
    positiveWhole,
    'minutes',
    'sessions',
    'Session room close retries after the scheduled end plus the grace (minutes)',
    10,
  ),
  ban_restore_window_days: whole(
    positiveWhole,
    'days',
    'sessions',
    'Ban restore window (days)',
    14,
  ),
  rate_limit_ban_lift: rateLimit('Ban lift rate limit (per Administrator, per window)', {
    limit: 10,
    window_seconds: 60,
  }),
  rate_limit_slot_release: rateLimit(
    'Held slot release rate limit (per Administrator, per window)',
    { limit: 10, window_seconds: 60 },
  ),
  rate_limit_kept_data_erase_date: rateLimit(KEPT_DATA_LIMITS, { limit: 10, window_seconds: 60 }),
  rate_limit_kept_data_erase_now: rateLimit(KEPT_DATA_LIMITS, { limit: 10, window_seconds: 60 }),
  rate_limit_kept_document_link: rateLimit(KEPT_DATA_LIMITS, { limit: 10, window_seconds: 60 }),
  rate_limit_admin_user_delete: rateLimit(
    "Administrator's deletion rate limit (per Administrator, per window)",
    { limit: 10, window_seconds: 60 },
  ),
  rate_limit_enrollment_end: rateLimit(
    'Enrollment end rate limit (per Administrator, per window)',
    { limit: 10, window_seconds: 60 },
  ),
  rate_limit_user_report: rateLimit('User report rate limit (per User, per window)', {
    limit: 5,
    window_seconds: 86400,
  }),
  rate_limit_gender_flag: rateLimit('Gender flag rate limit (per User, per window)', {
    limit: 3,
    window_seconds: 86400,
  }),
  rate_limit_ijazah_request: rateLimit('Ijazah request rate limit (per Teacher, per window)', {
    limit: 10,
    window_seconds: 3600,
  }),
  rate_limit_ijazah_decision: rateLimit(
    "Ijazah decision rate limit: approve, reject, sign off, re-render, revoke, bar and the certificate name's change, each (per Administrator, per window)",
    { limit: 10, window_seconds: 60 },
  ),
  rate_limit_gender_decision: rateLimit(
    'Gender decision rate limit: raise, dismiss, correct and fraud ban, each (per Administrator, per window)',
    { limit: 10, window_seconds: 60 },
  ),
  rate_limit_settings_update: rateLimit(
    'Settings change rate limit (per Administrator, per window)',
    { limit: 10, window_seconds: 60 },
  ),
  // T017 of specs/005-certification (SRS DEC-74; the follow-up under T005 and the note under T017,
  // Q-N4 (a)): `send-reminder` queues again a notification whose push was not queued after its
  // commit, once it is this old, and no longer once it is older than the maximum age.
  notification_requeue_after_minutes: whole(
    positiveWhole,
    'minutes',
    'notifications',
    'Notification queued again after a lost enqueue: the wait before it is queued again (minutes)',
    5,
  ),
  notification_requeue_max_age_minutes: whole(
    positiveWhole,
    'minutes',
    'notifications',
    'Notification queued again after a lost enqueue: the age after which it is no longer sent (minutes)',
    30,
  ),
  // T172 of specs/002-identity (SRS DEC-103, §3.14): the two limits per client address, counted
  // before the platform-wide budgets they guard.
  rate_limit_address_authentication: rateLimit(
    'Anonymous sign-in rate limit (per client address, per window)',
    { limit: 100, window_seconds: 900 },
  ),
  rate_limit_address_one_time_code: rateLimit(
    'Anonymous one-time-code request rate limit (per client address, per window)',
    { limit: 30, window_seconds: 3600 },
  ),
  // T149 of specs/002-identity (SRS §3.14): the admin sign-in and second factor per client address.
  rate_limit_address_admin_authentication: rateLimit(
    'Admin sign-in and second-factor rate limit (per client address, per window)',
    { limit: 30, window_seconds: 900 },
  ),
  // R1a (002:T176; SRS §3.14, DEC-100; counsel, OPEN-05): an identity document on a live account is
  // erased this many days after its decision by the daily `erase-identity-documents`, a teacher once
  // approved excepted (DEC-67); a ban's never before its restore window ends (Q-3 (a)).
  identity_document_retention_days: whole(
    positiveWhole,
    'days',
    'accounts',
    'Identity document retention on a live account after its decision, a Teacher once approved excepted (days)',
    90,
  ),
  // T173 of specs/002-identity (SRS DEC-100, §3.14): failed one-time codes counted per e-mail
  // address and purpose; at the limit no code is issued for them until the window ends.
  rate_limit_failed_one_time_code: rateLimit(
    'Failed one-time codes before issuing stops (per e-mail address and purpose, per window)',
    { limit: 10, window_seconds: 86400 },
  ),
  // 004:T084 (R1b; SRS DEC-106, §3.14): `sessions.encryptionFailed`, the user as subject; each report
  // writes a `session_events` row that is never deleted.
  rate_limit_encryption_failure: rateLimit(
    'Encryption failure report rate limit (per User, per window)',
    { limit: 5, window_seconds: 60 },
  ),
  // 002:T184 (R3; SRS DEC-99, DEC-109, §3.14): the build floor the app kinds and the upload route
  // admit from (`platform/guards/app-build.guard.ts`); a build number, shown bare as
  // `terms_version` is; 0 = no floor.
  min_app_build: whole(
    minAppBuild,
    'version',
    'general',
    'Minimum app build admitted (build number)',
    0,
    { min: 0 },
  ),
  // 004:T090 (R3; SRS §3.14's rows of 2026-12-12 and 2026-12-13, DEC-132; FR-CANCEL-1, FR-CANCEL-4):
  // the move request's notice and lapse, its earliest earlier time, its weekly count, and its switch,
  // on (157 → 161).
  move_request_notice_hours: whole(
    positiveWhole,
    'hours',
    'sessions',
    'Move request: hours before the session it may be sent, at the latest, and before the earlier of its two times it lapses (hours)',
    12,
  ),
  // 004:T114 (SRS DEC-197): 0 sends until the lapse.
  move_request_answer_hours: whole(
    moveRequestAnswerHours,
    'hours',
    'sessions',
    'Move request: the least time the other party has to answer before it lapses; with the row above, the latest a request is sent (hours, 0 to 48; 0 sends until the lapse)',
    6,
    { min: 0, max: MOVE_REQUEST_ANSWER_HOURS_MAX },
  ),
  move_request_earliest_lead_hours: whole(
    positiveWhole,
    'hours',
    'sessions',
    'Move request: hours after the request before an earlier new time may start (hours)',
    24,
  ),
  move_requests_per_week: whole(
    positiveWhole,
    'count',
    'sessions',
    'Move requests per party per Enrollment per week (count; counted when sent, a refused one included)',
    1,
  ),
  move_request_enabled: whole(
    programmeEnabled,
    'count',
    'sessions',
    'Move request turned on (off: «حلقة واحدة فقط» is hidden and the server refuses a new move request; requests already sent go on)',
    1,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  // 003:T138 (R3; SRS §3.14, DEC-132; FR-418): the postponement without consent, a top switch, off.
  postponement_enabled: whole(
    programmeEnabled,
    'count',
    'sessions',
    'Postponement without consent turned on (off: the action is hidden and the server refuses a new postponement; those made continue)',
    0,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  // 004:T091 (R3; SRS DEC-111's fallback, DEC-132; R6, R7 (a)): the placement at the package's end,
  // a top switch, off.
  makeup_end_placement_enabled: whole(
    programmeEnabled,
    'count',
    'sessions',
    "Make-up placement at the package's end turned on (off: no proposal; the nearest free make-up time is offered, past the horizon if needed)",
    0,
    { min: 0, max: PROGRAMME_ENABLED_MAX },
  ),
  // 004:T091 (R3, the owner's B4 (a) of 2026-12-14): how far past the horizon the nearest free
  // make-up-only time is read while the placement at the package's end is off.
  makeup_past_horizon_days: whole(
    makeupTimeHorizonDays,
    'days',
    'sessions',
    "Make-up-only times: the days read past the horizon for the nearest free one while the make-up at the package's end is off (days, 1 to 28)",
    14,
    { max: MAKEUP_TIME_HORIZON_DAYS_MAX },
  ),
  // 004:T093 (R3 lane C; SRS DEC-144, §3.14, FR-SESS-21 as amended; 004 FR-517): the room's timer turns
  // into «تنتهي الحلقة بعد {m:ss}» this many minutes before the scheduled end; 0 = no warning.
  room_end_warning_minutes: whole(
    wholeNonNegative,
    'minutes',
    'sessions',
    'Room: minutes before the scheduled end the timer warns',
    5,
    { min: 0 },
  ),
};

/** Whether `key` is a setting the registry names (and so one the panel may change). */
export function isRegisteredSetting(key: string): boolean {
  return Object.hasOwn(SETTINGS_REGISTRY, key);
}

export type SettingRefusal = 'unknown' | 'invalid' | 'out_of_bounds';

function inBound({ min, minExclusive, max }: SettingBound, value: number): boolean {
  const aboveMin = minExclusive ? value > min : value >= min;
  return aboveMin && (max === null || value <= max);
}

function inBounds(bounds: SettingBounds, value: unknown): boolean {
  switch (bounds.shape) {
    case 'number':
      return inBound(bounds.value, value as number);
    case 'list':
      return (value as readonly number[]).every((each) => inBound(bounds.each, each));
    case 'rate_limit': {
      const { limit, window_seconds } = value as { limit: number; window_seconds: number };
      return inBound(bounds.limit, limit) && inBound(bounds.windowSeconds, window_seconds);
    }
    case 'text':
      return true;
  }
}

/** Why `value` may not be stored under `key`, or undefined when it may. */
export function settingRefusal(key: string, value: unknown): SettingRefusal | undefined {
  if (!isRegisteredSetting(key)) return 'unknown';
  const entry = SETTINGS_REGISTRY[key] as SettingEntry;
  const parsed = entry.schema.safeParse(value);
  if (!parsed.success) return 'invalid';
  return inBounds(entry.bounds, parsed.data) ? undefined : 'out_of_bounds';
}

/** The keys on one side only: seeded but not registered, and registered but not seeded. */
export function registryMismatch(seededKeys: Iterable<string>): {
  readonly notInRegistry: readonly string[];
  readonly notSeeded: readonly string[];
} {
  const seeded = new Set(seededKeys);
  return {
    notInRegistry: [...seeded].filter((key) => !isRegisteredSetting(key)),
    notSeeded: Object.keys(SETTINGS_REGISTRY).filter((key) => !seeded.has(key)),
  };
}
