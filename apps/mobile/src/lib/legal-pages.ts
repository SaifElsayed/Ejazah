// R1 T208 (SRS DEC-143; FR-AUTH-11, NFR-COMP-2 as amended; FR-127 as amended): the Terms and the
// privacy policy open in an in-app browser tab (`expo-web-browser`), not a modal page or a WebView.
// The tab shows the server's own pages (`GET /terms`, `GET /privacy`, T051 and R3 T185), asked for in
// the app's language and scheme (T105's `&theme=`), so the text a person accepts is the one the
// server holds. Every link pushes the `terms` or `privacy` route (`app/terms.tsx`, `privacy.tsx`),
// and the route opens the tab and leaves itself (`useLegalPageRoute`); a screen that cannot push a
// route (R1 T205's landing, drawn in place of every route) opens the tab itself (`useOpenLegalPage`).
//
// 002:T267 (the owner, 2026-12-23): on the public site's address (`EXPO_PUBLIC_WEB_URL`), not the
// API's; a build that names no site opens the API's, where the same pages answer. 002:T290 (the owner,
// 2026-12-24): `&from=app` says that the app asks, and the policy then shows the support phone, which the
// site's own link to it does not.
import { router } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

import { useTheme } from '../design/theme';
import type { ColorScheme } from '../design/tokens';
import { type Locale, useLocale } from '../i18n';
import { apiOrigin } from './api';
import { openTab } from './browser-tab';
import { destinationFor, getSession } from './session';

export type LegalPage = 'terms' | 'privacy';

/** The site's origin, held to the API origin's rules; the API's own where the build names none. */
function siteOrigin(): string {
  const site = process.env['EXPO_PUBLIC_WEB_URL'];
  return site === undefined || site === '' ? apiOrigin() : apiOrigin(site);
}

/** The server's page, in `locale` and painted in `scheme`. */
export function legalPageUrl(page: LegalPage, locale: Locale, scheme: ColorScheme): string {
  return `${siteOrigin()}/${page}?lang=${locale}&theme=${scheme}&from=app`;
}

/**
 * Opens a page in the browser tab, in the app's language and scheme. A tab that cannot open (one is
 * already shown) changes nothing on the screen: the link is there to press again.
 */
export function useOpenLegalPage(): (page: LegalPage) => Promise<void> {
  const locale = useLocale();
  const { scheme, color } = useTheme();
  return useCallback(
    async (page: LegalPage) => {
      await openTab(legalPageUrl(page, locale, scheme), color.bg).catch(() => undefined);
    },
    [locale, scheme, color.bg],
  );
}

/**
 * The route's work: the tab opened once, then the route left, back to the screen whose link pushed
 * it; a route reached with nothing behind it (a link from outside the app) goes where the session
 * lands instead.
 */
export function useLegalPageRoute(page: LegalPage): void {
  const open = useOpenLegalPage();
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    void open(page).finally(leave);
  }, [open, page]);
}

function leave(): void {
  if (router.canGoBack()) {
    router.back();
    return;
  }
  const destination = destinationFor(getSession());
  if (destination !== null) router.replace(destination as never);
}
