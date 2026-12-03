-- T046 of specs/006-programme/tasks.md (B-MW; the ijazah track booked again and the assessment's
-- notes), on the owner's decisions of 2026-12-03 (owner-decisions §I 47, relayed by the reviewer);
-- SRS DEC-128; ERD changelog row 97, §15 rule 101, rule 78 as amended; spec FR-797. The column as
-- `prisma migrate diff --from-config-datasource --to-schema prisma/schema --script` writes it, then by
-- hand the back-fill, its stop, the check the schema language cannot say, and the drops.
--
-- What it lands: `programmes.assessment_notes`, the teacher's «ملاحظات التقييم» at the offer, one
-- field replacing `level`, `readiness` and `expected_length`.
--
-- STAMP. Written at 2026-12-03 12:45 UTC; named after `20261203190200_next_month_return`, the last
-- folder, so it sorts after it (`pnpm check:migrations`, R-DB-1).
--
-- NO ROW IS DELETED. Every row keeps its words, moved into the one field (the old three are test
-- data only, the owner's words).

-- AlterTable
ALTER TABLE "programmes" ADD COLUMN "assessment_notes" TEXT;

-- Hand-written: the stop (FR-797). A joined text above 1,000 characters would break rule 101, so the
-- migration refuses to go on and names how many rows; nothing is written. `concat_ws` skips a NULL.
DO $$
DECLARE
  over integer;
BEGIN
  SELECT count(*) INTO over FROM "programmes"
   WHERE char_length(concat_ws(E'\n', "level", "readiness", "expected_length")) > 1000;
  IF over > 0 THEN
    RAISE EXCEPTION 'assessment_notes: % programme(s) whose joined words are above 1,000 characters', over;
  END IF;
END $$;

-- Hand-written: the back-fill (FR-797). The set ones of the three, joined by a line break in that
-- order; none set, NULL (rule 78 kept each set one 1 to 500 characters and not blank).
UPDATE "programmes"
   SET "assessment_notes" = NULLIF(concat_ws(E'\n', "level", "readiness", "expected_length"), '')
 WHERE "level" IS NOT NULL OR "readiness" IS NOT NULL OR "expected_length" IS NOT NULL;

-- Hand-written: rule 101. The notes NULL, or 1 to 1,000 characters and not blank (rule 65's pattern).
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_assessment_notes_check"
    CHECK ("assessment_notes" IS NULL
        OR (length(btrim("assessment_notes")) > 0 AND char_length("assessment_notes") <= 1000));

-- Hand-written: rule 78 as amended. Its words' check goes with the three columns.
ALTER TABLE "programmes" DROP CONSTRAINT "programmes_offer_words_check";

-- AlterTable
ALTER TABLE "programmes" DROP COLUMN "expected_length",
DROP COLUMN "level",
DROP COLUMN "readiness";
