-- 002:T286 of specs/002-identity/tasks.md (the review of every limit, 2026-12-24, approved by the owner;
-- SRS DEC-200, §3.14; ERD §12 `settings`, changelog row 140): six defaults change.
--
-- Each row moves only where it still holds the old default, as `20261113120000_ban_restorable_and_kept_data`
-- did: a value an administrator chose is left alone, and a database never seeded gets its rows from the
-- seed. The rows' `updated_by_admin_id` and `updated_at` stay as they were.
UPDATE "settings" SET "value" = '15'::jsonb
 WHERE "key" = 'slot_hold_ttl_minutes' AND "value" = '10'::jsonb;
UPDATE "settings" SET "value" = '3'::jsonb
 WHERE "key" = 'programme_offer_quiet_days' AND "value" = '7'::jsonb;
UPDATE "settings" SET "value" = '24'::jsonb
 WHERE "key" = 'programme_pay_reminder_hours' AND "value" = '12'::jsonb;
UPDATE "settings" SET "value" = '[1440, 120, 15]'::jsonb
 WHERE "key" = 'reminder_offsets_minutes' AND "value" = '[1440, 15]'::jsonb;
UPDATE "settings" SET "value" = '2'::jsonb
 WHERE "key" = 'repeated_absence_flag_count' AND "value" = '5'::jsonb;
UPDATE "settings" SET "value" = '10'::jsonb
 WHERE "key" = 'exchange_rate_jump_percent' AND "value" = '20'::jsonb;
