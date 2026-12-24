// T039 — `GET /terms` over real HTTP (FR-127, ADR 0021 D5, research R-111; public-pages.md "The
// pages"). The Terms body is a pre-rendered HTML fragment per language, a server-built file
// inserted with `raw()`, shown with the `terms_version` setting read on every request; the app's
// Terms modal is a WebView of this route. The helper's guarantees (the strict policy, no cookie,
// the anonymous limit, `?lang=en`) are T019's and are asserted here only as this page carries them.
//
// T105: `?theme=dark|light` names the app's scheme on `<html>`, any other value is left out of the
// page, and the page paints its own background (`.web-surface`) with classes the served
// `components.css` defines.
import { readFileSync } from 'node:fs';

import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApplication } from '../../../app.module.js';
import { RateLimiter } from '../../guards/rate-limit.guard.js';
import { createLogger } from '../../logging/logger.js';
import { SETTINGS_REGISTRY } from '../../settings/registry.js';
import { SettingError, type SettingsReader } from '../../settings/settings-reader.js';
import { designAssets } from '../assets.js';
import { PUBLIC_PAGE_CSP } from '../route.js';
import { TERMS_PATH, termsRoute } from './terms.controller.js';
import { markdownBlocks, pageBlocks, TERMS_PUBLISHED } from './__fixtures__/legal-text.js';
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

/** The version the page reads, changed per case; `null` is a store without the key. */
let version: string | null = '2026-10';
const settings: SettingsReader = {
  read: async (key, schema) => {
    if (key !== 'terms_version' || version === null) throw new SettingError(key, 'missing');
    return schema.parse(version);
  },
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
    webRoutes: { [TERMS_PATH]: termsRoute({ settings }) },
  });
  await application.listen(0, '127.0.0.1');
  origin = (await application.getUrl()).replace('[::1]', '127.0.0.1');
});

afterAll(async () => {
  await application.close();
});

