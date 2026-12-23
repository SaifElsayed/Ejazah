// 006:T051 (Batch R4; SRS DEC-145; FR-713 as amended): the automatic renewal's consent in two ticks,
// where a card is saved: the first month of a monthly plan, and «تغيير البطاقة». The first tick
// carries the amount this payment charges, every 4 weeks, the card, how to stop and the support
// address; the second the Terms and the privacy policy. Both are sent with their texts' versions and
// the amount read; one alone leaves the button off; none on the monthly plan pays by hand (FR-713). No
// tick is drawn while the amount or the Terms' version is unknown: nobody agrees to what he cannot
// read. The subscription's card draws no charge line and keeps «إيقاف».
import {
  AUTO_RENEW_CONSENT_VERSION,
  type EnrollmentProgramme,
  type MeOutput,
  type ProgrammeGetOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { piasters } from '@ijazah/money';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import ar from '../../../i18n/ar.json';
import en from '../../../i18n/en.json';
import { translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { beforeTheQuotes, quoteServed } from './__tests__/egypt-quote';
import { ProgrammePanel } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (route: unknown) => mockPush(route), back: jest.fn() },
}));
const mockOpenAuth = jest.fn(async (_url: string, _back: string) => ({ type: 'cancel' }));
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: (url: string, back: string) => mockOpenAuth(url, back),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'consent-key' }));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const CAIRO = 'Africa/Cairo';
const CARD = { brand: 'Visa', last4: '4242' } as const;

/** 40 sessions at 250 pounds: 10,000, of which the assessment paid 500: ten months of 950. */
const OFFER = {
  assessmentNotes: 'تسميعك سليم في أغلبه.',
  level: 'نص قديم مهمل',
  readiness: 'نص قديم مهمل',
  expectedLength: 'نص قديم مهمل',
  durationMinutes: 60,
  sessionCount: 40,
  total_piasters: 1_000_000,
  sessionPrice_piasters: 25_000,
  offeredAt: '2026-11-23T16:00:00.000Z',
} as const;
/** 006:T075: `before`, an offer from before the quotes (`__tests__/egypt-quote.ts`). */
const serve = (of: Partial<ProgrammeGetOutput> = {}, before = false) => {
  const served = {
    state: 'offered',
    offerDueAt: null,
    payBy: '2026-11-26T16:00:00.000Z',
    offer: OFFER,
    plan: null,
    monthsPaid: 0,
    monthCount: 10,
    nextDueAt: null,
    paused: null,
    renewOpen: false,
    chargePending: false,
    payeePending: false,
    payBlocked: false,
    teacherUnavailable: false,
    card: null,
    stopRequestFrom: null,
    payReminderFrom: null,
    offerTerms: null,
    stopRequestOpen: false,
    assessmentKind: 'paid',
    assessmentPaid_piasters: 50_000,
    ...of,
  } as ProgrammeGetOutput;
  return mockApi.api.programme.get.query.mockResolvedValue(
    before ? beforeTheQuotes(served) : served,
  );
};
const running = (of: Partial<ProgrammeGetOutput> = {}) =>
  serve({
    state: 'active',
    payBy: null,
    plan: 'monthly',
    monthsPaid: 2,
    nextDueAt: '2026-12-14T17:30:00.000Z',
    renewOpen: true,
    card: CARD,
    ...of,
  } as Partial<ProgrammeGetOutput>);

const by = (direction: Direction, arabic: string, english: string) =>
  direction === 'rtl' ? arabic : english;
const plain = (text: string) => unmarked(text).replace(/[⁦⁧]/g, '');

/**
 * The first tick's text as approved (the owner, 2026-12-13), with `amount` and its currency's name where
 * «جنيه» was (006:T061, FR-713 as amended).
 */
const autoRenewText = (
  direction: Direction,
  amount: string,
  currency = by(direction, ' ج.م', ' EGP'),
) =>
  by(
    direction,
    `أوافق على خصم ${amount}${currency} تلقائيًا كل 4 أسابيع من البطاقة التي ستدفع بها الآن. يمكنني إيقاف التجديد التلقائي في أي وقت قبل موعد الخصم بزر «إيقاف التجديد التلقائي» في صفحة الاشتراك، فلا يُخصم الشهر التالي وتُحذف البطاقة المحفوظة. للمساعدة: support@ijazahapp.com`,
    `I agree to ${amount}${currency} being charged automatically every 4 weeks to the card I pay with now. I can turn automatic renewal off at any time before the charge is due, with “Turn automatic renewal off” on the subscription page; the next month is then not charged and the saved card is deleted. For help: support@ijazahapp.com`,
  );
