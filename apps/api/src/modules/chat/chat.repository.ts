// T037 of specs/004-sessions: every query of `chat_messages` the chat procedures make (R-API-6; the
// chat module owns the table, `packages/config/module-tables.json`), each on the caller's
// transaction.
//
// A page is keyset on the message's id, a UUID v7 the database mints in time order, newest first:
// the enrollment's foreign-key index finds its rows and the primary key orders them; no new index
// (data-model.md §2.10, R-DB-9). Nothing here answers a storage key: the page selects the name and
// the type of an attachment only (R-SEC-3).
//
// The sender's lock (contracts/kernel.md, the `chat.send` row; the third analysis, L-B): a message
// references the sender by a foreign key, so the sending paths lock that `users` row first through
// the kernel's `lockRows`, reading no column of `users` (`platform/db/row-lock.ts`, the owner's
// decision of 2026-11-02).
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockRows } from '../../platform/db/row-lock.js';
import type { ChatFileType } from '../../platform/guards/upload.middleware.js';

/** A message as the procedures decide on it: never its storage key. */
export interface ChatMessageRow {
  readonly id: string;
  readonly senderUserId: string;
  readonly body: string | null;
  readonly attachmentFilename: string | null;
  readonly attachmentMime: string | null;
  /** 002:T242: the stored file's bytes; null for text, a file older than the column, and once purged. */
  readonly attachmentSizeBytes: number | null;
  readonly sentAt: Date;
  readonly purgedAt: Date | null;
}

/** A text message to insert. */
export interface NewChatMessage {
  readonly enrollmentId: string;
  readonly senderUserId: string;
  readonly body: string;
  readonly sentAt: Date;
}

/** Which page: the enrollment's messages before the message `before` names, at most `take`. */
export interface ChatPageQuery {
  readonly enrollmentId: string;
  readonly before?: string | undefined;
  readonly take: number;
}

/** The enrollment's messages newest first, after the cursor; no lock. */
export async function messagePage(
  tx: Pick<Transaction, 'chatMessage'>,
  { enrollmentId, before, take }: ChatPageQuery,
): Promise<ChatMessageRow[]> {
  return tx.chatMessage.findMany({
    where: { enrollmentId, ...(before === undefined ? {} : { id: { lt: before } }) },
    orderBy: { id: 'desc' },
    take,
    select: {
      id: true,
      senderUserId: true,
      body: true,
      attachmentFilename: true,
      attachmentMime: true,
      attachmentSizeBytes: true,
      sentAt: true,
      purgedAt: true,
    },
  });
}

/** Inserts a text message and answers it as a page shows it. */
export async function insertMessage(
  tx: Pick<Transaction, 'chatMessage'>,
  row: NewChatMessage,
): Promise<ChatMessageRow> {
  return tx.chatMessage.create({
    data: row,
    select: {
      id: true,
      senderUserId: true,
      body: true,
      attachmentFilename: true,
      attachmentMime: true,
      attachmentSizeBytes: true,
      sentAt: true,
      purgedAt: true,
    },
  });
}

/** T175: a message as a page shows it, by the primary key, or null; no lock (`chat.send`'s replay). */
export async function messageById(
  tx: Pick<Transaction, 'chatMessage'>,
  messageId: string,
): Promise<ChatMessageRow | null> {
  return tx.chatMessage.findUnique({
    where: { id: messageId },
    select: {
      id: true,
      senderUserId: true,
      body: true,
      attachmentFilename: true,
      attachmentMime: true,
      attachmentSizeBytes: true,
      sentAt: true,
      purgedAt: true,
    },
  });
}

/** T038: a message's document as `chat.attachmentLink` decides on it; the key never leaves chat. */
export interface ChatAttachmentRow {
  readonly enrollmentId: string;
  readonly attachmentKey: string | null;
  readonly purgedAt: Date | null;
}

/** T038: a document's message to insert: the key private, the name and the type by content. */
export interface NewChatAttachment {
  readonly enrollmentId: string;
  readonly senderUserId: string;
  readonly attachmentKey: string;
  readonly attachmentFilename: string;
  readonly attachmentMime: ChatFileType;
  /** 002:T242: the stored file's bytes; null for an empty one (the column holds 1 or more). */
  readonly attachmentSizeBytes: number | null;
  readonly sentAt: Date;
}

/** T038: the message's enrollment, its document's key and its purge, by the primary key; no lock. */
export async function attachmentOf(
  tx: Pick<Transaction, 'chatMessage'>,
  messageId: string,
): Promise<ChatAttachmentRow | null> {
  return tx.chatMessage.findUnique({
    where: { id: messageId },
    select: { enrollmentId: true, attachmentKey: true, purgedAt: true },
  });
}

/** T038: inserts a document's message, no body, and answers it as a page shows it. */
export async function insertAttachment(
  tx: Pick<Transaction, 'chatMessage'>,
  row: NewChatAttachment,
): Promise<ChatMessageRow> {
  return tx.chatMessage.create({
    data: row,
    select: {
      id: true,
      senderUserId: true,
      body: true,
      attachmentFilename: true,
      attachmentMime: true,
      attachmentSizeBytes: true,
      sentAt: true,
      purgedAt: true,
    },
  });
}

/** Locks the sender's `users` row, `FOR UPDATE` (the `chat.send` row of contracts/kernel.md). */
export async function lockSender(tx: Transaction, userId: string): Promise<void> {
  await lockRows(tx, 'users', [userId]);
}

