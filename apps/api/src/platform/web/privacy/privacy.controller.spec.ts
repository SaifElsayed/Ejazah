// R3 T185 (with `specs/004-sessions/tasks.md` T078) — `GET /privacy` over real HTTP (public-pages.md
// "The pages"; `terms/terms.controller.spec.ts` is the model). The policy is a pre-rendered HTML
// fragment per language, a server-built file inserted with `raw()`; the app's privacy modal is a
// WebView of this route and Play's listing links it, its deletion section by `#delete-account`. The
// helper's guarantees (the strict policy, no cookie, the anonymous limit, `?lang=en`) are T019's and
// are asserted here only as this page carries them.
//
// The text is the owner's decisions of 2026-11-28 (R3's ق1–ق5) over `r3\research\privacy.md` §4:
// eighteen sections, Arabic first and prevailing, the draft mark kept, no word on encryption (the
// owner's rule for every user-facing text), and T078's line with the five years of DEC-109.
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
    // R1 T208: the text of 2026-12-12, its summary and eleven sections (each a heading), no longer
    // a draft; its copy is the block below.
    expect(arabic.match(/<h2[\s>]/g)?.length).toBe(12);
    expect(arabic).not.toContain('مسودة');
    expect(arabic).not.toContain('المراجعة القانونية');
    expect(arabic).toContain('آخر تحديث: 2026-12-22');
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
    // R1 T208 (Q9): the translation of the text of 2026-12-12, its summary and eleven sections.
    expect(english.match(/<h2[\s>]/g)?.length).toBe(12);
    expect(english).not.toContain('provisional draft');
    expect(english).not.toContain('legal review');
    expect(english).toContain('Last updated: 2026-12-22');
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

  // R3 (the owner's «موافق على كله», 2026-11-28, relayed by the review session): the server's logs
  // kept 90 days, with the address's network only (`logger.ts`'s `addressKeys`, T017).
  it('states the server logs’ 90 days and the address’s network only, in both languages', async () => {
    // R1 T208: the text of 2026-12-12 says the technical logs' 90 days at most.
    const arabic = await page();
    expect(arabic).toContain('نحذف السجلات التقنية وتقارير الأعطال خلال 90 يومًا على الأكثر.');
    // R1 T208 (Q9): the English is the translation of that line.
    const english = (await page('?lang=en')).replace(/\s+/g, ' ');
    expect(english).toContain('We delete technical logs and crash reports within 90 days at most.');
  });

  // T086 of specs/004-sessions (the owner's decision of 2026-12-08, ADR 0029; conflict-check.md §E): the
  // photos and files sent in a chat, collected and stored.
  it('states the photos and files sent in a chat, in both languages', async () => {
    // R1 T208: the text of 2026-12-12's table row.
    const arabic = await page();
    expect(arabic).toContain('المحادثات وما يُرسل فيها من صور وملفات');
    // R1 T208 (Q9): the English is the translation of that row.
    const english = (await page('?lang=en')).replace(/\s+/g, ' ');
    expect(english).toContain('Chats and the photos and files sent in them');
  });

  // T088 of specs/004-sessions (SRS FR-SESS-13 as amended, DEC-129): the chat's files are opened where
  // the chat is read.
  it('states that a chat’s files are opened only inside an open complaint or report, in both languages', async () => {
    // R1 T208: the text of 2026-12-12 says the chat is read only there.
    expect((await page()).replace(/\s+/g, ' ')).toContain(
      'لا تُقرأ المحادثة إلا داخل شكوى أو بلاغ على ذلك الاشتراك',
    );
    expect((await page('?lang=en')).replace(/\s+/g, ' ')).toContain(
      'A chat is read only inside a complaint or report on that enrollment',
    );
  });

  it('carries T078’s line with the five years of DEC-109, in both languages', async () => {
    // R1 T208: the text of 2026-12-12's sentence.
    const arabic = (await page()).replace(/\s+/g, ' ');
    expect(arabic).toContain(
      'وإذا كان صاحب الحساب معلمًا معتمدًا، نحتفظ ببيانات التحقق منه 5 سنوات لمنع الاحتيال',
    );
    expect(arabic).not.toContain('ليس لها مدة انتهاء محددة');
    // R1 T208 (Q9): the English is the translation of that sentence.
    const english = (await page('?lang=en')).replace(/\s+/g, ' ');
    expect(english).toContain(
      'If the account holder was an approved teacher, we keep their verification data for 5 years to prevent fraud',
    );
    expect(english).not.toContain('no fixed end date');
  });

  it('states the owner’s decisions of 2026-11-28 as the app works, in both languages', async () => {
    // R1 T208: the Arabic is the text of 2026-12-12 (the owner's ق2 (b), 18; the transfers named),
    // the English its translation (Q9).
    const arabic = (await page()).replace(/\s+/g, ' ');
    expect(arabic).toContain(
      'إذا كان عمرك أقل من 18 سنة، فاستخدامك للتطبيق والدفع فيه يكونان بموافقة وليّ أمرك',
    );
    expect(arabic).toContain('تُحفظ بياناتك على خوادم في فرنسا وداخل الاتحاد الأوروبي');
    // No licence is claimed before one exists.
    expect(arabic).not.toContain('بموجب ترخيص');
    const english = (await page('?lang=en')).replace(/\s+/g, ' ');
    expect(english).toContain(
      "If you are under 18, you use the app and pay in it with your parent's or guardian's agreement",
    );
    expect(english).toContain(
      'Your data is stored on servers in France and within the European Union',
    );
    expect(english).not.toMatch(/under (a|the) licen[cs]e/i);
  });

  // 002:T229 (batch B item 19; the owner's texts of 2026-12-18; lane-8 §8's «no» rows): the time zone,
  // a student's identity document and its 90 days, the Google Play country, the teacher's notes and
  // the log of the administration's decisions, in both languages.
  it('states the data added on 2026-12-18, in both languages', async () => {
    const arabic = (await page()).replace(/\s+/g, ' ');
    for (const statement of [
      'منطقتك الزمنية',
      'للطالب: وثيقة الهوية إن طلبناها منك',
      'نحذف وثيقة هوية الطالب، إن طلبناها، بعد 90 يومًا من البتّ فيها.',
      'لا نحفظه في حسابك، ونحفظ مع كل اشتراك البلد الذي حُدّد به سعره.',
      'تُحذف عند حذف حسابك.',
      'ولو حُذف الحساب بعد ذلك؛ لحماية المستخدمين والرد على الاعتراضات.',
    ]) {
      expect(arabic).toContain(statement);
    }
    const english = (await page('?lang=en')).replace(/\s+/g, ' ');
    for (const statement of [
      'Your time zone',
      'For a student: an identity document, if we ask you for one',
      "We delete a student's identity document, if we asked for one, 90 days after the decision on it.",
      'We do not store it in your account; with each enrollment we store the country its price was set by.',
      'They are deleted when your account is deleted.',
      'even if the account is deleted afterwards, to protect users and to answer objections.',
    ]) {
      expect(english).toContain(statement);
    }
  });

  // 002:T249 (the owner's «أ» of 2026-12-21): the app asks Expo for an update at each launch.
  it('names app updates among the service providers, in both languages', async () => {
    expect((await page()).replace(/\s+/g, ' ')).toContain(
      'وتقارير الأعطال، وتحديثات التطبيق، والدفع.',
    );
    expect((await page('?lang=en')).replace(/\s+/g, ' ')).toContain(
      'crash reports, app updates, and payment.',
    );
  });

  // 002:T248 (the owner's «موافق عالكل» of 2026-12-22, Q3 (a)): what a student reads of a teacher.
  it('names the teacher’s bio, qualification and years of teaching, in both languages', async () => {
    expect((await page()).replace(/\s+/g, ' ')).toContain(
      'ويرى الطالب ملف المعلم المعتمد، وفيه نبذته ومؤهله وسنوات تدريسه.',
    );
    expect((await page('?lang=en')).replace(/\s+/g, ' ')).toContain(
      "The student sees the teacher's approved profile, with their bio, qualification, and years of teaching.",
    );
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
    expect(entries).toContain('[PRIVACY_PATH]: privacyRoute()');
    expect(entries).toContain('[TERMS_PATH]: termsRoute({ settings })');
  });

  it('loads the controller after the configuration, as every other part', () => {
    expect(source.getText()).toContain("import('./platform/web/privacy/privacy.controller.js')");
    expect(source.getText()).not.toMatch(/^import .*privacy\.controller/m);
  });
});

