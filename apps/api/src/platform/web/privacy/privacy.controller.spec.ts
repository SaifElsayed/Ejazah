// R3 T185 (with `specs/004-sessions/tasks.md` T078) — `GET /privacy` over real HTTP (public-pages.md
// "The pages"; `terms/terms.controller.spec.ts` is the model). The policy is a pre-rendered HTML
// fragment per language, a server-built file inserted with `raw()`; the app's privacy modal is a
// WebView of this route and Play's listing links it, its deletion section by `#delete-account`. The
// helper's guarantees (the strict policy, no cookie, the anonymous limit, `?lang=en`) are T019's and
// are asserted here only as this page carries them.
//
// The text is 002:T267's, of 2026-12-23: ten sections, Arabic first and prevailing, no
// word on encryption (the owner's rule for every user-facing text), and no promise the app does not
// keep: what was left out on purpose is held below.
//
// The last block reads `main.ts`, which starts a process when imported, parsed with TypeScript as
// `api-bind-address-binds.spec.ts` does: the route is mounted beside the Terms.
import { readFileSync } from 'node:fs';

import type { INestApplication } from '@nestjs/common';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApplication } from '../../../app.module.js';
import { RateLimiter } from '../../guards/rate-limit.guard.js';
import { createLogger } from '../../logging/logger.js';
import type { SettingsReader } from '../../settings/settings-reader.js';
import { designAssets } from '../assets.js';
import { PUBLIC_PAGE_CSP } from '../route.js';
import { PRIVACY_PATH, privacyRoute } from './privacy.controller.js';
import { markdownBlocks, pageBlocks } from '../terms/__fixtures__/legal-text.js';
import {
  unusedAdminServices,
  unusedBookingServices,
  unusedCatalogServices,
  unusedCertificationServices,
  unusedModerationServices,
  unusedChatServices,
  unusedCheckoutServices,
  unusedDiscoveryServices,
  unusedIdentityServices,
  unusedSessionsServices,
  unusedTeacherProfileServices,
  unusedVerificationServices,
} from '../../../surfaces/services.fixtures.js';

const administration = {
  transactions: { run: () => Promise.reject(new Error('no administrative call is expected here')) },
  auditWriter: {
    write: () => Promise.reject(new Error('no administrative call is expected here')),
  },
};
const sessions = { user: async () => null, admin: async () => null };
const log = createLogger({ level: 'info', destination: { write: () => undefined } });

/** The limiter admits every call; the limit itself is T019's. */
const rateLimiter = new RateLimiter({
  settings: { read: async (_key, schema) => schema.parse({ limit: 1_000, window_seconds: 60 }) },
  counter: { hit: async () => 1 },
  subjectKey: Buffer.alloc(32, 1),
});

/** The page reads no setting: a read is a mistake. */
const settings: SettingsReader = {
  read: () => Promise.reject(new Error('the privacy page reads no setting')),
};
const services = {
  settings,
  publicConfig: { supportEmail: 'support@ijazah.invalid' },
  subjects: { listActive: async () => [] },
  identity: unusedIdentityServices,
  verification: unusedVerificationServices,
  catalog: unusedCatalogServices,
  teacherProfile: unusedTeacherProfileServices,
  discovery: unusedDiscoveryServices,
  booking: unusedBookingServices,
  checkout: unusedCheckoutServices,
  sessions: unusedSessionsServices,
  chat: unusedChatServices,
  certification: unusedCertificationServices,
  moderation: unusedModerationServices,
};

let application: INestApplication;
let origin: string;

beforeAll(async () => {
  application = await createApplication({
    log,
    readiness: { databaseReachable: async () => {} },
    securityHeaders: { allowedOrigins: [], mode: 'test' },
    maxRequestBodyBytes: 1024,
    administration,
    rateLimiter,
    sessions,
    services,
    adminServices: unusedAdminServices,
    webRoutes: { [PRIVACY_PATH]: privacyRoute() },
  });
  await application.listen(0, '127.0.0.1');
  origin = (await application.getUrl()).replace('[::1]', '127.0.0.1');
});

afterAll(async () => {
  await application.close();
});

const page = async (query = ''): Promise<string> =>
  (await fetch(`${origin}${PRIVACY_PATH}${query}`)).text();

/** The page's words: the Arabic with its diacritics and tatweel removed, so a voweled word counts. */
const plain = (text: string): string => text.replace(/[ً-ْـ]/g, '');

