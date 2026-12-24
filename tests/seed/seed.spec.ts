// T074 — what the seed plants, and nothing else (FR-038, data-model.md §10, note under T074).
//
// An empty database of this file's own is migrated and seeded as the application role. The seed
// plants five subjects in both languages, the settings of SRS §3.14 with their defaults plus the
// four rate-limit rows (owner's decision 2026-10-10, shared with T103) and the two budget rows
// (T170), the twenty-six Phase 1 rows of specs/002-identity/data-model.md §4 (T002), the three rows
// that give the administrator's sign-in and the provider nonce limits of their own (T133), the five
// Phase 2 rows of specs/003-booking/data-model.md §4 (T002), the seventeen Phase 3 rows of
// specs/004-sessions/data-model.md §4 (T001; `teacher_no_show_threshold` no longer planted), the
// two rows of the room's close in the same table (T067), the seven rows of a ban's lift, a held
// slot's release, the kept data and an administrator's deletion (T069, with the restore window's
// default 14, SRS DEC-66), the one of an administrator's direct end (T082), Phase 4's six rate limits
// (005:T001, data-model.md «Settings»), the two of a notification queued again (005:T017, SRS DEC-74),
// the programme's (006:T002, research R-515)
// and one administrator, each with a fixed identifier and a fixed instant;
// every other table stays empty.
//
// THE ADMINISTRATOR'S CREDENTIAL. No secret is committed (R-SEC-1), so the seed knows no password:
// it stores the Argon2id hash of a random one it discards at once (T069) and a random MFA secret
// encrypted under the run's ENCRYPTION_KEY (T068). Nobody can sign in with it; the phase that builds
// administrator sign-in sets a real credential. A second run leaves the credential alone, as it
// leaves every row it finds, so a seed never rewrites a setting an administrator has changed
// (R-PROC-11).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ColumnCipher } from '../../apps/api/src/platform/crypto/encryption.js';
import { verifyPassword } from '../../apps/api/src/platform/crypto/hashing.js';
import { rateLimitSetting } from '../../apps/api/src/platform/guards/rate-limit.guard.js';
import { seed } from '../../prisma/seed';
import {
  MIGRATE_TIMEOUT_MILLISECONDS,
  connect,
  createEmptyDatabase,
  migrate,
  type FreshDatabase,
} from './fresh-database';

const ADMINISTRATOR_ID = '01a1231c-0000-7000-8000-000000000001';

const SUBJECTS = [
  ['01a1231c-0000-7000-8000-000000000101', 'القرآن الكريم', "Qur'an"],
  ['01a1231c-0000-7000-8000-000000000102', 'التجويد', 'Tajweed'],
  ['01a1231c-0000-7000-8000-000000000103', 'الفقه', 'Fiqh'],
  ['01a1231c-0000-7000-8000-000000000104', 'العقيدة', 'Aqeedah'],
  ['01a1231c-0000-7000-8000-000000000105', 'الحديث', 'Hadith'],
] as const;

