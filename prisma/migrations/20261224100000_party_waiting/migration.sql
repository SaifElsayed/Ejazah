-- 005:T052 of specs/005-certification/tasks.md (the owner, 2026-12-24, «ضيفه دلوقتي»; SRS DEC-192; ERD
-- §11 `notifications`, changelog row 138): a party who has not entered a session is told once that the
-- other is waiting in it. The student's kind, then the teacher's.
--
-- Two kinds at the enum's end, no row rewritten, so the API before this change keeps running on the new
-- schema; nothing here uses them in the transaction that adds them.

-- AlterEnum
ALTER TYPE "notification_type" ADD VALUE 'session_teacher_waiting';
ALTER TYPE "notification_type" ADD VALUE 'session_student_waiting';