describe('GET /privacy (R3 T185)', () => {
  it('renders the Arabic policy by default, under the page helper', async () => {
    const response = await fetch(`${origin}/privacy`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('content-security-policy')).toBe(PUBLIC_PAGE_CSP);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
    const arabic = await response.text();
    expect(arabic).toContain('<html lang="ar" dir="rtl">');
    expect(arabic).toContain('<title>سياسة الخصوصية</title>');
    expect(arabic).toContain('<h1>سياسة الخصوصية</h1>');
    // Ten sections, each a heading; the text's copy is the block below.
    expect(arabic.match(/<h2[\s>]/g)?.length).toBe(10);
    expect(arabic).not.toContain('مسودة');
    expect(arabic).not.toContain('المراجعة القانونية');
    expect(arabic).toContain('آخر تحديث: 2026-12-24');
    // The controller, and the contact.
    expect(arabic).toContain('خالد ناصر');
    expect(arabic).toContain('support@ijazahapp.com');
    // English is the other page's.
    expect(arabic).not.toContain('Khaled Nasser');
    expect(arabic).not.toContain('<script');
    expect(arabic).not.toContain('style=');
  });

  it('renders the English policy for ?lang=en, left to right', async () => {
    const english = await page('?lang=en');
    expect(english).toContain('<html lang="en" dir="ltr">');
    expect(english).toContain('<title>Privacy Policy</title>');
    expect(english).toContain('<h1>Privacy Policy</h1>');
    expect(english.match(/<h2[\s>]/g)?.length).toBe(10);
    expect(english).not.toContain('provisional draft');
    expect(english).not.toContain('legal review');
    expect(english).toContain('Last updated: 2026-12-24');
    expect(english.replace(/\s+/g, ' ')).toContain('Khaled Nasser');
    expect(english).toContain('support@ijazahapp.com');
    expect(english).not.toContain('خالد ناصر');
    expect(english).not.toContain('<script');
    expect(english).not.toContain('style=');
  });

  it('anchors the deletion section as #delete-account, in both languages (Play)', async () => {
    for (const query of ['', '?lang=en']) {
      const text = await page(query);
      expect(text.match(/id="delete-account"/g)?.length).toBe(1);
      expect(text).toMatch(/<h2 id="delete-account">/);
    }
  });

  it('never mentions encryption, in either language (the owner’s rule)', async () => {
    const arabic = plain(await page());
    expect(arabic).not.toMatch(/تشفير|مشفر|شفر/);
    expect(arabic).not.toMatch(/encrypt|cipher/i);
    const english = await page('?lang=en');
    expect(english).not.toMatch(/encrypt|cipher/i);
    expect(plain(english)).not.toMatch(/تشفير|مشفر|شفر/);
  });

  // 002:T267: what Google Play asks a policy to name, and what this app keeps or shows of a person.
  it('names the data, who sees it, how long it is kept and how it is deleted, in both languages', async () => {
    const arabic = (await page()).replace(/\s+/g, ' ');
    for (const statement of [
      'والجنس وتاريخ الميلاد والمنطقة الزمنية',
      'ننقل الصوت والصورة إلى الطرف الآخر ولا نسجّلهما',
      'وتُستخدم الكاميرا أيضًا إذا اخترت التقاط صورة لحسابك أو للمحادثة',
      'المحادثات وما يُرسل فيها من صور وملفات',
      'رقم البطاقة الكامل لا يصل إلينا',
      'ووثيقة الهوية إن طلبناها منك',
      'وبلد حسابك في Google Play',
      'التطبيق لمن أتمّ 13 سنة',
      'بموافقة وليّ أمره',
      'يرون ملف المعلم المعتمد، ومنه اسمه وصورته ونبذته ومؤهله وإجازاته',
      'ومن ذلك المحادثة عند وجود شكوى أو بلاغ',
      'وتقارير الأعطال، وتحديثات التطبيق، والدفع.',
      'خوادم في الاتحاد الأوروبي',
      'ونحتفظ ببيانات التحقق من المعلم المعتمد لمدة 5 سنوات',
      'نهائيًا بعد 30 يومًا',
    ]) {
      expect(arabic).toContain(statement);
    }
    const english = (await page('?lang=en')).replace(/\s+/g, ' ');
    for (const statement of [
      'gender, date of birth and time zone',
      'we carry the audio and video to the other party and do not record them',
      'The camera is also used if you choose to take a photo for your account or for the chat',
      'Chats and the photos and files sent in them',
      'The full card number does not reach us',
      'an identity document if we ask you for one',
      "your Google Play account's country",
      'people who have completed 13 years',
      "with their guardian's consent",
      'including their name, photo, bio, qualification and ijazahs',
      'including the chat when there is a complaint or report',
      'crash reports, app updates, and payment.',
      'servers in the European Union',
      "We keep an approved teacher's verification data for 5 years",
      'deleted permanently after 30 days',
    ]) {
      expect(english).toContain(statement);
    }
  });

  // 002:T267 (the review's findings): each was untrue of the app or a promise with a clock.
  it('promises nothing the app does not do, in both languages', async () => {
    const arabic = (await page()).replace(/\s+/g, ' ');
    for (const gone of ['التقييمات', '72 ساعة', '6 أيام عمل', 'مجاني', 'بموجب ترخيص']) {
      expect(arabic).not.toContain(gone);
    }
    const english = (await page('?lang=en')).replace(/\s+/g, ' ');
    for (const gone of [
      /ratings/i,
      /72 hours/i,
      /working days/i,
      /free of charge/i,
      /licen[cs]e/i,
    ]) {
      expect(english).not.toMatch(gone);
    }
  });

  // 002:T267 (Play's account deletion rule): the page is reached from the text, on the site's address.
  it('links the web deletion page by its whole address, in both languages', async () => {
    for (const query of ['', '?lang=en']) {
      expect(await page(query)).toContain('href="https://ijazahapp.com/delete-account"');
    }
  });

  it('names the scheme ?theme= asks for and leaves any other out (T105)', async () => {
    expect(await page('?theme=dark')).toContain('<html lang="ar" dir="rtl" data-theme="dark">');
    expect(await page('?lang=en&theme=light')).toContain(
      '<html lang="en" dir="ltr" data-theme="light">',
    );
    for (const theme of ['"><script>alert(1)</script>', 'blue', 'DARK', '']) {
      const text = await page(`?theme=${encodeURIComponent(theme)}`);
      expect(text).toContain('<html lang="ar" dir="rtl">');
      expect(text).not.toContain('data-theme');
      expect(text).not.toContain('<script');
    }
  });

  it('draws on its own surface and uses only classes the served components.css defines', async () => {
    const components = designAssets().find((asset) => asset.name === 'components.css');
    const rules = (components?.body ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
    const defined = new Set([...rules.matchAll(/\.([a-z][a-z0-9_-]*)/g)].map((match) => match[1]));
    for (const query of ['?theme=dark', '?lang=en&theme=light']) {
      const text = await page(query);
      expect(text).toContain('<main class="web-surface gutter">');
      const used = [...text.matchAll(/class="([^"]*)"/g)].flatMap((match) =>
        (match[1] ?? '').split(/\s+/).filter(Boolean),
      );
      expect(used.length).toBeGreaterThan(0);
      expect(used.filter((name) => !defined.has(name))).toEqual([]);
    }
  });
});

