// 006:T065 (FR-804 to FR-810, FR-814, FR-817; SRS DEC-149, DEC-150, DEC-153; ADR 0031 D1 to D8):
// `/pricing`, «الأسعار والدول», through the router. Each part says what it is, in both languages; the
// countries with why one cannot be paid in and their switch; the rates, those that need a decision
// first, and the four acts; the discounts with their limits, their cost and their acts. A
// platform-borne discount is never turned on before the server's «أقصى ما ستدفعه الإدارة» was shown
// (20 subscriptions × 7,000 = 140,000 EGP) and checked, and that amount goes back with it. Every act
// asks for its reason, and a refusal is said in place.
import type {
  DiscountItem,
  ExchangeRateItem,
  ExchangeRateRecord,
  PricingCountryItem,
} from '@ijazah/contracts/admin';
import { addHours } from '@ijazah/time';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import {
  inBothLocales,
  mutation,
  query,
  refusal,
  renderApp,
  type Translate,
} from '../../test/app-harness';
import { HOME } from '../home/queries';

afterEach(() => setLocale('ar'));

const ar: Translate = (key, values) => translate('ar', key, values);
/** Lets a press's mutation, if one was started, reach the client before a "nothing sent" check. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const ADMIN = '0193a6f0-0000-7000-8000-0000000000f1';
const id = (n: number) => `0193a6f0-0000-7000-8000-0000000000d${n}`;
const KEY: unknown = expect.stringMatching(/^[0-9a-f-]{36}$/);
const ANY_ZONE: unknown = expect.any(String);
const REASON = 'تعليمات المالك';

const countries: PricingCountryItem[] = [
  { code: 'EG', currency: 'EGP', enabled: true, refusal: null, lastChange: null },
  {
    code: 'SA',
    currency: 'SAR',
    enabled: false,
    refusal: 'country_off',
    lastChange: {
      adminId: ADMIN,
      adminName: 'سارة عادل',
      changedAt: '2026-12-10T09:00:00.000Z',
      reason: 'توقفت خدمة الدفع',
    },
  },
  {
    code: 'TR',
    currency: 'TRY',
    enabled: true,
    refusal: 'currency_not_chargeable',
    // Its entry was not found: who and when stand alone.
    lastChange: { adminId: ADMIN, adminName: 'منى', changedAt: '2026-12-10T09:00:00.000Z' },
  },
  { code: 'SY', currency: 'SYP', enabled: true, refusal: 'rate_missing', lastChange: null },
];

const rate = (n: number, text: string): ExchangeRateRecord => ({
  rateId: id(n),
  rate: text,
  source: 'provider',
  sourceDate: '2026-12-15',
  fetchedAt: '2026-12-15T06:00:00.000Z',
  decision: null,
});
const plain: ExchangeRateItem = {
  currency: 'SAR',
  inForce: rate(1, '3.75'),
  fromSource: rate(1, '3.75'),
  returnRate: '3.75',
  waiting: null,
  hoursSinceFetched: 3,
  stale: false,
};
const byHand: ExchangeRateItem = {
  currency: 'AED',
  inForce: {
    ...rate(2, '3.7'),
    source: 'admin',
    sourceDate: null,
    decision: {
      adminId: ADMIN,
      adminName: 'سارة عادل',
      decidedAt: addHours(new Date(), -(3 * 24 + 1)),
      reason: 'المصدر متوقف',
    },
  },
  fromSource: rate(3, '3.67'),
  returnRate: '3.65',
  waiting: null,
  hoursSinceFetched: 3,
  stale: false,
};
const late: ExchangeRateItem = {
  currency: 'KWD',
  inForce: rate(4, '0.307'),
  fromSource: rate(4, '0.307'),
  returnRate: '0.307',
  waiting: null,
  hoursSinceFetched: 76,
  stale: true,
};
const waiting: ExchangeRateItem = {
  currency: 'EGP',
  inForce: rate(5, '50'),
  fromSource: rate(6, '61'),
  returnRate: '61',
  waiting: { ...rate(6, '61'), movedPercent: 22 },
  hoursSinceFetched: 3,
  stale: false,
};

const shared: DiscountItem = {
  discountId: id(7),
  countryCode: 'EG',
  percent: 50,
  bearer: 'teacher_and_platform',
  startsAt: '2026-12-01T08:00:00.000Z',
  endsAt: null,
  enabled: true,
  inForce: true,
  explanation: null,
  limits: null,
  priced: { assessments: 4, packages: 9 },
  cost_piasters: 0,
  createdBy: null,
  createdAt: '2026-12-01T08:00:00.000Z',
  closedBy: null,
  closedAt: null,
};
/** The worked example: at most 20 subscriptions, at most 7,000 EGP for one, 140,000 EGP in all. */
const platform: DiscountItem = {
  ...shared,
  discountId: id(8),
  countryCode: 'SA',
  percent: 40,
  bearer: 'platform',
  enabled: false,
  inForce: false,
  limits: {
    maxSubscriptions: 20,
    maxAddition_piasters: 700_000,
    most_piasters: 14_000_000,
    usesTaken: 20,
  },
  cost_piasters: 350_000,
  createdBy: { adminId: ADMIN, displayName: 'سارة عادل' },
  createdReason: 'موسم رمضان',
  lastSwitch: {
    adminId: ADMIN,
    displayName: 'منى',
    enabled: false,
    switchedAt: '2026-12-04T08:00:00.000Z',
    reason: 'اكتمل العدد',
  },
};
const ended: DiscountItem = {
  ...shared,
  discountId: id(9),
  countryCode: 'TR',
  percent: 10,
  closedAt: '2026-12-05T08:00:00.000Z',
  closedBy: { adminId: ADMIN, displayName: 'سارة عادل' },
  closedReason: 'خصم أكبر مكانه',
};

