-- T090 of specs/004-sessions/tasks.md (R3; SRS DEC-132, FR-CANCEL-1 and FR-CANCEL-4 as amended;
-- `specs/004-sessions/spec.md` FR-456, FR-458, FR-515; ERD §5 `cancellation_requests`, changelog
-- row 108): the cancellation request becomes the move request. It carries its new time, one
-- occurrence of the teacher's make-up-only times, held while it is pending, and its reason becomes
-- optional (kept when sent).
--
-- What it lands, every column nullable and nothing deleted, so every lane's specs and every row
-- written before keep passing:
--   `reason` DROP NOT NULL; rule 45's check `length(btrim(reason)) > 0` stays and reads a NULL as
--   passing, so a reason sent is still never blank;
--   `requested_makeup_time_id` (a foreign key to `makeup_times`, RESTRICT, as `sessions`' own; its
--   plain index, ERD §14), `requested_date_local`, `requested_start_time_local` and
--   `requested_timezone`: the occurrence and its local date and start in the time's own zone, all
--   four NULL or all set (`cancellation_requests_requested_time_check`). The instant is resolved
--   when read by `packages/time`, never stored (R-DB-4), as a counter-proposal's (`session_remedies`).
--
-- NO UNIQUE INDEX ON THE HELD OCCURRENCE. A request pending past its lapse, or on a session another
-- path cancelled (left as it is, T021's rule), holds nothing, yet a partial unique index would keep
-- refusing its occurrence to everyone until the sweep wrote it. Two requests, and a request against
-- a make-up's booking, meet instead on the teacher's `users` row taken first, as two bookings on one
-- occurrence do (`makeup-booking.service.ts`, 003:T130), and each reads the held times again under it.
--
-- STAMP. Written at 2026-12-14 12:00 UTC, in the order R3's lane rules fix (after lane A's
-- `20261214110000_package_credential`, before lane E's `20261214130000_chat_block`).

ALTER TABLE "cancellation_requests" ALTER COLUMN "reason" DROP NOT NULL,
ADD COLUMN "requested_date_local" DATE,
ADD COLUMN "requested_makeup_time_id" UUID,
ADD COLUMN "requested_start_time_local" TIME(0),
ADD COLUMN "requested_timezone" TEXT;

-- CreateIndex
CREATE INDEX "cancellation_requests_requested_makeup_time_id_idx" ON "cancellation_requests"("requested_makeup_time_id");

-- The foreign key, by hand: the schema language would need a back-relation on catalog's
-- `MakeupTime` model for it, so it is written here, RESTRICT as `sessions_makeup_time_id_fkey`.
ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_requested_makeup_time_id_fkey"
    FOREIGN KEY ("requested_makeup_time_id") REFERENCES "makeup_times"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The requested time whole or absent.
ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_requested_time_check"
    CHECK (num_nulls("requested_makeup_time_id", "requested_date_local", "requested_start_time_local",
        "requested_timezone") IN (0, 4));
