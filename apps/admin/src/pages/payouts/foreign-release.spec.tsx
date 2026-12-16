// 006:T065 (FR-813, FR-814, FR-817): «تحويلات المعلمين» where orders came in another currency. A release's
// pounds beside what the student paid; the administration's addition apart from the share (3,447.50 and
// 3,447.50) on the row and in the mark's confirmation, as it is paid outside Paymob; the releases with
// no amount yet, each leading to its orders, and every total that leaves them out saying how many. The
// mark sends the amount shown, and one changed since is refused in words and closed to another press.
import { piasters } from '@ijazah/money';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { formatMoney, formatPounds } from '../../lib/format';
import { inBothLocales, mutation, query, refusal, renderApp } from '../../test/app-harness';

afterEach(() => setLocale('ar'));

const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);
const id = (n: number) => `0193a6f0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEACHER = id(1);
const RELEASE = id(2);
const PAID_ORDER = id(3);
const AWAITED_ORDER = id(4);
const student = { userId: id(5), displayName: 'آمال علي' };

const figures = {
  held_piasters: 0,
  dueNow_piasters: 689_500,
  paid_piasters: 0,
  paidThisMonth_piasters: 0,
  takenOff_piasters: 0,
  awaitingEgp: 2,
};
const teacher = { userId: TEACHER, displayName: 'المعلمة سارة' };
const detail = {
  teacher,
  payoutAccountMasked: '••••4821',
  figures,
  releases: [
    {
      releaseId: RELEASE,
      part: 'recitation_end',
      amount_piasters: 689_500,
      addition_piasters: 344_750,
      state: 'due',
      fallsDueAt: '2026-12-10T18:00:00.000Z',
      waitsForCase: false,
      enrollmentId: id(6),
      paymentId: PAID_ORDER,
      student,
      orders: [
        {
          paymentId: PAID_ORDER,
          amount_piasters: 689_500,
          addition_piasters: 344_750,
          charged: { currency: 'SAR', amount_minor: 7_600 },
        },
      ],
    },
  ],
  undetermined: [
    {
      part: 'teacher_dropout',
      enrollmentId: id(7),
      student,
      awaitedPaymentIds: [AWAITED_ORDER],
    },
  ],
  deductions: [],
};

function fakeApi() {
  const api = {
    payouts: { list: query(), get: query(), mark: mutation(), unmark: mutation() },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.payouts.list.query.mockResolvedValue({
    totals: figures,
    items: [{ teacher, ...figures, awaitingEgp: 1 }],
  });
  api.payouts.get.query.mockResolvedValue(detail);
  api.payouts.mark.mutate.mockResolvedValue(undefined);
  api.home.summary.query.mockRejectedValue(new Error('not asked here'));
  api.auth.me.query.mockResolvedValue({ adminId: id(9), displayName: 'سارة', email: 'a@b.c' });
  return api;
}
const open = (api = fakeApi(), at = `/payouts?teacher=${TEACHER}`) => ({
  ...renderApp({ at, session: { token: 't', step: 'verified' }, api }),
  api,
});
const bare = (text: string) => text.replace(/[\u2066-\u2069]/g, '');
const plain = (element: Element | null) => bare(element?.textContent ?? '');
const pounds = (amount: number, locale: 'ar' | 'en' = 'ar') =>
  formatPounds(piasters(amount), locale);

const releases = async (t: (key: MessageKey) => string) =>
  screen.findByRole('region', { name: t('admin.money.payouts.detail.releasesTitle') });
async function marking() {
  const section = within(await releases(ar));
  fireEvent.click(section.getByRole('button', { name: ar('admin.money.payouts.mark.action') }));
  return within(await screen.findByRole('dialog'));
}

describe('006:T065 the payouts of orders in another currency', () => {
  it('a teacher’s row and the totals say how many releases they leave out, with the way to the orders', async () => {
    await inBothLocales(
      () => open(fakeApi(), '/payouts'),
      async (t) => {
        const row = (await screen.findByText('المعلمة سارة')).closest('tr');
        expect(plain(row)).toContain(bare(t('admin.money.payouts.awaiting.row', { count: 1 })));
        expect(screen.getByText(t('admin.money.payouts.awaiting.note', { count: 2 }))).toBeTruthy();
        expect(
          screen
            .getByRole('link', { name: t('admin.money.payouts.awaiting.open') })
            .getAttribute('href'),
        ).toBe('/payments?awaiting=egp');
      },
    );
  });

  it('a release names its share and the addition apart, and the 76.00 SAR the student paid, in both languages', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        const text = plain(await releases(t));
        for (const said of [
          pounds(689_500, locale),
          t('admin.money.payouts.detail.ownShare', { amount: pounds(344_750, locale) }),
          t('admin.money.payouts.detail.addition', { amount: pounds(344_750, locale) }),
          t('admin.money.payouts.detail.charged', {
            charged: formatMoney({ currency: 'SAR', amount_minor: 7_600 }, locale),
          }),
        ])
          expect(text).toContain(bare(said));
      },
    );
  });

  it('a release with no amount yet is listed apart, never as 0, and leads to its order', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        const section = await screen.findByRole('region', {
          name: t('admin.money.payouts.detail.undeterminedTitle'),
        });
        expect(plain(section)).not.toContain(bare(pounds(0, locale)));
        expect(
          within(section)
            .getByRole('link', { name: t('admin.money.payouts.detail.undeterminedOrder') })
            .getAttribute('href'),
        ).toBe(`/payments?payment=${AWAITED_ORDER}`);
      },
    );
  });

  it('the mark says what is paid outside Paymob and sends the amount shown', async () => {
    const { api } = open();
    const dialog = await marking();
    expect(plain(screen.getByRole('dialog'))).toContain(
      bare(
        ar('admin.money.payouts.mark.addition', {
          share: pounds(344_750),
          addition: pounds(344_750),
        }),
      ),
    );
    fireEvent.click(dialog.getByRole('button', { name: ar('admin.money.payouts.mark.confirm') }));
    await waitFor(() =>
      expect(api.payouts.mark.mutate).toHaveBeenCalledWith({
        releaseId: RELEASE,
        amount_piasters: 689_500,
        idempotencyKey: expect.any(String),
      }),
    );
  });

  it('an amount changed since is said in words, the page is read again, and it is not confirmed twice', async () => {
    const api = fakeApi();
    api.payouts.mark.mutate.mockRejectedValue(
      refusal('CONFLICT', [{ path: 'releaseId', code: 'amount_changed' }]),
    );
    open(api);
    const dialog = await marking();
    const confirm = dialog.getByRole('button', { name: ar('admin.money.payouts.mark.confirm') });
    fireEvent.click(confirm);
    expect(
      await dialog.findByText(ar('admin.money.payouts.mark.refused.amountChanged')),
    ).toBeTruthy();
    expect(confirm.hasAttribute('disabled')).toBe(true);
    await waitFor(() => expect(api.payouts.get.query).toHaveBeenCalledTimes(2));
  });
});