function fakeApi() {
  const api = {
    pricingCountries: { list: query(), setEnabled: mutation() },
    exchangeRates: {
      list: query(),
      accept: mutation(),
      refuse: mutation(),
      setByHand: mutation(),
      returnToSource: mutation(),
    },
    discounts: {
      list: query(),
      preview: query(),
      create: mutation(),
      replace: mutation(),
      end: mutation(),
      switch: mutation(),
    },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.pricingCountries.list.query.mockResolvedValue({ items: countries });
  api.exchangeRates.list.query.mockResolvedValue({ items: [plain, byHand, late, waiting] });
  api.discounts.list.query.mockImplementation(async (input) =>
    (input as { cursor?: string }).cursor === 'next'
      ? { items: [ended] }
      : { items: [shared, platform], nextCursor: 'next' },
  );
  api.discounts.preview.query.mockResolvedValue({ most_piasters: 14_000_000 });
  for (const act of [
    api.pricingCountries.setEnabled,
    api.exchangeRates.accept,
    api.exchangeRates.refuse,
    api.exchangeRates.setByHand,
    api.exchangeRates.returnToSource,
    api.discounts.create,
    api.discounts.replace,
    api.discounts.end,
    api.discounts.switch,
  ]) {
    act.mutate.mockResolvedValue(undefined);
  }
  api.home.summary.query.mockResolvedValue({
    queues: {
      applications: { open: 0, waitingOnApplicant: 0 },
      credentials: { open: 0, addedSubjects: 0 },
    },
    latestActions: [],
  });
  api.auth.me.query.mockResolvedValue({ adminId: ADMIN, displayName: 'منى', email: 'a@b.c' });
  return api;
}

/** The home's counts with so many exchange rates waiting. */
const homeWith = (count: number) => ({
  queues: {
    applications: { open: 0, waitingOnApplicant: 0 },
    credentials: { open: 0, addedSubjects: 0 },
  },
  latestActions: [],
  exchangeRates: { waiting: count, stale: 0 },
});
function waitingHome(count: number) {
  const api = fakeApi();
  api.home.summary.query.mockResolvedValue(homeWith(count));
  return api;
}

function open(part?: 'countries' | 'rates' | 'discounts', api = fakeApi()) {
  const at = part === undefined ? '/pricing' : `/pricing?part=${part}`;
  return { ...renderApp({ at, session: { token: 't', step: 'verified' }, api }), api };
}

type Box = ReturnType<typeof within>;

async function rowOf(text: string) {
  const cell = await screen.findByText(text);
  return within(cell.closest('tr') as HTMLElement);
}
async function dialog(title: string): Promise<Box> {
  const heading = await screen.findByRole('heading', { level: 2, name: title });
  return within(heading.closest('section.dialog') as HTMLElement);
}
const button = (box: Box, name: string) => box.getByRole('button', { name }) as HTMLButtonElement;
const fill = (box: Box, label: string, value: string) =>
  fireEvent.change(box.getByLabelText(label), { target: { value } });
const closed = (title: string) =>
  waitFor(() => expect(screen.queryByRole('heading', { level: 2, name: title })).toBeNull());

/** A drawn line without the isolates the catalogue sets around each value. */
const plainText = (text: string | null | undefined) => text?.replace(/[\u2066-\u2069]/g, '');

const country = (code: 'EG' | 'SA' | 'TR' | 'SY', t = ar) =>
  t(`admin.pricing.countryNames.${code}`);
const currency = (code: ExchangeRateItem['currency'], t = ar) =>
  t(`admin.pricing.currencyNames.${code}`);
const line = (text: string, code: ExchangeRateItem['currency'], t = ar) =>
  t('admin.pricing.rateLine', { rate: text, currency: currency(code, t) });
const nameOf = ({ countryCode, percent }: DiscountItem, t = ar) =>
  t('admin.pricing.discounts.name', {
    country: country(countryCode as 'EG' | 'SA' | 'TR', t),
    percent,
  });
const pounds = (amount: string, t = ar) => t('admin.common.amount', { amount });
const MOST = () => ar('admin.pricing.discounts.most', { amount: pounds('140,000.00') });

describe('/pricing: its parts', () => {
  it.each(['countries', 'rates', 'discounts'] as const)(
    'the part %s says what it is, behind its «i», in both languages',
    async (part) => {
      await inBothLocales(
        () => open(part === 'countries' ? undefined : part),
        async (t) => {
          const title = t(`admin.pricing.parts.${part}`);
          fireEvent.click(
            await screen.findByRole('button', {
              name: t('admin.settings.explainButton.a11y', { setting: title }),
            }),
          );
          const [first] = t(`admin.pricing.explain.${part}`).split('\n');
          expect(await screen.findByText(first as string, { exact: false })).toBeTruthy();
        },
      );
    },
  );

  it('reads the part in the address alone, and opens another by its tab', async () => {
    const { api } = open();
    await screen.findByText(country('EG'));
    expect(api.exchangeRates.list.query).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('tab', { name: ar('admin.pricing.parts.rates') }));
    expect(await screen.findByText(currency('SAR'))).toBeTruthy();
  });

  it('says a read that failed, and reads again on the retry', async () => {
    const api = fakeApi();
    api.exchangeRates.list.query.mockRejectedValueOnce(refusal('FORBIDDEN'));
    open('rates', api);
    fireEvent.click(await screen.findByRole('button', { name: ar('admin.common.action.retry') }));
    expect(await screen.findByText(currency('SAR'))).toBeTruthy();
  });
});

