// 006:T065 (FR-813, FR-817; SRS DEC-149, DEC-151): an order in another currency on the payments monitor.
// Its charge of 76.00 SAR beside the 698.14 EGP it brought, in the list and on its panel, with the
// instalment fee in it, the administration's addition apart from the teacher's share, and the refund in
// both. While its pounds are not recorded they are said to be awaited, never the 0 the published field
// carries. The home's link and a tab list those orders alone. An administrator records the pounds with a
// reason, and corrects the record, each through a confirmation that repeats the figure beside the
// charge; every refusal is said in words.
import { piasters } from '@ijazah/money';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { formatMoney, formatPounds } from '../../lib/format';
import { inBothLocales, mutation, query, refusal, renderApp } from '../../test/app-harness';

afterEach(() => setLocale('ar'));

const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);
const id = (n: number) => `0193a6f0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const PAYMENT = id(1);
const sar = (halalas: number) => ({ currency: 'SAR', amount_minor: halalas }) as const;

const row = {
  paymentId: PAYMENT,
  gatewayOrderId: 'paymob_order_sar',
  createdAt: '2026-12-14T10:00:00.000Z',
  student: { displayName: 'آمال علي' },
  country: 'SA',
  charged: sar(7_600),
  instalmentFee: sar(0),
  gross_piasters: 69_814,
  teacherShareRatePercent: 70,
  teacherShare_piasters: 48_870,
  teacherAddition_piasters: 1_000,
  refunded: sar(1_900),
  refunded_piasters: 17_453,
  status: 'paid',
  enrollmentCancelled: false,
};
const { teacherShare_piasters: _share, teacherAddition_piasters: _addition, ...unshared } = row;
/** Paid, its pounds not recorded: the published figures carry 0. */
const awaited = { ...unshared, gross_piasters: 0, refunded_piasters: 0, egpAwaited: true };

const detailOf = (order: object) => ({
  ...order,
  gatewayTransactionId: 'txn_sar',
  currency: 'SAR',
  enrollment: {
    enrollmentId: id(2),
    summary: {
      subject: { id: id(3), nameAr: 'التجويد', nameEn: 'Tajweed' },
      track: 'recitation',
      sessionCount: 4,
      sessionDurationMinutes: 30,
    },
    teacher: { displayName: 'المعلمة سارة' },
    status: 'confirmed',
    completed: 0,
    total: 4,
    holds: [],
  },
  events: [],
  outcomes: [],
  paidOrders: [],
});
const recorded = {
  ...row,
  receivedRecord: { at: '2026-12-15T09:30:00.000Z', reason: 'كما في حساب Paymob' },
};

function fakeApi(order: object = row) {
  const api = {
    payments: { list: query(), get: query() },
    payouts: { recordReceived: mutation(), correctReceived: mutation() },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.payments.list.query.mockResolvedValue({ items: [order] });
  api.payments.get.query.mockResolvedValue(detailOf(order));
  api.payouts.recordReceived.mutate.mockResolvedValue(undefined);
  api.payouts.correctReceived.mutate.mockResolvedValue(undefined);
  api.home.summary.query.mockRejectedValue(new Error('not asked here'));
  api.auth.me.query.mockResolvedValue({ adminId: id(9), displayName: 'سارة', email: 'a@b.c' });
  return api;
}

const open = (api = fakeApi(), at = '/payments') => ({
  ...renderApp({ at, session: { token: 't', step: 'verified' }, api }),
  api,
});
const plain = (element: Element | null) =>
  (element?.textContent ?? '').replace(/[\u2066-\u2069]/g, '');
const tableRow = async () =>
  (await screen.findAllByText('paymob_order_sar'))
    .map((cell) => cell.closest('tr'))
    .find(Boolean) as HTMLElement;
const pounds = (amount: number, locale: 'ar' | 'en' = 'ar') =>
  formatPounds(piasters(amount), locale).replace(/[\u2066-\u2069]/g, '');
const money = (halalas: number, locale: 'ar' | 'en' = 'ar') =>
  formatMoney(sar(halalas), locale).replace(/[\u2066-\u2069]/g, '');

async function received() {
  const title = ar('admin.payments.received.title');
  return within(await screen.findByRole('region', { name: title }));
}

/** Types the figure and the reason, and goes on to the confirmation; the dialog. */
async function filled(action: string, amount: string, reason = ' كما في حساب Paymob ') {
  fireEvent.click((await received()).getByRole('button', { name: action }));
  const dialog = within(await screen.findByRole('dialog'));
  const [amountField, reasonField] = dialog.getAllByRole('textbox') as HTMLElement[];
  fireEvent.change(amountField as HTMLElement, { target: { value: amount } });
  fireEvent.change(reasonField as HTMLElement, { target: { value: reason } });
  return dialog;
}
const next = (dialog: ReturnType<typeof within>) =>
  dialog.getByRole('button', { name: ar('admin.payments.received.next') });

describe('006:T065 an order in another currency on the list', () => {
  it('draws 76.00 SAR beside 698.14 EGP, the addition apart, and the refund in both, in both languages', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        const text = plain(await tableRow());
        for (const said of [
          t('admin.pricing.countryNames.SA'),
          money(7_600, locale),
          pounds(69_814, locale),
          pounds(48_870, locale),
          t('admin.payments.addition', { amount: formatPounds(piasters(1_000), locale) }).replace(
            /[\u2066-\u2069]/g,
            '',
          ),
          money(1_900, locale),
          pounds(17_453, locale),
        ])
          expect(text).toContain(said);
      },
    );
    expect(money(7_600)).toBe('76.00 ريال سعودي');
  });

  it('says the pounds are awaited, never the 0 the field carries, and the refund keeps its currency', async () => {
    open(fakeApi(awaited));
    const text = plain(await tableRow());
    expect(text).toContain(ar('admin.payments.awaited.value'));
    expect(text).toContain(money(1_900));
    expect(text).not.toContain(pounds(0));
  });

  it('an order nobody paid has a dash for its pounds, and nothing to record', async () => {
    const unpaid = { ...awaited, status: 'created', refunded: undefined };
    open(fakeApi(unpaid), `/payments?payment=${PAYMENT}`);
    const text = plain(await tableRow());
    expect(text).not.toContain(ar('admin.payments.awaited.value'));
    expect(text).not.toContain(pounds(0));
    await screen.findByText('txn_sar');
    expect(screen.queryByRole('region', { name: ar('admin.payments.received.title') })).toBeNull();
  });

  it('opens from the home’s link on the orders to record alone, as a chip that can be removed', async () => {
    const { api } = open(fakeApi(awaited), '/payments?awaiting=egp');
    await tableRow();
    expect(api.payments.list.query).toHaveBeenLastCalledWith({ egpAwaited: true });
    fireEvent.click(
      screen.getAllByRole('button', { name: ar('admin.common.action.clearAll') })[0] as HTMLElement,
    );
    await waitFor(() => expect(api.payments.list.query).toHaveBeenLastCalledWith({}));
  });
});

// 006:T067 (SRS DEC-154, FR-PRICE-13): 760.00 SAR shown, 10,133.33 EGP charged, half of it refunded.
describe('006:T067 an order charged in pounds, the student shown his own currency', () => {
  const { teacherAddition_piasters: _none, ...base } = row;
  const pounded = {
    ...base,
    charged: { currency: 'EGP', amount_minor: 1_013_333 },
    instalmentFee: { currency: 'EGP', amount_minor: 0 },
    gross_piasters: 1_013_333,
    shown: sar(76_000),
    refunded: { currency: 'EGP', amount_minor: 506_667 },
    refunded_piasters: 506_667,
    shownRefunded: sar(38_000),
  };
  const isolated = (text: string) => text.replace(/[\u2066-\u2069]/g, '');

  it('says both on the list and on its panel, and waits for no record, in both languages', async () => {
    await inBothLocales(
      () => open(fakeApi(pounded)),
      async (t, locale) => {
        const cell = await tableRow();
        for (const said of [
          money(76_000, locale),
          pounds(1_013_333, locale),
          money(38_000, locale),
          pounds(506_667, locale),
        ]) {
          expect(plain(cell)).toContain(said);
        }
        fireEvent.click(cell);
        const both = isolated(
          t('admin.payments.shown.collected', {
            shown: money(76_000, locale),
            amount: pounds(1_013_333, locale),
          }),
        );
        await waitFor(() => expect(plain(document.body)).toContain(both));
        expect(
          screen.queryByRole('region', { name: t('admin.payments.received.title') }),
        ).toBeNull();
      },
    );
  });

  it('is not said to be collected while nobody paid it', async () => {
    open(fakeApi({ ...pounded, status: 'created' }));
    fireEvent.click(await tableRow());
    const both = isolated(
      ar('admin.payments.shown.toCollect', { shown: money(76_000), amount: pounds(1_013_333) }),
    );
    await waitFor(() => expect(plain(document.body)).toContain(both));
  });
});

describe('006:T065 what the order brought, on its panel', () => {
  const at = `/payments?payment=${PAYMENT}`;

  it('names the charge, its instalment fee, the pounds, the addition and the record’s reason, in both languages', async () => {
    const order = { ...recorded, instalmentFee: sar(180) };
    await inBothLocales(
      () => open(fakeApi(order), at),
      async (t, locale) => {
        const panel = await screen.findByRole('complementary', {
          name: t('admin.payments.detail.a11y'),
        });
        await within(panel).findByText(t('admin.payments.detail.instalmentFee'));
        const text = plain(panel);
        for (const said of [
          t('admin.payments.detail.country'),
          t('admin.pricing.countryNames.SA'),
          money(7_600, locale),
          money(180, locale),
          pounds(69_814, locale),
          t('admin.payments.detail.addition'),
          pounds(1_000, locale),
          'كما في حساب Paymob',
          t('admin.payments.received.closedOncePaid'),
        ])
          expect(text).toContain(said);
      },
    );
  });

  it('records the pounds in two steps: the confirmation repeats the figure and the charge, and it is sent once', async () => {
    const { api } = open(fakeApi(awaited), at);
    const dialog = await filled(ar('admin.payments.received.record.action'), '698.14');
    fireEvent.click(next(dialog));
    expect(api.payouts.recordReceived.mutate).not.toHaveBeenCalled();
    const said = plain(screen.getByRole('dialog'));
    expect(said).toContain(money(7_600));
    expect(said).toContain(pounds(69_814));
    expect(said).toContain(ar('admin.payments.received.record.effect'));
    fireEvent.click(
      dialog.getByRole('button', { name: ar('admin.payments.received.record.confirm') }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.payouts.recordReceived.mutate.mock.calls).toEqual([
      [
        {
          paymentId: PAYMENT,
          received_piasters: 69_814,
          reason: 'كما في حساب Paymob',
          idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
        },
      ],
    ]);
    await waitFor(() => expect(api.payments.get.query.mock.calls.length).toBeGreaterThan(1));
  });

  it.each([
    ['', 'سبب'],
    ['0', 'سبب'],
    ['698.145', 'سبب'],
    ['-5', 'سبب'],
    ['698.14', '   '],
    ['698.14', 'س'.repeat(501)],
  ])('does not go on with the figure «%s» and that reason', async (amount, reason) => {
    open(fakeApi(awaited), at);
    const dialog = await filled(ar('admin.payments.received.record.action'), amount, reason);
    expect(next(dialog).hasAttribute('disabled')).toBe(true);
  });

  it('shows the figure a later notice said beside the record, and nothing where none did', async () => {
    open(fakeApi({ ...recorded, gatewayGross_piasters: 62_006 }), at);
    const said = ar('admin.payments.received.gatewaySaid', {
      amount: formatPounds(piasters(62_006), 'ar'),
    });
    expect(await screen.findByText(said)).toBeTruthy();
    cleanup();
    open(fakeApi(recorded), at);
    await screen.findByText(ar('admin.payments.received.closedOncePaid'));
    expect(screen.queryByText(/إشعار دفع بمبلغ آخر/)).toBeNull();
  });

  it('corrects the record, naming the figure it replaces; the same figure does not go on', async () => {
    const { api } = open(fakeApi(recorded), at);
    const dialog = await filled(ar('admin.payments.received.correct.action'), '698.14');
    expect(next(dialog).hasAttribute('disabled')).toBe(true);
    fireEvent.change(dialog.getAllByRole('textbox')[0] as HTMLElement, {
      target: { value: '620.06' },
    });
    fireEvent.click(next(dialog));
    fireEvent.click(
      dialog.getByRole('button', { name: ar('admin.payments.received.correct.confirm') }),
    );
    await waitFor(() =>
      expect(api.payouts.correctReceived.mutate).toHaveBeenCalledWith({
        paymentId: PAYMENT,
        received_piasters: 62_006,
        current_piasters: 69_814,
        reason: 'كما في حساب Paymob',
        idempotencyKey: expect.any(String),
      }),
    );
    expect(api.payouts.recordReceived.mutate).not.toHaveBeenCalled();
  });

  it('a figure the payment notice brought is not corrected here', async () => {
    open(fakeApi(row), at);
    const section = await received();
    expect(section.getByText(ar('admin.payments.received.reported'))).toBeTruthy();
    expect(
      section.queryByRole('button', { name: ar('admin.payments.received.correct.action') }),
    ).toBeNull();
  });

  it.each([
    ['NOT_FOUND', 'no_order', 'admin.payments.received.refused.notFound'],
    ['CONFLICT', 'in_pounds', 'admin.payments.received.refused.inPounds'],
    ['CONFLICT', 'not_paid', 'admin.payments.received.refused.notPaid'],
    ['CONFLICT', 'already_recorded', 'admin.payments.received.refused.alreadyRecorded'],
    ['CONFLICT', 'not_recorded', 'admin.payments.received.refused.notRecorded'],
    ['CONFLICT', 'reported_by_gateway', 'admin.payments.received.refused.reportedByGateway'],
    ['CONFLICT', 'changed_meanwhile', 'admin.payments.received.refused.changedMeanwhile'],
    ['CONFLICT', 'release_paid', 'admin.payments.received.refused.releasePaid'],
    ['CONFLICT', 'release_fixed', 'admin.payments.received.refused.releaseFixed'],
    ['CONFLICT', 'another', 'admin.shared.keyReused'],
  ] as const)(
    'a refusal %s %s is said in words, and the order is read again',
    async (code, cause, key) => {
      const api = fakeApi(recorded);
      api.payouts.correctReceived.mutate.mockRejectedValue(
        refusal(code, [{ path: 'paymentId', code: cause }]),
      );
      open(api, at);
      const dialog = await filled(ar('admin.payments.received.correct.action'), '620.06');
      fireEvent.click(next(dialog));
      fireEvent.click(
        dialog.getByRole('button', { name: ar('admin.payments.received.correct.confirm') }),
      );
      expect(await dialog.findByText(ar(key))).toBeTruthy();
      await waitFor(() => expect(api.payments.get.query.mock.calls.length).toBeGreaterThan(1));
    },
  );
});
