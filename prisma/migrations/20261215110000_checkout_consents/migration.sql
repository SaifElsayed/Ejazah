-- 006:T051 of specs/006-programme/tasks.md (Batch R4; SRS DEC-145; FR-713 as amended; ERD §7
-- `payments`, changelog row 119). The columns as `prisma migrate diff` writes them, then by hand the
-- check the schema language cannot say.
--
-- What it lands: the evidence of the automatic renewal's consent in two ticks, on the order that was
-- paid. The first tick (the charge every 4 weeks) keeps its instant in `card_consent_at`, as before,
-- and now its text's version in `card_consent_version`; the second (the Terms and the privacy policy)
-- keeps its own instant and the Terms' version in `terms_consent_at` and `terms_consent_version`.
-- The amount of the first tick is the order's own `gross_piasters`, which the server compares with
-- what the student read before it creates the order, so no column repeats it.
--
-- NO EXISTING ROW IS CHANGED. The columns are added NULL on every row, which the check admits: an
-- order paid with the one consent of before keeps `card_consent_at` alone. Where a consent may stand
-- at all stays `payments_card_consent_at_check`'s (a programme's order paid by hand).

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "card_consent_version" TEXT,
ADD COLUMN     "terms_consent_at" TIMESTAMPTZ(6),
ADD COLUMN     "terms_consent_version" TEXT;

-- Hand-written: the three are set together, only beside the first tick's instant, and each version is
-- 1 to 32 characters, not blank (the length the contract gives a Terms version).
ALTER TABLE "payments" ADD CONSTRAINT "payments_consents_check"
    CHECK (
      num_nulls("card_consent_version", "terms_consent_at", "terms_consent_version") IN (0, 3)
      AND ("card_consent_version" IS NULL OR "card_consent_at" IS NOT NULL)
      AND ("card_consent_version" IS NULL OR char_length(btrim("card_consent_version")) BETWEEN 1 AND 32)
      AND ("terms_consent_version" IS NULL OR char_length(btrim("terms_consent_version")) BETWEEN 1 AND 32)
    );