describe('main.ts mounts the privacy page beside the Terms (R3 T185)', () => {
  const file = new URL('../../../main.ts', import.meta.url);
  const source = ts.createSourceFile(
    'main.ts',
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );

  /** The entries of the object `webRoutes:` is given, as `name: initializer` texts. */
  function webRoutesEntries(): string[] {
    const found: string[] = [];
    const visit = (node: ts.Node): void => {
      if (
        ts.isPropertyAssignment(node) &&
        node.name.getText(source) === 'webRoutes' &&
        ts.isObjectLiteralExpression(node.initializer)
      ) {
        for (const entry of node.initializer.properties) {
          if (ts.isPropertyAssignment(entry)) {
            found.push(`${entry.name.getText(source)}: ${entry.initializer.getText(source)}`);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
  }

  it('gives webRoutes the privacy route under PRIVACY_PATH, beside the Terms', () => {
    const entries = webRoutesEntries();
    expect(entries).toContain('[PRIVACY_PATH]: privacyRoute({ phone: config.SUPPORT_PHONE })');
    expect(entries).toContain('[TERMS_PATH]: termsRoute({ settings })');
  });

  it('loads the controller after the configuration, as every other part', () => {
    expect(source.getText()).toContain("import('./platform/web/privacy/privacy.controller.js')");
    expect(source.getText()).not.toMatch(/^import .*privacy\.controller/m);
  });
});

// R1 T208 (SRS DEC-143; NFR-COMP-2 as amended), 002:T267: the policy of 2026-12-23, `ejazah-tools\
// legal\privacy-ar.md`, copied byte for byte to `__fixtures__/privacy-ar.md`. The page shows that
// text and nothing else, without the file's own banner. The English page is its translation (the
// owner's Q9 of 2026-12-13, below).
describe('the privacy policy of 2026-12-23 (002:T267)', () => {
  const text = readFileSync(new URL('./__fixtures__/privacy-ar.md', import.meta.url), 'utf8');

  it('shows the owner’s Arabic text, every block in order, as the draft writes it', async () => {
    expect(pageBlocks(await page())).toEqual(markdownBlocks(text));
  });

  // 002:T290 (the owner, 2026-12-24): the place, and the phone once `SUPPORT_PHONE` is set, for the app
  // alone: «يتحط فالخصوصية فالابلكيشن … عالموقع بس يبقى الايميل هو اللي للتواصل».
  it('says where we are, and the phone under the mail only once it is set and where the app asks', async () => {
    const pageWith = async (lang: 'ar' | 'en', phone?: string, asked = 'from=app') => {
      const answer = await privacyRoute({ phone }).handle({
        method: 'GET',
        lang,
        clientAddress: '203.0.113.7',
        query: new URLSearchParams(asked),
        form: new URLSearchParams(),
        correlationId: 'c',
        log,
      });
      return String(answer.page).replace(/\s+/g, ' ');
    };
    expect(await pageWith('ar')).toContain('خالد ناصر في الجيزة، مصر');
    expect(await pageWith('en')).toContain('Khaled Nasser in Giza, Egypt');
    for (const [lang, label] of [
      ['ar', 'الهاتف'],
      ['en', 'Phone'],
    ] as const) {
      expect(await pageWith(lang)).not.toContain(`<p>${label}`);
      expect(await pageWith(lang)).not.toContain('<!-- phone -->');
      expect(await pageWith(lang, '+20 100 000 0000')).toContain(
        `<bdi>support@ijazahapp.com</bdi> </p> <p>${label}: <bdi class="ltr">+20 100 000 0000</bdi></p>`,
      );
      for (const asked of ['', 'theme=light', 'from=site']) {
        const onTheSite = await pageWith(lang, '+20 100 000 0000', asked);
        expect(onTheSite).toBe(await pageWith(lang, undefined, asked));
        expect(onTheSite).not.toContain('+20 100 000 0000');
      }
    }
  });

  it('shows its ten sections and leaves the draft banner out', async () => {
    const arabic = await page();
    const headings = pageBlocks(arabic).filter((block) => block.startsWith('h2:'));
    expect(headings).toHaveLength(10);
    expect(headings[0]).toBe('h2:1. من نحن');
    expect(headings[9]).toBe('h2:10. التعديلات واللغة');
    for (const banner of ['سيف', 'privacy-review', 'المالك']) {
      expect(arabic).not.toContain(banner);
    }
    expect(arabic).not.toContain('[تاريخ النشر]');
  });
});

// R1 T208 (the owner's Q9 of 2026-12-13): the English policy is our translation of the Arabic,
// section by section: the same blocks in the same order, each section under its number, the deletion
// section anchored as Play links it, nothing in Arabic script, and the Arabic governs (§10). None of
// the old page's sentences that contradict the text stays.
describe('the English policy follows the Arabic (R1 T208, Q9)', () => {
  const kinds = (blocks: readonly string[]) => blocks.map((block) => block.split(':', 1)[0]);
  const numbers = (blocks: readonly string[]) =>
    blocks
      .filter((block) => block.startsWith('h2:'))
      .map((block) => /^h2:(\d+)\. /u.exec(block)?.[1] ?? null);

  it('has the Arabic page’s sections and blocks, in the same order', async () => {
    const arabic = pageBlocks(await page());
    const english = pageBlocks(await page('?lang=en'));
    expect(kinds(english)).toEqual(kinds(arabic));
    expect(numbers(english)).toEqual(numbers(arabic));
    expect(english[0]).toBe('p:Last updated: 2026-12-24');
    expect(english.filter((block) => /[\u0600-\u06FF]/u.test(block))).toEqual([]);
    expect(await page('?lang=en')).toMatch(/<h2 id="delete-account">7\. /u);
  });

  it('says none of the old contradicting sentences, and that the Arabic governs', async () => {
    const english = (await page('?lang=en')).replace(/\s+/g, ' ').toLowerCase();
    for (const old of [
      'the deletion is immediate and final',
      'takes no commission',
      'not refunded',
      'provisional draft',
    ]) {
      expect(english).not.toContain(old);
    }
    expect(english).toContain('the arabic text is the authoritative one.');
  });
});
