// 002:T220 (the owner's decision 20 of 2026-12-16; the panel review's «Settings»): «متى يسري», when a
// change of each setting applies, one entry a registry key (`tests/admin-i18n/settings-labels.spec.ts`
// fails on a key with none, and on an entry with no key). Every setting is read from the database at
// each use, so «now» is the rule; the note says what it reaches. `newBuild`: the number also stands in
// the app's own text, which a release changes. `textFirst`: a published text states it, changed first.
// The words are `admin.settings.applies.<when>` and `admin.settings.applies.notes.<note>`.

/** When a saved value applies. */
export type AppliesWhen = 'now' | 'newBuild' | 'textFirst';

/** What it reaches, or what to do first. */
export type AppliesNote =
  | 'newOnly'
  | 'running'
  | 'settled'
  | 'minute'
  | 'nextOpen'
  | 'nextRun'
  | 'terms'
  | 'invites'
  | 'average'
  | 'minAppBuild';

export interface Applies {
  readonly when: AppliesWhen;
  readonly note?: AppliesNote;
}

const entries = (applies: Applies, keys: readonly string[]): Record<string, Applies> =>
  Object.fromEntries(keys.map((key) => [key, applies]));

export const APPLIES: Readonly<Record<string, Applies>> = {
  ...entries({ when: 'now', note: 'settled' }, [
    'attendance_threshold_pct',
    'join_window_minutes',
    'minimum_connection_seconds',
    'early_join_lead_minutes',
    'session_evaluation_delay_minutes',
  ]),
  ...entries({ when: 'now', note: 'newOnly' }, [
    'slot_hold_ttl_minutes',
    'slot_hold_grace_minutes',
    'idempotency_key_ttl_hours',
    'programme_enabled',
    'recitation_programme_enabled',
    'book_again_enabled',
    'ijazah_book_again_enabled',
    'offer_stretch_enabled',
    'makeup_end_placement_enabled',
    'makeup_choice_window_days',
    'makeup_counter_answer_hours',
    // A room already made keeps its own.
    'video_empty_timeout_seconds',
    'video_departure_timeout_seconds',
    'first_session_lead_hours',
    'otp_code_ttl_minutes',
    'onboarding_token_ttl_minutes',
    'provider_nonce_ttl_minutes',
    'session_access_ttl_minutes',
    'session_refresh_ttl_days',
    'document_link_ttl_seconds',
    'admin_lockout_minutes',
    'admin_session_max_hours',
    'admin_recovery_code_count',
    'live_channel_max_connections_per_user',
    'teacher_share_percent',
    'assessment_teacher_share_percent',
    'ijazah_half_release_percent',
    'assessment_price_usd_cents',
    'recitation_assessment_price_usd_cents',
    'assessment_duration_minutes',
    'recitation_assessment_duration_minutes',
    'instalment_base_piasters',
    'instalment_fee_factor_egypt',
    'instalment_fee_factor_abroad',
    // An extension given later takes the new value.
    'programme_pay_rest_hours',
    'renewal_pay_days',
    'weekly_times_cap_recitation',
    'weekly_times_cap_ijazah',
    'time_request_answer_hours',
    'time_swap_start_hours',
  ]),
  ...entries({ when: 'now', note: 'running' }, [
    'dispute_window_hours',
    'slot_release_buffer_weeks',
    'reminder_offsets_minutes',
    'terms_notice_days',
    'enrollment_restore_window_days',
    'ban_restore_window_days',
    'room_close_grace_minutes',
    'room_close_retry_minutes',
    'move_request_notice_hours',
    'admin_session_idle_minutes',
    'programme_offer_hours',
    'programme_stop_request_days',
    'programme_renew_early_days',
    'programme_charge_retry_days',
    'programme_charge_inquiry_tries',
    'programme_pay_reminder_hours',
    'renewal_late_open_days',
    'free_assessment_count_recitation',
    'free_assessment_every_days_recitation',
    'free_assessment_daily_cap_recitation',
    'free_assessment_count_ijazah',
    'free_assessment_every_days_ijazah',
    'free_assessment_daily_cap_ijazah',
    'assessment_reschedule_days',
    'assessment_not_held_claim_hours',
    'assessment_not_held_answer_hours',
    'assessment_no_time_cancel_days',
    'time_request_count',
    'time_request_wait_days',
    'time_request_grace_minutes',
    'next_month_cutoff_hours',
    'next_month_section_days',
  ]),
  // The app reads these when it opens; the server refuses at once.
  ...entries({ when: 'now', note: 'nextOpen' }, [
    'checkout_confirmation_timeout_seconds',
    'checkout_processing_poll_seconds',
    'checkout_confirming_poll_seconds',
    'checkout_confirming_poll_window_minutes',
    'chat_attachments_enabled',
    'chat_block_enabled',
    'notification_centre_enabled',
    'move_request_enabled',
    'postponement_enabled',
    'multiple_weekly_times_enabled',
    'time_change_add_enabled',
    'time_change_swap_enabled',
    'time_change_remove_enabled',
    'room_end_warning_minutes',
    'upload_max_bytes',
  ]),
  ...entries({ when: 'now', note: 'nextRun' }, [
    'terms_notice_mail_enabled',
    'terms_notice_mail_daily_cap',
    'otp_purge_after_hours',
    'session_purge_after_days',
    'push_token_stale_days',
    'document_unreferenced_purge_after_hours',
    'identity_document_retention_days',
    'exchange_rate_stale_hours',
    'exchange_rate_jump_percent',
    'notification_requeue_after_minutes',
    'notification_requeue_max_age_minutes',
  ]),
  ...entries({ when: 'now' }, [
    'makeup_times_minimum',
    'makeup_time_horizon_days',
    'makeup_past_horizon_days',
    'makeup_fallback_lookback_days',
    'cancellation_requests_recent_days',
    'repeated_absence_flag_count',
    'postponement_notice_hours',
    'postponement_interval_weeks',
    'move_request_earliest_lead_hours',
    'move_requests_per_week',
    'otp_max_attempts',
    'otp_resend_wait_seconds',
    'otp_lockout_minutes',
    'teacher_ijazahs_max',
    'document_unreferenced_max_per_user',
    'session_refresh_grace_seconds',
    'admin_lockout_attempts',
    'admin_home_latest_actions',
    'admin_list_page_size',
    'discovery_page_size',
    'chat_page_size',
    'rate_limit_absence_complaint',
    'rate_limit_address_admin_authentication',
    'rate_limit_address_authentication',
    'rate_limit_address_one_time_code',
    'rate_limit_admin_authentication',
    'rate_limit_admin_authentication_budget',
    'rate_limit_admin_user_delete',
    'rate_limit_assessment_not_held',
    'rate_limit_authentication_budget',
    'rate_limit_ban_lift',
    'rate_limit_chat_message',
    'rate_limit_dispute_revision',
    'rate_limit_encryption_failure',
    'rate_limit_enrollment_end',
    'rate_limit_enrollment_restore',
    'rate_limit_failed_one_time_code',
    'rate_limit_free_offer_switch',
    'rate_limit_gender_decision',
    'rate_limit_gender_flag',
    'rate_limit_ijazah_decision',
    'rate_limit_ijazah_request',
    'rate_limit_kept_data_erase_date',
    'rate_limit_kept_data_erase_now',
    'rate_limit_kept_document_link',
    'rate_limit_live_channel',
    'rate_limit_manual_compensation_case',
    'rate_limit_one_time_code',
    'rate_limit_one_time_code_budget',
    'rate_limit_outcome_correction',
    'rate_limit_payment_initiation',
    'rate_limit_payout_mark',
    'rate_limit_pricing_action',
    'rate_limit_provider_nonce',
    'rate_limit_provider_nonce_budget',
    'rate_limit_public_page',
    'rate_limit_search',
    'rate_limit_settings_update',
    'rate_limit_slot_release',
    'rate_limit_time_request',
    'rate_limit_time_request_admin',
    'rate_limit_token_refresh',
    'rate_limit_upload',
    'rate_limit_user_report',
    'rate_limit_authentication',
  ]),
  // The limiter holds it up to 60 s (`apps/api/src/platform/guards/rate-limit.guard.ts`).
  rate_limit_signed_in_default: { when: 'now', note: 'minute' },
  // Every open link's term is read at its press.
  admin_invite_ttl_hours: { when: 'now', note: 'invites' },
  min_app_build: { when: 'now', note: 'minAppBuild' },
  // Until the app's batch B reads `minTeachers` from the answer.
  price_average_min_teachers: { when: 'newBuild', note: 'average' },
  chat_retention_days: { when: 'textFirst', note: 'running' },
  account_deletion_grace_days: { when: 'textFirst', note: 'running' },
  terms_version: { when: 'textFirst', note: 'terms' },
};
