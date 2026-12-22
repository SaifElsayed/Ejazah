// T038 of specs/004-sessions: `POST /uploads/chat`, the upload route's third use (FR-489, FR-490;
// R-SEC-3, R-SEC-4; research R-314; contracts/app-surface.md, "`chat`"; contracts/kernel.md, the row
// «`chat.send`, `POST /uploads/chat`»; the notes under T038), taking a file of any type since its
// T086 (FR-489, FR-490 as amended on 2026-12-08; ADR 0029).
//
// Behind the user bearer of an active account (a suspended or banned one `ACCOUNT_RESTRICTED`, as
// the participant kind refuses it), one file of the kind `chat`, limited by its size alone
// (`upload_max_bytes`, `rate_limit_upload`), its type decided by its content through the kernel's
// guard. Then, in this order:
//
//   1. the fields `enrollmentId` and `filename` validated against the contract, before any read;
//   2. the enrollment and its two parties read with no lock (a stranger, a nonexistent enrollment
//      and the other gender `NOT_FOUND`; any status but `confirmed` `CHAT_CLOSED`), so a refused
//      upload stores nothing and takes no turn of the image line;
//      R3 T094 (SRS FR-SESS-22; FR-518): while a block stands on the chat, either party's file
//      `FORBIDDEN`, cause `chat_blocked`, the blocker's own included, logged as every chat refusal,
//      and read again under step 5's locks;
//      T089 (SRS §3.14, DEC-129): then, while the switch `chat_attachments_enabled` is off, `CONFLICT`,
//      `feature_off`, as the time changes' switches refuse (006:T041), logged as every chat refusal;
//   3. the file made the one the chat stores (chat-file.ts): a JPEG or PNG without its metadata, in
//      its turn of that line, or refused;
//   4. it stored under a server-minted private key, `chat/<uuid>.<extension>`, and the type its
//      content decides. Steps 3 and 4 run outside any transaction, so no lock waits on either;
//   5. in one transaction, the sender's `users` row then the enrollment locked and read again, the
//      same refusals, the message inserted with the key, the name and the type (the third
//      analysis, L-B);
//   6. a refusal or a failure after step 4 removes the stored file, so no key names a file nobody
//      owns (as the documents route does).
//
// The answer is the message, its attachment's name and type and its instant, never the key; the
// document is read through `chat.attachmentLink`'s signed link (R-SEC-3). Each refusal of a photo, one
// that cannot be cleaned (`cause`) or the image line's (`errorCode`, `reason`), writes one info line
// beside the uploader's and the enrollment's ids (the note under T038, §4) through the route's refusal
// hook: never the file's name or any of its content.
//
// T066 of specs/004-sessions (FR-427; research R-324, items 4 to 6; the note under T066, Q3 (a)):
// inside step 5's transaction, one `chat` event for each of the enrollment's two parties as the
// locks read them, `mine` computed for each, added to the upload's own after-commit list
// (`AcceptedUpload.live`), which the route sends once this handler resolves and drops when it
// throws. No log line names the document (R-SEC-2).
//
// 002:T242 (diff C G15; the owner's Q8 (a) and Q9 (a)): the message keeps the stored file's size. With
// the optional field `idempotencyKey` the upload goes through the kernel's idempotency, its outcome
// the message's id and its request the enrollment, the name and the file's digest: a key already
// completed answers its message before step 2, nothing stored; else step 5 is the keyed effect, and
// when a twin committed first the copy this request stored is removed and the twin's message
// answered. A message purged since answers `NOT_FOUND`. With no key, as an installed app sends it,
// every upload is its own message, as before.
import { createHash, randomUUID } from 'node:crypto';

import { chatUploadFields, type ChatUploadOutput, chatUploadOutput } from '@ijazah/contracts';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type {
  IdempotencyService,
  IdempotentRequest,
} from '../../platform/idempotency/idempotency.service.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { StoragePort } from '../../platform/ports/storage/storage.port.js';
import type { NodeHandler } from '../../platform/web/route.js';
import { imageRefusalFields, type PhotoTurns } from '../identity/index.js';
import {
  type RefusedUpload,
  uploadRoute,
  type UploadRouteDependencies,
} from '../../surfaces/upload-route.js';
import { AttachmentRefusedError, chatFileOf } from './chat-file.js';
import type { ChatMessageRow } from './chat.repository.js';
import {
  chatAttachmentsOn,
  type ChatEnrollments,
  chatMessageOf,
  chatRefusal,
  type ChatStore,
  chatStore,
  createChatAccess,
  tellParties,
} from './chat.service.js';

/** Where the chat's documents are posted (contracts/app-surface.md, `POST /uploads/chat`). */
export const CHAT_UPLOAD_PATH = '/uploads/chat';

/** 002:T242: the upload's scope in the kernel's idempotency, and the outcome its key stores. */
const UPLOAD_SCOPE = 'uploads.chat';
type StoredUpload = { readonly messageId: string };

export interface ChatUploadDependencies extends UploadRouteDependencies {
  readonly storage: Pick<StoragePort, 'put' | 'remove'>;
  readonly transactions: Transactions;
  /** Booking's `EnrollmentSide`, bound by `main.ts` (R-301). */
  readonly enrollments: ChatEnrollments;
  /** The process's one image line (003:T081), shared with the photos and the signature routes. */
  readonly turns: Pick<PhotoTurns, 'take'>;
  /** R3 T094: and the chat's standing blocks, read before storing and again under the locks. */
  readonly store?: Pick<
    ChatStore,
    | 'partiesOf'
    | 'lockSender'
    | 'insertAttachment'
    | 'messageById'
    | 'standingBlocksOf'
    | 'lockParties'
  >;
  /** 002:T242: the kernel's idempotency, for an upload that carries a key. */
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run' | 'completed'>;
  /** The database's clock on the transaction (`clock_timestamp()`). */
  readonly clock?: (tx: Transaction) => Promise<Date>;
}

