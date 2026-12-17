// PUBLIC ENTRY of the chat module (T017). Other modules import this file and nothing below it (R-API-3).
export {};

// T037 of specs/004-sessions: `chat.list` and `chat.send` (FR-488, FR-491; research R-314), the
// router `app.router.ts` mounts under `chat` and the services `main.ts` composes over booking's
// `createEnrollmentSide()` (R-301) and the kernel's idempotency.
export { CHAT_MESSAGE_RATE_LIMIT, chatRouter } from './chat.router.js';
export {
  CHAT_PAGE_SIZE_SETTING,
  // T089 of specs/004-sessions: the chat's files turned on, which `platform.publicConfig` answers too.
  chatAttachmentsOn,
  type ChatDependencies,
  type ChatEnrollments,
  type ChatEnrollmentTerms,
  type ChatServices,
  createChatServices,
} from './chat.service.js';

// T038 of specs/004-sessions: `POST /uploads/chat` (FR-489, FR-490; research R-314), the upload
// route's third use, which `main.ts` mounts at `CHAT_UPLOAD_PATH`.
export {
  CHAT_UPLOAD_PATH,
  type ChatUploadDependencies,
  createChatUploadRoute,
} from './chat-upload.controller.js';

// T086 of specs/004-sessions: the file the chat stores for the one sent, for the corpus's spec.
export { type ChatFile, chatFileOf } from './chat-file.js';

/**
 * T039 of specs/004-sessions (FR-492, R-314): the chat purge `jobs/purge-chat.ts` runs daily, each
 * enrollment due purged under its lock, its files removed after the commit and retried by the next
 * run; its store, over chat's queries and the owners' entries, for the database spec.
 */
export {
  CHAT_RETENTION_SETTING,
  type ChatPurge,
  type ChatPurgeDependencies,
  type ChatPurged,
  type ChatPurgeStore,
  chatPurgeStore,
  chatRetentionDays,
  createChatPurge,
} from './purge.service.js';
export type { HeldChatFile, PurgedMessages } from './purge.repository.js';

// T040 of specs/004-sessions: the binding of sessions' `DisputeChat` port (`disputes.chat`; FR-475,
// research R-301, R-314), which `main.ts` hands the administrator's services.
export { createDisputeChat, type DisputeChatDependencies } from './dispute-chat.js';

// R3 004:T094 (SRS DEC-137, FR-ADMIN-4 as amended; FR-518): the chat's block. Its switch, and the
// administrator's reads and lift, which `main.ts` hands the administrator's services and
// `admin.router.ts` mounts (`chatBlocksAdminRouter`), with the store the database spec runs.
export {
  CHAT_BLOCK_SETTING,
  type ChatBlockAdministration,
  type ChatBlockAdministrationDependencies,
  type ChatBlockAdminStore,
  chatBlockAdminStore,
  chatBlockOn,
  chatStore,
  createChatBlockAdministration,
} from './chat.service.js';
export { chatBlocksAdminRouter } from './chat.router.js';

// 005:T043, 004:T099 (batch A1): booking's `ChatBlocks` port, handed in by `main.ts` and `worker.ts`.
export { enrollmentChatBlocks } from './enrollment-chat-blocks.js';
