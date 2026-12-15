// 006:T065 (FR-817): the pricing acts in the audit page, each action the pricing module writes
// (`apps/api/src/modules/pricing/*-admin.router.ts`) by the catalogue's words in both languages; and an
// entry's fields in words: the country and the currency by name, the rate with its source, the discount
// with its bearer, its dates as instants and its addition in pounds. The same field on another action
// stays as it is stored.
import { piasters } from '@ijazah/money';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { dayMonthYear, formatPounds, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { inBothLocales, query, renderApp, type Translate } from '../../test/app-harness';
import { actionText } from './actions';

afterEach(() => setLocale('ar'));

const ADMIN = '0193a6f0-0000-7000-8000-0000000000f1';
const STARTS = '2026-12-20T08:00:00.000Z';

const ACTIONS: readonly (readonly [string, string, string])[] = [
  ['pricing_countries.listed', 'عرض دول التسعير', 'View the pricing countries'],
  ['pricing_country.turned_on', 'تفعيل الدفع في دولة', 'Turn a pricing country on'],
  ['pricing_country.turned_off', 'إيقاف الدفع في دولة', 'Turn a pricing country off'],
  ['pricing_country.user_read', 'عرض دولة التسعير لمستخدم', 'View a user’s pricing country'],
  ['pricing_country.user_set', 'تحديد دولة التسعير لمستخدم', 'Set a user’s pricing country'],
  [
    'pricing_country.user_lifted',
    'إلغاء دولة التسعير المحدَّدة لمستخدم',
    'Clear a user’s pricing country',
  ],
  ['exchange_rates.listed', 'عرض أسعار الصرف', 'View the exchange rates'],
  ['exchange_rate.accepted', 'قبول سعر صرف جديد', 'Accept a new exchange rate'],
  ['exchange_rate.refused', 'رفض سعر صرف جديد', 'Refuse a new exchange rate'],
  ['exchange_rate.set_by_hand', 'تحديد سعر صرف يدويًا', 'Set an exchange rate by hand'],
  [
    'exchange_rate.returned_to_source',
    'إعادة سعر الصرف إلى المصدر',
    'Return an exchange rate to the source',
  ],
  ['discounts.listed', 'عرض خصومات الدول', 'View the country discounts'],
  [
    'discounts.previewed',
    'حساب أقصى ما ستدفعه الإدارة في خصم',
    'Work out the most a discount would cost',
  ],
  ['discount.created', 'إضافة خصم لدولة', 'Add a country’s discount'],
  ['discount.replaced', 'استبدال خصم دولة', 'Replace a country’s discount'],
  ['discount.ended', 'إنهاء خصم دولة', 'End a country’s discount'],
  ['discount.turned_on', 'تشغيل خصم دولة', 'Turn a country’s discount on'],
  ['discount.turned_off', 'إيقاف خصم دولة', 'Turn a country’s discount off'],
];

function openWith(action: string, entry: object) {
  const row = {
    entryId: '0193a6f0-0000-7000-8000-0000000000e1',
    occurredAt: '2026-12-16T09:00:00.000Z',
    adminName: 'سارة عادل',
    action,
    targetLabel: ADMIN,
    targetType: 'admin',
    targetId: ADMIN,
  };
  const api = {
    audit: { list: query(), get: query() },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.audit.list.query.mockResolvedValue({ rows: [row], total: 1, pageSize: 25 });
  api.audit.get.query.mockResolvedValue({ ...row, ...entry });
  api.home.summary.query.mockRejectedValue(new Error('not asked here'));
  api.auth.me.query.mockResolvedValue({ adminId: ADMIN, displayName: 'سارة', email: 'a@b.c' });
  return renderApp({ at: '/audit', session: { token: 't', step: 'verified' }, api });
}

async function detailIn(t: Translate, action: string) {
  const named = await screen.findAllByText(actionText(action, t));
  fireEvent.click(named.map((cell) => cell.closest('tr')).find(Boolean) as HTMLElement);
  return within(await screen.findByRole('complementary', { name: t('admin.audit.a11y.detail') }));
}

describe('006:T065: the pricing actions by name', () => {
  it.each(ACTIONS)('%s reads «%s» and "%s", never the stored code', (action, arText, enText) => {
    expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
    expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
  });
});

describe('006:T065: the pricing entries’ fields in words', () => {
  it('a country by its name, before and after, on or off', async () => {
    await inBothLocales(
      () =>
        openWith('pricing_country.turned_off', {
          reason: 'probe',
          before: { country: 'SA', enabled: true },
          after: { country: 'SA', enabled: false },
        }),
      async (t) => {
        const detail = await detailIn(t, 'pricing_country.turned_off');
        expect(await detail.findByText(t('admin.audit.fields.pricing.country'))).toBeTruthy();
        expect(detail.getAllByText(t('admin.pricing.countryNames.SA'))).toHaveLength(2);
        expect(detail.getByText(t('admin.audit.fields.pricing.enabled'))).toBeTruthy();
        expect(detail.queryByText('SA')).toBeNull();
      },
    );
  });

  it('a rate with its currency and where it came from', async () => {
    await inBothLocales(
      () =>
        openWith('exchange_rate.set_by_hand', {
          before: { currency: 'EGP', rate: '50', source: 'provider' },
          after: { currency: 'EGP', rate: '52.5', source: 'admin', rateId: ADMIN },
        }),
      async (t) => {
        const detail = await detailIn(t, 'exchange_rate.set_by_hand');
        expect(await detail.findAllByText(t('admin.pricing.currencyNames.EGP'))).toHaveLength(2);
        expect(detail.getByText(t('admin.audit.fields.pricing.rate'))).toBeTruthy();
        expect(detail.getByText('52.5')).toBeTruthy();
        expect(detail.getByText(t('admin.audit.values.rateSource.provider'))).toBeTruthy();
        expect(detail.getByText(t('admin.audit.values.rateSource.admin'))).toBeTruthy();
      },
    );
  });

  it('a discount with its bearer, its dates and its addition in pounds', async () => {
    await inBothLocales(
      () =>
        openWith('discount.created', {
          after: {
            discountId: ADMIN,
            countryCode: 'EG',
            percent: 50,
            bearer: 'platform',
            startsAt: STARTS,
            endsAt: null,
            enabled: true,
            explained: false,
            maxSubscriptions: 20,
            maxAddition_piasters: 700_000,
            closedAt: null,
          },
        }),
      async (t, locale) => {
        const detail = await detailIn(t, 'discount.created');
        expect(await detail.findByText(t('admin.pricing.countryNames.EG'))).toBeTruthy();
        expect(detail.getByText(t('admin.settings.units.percent', { value: 50 }))).toBeTruthy();
        expect(detail.getByText(t('admin.pricing.discounts.bearer.platform'))).toBeTruthy();
        const zone = panelTimeZone();
        expect(
          detail.getByText(
            t('admin.common.dateTime', {
              date: dayMonthYear(STARTS, locale, zone),
              time: timeOfDay(STARTS, locale, zone),
            }),
          ),
        ).toBeTruthy();
        expect(detail.getByText(t('admin.audit.fields.pricing.maxAddition'))).toBeTruthy();
        expect(detail.getByText(formatPounds(piasters(700_000), locale))).toBeTruthy();
      },
    );
  });

  it('a field of the same name on any other action keeps its stored value', async () => {
    openWith('probe.future_action', { after: { country: 'SA', bearer: 'platform' } });
    const ar: Translate = (key, values) => translate('ar', key, values);
    const detail = await detailIn(ar, 'probe.future_action');
    expect(await detail.findByText('SA')).toBeTruthy();
    expect(detail.getByText('platform')).toBeTruthy();
  });
});