const termsText = (direction: Direction) =>
  by(
    direction,
    'أوافق على الشروط والأحكام وسياسة الخصوصية.',
    'I agree to the Terms and Conditions and the Privacy Policy.',
  );

/** The line by «ادفع» while one tick stands alone (the owner, 2026-12-15). */
const oneTickText = (direction: Direction) =>
  by(
    direction,
    'اختر الموافقتين معًا لحفظ البطاقة، أو اتركهما لدفع هذا الشهر فقط.',
    'Tick both to save the card, or neither to pay this month only.',
  );

type Drawn = { readonly children?: unknown } | string | null;
/** Every word drawn under a node, in order, without the direction marks. */
const wordsOf = (node: Drawn): string => {
  if (node === null) return '';
  if (typeof node === 'string') return plain(node);
  const children = Array.isArray(node.children) ? (node.children as Drawn[]) : [];
  return children.map(wordsOf).join('');
};
const ticks = () => screen.queryAllByRole('checkbox');
const tickWords = () => ticks().map((tick) => wordsOf(tick as unknown as Drawn));
const checked = () =>
  ticks().map((tick) => (tick.props.accessibilityState as { checked: boolean }).checked);
const press = async (at: 0 | 1) => {
  const tick = ticks()[at];
  if (tick === undefined) throw new Error(`no tick ${String(at)}`);
  await fireEvent.press(tick);
};
const buttonNamed = (name: RegExp) =>
  screen
    .getAllByRole('button')
    .find((node) => name.test(wordsOf(node as unknown as Drawn)) === true);
const disabled = (name: RegExp) =>
  (buttonNamed(name)?.props.accessibilityState as { disabled?: boolean } | undefined)?.disabled ===
  true;
const pressNamed = async (name: RegExp) => {
  const node = buttonNamed(name);
  if (node === undefined) throw new Error(`no button ${String(name)}`);
  await fireEvent.press(node);
};
const PAY = /^(ادفع|Pay) .*950/;
const CONTINUE = /^(المتابعة إلى الدفع|Continue to payment)$/;
const monthly = async (direction: Direction) =>
  fireEvent.press(await screen.findByText(by(direction, 'شهريًا', 'Monthly')));
const changeCard = async (direction: Direction) =>
  fireEvent.press(await screen.findByText(by(direction, 'تغيير البطاقة', 'Change card')));

let queries: QueryClient;
// 006:T075: the offer served as Egypt's is quoted, in pounds (`__tests__/egypt-quote.ts`).
const panel = (state: EnrollmentProgramme['state'], weeklyTimes?: number) => (): ReactElement => {
  quoteServed(mockApi.api.programme.get.query, weeklyTimes);
  return (
    <QueryClientProvider client={queries}>
      <ProgrammePanel
        track="ijazah_track"
        enrollmentId={ENROLLMENT_ID}
        programme={{ state, payBy: null, payReminderFrom: null }}
        zone={CAIRO}
        weeklyTimes={weeklyTimes}
      />
    </QueryClientProvider>
  );
};
const consents = (amount: number, termsVersion = '2026-10') => ({
  autoRenew: {
    textVersion: AUTO_RENEW_CONSENT_VERSION,
    amount: { currency: 'EGP', amount_minor: amount },
  },
  terms: { termsVersion },
});

