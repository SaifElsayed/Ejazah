# chat

## Owns

`chat_messages`, `chat_blocks`

`chat_blocks` (R3 004:T094): one row per block of an enrollment's chat, lifted in place (by its party or by an administrator with a reason), never deleted.

Listed in `packages/config/module-tables.json`. Reaching a table outside this list fails the build citing R-API-6.

## Never

Sit behind a port; it is built in-house (ARCHITECTURE section 3.2). Accept an attachment without content sniffing (R-SEC-4).

## Shape

`chat.service.ts` holds every rule. `chat.repository.ts` holds every query. `chat.router.ts` is thin: validate, call one service method, return. `index.ts` is the only import path; it also gives `enrollmentChatBlocks`, booking's `ChatBlocks` port (005:T043, 004:T099: the block the notes' edit reads, and the standing blocks a renewal carries), which `main.ts` and `worker.ts` hand booking, so booking imports no chat. Arrives with the phase that first needs it (see PLAN.md).

## Requirement ids

`SRS-CHT-*`: FR-SESS-6, FR-SESS-7, FR-SESS-8, FR-SESS-13 (SRS §2 traceability).

- FR-488, FR-491, FR-499, R-GENDER-1/2 (`chat.list`, newest first in keyset pages of `chat_page_size`, readable until purged, never a storage key, read with no lock; `chat.send` by a party of a `confirmed` enrollment, 1 to 2000 characters, keyed, under `rate_limit_chat_message`, `CHAT_CLOSED` otherwise, the sender's `users` row and the enrollment locked first; the other gender by the server's records answers `NOT_FOUND`; T037 of specs/004-sessions): `chat.service.ts`, `chat.repository.ts`, `chat.router.ts`.
- FR-489, FR-490, R-SEC-3, R-SEC-4, R-SEC-5, SC-408 (`POST /uploads/chat`, the upload route's third use: a PDF or UTF-8 text by content, any image refused by content or extension, an SVG included; `chat.attachmentLink`, a signed link valid `document_link_ttl_seconds`; T038 of specs/004-sessions; *2026-12-08, SRS DEC-129, ADR 0029: a file of any type, T086*): `chat-upload.controller.ts`, `chat.service.ts`, the `chat` kind in `platform/guards/upload.middleware.ts`.
- 002:T242, SRS DEC-164: `chat_messages.attachment_size_bytes`, the file's size kept at the upload and answered as `chatAttachment.size` (absent on a file sent before it); `POST /uploads/chat` takes an optional `idempotencyKey` (scope `uploads.chat`), so a file sent again after a lost answer is one message: `chat-upload.controller.ts`, `chat.service.ts`, `chat.repository.ts`.
- FR-492, FR-SESS-13 (`purge-chat`'s rules: an ended enrollment's chat once its last disputable session's end plus `dispute_window_hours` and `chat_retention_days` has passed with nothing open on it, under the enrollment's lock, the key kept until its file is removed; T039 of specs/004-sessions): `purge.service.ts`, `purge.repository.ts`.
- FR-475 (the chat page an administrator reads inside an open matter, with the sender's role, through sessions' `DisputeChat` port; T040 of specs/004-sessions): `dispute-chat.ts`.
- FR-518, FR-ADMIN-4 as amended, SRS DEC-137 (R3 004:T094: `chat.block` and `chat.unblock` by a party, both accounts then the enrollment locked and the block re-read; `chat.send` and `POST /uploads/chat` refused `FORBIDDEN chat_blocked` while a block stands, read after the locks, nothing written, one log line; the switch `chat_block_enabled`; the administrator's `chatBlocks.ofUser`, `.ofEnrollment` audited `chat_blocks.viewed` and `.lift` with a reason audited `chat_block.lifted`): `chat.service.ts`, `chat.repository.ts`, `chat.router.ts` (`chatBlocksAdminRouter`).