describe('GET /terms (T039, FR-127)', () => {
  it('renders the Arabic Terms with the version from the setting, under the page helper', async () => {
    version = '2026-10';
    const response = await fetch(`${origin}/terms`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('content-security-policy')).toBe(PUBLIC_PAGE_CSP);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
    const page = await response.text();
    expect(page).toContain('<html lang="ar" dir="rtl">');
    expect(page).toContain('<title>الشروط والأحكام</title>');
    expect(page).toContain('2026-10');
    // The fragment's sections, inserted as markup: the drawn board's five, with their headings.
    expect(page.match(/<h2/g)?.length).toBeGreaterThanOrEqual(5);
    expect(page).toContain('وسيط تقني');
    // R1 T208: the owner's text of 2026-12-12, no longer a draft (its copy is the block below).
    expect(page).not.toContain('المراجعة القانونية');
    expect(page).not.toContain('<script');
  });

  it('states what FR-AUTH-11 and FR-PAYG-9 require, in both languages (PR #80 review, 6)', async () => {
    version = '2026-10';
    const arabic = await (await fetch(`${origin}/terms`)).text();
    // R1 T208: the text of 2026-12-12's words for them.
    for (const statement of ['في أي وقت', 'إيقاف الحساب أو حظره', 'وتفصل الإدارة في أي خلاف']) {
      expect(arabic).toContain(statement);
    }
    // R1 T208 (Q9): the English is the translation of those words.
    const english = (await (await fetch(`${origin}/terms?lang=en`)).text()).replace(/\s+/g, ' ');
    for (const statement of [
      'at any time',
      'suspend or ban the account',
      'the Administration decides any disagreement',
    ]) {
      expect(english).toContain(statement);
    }
  });

  // R3 (002:T189, Q-C2-3 (a), the owner's word of 2026-11-28): the minors sentence, as the policy's.
  it('states that a person under 18 uses the app with a guardian’s agreement, in both languages', async () => {
    version = '2026-10';
    const arabic = await (await fetch(`${origin}/terms`)).text();
    // R1 T208: the text of 2026-12-12's sentence.
    expect(arabic.replace(/\s+/g, ' ')).toContain(
      'إذا كان عمرك أقل من 18 سنة، فاستخدامك للتطبيق والدفع فيه يكونان بموافقة وليّ أمرك، ووليّ أمرك مسؤول عن الحساب.',
    );
    // R1 T208 (Q9): the English is the translation of that sentence.
    const english = (await (await fetch(`${origin}/terms?lang=en`)).text()).replace(/\s+/g, ' ');
    expect(english).toContain(
      "If you are under 18, you use the app and pay in it with your parent's or guardian's agreement, and your parent or guardian is responsible for the account.",
    );
  });

  // 002:T229 (batch B items 17 and 19; the owner's texts of 2026-12-18): the payment in pounds (§6), the
  // absences from the last sessions (§7, 003:T149) and what is forbidden (§10), in both languages.
  it('states the pounds, the last sessions’ absences and the forbidden content, in both languages', async () => {
    version = '2026-12';
    const arabic = (await (await fetch(`${origin}/terms`)).text()).replace(/\s+/g, ' ');
    for (const statement of [
      'يُحصَّل المبلغ بالجنيه المصري بما يعادل السعر المعروض لك بعملة بلدك، وقد يضيف بنكك رسوم تحويل.',
      'ويُحتسب غيابك عن الحلقات الأخيرة من الاشتراك كذلك، ولا يُرد ثمنها.',
      'يُمنع في الحلقات والدردشة والصور والأسماء والملفات المرسلة:',
      'للإبلاغ عن مخالفة استخدم «إبلاغ» في التطبيق، ويمكنك حظر الطرف الآخر في الدردشة.',
    ]) {
      expect(arabic).toContain(statement);
    }
    const english = (await (await fetch(`${origin}/terms?lang=en`)).text()).replace(/\s+/g, ' ');
    for (const statement of [
      "The amount is collected in Egyptian pounds, equivalent to the price shown to you in your country's currency, and your bank may add a conversion fee.",
      'Your absence from the last sessions of an enrollment counts in the same way, and no refund is made for them.',
      'The following are prohibited in sessions, the chat, photos, names and files sent:',
      'To report a breach, use “Report” in the app; you can also block the other party in the chat.',
    ]) {
      expect(english).toContain(statement);
    }
  });

  // 002:T247 (batch DC-A; the owner's round 2, 9, of 2026-12-19): the assessment fee is kept once the
  // session takes place, and a student who goes on pays the package's full price, the fee counted in
  // it (§7), in both languages. 006:T080 (2026-12-23): and what happens to it when they do not go on, or
  // the teacher sends no offer; not of a package booked with no assessment (the owner, 2026-12-24).
  it('states the assessment fee’s rule in §7, in both languages', async () => {
    version = '2026-12';
    const arabic = (await (await fetch(`${origin}/terms`)).text()).replace(/\s+/g, ' ');
    expect(arabic).toContain(
      'إذا تمت حلقة التقييم فلا تُرد رسومها، سواء أكملت مع المعلم أم لم تكمل. وإذا أكملت، تدفع سعر الباقة كاملًا، ويُحسب منه ما دفعته في التقييم. وإن لم تكمل ثم حجزت مع المعلم نفسه في المسار نفسه، خُصم ما دفعته من ثمن الباقة. وإن لم يرسل المعلم عرضه بعد حلقة التقييم وأغلقت الإدارة الطلب، رُدت رسوم التقييم كاملة، إلا إذا غبت عن الحلقة. وتُرد كاملة كذلك إذا توقف المعلم قبل أن تدفع باقي ثمن الباقة، إلا إذا كنت في مسار الحفظ وغبت عن الحلقة. وإن كان الحجز بلا حلقة تقييم جديدة، فلا يُرد شيء من رسوم التقييم السابق، سواء لم يرسل المعلم عرضه أم توقف قبل أن تدفع.',
    );
    expect(arabic).toContain('آخر تحديث: 2026-12-24');
    const english = (await (await fetch(`${origin}/terms?lang=en`)).text()).replace(/\s+/g, ' ');
    expect(english).toContain(
      "If the assessment session takes place, its fee is not paid back, whether or not you continue with the teacher. If you continue, you pay the package's full price, and what you paid for the assessment counts towards it. If you do not continue and later book the same teacher on the same track, what you paid is taken off the package's price. If the teacher does not send their offer after the assessment session and the administration closes the request, the assessment fee is refunded in full, unless you missed that session. It is also refunded in full if the teacher stops before you pay the rest of the package's price, unless you are on the recitation track and missed that session. If a booking was made without a new assessment session, nothing of the earlier assessment's fee is refunded, whether the teacher did not send their offer or stopped before you paid.",
    );
  });

  // 004:T109 (SRS DEC-189; the owner, 2026-12-23): when attendance counts, with no number: the numbers
  // are settings, and the room says the clock time. 004:T110 (SRS DEC-193): two who meet may join until
  // the time a party alone stays to.
  it('says when attendance counts, and that a short session may be disputed (§5), in both languages', async () => {
    const arabic = (await (await fetch(`${origin}/terms`)).text()).replace(/\s+/g, ' ');
    expect(arabic).toContain(
      'يُحتسب حضورك إذا دخلت الحلقة خلال مهلة الدخول من بدايتها. وإن كنت وحدك، فابقَ حتى الوقت الذي يظهر لك في الحلقة.',
    );
    expect(arabic).toContain(
      'إذا دخل الطرفان قبل ذلك الوقت واجتمعا، احتُسبت الحلقة وإن تأخر أحدهما أو كلاهما عن مهلة الدخول، أو انتهت الحلقة قبل موعدها. ويحق لك الاعتراض عليها خلال المدة المحددة في التطبيق.',
    );
    const english = (await (await fetch(`${origin}/terms?lang=en`)).text()).replace(/\s+/g, ' ');
    expect(english).toContain('If you are alone, stay until the time shown to you in the session.');
    expect(english).toContain(
      'If both parties join before that time and meet, the session counts, even if one or both joined after the joining time or the session ended early. You may dispute it within the period set in the app.',
    );
  });

  it('renders the English fragment for ?lang=en, left to right', async () => {
    version = '2026-10';
    const page = await (await fetch(`${origin}/terms?lang=en`)).text();
    expect(page).toContain('<html lang="en" dir="ltr">');
    expect(page).toContain('<title>Terms and Conditions</title>');
    expect(page).toContain('2026-10');
    expect(page).toContain('technology intermediary');
    // R1 T208 (Q9): the translation of the owner's text, no longer a draft.
    expect(page).not.toContain('legal review');
    expect(page).not.toContain('provisional draft');
  });

  it('escapes the version it shows, whatever the setting holds', async () => {
    version = '2026-10<b>x</b>';
    const page = await (await fetch(`${origin}/terms`)).text();
    expect(page).toContain('2026-10&lt;b&gt;x&lt;/b&gt;');
    expect(page).not.toContain('<b>x</b>');
  });

  it('names the scheme ?theme= asks for, dark or light, on <html> (T105)', async () => {
    version = '2026-10';
    const dark = await (await fetch(`${origin}/terms?theme=dark`)).text();
    expect(dark).toContain('<html lang="ar" dir="rtl" data-theme="dark">');
    const light = await (await fetch(`${origin}/terms?lang=en&theme=light`)).text();
    expect(light).toContain('<html lang="en" dir="ltr" data-theme="light">');
  });

  it('leaves any other ?theme= out of the page, never written (T105)', async () => {
    version = '2026-10';
    const odd = ['"><script>alert(1)</script>', 'blue', 'system', 'DARK', ''];
    for (const theme of odd) {
      const response = await fetch(`${origin}/terms?theme=${encodeURIComponent(theme)}`);
      expect(response.status).toBe(200);
      const page = await response.text();
      expect(page).toContain('<html lang="ar" dir="rtl">');
      expect(page).not.toContain('data-theme');
      expect(page).not.toContain('<script');
      expect(page).not.toContain('blue');
    }
    const none = await (await fetch(`${origin}/terms`)).text();
    expect(none).not.toContain('data-theme');
  });

  it('draws the body on its own surface with the gutter, the muted lines in tone-muted (T105)', async () => {
    version = '2026-10';
    for (const query of ['', '?lang=en']) {
      const page = await (await fetch(`${origin}/terms${query}`)).text();
      expect(page).toContain('<main class="web-surface gutter">');
      expect(page).not.toContain('class="page"');
      expect(page).not.toContain('class="muted"');
      expect(page.match(/class="tone-muted"/g)?.length).toBe(2);
    }
  });

  it('paints the page to its ends, no browser white over or under the text (002:T264)', () => {
    const components = designAssets().find((asset) => asset.name === 'components.css')?.body ?? '';
    expect(components).toContain(':root:has(.web-surface) { background: var(--color-bg); }');
    const surface = /\n\.web-surface \{([^}]*)\}/.exec(components)?.[1] ?? '';
    expect(surface).toContain('display: flow-root;');
    expect(surface).toContain('font-family: var(--font-arabic);');
  });

  it('uses only classes the served components.css defines, in both languages (T105)', async () => {
    version = '2026-10';
    const components = designAssets().find((asset) => asset.name === 'components.css');
    const rules = (components?.body ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
    const defined = new Set([...rules.matchAll(/\.([a-z][a-z0-9_-]*)/g)].map((match) => match[1]));
    for (const query of ['?theme=dark', '?lang=en&theme=light']) {
      const page = await (await fetch(`${origin}/terms${query}`)).text();
      const used = [...page.matchAll(/class="([^"]*)"/g)].flatMap((match) =>
        (match[1] ?? '').split(/\s+/).filter(Boolean),
      );
      expect(used.length).toBeGreaterThan(0);
      expect(used.filter((name) => !defined.has(name))).toEqual([]);
    }
  });

  it('answers the error page, not the page, when the version is not stored (FR-034)', async () => {
    version = null;
    const response = await fetch(`${origin}/terms`);
    expect(response.status).toBe(500);
    const page = await response.text();
    expect(page).not.toContain('terms_version');
    expect(page).not.toContain('<h2');
    version = '2026-10';
  });
});

