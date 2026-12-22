// T045 of specs/004-sessions (FR-427, FR-488 to FR-491; contracts/app-surface.md, `chat` and `live`;
// research R-324): the chat's reads and writes, the same for both roles (R-MOBILE-3).
//
// THE PAGES. `chat.list` answers `chat_page_size` messages newest first and `nextCursor` while older
// ones follow. The first page is its own query, under `chatFirstPageKey`, the one the live channel
// reads again on each (re)start (`LIVE_QUERY_ROOTS`, lib/live-channel.ts) and the one `chat` events
// merge into; the older pages are an infinite query from the first page's cursor, read only on the
// person's ask and never again by the channel, since no event changes them. When the first page is
// read again and its cursor moves, the older pages start afresh from the new cursor, so no message
// falls between them. Both keys hold the enrollment inside an object, so a `session` or
// `enrollment` signal, which reads the screens whose keys name its ids (`keyHoldsAny`), never reads
// the chat: its messages come carried, not signalled (the `chat` row of app-surface.md's `live`).
//
// THE MERGE. While a chat is open its merge is one of the channel's open chats (`onChatEvent`); an
// event of its enrollment, the answer to the person's own send and the message an upload became are
// all placed in the first page by `messageId` (`mergeChatMessage`), each once. A message that comes
// while the first page is not read yet, or is being read, reads the page again rather than being
// placed in an answer about to replace it.
//
// THE WRITES. A text (`chat.send`) and a file (`POST /uploads/chat`, lib/client.ts, the server
// deciding its type by content) each go under a fresh idempotency key. T087: a file's size is compared
// with `platform.publicConfig`'s `uploadMaxBytes` first, since the upload reads the whole file into
// memory. 002:T242 (the owner's round 1, 12, in place of their decision of 2026-11-12, Q4, which had
// no retry): a message that did not go stays in the thread under «لم تُرسل · اضغط لإعادة المحاولة»
// (`unsent.ts`) and is sent again under its own key, once a press, so a lost answer leaves one
// message; RATE_LIMITED says its wait besides. What cannot go as it is (`canSendAgain`) says its words
// instead: a text stays in the field, a file is chosen again. A refusal `CHAT_CLOSED` reads the enrollment's screens again, so the screen becomes read-only as the server
// holds it. A document opens through `chat.attachmentLink`'s signed link in the system's browser.
//
// R3 T094 (FR-518): THE BLOCK. `chat.list` says a standing block, whether it is the person's, and
// whether a new block can be made (`blockEnabled`, the switch on and no block of theirs); a merge keeps
// both (`mergeChatMessage` keeps the page's fields). `chat.block` and `chat.unblock` are not keyed:
// each answers the state it leaves, and the first page is read again after it. A message refused
// `chat_blocked` reads the first page again too, so the composer gives way to the line.
import {
  CHAT_BODY_MAX_LENGTH,
  type ChatListOutput,
  chatListInput,
  type ChatMessage,
  type PublicConfig,
} from '@ijazah/contracts';
import {
  type QueryClient,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { openBrowserAsync } from 'expo-web-browser';
import { useEffect, useState } from 'react';

import { useApi } from '../../../lib/api';
import { errorCodeOf } from '../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../lib/error-message';
import { keyHoldsAny, onChatEvent } from '../../../lib/live-channel';
import {
  canSendAgain,
  chatErrorMessage,
  FileTooLarge,
  isChatBlocked,
  isRefusedFile,
} from './errors';
import { chatMessagesOf, mergeChatMessage, messageOfUpload } from './messages';
import { type ChatFileSource, pickChatFile } from './pick';
import { dropUnsent, keepUnsent, type UnsentMessage, unsentOf, useUnsent } from './unsent';

/** The open chat's first page: the channel's (re)start reads it again (lib/live-channel.ts). */
export const chatFirstPageKey = (enrollmentId: string) =>
  ['chat', 'first', { enrollmentId }] as const;

/** The pages older than the first page's `cursor`, read on the person's ask. */
export const chatOlderPagesKey = (enrollmentId: string, cursor: string | undefined) =>
  ['chat', 'older', { enrollmentId, cursor }] as const;

/** Whether `enrollmentId` can name an enrollment at all (the procedure's own input). */
function isChatEnrollmentId(enrollmentId: string): boolean {
  return chatListInput.safeParse({ enrollmentId }).success;
}

/** Places `message` in the enrollment's first page, or reads the page again when it cannot. */
function placeMessage(queries: QueryClient, enrollmentId: string, message: ChatMessage): void {
  const key = chatFirstPageKey(enrollmentId);
  const state = queries.getQueryState<ChatListOutput>(key);
  if (state?.data === undefined || state.fetchStatus === 'fetching') {
    void queries.invalidateQueries({ queryKey: key, exact: true });
    return;
  }
  queries.setQueryData<ChatListOutput>(key, (first) =>
    first === undefined ? first : mergeChatMessage(first, message),
  );
}

/** What the chat shows of its pages. */
export interface ChatPages {
  /** The first page has been read. */
  readonly loaded: boolean;
  /** Newest first, each message once. */
  readonly messages: readonly ChatMessage[];
  /** The first page's read failed, with its error. */
  readonly failed: boolean;
  readonly error: unknown;
  retry(): void;
  /** Older messages follow the ones shown. */
  readonly hasOlder: boolean;
  readonly loadingOlder: boolean;
  /** The last read of an older page failed, with its error; null otherwise. */
  readonly olderError: unknown;
  loadOlder(): void;
  /** R3 T094: a block standing on the chat, and whether it is the person's; undefined for none. */
  readonly block: { readonly byMe: boolean } | undefined;
  /** R3 T094: a new block can be made (the switch on and no block of the person's). */
  readonly blockEnabled: boolean;
}

/** The enrollment's chat, page by page, with the channel's `chat` events merged in. */
export function useChatPages(enrollmentId: string): ChatPages {
  const { client } = useApi();
  const queries = useQueryClient();
  const valid = isChatEnrollmentId(enrollmentId);
  const first = useQuery<ChatListOutput>({
    queryKey: chatFirstPageKey(enrollmentId),
    queryFn: () => client.api.chat.list.query({ enrollmentId }),
    enabled: valid,
  });
  const cursor = first.data?.nextCursor;
  const older = useInfiniteQuery({
    queryKey: chatOlderPagesKey(enrollmentId, cursor),
    queryFn: ({ pageParam }): Promise<ChatListOutput> =>
      client.api.chat.list.query({ enrollmentId, cursor: pageParam }),
    initialPageParam: cursor ?? '',
    getNextPageParam: (last) => last.nextCursor,
    // Read only when the person asks for older messages (`loadOlder`), never by itself.
    enabled: false,
  });
  useEffect(
    () =>
      onChatEvent((event) => {
        if (event.enrollmentId === enrollmentId) placeMessage(queries, enrollmentId, event.message);
      }),
    [queries, enrollmentId],
  );
  const hasOlder = cursor !== undefined && (older.data === undefined || older.hasNextPage);
  return {
    loaded: first.data !== undefined,
    messages: chatMessagesOf(first.data, older.data?.pages ?? []),
    failed: !valid || first.isError,
    error: first.error,
    retry: () => {
      if (valid) void first.refetch();
    },
    hasOlder,
    loadingOlder: older.isFetching,
    olderError: older.isError ? older.error : null,
    loadOlder: () => {
      if (hasOlder && !older.isFetching) void older.fetchNextPage();
    },
    block: first.data?.block,
    blockEnabled: first.data?.blockEnabled === true,
  };
}

/**
 * 002:T241 (the owner's round 1, 12): whether a message of the other party's came while the chat was
 * closed, for the room's dot. The first page is held beside the room and takes the channel's `chat`
 * events, and the channel's restart reads it again. What it held on entering is not new, and
 * `open`, while the chat is drawn, everything is seen.
 */
export function useChatUnread(enrollmentId: string | undefined, open: boolean): boolean {
  const { client } = useApi();
  const queries = useQueryClient();
  const id = enrollmentId ?? '';
  const first = useQuery<ChatListOutput>({
    queryKey: chatFirstPageKey(id),
    queryFn: () => client.api.chat.list.query({ enrollmentId: id }),
    enabled: isChatEnrollmentId(id),
  });
  useEffect(() => {
    // The open chat places its own events (`useChatPages`).
    if (open) return undefined;
    return onChatEvent((event) => {
      if (event.enrollmentId === id) placeMessage(queries, id, event.message);
    });
  }, [queries, id, open]);
  /** The newest message of theirs seen; undefined before the first read, null when there was none. */
  const [seen, setSeen] = useState<string | null | undefined>(undefined);
  if (first.data === undefined) return false;
  const newest = first.data.messages.find(({ mine }) => !mine)?.messageId ?? null;
  if ((seen === undefined || open) && seen !== newest) setSeen(newest);
  return !open && seen !== undefined && newest !== null && newest !== seen;
}

/** An action's state: on its way, and the words of its last failure. */
export interface ChatAction {
  readonly busy: boolean;
  readonly error: ErrorMessage | null;
}

/**
 * After a refusal `CHAT_CLOSED`, the enrollment's screens read again: the server has closed it.
 * R3 T094: after a refusal `chat_blocked`, the chat's first page read again: a block stands.
 */
function useClosedReread(enrollmentId: string): (error: unknown) => void {
  const queries = useQueryClient();
  return (error) => {
    if (isChatBlocked(error)) {
      void queries.invalidateQueries({ queryKey: chatFirstPageKey(enrollmentId), exact: true });
      return;
    }
    if (errorCodeOf(error) !== 'CHAT_CLOSED') return;
    void queries.invalidateQueries({
      predicate: (query) => keyHoldsAny(query.queryKey, [enrollmentId]),
    });
  };
}

/** What a message is before it goes: its key, and its text or its file. */
type Outgoing = UnsentMessage extends infer Kept
  ? Kept extends UnsentMessage
    ? Omit<Kept, 'sending'>
    : never
  : never;

/** 002:T242: sends a text or a file under its own key; the message it became. */
function useDeliver(enrollmentId: string): (message: Outgoing) => Promise<ChatMessage> {
  const { client } = useApi();
  return async (message) =>
    'body' in message
      ? client.api.chat.send.mutate({
          enrollmentId,
          body: message.body,
          idempotencyKey: message.key,
        })
      : messageOfUpload(
          await client.uploadChatDocument(
            enrollmentId,
            message.file.name,
            message.file,
            message.key,
          ),
        );
}

/** The words of a failure whose message stays in the thread: only a wait the line does not say. */
function besideTheThread(error: unknown): ErrorMessage | null {
  return errorCodeOf(error) === 'RATE_LIMITED' ? chatErrorMessage(error) : null;
}

/** 002:T242: the messages that did not go, and one press's resend of each. */
export interface ChatUnsent {
  /** Oldest first. */
  readonly messages: readonly UnsentMessage[];
  /** The words of the last resend's failure, when the message's own line does not say them. */
  readonly error: ErrorMessage | null;
  /** Sends the message again under its own key, once until it is answered. */
  retry(key: string): Promise<void>;
}

export function useChatUnsent(enrollmentId: string): ChatUnsent {
  const queries = useQueryClient();
  const closed = useClosedReread(enrollmentId);
  const deliver = useDeliver(enrollmentId);
  const [error, setError] = useState<ErrorMessage | null>(null);
  return {
    messages: useUnsent(enrollmentId),
    error,
    async retry(key) {
      const kept = unsentOf(queries, enrollmentId, key);
      if (kept === undefined || kept.sending) return;
      keepUnsent(queries, enrollmentId, { ...kept, sending: true });
      setError(null);
      try {
        placeMessage(queries, enrollmentId, await deliver(kept));
        dropUnsent(queries, enrollmentId, key);
      } catch (caught: unknown) {
        if (isRefusedFile(caught)) dropUnsent(queries, enrollmentId, key);
        else keepUnsent(queries, enrollmentId, { ...kept, sending: false });
        setError(canSendAgain(caught) ? besideTheThread(caught) : chatErrorMessage(caught));
        closed(caught);
      }
    },
  };
}

export interface ChatSend extends ChatAction {
  /** Whether `body` can be sent at all: 1 to 2000 characters once trimmed (the contract's). */
  canSend(body: string): boolean;
  /** Sends `body`; true once it is the thread's, sent or kept there; false when it was refused. */
  send(body: string): Promise<boolean>;
}

/** `chat.send` on the enrollment, keyed per message. */
export function useChatSend(enrollmentId: string): ChatSend {
  const deliver = useDeliver(enrollmentId);
  const queries = useQueryClient();
  const closed = useClosedReread(enrollmentId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorMessage | null>(null);
  const canSend = (body: string) => {
    const trimmed = body.trim();
    return trimmed.length > 0 && trimmed.length <= CHAT_BODY_MAX_LENGTH;
  };
  return {
    busy,
    error,
    canSend,
    async send(body) {
      const trimmed = body.trim();
      if (!canSend(trimmed)) return false;
      const message = { key: randomUUID(), body: trimmed };
      setBusy(true);
      setError(null);
      try {
        placeMessage(queries, enrollmentId, await deliver(message));
        return true;
      } catch (caught: unknown) {
        closed(caught);
        if (!canSendAgain(caught)) {
          setError(chatErrorMessage(caught));
          return false;
        }
        setError(besideTheThread(caught));
        keepUnsent(queries, enrollmentId, { ...message, sending: false });
        return true;
      } finally {
        setBusy(false);
      }
    },
  };
}

/** Whether the chat takes files: the attachments switch (T089), on unless the server says off. */
export function useChatAttachmentsOn(): boolean {
  const { client } = useApi();
  const config = useQuery<PublicConfig>({
    queryKey: ['platform', 'publicConfig'],
    queryFn: () => client.publicConfig(),
  });
  return config.data?.chatAttachments !== false;
}

/** A file the person picks from the camera or the files, sent to the enrollment's chat (T087). */
export function useChatAttach(
  enrollmentId: string,
): ChatAction & { attach(source: ChatFileSource): Promise<void> } {
  const { client } = useApi();
  const deliver = useDeliver(enrollmentId);
  const queries = useQueryClient();
  const closed = useClosedReread(enrollmentId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorMessage | null>(null);
  return {
    busy,
    error,
    async attach(source) {
      setError(null);
      try {
        const picked = await pickChatFile(source);
        if (picked === null) return;
        setBusy(true);
        // Before the upload reads the file: one over the limit could take the phone's whole memory.
        const { uploadMaxBytes } = await client.publicConfig();
        if (uploadMaxBytes !== undefined && (picked.sizeBytes ?? 0) > uploadMaxBytes) {
          throw new FileTooLarge();
        }
        const message = { key: randomUUID(), file: picked };
        try {
          placeMessage(queries, enrollmentId, await deliver(message));
        } catch (caught: unknown) {
          if (!canSendAgain(caught)) throw caught;
          setError(besideTheThread(caught));
          keepUnsent(queries, enrollmentId, { ...message, sending: false });
        }
      } catch (caught: unknown) {
        setError(chatErrorMessage(caught));
        closed(caught);
      } finally {
        setBusy(false);
      }
    },
  };
}

/** R3 T094: the person's block of the chat and its lift; true once the server has answered. */
export interface ChatBlock extends ChatAction {
  block(): Promise<boolean>;
  unblock(): Promise<boolean>;
}

/** `chat.block` and `chat.unblock` on the enrollment, the first page read again after each. */
export function useChatBlock(enrollmentId: string): ChatBlock {
  const { client } = useApi();
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorMessage | null>(null);
  const run = async (call: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await call();
      return true;
    } catch (caught: unknown) {
      setError(genericErrorKey(caught, 'common.state.actionError'));
      return false;
    } finally {
      setBusy(false);
      // Answered or refused (the switch turned off meanwhile), the page says what stands now.
      void queries.invalidateQueries({ queryKey: chatFirstPageKey(enrollmentId), exact: true });
    }
  };
  return {
    busy,
    error,
    block: () => run(() => client.api.chat.block.mutate({ enrollmentId })),
    unblock: () => run(() => client.api.chat.unblock.mutate({ enrollmentId })),
  };
}

/** A message's document, opened through its signed link (R-SEC-3). */
export function useOpenAttachment(): ChatAction & { open(messageId: string): Promise<void> } {
  const { client } = useApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorMessage | null>(null);
  return {
    busy,
    error,
    async open(messageId) {
      setBusy(true);
      setError(null);
      try {
        const link = await client.api.chat.attachmentLink.query({ messageId });
        await openBrowserAsync(link.url);
      } catch (caught: unknown) {
        setError(genericErrorKey(caught, 'common.state.actionError'));
      } finally {
        setBusy(false);
      }
    },
  };
}
