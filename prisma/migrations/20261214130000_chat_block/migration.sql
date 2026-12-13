-- R3 T094 of specs/004-sessions/tasks.md (SRS DEC-137, FR-SESS-22; FR-518; ADR 0015 and NFR-COMP-3
-- as amended by R0; ERD §6 «The chat block», changelog row 109). The table, its indexes and foreign
-- keys as `prisma migrate diff` writes them, then by hand what the schema language cannot say: one
-- standing block per chat and blocker, the checks, and the privileges.
--
-- What it lands: `chat_blocks`, owned by `chat`, one row per block of an enrollment's chat by one of
-- its two participants (`blocker_user_id`), naming the other (`blocked_user_id`, as `user_reports`
-- names both). While a row stands (`lifted_at` NULL) the server refuses either party's message in
-- that chat. The lift writes `lifted_at`, and `lifted_by_admin_id` when an administrator lifted it.
-- Each block and lift stays as a record, shown on both users' records and the enrollment's.
--
-- Nothing that exists is refused or changed: the table is new and empty, and no existing table gains
-- a column. Additive, so every lane's specs on a shared database keep passing.

-- CreateTable
CREATE TABLE "chat_blocks" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "enrollment_id" UUID NOT NULL,
    "blocker_user_id" UUID NOT NULL,
    "blocked_user_id" UUID NOT NULL,
    "blocked_at" TIMESTAMPTZ(6) NOT NULL,
    "lifted_at" TIMESTAMPTZ(6),
    "lifted_by_admin_id" UUID,

    CONSTRAINT "chat_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chat_blocks_enrollment_id_idx" ON "chat_blocks"("enrollment_id");

-- CreateIndex
CREATE INDEX "chat_blocks_blocker_user_id_idx" ON "chat_blocks"("blocker_user_id");

-- CreateIndex
CREATE INDEX "chat_blocks_blocked_user_id_idx" ON "chat_blocks"("blocked_user_id");

-- AddForeignKey
ALTER TABLE "chat_blocks" ADD CONSTRAINT "chat_blocks_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "chat_blocks" ADD CONSTRAINT "chat_blocks_blocker_user_id_fkey" FOREIGN KEY ("blocker_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "chat_blocks" ADD CONSTRAINT "chat_blocks_blocked_user_id_fkey" FOREIGN KEY ("blocked_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "chat_blocks" ADD CONSTRAINT "chat_blocks_lifted_by_admin_id_fkey" FOREIGN KEY ("lifted_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Hand-written: one standing block per chat and blocker. Two blocks at once by the same party leave
-- one; the send's check reads the standing rows of an enrollment through this index.
CREATE UNIQUE INDEX "chat_blocks_one_standing_per_blocker_key"
    ON "chat_blocks" ("enrollment_id", "blocker_user_id") WHERE "lifted_at" IS NULL;

-- Hand-written: a block names two different people; an administrator only on a lifted block; a lift
-- never before its block.
ALTER TABLE "chat_blocks" ADD CONSTRAINT "chat_blocks_two_people_check"
    CHECK ("blocker_user_id" <> "blocked_user_id");

ALTER TABLE "chat_blocks" ADD CONSTRAINT "chat_blocks_lifted_by_admin_check"
    CHECK ("lifted_by_admin_id" IS NULL OR "lifted_at" IS NOT NULL);

ALTER TABLE "chat_blocks" ADD CONSTRAINT "chat_blocks_lifted_after_blocked_check"
    CHECK ("lifted_at" IS NULL OR "lifted_at" >= "blocked_at");

-- Hand-written: the record is durable (`free_assessment_offers`' pattern,
-- `20261130235000_free_assessment_and_recitation_programme`): the application role inserts a block
-- and writes its lift's two columns, and never deletes a row.
REVOKE UPDATE, DELETE, TRUNCATE ON "chat_blocks" FROM ijazah_app;
GRANT UPDATE ("lifted_at", "lifted_by_admin_id") ON "chat_blocks" TO ijazah_app;