beforeEach(() => {
  mockApi = fakeApi();
  mockPush.mockReset();
  mockOpenAuth.mockClear();
  mockApi.api.programme.pay.mutate.mockResolvedValue({ checkoutUrl: 'https://pay.test/p1' });
  mockApi.api.programme.renew.mutate.mockResolvedValue({ checkoutUrl: 'https://pay.test/p1' });
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, { gender: 'male', timezone: CAIRO, pending: {} } as MeOutput);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('the two ticks at the first monthly payment (006:T051, SRS DEC-145)', () => {
  it('draws both unticked on «شهريًا», word for word, with the amount the button charges', async () => {
    serve();
    await inBothDirections(panel('offered', 1), async (_rendered, direction) => {
      await monthly(direction);
      await waitFor(() => expect(ticks()).toHaveLength(2));
      expect(tickWords()).toEqual([autoRenewText(direction, '950'), termsText(direction)]);
      expect(checked()).toEqual([false, false]);
      expect(buttonNamed(PAY)).toBeTruthy();
    });
  });

  it('carries the month’s own piasters: 952.40 of 10,000 over 42 sessions', async () => {
    serve({
      offer: { ...OFFER, sessionCount: 42, total_piasters: 1_050_000 },
      monthCount: 11,
    } as Partial<ProgrammeGetOutput>);
    await renderIn('rtl', panel('offered', 1)());
    await monthly('rtl');
    await waitFor(() => expect(ticks()).toHaveLength(2));
    expect(tickWords()[0]).toBe(autoRenewText('rtl', '952.40'));
  });

  it('leaves «ادفع» off with one tick, whichever it is, and on with both', async () => {
    serve();
    await renderIn('rtl', panel('offered', 1)());
    await monthly('rtl');
    await waitFor(() => expect(ticks()).toHaveLength(2));
    for (const at of [0, 1] as const) {
      await press(at);
      expect(checked()).toEqual([at === 0, at === 1]);
      expect(disabled(PAY)).toBe(true);
      await pressNamed(PAY);
      await press(at);
      expect(disabled(PAY)).toBe(false);
    }
    expect(mockApi.api.programme.pay.mutate).not.toHaveBeenCalled();
    await press(0);
    await press(1);
    expect(disabled(PAY)).toBe(false);
  });

  it('says why by «ادفع» with exactly one tick, whichever it is, and not with both or neither', async () => {
    serve();
    await inBothDirections(panel('offered', 1), async (_rendered, direction) => {
      await monthly(direction);
      await waitFor(() => expect(ticks()).toHaveLength(2));
      const line = () => screen.queryByText(oneTickText(direction));
      expect(line()).toBeNull();
      for (const at of [0, 1] as const) {
        await press(at);
        expect(line()).toBeTruthy();
        await press(at);
        expect(line()).toBeNull();
      }
      await press(0);
      await fireEvent.press(screen.getByText(by(direction, 'كامل المبلغ', 'In full')));
      expect(line()).toBeNull();
      await monthly(direction);
      expect(line()).toBeTruthy();
      await press(1);
      expect(line()).toBeNull();
    });
  });

  it('an offer of one month draws no ticks on «شهريًا» and pays by hand; of two, it asks', async () => {
    serve({
      offer: { ...OFFER, sessionCount: 4, total_piasters: 145_000 },
      monthCount: 1,
    } as Partial<ProgrammeGetOutput>);
    await renderIn('rtl', panel('offered', 1)());
    await monthly('rtl');
    expect(await screen.findByText(/في كل شهر/)).toBeTruthy();
    expect(ticks()).toEqual([]);
    await pressNamed(PAY);
    await waitFor(() => expect(mockApi.api.programme.pay.mutate).toHaveBeenCalled());
    expect(mockApi.api.programme.pay.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      plan: 'monthly',
      saveCard: false,
      quotedTotal: { currency: 'EGP', amount_minor: 145_000 },
      idempotencyKey: 'consent-key',
    });
    await cleanup();
    queries.removeQueries({ predicate: ({ queryKey }) => queryKey !== ME_QUERY_KEY });
    queries.setQueryData(ME_QUERY_KEY, {
      gender: 'male',
      timezone: CAIRO,
      pending: {},
    } as MeOutput);
    serve({
      offer: { ...OFFER, sessionCount: 5, total_piasters: 150_000 },
      monthCount: 2,
    } as Partial<ProgrammeGetOutput>);
    await renderIn('rtl', panel('offered', 1)());
    await monthly('rtl');
    await waitFor(() => expect(ticks()).toHaveLength(2));
  });

  // The rest decides, the total less the fee as paid: a last month of nothing or less.
  it.each<[string, number, number, number]>([
    ['384.16 over 197 sessions', 197, 88_416, 50_000],
    ['1 pound over 42 sessions', 42, 50_100, 50_000],
    ['21 sessions at 50, a fee of 1,046 leaving 4', 21, 105_000, 104_600],
  ])(
    'a rest too small to split is paid in full only, with no «شهريًا» and no months: %s',
    async (_words, sessionCount, total_piasters, assessmentPaid_piasters) => {
      serve({
        offer: { ...OFFER, sessionCount, total_piasters },
        monthCount: Math.ceil(sessionCount / 4),
        assessmentPaid_piasters,
      } as Partial<ProgrammeGetOutput>);
      await renderIn('rtl', panel('offered', 1)());
      await waitFor(() => expect(buttonNamed(/^ادفع/)).toBeTruthy());
      expect(screen.queryByText('شهريًا')).toBeNull();
      expect(screen.queryByText(/في كل شهر/)).toBeNull();
      await pressNamed(/^ادفع/);
      await waitFor(() => expect(mockApi.api.programme.pay.mutate).toHaveBeenCalled());
      expect(mockApi.api.programme.pay.mutate.mock.calls[0]?.[0]).toMatchObject({
        plan: 'in_full',
        saveCard: false,
      });
    },
  );

  it('the first rest above the limit splits: 384.17 over 197 sessions, 7.84 a month', async () => {
    serve({
      offer: { ...OFFER, sessionCount: 197, total_piasters: 88_417 },
      monthCount: 50,
    } as Partial<ProgrammeGetOutput>);
    await renderIn('rtl', panel('offered', 1)());
    await monthly('rtl');
    await waitFor(() => expect(ticks()).toHaveLength(2));
    expect(tickWords()[0]).toBe(autoRenewText('rtl', '7.84'));
  });

  it('sends both with their texts’ versions and the amount read', async () => {
    serve();
    await renderIn('rtl', panel('offered', 1)());
    await monthly('rtl');
    await waitFor(() => expect(ticks()).toHaveLength(2));
    await press(0);
    await press(1);
    await pressNamed(PAY);
    await waitFor(() => expect(mockOpenAuth).toHaveBeenCalledTimes(1));
    expect(mockApi.api.programme.pay.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      plan: 'monthly',
      saveCard: true,
      consents: consents(95_000),
      quotedTotal: { currency: 'EGP', amount_minor: 1_000_000 },
      idempotencyKey: 'consent-key',
    });
  });

  it('pays the month by hand with neither tick: no card, no consent (FR-713)', async () => {
    serve();
    await renderIn('rtl', panel('offered', 1)());
    await monthly('rtl');
    await waitFor(() => expect(ticks()).toHaveLength(2));
    expect(disabled(PAY)).toBe(false);
    await pressNamed(PAY);
    await waitFor(() => expect(mockApi.api.programme.pay.mutate).toHaveBeenCalled());
    expect(mockApi.api.programme.pay.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      plan: 'monthly',
      saveCard: false,
      quotedTotal: { currency: 'EGP', amount_minor: 1_000_000 },
      idempotencyKey: 'consent-key',
    });
  });

  it('draws none on «كامل المبلغ», and sends none though both were ticked on «شهريًا»', async () => {
    serve();
    await renderIn('rtl', panel('offered', 1)());
    expect(await screen.findByText('كامل المبلغ')).toBeTruthy();
    expect(ticks()).toEqual([]);
    await monthly('rtl');
    await waitFor(() => expect(ticks()).toHaveLength(2));
    await press(0);
    await fireEvent.press(screen.getByText('كامل المبلغ'));
    expect(ticks()).toEqual([]);
    await pressNamed(/^ادفع .*9,500/);
    await waitFor(() => expect(mockApi.api.programme.pay.mutate).toHaveBeenCalled());
    expect(mockApi.api.programme.pay.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      plan: 'in_full',
      saveCard: false,
      quotedTotal: { currency: 'EGP', amount_minor: 1_000_000 },
      idempotencyKey: 'consent-key',
    });
  });

  it('opens the Terms and the privacy policy from the second tick, ticking nothing', async () => {
    serve();
    await renderIn('rtl', panel('offered', 1)());
    await monthly('rtl');
    await waitFor(() => expect(ticks()).toHaveLength(2));
    await fireEvent.press(screen.getByText('الشروط والأحكام'));
    await fireEvent.press(screen.getByText('سياسة الخصوصية'));
    expect(mockPush.mock.calls).toEqual([['/terms'], ['/privacy']]);
    expect(checked()).toEqual([false, false]);
  });

  it.each<[string, () => ReactElement, () => void]>([
    [
      'what the assessment paid',
      panel('offered', 1),
      () => void serve({ assessmentPaid_piasters: null } as Partial<ProgrammeGetOutput>),
    ],
    ['the weekly times', panel('offered'), () => void serve({}, true)],
    [
      'the Terms’ version',
      panel('offered', 1),
      () => {
        serve();
        mockApi.value.client.publicConfig.mockRejectedValue(new Error('offline'));
      },
    ],
  ])('draws no tick while %s is unknown, and pays by hand', async (_words, ui, setUp) => {
    setUp();
    await renderIn('rtl', ui());
    await monthly('rtl');
    expect(ticks()).toEqual([]);
    await pressNamed(/^ادفع/);
    await waitFor(() => expect(mockApi.api.programme.pay.mutate).toHaveBeenCalled());
    expect(mockApi.api.programme.pay.mutate.mock.calls[0]?.[0]).toMatchObject({ saveCard: false });
    expect(mockApi.api.programme.pay.mutate.mock.calls[0]?.[0]).not.toHaveProperty('consents');
  });

  // 002:T205: the account's pending Terms are the version served now; the configuration read at the
  // launch may be older.
  it('sends the raised Terms’ version while the account has it to accept', async () => {
    queries.setQueryData(ME_QUERY_KEY, {
      gender: 'male',
      timezone: CAIRO,
      pending: { termsToAccept: { version: '2027-01', effectiveOn: '2027-01-15T10:00:00.000Z' } },
    } as MeOutput);
    serve();
    await renderIn('rtl', panel('offered', 1)());
    await monthly('rtl');
    await waitFor(() => expect(ticks()).toHaveLength(2));
    await press(0);
    await press(1);
    await pressNamed(PAY);
    await waitFor(() => expect(mockApi.api.programme.pay.mutate).toHaveBeenCalled());
    expect(mockApi.api.programme.pay.mutate.mock.calls[0]?.[0]).toMatchObject({
      consents: consents(95_000, '2027-01'),
    });
  });

  it('refused consent_outdated, reads the Terms’ version again and asks for both ticks afresh', async () => {
    serve();
    mockApi.api.programme.pay.mutate.mockRejectedValueOnce(
      apiError('CONFLICT', [{ path: 'cause', code: 'consent_outdated' }]),
    );
    await renderIn('rtl', panel('offered', 1)());
    await monthly('rtl');
    await waitFor(() => expect(ticks()).toHaveLength(2));
    await press(0);
    await press(1);
    const before = await mockApi.value.client.publicConfig();
    mockApi.value.client.publicConfig.mockResolvedValue({ ...before, termsVersion: '2027-01' });
    await pressNamed(PAY);
    await waitFor(() => expect(mockApi.api.programme.pay.mutate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(checked()).toEqual([false, false]));
    await press(0);
    await press(1);
    await pressNamed(PAY);
    await waitFor(() => expect(mockApi.api.programme.pay.mutate).toHaveBeenCalledTimes(2));
    expect(mockApi.api.programme.pay.mutate.mock.calls[1]?.[0]).toMatchObject({
      consents: consents(95_000, '2027-01'),
    });
  });
});

