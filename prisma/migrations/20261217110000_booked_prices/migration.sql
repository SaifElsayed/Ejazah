-- 006:T068 of specs/006-programme/tasks.md (batch A1; SRS DEC-157, the owner's N1 of 2026-12-16; ERD
-- §5 `enrollments`, §15 rule 123, changelog row 128).
--
-- The package's dollars per session, for 30, 45 and 60 minutes, as they were when the enrollment was
-- booked: the offer is priced from them. NULL on every existing row, which keeps today's rule (the
-- package's prices at the offer), and on a renewal. Nothing is copied, changed or deleted.

-- AlterTable
ALTER TABLE "enrollments" ADD COLUMN     "booked_price_30_usd_cents" BIGINT,
ADD COLUMN     "booked_price_45_usd_cents" BIGINT,
ADD COLUMN     "booked_price_60_usd_cents" BIGINT;

-- Hand-written: rule 123. All three or none, each above zero.
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_booked_prices_check"
    CHECK (num_nonnulls("booked_price_30_usd_cents", "booked_price_45_usd_cents", "booked_price_60_usd_cents") IN (0, 3)
       AND ("booked_price_30_usd_cents" IS NULL
         OR ("booked_price_30_usd_cents" > 0
             AND "booked_price_45_usd_cents" > 0
             AND "booked_price_60_usd_cents" > 0)));
