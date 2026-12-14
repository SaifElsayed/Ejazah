-- 004:T090 and 004:T091 of specs/004-sessions/tasks.md (R3; the owner's fourth round of 2026-12-14,
-- B1 (a1) and B2 (a); ERD §5 `cancellation_requests` and `session_remedies`, changelog row 109).
--
-- B1 (a1): an administrator's two actions on a move request, each with its reason, audited.
--   WITHDRAWN: a pending request withdrawn by an administrator, its held time freed: status
--   `withdrawn` (a value added at the enum's end) with `withdrawn_at`, `withdrawn_by_admin_id` and
--   `withdraw_reason`, the three set together and exactly on a `withdrawn` row
--   (`cancellation_requests_withdrawn_check`).
--   RETURNED: a closed request given back to its sender's weekly count: `returned_at`,
--   `returned_by_admin_id`, `return_reason`, set together, never on a pending row
--   (`cancellation_requests_returned_check`); the week's count leaves a returned row out.
--   Each reason 1 to 500 characters, as a time request's (ERD §15 rule 98). Each administrator
--   column has its plain index (ERD §14) and its foreign key to `admin_users`, RESTRICT, written by
--   hand: the schema language would need back-relations on identity's `AdminUser` model.
--
-- B2 (a): a teacher's absence whose make-up finds no free make-up-only time at all, with the
--   placement at the package's end off, is recorded against the teacher: `remedy_fallback_reason`
--   gains `teacher_absent_none_free` (at its end), and rule 87 admits it on a remedy placed on the
--   make-up times, the one the offer writes before handing it to the administrator's case
--   (`no_free_makeup_time`, a compensation reason: text, no column change).
--
-- The new enum values are compared as text in the checks below, so nothing here uses them as enum
-- literals in the transaction that adds them.
--
-- STAMP. Written at 2026-12-14 15:00 UTC, after lane A's `20261214140000_teacher_tracks`.

ALTER TYPE "cancellation_request_status" ADD VALUE 'withdrawn';
ALTER TYPE "remedy_fallback_reason" ADD VALUE 'teacher_absent_none_free';

ALTER TABLE "cancellation_requests" ADD COLUMN "withdrawn_at" TIMESTAMPTZ(6),
ADD COLUMN "withdrawn_by_admin_id" UUID,
ADD COLUMN "withdraw_reason" TEXT,
ADD COLUMN "returned_at" TIMESTAMPTZ(6),
ADD COLUMN "returned_by_admin_id" UUID,
ADD COLUMN "return_reason" TEXT;

-- CreateIndex
CREATE INDEX "cancellation_requests_withdrawn_by_admin_id_idx" ON "cancellation_requests"("withdrawn_by_admin_id");

-- CreateIndex
CREATE INDEX "cancellation_requests_returned_by_admin_id_idx" ON "cancellation_requests"("returned_by_admin_id");

ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_withdrawn_by_admin_id_fkey"
    FOREIGN KEY ("withdrawn_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_returned_by_admin_id_fkey"
    FOREIGN KEY ("returned_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_withdrawn_check"
    CHECK (
      num_nulls("withdrawn_at", "withdrawn_by_admin_id", "withdraw_reason") IN (0, 3)
      AND ("withdrawn_at" IS NOT NULL) = ("status"::text = 'withdrawn')
      AND ("withdraw_reason" IS NULL OR char_length(btrim("withdraw_reason")) BETWEEN 1 AND 500)
    );

ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_returned_check"
    CHECK (
      num_nulls("returned_at", "returned_by_admin_id", "return_reason") IN (0, 3)
      AND ("returned_at" IS NULL OR "status"::text <> 'pending')
      AND ("return_reason" IS NULL OR char_length(btrim("return_reason")) BETWEEN 1 AND 500)
    );

-- Rule 87 as amended (B2 (a)).
ALTER TABLE "session_remedies" DROP CONSTRAINT "session_remedies_fallback_reason_check";
ALTER TABLE "session_remedies" ADD CONSTRAINT "session_remedies_fallback_reason_check"
    CHECK (
      "fallback_reason" IS NULL
      OR "placement" = 'proposal'
      OR "fallback_reason"::text = 'teacher_absent_none_free'
    );
