// T037 of specs/004-sessions: `chat.list` and `chat.send` (FR-488, FR-491, FR-499; research R-314;
// plan.md decisions 8 and 11; contracts/app-surface.md, "`chat`"; contracts/kernel.md, the rows
// «`chat.send`, `POST /uploads/chat`» and «`chat.list`, `chat.attachmentLink`»).
//
// WHO (FR-488, FR-432, R-GENDER-2). The two parties of the enrollment, and only they: the
// enrollment's parties and status come through booking's entry (`ChatEnrollments`, bound by
// `main.ts` to booking's `createEnrollmentSide()`, R-301), the genders through identity's
// `sessionPartiesOf`. A caller who is not a party, an enrollment that does not exist, and one whose
// counterparty is of the other gender by the server's records answer one `NOT_FOUND` with no field,
// an administrator's gender correction included, since the records are read at each call. A
// deleted counterparty has no record and is not compared.
//
// THE READ takes no lock (the note under T037, Q3 (a)): the enrollment and its two parties are read
// in one transaction and the genders compared, as `sessions.get` reads, then a page of
// `chat_page_size` messages newest first, keyset on the message id. A chat stays readable after the
// enrollment ends, until the purge (decision 11).
//
// THE SEND is keyed by the kernel's idempotency under scope `chat.send` (the note under T037, F3), so
// the service opens the transaction (`IdempotencyService.run`). The enrollment is read once with no
// lock to learn its parties, so a stranger is refused before any lock; then the sender's `users` row
// is locked, then the enrollment, and its status and parties are read again under them (T005 rule 1;
// the third analysis, L-B), the counterparty's gender read, not locked. A party sending on any
// status but `confirmed`, a pending one included, answers `CHAT_CLOSED` (F17). The message's instant
// is the database's clock read under the locks.
//
// Every refusal writes one info line with the enrollment's and the caller's ids, the code and the
// reason, nothing else (never the body), its error marked «logged» so the handler's one-place
// refusal log writes no second line (PR #130's review, Minor 4).
//
// THE LIVE EVENT (T066 of specs/004-sessions; FR-427; research R-324, items 4 to 6; the note under
// T066, Q3 (a)). The send is handed the request's after-commit list by its router (`ctx.live`) and
// adds, inside the keyed effect, one `chat` event to each of the enrollment's two parties as the
// locks read them, the sender's other devices included, the message in `chat.list`'s item shape
// with `mine` computed for each recipient. A replay runs no effect and adds nothing; the participant
// kind sends the list once the handler resolves and drops it when it throws. No log line carries
// the body (R-SEC-2).
//
// THE KEY HOLDS NO BODY (T175, R1a; the note under T175, (1)). The send's key stores `{ messageId }`;
// the first call answers the message it wrote, and a replay reads the message again by its id
// (`messageById`, no lock), so a purged one answers `purged` with nothing of it.
//
// R3 T094 (SRS DEC-137, FR-SESS-22, FR-ADMIN-4 as amended; FR-518; ADR 0015 and NFR-COMP-3 as amended;
// the note items 50ب5): THE BLOCK. `chat.block` and `chat.unblock` by a party of the enrollment, any
// status; a stranger and the other gender `NOT_FOUND` as every chat call. The enrollment is read with
// no lock to learn its parties, then both parties' `users` rows are locked in one call (a block
// references both: `003:T005` rule 2), then the enrollment, and the parties read again under them
// (rule 1). A block inserts one `chat_blocks` row naming the blocker and the other party, unless one
// of the caller's already stands (then nothing is written and it is answered); while
// `chat_block_enabled` is off a new block is refused `CONFLICT` `feature_off` and a standing one
// stays. A lift writes the lift's instant on the caller's own standing block, never the other
// party's, the switch on or off. Neither is keyed: each answers the state it leaves. While any block
// stands on the chat, `chat.send` and the upload refuse either party's message `FORBIDDEN`, cause
// `chat_blocked`, the blocker's own included, nothing written, one line; the standing blocks are read
// under the enrollment's lock, which every block and lift also holds, so a send and a block never
// interleave. A block touches no session, no room and no enrollment: it writes its row alone.
// `chat.list` says a standing block, whether it is the caller's, and whether a new block can be made.
// THE ADMINISTRATOR (`createChatBlockAdministration`): a user's or an enrollment's blocks, a page of
// `admin_list_page_size` newest first; and the lift of a standing block, the block's enrollment
// locked first and the block read again under it, its lift naming the administrator (the reason is
// the audit entry's, written by the router).
import {
  type ChatBlockInput,
  type ChatBlockOutput,
  type ChatAttachmentLinkInput,
  type ChatAttachmentLinkOutput,
  type ChatAttachmentMime,
  type ChatListInput,
  type ChatListOutput,
  type ChatMessage,
  type ChatSendInput,
  type ChatSendOutput,
  chatSendOutput,
} from '@ijazah/contracts';
import type {
  ChatBlockLiftInput,
  ChatBlockRecord,
  ChatBlocksOfEnrollmentInput,
  ChatBlocksOfUserInput,
  ChatBlocksPage,
} from '@ijazah/contracts/admin';
import { addSeconds } from '@ijazah/time';
import { z } from 'zod';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import {
  DomainError,
  type ErrorCode,
  type FieldIssue,
} from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { LivePublisher } from '../../platform/live/live-publisher.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { StoragePort } from '../../platform/ports/storage/storage.port.js';
import { DOCUMENT_LINK_TTL_SETTING, documentLinkTtl } from '../../platform/settings/keys.js';
import { programmeEnabled } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { sessionPartiesOf } from '../identity/index.js';
import {
  attachmentOf,
  blockById,
  blocksPage,
  type ChatBlockRow,
  type ChatBlocksOwner,
  insertBlock,
  liftBlock,
  lockBlockEnrollment,
  lockParties,
  type NewChatBlock,
  standingBlocksOf,
  type StandingChatBlock,
  type ChatAttachmentRow,
  type ChatMessageRow,
  type ChatPageQuery,
  insertAttachment,
  insertMessage,
  lockSender,
  messageById,
  messagePage,
  type NewChatAttachment,
  type NewChatMessage,
} from './chat.repository.js';

