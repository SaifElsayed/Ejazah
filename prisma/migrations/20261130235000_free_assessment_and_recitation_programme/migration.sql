-- T024 of specs/006-programme/tasks.md (B-FA; SRS DEC-115 to DEC-118; ERD changelog rows 86 to 90,
-- §15 rules 88 to 93; the owner's answers of 2026-12-01 on B-FA's conflict check, §2.1). The enum
-- values, the enums, the table, the columns, their indexes and foreign keys as `prisma migrate diff`
-- writes them, then by hand what the schema language cannot say: the checks, the partial unique of
-- one open offer per track, the privileges, and `packages_programme_shape_check` re-created.
--
-- What it lands: `cancellation_reason` + `assessment_not_suitable` (the student's «no suitable time»
-- after the teacher postponed the assessment); the enums `assessment_kind`, `free_offer_end_reason`,
-- `free_offer_period_mode`, `free_return_reason` and `not_held_answer`; the table
-- `free_assessment_offers` (booking), one row per turn-on of a track's free assessment, its period
-- chosen at the turn-on; on `programmes` how the assessment was taken, the free offer it was taken
-- on, a free assessment given back, the postponement once per party, the «did not happen» claim and
-- its answer, the three rates every later order reads, and the track copied from the enrollment
-- (ADR 0027) so a recitation programme is held to `in_full` with no month count;
-- `packages.renewal_enabled`, the teacher's renewal switch; and the programme package's shape on
-- both tracks.
--
-- WHY A COMMIT AFTER THE ENUM VALUE (`20261108120000_sessions_pass`'s and
-- `20261122110318_ijazah_programme`'s precedent). PostgreSQL refuses a value added by `ALTER TYPE ...
-- ADD VALUE` in the transaction that added it (55P04). Nothing below names it, but the value is
-- committed first, `IF NOT EXISTS`, so the script runs again unchanged if its second part is ever
-- refused; the rest runs as one implicit transaction.
--
-- NO ROW IS DELETED. Every new column but the rates and the track is added NULL or with its default,
-- which every check admits: an existing programme is `paid`, with no offer, no return, no
-- postponement and no claim; an existing package's renewal switch is off. The shape check now
-- admits more rows than before (the track clause is dropped). The new table is empty.
--
-- THE RATES AND THE TRACK ARE BACK-FILLED, THEN MADE NOT NULL (the owner's Q-d1 and Q-d2 (b) of
-- 2026-12-01). The track is the enrollment's `snapshot_track`. The rates come only from the
-- programme's first assessment order the confirm step processed (`kind = 'assessment'`,
-- `confirmed_at` set, the least id: R-511's own source, `checkout.repository.ts`'
-- `assessmentOrderOf`): its `teacher_share_rate_percent` as both the package share and the
-- assessment's (DEC-94 released the assessment at the order's rate), its `half_release_rate_percent`
-- as the half. Nothing is defaulted: a programme with no such order, or an ijazah-track one whose
-- order has no half, stops the migration with the count (the guard below), its second part rolled
-- back. On a database of test leftovers the owner's answer is to recreate it empty first.

-- AlterEnum
ALTER TYPE "cancellation_reason" ADD VALUE IF NOT EXISTS 'assessment_not_suitable';

-- The value above is committed before any statement below runs (see the header).
COMMIT;

-- CreateEnum
CREATE TYPE "assessment_kind" AS ENUM ('paid', 'free', 'none');

-- CreateEnum
CREATE TYPE "free_offer_end_reason" AS ENUM ('admin', 'end_date');

-- CreateEnum
CREATE TYPE "free_offer_period_mode" AS ENUM ('same_day_for_all', 'days_from_signup', 'none');

-- CreateEnum
CREATE TYPE "free_return_reason" AS ENUM ('teacher_cancelled', 'admin_cancelled', 'teacher_absent', 'teacher_postponed_no_time');

-- CreateEnum
CREATE TYPE "not_held_answer" AS ENUM ('agreed', 'refused');

-- AlterTable
ALTER TABLE "packages" ADD COLUMN     "renewal_enabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "programmes" ADD COLUMN     "assessment_kind" "assessment_kind" NOT NULL DEFAULT 'paid',
ADD COLUMN     "free_offer_id" UUID,
ADD COLUMN     "free_return_reason" "free_return_reason",
ADD COLUMN     "free_returned_at" TIMESTAMPTZ(6),
ADD COLUMN     "not_held_at" TIMESTAMPTZ(6),
ADD COLUMN     "not_held_by" "role",
ADD COLUMN     "not_held_reason" TEXT,
ADD COLUMN     "not_held_session_id" UUID,
ADD COLUMN     "student_postponed_at" TIMESTAMPTZ(6),
ADD COLUMN     "teacher_postponed_at" TIMESTAMPTZ(6),
ADD COLUMN     "not_held_answer" "not_held_answer",
ADD COLUMN     "not_held_answered_at" TIMESTAMPTZ(6),
ADD COLUMN     "teacher_share_percent" SMALLINT,
ADD COLUMN     "assessment_teacher_percent" SMALLINT,
ADD COLUMN     "half_release_percent" SMALLINT,
ADD COLUMN     "track" "package_track";

-- Hand-written: the back-fill of the track (rule 92, ADR 0027): the enrollment's own.
UPDATE "programmes" AS "p"
   SET "track" = "e"."snapshot_track"
  FROM "enrollments" AS "e"
 WHERE "e"."id" = "p"."enrollment_id";

-- Hand-written: the guard of the rates' back-fill (rule 90; Q-d1). Every programme must have a
-- processed assessment order carrying its share, and an ijazah-track one its half; otherwise the
-- migration stops here with the count and nothing below runs.
DO $$
DECLARE
    "unsourced" integer;
BEGIN
    SELECT count(*) INTO "unsourced"
      FROM "programmes" AS "p"
      LEFT JOIN LATERAL (
          SELECT "o"."teacher_share_rate_percent", "o"."half_release_rate_percent"
            FROM "payments" AS "o"
           WHERE "o"."enrollment_id" = "p"."enrollment_id"
             AND "o"."kind" = 'assessment'
             AND "o"."confirmed_at" IS NOT NULL
           ORDER BY "o"."id"
           LIMIT 1) AS "first" ON true
     WHERE "first"."teacher_share_rate_percent" IS NULL
        OR ("p"."track" = 'ijazah_track' AND "first"."half_release_rate_percent" IS NULL);
    IF "unsourced" > 0 THEN
        RAISE EXCEPTION 'T024: % programme(s) have no processed assessment order carrying its rates; no rate is defaulted (Q-d1)', "unsourced";
    END IF;
END $$;

-- Hand-written: the back-fill of the rates (rule 90; Q-d1): from the first processed assessment order.
UPDATE "programmes" AS "p"
   SET "teacher_share_percent" = "first"."teacher_share_rate_percent",
       "assessment_teacher_percent" = "first"."teacher_share_rate_percent",
       "half_release_percent" = "first"."half_release_rate_percent"
  FROM (SELECT DISTINCT ON ("o"."enrollment_id")
               "o"."enrollment_id", "o"."teacher_share_rate_percent", "o"."half_release_rate_percent"
          FROM "payments" AS "o"
         WHERE "o"."kind" = 'assessment' AND "o"."confirmed_at" IS NOT NULL
         ORDER BY "o"."enrollment_id", "o"."id") AS "first"
 WHERE "first"."enrollment_id" = "p"."enrollment_id";

-- AlterTable: NOT NULL once every row holds them.
ALTER TABLE "programmes" ALTER COLUMN "teacher_share_percent" SET NOT NULL,
ALTER COLUMN "assessment_teacher_percent" SET NOT NULL,
ALTER COLUMN "track" SET NOT NULL;

-- CreateTable
CREATE TABLE "free_assessment_offers" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "track" "package_track" NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL,
    "started_by" UUID NOT NULL,
    "ends_at" TIMESTAMPTZ(6),
    "ended_at" TIMESTAMPTZ(6),
    "ended_by" UUID,
    "end_reason" "free_offer_end_reason",
    "period_mode" "free_offer_period_mode" NOT NULL,
    "period_days" SMALLINT,
    "started_with" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "free_assessment_offers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "free_assessment_offers_started_by_idx" ON "free_assessment_offers"("started_by");

-- CreateIndex
CREATE INDEX "free_assessment_offers_ended_by_idx" ON "free_assessment_offers"("ended_by");

-- CreateIndex
CREATE UNIQUE INDEX "enrollments_id_snapshot_track_key" ON "enrollments"("id", "snapshot_track");

-- CreateIndex
CREATE INDEX "programmes_free_offer_id_idx" ON "programmes"("free_offer_id");

-- CreateIndex
CREATE INDEX "programmes_not_held_session_id_idx" ON "programmes"("not_held_session_id");

-- AddForeignKey
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_enrollment_id_track_fkey" FOREIGN KEY ("enrollment_id", "track") REFERENCES "enrollments"("id", "snapshot_track") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_free_offer_id_fkey" FOREIGN KEY ("free_offer_id") REFERENCES "free_assessment_offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_not_held_session_id_fkey" FOREIGN KEY ("not_held_session_id") REFERENCES "sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "free_assessment_offers" ADD CONSTRAINT "free_assessment_offers_started_by_fkey" FOREIGN KEY ("started_by") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "free_assessment_offers" ADD CONSTRAINT "free_assessment_offers_ended_by_fkey" FOREIGN KEY ("ended_by") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: rule 88. One open offer per track: two turn-ons at once leave one, the other refused
-- (the service answers `free_offer_open`; rule 79's partial unique is the precedent).
CREATE UNIQUE INDEX "free_assessment_offers_one_open_key" ON "free_assessment_offers"("track")
    WHERE "ended_at" IS NULL;

-- Rule 88: an end sets its instant and its reason together, and names the administrator exactly
-- when an administrator turned it off; the `end_date` end of the job names none.
ALTER TABLE "free_assessment_offers" ADD CONSTRAINT "free_assessment_offers_end_check"
    CHECK ((("ended_at" IS NULL) = ("end_reason" IS NULL))
        AND (("ended_by" IS NOT NULL) = ("end_reason" IS NOT DISTINCT FROM 'admin')));

-- Rule 88: an end date typed in the turn-on dialog lies after the turn-on.
ALTER TABLE "free_assessment_offers" ADD CONSTRAINT "free_assessment_offers_ends_at_check"
    CHECK ("ends_at" IS NULL OR "ends_at" > "started_at");

-- Rule 88 (the owner's Q-2 (c)): the period's days are NULL exactly when the offer has no period,
-- and otherwise 1 to 365.
ALTER TABLE "free_assessment_offers" ADD CONSTRAINT "free_assessment_offers_period_check"
    CHECK ((("period_days" IS NULL) = ("period_mode" = 'none'))
        AND ("period_days" IS NULL OR "period_days" BETWEEN 1 AND 365));

-- Rule 88: an offer is a record of what an administrator turned on, kept as the evidence of every
-- allowance counted on it. The application role may not remove it (`20261129105931_makeup_times`'
-- REVOKE DELETE, TRUNCATE, rule 85) nor rewrite it (`20261119095115_session_postponements`' REVOKE
-- UPDATE, rule 65); UPDATE is granted back on the end's three columns and `updated_at`, which the
-- client sets on every update (ERD §0), in `20261007000100_roles_and_privileges`' GRANT form, by
-- column.
REVOKE UPDATE, DELETE, TRUNCATE ON "free_assessment_offers" FROM ijazah_app;
GRANT UPDATE ("ended_at", "ended_by", "end_reason", "updated_at") ON "free_assessment_offers" TO ijazah_app;

-- Hand-written: rule 89. A programme names a free offer exactly when its assessment was free.
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_free_offer_check"
    CHECK (("assessment_kind" = 'free') = ("free_offer_id" IS NOT NULL));

-- Rule 89: a free assessment given back sets its instant and its reason together.
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_free_return_check"
    CHECK (("free_returned_at" IS NULL) = ("free_return_reason" IS NULL));

-- Hand-written: rule 91. The «did not happen» claim's party, instant, reason and session set
-- together, once per assessment (one set of columns); the reason not blank and at most 500
-- characters (rule 65's bounds).
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_not_held_claim_check"
    CHECK (num_nulls("not_held_by", "not_held_at", "not_held_reason", "not_held_session_id") IN (0, 4)
        AND ("not_held_reason" IS NULL
            OR (length(btrim("not_held_reason")) > 0 AND char_length("not_held_reason") <= 500)));

-- Hand-written: rule 91. The other party's answer and its instant set together, and only on a claim.
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_not_held_answer_check"
    CHECK ((("not_held_answer" IS NULL) = ("not_held_answered_at" IS NULL))
        AND ("not_held_answer" IS NULL OR "not_held_at" IS NOT NULL));

-- Hand-written: rule 90. Each rate a whole percent from 0 to 100; the half set exactly on an
-- ijazah-track programme (a recitation one releases its share at the package's end, DEC-116).
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_rates_check"
    CHECK ("teacher_share_percent" BETWEEN 0 AND 100
        AND "assessment_teacher_percent" BETWEEN 0 AND 100
        AND ("half_release_percent" IS NULL OR "half_release_percent" BETWEEN 0 AND 100)
        AND (("half_release_percent" IS NULL) = ("track" = 'recitation')));

-- Hand-written: rule 92 (the owner's Q-d2 (b)). A recitation programme is paid in full only, so it
-- has no monthly plan and no month count; the composite foreign key above keeps its track the
-- enrollment's (ADR 0027).
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_recitation_in_full_check"
    CHECK ("track" <> 'recitation'
        OR (("payment_plan" IS NULL OR "payment_plan" = 'in_full') AND "month_count" IS NULL));

-- Hand-written: rule 92 (rule 73 as amended). `packages_programme_shape_check` re-created under its
-- name without its track clause: a programme package is a recitation or an ijazah-track one, its
-- three prices set and the old three NULL; any other package keeps its count, length and price.
ALTER TABLE "packages" DROP CONSTRAINT "packages_programme_shape_check";

ALTER TABLE "packages" ADD CONSTRAINT "packages_programme_shape_check"
    CHECK ((NOT "is_programme"
            AND "session_count" IS NOT NULL
            AND "session_duration_minutes" IS NOT NULL
            AND "price_piasters" IS NOT NULL
            AND "price_30_piasters" IS NULL
            AND "price_45_piasters" IS NULL
            AND "price_60_piasters" IS NULL)
        OR ("is_programme"
            AND "session_count" IS NULL
            AND "session_duration_minutes" IS NULL
            AND "price_piasters" IS NULL
            AND "price_30_piasters" IS NOT NULL
            AND "price_45_piasters" IS NOT NULL
            AND "price_60_piasters" IS NOT NULL));
