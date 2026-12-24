// T074: deterministic seed. Identical on every machine and safe to run twice (FR-038).
// Fixed identifiers; no dependence on the machine clock or timezone. Content is confined to what has no
// user-facing behaviour: subjects in both languages, settings keys with defaults, one administrator.
// No teachers, students, enrollments or money. Those belong to the phases that give them meaning.
//
// FIXED IDENTIFIERS AND INSTANTS (data-model.md §10). Identifiers are UUID v7 literals whose
// timestamp is SEEDED_AT, so they sort like any other v7 and encode no machine's clock; every
// `created_at` and `updated_at` is SEEDED_AT, written explicitly, never left to the server's
// `now()`. Instants are passed as UTC text, so neither the process zone nor the session zone is read.
//
// SAFE TO RUN TWICE. One transaction; every row is inserted only where its key is absent
// (`ON CONFLICT DO NOTHING`). A second run changes nothing, and a seed never rewrites a setting an
// administrator has changed: settings change in the admin panel, never from code (R-PROC-11).
//
// THE ADMINISTRATOR'S CREDENTIAL. No secret is committed (R-SEC-1) and no configuration key is
// added, so the seed knows no password. On the run that inserts the administrator it stores the
// Argon2id hash of 32 random bytes it discards at once (T069) and a random 20-byte MFA secret
// encrypted under ENCRYPTION_KEY (T068), the one secret every machine already generates
// (quickstart §1). Nobody can sign in as this administrator; the phase that builds administrator
// sign-in gives it a real credential. These two columns are the only values that differ between
// machines, and the seed checksum leaves exactly them out (T075). The administrator exists because
// every setting names the administrator who last changed it (`settings.updated_by_admin_id`).
//
// Run as the APPLICATION role (`DATABASE_URL`), which may insert these rows; the owner only migrates
// (research R-5). `pnpm db:seed`, or `prisma migrate reset`, which runs it after the migrations.
import { randomBytes } from 'node:crypto';
import { basename } from 'node:path';
import { config as readDotenv } from 'dotenv';
import pg from 'pg';
import { ColumnCipher } from '../apps/api/src/platform/crypto/encryption.js';
import { hashPassword } from '../apps/api/src/platform/crypto/hashing.js';

export interface Queryable {
  query<Row extends pg.QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<pg.QueryResult<Row>>;
}

export interface SeedOptions {
  /** ENCRYPTION_KEY: base64 of 32 bytes. Encrypts the administrator's MFA secret. */
  readonly encryptionKey: string;
}

/** The one instant every seeded row carries, and the timestamp inside every seeded identifier. */
const SEEDED_AT = '2026-10-10T00:00:00Z';

export const ADMINISTRATOR = {
  id: '01a1231c-0000-7000-8000-000000000001',
  email: 'admin@ijazah.invalid',
  displayName: 'Administrator',
} as const;

/** The subjects SRS §1.1 names, in Arabic and English (FR-LOC-1). */
const SUBJECTS = [
  { id: '01a1231c-0000-7000-8000-000000000101', nameAr: 'القرآن الكريم', nameEn: "Qur'an" },
  { id: '01a1231c-0000-7000-8000-000000000102', nameAr: 'التجويد', nameEn: 'Tajweed' },
  { id: '01a1231c-0000-7000-8000-000000000103', nameAr: 'الفقه', nameEn: 'Fiqh' },
  { id: '01a1231c-0000-7000-8000-000000000104', nameAr: 'العقيدة', nameEn: 'Aqeedah' },
  { id: '01a1231c-0000-7000-8000-000000000105', nameAr: 'الحديث', nameEn: 'Hadith' },
] as const;

