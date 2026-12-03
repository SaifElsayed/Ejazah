-- T042 of specs/006-programme/tasks.md (B-MW, lane e2; the owner's «Approve all» of 2026-12-03,
-- typed in B-MW's implementing session, owner-decisions §H 58 and §H 59; SRS DEC-121, DEC-124,
-- DEC-125; ERD changelog row 99, §15 rules 103 and 104, rules 100 and 102 amended). The batch's one
-- migration, four parts. The columns as `prisma migrate diff` writes them, then by hand the checks the
-- schema language cannot say.
--
-- What it lands:
--   1. `enrollment_slots.leaves_at`: the student's next-month removal and his kept-times choice under
--      a lowered cap (Q-e2-1 (a)); the time stays current until the month ends and the renewal does
--      not carry it.
--   2. `enrollment_time_requests.close_cause` (new enum `time_request_close_cause`), written at every
--      close from now on and agreeing with `state` (rule 103).
--   3. `enrollment_event_kind` gains `times_cut_at_renewal`, and `enrollment_events.slot_id` the cut
--      time, set exactly on that kind (rule 104).
--   4. The student's count preference dropped (§H 58): `slot_holds.preferred_session_count` and
--      `programmes.preferred_session_count`, their checks re-created on the length alone.
--
-- NO ROW IS DELETED. The new columns are NULL on every existing row; the dropped counts were
-- information only, never read by a rule (a recitation offer is 4 × N, an ijazah one the teacher's).
--
-- WHY A COMMIT AFTER THE ENUM VALUE (`20261130235000_free_assessment_and_recitation_programme`'s
-- way): rule 104 names `times_cut_at_renewal`, which PostgreSQL refuses in the transaction that
-- added it (55P04). The value is committed first, `IF NOT EXISTS`, so the script runs again unchanged
-- if its second part is ever refused; the rest runs as one implicit transaction.

-- AlterEnum
ALTER TYPE "enrollment_event_kind" ADD VALUE IF NOT EXISTS 'times_cut_at_renewal';

-- The value above is committed before any statement below runs (see the header).
COMMIT;

-- CreateEnum
CREATE TYPE "time_request_close_cause" AS ENUM ('accepted', 'refused_by_receiver', 'withdrawn', 'expired', 'cancelled_by_admin', 'closed_enrollment_ended', 'closed_time_inactive', 'closed_renewal_off', 'closed_at_renewal');

-- Hand-written: rules 100 and 102 amended. The checks name the dropped column, so they go first and
-- come back on the length alone.
ALTER TABLE "slot_holds" DROP CONSTRAINT "slot_holds_preferences_check";
ALTER TABLE "programmes" DROP CONSTRAINT "programmes_preferences_check";

-- AlterTable
ALTER TABLE "slot_holds" DROP COLUMN "preferred_session_count";

-- AlterTable
ALTER TABLE "enrollment_events" ADD COLUMN     "slot_id" UUID;

-- AlterTable
ALTER TABLE "programmes" DROP COLUMN "preferred_session_count";

-- AlterTable
ALTER TABLE "enrollment_slots" ADD COLUMN     "leaves_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "enrollment_time_requests" ADD COLUMN     "close_cause" "time_request_close_cause";

-- CreateIndex
CREATE INDEX "enrollment_events_slot_id_idx" ON "enrollment_events"("slot_id");

-- AddForeignKey
ALTER TABLE "enrollment_events" ADD CONSTRAINT "enrollment_events_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "availability_slots"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Hand-written: rule 102 amended. The hold's preferred length only.
ALTER TABLE "slot_holds" ADD CONSTRAINT "slot_holds_preferences_check"
    CHECK ("preferred_duration_minutes" IS NULL OR "preferred_duration_minutes" IN (30, 45, 60));

-- Hand-written: rule 100 amended. The programme's preferred length only.
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_preferences_check"
    CHECK ("preferred_duration_minutes" IS NULL OR "preferred_duration_minutes" IN (30, 45, 60));

-- Hand-written: rule 103. Each close's cause agrees with its state; NULL on the rows closed before.
ALTER TABLE "enrollment_time_requests" ADD CONSTRAINT "enrollment_time_requests_close_cause_check"
    CHECK ("close_cause" IS NULL
        OR ("state", "close_cause") IN (
            ('accepted', 'accepted'),
            ('withdrawn', 'withdrawn'),
            ('expired', 'expired'),
            ('cancelled', 'cancelled_by_admin'),
            ('refused', 'refused_by_receiver'),
            ('refused', 'closed_enrollment_ended'),
            ('refused', 'closed_time_inactive'),
            ('refused', 'closed_renewal_off'),
            ('refused', 'closed_at_renewal')));

-- Hand-written: rule 104. The cut time set exactly on a cut at a renewal's opening.
ALTER TABLE "enrollment_events" ADD CONSTRAINT "enrollment_events_slot_check"
    CHECK (("kind" = 'times_cut_at_renewal') = ("slot_id" IS NOT NULL));
