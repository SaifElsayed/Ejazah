-- PR #174 r1 Major A1 (002:T209 of specs/002-identity/tasks.md, Batch R3; the owner's «ب» of
-- 2026-12-14; ERD §4 `teacher_profiles.chosen_tracks`, changelog row 117). `chosen_tracks` goes back
-- to the DDL the owner approved, `DEFAULT '{}'`: a profile written without its tracks is then
-- refused by `teacher_profiles_chosen_tracks_check` (one track or both), so it fails closed.
--
-- NO ROW IS CHANGED. Only the column's default moves; every existing profile keeps the tracks
-- `20261214140000_teacher_tracks` gave it (both).

-- AlterTable
ALTER TABLE "teacher_profiles" ALTER COLUMN "chosen_tracks" SET DEFAULT '{}';
