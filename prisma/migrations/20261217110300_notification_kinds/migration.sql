-- 005:T047 of specs/005-certification/tasks.md (batch A1; the owner's decisions 11 and 29 of
-- 2026-12-16; ERD §10 `notifications`, changelog row 131).
--
-- Two kinds at the enum's end: an ijazah waits for the student's name on the certificate (ADR 0019
-- D1's name for it), and the teacher's offer arrived. Nothing here uses them in the transaction that
-- adds them.

-- AlterEnum
ALTER TYPE "notification_type" ADD VALUE 'certificate_name_requested';
ALTER TYPE "notification_type" ADD VALUE 'programme_offer_received';
