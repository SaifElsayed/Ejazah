-- 002:T247 (batch DC-B; the owner's answer of 2026-12-19; SRS DEC-118; ERD §5 `programmes`, §15 rule
-- 127, changelog row 133): «حلقة التقييم لم تتم: طلب إعادتها» carries the redo's new time, one
-- occurrence of the teacher's make-up-only times, held until the other party answers.
--
-- `not_held_requested_makeup_time_id` (a foreign key to `makeup_times`, RESTRICT, its plain index,
-- ERD §14), and the occurrence's local date and start in the time's own zone: all four NULL or all
-- set, and set only on a claim. The instant is resolved when read by `packages/time`, never stored
-- (R-DB-4), as a move request's (`20261214120000_move_request_time`).
--
-- NULL on every existing row, a standing claim included: a claim made before this change named no
-- time. No default and no row rewritten, so the API before this change keeps running on the new schema.
--
-- NO UNIQUE INDEX ON THE HELD OCCURRENCE, for the move request's reason: a claim past its answer
-- window holds nothing, yet a unique index would keep refusing its occurrence to everyone until the
-- sweep wrote it. Two holders meet on the teacher's `users` row, taken first.

-- AlterTable
ALTER TABLE "programmes" ADD COLUMN     "not_held_requested_date_local" DATE,
ADD COLUMN     "not_held_requested_makeup_time_id" UUID,
ADD COLUMN     "not_held_requested_start_time_local" TIME(0),
ADD COLUMN     "not_held_requested_timezone" TEXT;

-- CreateIndex
CREATE INDEX "programmes_not_held_requested_makeup_time_id_idx" ON "programmes"("not_held_requested_makeup_time_id");

-- The foreign key, by hand: the schema language would need a back-relation on catalog's
-- `MakeupTime` model for it, as `cancellation_requests_requested_makeup_time_id_fkey`.
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_not_held_requested_makeup_time_id_fkey"
    FOREIGN KEY ("not_held_requested_makeup_time_id") REFERENCES "makeup_times"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: rule 127. The held time whole or absent, and only on a claim.
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_not_held_requested_time_check"
    CHECK (num_nulls("not_held_requested_makeup_time_id", "not_held_requested_date_local",
        "not_held_requested_start_time_local", "not_held_requested_timezone") IN (0, 4)
       AND ("not_held_requested_makeup_time_id" IS NULL OR "not_held_at" IS NOT NULL));
