// R3 T185 (with `specs/004-sessions/tasks.md` T078): `GET /privacy` (public-pages.md "The pages";
// PLAN.md, «Privacy policy and terms publicly hosted»). The privacy policy: a pre-rendered HTML
// fragment per language, `ar.html` and `en.html` beside this file, server-built and inserted with
// `raw()`, as the Terms' are (`terms/terms.controller.ts`), but with no version setting: the version
// and the effective date are part of the text. The app's privacy modal is a WebView of this route,
// opened from the account screen and the sign-up's Terms sentence, and Play's listing links it, its
// deletion section by the anchor `#delete-account`.
//
// The route is the kernel's: static content (R-111), written over the page helper (`route.ts`),
// which applies the strict policy, strips any cookie, counts the anonymous limit per client address
// and reads `?lang=en` (Arabic otherwise); `main.ts` mounts it under `PRIVACY_PATH`. `?theme=dark`
// or `?theme=light` draws the page in that scheme, as the Terms' (T105); any other value is ignored.
//
// 002:T267 (the owner, 2026-12-23; SRS DEC-143 as amended): the Arabic fragment is the text of that
// day (`ejazah-tools\legal\privacy-ar.md`, copied to `__fixtures__/privacy-ar.md`, which the spec
// reads): the ten sections as written (the short summary before them came off on 2026-12-24); Arabic prevails. The English
// fragment is our translation of it, section by section (the owner's Q9 of 2026-12-13). The
// fragments are read from the package root at mount, so the built `dist/` serves the same files; a
// missing fragment stops the start.
import { readFileSync } from 'node:fs';
import type { Locale } from '../../http/locale.js';
import { html, raw, type SafeHtml } from '../html.js';
import { PAGE_THEMES, type PageTheme, renderPage } from '../page.js';
import type { WebRoute } from '../route.js';

/** Where the privacy policy is served (public-pages.md). */
export const PRIVACY_PATH = '/privacy';

const FRAGMENTS_DIRECTORY = new URL('../../../../src/platform/web/privacy/', import.meta.url);

const titles: Readonly<Record<Locale, string>> = {
  ar: 'سياسة الخصوصية',
  en: 'Privacy Policy',
};

/** 002:T290: where a fragment takes the phone, in the section that says who we are. */
const PHONE_MARK = '<!-- phone -->';

const phoneLabels: Readonly<Record<Locale, string>> = { ar: 'الهاتف', en: 'Phone' };

/** The two fragments with the phone or without it, read once at mount; server-built, so marked safe. */
function readFragments(phone?: string): Readonly<Record<Locale, SafeHtml>> {
  const read = (lang: Locale): SafeHtml => {
    const text = readFileSync(new URL(`${lang}.html`, FRAGMENTS_DIRECTORY), 'utf8');
    if (!text.includes(PHONE_MARK))
      throw new Error(`privacy: no place for the phone in ${lang}.html`);
    const line =
      phone === undefined ? '' : html`<p>${phoneLabels[lang]}: <bdi class="ltr">${phone}</bdi></p>`;
    return raw(text.replace(PHONE_MARK, () => line.toString()));
  };
  return { ar: read('ar'), en: read('en') };
}

/** The scheme `?theme=` asks for, when it is one of the design's; nothing otherwise. */
function themeOf(query: URLSearchParams): PageTheme | undefined {
  const asked = query.get('theme');
  return PAGE_THEMES.find((theme) => theme === asked);
}

/**
 * `phone`: the support phone (`SUPPORT_PHONE`), under the support address once it is set, on the page the
 * app opens (`?from=app`, `legal-pages.ts`) and never on the site's or the store's: the owner, 2026-12-24,
 * «عالموقع بس يبقى الايميل هو اللي للتواصل». The marker hides nothing: whoever writes it reads the phone.
 */
export function privacyRoute({ phone }: { readonly phone?: string | undefined } = {}): WebRoute {
  const inTheApp = readFragments(phone);
  const onTheSite = readFragments();
  return {
    handle: ({ lang, query }) => {
      const title = titles[lang];
      const fragments = query.get('from') === 'app' ? inTheApp : onTheSite;
      return {
        page: renderPage({
          lang,
          theme: themeOf(query),
          title,
          body: html`<main class="web-surface gutter">
            <header>
              <h1>${title}</h1>
            </header>
            ${fragments[lang]}
          </main>`,
        }),
      };
    },
  };
}
