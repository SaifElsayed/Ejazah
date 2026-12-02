-- T036 of specs/006-programme/tasks.md (B-MW, lane a; ADR 0028 D1–D3, D5; SRS DEC-121 to DEC-125;
-- ERD changelog rows 93 to 96, §15 rules 95 to 100; the owner's answers of 2026-12-02 on B-MW's
-- conflict check, `ejazah-tools\track2\b-mw\owner-decisions.md`). The enums, the tables, the columns,
-- their indexes and foreign keys as `prisma migrate diff` writes them, then by hand what the schema
-- language cannot say: the back-fills, the trigger that makes a hold inserted with no group its own
-- group, the per-student unique moved to the group's lead hold, the partial uniques, the checks and
-- the privileges.
--
-- What it lands: `enrollment_slots` (booking, the 56th table), one row per weekly time of an
-- enrollment, never two current times on one day (ADR 0028 D1); `enrollment_time_requests` (booking,
-- the 57th table), one row per request to swap a time or to add or swap one for the next month, one
-- open per enrollment (D3), with the enums `time_request_kind` and `time_request_state`;
-- `slot_holds.group_id`, the checkout's group, and the per-student active unique moved from every
-- hold to the group's lead hold, `id = group_id` (D2, superseding ADR 0010 D6's index); and on
-- `programmes` the student's preferred length and session count, information only (SRS DEC-121).
--
-- NO ROW IS DELETED. The new tables start with the back-fill only; every new column on an existing
-- table is NULL-able, or `group_id`, filled with the hold's own id before it is made NOT NULL.
--
-- THE BACK-FILLS. Every enrollment gets its one weekly time, `enrollments.slot_id`, at position 1,
-- with its slot's stored day (the column stays as the first time, the booking's); one already holding
-- a time is skipped, so the statement runs again unchanged. Every hold is its own group.
--
-- WHY A TRIGGER FOR THE GROUP. A column default cannot name the row's own id, and every writer of a
-- hold today (booking's placement, and the specs' fixtures) writes none: `slot_holds_own_group` sets
-- `group_id` to the row's `id` when an insert leaves it NULL, before the NOT NULL check, so a single
-- hold is its own group and a grouped one names its lead (T039 writes the followers).
--
-- No enum value is added to an existing enum, so no COMMIT is needed (55P04 cannot meet it).

-- CreateEnum
CREATE TYPE "time_request_kind" AS ENUM ('swap', 'next_add', 'next_swap');

-- CreateEnum
CREATE TYPE "time_request_state" AS ENUM ('open', 'accepted', 'refused', 'withdrawn', 'expired', 'cancelled');

-- AlterTable
ALTER TABLE "slot_holds" ADD COLUMN     "group_id" UUID;

-- Hand-written: the back-fill of the group (rule 96): every hold its own group.
UPDATE "slot_holds"
   SET "group_id" = "id"
 WHERE "group_id" IS NULL;

-- AlterTable: NOT NULL once every row holds it.
ALTER TABLE "slot_holds" ALTER COLUMN "group_id" SET NOT NULL;

-- AlterTable
ALTER TABLE "programmes" ADD COLUMN     "preferred_duration_minutes" SMALLINT,
ADD COLUMN     "preferred_session_count" SMALLINT;

-- CreateTable
CREATE TABLE "enrollment_slots" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "enrollment_id" UUID NOT NULL,
    "slot_id" UUID NOT NULL,
    "day_of_week" SMALLINT NOT NULL,
    "position" SMALLINT NOT NULL,
    "replaced_at" TIMESTAMPTZ(6),
    "held_until_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "enrollment_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrollment_time_requests" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "enrollment_id" UUID NOT NULL,
    "sent_by" "role" NOT NULL,
    "kind" "time_request_kind" NOT NULL,
    "replaced_enrollment_slot_id" UUID,
    "proposed_slot_id" UUID NOT NULL,
    "state" "time_request_state" NOT NULL,
    "answer_due_at" TIMESTAMPTZ(6),
    "paused_at" TIMESTAMPTZ(6),
    "is_counted" BOOLEAN NOT NULL DEFAULT true,
    "closed_at" TIMESTAMPTZ(6),
    "returned_at" TIMESTAMPTZ(6),
    "returned_by_admin_id" UUID,
    "return_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "enrollment_time_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "enrollment_slots_enrollment_id_idx" ON "enrollment_slots"("enrollment_id");

