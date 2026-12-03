-- §H 67 of B-MW (lane h; T042 of specs/006-programme/tasks.md, the next month at a recitation
-- renewal), on the owner's «موافق عالباقي» (owner-decisions §H 68), relayed by the coordinator, after
-- the reviewer's plan runs/b-mw/lane-h/return-request-plan.md; ERD changelog row 101, §15 rule 106,
-- rule 105 amended. The enum values, the column, its index and its foreign key as `prisma migrate diff
-- --from-config-datasource --to-schema prisma/schema --script` writes them, then by hand the checks the
-- schema language cannot say.
--
-- What it lands: the student's return from an accepted next-month swap to the time it replaced, a
-- request the teacher answers. `time_request_kind` gains `next_return`; `time_request_undo_cause`
-- gains `returned_by_request`; `enrollment_time_requests.returns_request_id` names the accepted
-- `next_swap` a return returns from (set exactly on a return). Accepted, the swap is undone with
-- `returned_by_request` (its old time renews, its new time is freed); refused or closed, nothing
-- changes.
--
-- STAMP. Written at 2026-12-03 11:40 UTC; named after `20261203190100_next_month_undo`, the last
-- folder, so it sorts after it (`pnpm check:migrations`, R-DB-1).
--
-- NO ROW IS CHANGED: the column is NULL on every existing row, and no existing row is a return or
-- carries the new cause.

-- AlterEnum
ALTER TYPE "time_request_kind" ADD VALUE 'next_return';

-- AlterEnum
ALTER TYPE "time_request_undo_cause" ADD VALUE 'returned_by_request';

-- AlterTable
ALTER TABLE "enrollment_time_requests" ADD COLUMN     "returns_request_id" UUID;

-- CreateIndex
CREATE INDEX "enrollment_time_requests_returns_request_id_idx" ON "enrollment_time_requests"("returns_request_id");

-- AddForeignKey
ALTER TABLE "enrollment_time_requests" ADD CONSTRAINT "enrollment_time_requests_returns_request_id_fkey" FOREIGN KEY ("returns_request_id") REFERENCES "enrollment_time_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: rule 106. A `next_return` names the accepted swap it returns from, and no other kind
-- names one. The enum value is compared as text: a value added by ALTER TYPE cannot be used in the
-- same transaction (PostgreSQL: "unsafe use of new value").
ALTER TABLE "enrollment_time_requests" ADD CONSTRAINT "enrollment_time_requests_returns_check"
    CHECK (("kind"::text = 'next_return') = ("returns_request_id" IS NOT NULL));

-- Hand-written: rule 105 amended. An undo's instant and cause set together, only on an accepted
-- next-month add or swap; `returned_by_request` only on a swap (a return undoes the swap it names).
ALTER TABLE "enrollment_time_requests" DROP CONSTRAINT "enrollment_time_requests_undone_check";
ALTER TABLE "enrollment_time_requests" ADD CONSTRAINT "enrollment_time_requests_undone_check"
    CHECK (("undone_at" IS NULL) = ("undo_cause" IS NULL)
        AND ("undone_at" IS NULL
            OR ("state" = 'accepted' AND "kind" IN ('next_add', 'next_swap')))
        AND ("undo_cause" IS NULL
            OR "undo_cause"::text <> 'returned_by_request'
            OR "kind" = 'next_swap'));