describe('/pricing: the countries (FR-805, FR-806)', () => {
  it('lists each with its currency, on or off, and why it cannot be paid in', async () => {
    await inBothLocales(
      () => open(),
      async (t) => {
        const egypt = await rowOf(country('EG', t));
        expect(egypt.getByText(currency('EGP', t))).toBeTruthy();
        expect(egypt.getByText(t('admin.pricing.countries.on'))).toBeTruthy();
        expect(egypt.getByText(t('admin.pricing.countries.payable'))).toBeTruthy();
        expect(egypt.getByText(t('admin.pricing.countries.neverChanged'))).toBeTruthy();
        const saudi = await rowOf(country('SA', t));
        expect(saudi.getByText(t('admin.pricing.countries.off'))).toBeTruthy();
        expect(saudi.getByText(t('admin.pricing.countries.refusal.country_off'))).toBeTruthy();
        // FR-817: who, when and why, in one line.
        expect(plainText(saudi.getByText(/سارة عادل/).textContent)).toMatch(
          /^سارة عادل · .+: توقفت خدمة الدفع$/,
        );
        const turkey = await rowOf(country('TR', t));
        expect(plainText(turkey.getByText(/منى/).textContent)).toMatch(/^منى · [^:]+$/);
        expect(
          turkey.getByText(t('admin.pricing.countries.refusal.currency_not_chargeable')),
        ).toBeTruthy();
        const syria = await rowOf(country('SY', t));
        expect(syria.getByText(t('admin.pricing.countries.refusal.rate_missing'))).toBeTruthy();
      },
    );
  });

  it('turns one on with a reason, then reads the countries again', async () => {
    const { api } = open();
    const title = ar('admin.pricing.countries.turnOn.title', { country: country('SA') });
    fireEvent.click(await screen.findByRole('button', { name: title }));
    const box = await dialog(title);
    const confirm = button(box, ar('admin.pricing.countries.turnOn.confirm'));
    expect(confirm.disabled).toBe(true);
    fill(box, ar('admin.pricing.countries.reasonLabel'), `  ${REASON}  `);
    fireEvent.click(confirm);
    await closed(title);
    expect(api.pricingCountries.setEnabled.mutate).toHaveBeenCalledExactlyOnceWith({
      code: 'SA',
      enabled: true,
      reason: REASON,
      idempotencyKey: KEY,
    });
    await waitFor(() => expect(api.pricingCountries.list.query).toHaveBeenCalledTimes(2));
  });

  it('turns one off, says what runs is untouched, and keeps its key and its window on a refusal', async () => {
    const api = fakeApi();
    api.pricingCountries.setEnabled.mutate.mockRejectedValue(
      refusal('CONFLICT', [{ path: 'cause', code: 'country_unchanged' }]),
    );
    open(undefined, api);
    const title = ar('admin.pricing.countries.turnOff.title', { country: country('EG') });
    fireEvent.click(await screen.findByRole('button', { name: title }));
    const box = await dialog(title);
    expect(box.getByText(ar('admin.pricing.countries.turnOff.kept'))).toBeTruthy();
    fill(box, ar('admin.pricing.countries.reasonLabel'), REASON);
    fireEvent.click(button(box, ar('admin.pricing.countries.turnOff.confirm')));
    expect(
      await box.findByText(ar('admin.pricing.countries.refused.country_unchanged')),
    ).toBeTruthy();
    fireEvent.click(button(box, ar('admin.pricing.countries.turnOff.confirm')));
    await waitFor(() => expect(api.pricingCountries.setEnabled.mutate).toHaveBeenCalledTimes(2));
    const keys = api.pricingCountries.setEnabled.mutate.mock.calls.map(
      ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
    );
    expect(keys[1]).toBe(keys[0]);
  });

  it('refuses a reason longer than the server keeps, sending nothing', async () => {
    const { api } = open();
    const title = ar('admin.pricing.countries.turnOn.title', { country: country('SA') });
    fireEvent.click(await screen.findByRole('button', { name: title }));
    const box = await dialog(title);
    fill(box, ar('admin.pricing.countries.reasonLabel'), 'س'.repeat(501));
    expect(box.getByText(ar('admin.pricing.reasonTooLong', { max: 500 }))).toBeTruthy();
    fireEvent.click(button(box, ar('admin.pricing.countries.turnOn.confirm')));
    await settle();
    expect(api.pricingCountries.setEnabled.mutate).not.toHaveBeenCalled();
  });
});