describe('the two ticks of «تغيير البطاقة» (006:T051)', () => {
  it('asks both in the sheet, with this month’s amount, and keeps «المتابعة» off until both', async () => {
    running();
    await inBothDirections(panel('active', 1), async (_rendered, direction) => {
      await changeCard(direction);
      await waitFor(() => expect(ticks()).toHaveLength(2));
      expect(tickWords()).toEqual([autoRenewText(direction, '950'), termsText(direction)]);
      expect(checked()).toEqual([false, false]);
      expect(disabled(CONTINUE)).toBe(true);
      await press(0);
      expect(disabled(CONTINUE)).toBe(true);
      await press(0);
      await press(1);
      expect(disabled(CONTINUE)).toBe(true);
      await press(0);
      expect(disabled(CONTINUE)).toBe(false);
    });
    expect(mockApi.api.programme.renew.mutate).not.toHaveBeenCalled();
  });

  const FORTY_TWO = {
    offer: { ...OFFER, sessionCount: 42, total_piasters: 1_050_000 },
    monthCount: 11,
  };

  it('on the last month there is no «تغيير البطاقة»: it is paid by hand, after a failed charge too', async () => {
    running({ ...FORTY_TWO, monthsPaid: 10 } as Partial<ProgrammeGetOutput>);
    await renderIn('rtl', panel('active', 1)());
    await fireEvent.press(await screen.findByText('ادفع الآن'));
    expect(screen.queryByText('تغيير البطاقة')).toBeNull();
    await waitFor(() => expect(mockApi.api.programme.renew.mutate).toHaveBeenCalled());
    expect(mockApi.api.programme.renew.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      saveCard: false,
      idempotencyKey: 'consent-key',
    });
  });

  it('on the month before the last, still asks: 952.40 of 10,000 over 42 sessions', async () => {
    running({ ...FORTY_TWO, monthsPaid: 9 } as Partial<ProgrammeGetOutput>);
    await renderIn('rtl', panel('active', 1)());
    await changeCard('rtl');
    await waitFor(() => expect(ticks()).toHaveLength(2));
    expect(tickWords()[0]).toBe(autoRenewText('rtl', '952.40'));
    await press(0);
    await press(1);
    await pressNamed(CONTINUE);
    await waitFor(() => expect(mockApi.api.programme.renew.mutate).toHaveBeenCalled());
    expect(mockApi.api.programme.renew.mutate.mock.calls[0]?.[0]).toMatchObject({
      saveCard: true,
      consents: consents(95_240),
    });
  });

  // The sheet exists only to save a card, so «أو اتركهما…» is not drawn in it.
  it('draws no line about one tick in the sheet', async () => {
    running();
    await inBothDirections(panel('active', 1), async (_rendered, direction) => {
      await changeCard(direction);
      await waitFor(() => expect(ticks()).toHaveLength(2));
      await press(0);
      expect(screen.queryByText(oneTickText(direction))).toBeNull();
    });
  });

  it('keeps «المتابعة» off while the month’s amount is unknown: no card is saved unread', async () => {
    running({ assessmentPaid_piasters: null } as Partial<ProgrammeGetOutput>);
    await renderIn('rtl', panel('active', 1)());
    await changeCard('rtl');
    expect(ticks()).toEqual([]);
    expect(disabled(CONTINUE)).toBe(true);
  });
});

