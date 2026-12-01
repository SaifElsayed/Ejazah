-- 006:T032 of specs/006-programme/tasks.md (B-FA; SRS DEC-120, FR-762; the owner's «ب» on DEC-119's
-- excuse, 2026-12-01; ERD changelog row 91, §15 rule 94). One enum value at the end of
-- `share_release_milestone`: `dropout_excused`, an administrator's excused release on a recitation
-- teacher's dropout.
--
-- The value is added alone, `IF NOT EXISTS`, and nothing in this script names it, so PostgreSQL's
-- refusal to use a value in the transaction that added it (55P04) cannot meet it; the next migration,
-- `20261201061636_share_release_cancel`, names it in its indexes' predicates and its check, after
-- this one is committed (`20261201012010_free_return_admin_returned`'s precedent).
ALTER TYPE "share_release_milestone" ADD VALUE IF NOT EXISTS 'dropout_excused';