describe('/pricing: the rates (FR-809)', () => {
  it('puts the one that waits first, then the late one, each said in words', async () => {
    await inBothLocales(
      () => open('rates'),
      async (t) => {
        const egp = await rowOf(currency('EGP', t));
        expect(egp.getByText(line('50', 'EGP', t))).toBeTruthy();
        expect(egp.getByText(line('61', 'EGP', t))).toBeTruthy();
        const kwd = await rowOf(currency('KWD', t));
        expect(kwd.getByText(t('admin.pricing.rates.staleDays', { days: 3 }))).toBeTruthy();
        const aed = await rowOf(currency('AED', t));
        // 006:T072 (item 18): since when it is set by hand, in whole days.
        expect(aed.getByText(t('admin.pricing.rates.byHandSince', { days: 3 }))).toBeTruthy();
        expect(aed.getByText(/المصدر متوقف/)).toBeTruthy();
        const order = screen
          .getAllByRole('row')
          .slice(1)
          .map((row) => row.querySelector('strong')?.textContent);
        expect(order).toEqual([
          currency('EGP', t),
          currency('KWD', t),
          currency('SAR', t),
          currency('AED', t),
        ]);
      },
    );
  });

  // 002:T286 (SRS DEC-200): what waits is said first and plainly, whichever way the page was opened.
  it('says above the table what waits: the rate in use, the new one, the move', async () => {
    await inBothLocales(
      () => open('rates'),
      async (t) => {
        const title = await screen.findByText(
          t('admin.pricing.rates.waitingNow.title', { count: 1 }),
        );
        const said = title.closest('.banner') as HTMLElement;
        const said22 = t('admin.pricing.rates.waitingNow.line', {
          now: line('50', 'EGP', t),
          next: line('61', 'EGP', t),
          percent: '+22%',
        });
        // The number format sets a direction mark before the sign.
        const bare = (text: string | null) => text?.replace(/[\u200e\u200f\u2066-\u2069]/g, '');
        expect(bare(said.textContent)).toContain(bare(said22));
        expect(within(said).getByText(t('admin.pricing.rates.waitingNow.text'))).toBeTruthy();
        expect(title.compareDocumentPosition(screen.getByRole('table'))).toBe(
          Node.DOCUMENT_POSITION_FOLLOWING,
        );
      },
    );
  });

  it('says nothing above the table where no rate waits', async () => {
    const api = fakeApi();
    api.exchangeRates.list.query.mockResolvedValue({ items: [plain, late] });
    open('rates', api);
    await screen.findByRole('table');
    expect(screen.queryByText(ar('admin.pricing.rates.waitingNow.text'))).toBeNull();
  });

  it('opens on the rates while one waits, and on the countries otherwise or when they are named', async () => {
    const first = open(undefined, waitingHome(1));
    expect(
      await screen.findByText(ar('admin.pricing.rates.waitingNow.title', { count: 1 })),
    ).toBeTruthy();
    first.view.unmount();
    for (const [part, count] of [
      [undefined, 0],
      ['countries', 1],
    ] as const) {
      const { view } = open(part, waitingHome(count));
      await rowOf(country('EG'));
      await settle();
      expect(screen.queryByText(ar('admin.pricing.rates.list.inForce'))).toBeNull();
      view.unmount();
    }
  });

  // PR #188 r1, finding 6: the part is picked once, by the first count, and kept.
  // `hidden`: an open dialog hides the page behind it.
  const selected = (part: 'countries' | 'rates') =>
    screen
      .getByRole('tab', { name: ar(`admin.pricing.parts.${part}`), hidden: true })
      .getAttribute('aria-selected');

  it('stays on the rates after the one that waited is accepted', async () => {
    const { api, queries } = open(undefined, waitingHome(1));
    const title = ar('admin.pricing.rates.accept.title', { currency: currency('EGP') });
    fireEvent.click(await screen.findByRole('button', { name: title }));
    const box = await dialog(title);
    fill(box, ar('admin.pricing.rates.reasonLabel'), REASON);
    api.home.summary.query.mockResolvedValue(homeWith(0));
    fireEvent.click(button(box, ar('admin.pricing.rates.accept.confirm')));
    await closed(title);
    await waitFor(() => expect(queries.getQueryData(HOME)).toEqual(homeWith(0)));
    await settle();
    expect(selected('rates')).toBe('true');
  });

  it('stays on the countries, and in the form open there, when a rate starts to wait', async () => {
    const { api, queries } = open(undefined, waitingHome(0));
    const title = ar('admin.pricing.countries.turnOn.title', { country: country('SA') });
    fireEvent.click(await screen.findByRole('button', { name: title }));
    const box = await dialog(title);
    fill(box, ar('admin.pricing.countries.reasonLabel'), REASON);
    await waitFor(() => expect(queries.getQueryData(HOME)).toEqual(homeWith(0)));
    await settle();
    api.home.summary.query.mockResolvedValue(homeWith(1));
    await queries.invalidateQueries({ queryKey: HOME });
    await waitFor(() => expect(queries.getQueryData(HOME)).toEqual(homeWith(1)));
    await settle();
    expect(selected('countries')).toBe('true');
    expect(box.getByDisplayValue(REASON).isConnected).toBe(true);
  });

  it('says «سعر ينتظر موافقتك: تغيّر بنسبة», with the sign of the move', async () => {
    await inBothLocales(
      () => open('rates'),
      async (t, locale) => {
        const egp = await rowOf(currency('EGP', t));
        const badge = egp.getByText(
          locale === 'ar' ? /سعر ينتظر موافقتك: تغيّر بنسبة/ : /A rate waits for your approval/,
        );
        expect(badge.textContent).toContain('+22%');
      },
    );
  });

  it.each(['accept', 'refuse'] as const)(
    'decides the one that waits (%s) by its id, showing the rate now and after',
    async (act) => {
      const { api } = open('rates');
      const title = ar(`admin.pricing.rates.${act}.title`, { currency: currency('EGP') });
      fireEvent.click(await screen.findByRole('button', { name: title }));
      const box = await dialog(title);
      expect(box.getAllByText(line('50', 'EGP'))).toHaveLength(act === 'accept' ? 1 : 2);
      expect(box.queryAllByText(line('61', 'EGP'))).toHaveLength(act === 'accept' ? 1 : 0);
      fill(box, ar('admin.pricing.rates.reasonLabel'), REASON);
      fireEvent.click(button(box, ar(`admin.pricing.rates.${act}.confirm`)));
      await closed(title);
      expect(api.exchangeRates[act].mutate).toHaveBeenCalledExactlyOnceWith({
        rateId: id(6),
        reason: REASON,
        idempotencyKey: KEY,
      });
      // A rate decides what the home counts, so the home is read again.
      await waitFor(() => expect(api.home.summary.query).toHaveBeenCalledTimes(2));
    },
  );

  it('sets one by hand, not before the rate is a number above zero', async () => {
    const { api } = open('rates');
    const title = ar('admin.pricing.rates.setByHand.title', { currency: currency('SAR') });
    fireEvent.click(await screen.findByRole('button', { name: title }));
    const box = await dialog(title);
    fill(box, ar('admin.pricing.rates.reasonLabel'), REASON);
    const label = ar('admin.pricing.rates.setByHand.rateLabel');
    const confirm = button(box, ar('admin.pricing.rates.setByHand.confirm'));
    for (const typed of ['0', '0.00', '3,75', '-1', 'abc', '1.123456789']) {
      fill(box, label, typed);
      expect(box.getByText(ar('admin.pricing.rates.setByHand.rateInvalid'))).toBeTruthy();
      expect(confirm.disabled).toBe(true);
    }
    fill(box, label, ' 3.8 ');
    expect(box.getByText(line('3.75', 'SAR'))).toBeTruthy();
    expect(box.getByText(line('3.8', 'SAR'))).toBeTruthy();
    fireEvent.click(confirm);
    await closed(title);
    expect(api.exchangeRates.setByHand.mutate).toHaveBeenCalledExactlyOnceWith({
      currency: 'SAR',
      rate: '3.8',
      reason: REASON,
      idempotencyKey: KEY,
    });
  });

  it('one far from the rate in force is sent again, confirmed, only by a second press; another figure starts over', async () => {
    const api = fakeApi();
    api.exchangeRates.setByHand.mutate.mockRejectedValue(
      refusal('CONFLICT', [{ path: 'cause', code: 'rate_far' }]),
    );
    open('rates', api);
    const title = ar('admin.pricing.rates.setByHand.title', { currency: currency('SAR') });
    fireEvent.click(await screen.findByRole('button', { name: title }));
    const box = await dialog(title);
    fill(box, ar('admin.pricing.rates.reasonLabel'), REASON);
    const label = ar('admin.pricing.rates.setByHand.rateLabel');
    const plain = ar('admin.pricing.rates.setByHand.confirm');
    const again = ar('admin.pricing.rates.setByHand.confirmFar');
    const sent = { currency: 'SAR', rate: '37.5', reason: REASON, idempotencyKey: KEY };
    fill(box, label, '37.5');
    fireEvent.click(button(box, plain));
    expect(await box.findByText(ar('admin.pricing.rates.refused.rate_far'))).toBeTruthy();
    expect(api.exchangeRates.setByHand.mutate).toHaveBeenLastCalledWith(sent);
    fill(box, label, '3.8');
    expect(button(box, plain)).toBeTruthy();
    fill(box, label, '37.5');
    api.exchangeRates.setByHand.mutate.mockResolvedValue(undefined);
    fireEvent.click(button(box, again));
    await closed(title);
    expect(api.exchangeRates.setByHand.mutate).toHaveBeenLastCalledWith({
      ...sent,
      farConfirmed: true,
    });
  });

  it('returns to the source only a rate set by hand, and says its refusal in place', async () => {
    const api = fakeApi();
    api.exchangeRates.returnToSource.mutate.mockRejectedValue(
      refusal('CONFLICT', [{ path: 'cause', code: 'no_source_rate' }]),
    );
    open('rates', api);
    const titleOf = (code: 'SAR' | 'AED') =>
      ar('admin.pricing.rates.returnToSource.title', { currency: currency(code) });
    const back = await screen.findByRole('button', { name: titleOf('AED') });
    // Read before the dialog opens: it hides the page behind it from a role query.
    expect(screen.queryByRole('button', { name: titleOf('SAR') })).toBeNull();
    fireEvent.click(back);
    const box = await dialog(titleOf('AED'));
    // PR #176 r1 Minor 4: the rate the return applies, not the source's last one.
    expect(box.getByText(line('3.65', 'AED'))).toBeTruthy();
    expect(box.queryByText(line('3.67', 'AED'))).toBeNull();
    fill(box, ar('admin.pricing.rates.reasonLabel'), REASON);
    fireEvent.click(button(box, ar('admin.pricing.rates.returnToSource.confirm')));
    expect(await box.findByText(ar('admin.pricing.rates.refused.no_source_rate'))).toBeTruthy();
    expect(api.exchangeRates.returnToSource.mutate).toHaveBeenCalledExactlyOnceWith({
      currency: 'AED',
      reason: REASON,
      idempotencyKey: KEY,
    });
  });
});