/** The validated fields; a refusal names the field and the issue, never the value. */
function fieldsOf(fields: ReadonlyMap<string, string>) {
  const parsed = chatUploadFields.safeParse({
    enrollmentId: fields.get('enrollmentId'),
    filename: fields.get('filename'),
    idempotencyKey: fields.get('idempotencyKey'),
  });
  if (parsed.success) return parsed.data;
  throw new DomainError('VALIDATION_FAILED', undefined, {
    details: parsed.error.issues.map(({ path, code }) => ({ path: String(path[0] ?? ''), code })),
  });
}

/** What the line of a refused photo says of the refusal; nothing for any other refusal. */
function refusalOf(error: unknown): object | undefined {
  if (error instanceof AttachmentRefusedError) {
    const { reason } = imageRefusalFields(error.cause);
    return { cause: error.refusal, ...(reason === undefined ? {} : { reason }) };
  }
  const refusal = imageRefusalFields(error);
  return refusal.reason === undefined ? undefined : refusal;
}

/** One line per refused photo: the uploader, the enrollment, and why. */
function logRefusal(error: unknown, { uploader, fields, log }: RefusedUpload): void {
  const refusal = refusalOf(error);
  if (refusal === undefined) return;
  log.info(
    { userId: uploader.userId, enrollmentId: fields.get('enrollmentId'), ...refusal },
    'A chat document was refused',
  );
}

export function createChatUploadRoute({
  storage,
  transactions,
  enrollments,
  turns,
  idempotency,
  store = chatStore,
  clock = clockTimestamp,
  ...dependencies
}: ChatUploadDependencies): NodeHandler {
  const { openParticipantOf, lockedParticipantOf } = createChatAccess({ enrollments, store });
  // The handler's refusal lines go to the route's logger: the request's is the hook's alone.
  const log: Logger = dependencies.log;

  const answerOf = (row: ChatMessageRow): ChatUploadOutput =>
    chatUploadOutput.parse(chatMessageOf(row, row.senderUserId));

  /** 002:T242: the message a completed key stored, as it stands now. */
  const answerStored = (messageId: string, userId: string): Promise<ChatUploadOutput> =>
    transactions.run(async (tx) => {
      const row = await store.messageById(tx, messageId);
      if (row === null) throw chatRefusal(log, { messageId, userId }, 'NOT_FOUND', 'no_message');
      if (row.purgedAt !== null) {
        throw chatRefusal(log, { messageId, userId }, 'NOT_FOUND', 'purged');
      }
      return answerOf(row);
    });

  return uploadRoute<'chat'>(dependencies, {
    kindOf: () => 'chat',
    refuses: ['suspended', 'banned'],
    refused: logRefusal,
    handle: async ({ uploader, type, bytes, fields, live }): Promise<ChatUploadOutput> => {
      const { enrollmentId, filename, idempotencyKey } = fieldsOf(fields);
      const ids = { enrollmentId, userId: uploader.userId };
      const request: IdempotentRequest | undefined =
        idempotencyKey === undefined
          ? undefined
          : {
              scope: UPLOAD_SCOPE,
              key: idempotencyKey,
              actorId: uploader.userId,
              input: {
                enrollmentId,
                filename,
                digest: createHash('sha256').update(bytes).digest('hex'),
              },
            };
      if (request !== undefined) {
        const done = await idempotency.completed<StoredUpload>(request);
        if (done !== undefined) return answerStored(done.messageId, uploader.userId);
      }
      await transactions.run((tx) => openParticipantOf(tx, ids, log));
      if (!(await chatAttachmentsOn(dependencies.guard.settings))) {
        throw chatRefusal(log, ids, 'CONFLICT', 'feature_off', [
          { path: 'cause', code: 'feature_off' },
        ]);
      }
      const file = await chatFileOf({ type, bytes, filename }, { turns, log });
      const key = `chat/${randomUUID()}.${file.extension}`;
      await storage.put(key, file.bytes, file.type);
      const removeStored = () =>
        storage.remove(key).catch(() => {
          // An orphan file: named by the ids alone, never its key (R-SEC-2).
          log.warn(ids, 'A refused chat document could not be removed from storage');
        });
      const insert = async (tx: Transaction): Promise<ChatMessageRow> => {
        const terms = await lockedParticipantOf(tx, ids, log);
        const sentAt = await clock(tx);
        const inserted = await store.insertAttachment(tx, {
          enrollmentId,
          senderUserId: uploader.userId,
          attachmentKey: key,
          attachmentFilename: filename,
          attachmentMime: file.type,
          attachmentSizeBytes: file.bytes.byteLength || null,
          sentAt,
        });
        tellParties(live, terms, inserted);
        return inserted;
      };
      const written: { row?: ChatMessageRow } = {};
      let messageId: string;
      try {
        if (request === undefined) {
          written.row = await transactions.run(insert);
          messageId = written.row.id;
        } else {
          ({ messageId } = await idempotency.run<StoredUpload>(request, async (tx) => {
            written.row = await insert(tx);
            return { messageId: written.row.id };
          }));
        }
      } catch (error: unknown) {
        await removeStored();
        throw error;
      }
      if (written.row !== undefined) return answerOf(written.row);
      // 002:T242: a twin under the same key committed first; its message stands, with its file.
      await removeStored();
      return answerStored(messageId, uploader.userId);
    },
  });
}
