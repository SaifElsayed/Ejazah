-- 006:T054 of specs/006-programme/tasks.md (the country batch; SRS DEC-147 to DEC-153, ADR 0031;
-- ERD §7.1, §15 rules 113 to 121, changelog rows 120 to 125). The enums, tables, columns, indexes and
-- foreign keys as `prisma migrate diff` writes them (`charged_minor` nullable until it is filled),
-- then by hand the rows, the copies, the checks, the partial uniques, the trigger and the privileges.
--
-- What it lands: the module `pricing`'s six tables, with the 20 supported countries and Egypt's 50 %
-- inserted here, not by the seed, so a database migrated from empty or with data holds the same; the
-- dollar prices of a package; what an order charged in its own currency beside what it brought in EGP;
-- the platform's addition on an order and on a release; the pricing country of a hold.
--
-- EXISTING ORDERS are all in EGP: each takes `charged_minor`, `refunded_minor` and
-- `teacher_share_minor` from its `_piasters` columns, which stay as they were, `updated_at` too: the
-- row was not edited by anyone.
--
-- EXISTING PACKAGES with an EGP price are all deactivated (ERD changelog row 124): none has a dollar
-- price, and nothing converts one. Their prices stay as written, and an enrollment keeps its snapshot
-- (FR-PROFILE-3).
--
-- NO CODE BEFORE IT WRITES `charged_minor`. Every writer of an order today, and the specs' fixtures,
-- write an EGP one with its gross alone: `payments_egp_charged` takes the charge from the gross there,
-- as `slot_holds_own_group` does for a hold's group. An order in another currency with no charge is
-- refused by NOT NULL.
--
-- NO ROW IS DELETED.

-- CreateEnum
CREATE TYPE "exchange_rate_source" AS ENUM ('provider', 'admin');

-- CreateEnum
CREATE TYPE "exchange_rate_state" AS ENUM ('applied', 'waiting', 'refused', 'recorded');

-- CreateEnum
CREATE TYPE "discount_bearer" AS ENUM ('teacher_and_platform', 'platform');

-- CreateEnum
CREATE TYPE "price_quote_stage" AS ENUM ('assessment', 'offer');

-- AlterTable
ALTER TABLE "slot_holds" ADD COLUMN     "country_code" CHAR(2);

-- AlterTable
ALTER TABLE "packages" ADD COLUMN     "price_30_usd_cents" BIGINT,
ADD COLUMN     "price_45_usd_cents" BIGINT,
ADD COLUMN     "price_60_usd_cents" BIGINT;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "charged_minor" BIGINT,
ADD COLUMN     "gross_recorded_at" TIMESTAMPTZ(6),
ADD COLUMN     "gross_recorded_by_admin_id" UUID,
ADD COLUMN     "gross_recorded_reason" TEXT,
ADD COLUMN     "instalment_fee_minor" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "refunded_minor" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "teacher_share_minor" BIGINT,
ADD COLUMN     "teacher_topup_piasters" BIGINT NOT NULL DEFAULT 0,
ALTER COLUMN "gross_piasters" DROP NOT NULL;

