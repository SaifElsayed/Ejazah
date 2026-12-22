-- 002:T248 (batch DC-B; SRS FR-PROFILE-1; ERD §2 `teacher_profiles`, §15 rule 126, changelog row
-- 132): «سنوات التدريس», the teacher's years of teaching, as he states them.
--
-- NULL on every existing row: he has not said. No default and no row rewritten, so the API before
-- this change keeps running on the new schema. The application role writes `teacher_profiles` by the
-- table's own grant; a column adds none.

-- AlterTable
ALTER TABLE "teacher_profiles" ADD COLUMN     "years_teaching" SMALLINT;

-- Hand-written: rule 126. Whole years, 0 to 60, or not said.
ALTER TABLE "teacher_profiles" ADD CONSTRAINT "teacher_profiles_years_teaching_check"
    CHECK ("years_teaching" IS NULL OR "years_teaching" BETWEEN 0 AND 60);