-- CreateIndex
CREATE INDEX "enrollment_slots_slot_id_idx" ON "enrollment_slots"("slot_id");

-- CreateIndex
CREATE INDEX "enrollment_time_requests_enrollment_id_idx" ON "enrollment_time_requests"("enrollment_id");

-- CreateIndex
CREATE INDEX "enrollment_time_requests_replaced_enrollment_slot_id_idx" ON "enrollment_time_requests"("replaced_enrollment_slot_id");

-- CreateIndex
CREATE INDEX "enrollment_time_requests_proposed_slot_id_idx" ON "enrollment_time_requests"("proposed_slot_id");

-- CreateIndex
CREATE INDEX "enrollment_time_requests_returned_by_admin_id_idx" ON "enrollment_time_requests"("returned_by_admin_id");

-- CreateIndex
CREATE INDEX "slot_holds_group_id_idx" ON "slot_holds"("group_id");

-- AddForeignKey
ALTER TABLE "slot_holds" ADD CONSTRAINT "slot_holds_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "slot_holds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_slots" ADD CONSTRAINT "enrollment_slots_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_slots" ADD CONSTRAINT "enrollment_slots_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "availability_slots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_time_requests" ADD CONSTRAINT "enrollment_time_requests_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_time_requests" ADD CONSTRAINT "enrollment_time_requests_replaced_enrollment_slot_id_fkey" FOREIGN KEY ("replaced_enrollment_slot_id") REFERENCES "enrollment_slots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_time_requests" ADD CONSTRAINT "enrollment_time_requests_proposed_slot_id_fkey" FOREIGN KEY ("proposed_slot_id") REFERENCES "availability_slots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_time_requests" ADD CONSTRAINT "enrollment_time_requests_returned_by_admin_id_fkey" FOREIGN KEY ("returned_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: rule 96. A hold inserted with no group is its own group (see the header). A BEFORE
-- trigger runs after the column defaults, so the row's `id` is already set, and before the NOT NULL
-- check.
CREATE FUNCTION "slot_holds_own_group"() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW."group_id" := COALESCE(NEW."group_id", NEW."id");
    RETURN NEW;
END $$;

CREATE TRIGGER "slot_holds_own_group"
    BEFORE INSERT ON "slot_holds"
    FOR EACH ROW EXECUTE FUNCTION "slot_holds_own_group"();

-- Hand-written: rule 96 (ADR 0028 D2, superseding ADR 0010 D6's index, rule 18). One active group per
-- student: the unique counts the lead hold only, so a group of N holds is one checkout, as one hold
-- was. Re-created under its name, so `isUniqueViolation(error, 'slot_holds_student_user_id_active_key')`
-- keeps naming it (`20261007000200_partial_unique_indexes`). The per-slot unique (rule 17) is unchanged.
DROP INDEX "slot_holds_student_user_id_active_key";

CREATE UNIQUE INDEX "slot_holds_student_user_id_active_key" ON "slot_holds" ("student_user_id")
    WHERE "released_at" IS NULL AND "id" = "group_id";

-- Hand-written: the back-fill of the weekly times (rule 95; ADR 0028 D1): every enrollment's slot at
-- position 1 with the slot's stored day; an enrollment already holding a time is skipped.
INSERT INTO "enrollment_slots" ("enrollment_id", "slot_id", "day_of_week", "position", "updated_at")
SELECT "e"."id", "e"."slot_id", "s"."day_of_week", 1, now()
  FROM "enrollments" AS "e"
  JOIN "availability_slots" AS "s" ON "s"."id" = "e"."slot_id"
 WHERE NOT EXISTS (SELECT 1 FROM "enrollment_slots" AS "t" WHERE "t"."enrollment_id" = "e"."id");

-- Hand-written: rule 95. Never two current times of one enrollment on one day, read as the slot's
-- stored day (the teacher's zone, ADR 0028 D1, D5); a replaced time frees its day.
CREATE UNIQUE INDEX "enrollment_slots_one_per_day_key" ON "enrollment_slots" ("enrollment_id", "day_of_week")
    WHERE "replaced_at" IS NULL;

-- Rule 95: the day as a slot's (0 = Sunday), and the position the student sees, one to seven.
ALTER TABLE "enrollment_slots" ADD CONSTRAINT "enrollment_slots_day_check"
    CHECK ("day_of_week" BETWEEN 0 AND 6);

ALTER TABLE "enrollment_slots" ADD CONSTRAINT "enrollment_slots_position_check"
    CHECK ("position" BETWEEN 1 AND 7);

-- Rule 95 (ADR 0028 D1; the owner's Q-a1 (a), 2026-12-02): a time left by an accepted swap stays
-- held until the last session still on it ends; the instant is set only on a replaced row.
ALTER TABLE "enrollment_slots" ADD CONSTRAINT "enrollment_slots_held_until_check"
    CHECK ("held_until_at" IS NULL OR "replaced_at" IS NOT NULL);

-- Rule 95: a weekly time ends with its enrollment, which is never removed, and a replaced one keeps
-- its row (`20261129105931_makeup_times`' REVOKE DELETE, TRUNCATE, rule 85).
REVOKE DELETE, TRUNCATE ON "enrollment_slots" FROM ijazah_app;

-- Hand-written: rule 97. One open time request per enrollment, swap and next month together: two
-- sends at once leave one, the other refused (rule 79's partial unique is the precedent).
CREATE UNIQUE INDEX "enrollment_time_requests_one_open_key" ON "enrollment_time_requests" ("enrollment_id")
    WHERE "state" = 'open';

-- Rule 98: a swap and a next-month swap name the time they replace; a next-month add names none.
ALTER TABLE "enrollment_time_requests" ADD CONSTRAINT "enrollment_time_requests_replaced_check"
    CHECK (("kind" IN ('swap', 'next_swap')) = ("replaced_enrollment_slot_id" IS NOT NULL));

-- Rule 98: the close's instant is set exactly once the request is no longer open.
ALTER TABLE "enrollment_time_requests" ADD CONSTRAINT "enrollment_time_requests_closed_check"
    CHECK (("state" = 'open') = ("closed_at" IS NULL));

-- Rule 98: an administrator's return sets its instant, its administrator and its reason together,
-- the reason not blank and at most 500 characters (rule 65's bounds).
ALTER TABLE "enrollment_time_requests" ADD CONSTRAINT "enrollment_time_requests_return_check"
    CHECK (num_nulls("returned_at", "returned_by_admin_id", "return_reason") IN (0, 3)
        AND ("return_reason" IS NULL
            OR (length(btrim("return_reason")) > 0 AND char_length("return_reason") <= 500)));

-- Rule 99: a request is the record of each party's count (derived from the rows, R-DB-4) and of the
-- administrator's decisions on it; the application role may not remove it.
REVOKE DELETE, TRUNCATE ON "enrollment_time_requests" FROM ijazah_app;

-- Hand-written: rule 100. The student's preferences, information only: a length the offer may take,
-- and a count of at least one.
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_preferences_check"
    CHECK (("preferred_duration_minutes" IS NULL OR "preferred_duration_minutes" IN (30, 45, 60))
        AND ("preferred_session_count" IS NULL OR "preferred_session_count" >= 1));