const SETTINGS: Record<string, unknown> = {
  attendance_threshold_pct: 70,
  join_window_minutes: 10,
  attendance_wait_minutes: 5,
  session_waiting_push_minutes: 2,
  minimum_connection_seconds: 60,
  early_join_lead_minutes: 2,
  dispute_window_hours: 72,
  ruling_revision_hours: 24,
  slot_hold_ttl_minutes: 15,
  slot_hold_grace_minutes: 5,
  checkout_confirmation_timeout_seconds: 15,
  idempotency_key_ttl_hours: 24,
  slot_release_buffer_weeks: 0,
  reminder_offsets_minutes: [1440, 120, 15],
  // Phase 3 (T001): 30 on a new database (the owner's decision of 2026-11-05; was 0).
  chat_retention_days: 30,
  rate_limit_authentication: { limit: 10, window_seconds: 900 },
  rate_limit_one_time_code: { limit: 5, window_seconds: 600 },
  rate_limit_search: { limit: 60, window_seconds: 60 },
  rate_limit_payment_initiation: { limit: 10, window_seconds: 600 },
  rate_limit_one_time_code_budget: { limit: 300, window_seconds: 3600 },
  rate_limit_authentication_budget: { limit: 1000, window_seconds: 900 },
  // Phase 1 (T002): data-model.md §4 of specs/002-identity, in its order.
  admin_lockout_attempts: 5,
  admin_lockout_minutes: 15,
  // 004:T091 (R3; Q3 (a)): three days, one setting for every remedy (was 7).
  makeup_choice_window_days: 3,
  otp_code_ttl_minutes: 10,
  // 002:T203 (SRS §3.14, DEC-135, Q4 (a)): 3 on a new database (was 5); a seeded one keeps its row.
  otp_max_attempts: 3,
  // 002:T194 (SRS §3.14, the owner's decision of 2026-12-03): the wait between one-time codes.
  otp_resend_wait_seconds: 120,
  // 002:T203 (SRS §3.14, DEC-135, Q4 (a)): the wait after a code's attempts run out.
  otp_lockout_minutes: 2,
  otp_purge_after_hours: 24,
  // 002:T206 (SRS §3.14, DEC-136): the days between a confirmed deletion and its erasure.
  account_deletion_grace_days: 30,
  // 002:T209 (SRS §3.14, DEC-131): the ijazahs a teacher may hold, at most.
  teacher_ijazahs_max: 10,
  onboarding_token_ttl_minutes: 15,
  session_access_ttl_minutes: 15,
  session_refresh_ttl_days: 30,
  session_refresh_grace_seconds: 30,
  session_purge_after_days: 30,
  admin_session_idle_minutes: 60,
  admin_session_max_hours: 12,
  admin_invite_ttl_hours: 48,
  push_token_stale_days: 90,
  // 002:T208 (SRS DEC-143): the Terms of 2026-12-12 on a new database.
  // 002:T247 (DC-A): the Terms' assessment-fee line (was 2026-12-18).
  // 004:T109 and 006:T080: the attendance lines and the fee's (was 2026-12-19).
  // 006:T082: the fee where the teacher does not go on (was 2026-12-23).
  terms_version: '2026-12-24',
  // 002:T205 as amended (SRS §3.14, FR-AUTH-11, DEC-143): the notice's days, its mail's switch and cap.
  terms_notice_days: 14,
  terms_notice_mail_enabled: 1,
  terms_notice_mail_daily_cap: 50,
  upload_max_bytes: 10_485_760,
  rate_limit_public_page: { limit: 60, window_seconds: 60 },
  rate_limit_upload: { limit: 20, window_seconds: 600 },
  admin_recovery_code_count: 10,
  admin_home_latest_actions: 7,
  admin_list_page_size: 25,
  provider_nonce_ttl_minutes: 10,
  document_link_ttl_seconds: 300,
  rate_limit_token_refresh: { limit: 30, window_seconds: 60 },
  rate_limit_provider_nonce: { limit: 20, window_seconds: 60 },
  // T093: how long an upload waits for its submission, and how many unsubmitted ones a person holds.
  document_unreferenced_purge_after_hours: 72,
  document_unreferenced_max_per_user: 30,
  // T133: the administrator's sign-in and the provider nonce stop sharing the app's sign-in limits,
  // each at the value the shared key holds.
  rate_limit_admin_authentication: { limit: 10, window_seconds: 900 },
  rate_limit_admin_authentication_budget: { limit: 1000, window_seconds: 900 },
  rate_limit_provider_nonce_budget: { limit: 1000, window_seconds: 900 },
  // Phase 2 (T002): data-model.md §4 of specs/003-booking, in its order.
  // 006:T035 (B-FA lane k, rule d; FR-765): 12, was 24.
  first_session_lead_hours: 12,
  checkout_processing_poll_seconds: 2,
  checkout_confirming_poll_seconds: 30,
  checkout_confirming_poll_window_minutes: 10,
  discovery_page_size: 20,
  // T104 (ADR 0025 D1, SRS DEC-80, §3.14): the teacher's share of each gateway order, whole percent.
  teacher_share_percent: 70,
  // 003:T113 (rule d).
  price_average_min_teachers: 3,
  // 003:T105 (ADR 0025 D2, SRS DEC-81, §3.14): the ijazah track's half, percent of the teacher's share.
  ijazah_half_release_percent: 25,
  // 003:T105: the payout mark's limit, per administrator.
  rate_limit_payout_mark: { limit: 10, window_seconds: 60 },
  // 003:T112 (SRS §3.14, DEC-86, DEC-90): the postponement's notice and interval.
  postponement_notice_hours: 12,
  postponement_interval_weeks: 4,
  // 003:T129 (SRS §3.14, DEC-111): the make-up-only times' minimum and horizon.
  makeup_times_minimum: 2,
  makeup_time_horizon_days: 14,
  // 003:T134 (the owner's Q-p-4 (a)): the teacher record's lookback of fallbacks.
  makeup_fallback_lookback_days: 30,
  // 006:T002 (research R-515; SRS §3.14, DEC-92, DEC-93, DEC-94): the programme's eight, the switch
  // off and the fee unset.
  // 006:T034 (B-FA lane k, rule d; FR-764): «creating new packages», on.
  programme_enabled: 1,
  assessment_price_egypt_usd_cents: 0,
  assessment_price_usd_cents: 0,
  assessment_duration_minutes: 30,
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 3,
  // 006:T035 (B-FA lane k, rule d; FR-765): 72, was 48.
  programme_pay_rest_hours: 72,
  programme_stop_request_days: 7,
  programme_renew_early_days: 3,
  programme_charge_retry_days: [1, 3, 5, 7],
  // 006:T014 (SRS DEC-113, research R-515 as amended): the unanswered asks before the item.
  programme_charge_inquiry_tries: 6,
  // 006:T019 (SRS DEC-114, B-P4's conflict check Q-5 (b)): the reminder's hours before `payBy`.
  programme_pay_reminder_hours: 24,
  // 006:T024 (B-FA; SRS §3.14, DEC-115 to DEC-118): the fourteen keys of the conflict check's §2.5.
  recitation_programme_enabled: 1,
  recitation_assessment_price_egypt_usd_cents: 0,
  recitation_assessment_price_usd_cents: 0,
  recitation_assessment_duration_minutes: 30,
  assessment_teacher_share_percent: 70,
  free_assessment_count_recitation: 1,
  free_assessment_every_days_recitation: 1,
  free_assessment_daily_cap_recitation: 20,
  free_assessment_count_ijazah: 1,
  free_assessment_every_days_ijazah: 1,
  free_assessment_daily_cap_ijazah: 10,
  assessment_reschedule_days: 7,
  assessment_not_held_claim_hours: 48,
  assessment_not_held_answer_hours: 48,
  renewal_late_open_days: 7,
  // 006:T025 (B-FA; SRS §3.14, DEC-115): the free offer's switch, per administrator.
  rate_limit_free_offer_switch: { limit: 5, window_seconds: 3600 },
  // 006:T029 (B-FA; SRS §3.14, DEC-118): the assessment's «did not happen» claim and answer.
  rate_limit_assessment_not_held: { limit: 5, window_seconds: 3600 },
  // 006:T029 (Q-s8): the cancel after the teacher's postponement.
  assessment_no_time_cancel_days: 3,
  // 006:T028 (SRS DEC-116): a recitation renewal's days to pay from its opening.
  renewal_pay_days: 5,
  // 006:T033 (SRS DEC-116, FR-763): bookAgain's switch, on by default.
  book_again_enabled: 1,
  // 006:T037 (B-MW; SRS §3.14's fifteen rows of 2026-12-02, DEC-121 to DEC-125; the owner's §G 35):
  // the four switches, the two caps, the windows, the request count, its wait, the grace and the
  // two rate limits.
  multiple_weekly_times_enabled: 1,
  time_change_add_enabled: 1,
  time_change_swap_enabled: 1,
  time_change_remove_enabled: 1,
  weekly_times_cap_recitation: 7,
  weekly_times_cap_ijazah: 7,
  time_request_answer_hours: 48,
  time_swap_start_hours: 24,
  next_month_cutoff_hours: 48,
  next_month_section_days: 7,
  time_request_count: 2,
  time_request_wait_days: 7,
  time_request_grace_minutes: 10,
  rate_limit_time_request: { limit: 10, window_seconds: 3600 },
  rate_limit_time_request_admin: { limit: 30, window_seconds: 3600 },
  // 006:T046 (SRS DEC-127, FR-793): the ijazah track's bookAgain switch, on by default.
  ijazah_book_again_enabled: 1,
  // 004:T089 (SRS §3.14, DEC-129): the chat's files, on by default.
  chat_attachments_enabled: 1,
  // R3 004:T094 (SRS §3.14, DEC-137): the chat's block, on by default.
  chat_block_enabled: 1,
  // 006:T048 (R4; SRS §3.14, DEC-139): the offer's stretch, on by default.
  offer_stretch_enabled: 1,
  // 005:T029 (SRS §3.14, DEC-142): the notification centre, on by default.
  notification_centre_enabled: 1,
  // 006:T054 (SRS §3.14, DEC-149, DEC-151).
  instalment_base_piasters: 300,
  instalment_fee_factor_egypt: 3,
  instalment_fee_factor_abroad: 5,
  exchange_rate_stale_hours: 48,
  exchange_rate_jump_percent: 10,
  rate_limit_pricing_action: { limit: 10, window_seconds: 60 },
  // Phase 3 (T001): data-model.md §4 of specs/004-sessions, in its order; `teacher_no_show_threshold`
  // is no longer planted. The default's, the four administrator limits' and the live channel's two
  // are the rows T062's and T063's specs read.
  session_evaluation_delay_minutes: 2,
  rate_limit_chat_message: { limit: 30, window_seconds: 60 },
  makeup_counter_answer_hours: 72,
  chat_page_size: 50,
  cancellation_requests_recent_days: 30,
  video_empty_timeout_seconds: 300,
  video_departure_timeout_seconds: 20,
  repeated_absence_flag_count: 2,
  // T069 (SRS DEC-66): 14 on a new database (was 7); an existing one moves by the migration's step.
  enrollment_restore_window_days: 14,
  rate_limit_absence_complaint: { limit: 5, window_seconds: 3600 },
  rate_limit_signed_in_default: { limit: 150, window_seconds: 60 },
  rate_limit_dispute_revision: { limit: 10, window_seconds: 60 },
  rate_limit_enrollment_restore: { limit: 10, window_seconds: 60 },
  rate_limit_manual_compensation_case: { limit: 10, window_seconds: 60 },
  rate_limit_outcome_correction: { limit: 10, window_seconds: 60 },
  rate_limit_live_channel: { limit: 10, window_seconds: 60 },
  live_channel_max_connections_per_user: 3,
  // T067: the room's close at the scheduled end, its grace and its retries (SRS §3.14, FR-SESS-21,
  // DEC-64, DEC-65).
  room_close_grace_minutes: 0,
  room_close_retry_minutes: 10,
  // T069 (SRS DEC-66, DEC-67, §3.14): the ban restore window and the six administrator limits.
  ban_restore_window_days: 14,
  rate_limit_ban_lift: { limit: 10, window_seconds: 60 },
  rate_limit_slot_release: { limit: 10, window_seconds: 60 },
  rate_limit_kept_data_erase_date: { limit: 10, window_seconds: 60 },
  rate_limit_kept_data_erase_now: { limit: 10, window_seconds: 60 },
  rate_limit_kept_document_link: { limit: 10, window_seconds: 60 },
  rate_limit_admin_user_delete: { limit: 10, window_seconds: 60 },
  // 004:T082 (SRS DEC-68, §3.14): an administrator's direct end of an enrollment.
  rate_limit_enrollment_end: { limit: 10, window_seconds: 60 },
  // 005:T001 (data-model.md «Settings»; SRS §3.14, DEC-71, DEC-73): Phase 4's six rate limits.
  rate_limit_user_report: { limit: 5, window_seconds: 86400 },
  rate_limit_gender_flag: { limit: 3, window_seconds: 86400 },
  rate_limit_ijazah_request: { limit: 10, window_seconds: 3600 },
  rate_limit_ijazah_decision: { limit: 10, window_seconds: 60 },
  rate_limit_gender_decision: { limit: 10, window_seconds: 60 },
  rate_limit_settings_update: { limit: 10, window_seconds: 60 },
  // 005:T017 (SRS DEC-74, §3.14): a notification whose push was not queued after its commit.
  notification_requeue_after_minutes: 5,
  notification_requeue_max_age_minutes: 30,
  // 002:T172 (SRS DEC-103, §3.14): the two limits per client address, before the budgets.
  rate_limit_address_authentication: { limit: 100, window_seconds: 900 },
  rate_limit_address_one_time_code: { limit: 30, window_seconds: 3600 },
  // 002:T149 (SRS §3.14): the admin sign-in's and second factor's limit per client address.
  rate_limit_address_admin_authentication: { limit: 30, window_seconds: 900 },
  identity_document_retention_days: 90,
  // 002:T173 (SRS DEC-100, §3.14): failed one-time codes before issuing stops, per address and purpose.
  rate_limit_failed_one_time_code: { limit: 10, window_seconds: 86400 },
  // 004:T084 (SRS DEC-106, §3.14): a participant's reports that their phone could not encrypt.
  rate_limit_encryption_failure: { limit: 5, window_seconds: 60 },
  // 002:T184 (R3): no floor until an administrator raises it.
  min_app_build: 0,
  // 004:T090 (R3; SRS §3.14, DEC-132): the move request's three numbers and its switch, on.
  move_request_notice_hours: 12,
  move_request_answer_hours: 6,
  move_request_earliest_lead_hours: 24,
  move_requests_per_week: 1,
  move_request_enabled: 1,
  // 003:T138 (R3): the postponement without consent, off.
  postponement_enabled: 0,
  // 004:T091 (R3): the placement at the package's end, off.
  makeup_end_placement_enabled: 0,
  // 004:T091 (R3, B4 (a)): the days read past the horizon while it is off.
  makeup_past_horizon_days: 14,
  // 004:T093 (SRS DEC-144, §3.14): the room's timer warns 5 minutes before the scheduled end.
  room_end_warning_minutes: 5,
  // 002:T250 (SRS §3.14, DEC-165): every new booking, on.
  new_bookings_enabled: 1,
  // 002:T284 (SRS §3.14, DEC-188): one device at a time, off.
  one_device_enabled: 0,
  // 002:T285 (SRS §3.14, DEC-190): the open device's answer, and the wait after its refusal.
  sign_in_approval_seconds: 60,
  sign_in_declined_first_wait_minutes: 2,
  sign_in_declined_second_wait_minutes: 5,
  sign_in_declined_third_wait_hours: 24,
};