/**
 * SRS §3.14, every numeric setting at its default, each key naming its unit; the four rate limits
 * of NFR-SEC-10 (owner's decision 2026-10-10, shared with T103); and the two platform-wide budgets
 * beside the one-time-code and authentication limits (T170), counted under one subject for every
 * caller, each owner-adjustable in the admin panel. The table of record is the note under T074 in
 * specs/001-foundations/tasks.md.
 *
 * Phase 1 (T002, specs/002-identity/data-model.md §4, R-MONEY-12): the twenty-six rows an identity
 * or admin flow reads, from `admin_lockout_attempts` on, each at its default and named with its
 * unit. The limits a person changes are in SRS §3.14; the purge windows and the refresh grace are
 * operational and listed under it as such.
 *
 * Phase 2 (T002, specs/003-booking/data-model.md §4, FR-412): the five rows booking, checkout and
 * discovery read, from `first_session_lead_hours` on, listed in SRS §3.14. T104 (ADR 0025 D1, SRS
 * DEC-80) adds `teacher_share_percent` at 70 after them, and T113 (DEC-88) `price_average_min_teachers`
 * at 3; a database already seeded gains them, since the seed inserts what is missing.
 *
 * Phase 3 (T001, specs/004-sessions/data-model.md §4): the seventeen rows the sessions, chat, live
 * channel and administrator flows read, from `session_evaluation_delay_minutes` on, in that table's
 * order. `teacher_no_show_threshold` is no longer written (the threshold is removed, R-322, ADR 0023;
 * the migration `20261108120000_sessions_pass` deletes its row), and `chat_retention_days` defaults
 * to 30 (the owner's decision of 2026-11-05): a database already seeded keeps its row, since the
 * seed inserts only what is missing (R-PROC-11).
 *
 * T067 (specs/004-sessions/data-model.md §4; SRS §3.14, FR-SESS-21, DEC-64, DEC-65): the two rows of
 * the room's close at the scheduled end, its grace and its retries, inserted only where missing as
 * every row is.
 *
 * T069 (specs/004-sessions/data-model.md §4; SRS DEC-66, DEC-67): `ban_restore_window_days` and six
 * administrator rate limits, and `enrollment_restore_window_days` at 14. A database already seeded
 * keeps its row, as every row is kept; the migration `20261113120000_ban_restorable_and_kept_data`
 * moves that one to 14 only while it still holds 7 (Q6 (b)).
 *
 * Phase 4 (T001 of specs/005-certification, data-model.md «Settings»; SRS DEC-71, DEC-73): the six
 * rate limits of the reports, the gender flags, the ijazah requests and the administrators'
 * decisions, in a block at the list's end (tracks-coordination.md §1), inserted only where missing.
 */
