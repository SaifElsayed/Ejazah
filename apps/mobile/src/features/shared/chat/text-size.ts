// T261 (FR-219; SRS DEC-171): how large the chat's messages are drawn: small, medium (the design's) or
// large, chosen on «حسابي» and kept on the phone as the appearance is (design/theme.tsx). It
// changes the messages alone; the rest of the app keeps its sizes.
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

export const CHAT_TEXT_SIZES = ['small', 'medium', 'large'] as const;
export type ChatTextSize = (typeof CHAT_TEXT_SIZES)[number];

/** The step of the text ramp a message is drawn in. */
export const CHAT_TEXT_STEP = {
  small: 'chat-small',
  medium: 'body',
  large: 'chat-large',
} as const satisfies Record<ChatTextSize, string>;

const KEPT = 'ijazah.choice.chat-text-size';
const keptOptions: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

export function isChatTextSize(value: string | null): value is ChatTextSize {
  return CHAT_TEXT_SIZES.some((size) => size === value);
}

/** The kept choice; nothing kept, a value it does not know, or a store it cannot read is the design's. */
function keptSize(): ChatTextSize {
  try {
    const kept = SecureStore.getItem(KEPT, keptOptions);
    return isChatTextSize(kept) ? kept : 'medium';
  } catch {
    return 'medium';
  }
}

let current: ChatTextSize = keptSize();
const listeners = new Set<() => void>();

/** The person's choice. */
export function getChatTextSize(): ChatTextSize {
  return current;
}

/** Keeps `next` on the phone and applies it at once; a store that cannot be written still applies it. */
export function chooseChatTextSize(next: ChatTextSize): void {
  try {
    SecureStore.setItem(KEPT, next, keptOptions);
  } catch {
    console.warn('The chat text size could not be kept on the phone.');
  }
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The person's choice, re-rendering on a change. */
export function useChatTextSize(): ChatTextSize {
  return useSyncExternalStore(subscribe, getChatTextSize, getChatTextSize);
}
