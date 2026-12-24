-- 005:T054 of specs/005-certification/tasks.md (the review of every case, 2026-12-24, approved by the
-- owner; SRS DEC-201; ERD §11 `notifications`, changelog row 141): the party who must answer a request to
-- change a weekly time is told of it, and the student of a renewal opened for payment.
--
-- Two kinds at the enum's end, no row rewritten, so the API before this change keeps running on the new
-- schema; nothing here uses them in the transaction that adds them.

-- AlterEnum
ALTER TYPE "notification_type" ADD VALUE 'time_request_received';
ALTER TYPE "notification_type" ADD VALUE 'renewal_opened';
