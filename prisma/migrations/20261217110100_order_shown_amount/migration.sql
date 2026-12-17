-- 006:T067 of specs/006-programme/tasks.md (batch A1; SRS DEC-154, FR-PRICE-13; ADR 0032; ERD §7
-- `payments`, §15 rule 124, changelog row 129).
--
-- What the student was shown, in his own currency, on an order charged in pounds because the gateway
-- has no integration for that currency. NULL on every existing row: their currency is the one shown.

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "shown_currency" CHAR(3),
ADD COLUMN     "shown_minor" BIGINT;

-- Hand-written: rule 124. Both or none, only on an order in pounds, and never the pound itself.
ALTER TABLE "payments" ADD CONSTRAINT "payments_shown_amount_check"
    CHECK (num_nonnulls("shown_currency", "shown_minor") IN (0, 2)
       AND ("shown_currency" IS NULL
         OR ("currency" = 'EGP'
             AND "shown_currency" <> 'EGP'
             AND "shown_minor" >= 0)));
