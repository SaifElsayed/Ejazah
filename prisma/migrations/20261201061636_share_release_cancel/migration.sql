-- 006:T032 of specs/006-programme/tasks.md (B-FA; SRS DEC-120, FR-762; the owner's «ب» on DEC-119's
-- excuse and his (b) on a mistaken one, 2026-12-01; the review session's DDL; ERD changelog row 91,
-- §15 rules 62 as amended and 94). An unmarked excused release may be cancelled, with a reason, the
-- row kept; one live (not cancelled) excused release per enrollment.

-- The cancel's three columns, NULL on every existing row.
ALTER TABLE "teacher_share_releases"
  ADD COLUMN "cancelled_at" TIMESTAMPTZ(6),
  ADD COLUMN "cancelled_by_admin_id" UUID,
  ADD COLUMN "cancel_reason" TEXT;

-- The canceller as the marker is (`20261118153422_teacher_share_releases`, the marker's foreign key:
-- ON DELETE RESTRICT ON UPDATE CASCADE), with its plain index.
CREATE INDEX "teacher_share_releases_cancelled_by_admin_id_idx"
  ON "teacher_share_releases"("cancelled_by_admin_id");
ALTER TABLE "teacher_share_releases"
  ADD CONSTRAINT "teacher_share_releases_cancelled_by_admin_id_fkey"
  FOREIGN KEY ("cancelled_by_admin_id") REFERENCES "admin_users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: rule 94. The three set together; a reason of 1 to 500 characters; a cancel only on
-- an excused release, never on a marked one.
ALTER TABLE "teacher_share_releases" ADD CONSTRAINT "teacher_share_releases_cancel_check" CHECK (
  (("cancelled_at" IS NULL) = ("cancelled_by_admin_id" IS NULL))
  AND (("cancelled_at" IS NULL) = ("cancel_reason" IS NULL))
  AND ("cancelled_at" IS NULL OR ("milestone" = 'dropout_excused' AND "marked_at" IS NULL))
  AND ("cancel_reason" IS NULL OR char_length("cancel_reason") BETWEEN 1 AND 500)
);

-- Hand-written: rule 62 as amended. The unique, an index since `20261118153422` (CREATE UNIQUE
-- INDEX), holds every milestone but `dropout_excused`, as before.
DROP INDEX "teacher_share_releases_enrollment_id_milestone_key";
CREATE UNIQUE INDEX "teacher_share_releases_enrollment_id_milestone_key"
  ON "teacher_share_releases" ("enrollment_id", "milestone")
  WHERE "milestone" <> 'dropout_excused';

-- Hand-written: rule 94. One live excused release per enrollment.
CREATE UNIQUE INDEX "teacher_share_releases_dropout_excused_live_key"
  ON "teacher_share_releases" ("enrollment_id")
  WHERE "milestone" = 'dropout_excused' AND "cancelled_at" IS NULL;