/** T069: the six limits' keys, and the two windows (the restore window's default moved to 14). */
const T069_RATE_LIMITS = [
  'rate_limit_admin_user_delete',
  'rate_limit_ban_lift',
  'rate_limit_kept_data_erase_date',
  'rate_limit_kept_data_erase_now',
  'rate_limit_kept_document_link',
  'rate_limit_slot_release',
] as const;
const T069_WINDOWS = ['ban_restore_window_days', 'enrollment_restore_window_days'] as const;

/** 005:T001: Phase 4's six limits and the values data-model.md «Settings» gives them. */
const PHASE_4_RATE_LIMITS = {
  rate_limit_user_report: { limit: 5, window_seconds: 86400 },
  rate_limit_gender_flag: { limit: 3, window_seconds: 86400 },
  rate_limit_ijazah_request: { limit: 10, window_seconds: 3600 },
  rate_limit_ijazah_decision: { limit: 10, window_seconds: 60 },
  rate_limit_gender_decision: { limit: 10, window_seconds: 60 },
  rate_limit_settings_update: { limit: 10, window_seconds: 60 },
} as const;

const SEEDED_TABLES = new Set(['subjects', 'settings', 'admin_users']);

/** 002:T209: the tables a migration fills, not the seed: the 20 riwayat of `20261214100000_riwayat`. */
const MIGRATION_FILLED_TABLES = new Set(['riwayat', 'pricing_countries', 'country_discounts']);

