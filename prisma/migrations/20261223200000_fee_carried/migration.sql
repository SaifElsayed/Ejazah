-- 006:T080 of specs/006-programme/tasks.md (the owner's words of 2026-12-23, «انا مقلتش عليه ان الخصم
-- يتشال»; SRS DEC-186; ERD §5 `programmes`, §15 rule 130, changelog row 136): the assessment's fee stays
-- the student's when they come back.
--
-- `programmes.fee_from_enrollment_id`: on a package booked again with no assessment, the earlier
-- programme of the same pair and track whose paid assessment's fee is taken off this one's offer. NULL
-- where there is none, and on every existing row: no default, no row rewritten, so the API before this
-- change keeps running on the new schema.

-- AlterTable
ALTER TABLE "programmes" ADD COLUMN     "fee_from_enrollment_id" UUID;

-- AddForeignKey
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_fee_from_enrollment_id_fkey" FOREIGN KEY ("fee_from_enrollment_id") REFERENCES "programmes"("enrollment_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "programmes_fee_from_enrollment_id_idx" ON "programmes"("fee_from_enrollment_id");

-- Hand-written: rule 130. Only a programme with no assessment of its own carries a fee, never its own.
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_fee_from_check"
    CHECK ("fee_from_enrollment_id" IS NULL
        OR ("assessment_kind" = 'none' AND "fee_from_enrollment_id" <> "enrollment_id"));

-- Hand-written: rule 130. A fee is deducted once: at most one programme that is open or was paid carries
-- it; one closed before any payment leaves it to the next. Paid is its plan, written with its payment: a
-- recitation programme counts no months.
CREATE UNIQUE INDEX "programmes_fee_from_once_key" ON "programmes"("fee_from_enrollment_id")
    WHERE "fee_from_enrollment_id" IS NOT NULL AND ("state" <> 'closed' OR "payment_plan" IS NOT NULL);
