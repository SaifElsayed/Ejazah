-- T049 of specs/006-programme/tasks.md (R4; SRS DEC-140; FR-796 as amended, FR-801; ERD §5
-- `assessment_notes` and `assessment_note_edits`, changelog row 118, §15 rules 109 and 110). The two
-- tables, their indexes and foreign keys as `prisma migrate diff` writes them, then by hand what the
-- schema language cannot say: the checks, the back-fill and the privileges.
--
-- What it lands: `assessment_notes`, «ملاحظات التقييم» as the student–teacher pair keeps them, one row
-- per pair and track, with an administrator's hide of it from the student (the owner's «أ» of
-- 2026-12-15); `assessment_note_edits`, one row per change of that text with the text before and
-- after, and the hide the text before stood under. The administration's `audit_logs` cannot hold the
-- edits: its actor is an administrator (`admin_id` NOT NULL), and these are the teacher's. It holds
-- each hide and undo with its reason, never the text.
--
-- `programmes.assessment_notes` is untouched: each offer keeps its copy as sent.
--
-- Additive: no existing table gains, loses or changes a column.

-- CreateTable
CREATE TABLE "assessment_notes" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "student_user_id" UUID NOT NULL,
    "teacher_user_id" UUID NOT NULL,
    "track" "package_track" NOT NULL,
    "notes" TEXT NOT NULL,
    "edited_at" TIMESTAMPTZ(6) NOT NULL,
    "hidden_at" TIMESTAMPTZ(6),
    "hidden_by_admin_id" UUID,
    "hide_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_note_edits" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "assessment_note_id" UUID NOT NULL,
    "old_notes" TEXT,
    "new_notes" TEXT NOT NULL,
    "edited_at" TIMESTAMPTZ(6) NOT NULL,
    "old_hidden_at" TIMESTAMPTZ(6),

    CONSTRAINT "assessment_note_edits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "assessment_notes_teacher_user_id_idx" ON "assessment_notes"("teacher_user_id");

-- CreateIndex
CREATE INDEX "assessment_notes_hidden_by_admin_id_idx" ON "assessment_notes"("hidden_by_admin_id");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_notes_student_user_id_teacher_user_id_track_key" ON "assessment_notes"("student_user_id", "teacher_user_id", "track");

-- CreateIndex
CREATE INDEX "assessment_note_edits_assessment_note_id_edited_at_idx" ON "assessment_note_edits"("assessment_note_id", "edited_at");

-- AddForeignKey
ALTER TABLE "assessment_notes" ADD CONSTRAINT "assessment_notes_student_user_id_fkey" FOREIGN KEY ("student_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "assessment_notes" ADD CONSTRAINT "assessment_notes_teacher_user_id_fkey" FOREIGN KEY ("teacher_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "assessment_notes" ADD CONSTRAINT "assessment_notes_hidden_by_admin_id_fkey" FOREIGN KEY ("hidden_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "assessment_note_edits" ADD CONSTRAINT "assessment_note_edits_assessment_note_id_fkey" FOREIGN KEY ("assessment_note_id") REFERENCES "assessment_notes"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Hand-written: rule 109. Two different people; the text 1 to 1,000 characters and not blank (rule
-- 101's pattern).
ALTER TABLE "assessment_notes" ADD CONSTRAINT "assessment_notes_two_people_check"
    CHECK ("student_user_id" <> "teacher_user_id");

ALTER TABLE "assessment_notes" ADD CONSTRAINT "assessment_notes_notes_check"
    CHECK (length(btrim("notes")) > 0 AND char_length("notes") <= 1000);

-- Hand-written: rule 111. The hide's instant, administrator and reason are set together or not at all;
-- the reason 1 to 1,000 characters and not blank, as every administrator's reason.
ALTER TABLE "assessment_notes" ADD CONSTRAINT "assessment_notes_hidden_check"
    CHECK (num_nonnulls("hidden_at", "hidden_by_admin_id", "hide_reason") IN (0, 3)
       AND ("hide_reason" IS NULL
         OR (length(btrim("hide_reason")) > 0 AND char_length("hide_reason") <= 1000)));

-- Hand-written: rule 110. Both texts of an edit under the same rule, the old one NULL on the first
-- text only; an edit that changes nothing is not one.
ALTER TABLE "assessment_note_edits" ADD CONSTRAINT "assessment_note_edits_texts_check"
    CHECK (length(btrim("new_notes")) > 0 AND char_length("new_notes") <= 1000
       AND ("old_notes" IS NULL
         OR (length(btrim("old_notes")) > 0 AND char_length("old_notes") <= 1000
             AND "old_notes" <> "new_notes"))
       -- Only a text that stood could have been hidden.
       AND ("old_hidden_at" IS NULL OR "old_notes" IS NOT NULL));

-- Hand-written: the back-fill (DEC-140). Each pair and track takes the notes of its programme with the
-- latest `offered_at` whose notes are set, the higher enrollment id on a tie, a soft-deleted
-- enrollment left out: the programme the offer's prefill read until now (FR-796, the owner's (a) of
-- 2026-12-03). A deleted account's programmes stay, so its pairs are copied as any other.
-- `edited_at` is that offer's instant, never this run's. No edit row: nothing was edited.
INSERT INTO "assessment_notes" ("student_user_id", "teacher_user_id", "track", "notes", "edited_at")
SELECT DISTINCT ON ("e"."student_user_id", "e"."teacher_user_id", "p"."track")
       "e"."student_user_id", "e"."teacher_user_id", "p"."track", "p"."assessment_notes", "p"."offered_at"
  FROM "programmes" AS "p"
  JOIN "enrollments" AS "e" ON "e"."id" = "p"."enrollment_id"
 WHERE "p"."assessment_notes" IS NOT NULL
   AND "p"."offered_at" IS NOT NULL
   AND "e"."deleted_at" IS NULL
 ORDER BY "e"."student_user_id", "e"."teacher_user_id", "p"."track",
          "p"."offered_at" DESC, "p"."enrollment_id" DESC;

-- Hand-written: the records are durable. The application role changes the text, its instant and the
-- hide alone, and writes an edit once (`chat_blocks`' pattern, rule 21's).
REVOKE UPDATE, DELETE, TRUNCATE ON "assessment_notes", "assessment_note_edits" FROM ijazah_app;
GRANT UPDATE ("notes", "edited_at", "hidden_at", "hidden_by_admin_id", "hide_reason") ON "assessment_notes" TO ijazah_app;
