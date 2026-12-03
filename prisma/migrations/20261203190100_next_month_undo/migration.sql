-- Finding 3 (a1) of B-MW (lane h; T042 of specs/006-programme/tasks.md, the next month at a
-- recitation renewal), on the owner's «الخيار أ كويس», relayed by the reviewer, and his «موافق», typed
-- 2026-12-03 in B-MW's implementing session (owner-decisions §H 63 (1)); the plan
-- runs/b-mw/lane-e2/finding3-plan-a.md and the reviewer's ruling under it; ERD changelog row 100,
-- §15 rule 105, rule 98's note. The column and the enum as `prisma migrate diff
-- --from-config-datasource --to-schema prisma/schema --script` writes them, then by hand the check the
-- schema language cannot say.
--
-- What it lands: `enrollment_time_requests.undone_at` and `undo_cause` (new enum
-- `time_request_undo_cause`). The student's next-month removal of a time that exists only next month
-- (an accepted `next_add`'s, or an accepted `next_swap`'s new time) undoes that accepted change. The
-- row stays `accepted`, its `closed_at` and `close_cause` as the accept wrote them (rules 98 and 103
-- unchanged); the undo is its own pair of columns, set once, and every reader of the accepted
-- next-month changes leaves an undone one out.
--
-- STAMP. Written at 2026-12-03 10:14 UTC; named after `20261203190000_next_month_times`, the last
-- folder, so it sorts after it (`pnpm check:migrations`, R-DB-1).
--
-- NO ROW IS CHANGED: both columns are NULL on every existing row.

-- CreateEnum
CREATE TYPE "time_request_undo_cause" AS ENUM ('removed_by_student');

-- AlterTable
ALTER TABLE "enrollment_time_requests" ADD COLUMN     "undo_cause" "time_request_undo_cause",
ADD COLUMN     "undone_at" TIMESTAMPTZ(6);

-- Hand-written: rule 105. The instant and the cause set together, and only on an accepted next-month
-- request; a mid-subscription swap and a request not accepted are never undone.
ALTER TABLE "enrollment_time_requests" ADD CONSTRAINT "enrollment_time_requests_undone_check"
    CHECK (("undone_at" IS NULL) = ("undo_cause" IS NULL)
        AND ("undone_at" IS NULL
            OR ("state" = 'accepted' AND "kind" IN ('next_add', 'next_swap'))));
