// 006:T051 (Batch R4; SRS DEC-145; FR-713 as amended): the order's page shows both ticks of the
// automatic renewal's consent, each with its text's version and the instant it was given, the amount
// agreed being the order's own; for an automatic charge, which records none, the order the consent was
// given on is named. An order paid with the one consent of before says what was not kept, and an
// order with no consent draws no section. No card detail is served or drawn (SC-707).
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { setLocale } from '../../i18n';
import { dayMonthYear, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { inBothLocales, query, renderApp } from '../../test/app-harness';

afterEach(() => setLocale('ar'));

const P3 = '0193a6f0-0000-7000-8000-0000000000f3';
const P1 = '0193a6f0-0000-7000-8000-0000000000f1';
const AT = '2026-12-15T10:05:00.000Z';
const GIVEN = {
  paymentId: P3,
  gatewayOrderId: 'paymob_order_3',
  autoRenew: { textVersion: '2026-12-13', at: AT },
  terms: { textVersion: '2026-12', at: AT },
};
const WORDS = {
  ar: {
    title: 'الموافقة على التجديد التلقائي',
    autoRenew: 'الخصم التلقائي كل 4 أسابيع',
    terms: 'الشروط والأحكام وسياسة الخصوصية',
    version: (version: string) => `نسخة النص ${version}`,
    noVersion: 'نسخة النص غير مسجلة',
    none: 'غير مسجلة',
    agreed: 'المبلغ الذي وافق عليه هو إجمالي الطلب',
    givenOn: (order: string) => `أُعطيت هذه الموافقة على الطلب ${order}.`,
  },
  en: {
    title: 'Consent to the automatic renewal',
    autoRenew: 'The automatic charge every 4 weeks',
    terms: 'The Terms and the Privacy Policy',
    version: (version: string) => `Text version ${version}`,
    noVersion: 'Text version not recorded',
    none: 'Not recorded',
    agreed: 'The amount agreed to is the total of the order',
    givenOn: (order: string) => `This consent was given on order ${order}.`,
  },
} as const;

function open(consent: Record<string, unknown> | undefined) {
  const api = {
    payments: { list: query(), get: query() },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.payments.list.query.mockResolvedValue({ items: [] });
  api.payments.get.query.mockResolvedValue({
    paymentId: P3,
    gatewayOrderId: 'paymob_order_3',
    status: 'paid',
    createdAt: AT,
    gross_piasters: 95_000,
    refunded_piasters: 0,
    currency: 'EGP',
    kind: 'instalment',
    instalmentMonth: 1,
    automatic: false,
    student: { displayName: 'Huda Samir' },
    events: [],
    outcomes: [],
    paidOrders: [],
    ...(consent === undefined ? {} : { consent }),
  });
  api.home.summary.query.mockResolvedValue({
    queues: {
      applications: { open: 0, waitingOnApplicant: 0 },
      credentials: { open: 0, addedSubjects: 0 },
    },
    latestActions: [],
  });
  api.auth.me.query.mockResolvedValue({ adminId: P3, displayName: 'سارة عادل', email: 'a@b.c' });
  return renderApp({
    at: `/payments?payment=${P3}`,
    session: { token: 't', step: 'verified' },
    api,
  });
}

/** The text of `node` without the marks that keep a value's direction. */
const plain = (node: Element) => (node.textContent ?? '').replace(/[⁦-⁩‎‏]/g, '');
/** The panel's section headed `title`; null when it draws none. */
async function sectionOf(a11y: string, anchor: string, title: string): Promise<string | null> {
  const aside = within(await screen.findByRole('complementary', { name: a11y }));
  await aside.findByRole('heading', { name: anchor });
  const heading = aside.queryByRole('heading', { name: title });
  return heading === null ? null : plain(heading.closest('section') as Element);
}

describe('the automatic renewal’s consent on the order’s page (006:T051)', () => {
  it('shows both ticks, each with its text’s version and its full date and time, in both languages', async () => {
    await inBothLocales(
      () => open(GIVEN),
      async (t, locale) => {
        const words = WORDS[locale];
        const text = await sectionOf(
          t('admin.payments.detail.a11y'),
          t('admin.payments.detail.referencesTitle'),
          words.title,
        );
        const when = [dayMonthYear, timeOfDay].map((of) => of(AT, locale, panelTimeZone()));
        const [autoRenew, terms] = [words.autoRenew, words.terms].map((label) => {
          const from = (text ?? '').indexOf(label);
          expect(from, label).toBeGreaterThan(-1);
          return (text ?? '').slice(from);
        });
        expect((autoRenew ?? '').indexOf(words.version('2026-12-13'))).toBeGreaterThan(-1);
        expect(terms).toContain(words.version('2026-12'));
        expect(terms).not.toContain('2026-12-13');
        for (const part of when) {
          expect((text ?? '').split(part)).toHaveLength(3);
        }
        expect(text).toContain('2026');
        expect(text).toContain(words.agreed);
        // Its own order: no other order is named.
        expect(text).not.toContain('paymob_order_3');
      },
    );
  });

  it('names the order the consent was given on, on an automatic charge’s page', async () => {
    await inBothLocales(
      () => open({ ...GIVEN, paymentId: P1, gatewayOrderId: 'paymob_order_1' }),
      async (t, locale) => {
        const words = WORDS[locale];
        expect(
          await sectionOf(
            t('admin.payments.detail.a11y'),
            t('admin.payments.detail.referencesTitle'),
            words.title,
          ),
        ).toContain(words.givenOn('paymob_order_1'));
      },
    );
  });

  it('says what the one consent of before did not keep', async () => {
    await inBothLocales(
      () => open({ paymentId: P3, gatewayOrderId: 'paymob_order_3', autoRenew: { at: AT } }),
      async (t, locale) => {
        const words = WORDS[locale];
        const text = await sectionOf(
          t('admin.payments.detail.a11y'),
          t('admin.payments.detail.referencesTitle'),
          words.title,
        );
        expect(text).toContain(words.noVersion);
        // The note says what amount was agreed to; that consent named none.
        expect(text).not.toContain(words.agreed);
        expect((text ?? '').slice((text ?? '').indexOf(words.terms))).toContain(words.none);
      },
    );
  });

  it('draws no section for an order with no consent', async () => {
    await inBothLocales(
      () => open(undefined),
      async (t, locale) => {
        expect(
          await sectionOf(
            t('admin.payments.detail.a11y'),
            t('admin.payments.detail.referencesTitle'),
            WORDS[locale].title,
          ),
        ).toBeNull();
      },
    );
  });
});
