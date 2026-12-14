-- T209 of specs/002-identity/tasks.md (Batch R3, the redesign; SRS DEC-131; ERD §4
-- `teacher_profiles.chosen_tracks`, changelog row 115; the owner's Q-A2 (a) of 2026-12-14). The
-- column as `prisma migrate diff` would write it, then by hand the check.
--
-- What it lands: the tracks the applicant chose (one or both of `recitation` and `ijazah_track`),
-- written by the application. مسار الحفظ shows when chosen; مسار الإجازة only when chosen and
-- the teacher holds at least one approved ijazah, which catalog decides at the read.
--
-- NO ROW IS DELETED. Every existing profile is given both tracks by the default (the owner's
-- answer: existing teachers keep what they show today), so the check holds on every existing row.

-- AlterTable
ALTER TABLE "teacher_profiles" ADD COLUMN     "chosen_tracks" "package_track"[] NOT NULL DEFAULT ARRAY['recitation', 'ijazah_track']::"package_track"[];

-- One track or both, each once.
ALTER TABLE "teacher_profiles" ADD CONSTRAINT "teacher_profiles_chosen_tracks_check"
  CHECK (cardinality("chosen_tracks") BETWEEN 1 AND 2
         AND ("chosen_tracks"[2] IS NULL OR "chosen_tracks"[1] <> "chosen_tracks"[2]));