interface AdministratorRow {
  id: string;
  email: string;
  password_hash: string;
  mfa_secret_encrypted: Buffer;
  display_name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

describe('the seed (T074)', () => {
  let database: FreshDatabase;
  let db: pg.Client;
  const encryptionKey = randomBytes(32).toString('base64');

  beforeAll(async () => {
    database = await createEmptyDatabase();
    const result = await migrate(database);
    if (result.exitCode !== 0) throw new Error(`the migrations did not apply:\n${result.output}`);
    db = await connect(database.applicationUrl, 'UTC');
    await seed(db, { encryptionKey });
  }, MIGRATE_TIMEOUT_MILLISECONDS);

  afterAll(async () => {
    await db?.end();
    await database?.drop();
  });

  async function administrator(): Promise<AdministratorRow> {
    const { rows } = await db.query<AdministratorRow>(
      `SELECT id, email, password_hash, mfa_secret_encrypted, display_name, is_active,
              to_json(created_at)#>>'{}' AS created_at, to_json(updated_at)#>>'{}' AS updated_at
         FROM admin_users`,
    );
    expect(rows).toHaveLength(1);
    return rows[0] as AdministratorRow;
  }

  it('plants the five subjects in both languages, under fixed identifiers', async () => {
    const { rows } = await db.query<{ id: string; name_ar: string; name_en: string }>(
      `SELECT id, name_ar, name_en FROM subjects WHERE is_active ORDER BY id`,
    );
    expect(rows.map(({ id, name_ar, name_en }) => [id, name_ar, name_en])).toEqual(SUBJECTS);
    const { rows: all } = await db.query('SELECT 1 FROM subjects');
    expect(all).toHaveLength(SUBJECTS.length);
  });

  it('plants every setting with its default, as changed by the one administrator', async () => {
    const { rows } = await db.query<{ key: string; value: unknown; updated_by_admin_id: string }>(
      'SELECT key, value, updated_by_admin_id FROM settings',
    );
    expect(Object.fromEntries(rows.map(({ key, value }) => [key, value]))).toEqual(SETTINGS);
    expect(new Set(rows.map((row) => row.updated_by_admin_id))).toEqual(
      new Set([ADMINISTRATOR_ID]),
    );
  });

  // T062 (FR-470; research R-321, item 7): the rows the signed-in limits read. A missing one fails
  // closed: the default refuses every signed-in call, a declared limit its own procedure.
  it('plants the signed-in default at 150 per 60 s and the four administrator limits (T062)', async () => {
    const { rows } = await db.query<{ key: string; value: unknown }>(
      `SELECT key, value FROM settings WHERE key = ANY($1::text[]) ORDER BY key`,
      [
        [
          'rate_limit_signed_in_default',
          'rate_limit_dispute_revision',
          'rate_limit_enrollment_restore',
          'rate_limit_manual_compensation_case',
          'rate_limit_outcome_correction',
        ],
      ],
    );
    expect(rows).toEqual([
      { key: 'rate_limit_dispute_revision', value: { limit: 10, window_seconds: 60 } },
      { key: 'rate_limit_enrollment_restore', value: { limit: 10, window_seconds: 60 } },
      { key: 'rate_limit_manual_compensation_case', value: { limit: 10, window_seconds: 60 } },
      { key: 'rate_limit_outcome_correction', value: { limit: 10, window_seconds: 60 } },
      { key: 'rate_limit_signed_in_default', value: { limit: 150, window_seconds: 60 } },
    ]);
  });

  // T069 (SRS DEC-66, DEC-67): each new row parses as its reader will read it, a limit through the
  // rate-limit guard's own schema (a malformed one fails the procedure closed) and a window as the
  // positive whole number of days `restore-window.ts`' callers read (JSON 14, never "14" or 14.5).
  it('plants the six T069 limits at 10 per 60 s and the two windows at 14 days, each parsing (T069)', async () => {
    const { rows } = await db.query<{ key: string; value: unknown }>(
      `SELECT key, value FROM settings WHERE key = ANY($1::text[]) ORDER BY key`,
      [[...T069_RATE_LIMITS, ...T069_WINDOWS]],
    );
    const values = new Map(rows.map(({ key, value }) => [key, value]));
    for (const key of T069_RATE_LIMITS) {
      expect(rateLimitSetting.safeParse(values.get(key)), key).toEqual({
        success: true,
        data: { limit: 10, window_seconds: 60 },
      });
    }
    for (const key of T069_WINDOWS) {
      const value = values.get(key);
      expect(Number.isInteger(value) && (value as number) > 0, key).toBe(true);
      expect(value, key).toBe(14);
    }
  });

  it('plants Phase 4’s six rate limits, each parsing as a limit (005:T001)', async () => {
    const { rows } = await db.query<{ key: string; value: unknown }>(
      `SELECT key, value FROM settings WHERE key = ANY($1::text[]) ORDER BY key`,
      [Object.keys(PHASE_4_RATE_LIMITS)],
    );
    const values = new Map(rows.map(({ key, value }) => [key, value]));
    for (const [key, expected] of Object.entries(PHASE_4_RATE_LIMITS)) {
      expect(rateLimitSetting.safeParse(values.get(key)), key).toEqual({
        success: true,
        data: expected,
      });
    }
  });

  it('plants one administrator, active, whose credential nobody holds', async () => {
    const admin = await administrator();
    expect(admin).toMatchObject({
      id: ADMINISTRATOR_ID,
      email: 'admin@ijazah.invalid',
      display_name: 'Administrator',
      is_active: true,
    });
    expect(admin.password_hash).toMatch(/^\$argon2id\$v=19\$/);
    expect((await verifyPassword('', admin.password_hash)).valid).toBe(false);
    const secret = new ColumnCipher(encryptionKey).decrypt(
      admin.mfa_secret_encrypted,
      'admin_users.mfa_secret_encrypted',
      ADMINISTRATOR_ID,
    );
    expect(secret.length).toBeGreaterThan(0);
  });

  it('dates every row it plants at one fixed instant, never the clock', async () => {
    const { rows } = await db.query<{ instant: string }>(
      `SELECT DISTINCT to_json(instant)#>>'{}' AS instant FROM (
         SELECT created_at AS instant FROM subjects UNION ALL SELECT updated_at FROM subjects
         UNION ALL SELECT created_at FROM settings UNION ALL SELECT updated_at FROM settings
         UNION ALL SELECT created_at FROM admin_users UNION ALL SELECT updated_at FROM admin_users
       ) planted`,
    );
    expect(rows.map((row) => row.instant)).toEqual(['2026-10-10T00:00:00+00:00']);
  });

  it('adds no riwaya: the list is the migration’s 20 rows (002:T209)', async () => {
    const { rows } = await db.query<{ riwayat: string }>(
      `SELECT count(*)::text AS riwayat FROM riwayat`,
    );
    expect(rows).toEqual([{ riwayat: '20' }]);
  });

  it('plants nothing else', async () => {
    const { rows } = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
          AND table_name <> '_prisma_migrations'`,
    );
    const others = rows
      .map((row) => row.table_name)
      .filter((name) => !SEEDED_TABLES.has(name) && !MIGRATION_FILLED_TABLES.has(name));
    // 67 tables (T003, T094, T097, Phase 2's T004, Phase 3's T001, Phase 4's T001, 003:T105, 003:T112, 002:T174, 006:T001, 003:T129, 006:T024, 006:T036, 002:T209, R3 004:T094, R4 006:T049’s two) and the six of 006:T054, less the three seeded ones and the three a migration fills.
    expect(others).toHaveLength(61);
    for (const table of others) {
      const { rows: present } = await db.query(
        `SELECT 1 FROM ${pg.escapeIdentifier(table)} LIMIT 1`,
      );
      expect(present, table).toEqual([]);
    }
  });

  it('leaves what it finds on a second run: the credential, and a setting an administrator changed', async () => {
    const before = await administrator();
    await db.query(
      `UPDATE settings SET value = '48'::jsonb WHERE key = 'idempotency_key_ttl_hours'`,
    );
    await seed(db, { encryptionKey: randomBytes(32).toString('base64') });
    const after = await administrator();
    expect(after.password_hash).toBe(before.password_hash);
    expect(after.mfa_secret_encrypted).toEqual(before.mfa_secret_encrypted);
    const { rows } = await db.query<{ value: unknown }>(
      `SELECT value FROM settings WHERE key = 'idempotency_key_ttl_hours'`,
    );
    expect(rows).toEqual([{ value: 48 }]);
    const { rows: counts } = await db.query<{ subjects: string; settings: string; admins: string }>(
      `SELECT (SELECT count(*) FROM subjects)::text AS subjects,
              (SELECT count(*) FROM settings)::text AS settings,
              (SELECT count(*) FROM admin_users)::text AS admins`,
    );
    // 003:T105 (rule d): + ijazah_half_release_percent + rate_limit_payout_mark; with B48 (005:T017)'s two
    // re-enqueue settings, merged from develop: 89 + 2 + 2; 003:T112 (rule d): + the postponement's two;
    // 002:T172 (SRS DEC-103): + the two limits per client address; 002:T173: + the failed codes' cap;
    // R1a (002:T176): + identity_document_retention_days; 006:T002: + the programme's eight (95 + 4 + 8).
    // 004:T084 (R1b, DEC-106): + rate_limit_encryption_failure (107 + 1). 006:T014 (SRS DEC-113):
    // + programme_charge_inquiry_tries (108 + 1). 006:T019 (SRS DEC-114): + programme_pay_reminder_hours
    // (109 + 1). 002:T184 (R3, DEC-99): + min_app_build (110 + 1). 003:T129 (SRS DEC-111):
    // + makeup_times_minimum and makeup_time_horizon_days (111 + 2). 003:T134 (Q-p-4 (a)):
    // + makeup_fallback_lookback_days (113 + 1). 006:T024 (B-FA; SRS DEC-115 to DEC-118): + the
    // fourteen of the conflict check's §2.5 (114 + 14). 006:T025: + rate_limit_free_offer_switch (128 + 1).
    // 006:T029: + rate_limit_assessment_not_held (129 + 1), + assessment_no_time_cancel_days (130 + 1).
    // 006:T028: + renewal_pay_days (131 + 1). 006:T033: + book_again_enabled (132 + 1).
    // 006:T037 (B-MW): + the fifteen of SRS §3.14's rows of 2026-12-02 (133 + 15). 006:T046:
    // + ijazah_book_again_enabled (148 + 1). 002:T149: + rate_limit_address_admin_authentication
    // (149 + 1). 004:T089: + chat_attachments_enabled (150 + 1).
    // 002:T194: + otp_resend_wait_seconds (151 + 1). 002:T203: + otp_lockout_minutes (152 + 1).
    // 002:T206: + account_deletion_grace_days (153 + 1). 002:T205 as amended: + terms_notice_days,
    // terms_notice_mail_enabled and terms_notice_mail_daily_cap (154 + 3). 002:T209: + teacher_ijazahs_max
    // (157 + 1). R3 004:T094:
    // + chat_block_enabled (158 + 1).
    // 004:T090 (R3): + the move
    // request's four (159 + 4). 003:T138 (R3): + postponement_enabled (163 + 1). 004:T091 (R3): +
    // makeup_end_placement_enabled (164 + 1), makeup_past_horizon_days (165 + 1).
    // 004:T093 (R3): + room_end_warning_minutes (166 + 1). 006:T048 (R4): + offer_stretch_enabled
    // (167 + 1). 005:T029 (R4): + notification_centre_enabled (168 + 1).
    // 006:T054: + the instalment fee's three, the exchange rates' two and rate_limit_pricing_action
    // (169 + 6); the two assessment fees now in US cents. 006:T079: + programme_offer_limit_hours and
    // programme_offer_quiet_days (176 + 2). 005:T052: + session_waiting_push_minutes (184 + 1).
    // 004:T113, T114: + ruling_revision_hours and move_request_answer_hours (185 + 2).
    // 006:T085: + Egypt's two assessment fees (187 + 2).
    expect(counts).toEqual([{ subjects: '5', settings: '189', admins: '1' }]);
  });
});
