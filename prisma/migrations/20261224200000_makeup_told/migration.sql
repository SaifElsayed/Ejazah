-- 005:T053 of specs/005-certification/tasks.md (the review of every case, 2026-12-24, approved by the
-- owner; SRS DEC-194; ERD §11 `notifications`, changelog row 139): the student is told of a make-up to
-- choose, both parties of one booked, and of a session postponed or cancelled by an administrator.
--
-- Three kinds at the enum's end, no row rewritten, so the API before this change keeps running on the new
-- schema; nothing here uses them in the transaction that adds them.

-- AlterEnum
ALTER TYPE "notification_type" ADD VALUE 'makeup_proposed';
ALTER TYPE "notification_type" ADD VALUE 'makeup_booked';
ALTER TYPE "notification_type" ADD VALUE 'session_time_changed';
