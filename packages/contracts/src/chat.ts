// T037 of specs/004-sessions: the `chat` namespace of the user surface, `chat.list` and `chat.send`
// (specs/004-sessions/contracts/app-surface.md, "`chat`"; FR-488, FR-491; research R-314).
//
// The caller names the enrollment and nothing else (R-GENDER-4): an enrollment the caller is not a
// party of, one whose counterparty is of the other gender by the server's records, and one that does
// not exist answer one `NOT_FOUND` (R-GENDER-2). A message names its sender only as `mine`, so
// nothing of the counterparty crosses, and never a storage key (R-SEC-3): an attachment is its name
// and its type, its bytes reached through a signed link (T038). A purged message keeps its id, its
// side and its instant, with neither body nor attachment (FR-492).
//
// `chatMessage` is its own schema: T066's live `chat` event carries a message in this shape
// (`live.ts`). Additive only once merged (R-API-9).
import { z } from 'zod';

import { idempotencyKey } from './idempotency-key.js';

/**
 * How a chat file is kept, by its content (FR-490 as amended on 2026-12-08; R-SEC-4; 004:T086): a PDF, a
 * JPEG or a PNG as what it is, every other file as a download. `text/plain` is of messages older than
 * that day only. Additive (R-API-9).
 */
export const chatAttachmentMime = z.enum([
  'application/pdf',
  'text/plain',
  'image/jpeg',
  'image/png',
  'application/octet-stream',
]);

/** A message's document as the parties see it: its name and its type, never its key. */
export const chatAttachment = z.object({
  filename: z.string(),
  mime: chatAttachmentMime,
});

/** One message of an enrollment's chat (app-surface.md, `chat.list`'s item). */
export const chatMessage = z.object({
  messageId: z.uuid(),
  /** The caller sent it; the counterparty otherwise. */
  mine: z.boolean(),
  /** Absent for a document alone and once purged. */
  body: z.string().optional(),
  /** Absent for text alone and once purged. */
  attachment: chatAttachment.optional(),
  sentAt: z.iso.datetime(),
  /** The retention purge removed its body and attachment (FR-492). */
  purged: z.boolean(),
});

/** The longest message, in characters (app-surface.md, `chat.send`). */
export const CHAT_BODY_MAX_LENGTH = 2000;

/** A page of the enrollment's chat, newest first, after the message `cursor` names. */
export const chatListInput = z.object({
  enrollmentId: z.uuid(),
  cursor: z.uuid().optional(),
});

/**
 * R3 T094 (SRS DEC-137, FR-SESS-22; FR-518): a block standing on the chat, and whether it is the
 * caller's own; nothing of the other party. Absent while none stands.
 */
export const chatListBlock = z.object({ byMe: z.boolean() });

/** `chat_page_size` messages, newest first; `nextCursor` while more follow. */
export const chatListOutput = z.object({
  messages: z.array(chatMessage),
  nextCursor: z.uuid().optional(),
  /** R3 T094, additive: a block standing on the chat; absent while none stands. */
  block: chatListBlock.optional(),
  /**
   * R3 T094, additive: whether the caller may make a new block now: the switch `chat_block_enabled`
   * on and no block of the caller's standing. The server decides a block all the same.
   */
  blockEnabled: z.boolean().optional(),
});

/** A text message to the enrollment's chat, keyed by the kernel's idempotency; never blank. */
export const chatSendInput = z.object({
  enrollmentId: z.uuid(),
  body: z.string().trim().min(1).max(CHAT_BODY_MAX_LENGTH),
  idempotencyKey,
});

/** The message sent, as `chat.list` shows it. */
export const chatSendOutput = chatMessage;

// ---------------------------------------------------------------------------------------------
// T038: the chat's documents (app-surface.md, `POST /uploads/chat` and `chat.attachmentLink`; FR-489;
// R-SEC-3). The upload is a multipart POST outside tRPC: its two fields precede the file, and its
// 201 answer is parsed by `chatUploadOutput`. A document is reached only through a signed link that
// expires; no answer carries its storage key.
// ---------------------------------------------------------------------------------------------

/** The longest document name, in characters (the multipart field holds at most 256 bytes). */
export const CHAT_FILENAME_MAX_LENGTH = 120;

/** The fields `POST /uploads/chat` takes before its file: the enrollment and the document's name. */
export const chatUploadFields = z.object({
  enrollmentId: z.uuid(),
  filename: z
    .string()
    .trim()
    .min(1)
    .max(CHAT_FILENAME_MAX_LENGTH)
    // A name, never a path, and nothing a header or a log would read as a control.
    .regex(/^[^\p{Cc}/\\]+$/u),
});