/** The settings key of a page of the chat (SRS §3.14 «Chat page size (messages)», FR-491). */
export const CHAT_PAGE_SIZE_SETTING = 'chat_page_size';

const positiveWhole = z.int().positive();

/** `enrollments.status` (ERD §5), written out: only a repository may import the database client. */
export type ChatEnrollmentStatus =
  'pending_payment' | 'confirmed' | 'completed' | 'terminated_no_show' | 'cancelled';

/** What the chat decides on of an enrollment: its status and its two parties. */
export interface ChatEnrollmentTerms {
  readonly id: string;
  readonly status: ChatEnrollmentStatus;
  readonly studentUserId: string;
  readonly teacherUserId: string;
}

/**
 * What the chat asks of booking (R-301): booking's `EnrollmentSide` answers it, bound by `main.ts`.
 * `enrollmentFor` takes no lock; `lockEnrollments` locks the rows `FOR UPDATE`, id order.
 */
export interface ChatEnrollments {
  enrollmentFor(tx: Transaction, id: string): Promise<ChatEnrollmentTerms | null>;
  lockEnrollments(tx: Transaction, ids: readonly string[]): Promise<void>;
}

/** A party's record as the gender check reads it. */
export interface ChatPartyRecord {
  readonly gender: 'male' | 'female';
}

