// 002:T220 (the owner's decision 20 of 2026-12-16; the panel review's m1; `release-plan\batch-a\plan-a2.md`,
// Table 1): the settings that contradict each other, one table. The settings service judges a change by
// the rows that hold its key, the new value beside the stored ones (`modules/admin/settings.service.ts`).
// A broken `refuse` row refuses the change; a broken `warn` row asks the administrator to accept its code.
// The last three are one setting each, asked of every change that could hurt: a build floor raised, and
// the two terms the privacy policy states.
//
// Pure functions over values their own schemas parsed. They live in the kernel beside the registry, whose
// bounds they complete: their numbers (the shortest lesson, a week, a month's fewest days, units) are
// facts and not settings, and the magic-number gate reads `modules/`.
//
// The lesson of 30 minutes is the shortest one sold, where the attendance rules are tightest.
import {
  SETTING_PAIR_KEYS,
  type SettingPairRefusal,
  type SettingPairWarning,
} from '@ijazah/contracts/admin';

/** The values a row judges, by key: the one asked and the stored others, each parsed by its schema. */
export type PairValues = Readonly<Record<string, unknown>>;

export type SettingPair = {
  /** The keys it binds: any of them changed is judged by it. */
  readonly keys: readonly string[];
  /** Whether `values` break it; `before` is the changed key's stored value (undefined: no row). */
  readonly breaks: (values: PairValues, before: unknown) => boolean;
} & (
  | { readonly kind: 'refuse'; readonly code: SettingPairRefusal }
  | { readonly kind: 'warn'; readonly code: SettingPairWarning }
);

const LESSON_MINUTES = 30;
const HOURS_PER_DAY = 24;
const SECONDS_PER_MINUTE = 60;
const WEEK_HOURS = 7 * HOURS_PER_DAY;
/** February's: the fewest days a paid month may have. */
const SHORTEST_MONTH_DAYS = 28;
const WHOLE = 100;

const number = (values: PairValues, key: string) => values[key] as number;

interface Limit {
  readonly limit: number;
  readonly window_seconds: number;
}
const limit = (values: PairValues, key: string) => values[key] as Limit;

/** Whether one address's limit, over the platform's window, reaches the platform's own. */
function addressReaches(address: Limit, budget: Limit): boolean {
  const windows = Math.max(1, Math.ceil(budget.window_seconds / address.window_seconds));
  return address.limit * windows >= budget.limit;
}

const refuse = (code: SettingPairRefusal, breaks: SettingPair['breaks']): SettingPair => ({
  code,
  keys: SETTING_PAIR_KEYS[code],
  kind: 'refuse',
  breaks,
});
const warn = (code: SettingPairWarning, breaks: SettingPair['breaks']): SettingPair => ({
  code,
  keys: SETTING_PAIR_KEYS[code],
  kind: 'warn',
  breaks,
});

export const SETTING_PAIRS: readonly SettingPair[] = [
  // 006:T037 (SRS DEC-124): the next month's cut-off stays below the days its section shows.
  refuse(
    'next_month_cutoff_outside_window',
    (v) =>
      number(v, 'next_month_cutoff_hours') >= number(v, 'next_month_section_days') * HOURS_PER_DAY,
  ),
  // Minutes needed less minutes left to who joins last, above the one minute allowed; in hundredths,
  // so a fraction of a percent needs no rounding.
  refuse(
    'pair_join_window_attendance',
    (v) =>
      LESSON_MINUTES * number(v, 'attendance_threshold_pct') -
        WHOLE * (LESSON_MINUTES - number(v, 'join_window_minutes')) >
      WHOLE,
  ),
  refuse(
    'pair_move_request_window',
    (v) => number(v, 'move_request_notice_hours') >= number(v, 'move_request_earliest_lead_hours'),
  ),
  refuse(
    'pair_assessment_window',
    (v) =>
      number(v, 'first_session_lead_hours') >=
      number(v, 'assessment_reschedule_days') * HOURS_PER_DAY,
  ),
  refuse(
    'pair_assessment_cancel',
    (v) => number(v, 'assessment_no_time_cancel_days') > number(v, 'assessment_reschedule_days'),
  ),
  refuse(
    'pair_requeue_window',
    (v) =>
      number(v, 'notification_requeue_after_minutes') >=
      number(v, 'notification_requeue_max_age_minutes'),
  ),
  refuse('pair_postponement_week', (v) => number(v, 'postponement_notice_hours') >= WEEK_HOURS),
  // The seconds a lesson's threshold asks for, in hundredths as above.
  refuse(
    'pair_connection_threshold',
    (v) =>
      WHOLE * number(v, 'minimum_connection_seconds') >
      LESSON_MINUTES * SECONDS_PER_MINUTE * number(v, 'attendance_threshold_pct'),
  ),
  // 006:T079 (SRS DEC-183): 0 is no limit; else the offer is late before its time closes, or as it does.
  refuse('pair_offer_limit', (v) => {
    const limitHours = number(v, 'programme_offer_limit_hours');
    return limitHours > 0 && limitHours < number(v, 'programme_offer_hours');
  }),
  // 004:T109 (SRS DEC-189): whoever is alone must still be there before a lesson ends.
  refuse(
    'pair_wait_shortest_lesson',
    (v) =>
      number(v, 'join_window_minutes') + number(v, 'attendance_wait_minutes') >= LESSON_MINUTES,
  ),
  // 005:T052 (SRS DEC-192): 0 sends none; else the push leaves time to enter within the join window.
  refuse('pair_waiting_push_window', (v) => {
    const after = number(v, 'session_waiting_push_minutes');
    return after > 0 && after >= number(v, 'join_window_minutes');
  }),
  warn(
    'warn_code_wait',
    (v) =>
      number(v, 'otp_resend_wait_seconds') > number(v, 'otp_code_ttl_minutes') * SECONDS_PER_MINUTE,
  ),
  warn('warn_address_codes', (v) =>
    addressReaches(
      limit(v, 'rate_limit_address_one_time_code'),
      limit(v, 'rate_limit_one_time_code_budget'),
    ),
  ),
  warn('warn_address_sign_in', (v) =>
    addressReaches(
      limit(v, 'rate_limit_address_authentication'),
      limit(v, 'rate_limit_authentication_budget'),
    ),
  ),
  warn(
    'warn_renew_whole_month',
    (v) => number(v, 'programme_renew_early_days') >= SHORTEST_MONTH_DAYS,
  ),
  warn(
    'warn_stop_before_retry',
    (v) =>
      number(v, 'programme_stop_request_days') <
      Math.max(...(v['programme_charge_retry_days'] as readonly number[])),
  ),
  warn(
    'warn_reminder_always',
    (v) => number(v, 'programme_pay_reminder_hours') >= number(v, 'programme_pay_rest_hours'),
  ),
  // One setting each, against the value it replaces.
  warn(
    'min_app_build_raise',
    (v, before) => number(v, 'min_app_build') > (typeof before === 'number' ? before : 0),
  ),
  warn('deletion_grace_policy', (v, before) => number(v, 'account_deletion_grace_days') !== before),
  warn('chat_retention_policy', (v, before) => number(v, 'chat_retention_days') !== before),
];

/** The rows a change of `key` is judged by. */
export function settingPairsOf(key: string): readonly SettingPair[] {
  return SETTING_PAIRS.filter(({ keys }) => keys.includes(key));
}