const SETTINGS: readonly (readonly [string, unknown])[] = [
  ['attendance_threshold_pct', 70],
  ['join_window_minutes', 10],
  // 004:T109 (SRS DEC-189).
  ['attendance_wait_minutes', 5],
  // 005:T052 (SRS DEC-192).
  ['session_waiting_push_minutes', 2],
  ['minimum_connection_seconds', 60],
  ['early_join_lead_minutes', 2],
  ['dispute_window_hours', 72],
  // 004:T113 (SRS DEC-196).
  ['ruling_revision_hours', 24],
  ['slot_hold_ttl_minutes', 15],
  ['slot_hold_grace_minutes', 5],
  ['checkout_confirmation_timeout_seconds', 15],
  ['idempotency_key_ttl_hours', 24],
  ['slot_release_buffer_weeks', 0],
  ['reminder_offsets_minutes', [1440, 120, 15]],
  ['chat_retention_days', 30],
  ['rate_limit_authentication', { limit: 10, window_seconds: 900 }],
  ['rate_limit_one_time_code', { limit: 5, window_seconds: 600 }],
  ['rate_limit_search', { limit: 60, window_seconds: 60 }],
  ['rate_limit_payment_initiation', { limit: 10, window_seconds: 600 }],
  ['rate_limit_one_time_code_budget', { limit: 300, window_seconds: 3600 }],
  ['rate_limit_authentication_budget', { limit: 1000, window_seconds: 900 }],
  ['admin_lockout_attempts', 5],
  ['admin_lockout_minutes', 15],
  // 004:T091 (R3; Q3 (a)): was 7; a database already seeded keeps its value (ON CONFLICT DO NOTHING).
  ['makeup_choice_window_days', 3],
  ['otp_code_ttl_minutes', 10],
  // 002:T203 (SRS §3.14, DEC-135, Q4 (a)): 3 on a new database (was 5); a database already seeded
  // keeps its row until an administrator changes it (F4).
  ['otp_max_attempts', 3],
  ['otp_purge_after_hours', 24],
  ['onboarding_token_ttl_minutes', 15],
  ['session_access_ttl_minutes', 15],
  ['session_refresh_ttl_days', 30],
  ['session_refresh_grace_seconds', 30],
  ['session_purge_after_days', 30],
  ['admin_session_idle_minutes', 60],
  ['admin_session_max_hours', 12],
  ['admin_invite_ttl_hours', 48],
  ['push_token_stale_days', 90],
  // 002:T208 (SRS DEC-143): the Terms of 2026-12-12 on a new database (was 2026-10), so T205 asks
  // everyone; a database already seeded keeps its row until an administrator changes it.
  // 002:T229 (batch B): the Terms of 2026-12-18 on a new database (was 2026-12).
  // 002:T247 (batch DC-A; the owner's answer (1) of 2026-12-19): the Terms' assessment-fee line,
  // dated the merge day (was 2026-12-18).
  // 004:T109 and 006:T080: the attendance lines and the fee's, dated 2026-12-23.
  // 006:T082: the fee where the teacher does not go on (was 2026-12-23).
  ['terms_version', '2026-12-24'],
  // 002:T205 as amended (SRS §3.14, FR-AUTH-11, DEC-143): the notice's days, its mail's switch (on) and
  // its daily cap; new keys, so a seeded database gains them too (ON CONFLICT DO NOTHING).
  ['terms_notice_days', 14],
  ['terms_notice_mail_enabled', 1],
  ['terms_notice_mail_daily_cap', 50],
  ['upload_max_bytes', 10_485_760],
  ['rate_limit_public_page', { limit: 60, window_seconds: 60 }],
  ['rate_limit_upload', { limit: 20, window_seconds: 600 }],
  ['admin_recovery_code_count', 10],
  ['admin_home_latest_actions', 7],
  ['admin_list_page_size', 25],
  ['provider_nonce_ttl_minutes', 10],
  ['document_link_ttl_seconds', 300],
  ['rate_limit_token_refresh', { limit: 30, window_seconds: 60 }],
  ['rate_limit_provider_nonce', { limit: 20, window_seconds: 60 }],
  ['document_unreferenced_purge_after_hours', 72],
  ['document_unreferenced_max_per_user', 30],
  // T133: the administrator's sign-in counts under a subject key and a budget of its own, and the
  // provider nonce under a budget of its own, each at the value the shared key holds.
  ['rate_limit_admin_authentication', { limit: 10, window_seconds: 900 }],
  ['rate_limit_admin_authentication_budget', { limit: 1000, window_seconds: 900 }],
  ['rate_limit_provider_nonce_budget', { limit: 1000, window_seconds: 900 }],
  // T002 (Phase 2, specs/003-booking/data-model.md §4): the first session's lead, the three numbers
  // the phone polls a checkout by (FR-383), and the discovery page's size.
  // 006:T035 (B-FA lane k; FR-765): 12, was 24.
  ['first_session_lead_hours', 12],
  ['checkout_processing_poll_seconds', 2],
  ['checkout_confirming_poll_seconds', 30],
  ['checkout_confirming_poll_window_minutes', 10],
  ['discovery_page_size', 20],
  // T104 (ADR 0025 D1, SRS DEC-80, §3.14): the teacher's share of each gateway order, whole percent,
  // read when an order is created and kept on it; track 2's rows sit here (tracks-coordination §1).
  ['teacher_share_percent', 70],
  // 003:T113 (SRS DEC-88, §3.14; Q-T113-k): the fewest other teachers the package editor's average
  // price per session is shown over, read at each request.
  ['price_average_min_teachers', 3],
  // 003:T105 (ADR 0025 D2, SRS DEC-81, §3.14; ERD changelog row 58): the percent of the teacher's
  // share released at half the sessions on the ijazah track, read when an `ijazah_track` order is
  // created and kept on it.
  ['ijazah_half_release_percent', 25],
  // 003:T105: the administrator's mark «تم الصرف», 10 per 60 s per administrator (the admin
  // actions' precedent, `rate_limit_slot_release`).
  ['rate_limit_payout_mark', { limit: 10, window_seconds: 60 }],
  // 003:T112 (SRS §3.8.6, §3.14, DEC-86, DEC-90; ERD changelog row 61): a postponement's notice before
  // each session it covers, and the interval per party per enrollment.
  ['postponement_notice_hours', 12],
  ['postponement_interval_weeks', 4],
  // 003:T129 (SRS §3.14, DEC-111; ERD changelog rows 82 to 84): the make-up-only times kept before a
  // new weekly time, and the days of their occurrences a student is shown.
  ['makeup_times_minimum', 2],
  ['makeup_time_horizon_days', 14],
  // 003:T134 (the owner's Q-p-4 (a) of 2026-11-29; SRS §3.14): the days back a teacher's record
  // counts the remedies that fell back from his make-up times.
  ['makeup_fallback_lookback_days', 30],
  // 006:T002 (research R-515; SRS §3.14's eight programme rows, DEC-92, DEC-93, DEC-94; I-3, P1 (a)):
  // the programme's switch, off (0: the registry's `count` of 0 or 1); the assessment's fee in
  // piasters, 0 until an Administrator sets it (named `_price_`, B-P1 Q-B4 (a)); the assessment's
  // length; the offer's 24 hours; the 48 hours to pay the rest, from the offer; a pause's 7 days
  // before a stop request; the 3 days before a paid month ends; and the four retries' days.
  // 006:T034 (B-FA lane k; FR-764): «creating new ijazah-track packages», on.
  ['programme_enabled', 1],
  // 006:T054 (SRS §3.14, DEC-148): the assessment's fee in US cents, in place of the piasters key.
  // 006:T085 (DEC-204): Egypt's own, then every other country's.
  ['assessment_price_egypt_usd_cents', 0],
  ['assessment_price_usd_cents', 0],
  ['assessment_duration_minutes', 30],
  ['programme_offer_hours', 24],
  // 006:T079 (SRS §3.14, DEC-183): the offer's time open, and the item after 3 quiet days (7 until DEC-200).
  ['programme_offer_limit_hours', 0],
  ['programme_offer_quiet_days', 3],
  // 006:T035 (B-FA lane k; FR-765): 72, was 48.
  ['programme_pay_rest_hours', 72],
  ['programme_stop_request_days', 7],
  ['programme_renew_early_days', 3],
  ['programme_charge_retry_days', [1, 3, 5, 7]],
  // 006:T014 (SRS §3.14, DEC-113; research R-515 as amended): the unanswered asks about an automatic
  // charge before the `charge_unknown` Administrator item.
  ['programme_charge_inquiry_tries', 6],
  // 006:T019 (SRS §3.14, DEC-114; B-P4's conflict check, Q-5 (b)): the hours before `pay_by_at` the
  // student's «pay before» line shows from.
  ['programme_pay_reminder_hours', 24],
  // 006:T024 (B-FA; SRS §3.14's fourteen rows of 2026-12-01, DEC-115 to DEC-118; the conflict
  // check's §2.5): recitation's programme switch (off), its assessment's fee (0 until an
  // Administrator sets it) and length; the assessment's teacher percent for both tracks; per track
  // the free allowance's count, its days between two free assessments and the platform's daily cap
  // (0 = no limit); a postponed assessment's days; «did not happen»'s claim and answer hours; and
  // the days after a package's end that a late renewal switch still opens its renewal.
  // 006:T034 (B-FA lane k; FR-764): «creating new recitation packages», on.
  ['recitation_programme_enabled', 1],
  ['recitation_assessment_price_egypt_usd_cents', 0],
  ['recitation_assessment_price_usd_cents', 0],
  ['recitation_assessment_duration_minutes', 30],
  ['assessment_teacher_share_percent', 70],
  ['free_assessment_count_recitation', 1],
  ['free_assessment_every_days_recitation', 1],
  ['free_assessment_daily_cap_recitation', 20],
  ['free_assessment_count_ijazah', 1],
  ['free_assessment_every_days_ijazah', 1],
  ['free_assessment_daily_cap_ijazah', 10],
  ['assessment_reschedule_days', 7],
  ['assessment_not_held_claim_hours', 48],
  ['assessment_not_held_answer_hours', 48],
  ['renewal_late_open_days', 7],
  // 006:T025 (B-FA; SRS §3.14, DEC-115): the free offer's switch, per administrator (128 → 129).
  ['rate_limit_free_offer_switch', { limit: 5, window_seconds: 3600 }],
  // 006:T029 (B-FA; SRS §3.14, DEC-118): the assessment's «did not happen» claim and answer, per
  // caller (129 → 130).
  ['rate_limit_assessment_not_held', { limit: 5, window_seconds: 3600 }],
  // 006:T029 (B-FA; SRS §3.14, DEC-118's note; Q-s8): the cancel after the teacher's postponement
  // (130 → 131).
  ['assessment_no_time_cancel_days', 3],
  // 006:T028 (B-FA; SRS §3.14, DEC-116): a recitation renewal's days to pay from its opening (131 → 132).
  ['renewal_pay_days', 5],
  // 006:T033 (B-FA; SRS §3.14, DEC-116's note; FR-763): the later package booked with no assessment,
  // one of the top switches, on (132 → 133).
  ['book_again_enabled', 1],
  // 006:T037 (B-MW; SRS §3.14, DEC-121 to DEC-125; the owner's §D 26–29 and §G 35): the four top
  // switches on, the caps per track, the time requests' windows, count, wait and grace, and their
  // two rate limits (133 → 148).
  ['multiple_weekly_times_enabled', 1],
  ['time_change_add_enabled', 1],
  ['time_change_swap_enabled', 1],
  ['time_change_remove_enabled', 1],
  ['weekly_times_cap_recitation', 7],
  ['weekly_times_cap_ijazah', 7],
  ['time_request_answer_hours', 48],
  ['time_swap_start_hours', 24],
  ['next_month_cutoff_hours', 48],
  ['next_month_section_days', 7],
  ['time_request_count', 2],
  ['time_request_wait_days', 7],
  ['time_request_grace_minutes', 10],
  ['rate_limit_time_request', { limit: 10, window_seconds: 3600 }],
  ['rate_limit_time_request_admin', { limit: 30, window_seconds: 3600 }],
  // 006:T046 (B-MW; SRS §3.14, DEC-127; FR-793): the ijazah track's later package booked with no
  // assessment, a top switch beside `book_again_enabled`, on (148 → 149).
  ['ijazah_book_again_enabled', 1],
  // T089 of specs/004-sessions (SRS §3.14, DEC-129): the chat's files, a top switch, on (150 → 151).
  ['chat_attachments_enabled', 1],
  // R3 004:T094 (SRS §3.14, DEC-137): the chat's block, a top switch, on (157 → 158).
  ['chat_block_enabled', 1],
  // 006:T048 (R4; SRS §3.14, DEC-139): the offer's stretch, a top switch, on (167 → 168).
  ['offer_stretch_enabled', 1],
  // 005:T029 (SRS §3.14, DEC-142): the notification centre, a top switch, on (168 → 169).
  ['notification_centre_enabled', 1],
  // 006:T054 (SRS §3.14, DEC-149, DEC-151): the instalment fee, the exchange rates and the pricing
  // acts' limit (169 → 175).
  ['instalment_base_piasters', 300],
  ['instalment_fee_factor_egypt', 3],
  ['instalment_fee_factor_abroad', 5],
  ['exchange_rate_stale_hours', 48],
  ['exchange_rate_jump_percent', 10],
  ['rate_limit_pricing_action', { limit: 10, window_seconds: 60 }],
  // T001 (Phase 3, specs/004-sessions/data-model.md §4).
  ['session_evaluation_delay_minutes', 2],
  ['rate_limit_chat_message', { limit: 30, window_seconds: 60 }],
  ['makeup_counter_answer_hours', 72],
  ['chat_page_size', 50],
  ['cancellation_requests_recent_days', 30],
  ['video_empty_timeout_seconds', 300],
  ['video_departure_timeout_seconds', 20],
  ['repeated_absence_flag_count', 2],
  // T069 (SRS DEC-66): 14 days, was 7; the migration `20261113120000_ban_restorable_and_kept_data`
  // moves a row still holding 7.
  ['enrollment_restore_window_days', 14],
  ['rate_limit_absence_complaint', { limit: 5, window_seconds: 3600 }],
  ['rate_limit_signed_in_default', { limit: 150, window_seconds: 60 }],
  ['rate_limit_dispute_revision', { limit: 10, window_seconds: 60 }],
  ['rate_limit_enrollment_restore', { limit: 10, window_seconds: 60 }],
  ['rate_limit_manual_compensation_case', { limit: 10, window_seconds: 60 }],
  ['rate_limit_outcome_correction', { limit: 10, window_seconds: 60 }],
  ['rate_limit_live_channel', { limit: 10, window_seconds: 60 }],
  ['live_channel_max_connections_per_user', 3],
  // T067: minutes after the scheduled end before the room is closed, and the minutes after that
  // during which the close is asked again, a positive whole number of minutes.
  ['room_close_grace_minutes', 0],
  ['room_close_retry_minutes', 10],
  // T069 (SRS DEC-66, DEC-67, §3.14; specs/004-sessions/data-model.md §4): the days a ban's or a
  // revocation's closing holds its slot, and the six administrator limits, each the administrator
  // as subject: a ban's or a revocation's lift (T072), a held slot's release (T070), the kept data's
  // erasure date, its erasure now and a kept document's link (T077), and an account's deletion at
  // its owner's request (T081).
  ['ban_restore_window_days', 14],
  ['rate_limit_ban_lift', { limit: 10, window_seconds: 60 }],
  ['rate_limit_slot_release', { limit: 10, window_seconds: 60 }],
  ['rate_limit_kept_data_erase_date', { limit: 10, window_seconds: 60 }],
  ['rate_limit_kept_data_erase_now', { limit: 10, window_seconds: 60 }],
  ['rate_limit_kept_document_link', { limit: 10, window_seconds: 60 }],
  ['rate_limit_admin_user_delete', { limit: 10, window_seconds: 60 }],
  // T082 (SRS DEC-68, §3.14; specs/004-sessions/data-model.md §4): an administrator's direct end of
  // an enrollment (`sessions.endEnrollment`), the administrator as subject.
  ['rate_limit_enrollment_end', { limit: 10, window_seconds: 60 }],
  // T001 of specs/005-certification (data-model.md «Settings»; SRS §3.14, DEC-71, DEC-73): a user's
  // reports and gender flags, the user as subject (DEC-71); a teacher's ijazah requests, the teacher
  // as subject; and the administrators' ijazah decisions (approve, reject, sign off, re-render,
  // revoke, bar), gender decisions and settings changes, each the administrator as subject (DEC-73).
  ['rate_limit_user_report', { limit: 5, window_seconds: 86400 }],
  ['rate_limit_gender_flag', { limit: 3, window_seconds: 86400 }],
  ['rate_limit_ijazah_request', { limit: 10, window_seconds: 3600 }],
  ['rate_limit_ijazah_decision', { limit: 10, window_seconds: 60 }],
  ['rate_limit_gender_decision', { limit: 10, window_seconds: 60 }],
  ['rate_limit_settings_update', { limit: 10, window_seconds: 60 }],
  // T017 of specs/005-certification (SRS DEC-74, §3.14; the note under T017, Q-N4 (a)): a
  // notification whose push was not queued after its commit is queued again by `send-reminder` from
  // 5 minutes old, and no longer sent once it is 30 minutes old.
  ['notification_requeue_after_minutes', 5],
  ['notification_requeue_max_age_minutes', 30],
  // T172 of specs/002-identity (SRS DEC-103, §3.14; the note under T172): the two limits per client
  // address, counted before the platform-wide budgets they guard, each a tenth of its budget.
  ['rate_limit_address_authentication', { limit: 100, window_seconds: 900 }],
  ['rate_limit_address_one_time_code', { limit: 30, window_seconds: 3600 }],
  // T149 of specs/002-identity (SRS §3.14, NFR-SEC-10): the admin sign-in and second factor per
  // client address, counted before the surface's own budget (149 → 150).
  ['rate_limit_address_admin_authentication', { limit: 30, window_seconds: 900 }],
  // R1a (002:T176; SRS §3.14, DEC-100; counsel, OPEN-05): an identity document on a live account
  // erased 90 days after its decision, a teacher once approved excepted (DEC-67).
  ['identity_document_retention_days', 90],
  // T173 of specs/002-identity (SRS DEC-100, §3.14; the note under T173): after 10 failed codes for
  // one e-mail address and purpose, no code is issued for them until the 24-hour window ends.
  ['rate_limit_failed_one_time_code', { limit: 10, window_seconds: 86400 }],
  // 004:T084 (R1b; SRS DEC-106, §3.14): a participant's reports that their phone could not encrypt a
  // session, `sessions.encryptionFailed`, the user as subject; each writes a record never deleted.
  ['rate_limit_encryption_failure', { limit: 5, window_seconds: 60 }],
  // 002:T184 (R3): no floor until an administrator raises it.
  ['min_app_build', 0],
  // 002:T194 (SRS §3.14, FR-AUTH-1, FR-AUTH-6, NFR-SEC-10; the owner's decision of 2026-12-03): no new
  // one-time code for an address and purpose sooner than this after the last one.
  ['otp_resend_wait_seconds', 120],
  // 002:T203 (SRS §3.14, DEC-135, Q4 (a)): no new code for an address and purpose this long after
  // its code's last attempt.
  ['otp_lockout_minutes', 2],
  // 002:T206 (SRS §3.14, DEC-136, FR-AUTH-14): the days between a confirmed deletion and its erasure;
  // a sign-in before they end may cancel it.
  ['account_deletion_grace_days', 30],
  // 002:T209 (SRS §3.14, DEC-131): the ijazahs a teacher may hold, at most; the add action hides at it.
  ['teacher_ijazahs_max', 10],
  // 004:T090 (R3; SRS §3.14, DEC-132): the move request's notice, earliest earlier time, weekly count
  // and switch, on (157 → 161).
  ['move_request_notice_hours', 12],
  // 004:T114 (SRS DEC-197).
  ['move_request_answer_hours', 6],
  ['move_request_earliest_lead_hours', 24],
  ['move_requests_per_week', 1],
  ['move_request_enabled', 1],
  // 003:T138 (R3): the postponement without consent, off.
  ['postponement_enabled', 0],
  // 004:T091 (R3): the placement at the package's end, off.
  ['makeup_end_placement_enabled', 0],
  // 004:T091 (R3, B4 (a)): the days read past the horizon while it is off.
  ['makeup_past_horizon_days', 14],
  // 004:T093 (R3 lane C; SRS DEC-144, §3.14): the room's timer warns 5 minutes before the scheduled end;
  // a new key, so a seeded database gains it too (ON CONFLICT DO NOTHING).
  ['room_end_warning_minutes', 5],
  // 002:T250 (SRS §3.14, DEC-165): every new booking, on (175 → 176).
  ['new_bookings_enabled', 1],
  // 002:T284 (SRS §3.14, DEC-188): one device at a time, off (178 → 179).
  ['one_device_enabled', 0],
  // 002:T285 (SRS §3.14, DEC-190): the open device's answer to a sign-in, and the wait after its
  // refusal (180 → 184).
  ['sign_in_approval_seconds', 60],
  ['sign_in_declined_first_wait_minutes', 2],
  ['sign_in_declined_second_wait_minutes', 5],
  ['sign_in_declined_third_wait_hours', 24],
];

