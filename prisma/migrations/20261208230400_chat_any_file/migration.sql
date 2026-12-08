-- T086 of specs/004-sessions/tasks.md (the owner's decision of 2026-12-08; SRS FR-SESS-7 and FR-SESS-8
-- as amended, DEC-129; ADR 0029; ERD §15 rule 47 as amended, changelog row 103): an enrollment's chat
-- takes a file of any type. Hand-written: the schema language says no check.
--
-- What it lands: rule 47's check admits three more types, `image/jpeg`, `image/png` and
-- `application/octet-stream`. `text/plain` stays for the rows older than this.
--
-- STAMP. Written at 2026-12-08 23:04 UTC, after `20261203190300_assessment_notes`, the last folder
-- (`pnpm check:migrations`, R-DB-1).
--
-- NO ROW IS CHANGED. The new list holds the old one, so every row that stood still stands.

ALTER TABLE "chat_messages" DROP CONSTRAINT "chat_messages_attachment_mime_check";

ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_attachment_mime_check"
    CHECK ("attachment_mime" IS NULL
        OR "attachment_mime" IN ('application/pdf', 'text/plain', 'image/jpeg', 'image/png',
                                 'application/octet-stream'));
