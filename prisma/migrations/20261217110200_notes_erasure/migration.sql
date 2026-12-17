-- 005:T045 of specs/005-certification/tasks.md (batch A1; the owner's decision 22 of 2026-12-16; ERD
-- §5 `assessment_notes` and `assessment_note_edits`, §15 rule 125, changelog row 130).
--
-- A student's erasure blanks the teacher's notes about him and their edits, the rows kept. A blanked
-- row is admitted only with its erasure's instant; a row without one keeps rules 109 to 111 as they
-- are. No existing row changes.

-- AlterTable
ALTER TABLE "assessment_note_edits" ADD COLUMN     "erased_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "assessment_notes" ADD COLUMN     "erased_at" TIMESTAMPTZ(6);

-- Hand-written: rule 125 on the notes. Erased: no text, and no hide, whose reason may speak of it.
ALTER TABLE "assessment_notes" DROP CONSTRAINT "assessment_notes_notes_check";
ALTER TABLE "assessment_notes" ADD CONSTRAINT "assessment_notes_notes_check"
    CHECK (("erased_at" IS NULL AND length(btrim("notes")) > 0 AND char_length("notes") <= 1000)
        OR ("erased_at" IS NOT NULL AND "notes" = '' AND "hidden_at" IS NULL));

-- Hand-written: rule 125 on the edits. Erased: neither text.
ALTER TABLE "assessment_note_edits" DROP CONSTRAINT "assessment_note_edits_texts_check";
ALTER TABLE "assessment_note_edits" ADD CONSTRAINT "assessment_note_edits_texts_check"
    CHECK ((("erased_at" IS NULL
             AND length(btrim("new_notes")) > 0 AND char_length("new_notes") <= 1000
             AND ("old_notes" IS NULL
               OR (length(btrim("old_notes")) > 0 AND char_length("old_notes") <= 1000
                   AND "old_notes" <> "new_notes")))
         OR ("erased_at" IS NOT NULL
             AND "new_notes" = ''
             AND ("old_notes" IS NULL OR "old_notes" = '')))
       -- Only a text that stood could have been hidden.
       AND ("old_hidden_at" IS NULL OR "old_notes" IS NOT NULL));

-- Hand-written: an edit stays a record. The one change it admits is its erasure, whatever the role:
-- the privilege below would otherwise let a text be rewritten.
CREATE FUNCTION "assessment_note_edits_only_erased"() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW."erased_at" IS NULL OR OLD."erased_at" IS NOT NULL THEN
    RAISE EXCEPTION 'assessment_note_edits: a row is changed by its erasure alone, once';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "assessment_note_edits_only_erased"
    BEFORE UPDATE ON "assessment_note_edits"
    FOR EACH ROW EXECUTE FUNCTION "assessment_note_edits_only_erased"();

-- Hand-written: the erasure's columns, and no other, beside what the role already holds.
GRANT UPDATE ("erased_at") ON "assessment_notes" TO ijazah_app;
GRANT UPDATE ("old_notes", "new_notes", "erased_at") ON "assessment_note_edits" TO ijazah_app;
