-- 002:T284 of specs/002-identity/tasks.md (the owner's decision of 2026-12-23; SRS DEC-188, FR-135 as
-- amended; ERD §2 `user_sessions`, changelog row 137): one device at a time while the panel's switch
-- `one_device_enabled` is on. The reason a session ends when its account signs in on another device,
-- at the enum's end. No row is rewritten, so the API before this change keeps running on the new
-- schema; nothing here uses the value in the transaction that adds it.

-- AlterEnum
ALTER TYPE "session_revoked_reason" ADD VALUE 'signed_in_elsewhere';
