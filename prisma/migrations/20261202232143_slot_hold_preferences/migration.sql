-- T040 of specs/006-programme/tasks.md (B-MW, lane d; owner-decisions §H 52 (3), Q-d2 (a), the owner's
-- «Approve all four» of 2026-12-03; SRS DEC-121; the owner's Q-9; ERD changelog row 98, §15 rule 102).
-- The columns as `prisma migrate diff` writes them, then by hand the check the schema language cannot
-- say.
--
-- What it lands: on `slot_holds` the student's preferred length and session count, stated at
-- `checkout.hold` and written on a programme package's lead hold only, so a paid booking keeps them
-- between the hold and the gateway's paid event; the confirmation, the free booking and `bookAgain`
-- copy them to `programmes` (rule 100's columns) when the programme starts. Information only.
--
-- NO ROW IS DELETED OR CHANGED. Both columns are NULL-able and NULL on every existing hold.
--
-- No enum value is added, so no COMMIT is needed.

-- AlterTable
ALTER TABLE "slot_holds" ADD COLUMN     "preferred_duration_minutes" SMALLINT,
ADD COLUMN     "preferred_session_count" SMALLINT;

-- Hand-written: rule 102. Rule 100's bounds on the hold: a length the offer may take, and a count of
-- at least one.
ALTER TABLE "slot_holds" ADD CONSTRAINT "slot_holds_preferences_check"
    CHECK (("preferred_duration_minutes" IS NULL OR "preferred_duration_minutes" IN (30, 45, 60))
        AND ("preferred_session_count" IS NULL OR "preferred_session_count" >= 1));