/** `POST /uploads/chat`'s 201 answer: the message the document became. */
export const chatUploadOutput = z.object({
  messageId: z.uuid(),
  attachment: chatAttachment,
  sentAt: z.iso.datetime(),
});

/** A message's document, as the caller names it. */
export const chatAttachmentLinkInput = z.object({ messageId: z.uuid() });

/** A signed link to the document, valid `document_link_ttl_seconds` (R-SEC-3). */
export const chatAttachmentLinkOutput = z.object({
  url: z.url(),
  expiresAt: z.iso.datetime(),
});

export type ChatAttachmentMime = z.infer<typeof chatAttachmentMime>;
export type ChatMessage = z.infer<typeof chatMessage>;
export type ChatUploadFields = z.infer<typeof chatUploadFields>;
export type ChatUploadOutput = z.infer<typeof chatUploadOutput>;
export type ChatAttachmentLinkInput = z.infer<typeof chatAttachmentLinkInput>;
export type ChatAttachmentLinkOutput = z.infer<typeof chatAttachmentLinkOutput>;
export type ChatListInput = z.infer<typeof chatListInput>;
export type ChatListOutput = z.infer<typeof chatListOutput>;
export type ChatSendInput = z.infer<typeof chatSendInput>;
export type ChatSendOutput = z.infer<typeof chatSendOutput>;

// ---------------------------------------------------------------------------------------------
// R3 T094 of specs/004-sessions (SRS DEC-137, FR-SESS-22, FR-ADMIN-4 as amended; FR-518; ERD §6
// `chat_blocks`): the chat's block. A participant blocks or lifts their own block of the enrollment's
// chat, naming the enrollment and nothing else (R-GENDER-4); neither is keyed: a block while one of
// the caller's stands, and a lift while none does, change nothing and answer the state. The
// administrator reads a user's or an enrollment's blocks, a page at a time, newest first, and lifts a
// standing block with a mandatory reason (audited). Additive only once merged (R-API-9).
// ---------------------------------------------------------------------------------------------

/** `chat.block` and `chat.unblock`: the enrollment whose chat. */
export const chatBlockInput = z.object({ enrollmentId: z.uuid() });

/** Whether the caller's own block of the chat stands after the call. */
export const chatBlockOutput = z.object({ blockedByMe: z.boolean() });

/** One block as the administrator reads it: who blocked whom, when, and its lift. */
export const chatBlockRecord = z.object({
  blockId: z.uuid(),
  enrollmentId: z.uuid(),
  blockerUserId: z.uuid(),
  blockedUserId: z.uuid(),
  blockedAt: z.iso.datetime(),
  /** Absent while the block stands. */
  liftedAt: z.iso.datetime().optional(),
  /** Who lifted it, beside `liftedAt`: its blocker or an administrator. */
  liftedBy: z.enum(['blocker', 'admin']).optional(),
});

/** The blocks a user placed or received, newest first, after the block `cursor` names. */
// The person is `targetUserId`, as `users.get`'s is (a `userId` key is refused in any input, R-GENDER-4).
export const chatBlocksOfUserInput = z.strictObject({
  targetUserId: z.uuid(),
  cursor: z.uuid().optional(),
});

/** An enrollment's blocks, newest first, after the block `cursor` names. */
export const chatBlocksOfEnrollmentInput = z.strictObject({
  enrollmentId: z.uuid(),
  cursor: z.uuid().optional(),
});

/** A page of blocks; `nextCursor` while more follow. */
export const chatBlocksPage = z.object({
  blocks: z.array(chatBlockRecord),
  nextCursor: z.uuid().optional(),
});

/** The longest reason of an administrator's lift, in characters (as `adminReason`). */
export const CHAT_BLOCK_LIFT_REASON_MAX_LENGTH = 1000;

/** An administrator's lift of a standing block, with its reason. */
export const chatBlockLiftInput = z.strictObject({
  blockId: z.uuid(),
  reason: z.string().trim().min(1).max(CHAT_BLOCK_LIFT_REASON_MAX_LENGTH),
});

export type ChatListBlock = z.infer<typeof chatListBlock>;
export type ChatBlockInput = z.infer<typeof chatBlockInput>;
export type ChatBlockOutput = z.infer<typeof chatBlockOutput>;
export type ChatBlockRecord = z.infer<typeof chatBlockRecord>;
export type ChatBlocksOfUserInput = z.infer<typeof chatBlocksOfUserInput>;
export type ChatBlocksOfEnrollmentInput = z.infer<typeof chatBlocksOfEnrollmentInput>;
export type ChatBlocksPage = z.infer<typeof chatBlocksPage>;
export type ChatBlockLiftInput = z.infer<typeof chatBlockLiftInput>;