// R1 T208 (SRS DEC-143; NFR-COMP-2 as amended): the privacy policy of 2026-12-12, `ejazah-tools\
// legal\privacy-ar.md`, copied byte for byte to `__fixtures__/privacy-ar.md`. The page shows that
// text and nothing else: the short summary «باختصار», then the eleven sections, without the draft
// banner. The English page is its translation (the owner's Q9 of 2026-12-13, below).
describe('the privacy policy of 2026-12-12 (R1 T208, DEC-143)', () => {
  const text = readFileSync(new URL('./__fixtures__/privacy-ar.md', import.meta.url), 'utf8');

  it('shows the owner’s Arabic text, every block in order, as the draft writes it', async () => {
    expect(pageBlocks(await page())).toEqual(markdownBlocks(text));
  });

  it('shows the short summary first, then its eleven sections, and leaves the draft banner out', async () => {
    const arabic = await page();
    const headings = pageBlocks(arabic).filter((block) => block.startsWith('h2:'));
    expect(headings).toHaveLength(12);
    expect(headings[0]).toBe('h2:باختصار');
    expect(headings[1]).toBe('h2:1. من نحن');
    expect(headings[11]).toBe('h2:11. التعديلات واللغة');
    for (const banner of ['مسودة', 'decisions.md', 'قرارات المالك']) {
      expect(arabic).not.toContain(banner);
    }
    expect(arabic).not.toContain('[تاريخ النشر]');
    expect(arabic).not.toContain('⟦رابط الصفحة⟧');
  });
});

// R1 T208 (the owner's Q9 of 2026-12-13): the English policy is our translation of the Arabic,
// section by section: the same blocks in the same order, each section under its number, the deletion
// section anchored as Play links it, nothing in Arabic script, and the Arabic governs (§11). None of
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
    expect(english[0]).toBe('p:Last updated: 2026-12-22');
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
    expect(english).toContain('the arabic text governs.');
  });
});