// A running programme cannot come to this any more; were one served, the screen still draws.
it('a running programme whose rest does not split draws, with no amount to agree to (006:T051)', async () => {
  running({
    offer: { ...OFFER, sessionCount: 21, total_piasters: 50_400 },
    monthCount: 6,
  } as Partial<ProgrammeGetOutput>);
  await renderIn('rtl', panel('active', 1)());
  await changeCard('rtl');
  // The Terms' version has been read, so the amount alone keeps the ticks away.
  await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
  await waitFor(() => expect(queries.isFetching()).toBe(0));
  expect(ticks()).toEqual([]);
  expect(disabled(CONTINUE)).toBe(true);
});

describe('the subscription’s card (006:T051: no charge line, «إيقاف» as today)', () => {
  it('draws no tick, no amount and no charge words, and turns the renewal off behind its dialog', async () => {
    running();
    mockApi.api.programme.autoRenewOff.mutate.mockResolvedValue({ ok: true });
    await renderIn('rtl', panel('active', 1)());
    const stop = plain(ar.programme.student.autoRenew.off);
    expect(await screen.findByText(stop)).toBeTruthy();
    const drawn = screen.queryAllByText(/./).map((node) => plain(String(node.props.children)));
    expect(drawn.filter((text) => /خصم|يُخصم|ج\.م|جنيه/.test(text))).toEqual([]);
    expect(ticks()).toEqual([]);
    await fireEvent.press(screen.getByText(stop));
    expect(mockApi.api.programme.autoRenewOff.mutate).not.toHaveBeenCalled();
    await fireEvent.press(
      screen.getByText(translate('ar', 'programme.student.autoRenew.dialog.confirm')),
    );
    await waitFor(() =>
      expect(mockApi.api.programme.autoRenewOff.mutate).toHaveBeenCalledWith({
        enrollmentId: ENROLLMENT_ID,
        idempotencyKey: 'consent-key',
      }),
    );
  });
});

// A stored version names one text: whoever changes these words gives them a new version.
describe('the first tick’s text in the catalogues (AUTO_RENEW_CONSENT_VERSION)', () => {
  it('is the text of version 2026-12-16, in Arabic and in English', () => {
    expect(AUTO_RENEW_CONSENT_VERSION).toBe('2026-12-16');
    expect(unmarked(ar.programme.student.autoRenewConsent)).toBe(
      autoRenewText('rtl', '{amount}', ''),
    );
    expect(unmarked(en.programme.student.autoRenewConsent)).toBe(
      autoRenewText('ltr', '{amount}', ''),
    );
  });
});