describe('/pricing: the discounts (FR-810, FR-814)', () => {
  const card = async (item: DiscountItem, t = ar) =>
    within((await screen.findByText(nameOf(item, t))).closest('.card') as HTMLElement);

  it('lists each with its state, its bearer, its limits, its uses and its cost', async () => {
    await inBothLocales(
      () => open('discounts'),
      async (t) => {
        const one = await card(shared, t);
        expect(one.getByText(t('admin.pricing.discounts.state.inForce'))).toBeTruthy();
        expect(
          one.getByText(t('admin.pricing.discounts.bearer.teacher_and_platform')),
        ).toBeTruthy();
        expect(one.getByText(t('admin.pricing.discounts.notExplained'))).toBeTruthy();
        expect(one.queryByText(t('admin.pricing.discounts.fields.cost'))).toBeNull();
        const two = await card(platform, t);
        expect(two.getByText(t('admin.pricing.discounts.state.off'))).toBeTruthy();
        expect(two.getByText(t('admin.pricing.discounts.bearer.platform'))).toBeTruthy();
        expect(
          two.getByText(
            t('admin.pricing.discounts.limit', { count: 20, amount: pounds('7,000.00', t) }),
          ),
        ).toBeTruthy();
        expect(
          two.getByText(t('admin.pricing.discounts.uses', { taken: 20, max: 20 })),
        ).toBeTruthy();
        expect(two.getByText(t('admin.pricing.discounts.full'))).toBeTruthy();
        expect(two.getByText(pounds('3,500.00', t))).toBeTruthy();
      },
    );
  });

  // 006:T065 (FR-817).
  it('says who made it, who turned it on or off last and who ended it, each with the reason', async () => {
    await inBothLocales(
      () => open('discounts'),
      async (t) => {
        const told = (box: Box, field: 'made' | 'turnedOn' | 'turnedOff' | 'closed') =>
          plainText(
            box.queryByText(t(`admin.pricing.discounts.fields.${field}`))?.parentElement
              ?.textContent,
          );
        const one = await card(shared, t);
        expect(told(one, 'made')).toContain(
          plainText(t('admin.pricing.discounts.bySystem', { date: '' }))?.trim(),
        );
        expect([told(one, 'turnedOn'), told(one, 'turnedOff')]).toEqual([undefined, undefined]);
        const two = await card(platform, t);
        expect(told(two, 'made')).toMatch(/سارة عادل · .+: موسم رمضان$/);
        expect(told(two, 'turnedOff')).toMatch(/منى · .+: اكتمل العدد$/);
        expect(told(two, 'turnedOn')).toBeUndefined();
        const pages = screen.getByRole('navigation', { name: t('admin.common.a11y.pages') });
        fireEvent.click(within(pages).getByRole('button', { name: '2' }));
        expect(told(await card(ended, t), 'closed')).toMatch(/سارة عادل · .+: خصم أكبر مكانه$/);
      },
    );
  });

  it('reads the past ones by the server’s cursor, and offers no act on an ended one', async () => {
    const { api } = open('discounts');
    await card(shared);
    const pages = screen.getByRole('navigation', { name: ar('admin.common.a11y.pages') });
    fireEvent.click(within(pages).getByRole('button', { name: '2' }));
    const past = await card(ended);
    expect(api.discounts.list.query).toHaveBeenLastCalledWith({ cursor: 'next' });
    expect(past.getByText(ar('admin.pricing.discounts.state.closed'))).toBeTruthy();
    expect(past.queryAllByRole('button')).toHaveLength(0);
  });

  it('turns a platform-borne one on only once its most, 140,000 EGP, was shown and checked', async () => {
    const { api } = open('discounts');
    const title = ar('admin.pricing.discounts.turnOn.title', { discount: nameOf(platform) });
    fireEvent.click(await screen.findByRole('button', { name: title }));
    const box = await dialog(title);
    expect(box.getByText(MOST())).toBeTruthy();
    fill(box, ar('admin.pricing.discounts.reasonLabel'), REASON);
    const confirm = button(box, ar('admin.pricing.discounts.turnOn.confirm'));
    expect(confirm.disabled).toBe(true);
    fireEvent.click(box.getByRole('checkbox', { name: ar('admin.pricing.discounts.mostSeen') }));
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await closed(title);
    expect(api.discounts.switch.mutate).toHaveBeenCalledExactlyOnceWith({
      discountId: id(8),
      enabled: true,
      shownMost_piasters: 14_000_000,
      reason: REASON,
    });
  });

  it('turns one off with a reason alone, and no amount', async () => {
    const { api } = open('discounts');
    const title = ar('admin.pricing.discounts.turnOff.title', { discount: nameOf(shared) });
    fireEvent.click(await screen.findByRole('button', { name: title }));
    const box = await dialog(title);
    fill(box, ar('admin.pricing.discounts.reasonLabel'), REASON);
    fireEvent.click(button(box, ar('admin.pricing.discounts.turnOff.confirm')));
    await closed(title);
    expect(api.discounts.switch.mutate).toHaveBeenCalledExactlyOnceWith({
      discountId: id(7),
      enabled: false,
      reason: REASON,
    });
  });

  it('ends one for good, and says who was first on a refusal', async () => {
    const api = fakeApi();
    api.discounts.end.mutate.mockRejectedValue(
      refusal('CONFLICT', [{ path: 'cause', code: 'discount_closed' }]),
    );
    open('discounts', api);
    const title = ar('admin.pricing.discounts.end.title', { discount: nameOf(shared) });
    fireEvent.click(await screen.findByRole('button', { name: title }));
    const box = await dialog(title);
    expect(box.getByText(ar('admin.pricing.discounts.end.final'))).toBeTruthy();
    fill(box, ar('admin.pricing.discounts.reasonLabel'), REASON);
    fireEvent.click(button(box, ar('admin.pricing.discounts.end.confirm')));
    expect(
      await box.findByText(ar('admin.pricing.discounts.refused.discount_closed')),
    ).toBeTruthy();
    expect(api.discounts.end.mutate).toHaveBeenCalledExactlyOnceWith({
      discountId: id(7),
      reason: REASON,
    });
  });

  const form = (key: string) => ar(`admin.pricing.discounts.form.${key}` as MessageKey);

  /** Opens the new discount's form with Egypt, 50% and the platform as its bearer. */
  async function platformForm(api = fakeApi()) {
    open('discounts', api);
    fireEvent.click(await screen.findByRole('button', { name: ar('admin.pricing.discounts.add') }));
    const box = await dialog(ar('admin.pricing.discounts.create.title'));
    fireEvent.click(await box.findByRole('radio', { name: country('EG') }));
    fill(box, form('percent'), '50');
    fireEvent.click(
      box.getByRole('radio', { name: ar('admin.pricing.discounts.bearer.platform') }),
    );
    expect(button(box, form('next')).disabled).toBe(true);
    fill(box, form('maxSubscriptions'), '20');
    fill(box, form('maxAddition'), '7000');
    return { box, api };
  }

  it('makes a platform-borne one turned on only after the server’s 140,000 EGP was shown and checked', async () => {
    const { box, api } = await platformForm();
    fireEvent.click(box.getByRole('checkbox', { name: form('enabled') }));
    fireEvent.click(button(box, form('next')));
    expect(await box.findByText(MOST())).toBeTruthy();
    expect(api.discounts.preview.query).toHaveBeenCalledWith({
      maxSubscriptions: 20,
      maxAddition_piasters: 700_000,
    });
    fill(box, ar('admin.pricing.discounts.reasonLabel'), REASON);
    const confirm = button(box, ar('admin.pricing.discounts.create.confirm'));
    expect(confirm.disabled).toBe(true);
    fireEvent.click(box.getByRole('checkbox', { name: ar('admin.pricing.discounts.mostSeen') }));
    fireEvent.click(confirm);
    await closed(ar('admin.pricing.discounts.create.title'));
    expect(api.discounts.create.mutate).toHaveBeenCalledExactlyOnceWith({
      countryCode: 'EG',
      terms: {
        bearer: 'platform',
        percent: 50,
        timezone: ANY_ZONE,
        enabled: true,
        maxSubscriptions: 20,
        maxAddition_piasters: 700_000,
        shownMost_piasters: 14_000_000,
      },
      reason: REASON,
    });
  });

  it('asks for the check again when the terms are reopened', async () => {
    const { box } = await platformForm();
    fireEvent.click(box.getByRole('checkbox', { name: form('enabled') }));
    fireEvent.click(button(box, form('next')));
    await box.findByText(MOST());
    fill(box, ar('admin.pricing.discounts.reasonLabel'), REASON);
    fireEvent.click(box.getByRole('checkbox', { name: ar('admin.pricing.discounts.mostSeen') }));
    expect(button(box, ar('admin.pricing.discounts.create.confirm')).disabled).toBe(false);
    fireEvent.click(button(box, form('back')));
    fireEvent.click(button(box, form('next')));
    await box.findByText(MOST());
    expect(button(box, ar('admin.pricing.discounts.create.confirm')).disabled).toBe(true);
  });

  it('confirms nothing while the most could not be worked out', async () => {
    const api = fakeApi();
    api.discounts.preview.query.mockRejectedValue(refusal('FORBIDDEN'));
    const { box } = await platformForm(api);
    fireEvent.click(button(box, form('next')));
    expect(await box.findByText(ar('admin.pricing.discounts.mostFailed'))).toBeTruthy();
    fill(box, ar('admin.pricing.discounts.reasonLabel'), REASON);
    expect(button(box, ar('admin.pricing.discounts.create.confirm')).disabled).toBe(true);
  });

  it('makes a shared one with a start, an end and an explanation, kept off, with no amount asked', async () => {
    const { api } = open('discounts');
    fireEvent.click(await screen.findByRole('button', { name: ar('admin.pricing.discounts.add') }));
    const title = ar('admin.pricing.discounts.create.title');
    const box = await dialog(title);
    fireEvent.click(await box.findByRole('radio', { name: country('SA') }));
    fill(box, form('percent'), '101');
    expect(box.getByText(form('percentInvalid'))).toBeTruthy();
    fill(box, form('percent'), '25');
    for (const check of ['startLater', 'hasEnd', 'explain']) {
      fireEvent.click(box.getByRole('checkbox', { name: form(check) }));
    }
    expect(button(box, form('next')).disabled).toBe(true);
    fill(box, form('startDate'), '20122026');
    fill(box, form('startTime'), '10:00');
    fill(box, form('endDate'), '20/01/2027');
    fill(box, form('endTime'), '23:30');
    fill(box, form('explanationAr'), 'خصم الافتتاح');
    fill(box, form('explanationEn'), 'Opening discount');
    fireEvent.click(button(box, form('next')));
    expect(box.getByText(ar('admin.pricing.discounts.savedOff'))).toBeTruthy();
    fill(box, ar('admin.pricing.discounts.reasonLabel'), REASON);
    fireEvent.click(button(box, ar('admin.pricing.discounts.create.confirm')));
    await closed(title);
    expect(api.discounts.preview.query).not.toHaveBeenCalled();
    expect(api.discounts.create.mutate).toHaveBeenCalledExactlyOnceWith({
      countryCode: 'SA',
      terms: {
        bearer: 'teacher_and_platform',
        percent: 25,
        timezone: ANY_ZONE,
        enabled: false,
        start: { localDate: '2026-12-20', localTime: '10:00' },
        end: { localDate: '2027-01-20', localTime: '23:30' },
        explanation: { ar: 'خصم الافتتاح', en: 'Opening discount' },
      },
      reason: REASON,
    });
  });

  it('replaces one from its own terms, and says a refused end in place', async () => {
    const api = fakeApi();
    api.discounts.replace.mutate.mockRejectedValue(
      refusal('VALIDATION_FAILED', [{ path: 'terms.end', code: 'already_past' }]),
    );
    open('discounts', api);
    const title = ar('admin.pricing.discounts.replace.title', { discount: nameOf(platform) });
    fireEvent.click(await screen.findByRole('button', { name: title }));
    const box = await dialog(title);
    expect((box.getByLabelText(form('maxSubscriptions')) as HTMLInputElement).value).toBe('20');
    expect((box.getByLabelText(form('maxAddition')) as HTMLInputElement).value).toMatch(/^7000/);
    fill(box, form('percent'), '30');
    fireEvent.click(button(box, form('next')));
    expect(await box.findByText(MOST())).toBeTruthy();
    fill(box, ar('admin.pricing.discounts.reasonLabel'), REASON);
    fireEvent.click(button(box, ar('admin.pricing.discounts.replace.confirm')));
    expect(await box.findByText(ar('admin.pricing.discounts.refused.already_past'))).toBeTruthy();
    expect(api.discounts.replace.mutate).toHaveBeenCalledExactlyOnceWith({
      discountId: id(8),
      terms: {
        bearer: 'platform',
        percent: 30,
        timezone: ANY_ZONE,
        enabled: false,
        maxSubscriptions: 20,
        maxAddition_piasters: 700_000,
      },
      reason: REASON,
    });
  });
});