// R1 T208 (SRS DEC-143; FR-AUTH-11 as amended): the Terms of 2026-12-12, `ejazah-tools\legal\
// terms-ar.md`, copied byte for byte to `__fixtures__/terms-ar.md`. The page shows that text and
// nothing else, its sections in order, without the draft banner; the text has no summary section of
// its own, so the page has none. The owner's Q8 (a) of 2026-12-13: §6 without «عن طريق بوابة الدفع»,
// §12 headed «القانون وحل الخلافات», and §13 as Q1 amended it (the notice by email and in the app).
describe('the Terms of 2026-12-12 (R1 T208, DEC-143)', () => {
  const text = readFileSync(new URL('./__fixtures__/terms-ar.md', import.meta.url), 'utf8');

  it('shows the owner’s Arabic text, every block in order, as the draft writes it', async () => {
    version = '2026-12';
    const page = await (await fetch(`${origin}/terms`)).text();
    expect(pageBlocks(page)).toEqual(markdownBlocks(text, TERMS_PUBLISHED));
  });

  // 002:T229: «المحتوى الممنوع» is section 10, the four after it renumbered.
  it('shows its fourteen sections and leaves the draft banner out', async () => {
    version = '2026-12';
    const page = await (await fetch(`${origin}/terms`)).text();
    const headings = pageBlocks(page).filter((block) => block.startsWith('h2:'));
    expect(headings).toHaveLength(14);
    expect(headings[0]).toBe('h2:1. قبول الشروط');
    expect(headings[9]).toBe('h2:10. المحتوى الممنوع');
    expect(headings[13]).toBe('h2:14. التعديلات واللغة');
    for (const banner of ['مسودة', 'decisions.md', 'قرارات المالك', 'لا تتقاضى عمولة']) {
      expect(page).not.toContain(banner);
    }
    expect(page).not.toContain('[تاريخ النشر]');
  });
});

