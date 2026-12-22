-- 002:T242 (batch DC-B; ERD §6 `chat_messages`, §15 rule 128, changelog row 134): a chat file's size
-- in bytes, for the file row's line.
--
-- NULL on every existing row: a file sent before this change shows no size, and nothing is read from
-- the storage to fill it. No default and no row rewritten, so the API before this change keeps
-- running on the new schema, and rule 47's three columns stay as they are.
--
-- THE PURGE. The size is the attachment's description, as its name and type are, so the retention
-- purge NULLs it with them, in the same update (`purgeMessagesOf`; T242 writes that with the first
-- writer of a size), and the row keeps the key alone until its file is removed (FR-SESS-13). The
-- check holds that: a size left behind would refuse the key's clearing.

-- AlterTable
ALTER TABLE "chat_messages" ADD COLUMN     "attachment_size_bytes" INTEGER;

-- Hand-written: rule 128. Above zero, and only beside a stored file's key.
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_attachment_size_check"
    CHECK ("attachment_size_bytes" IS NULL
        OR ("attachment_size_bytes" > 0 AND "attachment_key" IS NOT NULL));
