-- T129 of specs/003-booking/tasks.md (B-MK; SRS DEC-111, FR-PROFILE-4 and FR-PROFILE-9 as amended;
-- the owner's «موافق» of 2026-11-29 on (a) of B-MK's conflict check, Q-1, Q-7, Q-8, Q-11; ERD
-- changelog rows 82 to 84, §15 rules 85 to 87, rule 19 as amended). The enum values, the enums, the
-- table, the columns, their indexes and foreign keys as `prisma migrate diff` would write them, then
-- by hand what the schema language cannot say: the checks, the revoked privileges and the two
-- overlap exclusions re-created.
--
-- What it lands: `makeup_times`, a teacher's weekly make-up-only times (a day, a local start, a
-- length, the zone at creation), never read by package booking and never referenced by
-- `slot_holds` or `enrollments` (Q-1 (a)), removed by `deleted_at` only; `sessions.makeup_time_id`,
-- the time a make-up was booked on, set only on a make-up (rule 86); `session_status` and
-- `session_event_kind` gain `makeup_withdrawn`, a make-up the teacher's dispute withdrew and its
-- event; `remedy_status` gains `held`, the remedy of that session until the ruling;
-- `session_remedies.placement` (every existing row `proposal`) and `fallback_reason` (NULL on every
-- existing row), the reason set only on a `proposal` row (rule 87); and both overlap exclusions of
-- rule 19 re-created under the same names with `makeup_withdrawn` freed beside the two cancelled
-- statuses and `postponed`.
--
-- WHY A COMMIT AFTER THE ENUM VALUES (`20261108120000_sessions_pass`'s precedent, as
-- `20261119095115_session_postponements`). PostgreSQL refuses a value added by `ALTER TYPE ... ADD
-- VALUE` in the transaction that added it (55P04), and the exclusions name `makeup_withdrawn`. The
-- values are committed first, each `IF NOT EXISTS`, so the script can run again unchanged if its
-- second part is ever refused.
--
-- Nothing that exists is refused: the table is new and empty; the two new `sessions` and
-- `session_remedies` columns are NULL (or the default `proposal`) on every row, so rules 86 and 87
-- hold on every row; the exclusions now count a subset of the rows they counted (one more status
-- freed), so no pair they admitted before is refused. Re-creating them rebuilds their two GiST
-- indexes under a lock on `sessions` for the migration's length.

-- AlterEnum
ALTER TYPE "remedy_status" ADD VALUE IF NOT EXISTS 'held';

-- AlterEnum
ALTER TYPE "session_status" ADD VALUE IF NOT EXISTS 'makeup_withdrawn';

-- AlterEnum
ALTER TYPE "session_event_kind" ADD VALUE IF NOT EXISTS 'makeup_withdrawn';

-- The values above are committed before any statement below uses them (see the header).
COMMIT;

-- CreateEnum
CREATE TYPE "remedy_placement" AS ENUM ('makeup_times', 'proposal');

-- CreateEnum
CREATE TYPE "remedy_fallback_reason" AS ENUM ('no_free_occurrence', 'too_few_times');

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "makeup_time_id" UUID;

-- AlterTable
ALTER TABLE "session_remedies" ADD COLUMN     "fallback_reason" "remedy_fallback_reason",
ADD COLUMN     "placement" "remedy_placement" NOT NULL DEFAULT 'proposal';

-- CreateTable
CREATE TABLE "makeup_times" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "teacher_user_id" UUID NOT NULL,
    "day_of_week" SMALLINT NOT NULL,
    "start_time_local" TIME(0) NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "timezone" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "makeup_times_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sessions_makeup_time_id_idx" ON "sessions"("makeup_time_id");

-- CreateIndex
CREATE INDEX "makeup_times_teacher_user_id_idx" ON "makeup_times"("teacher_user_id");

-- AddForeignKey
ALTER TABLE "makeup_times" ADD CONSTRAINT "makeup_times_teacher_user_id_fkey" FOREIGN KEY ("teacher_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_makeup_time_id_fkey" FOREIGN KEY ("makeup_time_id") REFERENCES "makeup_times"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: rule 85. A make-up time falls on a day 0 (Sunday) to 6 (Saturday) and lasts 30, 45
-- or 60 minutes, as a weekly slot (rule 37, `20261101083800_column_checks`).
ALTER TABLE "makeup_times" ADD CONSTRAINT "makeup_times_day_of_week_range_check"
    CHECK ("day_of_week" BETWEEN 0 AND 6);

ALTER TABLE "makeup_times" ADD CONSTRAINT "makeup_times_duration_allowed_check"
    CHECK ("duration_minutes" IN (30, 45, 60));

-- Rule 85: a make-up time a session was booked on stays as history, so the application role may
-- remove it only by `deleted_at` (rule 10's pattern for the tables with `deleted_at`).
REVOKE DELETE, TRUNCATE ON "makeup_times" FROM ijazah_app;

-- Hand-written: rule 86. A session names a make-up time only when it is a make-up.
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_makeup_time_check"
    CHECK ("makeup_time_id" IS NULL OR "makeup_for_session_id" IS NOT NULL);

-- Hand-written: rule 87. A fallback reason only on a remedy placed on the proposal.
ALTER TABLE "session_remedies" ADD CONSTRAINT "session_remedies_fallback_reason_check"
    CHECK ("fallback_reason" IS NULL OR "placement" = 'proposal');

-- Hand-written: rule 19 as amended. Both overlap exclusions (`20261119095115_session_postponements`)
-- re-created under their names, `makeup_withdrawn` freeing its time as the two cancelled statuses
-- and `postponed` do (SRS DEC-111; Q-8 (a)); otherwise unchanged.
ALTER TABLE "sessions" DROP CONSTRAINT "sessions_teacher_no_overlap";

ALTER TABLE "sessions" ADD CONSTRAINT "sessions_teacher_no_overlap" EXCLUDE USING gist (
    "teacher_user_id" WITH =,
    tstzrange("scheduled_start_at", "scheduled_end_at") WITH &&
) WHERE ("deleted_at" IS NULL AND "status" NOT IN ('cancelled_by_agreement', 'cancelled_by_admin', 'postponed', 'makeup_withdrawn'))
  DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "sessions" DROP CONSTRAINT "sessions_student_no_overlap";

ALTER TABLE "sessions" ADD CONSTRAINT "sessions_student_no_overlap" EXCLUDE USING gist (
    "student_user_id" WITH =,
    tstzrange("scheduled_start_at", "scheduled_end_at") WITH &&
) WHERE ("deleted_at" IS NULL AND "status" NOT IN ('cancelled_by_agreement', 'cancelled_by_admin', 'postponed', 'makeup_withdrawn'))
  DEFERRABLE INITIALLY IMMEDIATE;