// R1 T208 (the owner's Q9 of 2026-12-13): the English page is our translation of the Arabic, section
// by section: the same blocks in the same order, each section under its number, nothing in Arabic
// script, and the Arabic governs (§13). None of the old page's sentences that contradict the text
// stays.
describe('the English Terms follow the Arabic (R1 T208, Q9)', () => {
  const kinds = (blocks: readonly string[]) => blocks.map((block) => block.split(':', 1)[0]);
  const numbers = (blocks: readonly string[]) =>
    blocks
      .filter((block) => block.startsWith('h2:'))
      .map((block) => /^h2:(\d+)\. /u.exec(block)?.[1] ?? null);

  it('has the Arabic page’s sections and blocks, in the same order', async () => {
    version = '2026-12';
    const arabic = pageBlocks(await (await fetch(`${origin}/terms`)).text());
    const english = pageBlocks(await (await fetch(`${origin}/terms?lang=en`)).text());
    expect(kinds(english)).toEqual(kinds(arabic));
    expect(numbers(english)).toEqual(numbers(arabic));
    expect(english[0]).toBe(`p:Last updated: ${TERMS_PUBLISHED}`);
    expect(english.filter((block) => /[\u0600-\u06FF]/u.test(block))).toEqual([]);
  });

  // 006:T082: the text was dated anew and the setting was not, so an acceptance named the text before.
  it('is dated as the version a new database plants', () => {
    expect(SETTINGS_REGISTRY['terms_version']?.default).toBe(TERMS_PUBLISHED);
  });

  it('says none of the old contradicting sentences, and that the Arabic governs', async () => {
    version = '2026-12';
    const english = (await (await fetch(`${origin}/terms?lang=en`)).text()).replace(/\s+/g, ' ');
    for (const old of [
      'takes no commission',
      'not refunded',
      'provisional draft',
      'accepted at the next sign-in',
    ]) {
      expect(english.toLowerCase()).not.toContain(old);
    }
    expect(english).toContain('The Arabic text governs.');
  });
});
