// 002:T267 (PR #185 r1 m9): every page is opened from here. A page takes a moment to come in, and the
// row under the finger still answers meanwhile: a quick second press opened a second copy, and going
// back showed the same page again. A press for the page just opened, within that moment, opens nothing.
import { type Href, router } from 'expo-router';

/** Longer than a page's own way in, shorter than a person's going back and pressing again. */
const SECOND_PRESS_MS = 600;

let last: { readonly address: string; readonly at: number } | null = null;

/** Opens `href` over the page shown; a second press for the same one opens nothing. */
export function openPage(href: Href): void {
  const address = JSON.stringify(href);
  const at = Date.now();
  if (last !== null && last.address === address && at - last.at < SECOND_PRESS_MS) return;
  last = { address, at };
  router.push(href);
}
