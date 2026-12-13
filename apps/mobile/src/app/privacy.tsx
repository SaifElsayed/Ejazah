// R3 T185: the `privacy` route, opened by the sign-up's Terms sentence and the account tab.
// R1 T208 (SRS DEC-143; NFR-COMP-2 as amended): it opens the privacy policy in an in-app browser
// tab, not a modal page or a WebView, then leaves itself (lib/legal-pages.ts); it draws nothing.
import { useLegalPageRoute } from '../lib/legal-pages';

export default function PrivacyRoute() {
  useLegalPageRoute('privacy');
  return null;
}
