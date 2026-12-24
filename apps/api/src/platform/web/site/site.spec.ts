// 002:T290: the public site's page, asked through its handler; the helper's headers, cookie rule and
// limit are T019's (`route.spec.ts`).
import { existsSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import type { Locale } from '../../http/locale.js';
import { createLogger } from '../../logging/logger.js';
import { findDesignAsset, siteAssets, siteHref } from '../assets.js';
import { html } from '../html.js';
import { renderPage } from '../page.js';
import type { WebRequest, WebResponse } from '../route.js';
import { type SiteRouteDependencies, siteRoute } from './site.js';

const dependencies: SiteRouteDependencies = {
  open: true,
  supportEmail: 'support@ijazahapp.com',
  phone: undefined,
  address: undefined,
  storeUrl: undefined,
};
const STORE_URL = 'https://play.google.com/store/apps/details?id=com.ijazah.app';

const request = (lang: Locale): WebRequest => ({
  method: 'GET',
  lang,
  clientAddress: '203.0.113.7',
  query: new URLSearchParams(),
  form: new URLSearchParams(),
  correlationId: 'c',
  log: createLogger({ level: 'info', destination: { write: () => undefined } }),
});

const answerOf = async (
  given: Partial<SiteRouteDependencies> = {},
  lang: Locale = 'ar',
): Promise<WebResponse> => siteRoute({ ...dependencies, ...given }).handle(request(lang));

const pageOf = async (...asked: Parameters<typeof answerOf>): Promise<string> =>
  String((await answerOf(...asked)).page);

/** The page's text, its tags dropped and its blanks folded. */
const textOf = async (...asked: Parameters<typeof answerOf>): Promise<string> =>
  (await pageOf(...asked)).replaceAll(/<[^>]+>/g, ' ').replaceAll(/\s+/g, ' ');

describe('the site while it is closed', () => {
  it('sends a visitor to the privacy policy, in the language asked', async () => {
    await expect(answerOf({ open: false })).resolves.toMatchObject({
      status: 302,
      headers: { location: '/privacy' },
    });
    await expect(answerOf({ open: false }, 'en')).resolves.toMatchObject({
      headers: { location: '/privacy?lang=en' },
    });
  });
});

describe('the page', () => {
  it('opens on the ijazah, in the owner’s words, and calls both tracks recitation', async () => {
    const text = await textOf();
    expect(text).toContain('احصل على إجازتك في القرآن الكريم بسند متصل');
    expect(text).toContain('سمّع القرآن على معلّمك');
    expect(text).toMatch(/مسار الحفظ [^.]*تُسمّع/);
    expect(text).toMatch(/مسار الإجازة [^.]*تُسمّع/);
    // «اعرض غلط» (the owner, 2026-12-24).
    expect(text).not.toMatch(/عرض القرآن/);
  });

  it('links the legal pages, the refund section among them, in its own language', async () => {
    const arabic = await pageOf();
    for (const href of ['/privacy', '/terms', '/terms#refunds', '/delete-account']) {
      expect(arabic).toContain(`href="${href}"`);
    }
    const english = await pageOf({}, 'en');
    for (const href of ['/privacy', '/terms', '/delete-account']) {
      expect(english).toContain(`href="${href}?lang=en"`);
    }
    expect(english).toContain('href="/terms?lang=en#refunds"');
  });

  it.each(['ar', 'en'] as const)('finds the refund section in the Terms (%s)', (lang) => {
    const terms = readFileSync(new URL(`../terms/${lang}.html`, import.meta.url), 'utf8');
    expect(terms).toMatch(/<section id="refunds">\s*<h2>7\./);
  });

  it('may be listed, and needs no script and no inline style', async () => {
    const page = await pageOf();
    expect(page).toContain('<meta name="description"');
    expect(page).not.toContain('noindex');
    expect(page).not.toMatch(/<script| style="|<style/);
  });

  it('is whole in English, with the app’s English screens', async () => {
    const page = await pageOf({}, 'en');
    expect(page).toContain('lang="en" dir="ltr"');
    expect(page).toContain(siteHref('room-en.webp'));
    expect(page).toContain(siteHref('ijazah-en.webp'));
    // The way back to the Arabic page is the one Arabic word.
    expect(page.replace('العربية', '')).not.toMatch(/[\u0600-\u06FF]/);
  });

  // The owner, 2026-12-24: «مجرد صفحة بتعرض مينفعش تعرض حاجات متغيرة»; he took who runs it off the page.
  it.each(['ar', 'en'] as const)('shows no price and no person’s name (%s)', async (lang) => {
    expect(await textOf({ storeUrl: STORE_URL }, lang)).not.toMatch(/جنيه|EGP|\d+\s*%|خالد|Khaled/);
  });
});

describe('the ways to reach us', () => {
  it('are the mail and «الجيزة، مصر», and no phone until one is set', async () => {
    const text = await textOf();
    expect(text).toContain('support@ijazahapp.com');
    expect(text).toContain('الجيزة، مصر');
    expect(text).not.toContain('الهاتف');
  });

  it('take the phone and the address once set, the phone ready to be called', async () => {
    const page = await pageOf({ phone: '+20 100 000 0000', address: 'شارع كذا، الجيزة، مصر' });
    expect(page).toContain('href="tel:+201000000000"');
    expect(page).toContain('+20 100 000 0000');
    expect(page).toContain('شارع كذا، الجيزة، مصر');
  });
});

describe('the store’s buttons', () => {
  it('stand in the bar, under the title and at the foot, only once the link is set', async () => {
    const closed = await pageOf();
    expect(closed).not.toContain('Google Play');
    expect(closed).not.toContain('class="btn');
    const page = await pageOf({ storeUrl: STORE_URL });
    expect(page.split(`href="${STORE_URL}"`)).toHaveLength(4);
    expect(page.split(siteHref('play.svg'))).toHaveLength(3);
  });
});

describe('what the page is made of', () => {
  it('links its files by names that are served, each with its own type', async () => {
    const page = await pageOf({ storeUrl: STORE_URL });
    const english = await pageOf({}, 'en');
    const linked = [...`${page}${english}`.matchAll(/\/public\/design\/([\w.-]+)/g)].map(
      (match) => match[1] ?? '',
    );
    for (const name of linked) expect(findDesignAsset(name)).toMatchObject({ immutable: true });
    const unused = [...siteAssets().values()].filter(
      ({ name, hashedName }) => !name.endsWith('.woff2') && !linked.includes(hashedName),
    );
    expect(unused).toEqual([]);
    expect(siteAssets().get('room.webp')?.contentType).toBe('image/webp');
    expect(siteAssets().get('logo.svg')?.contentType).toBe('image/svg+xml');
  });

  it('gives its sheet the fonts’ hashed names, and each font its licence', () => {
    const sheet = String(siteAssets().get('site.css')?.body);
    const fonts = [...sheet.matchAll(/url\('([^']+)'\)/g)].map((match) => match[1] ?? '');
    expect(fonts).toHaveLength(3);
    for (const name of fonts) {
      expect(findDesignAsset(name)).toMatchObject({
        immutable: true,
        asset: { contentType: 'font/woff2' },
      });
    }
    expect(existsSync(new URL('./IBMPlexSansArabic-LICENSE.txt', import.meta.url))).toBe(true);
  });

  // PR #189's first review, Minor 4: the footer's ground is the ring's own green, 1.41 to 1.
  it('draws the keyboard’s ring in the footer in the colour of its words', () => {
    const sheet = String(siteAssets().get('site.css')?.body);
    expect(sheet).toMatch(
      /\.foot :focus-visible \{\s*outline-color: var\(--color-on-primary\);\s*\}/,
    );
    // #189's second review, Minor 3: the design's own rule for a button takes the outline off.
    expect(sheet).toMatch(
      /\.foot \.btn:focus-visible \{\s*outline: 2px solid var\(--color-on-primary\);/,
    );
    expect(sheet.indexOf('.foot :focus-visible')).toBeGreaterThan(
      sheet.indexOf('\n:focus-visible'),
    );
  });

  it('uses only the classes its sheets define', async () => {
    const sheets = [
      readFileSync(new URL('../assets/components.css', import.meta.url), 'utf8'),
      String(siteAssets().get('site.css')?.body),
    ].join('\n');
    const defined = new Set([...sheets.matchAll(/\.([a-z][a-z0-9_-]*)/g)].map((match) => match[1]));
    const page = await pageOf({ storeUrl: STORE_URL, phone: '+20 100 000 0000' });
    const used = [...page.matchAll(/class="([^"]*)"/g)].flatMap((match) =>
      (match[1] ?? '').split(/\s+/).filter(Boolean),
    );
    expect(used.filter((name) => !defined.has(name))).toEqual([]);
  });

  it('leaves its sheet off every other page', () => {
    const other = String(renderPage({ lang: 'ar', title: 't', body: html`<p></p>` }));
    expect(other).not.toContain('/public/design/site.');
    expect(other).toContain('<meta name="robots" content="noindex" />');
  });

  it('draws the design’s own logo', () => {
    const own = readFileSync(new URL('./logo.svg', import.meta.url), 'utf8').trim();
    const design = readFileSync(
      new URL('../../../../../../docs/design/redesign/logo/MushafWordOutline.svg', import.meta.url),
      'utf8',
    );
    expect(design).toContain(own);
  });
});