// ---------------------------------------------------------------------------------------------
// R3 T094 of specs/004-sessions (SRS DEC-137, FR-SESS-22, FR-ADMIN-4 as amended; FR-518; ERD §6
// `chat_blocks`): the chat's blocks. A standing block is a row whose `lifted_at` is NULL, at most one
// per chat and blocker (the partial unique index of `20261214130000_chat_block`), read through that
// index. Every path that writes a block or reads one to decide a send holds the enrollment's lock
// first (chat.service.ts), so a block and a send on one chat never interleave. A lift writes the two
// lift columns of a standing row only (`WHERE lifted_at IS NULL`); no row is ever deleted.
// ---------------------------------------------------------------------------------------------

/** A standing block as a send or a block decides on it. */
export interface StandingChatBlock {
  readonly id: string;
  readonly blockerUserId: string;
}

/** A block as an administrator reads it. */
export interface ChatBlockRow {
  readonly id: string;
  readonly enrollmentId: string;
  readonly blockerUserId: string;
  readonly blockedUserId: string;
  readonly blockedAt: Date;
  readonly liftedAt: Date | null;
  readonly liftedByAdminId: string | null;
}

/** A block to insert, its instant the database's clock under the enrollment's lock. */
export interface NewChatBlock {
  readonly enrollmentId: string;
  readonly blockerUserId: string;
  readonly blockedUserId: string;
  readonly blockedAt: Date;
}

/** Which blocks an administrator pages: a user's (placed or received) or an enrollment's. */
export type ChatBlocksOwner = { readonly userId: string } | { readonly enrollmentId: string };

/** The enrollment's standing blocks, in id order; no lock of their own. */
export async function standingBlocksOf(
  tx: Pick<Transaction, 'chatBlock'>,
  enrollmentId: string,
): Promise<StandingChatBlock[]> {
  return tx.chatBlock.findMany({
    where: { enrollmentId, liftedAt: null },
    orderBy: { id: 'asc' },
    select: { id: true, blockerUserId: true },
  });
}

/** Inserts a block. */
export async function insertBlock(
  tx: Pick<Transaction, 'chatBlock'>,
  row: NewChatBlock,
): Promise<void> {
  await tx.chatBlock.create({ data: row, select: { id: true } });
}

/**
 * 004:T099: the blocks standing on the chat of `from` inserted on the chat of `to`, each with its
 * blocker and its instant; how many. A block references both parties: the caller holds their `users`
 * rows, and inserted `to` on this transaction, so nobody else writes a block on it meanwhile.
 */
export async function carryStandingBlocks(
  tx: Pick<Transaction, 'chatBlock'>,
  { from, to }: { readonly from: string; readonly to: string },
): Promise<number> {
  const standing = await tx.chatBlock.findMany({
    where: { enrollmentId: from, liftedAt: null },
    orderBy: { id: 'asc' },
    select: { blockerUserId: true, blockedUserId: true, blockedAt: true },
  });
  for (const block of standing) await insertBlock(tx, { ...block, enrollmentId: to });
  return standing.length;
}

/**
 * Lifts the block if it still stands: its lift's instant, and the administrator who lifted it or
 * none; true when this call lifted it.
 */
export async function liftBlock(
  tx: Pick<Transaction, 'chatBlock'>,
  lift: {
    readonly blockId: string;
    readonly liftedAt: Date;
    readonly liftedByAdminId: string | null;
  },
): Promise<boolean> {
  const { count } = await tx.chatBlock.updateMany({
    where: { id: lift.blockId, liftedAt: null },
    data: { liftedAt: lift.liftedAt, liftedByAdminId: lift.liftedByAdminId },
  });
  return count === 1;
}

/** A block by its id, or null; no lock. */
export async function blockById(
  tx: Pick<Transaction, 'chatBlock'>,
  blockId: string,
): Promise<ChatBlockRow | null> {
  return tx.chatBlock.findUnique({
    where: { id: blockId },
    select: {
      id: true,
      enrollmentId: true,
      blockerUserId: true,
      blockedUserId: true,
      blockedAt: true,
      liftedAt: true,
      liftedByAdminId: true,
    },
  });
}

/**
 * A page of blocks, newest first (the id, a UUID v7 the database mints in time order), before the
 * block `before` names, at most `take`: a user's, as blocker or as the blocked party (each over its
 * foreign key's index), or an enrollment's (over `chat_blocks_enrollment_id_idx`). No lock.
 */
export async function blocksPage(
  tx: Pick<Transaction, 'chatBlock'>,
  owner: ChatBlocksOwner,
  before: string | undefined,
  take: number,
): Promise<ChatBlockRow[]> {
  const whose =
    'userId' in owner
      ? { OR: [{ blockerUserId: owner.userId }, { blockedUserId: owner.userId }] }
      : { enrollmentId: owner.enrollmentId };
  return tx.chatBlock.findMany({
    where: { ...whose, ...(before === undefined ? {} : { id: { lt: before } }) },
    orderBy: { id: 'desc' },
    take,
    select: {
      id: true,
      enrollmentId: true,
      blockerUserId: true,
      blockedUserId: true,
      blockedAt: true,
      liftedAt: true,
      liftedByAdminId: true,
    },
  });
}

/**
 * Locks the two parties' `users` rows, id order, in one call: a block references both (`003:T005`
 * rule 2, a row referencing several accounts), through the kernel's `lockRows`, reading no column.
 */
export async function lockParties(tx: Transaction, userIds: readonly string[]): Promise<void> {
  await lockRows(tx, 'users', [...new Set(userIds)].sort());
}

/**
 * An administrator's lift: the block's enrollment locked first, `FOR UPDATE`, through `lockRows`
 * only (a `chat_blocks` row references it by a foreign key; `row-lock.ts`, the owner's decision of
 * 2026-11-02), so it waits on a party's block or send on that chat and they on it.
 */
export async function lockBlockEnrollment(tx: Transaction, enrollmentId: string): Promise<void> {
  await lockRows(tx, 'enrollments', [enrollmentId]);
}
