// 002:T242 (diff C G12, the frame «المحادثة: رسالة لم تُرسل»; the owner's round 1, 12): the messages that
// did not go, kept in their thread under «لم تُرسل · اضغط لإعادة المحاولة» until sent again.
//
// They live in the query cache under the enrollment, read from nowhere and never collected, so they
// outlast the chat's screen while the app is open and go with everything else the account read when
// it signs out (`queries.clear()`, app/_layout.tsx). Each keeps the key it was first sent under: a
// message whose answer alone was lost is answered again by the server, never written twice.
import { type QueryClient, skipToken, useQuery } from '@tanstack/react-query';

import type { PickedChatFile } from './pick';

/** A message that did not go: its key, and its text or its file. */
export type UnsentMessage = {
  /** The idempotency key it was first sent under. */
  readonly key: string;
  /** On its way again. */
  readonly sending: boolean;
} & ({ readonly body: string } | { readonly file: PickedChatFile });

const unsentKey = (enrollmentId: string) => ['chat', 'unsent', { enrollmentId }] as const;

const NONE: readonly UnsentMessage[] = [];

/** The enrollment's messages that did not go, oldest first. */
export function useUnsent(enrollmentId: string): readonly UnsentMessage[] {
  const { data } = useQuery<readonly UnsentMessage[]>({
    queryKey: unsentKey(enrollmentId),
    queryFn: skipToken,
    initialData: NONE,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ?? NONE;
}

/** The kept message under `key` now, or undefined. */
export function unsentOf(
  queries: QueryClient,
  enrollmentId: string,
  key: string,
): UnsentMessage | undefined {
  return queries
    .getQueryData<readonly UnsentMessage[]>(unsentKey(enrollmentId))
    ?.find((kept) => kept.key === key);
}

/** Keeps `message`, in its place when it is kept already. */
export function keepUnsent(queries: QueryClient, enrollmentId: string, message: UnsentMessage) {
  change(queries, enrollmentId, (kept) =>
    kept.some(({ key }) => key === message.key)
      ? kept.map((held) => (held.key === message.key ? message : held))
      : [...kept, message],
  );
}

export function dropUnsent(queries: QueryClient, enrollmentId: string, key: string): void {
  change(queries, enrollmentId, (kept) => kept.filter((held) => held.key !== key));
}

/** Nothing once the cache was cleared: a failure after a sign-out leaves no text behind. */
function change(
  queries: QueryClient,
  enrollmentId: string,
  to: (kept: readonly UnsentMessage[]) => readonly UnsentMessage[],
): void {
  queries.setQueryData<readonly UnsentMessage[]>(unsentKey(enrollmentId), (kept) =>
    kept === undefined ? undefined : to(kept),
  );
}