-- AlterTable
ALTER TABLE "teacher_share_releases" ADD COLUMN     "topup_piasters" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "pricing_countries" (
    "code" CHAR(2) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_by_admin_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pricing_countries_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "pricing_country_overrides" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "country_code" CHAR(2) NOT NULL,
    "reason" TEXT NOT NULL,
    "set_by_admin_id" UUID NOT NULL,
    "set_at" TIMESTAMPTZ(6) NOT NULL,
    "lifted_at" TIMESTAMPTZ(6),
    "lifted_by_admin_id" UUID,
    "lift_reason" TEXT,

    CONSTRAINT "pricing_country_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exchange_rates" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "currency" CHAR(3) NOT NULL,
    "rate_e8" BIGINT NOT NULL,
    "source" "exchange_rate_source" NOT NULL,
    "state" "exchange_rate_state" NOT NULL,
    "source_date" DATE,
    "fetched_at" TIMESTAMPTZ(6) NOT NULL,
    "decided_by_admin_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "reason" TEXT,

    CONSTRAINT "exchange_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "country_discounts" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "country_code" CHAR(2) NOT NULL,
    "percent" SMALLINT NOT NULL,
    "bearer" "discount_bearer" NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6),
    "enabled" BOOLEAN NOT NULL,
    "explained" BOOLEAN NOT NULL DEFAULT false,
    "explanation_ar" TEXT,
    "explanation_en" TEXT,
    "max_subscriptions" INTEGER,
    "max_topup_piasters" BIGINT,
    "created_by_admin_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_by_admin_id" UUID,
    "closed_at" TIMESTAMPTZ(6),

    CONSTRAINT "country_discounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discount_uses" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "discount_id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "taken_at" TIMESTAMPTZ(6) NOT NULL,
    "given_back_at" TIMESTAMPTZ(6),

    CONSTRAINT "discount_uses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_quotes" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "enrollment_id" UUID NOT NULL,
    "stage" "price_quote_stage" NOT NULL,
    "country_code" CHAR(2) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "rate_e8" BIGINT NOT NULL,
    "egp_rate_e8" BIGINT NOT NULL,
    "unit_usd_cents" BIGINT NOT NULL,
    "unit_count" INTEGER NOT NULL,
    "list_unit_minor" BIGINT NOT NULL,
    "unit_minor" BIGINT NOT NULL,
    "list_total_minor" BIGINT NOT NULL,
    "total_minor" BIGINT NOT NULL,
    "discount_id" UUID,
    "discount_percent" SMALLINT,
    "discount_bearer" "discount_bearer",
    "instalment_fee_month_minor" BIGINT NOT NULL DEFAULT 0,
    "frozen_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "price_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pricing_countries_updated_by_admin_id_idx" ON "pricing_countries"("updated_by_admin_id");

-- CreateIndex
CREATE INDEX "pricing_country_overrides_user_id_idx" ON "pricing_country_overrides"("user_id");

-- CreateIndex
CREATE INDEX "pricing_country_overrides_country_code_idx" ON "pricing_country_overrides"("country_code");

-- CreateIndex
CREATE INDEX "pricing_country_overrides_set_by_admin_id_idx" ON "pricing_country_overrides"("set_by_admin_id");

-- CreateIndex
CREATE INDEX "pricing_country_overrides_lifted_by_admin_id_idx" ON "pricing_country_overrides"("lifted_by_admin_id");

-- CreateIndex
CREATE INDEX "exchange_rates_currency_state_fetched_at_idx" ON "exchange_rates"("currency", "state", "fetched_at");

-- CreateIndex
CREATE INDEX "exchange_rates_decided_by_admin_id_idx" ON "exchange_rates"("decided_by_admin_id");

-- CreateIndex
CREATE INDEX "country_discounts_country_code_idx" ON "country_discounts"("country_code");

-- CreateIndex
CREATE INDEX "country_discounts_created_by_admin_id_idx" ON "country_discounts"("created_by_admin_id");

-- CreateIndex
CREATE INDEX "country_discounts_closed_by_admin_id_idx" ON "country_discounts"("closed_by_admin_id");

-- CreateIndex
CREATE INDEX "discount_uses_discount_id_idx" ON "discount_uses"("discount_id");

-- CreateIndex
CREATE INDEX "discount_uses_enrollment_id_idx" ON "discount_uses"("enrollment_id");

-- CreateIndex
CREATE INDEX "price_quotes_country_code_idx" ON "price_quotes"("country_code");

-- CreateIndex
CREATE INDEX "price_quotes_discount_id_idx" ON "price_quotes"("discount_id");

-- CreateIndex
CREATE UNIQUE INDEX "price_quotes_enrollment_id_stage_key" ON "price_quotes"("enrollment_id", "stage");

