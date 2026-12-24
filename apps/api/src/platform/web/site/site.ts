// 002:T290 (the owner, 2026-12-24; the gateway's conditions of 2026-12-16; SRS DEC-202): the public
// site on `ijazahapp.com`, one page: what the app is, its two tracks, how to reach us, and links to
// the privacy policy, the Terms, their refund section and the account's deletion. It shows and nothing
// more: no price and nothing an administrator or a teacher can change is on it (the owner, the same
// day).
//
// CLOSED UNTIL THE OWNER OPENS IT. `PUBLIC_SITE` is `off` by default: the page then sends a visitor to
// the privacy policy, as the bare address did before. The phone and the store's buttons are shown once
// set (`PUBLIC_SITE_PHONE`, `PUBLIC_SITE_STORE_URL`); the place is the catalogue's unless
// `PUBLIC_SITE_ADDRESS` gives another. They are configuration and no administrator's setting, as the
// support address is (ADR 0021 D4).
//
// `/home` and not `/`: a page is mounted by its path's beginning, and `/` begins every path. Caddy
// answers the bare address with it (`deploy/Caddyfile`).
//
// The pictures are the design's own screens (`docs/design/redesign`): the lesson and the issued ijazah
// in each language, a page of the Mushaf (surahs 112 to 114, its page 604) and a sample certificate:
// the app's template with seals, a code, a signature and a number that do not work, its later shuyukh
// and its student invented (the owner, 2026-12-24; SRS DEC-205).
import type { Locale } from '../../http/locale.js';
import { siteHref, type SiteFile } from '../assets.js';
import { copyOf } from '../copy.js';
import { html, type SafeHtml } from '../html.js';
import { renderPage } from '../page.js';
import { PRIVACY_PATH } from '../privacy/privacy.controller.js';
import type { WebRoute } from '../route.js';
import { TERMS_PATH } from '../terms/terms.controller.js';

/** Where the site's page is served (public-pages.md). */
export const SITE_PATH = '/home';

export interface SiteRouteDependencies {
  readonly open: boolean;
  readonly supportEmail: string;
  readonly phone: string | undefined;
  readonly address: string | undefined;
  readonly storeUrl: string | undefined;
}

const DELETE_ACCOUNT_PATH = '/delete-account';

/** The pictures that hold the app's own words, by the page's language. */
const SCREENS: Readonly<Record<Locale, { readonly room: SiteFile; readonly ijazah: SiteFile }>> = {
  ar: { room: 'room.webp', ijazah: 'ijazah.webp' },
  en: { room: 'room-en.webp', ijazah: 'ijazah-en.webp' },
};

/** The other language, by its own name. */
const OTHER_LANGUAGE: Readonly<Record<Locale, string>> = { ar: 'English', en: 'العربية' };

/** A link that keeps the page's language. */
const hrefOf = (path: string, lang: Locale): string => (lang === 'en' ? `${path}?lang=en` : path);

const screen = (file: SiteFile): SafeHtml =>
  html`<img src="${siteHref(file)}" alt="" width="996" height="2080" />`;

export function siteRoute(dependencies: SiteRouteDependencies): WebRoute {
  const { open, supportEmail, phone, address, storeUrl } = dependencies;

  /** A way to the store, once it has the app; `mark` adds Google Play's own. */
  const store = (label: string, look: string, mark = true): SafeHtml | '' =>
    storeUrl === undefined
      ? ''
      : html`<a class="btn ${look}" href="${storeUrl}"
          >${mark ? html`<img class="play" src="${siteHref('play.svg')}" alt="" />` : ''}${label}</a
        >`;

  const track = (
    look: string,
    file: SiteFile,
    { title, text, picture }: { title: string; text: string; picture: string },
  ): SafeHtml =>
    html`<article class="track ${look}">
      <h3>${title}</h3>
      <p>${text}</p>
      <img
        class="track__page"
        src="${siteHref(file)}"
        alt="${picture}"
        width="909"
        height="1287"
        loading="lazy"
      />
    </article>`;

  const page = (lang: Locale): SafeHtml => {
    const { brand, nav, hero, tracks, contact, start } = copyOf(lang).web.site;
    const headline = [hero.line1, hero.line2, hero.line3];
    const screens = SCREENS[lang];
    const phoneLine =
      phone === undefined
        ? ''
        : html`<li>
            <span>${contact.phone}</span
            ><a class="ltr" href="tel:${phone.replaceAll(/[^+\d]/g, '')}">${phone}</a>
          </li>`;
    return renderPage({
      lang,
      title: `${brand}: ${headline.join(' ')}`,
      site: { description: hero.text },
      body: html`<header class="bar">
          <div class="wrap">
            <a href="${hrefOf(SITE_PATH, lang)}"
              ><img src="${siteHref('logo.svg')}" alt="${brand}" width="60" height="60"
            /></a>
            <nav aria-label="${nav.label}">
              <a href="#tracks">${nav.tracks}</a><a href="#contact">${contact.title}</a>
            </nav>
            ${store(hero.get, 'btn--primary btn--md', false)}
          </div>
        </header>
        <main>
          <section class="hero">
            <div class="wrap">
              <div>
                <h1>${headline.map((line) => html`<span>${line}</span> `)}</h1>
                <p>${hero.text}</p>
                ${store(hero.store, 'btn--primary')}
              </div>
              <div class="art" aria-hidden="true">
                <div class="phone phone--back">${screen(screens.ijazah)}</div>
                <div class="phone phone--front">${screen(screens.room)}</div>
              </div>
            </div>
          </section>
          <section class="tracks" id="tracks">
            <div class="wrap">
              <h2>${tracks.title}</h2>
              <p>${tracks.text}</p>
              <div class="pair">
                ${track('track--hifz', 'mushaf.webp', tracks.recitation)}
                ${track('track--ijazah', 'cert.webp', tracks.ijazah)}
              </div>
            </div>
          </section>
          <section class="contact" id="contact">
            <div class="wrap">
              <h2>${contact.title}</h2>
              <ul>
                <li>
                  <span>${contact.email}</span
                  ><a class="ltr" href="mailto:${supportEmail}">${supportEmail}</a>
                </li>
                ${phoneLine}
                <li><span>${contact.address}</span><bdi>${address ?? contact.place}</bdi></li>
              </ul>
            </div>
          </section>
        </main>
        <footer class="foot">
          <div class="wrap">
            <div class="foot__top">
              <strong>${start}</strong>
              ${store(hero.store, 'btn--on')}
            </div>
            <div class="foot__links">
              <a href="${hrefOf(PRIVACY_PATH, lang)}">${nav.privacy}</a>
              <a href="${hrefOf(TERMS_PATH, lang)}">${nav.terms}</a>
              <a href="${hrefOf(TERMS_PATH, lang)}#refunds">${nav.refund}</a>
              <a href="${hrefOf(DELETE_ACCOUNT_PATH, lang)}">${nav.deleteAccount}</a>
              <a href="${hrefOf(SITE_PATH, lang === 'ar' ? 'en' : 'ar')}"
                >${OTHER_LANGUAGE[lang]}</a
              >
              <span>${brand} 2026</span>
            </div>
          </div>
        </footer>`,
    });
  };

  return {
    handle: ({ lang }) => {
      if (open) return { page: page(lang) };
      const location = hrefOf(PRIVACY_PATH, lang);
      return {
        status: 302,
        headers: { location },
        page: html`<a href="${location}">${copyOf(lang).web.site.nav.privacy}</a>`,
      };
    },
  };
}
