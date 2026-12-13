// T051, T052: the `terms` route, opened by the sign-up's Terms sentence and the account tab.
// R1 T208 (SRS DEC-143; FR-127 as amended): it opens the Terms in an in-app browser tab, not a
// modal page or a WebView, then leaves itself (lib/legal-pages.ts); it draws nothing of its own.
import { useLegalPageRoute } from '../lib/legal-pages';

export default function TermsRoute() {
  useLegalPageRoute('terms');
  return null;
}