-- CreateIndex
CREATE INDEX "slot_holds_country_code_idx" ON "slot_holds"("country_code");

-- CreateIndex
CREATE INDEX "payments_gross_recorded_by_admin_id_idx" ON "payments"("gross_recorded_by_admin_id");

-- AddForeignKey
ALTER TABLE "slot_holds" ADD CONSTRAINT "slot_holds_country_code_fkey" FOREIGN KEY ("country_code") REFERENCES "pricing_countries"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_gross_recorded_by_admin_id_fkey" FOREIGN KEY ("gross_recorded_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_countries" ADD CONSTRAINT "pricing_countries_updated_by_admin_id_fkey" FOREIGN KEY ("updated_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_country_overrides" ADD CONSTRAINT "pricing_country_overrides_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_country_overrides" ADD CONSTRAINT "pricing_country_overrides_country_code_fkey" FOREIGN KEY ("country_code") REFERENCES "pricing_countries"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_country_overrides" ADD CONSTRAINT "pricing_country_overrides_set_by_admin_id_fkey" FOREIGN KEY ("set_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_country_overrides" ADD CONSTRAINT "pricing_country_overrides_lifted_by_admin_id_fkey" FOREIGN KEY ("lifted_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_decided_by_admin_id_fkey" FOREIGN KEY ("decided_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_discounts" ADD CONSTRAINT "country_discounts_country_code_fkey" FOREIGN KEY ("country_code") REFERENCES "pricing_countries"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_discounts" ADD CONSTRAINT "country_discounts_created_by_admin_id_fkey" FOREIGN KEY ("created_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_discounts" ADD CONSTRAINT "country_discounts_closed_by_admin_id_fkey" FOREIGN KEY ("closed_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_uses" ADD CONSTRAINT "discount_uses_discount_id_fkey" FOREIGN KEY ("discount_id") REFERENCES "country_discounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_uses" ADD CONSTRAINT "discount_uses_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_quotes" ADD CONSTRAINT "price_quotes_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_quotes" ADD CONSTRAINT "price_quotes_country_code_fkey" FOREIGN KEY ("country_code") REFERENCES "pricing_countries"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_quotes" ADD CONSTRAINT "price_quotes_discount_id_fkey" FOREIGN KEY ("discount_id") REFERENCES "country_discounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: rule 113. A country's code two capital letters and its currency three.
ALTER TABLE "pricing_countries" ADD CONSTRAINT "pricing_countries_code_check"
    CHECK ("code" ~ '^[A-Z]{2}$');
ALTER TABLE "pricing_countries" ADD CONSTRAINT "pricing_countries_currency_check"
    CHECK ("currency" ~ '^[A-Z]{3}$');

-- Hand-written: rule 113. One live country per user; the lift's three columns set together; each reason
-- 1 to 500 characters, not blank.
CREATE UNIQUE INDEX "pricing_country_overrides_user_id_live_key" ON "pricing_country_overrides" ("user_id")
    WHERE "lifted_at" IS NULL;
ALTER TABLE "pricing_country_overrides" ADD CONSTRAINT "pricing_country_overrides_lift_check"
    CHECK (num_nulls("lifted_at", "lifted_by_admin_id", "lift_reason") IN (0, 3));
ALTER TABLE "pricing_country_overrides" ADD CONSTRAINT "pricing_country_overrides_reasons_check"
    CHECK (char_length(btrim("reason")) BETWEEN 1 AND 500
        AND ("lift_reason" IS NULL OR char_length(btrim("lift_reason")) BETWEEN 1 AND 500));

-- Hand-written: rule 114. A rate above zero; who decided it, when and why set together, and set on a
-- typed rate and on a refused one.
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_currency_check"
    CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_rate_check"
    CHECK ("rate_e8" > 0);
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_decision_check"
    CHECK (num_nulls("decided_by_admin_id", "decided_at", "reason") IN (0, 3)
        AND (("source" <> 'admin' AND "state" <> 'refused') OR "decided_by_admin_id" IS NOT NULL)
        AND ("reason" IS NULL OR char_length(btrim("reason")) BETWEEN 1 AND 500));

-- Hand-written: rule 115.
ALTER TABLE "country_discounts" ADD CONSTRAINT "country_discounts_percent_check"
    CHECK ("percent" BETWEEN 1 AND 100);
ALTER TABLE "country_discounts" ADD CONSTRAINT "country_discounts_dates_check"
    CHECK ("ends_at" IS NULL OR "ends_at" > "starts_at");
ALTER TABLE "country_discounts" ADD CONSTRAINT "country_discounts_limits_check"
    CHECK (("bearer" = 'platform') = ("max_subscriptions" IS NOT NULL)
        AND ("bearer" = 'platform') = ("max_topup_piasters" IS NOT NULL)
        AND ("max_subscriptions" IS NULL OR "max_subscriptions" > 0)
        AND ("max_topup_piasters" IS NULL OR "max_topup_piasters" > 0));
-- COALESCE: a NULL explanation must refuse, not pass.
ALTER TABLE "country_discounts" ADD CONSTRAINT "country_discounts_explanation_check"
    CHECK (NOT "explained"
        OR (char_length(btrim(COALESCE("explanation_ar", ''))) > 0
            AND char_length(btrim(COALESCE("explanation_en", ''))) > 0));
ALTER TABLE "country_discounts" ADD CONSTRAINT "country_discounts_closed_check"
    CHECK (("closed_at" IS NULL) = ("closed_by_admin_id" IS NULL));

-- Hand-written: rule 116. One current discount per country.
CREATE UNIQUE INDEX "country_discounts_country_code_current_key" ON "country_discounts" ("country_code")
    WHERE "closed_at" IS NULL;

-- Hand-written: rule 117. One live use per enrollment.
CREATE UNIQUE INDEX "discount_uses_enrollment_id_live_key" ON "discount_uses" ("enrollment_id")
    WHERE "given_back_at" IS NULL;

-- Hand-written: rule 118.
ALTER TABLE "price_quotes" ADD CONSTRAINT "price_quotes_currency_check"
    CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "price_quotes" ADD CONSTRAINT "price_quotes_rates_check"
    CHECK ("rate_e8" > 0 AND "egp_rate_e8" > 0);
ALTER TABLE "price_quotes" ADD CONSTRAINT "price_quotes_amounts_check"
    CHECK ("unit_usd_cents" >= 0
        AND "unit_count" > 0
        AND "unit_minor" BETWEEN 0 AND "list_unit_minor"
        AND "total_minor" BETWEEN 0 AND "list_total_minor"
        AND "instalment_fee_month_minor" >= 0);
ALTER TABLE "price_quotes" ADD CONSTRAINT "price_quotes_discount_check"
    CHECK (num_nulls("discount_id", "discount_percent", "discount_bearer") IN (0, 3)
        AND ("discount_percent" IS NULL OR "discount_percent" BETWEEN 1 AND 100));

-- Hand-written: the existing orders' amounts in their currency, EGP (see the header).
UPDATE "payments"
   SET "charged_minor" = "gross_piasters",
       "refunded_minor" = "refunded_piasters",
       "teacher_share_minor" = "teacher_share_piasters";
ALTER TABLE "payments" ALTER COLUMN "charged_minor" SET NOT NULL;

-- Hand-written: rule 119. An EGP order inserted with no charge takes its gross (see the header). A
-- BEFORE trigger runs before the NOT NULL check.
CREATE FUNCTION "payments_egp_charged"() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."currency" = 'EGP' THEN
        NEW."charged_minor" := COALESCE(NEW."charged_minor", NEW."gross_piasters");
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER "payments_egp_charged"
    BEFORE INSERT ON "payments"
    FOR EACH ROW EXECUTE FUNCTION "payments_egp_charged"();

-- Hand-written: rule 119. What was charged, and each part of it, in the order's currency.
ALTER TABLE "payments" ADD CONSTRAINT "payments_charged_check"
    CHECK ("charged_minor" >= 0
        AND "instalment_fee_minor" BETWEEN 0 AND "charged_minor"
        AND "refunded_minor" BETWEEN 0 AND "charged_minor"
        AND ("teacher_share_minor" IS NULL OR "teacher_share_minor" BETWEEN 0 AND "charged_minor"));
ALTER TABLE "payments" ADD CONSTRAINT "payments_topup_check"
    CHECK ("teacher_topup_piasters" >= 0);
-- IS NOT DISTINCT FROM: an EGP order with a NULL gross must refuse, not pass.
ALTER TABLE "payments" ADD CONSTRAINT "payments_egp_gross_check"
    CHECK ("currency" <> 'EGP' OR "gross_piasters" IS NOT DISTINCT FROM "charged_minor");
ALTER TABLE "payments" ADD CONSTRAINT "payments_gross_recorded_check"
    CHECK (num_nulls("gross_recorded_by_admin_id", "gross_recorded_at", "gross_recorded_reason") IN (0, 3)
        AND ("gross_recorded_at" IS NULL OR "gross_piasters" IS NOT NULL)
        AND ("gross_recorded_reason" IS NULL
            OR char_length(btrim("gross_recorded_reason")) BETWEEN 1 AND 500));

-- Hand-written: rule 52 as amended by 119. A share without its rate never; a rate without its share
-- exactly while the gross is not known.
ALTER TABLE "payments" DROP CONSTRAINT "payments_teacher_share_both_check";
ALTER TABLE "payments" ADD CONSTRAINT "payments_teacher_share_both_check"
    CHECK (("teacher_share_rate_percent" IS NOT NULL AND "gross_piasters" IS NOT NULL)
        = ("teacher_share_piasters" IS NOT NULL));

-- Hand-written: rule 72 as amended by 120. An order of 0 is paid with no gateway, so it may have no
-- gateway id. An old one that has an id is admitted: a database that holds one still migrates.
ALTER TABLE "payments" DROP CONSTRAINT "payments_gateway_order_id_check";
ALTER TABLE "payments" ADD CONSTRAINT "payments_gateway_order_id_check"
    CHECK ("gateway_order_id" IS NOT NULL
        OR ("charged_minor" = 0 AND "status" = 'paid')
        OR ("automatic"
            AND ("status" IN ('created', 'expired')
                OR ("status" = 'failed' AND "decline_kind" IS NOT DISTINCT FROM 'hard'))));

-- Hand-written: changelog row 125. The platform's part of a release, 0 to its amount.
ALTER TABLE "teacher_share_releases" ADD CONSTRAINT "teacher_share_releases_topup_check"
    CHECK ("topup_piasters" BETWEEN 0 AND "amount_piasters");

-- Hand-written: changelog row 124. Every package with an EGP price deactivated (see the header).
UPDATE "packages" SET "is_active" = false WHERE "is_active";

-- Hand-written: rule 121 (rules 73 and 92 as amended). A package that is not a programme one is as it
-- was, with no dollar price; a programme one has its three dollar prices and no EGP one, or the three
-- EGP prices of before, inactive, and no dollar one.
ALTER TABLE "packages" DROP CONSTRAINT "packages_programme_shape_check";
ALTER TABLE "packages" ADD CONSTRAINT "packages_programme_shape_check"
    CHECK ((NOT "is_programme"
            AND "session_count" IS NOT NULL
            AND "session_duration_minutes" IS NOT NULL
            AND "price_piasters" IS NOT NULL
            AND num_nonnulls("price_30_piasters", "price_45_piasters", "price_60_piasters") = 0
            AND num_nonnulls("price_30_usd_cents", "price_45_usd_cents", "price_60_usd_cents") = 0)
        OR ("is_programme"
            AND "session_count" IS NULL
            AND "session_duration_minutes" IS NULL
            AND "price_piasters" IS NULL
            AND ((num_nonnulls("price_30_usd_cents", "price_45_usd_cents", "price_60_usd_cents") = 3
                    AND num_nonnulls("price_30_piasters", "price_45_piasters", "price_60_piasters") = 0)
                OR (num_nonnulls("price_30_piasters", "price_45_piasters", "price_60_piasters") = 3
                    AND num_nonnulls("price_30_usd_cents", "price_45_usd_cents", "price_60_usd_cents") = 0
                    AND NOT "is_active"))));

-- Hand-written: rule 121 (rule 74 as amended). The three dollar prices, when set, above zero.
ALTER TABLE "packages" ADD CONSTRAINT "packages_programme_usd_prices_positive_check"
    CHECK (("price_30_usd_cents" IS NULL OR "price_30_usd_cents" > 0)
        AND ("price_45_usd_cents" IS NULL OR "price_45_usd_cents" > 0)
        AND ("price_60_usd_cents" IS NULL OR "price_60_usd_cents" > 0));

-- Hand-written: FR-PRICE-2's 20 countries, each on, with the currency its students pay.
INSERT INTO "pricing_countries" ("code", "currency", "updated_at") VALUES
    ('EG', 'EGP', '2026-12-15 00:00:00+00'),
    ('SA', 'SAR', '2026-12-15 00:00:00+00'),
    ('AE', 'AED', '2026-12-15 00:00:00+00'),
    ('KW', 'KWD', '2026-12-15 00:00:00+00'),
    ('QA', 'QAR', '2026-12-15 00:00:00+00'),
    ('BH', 'BHD', '2026-12-15 00:00:00+00'),
    ('OM', 'OMR', '2026-12-15 00:00:00+00'),
    ('YE', 'YER', '2026-12-15 00:00:00+00'),
    ('IQ', 'IQD', '2026-12-15 00:00:00+00'),
    ('JO', 'JOD', '2026-12-15 00:00:00+00'),
    ('LB', 'LBP', '2026-12-15 00:00:00+00'),
    ('PS', 'ILS', '2026-12-15 00:00:00+00'),
    ('SY', 'SYP', '2026-12-15 00:00:00+00'),
    ('TR', 'TRY', '2026-12-15 00:00:00+00'),
    ('IR', 'IRR', '2026-12-15 00:00:00+00'),
    ('LY', 'LYD', '2026-12-15 00:00:00+00'),
    ('SD', 'SDG', '2026-12-15 00:00:00+00'),
    ('TN', 'TND', '2026-12-15 00:00:00+00'),
    ('DZ', 'DZD', '2026-12-15 00:00:00+00'),
    ('MA', 'MAD', '2026-12-15 00:00:00+00');

-- Hand-written: DEC-150. Egypt's 50 %, borne by the teacher and the platform, permanent, not explained.
INSERT INTO "country_discounts" ("id", "country_code", "percent", "bearer", "starts_at", "enabled", "created_at") VALUES
    ('01a1231c-0000-7000-8000-000000000301', 'EG', 50, 'teacher_and_platform', '2026-12-15 00:00:00+00', true, '2026-12-15 00:00:00+00');

-- Hand-written: the runtime role. No row of the six is ever deleted, and no country is added at run
-- time; a rate is rewritten in its decision alone, in `20261007000100_roles_and_privileges`' GRANT form.
REVOKE DELETE, TRUNCATE ON
    "pricing_countries",
    "pricing_country_overrides",
    "exchange_rates",
    "country_discounts",
    "discount_uses",
    "price_quotes"
    FROM ijazah_app;
REVOKE INSERT ON "pricing_countries" FROM ijazah_app;
REVOKE UPDATE ON "exchange_rates" FROM ijazah_app;
GRANT UPDATE ("state", "decided_by_admin_id", "decided_at", "reason") ON "exchange_rates" TO ijazah_app;
