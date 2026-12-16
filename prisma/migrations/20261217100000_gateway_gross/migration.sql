-- 006:T062 of specs/006-programme/tasks.md (the country batch; FR-813; the owner's «أ في كله» and
-- «موافق عالعامود» of 2026-12-16; ERD §7, §15 rule 122, changelog row 127).
--
-- The gateway's own figure of the pounds a foreign order brought, kept where it differs from the one
-- already recorded: shown beside it, never in its place. NULL on every existing row: nothing is copied,
-- changed or deleted.

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "gateway_gross_piasters" BIGINT;

-- Hand-written: rule 122. Only beside a figure recorded, and on an order in another currency.
ALTER TABLE "payments" ADD CONSTRAINT "payments_gateway_gross_check"
    CHECK ("gateway_gross_piasters" IS NULL
        OR ("gateway_gross_piasters" > 0
            AND "gross_piasters" IS NOT NULL
            AND "currency" <> 'EGP'));