const MFA_SECRET_COLUMN = 'admin_users.mfa_secret_encrypted';

async function plantAdministrator(db: Queryable, encryptionKey: string): Promise<void> {
  const { rows } = await db.query('SELECT 1 FROM admin_users WHERE id = $1', [ADMINISTRATOR.id]);
  if (rows.length > 0) return;
  const passwordHash = await hashPassword(randomBytes(32).toString('base64url'));
  // Bound to the column and to the administrator's row (T172).
  const mfaSecret = new ColumnCipher(encryptionKey).encrypt(
    randomBytes(20).toString('base64url'),
    MFA_SECRET_COLUMN,
    ADMINISTRATOR.id,
  );
  await db.query(
    `INSERT INTO admin_users
       (id, email, password_hash, mfa_secret_encrypted, display_name, is_active, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, true, $6::timestamptz, $6::timestamptz)
     ON CONFLICT (id) DO NOTHING`,
    [
      ADMINISTRATOR.id,
      ADMINISTRATOR.email,
      passwordHash,
      mfaSecret,
      ADMINISTRATOR.displayName,
      SEEDED_AT,
    ],
  );
}

/** Plants the seed dataset into a migrated database, in one transaction. */
export async function seed(db: Queryable, options: SeedOptions): Promise<void> {
  await db.query('BEGIN');
  try {
    await plantAdministrator(db, options.encryptionKey);
    for (const subject of SUBJECTS) {
      await db.query(
        `INSERT INTO subjects (id, name_ar, name_en, is_active, created_at, updated_at)
         VALUES ($1, $2, $3, true, $4::timestamptz, $4::timestamptz)
         ON CONFLICT (id) DO NOTHING`,
        [subject.id, subject.nameAr, subject.nameEn, SEEDED_AT],
      );
    }
    for (const [key, value] of SETTINGS) {
      await db.query(
        `INSERT INTO settings (key, value, updated_by_admin_id, created_at, updated_at)
         VALUES ($1, $2::jsonb, $3, $4::timestamptz, $4::timestamptz)
         ON CONFLICT (key) DO NOTHING`,
        [key, JSON.stringify(value), ADMINISTRATOR.id, SEEDED_AT],
      );
    }
    await db.query('COMMIT');
  } catch (error: unknown) {
    await db.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

function encryptionKeyFromEnvironment(): string | undefined {
  const key = process.env['ENCRYPTION_KEY'];
  if (key === undefined || !/^[A-Za-z0-9+/]+={0,2}$/.test(key)) return undefined;
  return Buffer.from(key, 'base64').byteLength === 32 ? key : undefined;
}

/**
 * Only the two values the seed needs are taken from `.env`, into a scratch object, and only when the
 * environment does not carry them (T114). Read by the command alone: an import that set `DATABASE_URL`
 * would open a spec to the database `.env` names (T124).
 */
function readEnvironment(): void {
  const fromDotenv: Record<string, string> = {};
  readDotenv({ processEnv: fromDotenv, quiet: true });
  for (const key of ['DATABASE_URL', 'ENCRYPTION_KEY'] as const) {
    const value = fromDotenv[key];
    if (process.env[key] === undefined && value !== undefined) process.env[key] = value;
  }
}

async function main(): Promise<number> {
  readEnvironment();
  const url = process.env['DATABASE_URL'];
  if (url === undefined || url === '' || !URL.canParse(url)) {
    process.stderr.write('seed: DATABASE_URL is not set to a connection string\n');
    return 1;
  }
  const encryptionKey = encryptionKeyFromEnvironment();
  if (encryptionKey === undefined) {
    process.stderr.write(
      'seed: ENCRYPTION_KEY must be base64 of 32 bytes (openssl rand -base64 32; quickstart §1)\n',
    );
    return 1;
  }
  const db = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5_000 });
  try {
    await db.connect();
    await seed(db, { encryptionKey });
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : 'unknown failure';
    process.stderr.write(`seed: ${reason}\n`);
    return 1;
  } finally {
    await db.end().catch(() => undefined);
  }
  process.stdout.write(
    `seed: ${SUBJECTS.length} subjects, ${SETTINGS.length} settings and 1 administrator, each inserted where absent\n`,
  );
  return 0;
}

// Run as a command (tsx), never when a spec imports `seed`. tsx compiles this file as CommonJS, so
// neither top-level await nor `import.meta` is available.
if (basename(process.argv[1] ?? '') === 'seed.ts') {
  void main().then((code) => {
    process.exitCode = code;
  });
}
