-- 006:T079 of specs/006-programme/tasks.md (the owner's decision of 2026-12-23; SRS DEC-183; ERD §5
-- `programmes` and `programme_requests`, §10 `notifications`, §15 rule 129, changelog row 135): the
-- offer's time is open, the teacher is asked and reminded, and the student may report a late offer.
--
-- `programmes.offer_closes_at`: the last derived instant after which no offer is accepted, NULL while
-- the time is open (`programme_offer_limit_hours` = 0), beside `offer_due_at`, after which it is late.
-- `offer_asked_at` and `offer_reminded_at`: when the teacher was asked to write the offer and when they
-- were told it is late, so each push is sent once for what the offer counts from.
-- `programme_requests.reported_at`: the student's report on a `no_offer` item, NULL on one the sweep
-- opened by itself.
--
-- NULL on every existing row, no default and no row rewritten, so the API before this change keeps
-- running on the new schema. Two kinds at the enum's end; nothing here uses them in the transaction
-- that adds them.

-- AlterEnum
ALTER TYPE "notification_type" ADD VALUE 'programme_offer_requested';
ALTER TYPE "notification_type" ADD VALUE 'programme_offer_late';

-- AlterTable
ALTER TABLE "programme_requests" ADD COLUMN     "reported_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "programmes" ADD COLUMN     "offer_asked_at" TIMESTAMPTZ(6),
ADD COLUMN     "offer_closes_at" TIMESTAMPTZ(6),
ADD COLUMN     "offer_reminded_at" TIMESTAMPTZ(6);

-- Hand-written: rule 129. A report is the student's on a missing offer, and on nothing else.
ALTER TABLE "programme_requests" ADD CONSTRAINT "programme_requests_reported_check"
    CHECK ("reported_at" IS NULL OR "kind" = 'no_offer');