/** Every query the chat procedures make, each on the caller's transaction. */
export interface ChatStore {
  partiesOf(
    tx: Transaction,
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, ChatPartyRecord>>;
  lockSender(tx: Transaction, userId: string): Promise<void>;
  messagePage(tx: Transaction, query: ChatPageQuery): Promise<ChatMessageRow[]>;
  insertMessage(tx: Transaction, row: NewChatMessage): Promise<ChatMessageRow>;
  /** T175: a message by its id, or null; no lock (`chat.send`'s replay). */
  messageById(tx: Transaction, messageId: string): Promise<ChatMessageRow | null>;
  /** T038: a message's document, its enrollment and its purge, or null when there is no message. */
  attachmentOf(tx: Transaction, messageId: string): Promise<ChatAttachmentRow | null>;
  /** T038: a document's message, inserted. */
  insertAttachment(tx: Transaction, row: NewChatAttachment): Promise<ChatMessageRow>;
  /** R3 T094: both parties' `users` rows, `FOR UPDATE`, id order, in one call. */
  lockParties(tx: Transaction, userIds: readonly string[]): Promise<void>;
  /** R3 T094: the enrollment's standing blocks; no lock of their own. */
  standingBlocksOf(tx: Transaction, enrollmentId: string): Promise<StandingChatBlock[]>;
  /** R3 T094: a block, inserted. */
  insertBlock(tx: Transaction, row: NewChatBlock): Promise<void>;
  /** R3 T094: a standing block lifted; true when this call lifted it. */
  liftBlock(
    tx: Transaction,
    lift: {
      readonly blockId: string;
      readonly liftedAt: Date;
      readonly liftedByAdminId: string | null;
    },
  ): Promise<boolean>;
}

/** The chat's repository and identity's entry, as the services use them by default. */
export const chatStore: ChatStore = {
  partiesOf: sessionPartiesOf,
  lockSender,
  messagePage,
  insertMessage,
  messageById,
  attachmentOf,
  insertAttachment,
  lockParties,
  standingBlocksOf,
  insertBlock,
  liftBlock,
};

export interface ChatCaller {
  readonly userId: string;
}

export interface ChatServices {
  list(caller: ChatCaller, input: ChatListInput, log: Logger): Promise<ChatListOutput>;
  /** T066: `live` is the request's after-commit list (`ctx.live`), the message's `chat` events added to it. */
  send(
    caller: ChatCaller,
    input: ChatSendInput,
    log: Logger,
    live: LivePublisher,
  ): Promise<ChatSendOutput>;
  /** R3 T094: the caller's block of the enrollment's chat; answers whether it stands. */
  block(caller: ChatCaller, input: ChatBlockInput, log: Logger): Promise<ChatBlockOutput>;
  /** R3 T094: the lift of the caller's own block of the enrollment's chat. */
  unblock(caller: ChatCaller, input: ChatBlockInput, log: Logger): Promise<ChatBlockOutput>;
  /** T038: a signed link to a message's document, valid `document_link_ttl_seconds`. */
  attachmentLink(
    caller: ChatCaller,
    input: ChatAttachmentLinkInput,
    log: Logger,
  ): Promise<ChatAttachmentLinkOutput>;
}

export interface ChatDependencies {
  readonly transactions: Transactions;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  readonly settings: SettingsReader;
  readonly enrollments: ChatEnrollments;
  readonly store?: ChatStore;
  /** The database's clock on the transaction (`clock_timestamp()`). */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  /** T038: the storage port's signed links (R-SEC-3). */
  readonly storage: Pick<StoragePort, 'temporaryLink'>;
  /** T038: the process's clock, from which a link's `expiresAt` is told (as `documentLinkFor`). */
  readonly now?: () => Date;
}

/** Why a chat call was refused, as its log line names it. */
export type ChatRefusalReason =
  | 'not_a_party'
  | 'gender_differs'
  | 'not_confirmed'
  // T089: a file while `chat_attachments_enabled` is off.
  | 'feature_off'
  // T038: `chat.attachmentLink`'s.
  | 'no_message'
  | 'purged'
  | 'no_attachment'
  // R3 T094: a message while a block stands; an administrator's lift of a block that is not.
  | 'chat_blocked'
  | 'no_block';

export interface ChatRefusalIds {
  readonly enrollmentId?: string;
  readonly userId?: string;
  /** R3 T094: the block an administrator names, and the administrator. */
  readonly blockId?: string;
  readonly adminId?: string;
  /** T038: the message `chat.attachmentLink` names. */
  readonly messageId?: string;
}

/** The ids of a call on an enrollment's chat. */
export interface ChatEnrollmentIds extends ChatRefusalIds {
  readonly enrollmentId: string;
  readonly userId: string;
}

/**
 * Logs the refusal with ids and its reason only, and answers the error to throw, marked as logged
 * so the handler's one-place refusal log writes no second line.
 */
export function chatRefusal(
  log: Logger,
  ids: ChatRefusalIds,
  errorCode: ErrorCode,
  reason: ChatRefusalReason,
  details?: readonly FieldIssue[],
): DomainError {
  log.info({ ...ids, errorCode, reason }, 'A chat call was refused');
  return markRefusalLogged(
    new DomainError(errorCode, undefined, details === undefined ? {} : { details }),
  );
}

/** T089: the switch of the chat's files (SRS §3.14, DEC-129): 1 on, 0 off. */
export const CHAT_ATTACHMENTS_SETTING = 'chat_attachments_enabled';

/** T089: whether the chat's files are turned on, read on every call; a missing row fails closed. */
export async function chatAttachmentsOn(settings: SettingsReader): Promise<boolean> {
  return (await settings.read(CHAT_ATTACHMENTS_SETTING, programmeEnabled)) === 1;
}

/** R3 T094: the switch of the chat's block (SRS §3.14, DEC-137): 1 on, 0 off. */
export const CHAT_BLOCK_SETTING = 'chat_block_enabled';

/** R3 T094: whether a new block may be made, read on every call; a missing row fails closed. */
export async function chatBlockOn(settings: SettingsReader): Promise<boolean> {
  return (await settings.read(CHAT_BLOCK_SETTING, programmeEnabled)) === 1;
}

/** R3 T094: the enrollment's other party. */
function otherParty(terms: ChatEnrollmentTerms, userId: string): string {
  return terms.studentUserId === userId ? terms.teacherUserId : terms.studentUserId;
}

/** A message as the caller reads it: `mine` from the sender, a purged one with nothing of it. */
export function chatMessageOf(row: ChatMessageRow, userId: string): ChatMessage {
  const common = {
    messageId: row.id,
    mine: row.senderUserId === userId,
    sentAt: row.sentAt.toISOString(),
  };
  if (row.purgedAt !== null) return { ...common, purged: true };
  return {
    ...common,
    ...(row.body === null ? {} : { body: row.body }),
    ...(row.attachmentFilename === null || row.attachmentMime === null
      ? {}
      : {
          attachment: {
            filename: row.attachmentFilename,
            mime: row.attachmentMime as ChatAttachmentMime,
            // 002:T242.
            ...(row.attachmentSizeBytes === null ? {} : { size: row.attachmentSizeBytes }),
          },
        }),
    purged: false,
  };
}

/**
 * T066: the message's `chat` event added for each of the enrollment's two parties, the sender first,
 * `mine` computed for each, to be sent once the caller's transaction has committed.
 */
export function tellParties(
  live: LivePublisher,
  terms: Pick<ChatEnrollmentTerms, 'id' | 'studentUserId' | 'teacherUserId'>,
  row: ChatMessageRow,
): void {
  const other =
    row.senderUserId === terms.studentUserId ? terms.teacherUserId : terms.studentUserId;
  for (const recipient of [row.senderUserId, other]) {
    live.afterCommit([recipient], {
      type: 'chat',
      enrollmentId: terms.id,
      message: chatMessageOf(row, recipient),
    });
  }
}

const SEND_SCOPE = 'chat.send';

export function createChatServices({
  transactions,
  idempotency,
  settings,
  enrollments,
  store = chatStore,
  clock = clockTimestamp,
  storage,
  now = () => new Date(),
}: ChatDependencies): ChatServices {
  const { participantOf, lockedParticipantOf, lockedPartyOf } = createChatAccess({
    enrollments,
    store,
  });

  return {
    list: async ({ userId }, { enrollmentId, cursor }, log) => {
      const pageSize = await settings.read(CHAT_PAGE_SIZE_SETTING, positiveWhole);
      const blockOn = await chatBlockOn(settings);
      return transactions.run(async (tx) => {
        await participantOf(tx, { enrollmentId, userId }, log);
        const rows = await store.messagePage(tx, {
          enrollmentId,
          before: cursor,
          take: pageSize + 1,
        });
        // R3 T094: the standing blocks, read with the page and no lock (a hint; the send decides).
        const standing = await store.standingBlocksOf(tx, enrollmentId);
        const byMe = standing.some((row) => row.blockerUserId === userId);
        const page = rows.slice(0, pageSize);
        const last = page.at(-1);
        const messages = page.map((row) => chatMessageOf(row, userId));
        return {
          messages,
          ...(rows.length > pageSize && last !== undefined ? { nextCursor: last.id } : {}),
          ...(standing.length === 0 ? {} : { block: { byMe } }),
          blockEnabled: blockOn && !byMe,
        };
      });
    },

    // R3 T094: the switch read first; the caller's own standing block answered, never doubled.
    block: async ({ userId }, { enrollmentId }, log) => {
      const on = await chatBlockOn(settings);
      return transactions.run(async (tx) => {
        const ids = { enrollmentId, userId };
        const terms = await lockedPartyOf(tx, ids, log);
        const standing = await store.standingBlocksOf(tx, enrollmentId);
        if (standing.some((row) => row.blockerUserId === userId)) return { blockedByMe: true };
        if (!on) {
          throw chatRefusal(log, ids, 'CONFLICT', 'feature_off', [
            { path: 'cause', code: 'feature_off' },
          ]);
        }
        await store.insertBlock(tx, {
          enrollmentId,
          blockerUserId: userId,
          blockedUserId: otherParty(terms, userId),
          blockedAt: await clock(tx),
        });
        return { blockedByMe: true };
      });
    },

    // R3 T094: the caller's own standing block lifted, the switch on or off; none, nothing written.
    unblock: async ({ userId }, { enrollmentId }, log) =>
      transactions.run(async (tx) => {
        await lockedPartyOf(tx, { enrollmentId, userId }, log);
        const own = (await store.standingBlocksOf(tx, enrollmentId)).find(
          (row) => row.blockerUserId === userId,
        );
        if (own !== undefined) {
          await store.liftBlock(tx, {
            blockId: own.id,
            liftedAt: await clock(tx),
            liftedByAdminId: null,
          });
        }
        return { blockedByMe: false };
      }),

    // T175: the key stores the message's id; the first call answers the message it wrote, a replay
    // the message read again by that id. Either is parsed by the contract's schema on its way out.
    send: async ({ userId }, { idempotencyKey, ...asked }, log, live) => {
      const sent: { message?: ChatMessage } = {};
      const { messageId } = await idempotency.run(
        { scope: SEND_SCOPE, key: idempotencyKey, actorId: userId, input: asked },
        async (tx) => {
          const ids = { enrollmentId: asked.enrollmentId, userId };
          const terms = await lockedParticipantOf(tx, ids, log);
          const sentAt = await clock(tx);
          const row = await store.insertMessage(tx, {
            enrollmentId: asked.enrollmentId,
            senderUserId: userId,
            body: asked.body,
            sentAt,
          });
          // T066: inside the keyed effect, so a replay adds nothing.
          tellParties(live, terms, row);
          sent.message = chatMessageOf(row, userId);
          return { messageId: row.id };
        },
      );
      return chatSendOutput.parse(
        sent.message ??
          (await transactions.run(async (tx) => {
            const row = await store.messageById(tx, messageId);
            if (row === null) {
              throw chatRefusal(log, { messageId, userId }, 'NOT_FOUND', 'no_message');
            }
            return chatMessageOf(row, userId);
          })),
      );
    },

    // T038: the message and its enrollment's parties read with no lock (the note under T037, Q3
    // (a)); the link minted after the commit, so no transaction waits on the storage port.
    attachmentLink: async ({ userId }, { messageId }, log) => {
      const ttl = await settings.read(DOCUMENT_LINK_TTL_SETTING, documentLinkTtl);
      const key = await transactions.run(async (tx) => {
        const found = await store.attachmentOf(tx, messageId);
        if (found === null)
          throw chatRefusal(log, { messageId, userId }, 'NOT_FOUND', 'no_message');
        const ids = { enrollmentId: found.enrollmentId, messageId, userId };
        await participantOf(tx, ids, log);
        if (found.purgedAt !== null) throw chatRefusal(log, ids, 'NOT_FOUND', 'purged');
        if (found.attachmentKey === null) {
          throw chatRefusal(log, ids, 'NOT_FOUND', 'no_attachment');
        }
        return found.attachmentKey;
      });
      const url = await storage.temporaryLink(key, ttl);
      return { url, expiresAt: addSeconds(now(), ttl) };
    },
  };
}

/**
 * Who may read or write an enrollment's chat, shared by the procedures and T038's upload and link:
 * `participantOf` reads with no lock (the reads); `lockedParticipantOf` refuses a stranger before any
 * lock, then locks the sender's `users` row and the enrollment, reads both again under them and
 * refuses any status but `confirmed` `CHAT_CLOSED` (the sending paths).
 */
export function createChatAccess({
  enrollments,
  store,
}: {
  readonly enrollments: ChatEnrollments;
  readonly store: Pick<ChatStore, 'partiesOf' | 'lockSender' | 'lockParties' | 'standingBlocksOf'>;
}): {
  participantOf(tx: Transaction, ids: ChatEnrollmentIds, log: Logger): Promise<ChatEnrollmentTerms>;
  /** T038: `participantOf` and the status `confirmed`, with no lock (the upload's check before storing). */
  openParticipantOf(
    tx: Transaction,
    ids: ChatEnrollmentIds,
    log: Logger,
  ): Promise<ChatEnrollmentTerms>;
  lockedParticipantOf(
    tx: Transaction,
    ids: ChatEnrollmentIds,
    log: Logger,
  ): Promise<ChatEnrollmentTerms>;
  /**
   * R3 T094: the block's and the lift's: a stranger refused before any lock, then both parties'
   * `users` rows and the enrollment locked and read again under them; any status.
   */
  lockedPartyOf(tx: Transaction, ids: ChatEnrollmentIds, log: Logger): Promise<ChatEnrollmentTerms>;
} {
  /** The enrollment when the caller is one of its parties; NOT_FOUND otherwise. */
  async function partyEnrollment(
    tx: Transaction,
    ids: ChatEnrollmentIds,
    log: Logger,
  ): Promise<ChatEnrollmentTerms> {
    const terms = await enrollments.enrollmentFor(tx, ids.enrollmentId);
    if (
      terms === null ||
      (terms.studentUserId !== ids.userId && terms.teacherUserId !== ids.userId)
    ) {
      throw chatRefusal(log, ids, 'NOT_FOUND', 'not_a_party');
    }
    return terms;
  }

  /** The two parties' genders compared by the server's records; the other gender NOT_FOUND. */
  async function sameGender(
    tx: Transaction,
    terms: ChatEnrollmentTerms,
    ids: ChatEnrollmentIds,
    log: Logger,
  ): Promise<void> {
    const parties = await store.partiesOf(tx, [terms.studentUserId, terms.teacherUserId].sort());
    const own = parties.get(ids.userId);
    const other = parties.get(
      terms.studentUserId === ids.userId ? terms.teacherUserId : terms.studentUserId,
    );
    if (own === undefined) throw chatRefusal(log, ids, 'NOT_FOUND', 'not_a_party');
    if (other !== undefined && other.gender !== own.gender) {
      throw chatRefusal(log, ids, 'NOT_FOUND', 'gender_differs');
    }
  }

  /** Any status but `confirmed`, a pending one included, `CHAT_CLOSED` (F17). */
  function open(terms: ChatEnrollmentTerms, ids: ChatEnrollmentIds, log: Logger): void {
    if (terms.status !== 'confirmed') throw chatRefusal(log, ids, 'CHAT_CLOSED', 'not_confirmed');
  }

  /** R3 T094: any block standing on the chat, the caller's own included, `FORBIDDEN` `chat_blocked`. */
  async function notBlocked(tx: Transaction, ids: ChatEnrollmentIds, log: Logger): Promise<void> {
    if ((await store.standingBlocksOf(tx, ids.enrollmentId)).length > 0) {
      throw chatRefusal(log, ids, 'FORBIDDEN', 'chat_blocked', [
        { path: 'cause', code: 'chat_blocked' },
      ]);
    }
  }

  const participantOf = async (
    tx: Transaction,
    ids: ChatEnrollmentIds,
    log: Logger,
  ): Promise<ChatEnrollmentTerms> => {
    const terms = await partyEnrollment(tx, ids, log);
    await sameGender(tx, terms, ids, log);
    return terms;
  };

  return {
    participantOf,
    openParticipantOf: async (tx, ids, log) => {
      const terms = await participantOf(tx, ids, log);
      open(terms, ids, log);
      await notBlocked(tx, ids, log);
      return terms;
    },
    lockedParticipantOf: async (tx, ids, log) => {
      await partyEnrollment(tx, ids, log);
      await store.lockSender(tx, ids.userId);
      await enrollments.lockEnrollments(tx, [ids.enrollmentId]);
      const terms = await participantOf(tx, ids, log);
      open(terms, ids, log);
      await notBlocked(tx, ids, log);
      return terms;
    },
    lockedPartyOf: async (tx, ids, log) => {
      const read = await partyEnrollment(tx, ids, log);
      await store.lockParties(tx, [read.studentUserId, read.teacherUserId].sort());
      await enrollments.lockEnrollments(tx, [ids.enrollmentId]);
      return participantOf(tx, ids, log);
    },
  };
}

// ---------------------------------------------------------------------------------------------
// R3 T094: the administrator's blocks (SRS FR-ADMIN-4 as amended; FR-518), on the administrator
// kind's transaction.
// ---------------------------------------------------------------------------------------------

/** R3 T094: the page size of an administrator's lists (`admin_list_page_size`). */
export const ADMIN_LIST_PAGE_SIZE_SETTING = 'admin_list_page_size';

/** What the administrator's reads and lift ask of the chat's repository. */
export interface ChatBlockAdminStore {
  blocksPage(
    tx: Transaction,
    owner: ChatBlocksOwner,
    before: string | undefined,
    take: number,
  ): Promise<ChatBlockRow[]>;
  blockById(tx: Transaction, blockId: string): Promise<ChatBlockRow | null>;
  lockBlockEnrollment(tx: Transaction, enrollmentId: string): Promise<void>;
  liftBlock: ChatStore['liftBlock'];
}

export const chatBlockAdminStore: ChatBlockAdminStore = {
  blocksPage,
  blockById,
  lockBlockEnrollment,
  liftBlock,
};

/** The administrator's reads of the chat's blocks, and his lift. */
export interface ChatBlockAdministration {
  ofUser(tx: Transaction, input: ChatBlocksOfUserInput): Promise<ChatBlocksPage>;
  ofEnrollment(tx: Transaction, input: ChatBlocksOfEnrollmentInput): Promise<ChatBlocksPage>;
  /** `lifted` false when the block had already been lifted: nothing written, nothing to audit. */
  lift(
    tx: Transaction,
    adminId: string,
    input: ChatBlockLiftInput,
    log: Logger,
  ): Promise<{ readonly lifted: boolean; readonly block: ChatBlockRecord }>;
}

export interface ChatBlockAdministrationDependencies {
  readonly settings: SettingsReader;
  readonly store?: ChatBlockAdminStore;
  readonly clock?: (tx: Transaction) => Promise<Date>;
}

/** A block as the administrator reads it. */
export function chatBlockRecordOf(row: ChatBlockRow): ChatBlockRecord {
  const liftedBy: NonNullable<ChatBlockRecord['liftedBy']> =
    row.liftedByAdminId === null ? 'blocker' : 'admin';
  return {
    blockId: row.id,
    enrollmentId: row.enrollmentId,
    blockerUserId: row.blockerUserId,
    blockedUserId: row.blockedUserId,
    blockedAt: row.blockedAt.toISOString(),
    ...(row.liftedAt === null
      ? {}
      : {
          liftedAt: row.liftedAt.toISOString(),
          liftedBy,
        }),
  };
}

export function createChatBlockAdministration({
  settings,
  store = chatBlockAdminStore,
  clock = clockTimestamp,
}: ChatBlockAdministrationDependencies): ChatBlockAdministration {
  async function page(
    tx: Transaction,
    owner: ChatBlocksOwner,
    cursor: string | undefined,
  ): Promise<ChatBlocksPage> {
    const size = await settings.read(ADMIN_LIST_PAGE_SIZE_SETTING, positiveWhole);
    const rows = await store.blocksPage(tx, owner, cursor, size + 1);
    const shown = rows.slice(0, size);
    const last = shown.at(-1);
    return {
      blocks: shown.map(chatBlockRecordOf),
      ...(rows.length > size && last !== undefined ? { nextCursor: last.id } : {}),
    };
  }

  return {
    ofUser: (tx, { targetUserId, cursor }) => page(tx, { userId: targetUserId }, cursor),
    ofEnrollment: (tx, { enrollmentId, cursor }) => page(tx, { enrollmentId }, cursor),
    // The block read with no lock to learn its enrollment, the enrollment locked, the block read
    // again under it (rule 1), lifted while it stands, and read once more for the answer.
    lift: async (tx, adminId, { blockId }, log) => {
      const ids = { blockId, adminId };
      const found = await store.blockById(tx, blockId);
      if (found === null) throw chatRefusal(log, ids, 'NOT_FOUND', 'no_block');
      await store.lockBlockEnrollment(tx, found.enrollmentId);
      const locked = await store.blockById(tx, blockId);
      if (locked === null) throw chatRefusal(log, ids, 'NOT_FOUND', 'no_block');
      if (locked.liftedAt !== null) return { lifted: false, block: chatBlockRecordOf(locked) };
      const lifted = await store.liftBlock(tx, {
        blockId,
        liftedAt: await clock(tx),
        liftedByAdminId: adminId,
      });
      const after = await store.blockById(tx, blockId);
      if (after === null) throw chatRefusal(log, ids, 'NOT_FOUND', 'no_block');
      return { lifted, block: chatBlockRecordOf(after) };
    },
  };
}
