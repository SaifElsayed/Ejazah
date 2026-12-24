// 006:T050's rest, three frames of the approved mock-up on the enrollment's programme, in Arabic and
// English, from served data only. «عرض الشيخ · الدفع شهريًا» (`soffer`, monthly): the title by the
// student's gender, the whole total each way under «طريقة الدفع» (006:T061, FR-811), each month's
// sessions and amount; on an offer from before the quotes the months' sum is the rest the checkout charges. «برنامج الإجازة: تغيير البطاقة» (`ccard`): a sheet that says what the new card pays and which
// card it replaces, the consent, then «المتابعة إلى الدفع». «انتهت مهلة دفع العرض» (`soexp`): a programme
// closed because the offer was not paid in time (`programme.get`'s `offerLapsed`), after any
// assessment, and «احجز من جديد» where the server says it is open.
import type {
  EnrollmentProgramme,
  MeOutput,
  MoneyAmount,
  ProgrammeGetOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { piasters, programmeMonthAmount, shareLeft } from '@ijazah/money';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatMoney, formatTime, formatWeekdayDate } from '../../../lib/formatters';
import { fakeApi, newBookingsOff } from '../../shared/__tests__/api-double';
import { beforeTheQuotes, quoteServed } from './__tests__/egypt-quote';
import { ProgrammePanel } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() } }));
const mockOpenAuth = jest.fn(async (_url: string, _back: string) => ({ type: 'cancel' }));
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: (url: string, back: string) => mockOpenAuth(url, back),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'frames-rest-key' }));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const CAIRO = 'Africa/Cairo';
const PAY_BY = '2026-11-26T16:00:00.000Z';
const CARD = { brand: 'Visa', last4: '4242' } as const;

/** 40 sessions at 250 pounds: 10,000, of which the assessment paid 500. */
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
function programme(of: Partial<ProgrammeGetOutput> = {}): ProgrammeGetOutput {
  return {
    state: 'offered',
    offerDueAt: null,
    payBy: PAY_BY,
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
}

const by = (direction: Direction, arabic: string, english: string) =>
  direction === 'rtl' ? arabic : english;
const plain = (text: string) => unmarked(text).replace(/[\u2066\u2067]/g, '');
const texts = () => screen.queryAllByText(/./).map((node) => plain(String(node.props.children)));
/** Each of `wanted` is drawn, in this order; the first one missing is named. */
function inOrder(wanted: readonly string[]): void {
  const drawn = texts();
  const places = wanted.map((text) => drawn.indexOf(text));
  expect(wanted.filter((_text, index) => places[index] === -1)).toEqual([]);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
}
const pressed = (arabic: string, english: string) => async (direction: Direction) =>
  fireEvent.press(await screen.findByText(by(direction, arabic, english)));

let queries: QueryClient;
const studentOf = (gender: 'female' | 'male') =>
  queries.setQueryData(ME_QUERY_KEY, { gender, timezone: CAIRO } as MeOutput);
// 006:T075: the offer served as Egypt's is quoted, in pounds (`__tests__/egypt-quote.ts`).
const panel =
  (state: EnrollmentProgramme['state'], weeklyTimes?: number, onBookAgain?: () => void) =>
  (): ReactElement => {
    quoteServed(mockApi.api.programme.get.query, weeklyTimes);
    const props = {
      enrollmentId: ENROLLMENT_ID,
      programme: { state, payBy: null, payReminderFrom: null },
      zone: CAIRO,
      weeklyTimes,
      ...(onBookAgain === undefined ? {} : { onBookAgain }),
    };
    return (
      <QueryClientProvider client={queries}>
        <ProgrammePanel track="ijazah_track" {...props} />
      </QueryClientProvider>
    );
  };
const serve = (of: Partial<ProgrammeGetOutput> = {}) =>
  mockApi.api.programme.get.query.mockResolvedValue(programme(of));

beforeEach(() => {
  mockApi = fakeApi();
  mockOpenAuth.mockClear();
  mockApi.api.programme.renew.mutate.mockResolvedValue({ checkoutUrl: 'https://pay.test/p1' });
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  studentOf('male');
});
afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('«عرض الشيخ · الدفع شهريًا» (soffer, monthly)', () => {
  const monthly = pressed('شهريًا', 'Monthly');

  it('10,000 less the 500 paid, over ten months: 9,500 left in all, 950 each, 950 on the button', async () => {
    serve();
    await inBothDirections(panel('offered', 1), async (_rendered, direction) => {
      await monthly(direction);
      inOrder([
        by(direction, 'عرض الشيخ', "The Shaykh's offer"),
        by(direction, 'دفعت في التقييم', 'Paid at the assessment'),
        by(direction, 'الإجمالي', 'Total'),
        by(direction, '9,500 ج.م', '9,500 EGP'),
        by(direction, 'طريقة الدفع', 'How to pay'),
        by(direction, 'الإجمالي بالأقساط: 9,500 ج.م', 'Total by instalments: 9,500 EGP'),
        by(direction, '10 أشهر، في كل شهر 4 حلقات', '10 months of 4 sessions each'),
        by(direction, '950 ج.م', '950 EGP'),
        by(direction, 'ادفع 950 ج.م', 'Pay 950 EGP'),
        by(direction, 'رفض العرض', 'Decline the offer'),
      ]);
    });
  });

  // 42 sessions on one weekly time: ten months of 4, then one of 2. 10,500 less 500 is 10,000.
  it('a last short month: the lines say both, and the months’ sum is the rest the checkout charges', async () => {
    const rest_piasters = shareLeft(piasters(1_050_000), [], piasters(50_000));
    let sum = 0;
    for (let month = 1; month <= 11; month += 1) {
      sum += Number(programmeMonthAmount(rest_piasters, 42, month, 1));
    }
    expect(sum).toBe(1_000_000);
    serve({
      monthCount: 11,
      offer: { ...OFFER, sessionCount: 42, total_piasters: 1_050_000 },
    } as Partial<ProgrammeGetOutput>);
    await inBothDirections(panel('offered', 1), async (_rendered, direction) => {
      await monthly(direction);
      inOrder([
        by(direction, 'الإجمالي بالأقساط: 10,000 ج.م', 'Total by instalments: 10,000 EGP'),
        by(direction, '10 أشهر، في كل شهر 4 حلقات', '10 months of 4 sessions each'),
        by(direction, 'ثم شهر أخير فيه حلقتان', 'then a last month of 2 sessions'),
      ]);
    });
  });

  it('no instalments total while the assessment’s fee is unknown; both totals on either plan', async () => {
    serve({ assessmentPaid_piasters: null });
    await renderIn('rtl', panel('offered', 1)());
    await monthly('rtl');
    expect(texts()).toContain('10 أشهر، في كل شهر 4 حلقات');
    expect(texts().some((text) => text.includes('بالأقساط'))).toBe(false);
    await cleanup();
    queries.clear();
    studentOf('male');
    serve();
    await renderIn('rtl', panel('offered', 1)());
    expect(await screen.findByText('تُحجز حلقاتك كلها بعد الدفع.')).toBeTruthy();
    // 006:T061 (FR-811): the two totals side by side.
    inOrder(['الإجمالي كاملًا: 9,500 ج.م', 'الإجمالي بالأقساط: 9,500 ج.م', '(10 × 950 ج.م)']);
  });

  // 006:T061 (FR-811): the server’s months, in the student’s currency; nothing drawn names the fee.
  const quoted = (currency: MoneyAmount['currency'], total: number, months?: object, paid = 0) => {
    const of = (minor: number) => ({ currency, amount_minor: minor });
    serve({
      offer: {
        ...OFFER,
        price: {
          unit: of(total / 40),
          total: of(total),
          assessmentPaid: of(paid),
          rest: of(total - paid),
          ...(months === undefined ? {} : { months }),
        },
      },
    } as Partial<ProgrammeGetOutput>);
  };
  const FEE_WORDS = /رسوم|المنصة|بوابة/;
  const monthsOf = (currency: string, month: number, last: number, total: number) => ({
    count: 10,
    month: { currency, amount_minor: month },
    last: { currency, amount_minor: last },
    total: { currency, amount_minor: total },
  });

  it('4,925 left in Egypt: 5,015 by instalments, what the months beside it add up to, nine of 501.52 and a last of 501.32', async () => {
    quoted('EGP', 500_000, monthsOf('EGP', 50_152, 50_132, 501_500), 7_500);
    await renderIn('rtl', panel('offered', 1)());
    await monthly('rtl');
    const egp = (minor: number) =>
      plain(formatMoney({ currency: 'EGP', amount_minor: minor }, 'ar'));
    inOrder([
      `الإجمالي كاملًا: ${egp(492_500)}`,
      `الإجمالي بالأقساط: ${egp(501_500)}`,
      `(9 × ${egp(50_152)}، والأخير ${egp(50_132)})`,
      egp(50_152),
      `ادفع ${egp(50_152)}`,
    ]);
    expect(egp(50_152)).toContain('501.52');
    expect(9 * 50_152 + 50_132).toBe(501_500);
    expect(texts().filter((text) => FEE_WORDS.test(text))).toEqual([]);
  });

  it('748 riyals left: 760 by instalments, ten of 76, and the first tick names that month in riyals', async () => {
    quoted('SAR', 76_000, monthsOf('SAR', 7_600, 7_600, 76_000), 1_200);
    await renderIn('rtl', panel('offered', 1)());
    await monthly('rtl');
    const sar = (minor: number) =>
      plain(formatMoney({ currency: 'SAR', amount_minor: minor }, 'ar'));
    inOrder([
      `الإجمالي كاملًا: ${sar(74_800)}`,
      `الإجمالي بالأقساط: ${sar(76_000)}`,
      `(10 × ${sar(7_600)})`,
      `ادفع ${sar(7_600)}`,
    ]);
    await waitFor(() =>
      expect(texts().some((text) => text.startsWith(`أوافق على خصم ${sar(7_600)} تلقائيًا`))).toBe(
        true,
      ),
    );
    expect(texts().filter((text) => FEE_WORDS.test(text))).toEqual([]);
  });

  it('a quoted offer the server does not split is paid in full only', async () => {
    quoted('SAR', 0);
    await renderIn('rtl', panel('offered', 1)());
    const none = plain(formatMoney({ currency: 'SAR', amount_minor: 0 }, 'ar'));
    await waitFor(() => expect(texts()).toContain(`ادفع ${none}`));
    expect(screen.queryByText('شهريًا')).toBeNull();
  });

  it('006:T061 (FR-815): an order of 0 is settled at once: no page opens, and the offer is read again', async () => {
    mockApi.api.programme.pay.mutate.mockResolvedValue({
      checkoutUrl: 'https://api.test',
      paid: true,
    });
    serve();
    await renderIn('rtl', panel('offered', 1)());
    await waitFor(() => expect(texts()).toContain('ادفع 9,500 ج.م'));
    const reads = mockApi.api.programme.get.query.mock.calls.length;
    await fireEvent.press(screen.getByRole('button', { name: /ادفع/ }));
    await waitFor(() =>
      expect(mockApi.api.programme.get.query.mock.calls.length).toBeGreaterThan(reads),
    );
    expect(mockApi.api.programme.pay.mutate).toHaveBeenCalledTimes(1);
    expect(mockOpenAuth).not.toHaveBeenCalled();
  });

  it.each([
    ['male', 'عرض الشيخ', 'الشيخ غير متاح حاليًا.', 'Shaykh'],
    ['female', 'عرض المعلمة', 'المعلمة غير متاحة حاليًا.', 'Muallimah'],
  ] as const)('to a %s student: «%s» and «%s»', async (gender, title, unavailable, english) => {
    studentOf(gender);
    serve({ teacherUnavailable: true });
    await inBothDirections(panel('offered', 1), async (_rendered, direction) => {
      expect(await screen.findByText(by(direction, title, `The ${english}'s offer`))).toBeTruthy();
      expect(texts()).toContain(by(direction, unavailable, `The ${english} is unavailable.`));
    });
  });
});

describe('«برنامج الإجازة: تغيير البطاقة» (ccard)', () => {
  const running = (of: Partial<ProgrammeGetOutput> = {}) =>
    serve({
      state: 'active',
      payBy: null,
      plan: 'monthly',
      monthsPaid: 2,
      monthCount: 10,
      nextDueAt: '2026-12-14T17:30:00.000Z',
      renewOpen: true,
      card: CARD,
      ...of,
    } as Partial<ProgrammeGetOutput>);
  const change = pressed('تغيير البطاقة', 'Change card');
  const proceed = (direction: Direction) =>
    screen.getByRole('button', {
      name: by(direction, 'المتابعة إلى الدفع', 'Continue to payment'),
    });

  // 006:T051 (rule d): the consent is its two ticks, word for word in `auto-renew-consent.spec.tsx`.
  const bothTicks = async () => {
    await waitFor(() => expect(screen.queryAllByRole('checkbox')).toHaveLength(2));
    return screen.getAllByRole('checkbox');
  };

  it('no consent on the page; the sheet says what the new card pays and replaces, the two ticks unticked, «المتابعة» off until both are ticked', async () => {
    running();
    await inBothDirections(panel('active', 1), async (_rendered, direction) => {
      expect(await screen.findByText(by(direction, 'ادفع الآن', 'Pay now'))).toBeTruthy();
      expect(screen.queryAllByRole('checkbox')).toEqual([]);
      await change(direction);
      const ticks = await bothTicks();
      inOrder([
        by(
          direction,
          'تدفع الشهر التالي الآن ببطاقة جديدة، وتحلّ محلّ بطاقتك المحفوظة •••• 4242 في الأشهر التالية.',
          'You pay the next month now with a new card; it replaces your saved card •••• 4242 for the months after.',
        ),
        by(
          direction,
          'أوافق على خصم 950 ج.م تلقائيًا كل 4 أسابيع من البطاقة التي ستدفع بها الآن. يمكنني إيقاف التجديد التلقائي في أي وقت قبل موعد الخصم بزر «إيقاف التجديد التلقائي» في صفحة الاشتراك، فلا يُخصم الشهر التالي وتُحذف البطاقة المحفوظة. للمساعدة: support@ijazahapp.com',
          'I agree to 950 EGP being charged automatically every 4 weeks to the card I pay with now. I can turn automatic renewal off at any time before the charge is due, with “Turn automatic renewal off” on the subscription page; the next month is then not charged and the saved card is deleted. For help: support@ijazahapp.com',
        ),
        by(direction, 'المتابعة إلى الدفع', 'Continue to payment'),
      ]);
      for (const tick of ticks) {
        expect(tick.props.accessibilityState).toMatchObject({ checked: false });
        expect(proceed(direction).props.accessibilityState).toMatchObject({ disabled: true });
        await fireEvent.press(tick);
      }
      expect(proceed(direction).props.accessibilityState).toMatchObject({ disabled: false });
    });
    expect(mockApi.api.programme.renew.mutate).not.toHaveBeenCalled();
  });

  it('«المتابعة» pays the month with the new card saved and closes the sheet', async () => {
    running();
    await renderIn('rtl', panel('active', 1)());
    await change('rtl');
    for (const tick of await bothTicks()) await fireEvent.press(tick);
    await fireEvent.press(proceed('rtl'));
    await waitFor(() => expect(mockOpenAuth).toHaveBeenCalledTimes(1));
    expect(mockApi.api.programme.renew.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      saveCard: true,
      consents: {
        autoRenew: {
          textVersion: '2026-12-16',
          amount: { currency: 'EGP', amount_minor: 95_000 },
        },
        terms: { termsVersion: '2026-10' },
      },
      idempotencyKey: 'frames-rest-key',
    });
    expect(screen.queryByText('المتابعة إلى الدفع')).toBeNull();
  });

  it('no «تغيير البطاقة» with no card saved', async () => {
    running({ card: null });
    await renderIn('rtl', panel('active', 1)());
    expect(await screen.findByText('جدّد الآن')).toBeTruthy();
    expect(screen.queryByText('تغيير البطاقة')).toBeNull();
  });
});

describe('«انتهت مهلة دفع العرض» (soexp)', () => {
  type Lapsed = { readonly bookAgainOpen: boolean };
  const closed = (
    of: Partial<ProgrammeGetOutput> = {},
    offerLapsed: Lapsed | null = { bookAgainOpen: false },
  ) =>
    serve({
      state: 'closed',
      ...of,
      ...(offerLapsed === null ? {} : { offerLapsed }),
    } as Partial<ProgrammeGetOutput>);
  const when = (direction: Direction) => {
    const locale = direction === 'rtl' ? 'ar' : 'en';
    return plain(
      `${formatWeekdayDate(PAY_BY, CAIRO, locale)} · ${formatTime(PAY_BY, CAIRO, locale)}`,
    );
  };
  const again = (direction: Direction) =>
    screen.queryByRole('button', { name: by(direction, 'احجز من جديد', 'Book again') });

  it('names the fee in the currency the student paid in (PR #176 r1 Major 4)', async () => {
    const riyals = (halalas: number) => ({ currency: 'SAR' as const, amount_minor: halalas });
    closed({
      assessmentPaid_piasters: 16_000,
      offer: {
        ...OFFER,
        price: {
          unit: riyals(1_900),
          total: riyals(76_000),
          assessmentPaid: riyals(1_200),
          rest: riyals(74_800),
        },
      },
    });
    await renderIn('rtl', panel('closed')());
    expect(await screen.findByText('رسوم حلقة التقييم')).toBeTruthy();
    inOrder(['رسوم حلقة التقييم', '12 ر.س، لا تُسترد']);
    expect(screen.queryByText(/ج\.م/)).toBeNull();
  });

  it.each([
    ['male', 'عرض الشيخ', 'Shaykh'],
    ['female', 'عرض المعلمة', 'Muallimah'],
  ] as const)(
    'to a %s student: the time to pay passed, until when it was, and the fee that is not refunded',
    async (gender, offer, english) => {
      studentOf(gender);
      closed();
      await inBothDirections(panel('closed'), async (_rendered, direction) => {
        expect(
          await screen.findByText(by(direction, 'انتهت مهلة الدفع', 'The time to pay has passed')),
        ).toBeTruthy();
        inOrder([
          by(direction, 'انتهت مهلة الدفع', 'The time to pay has passed'),
          by(
            direction,
            `لم يُدفع ثمن ${offer} قبل ${when(direction)}، فأُتيحت مواعيدك الأسبوعية لغيرك.`,
            `The ${english}'s offer was not paid before ${when(direction)}, so your weekly times opened to others.`,
          ),
          by(direction, 'رسوم حلقة التقييم', 'Assessment session fee'),
          by(direction, '500 ج.م، لا تُسترد', '500 EGP, not refunded'),
        ]);
      });
      // 006:T050: `programme.get` says it; the orders' status is not asked.
      expect(mockApi.api.checkout.status.query).not.toHaveBeenCalled();
    },
  );

  // 006:T080 (SRS DEC-186).
  it.each([
    ['male', 'إن حجزت من جديد مع الشيخ في هذا المسار', 'the Shaykh'],
    ['female', 'إن حجزتِ من جديد مع المعلمة في هذا المسار', 'the Muallimah'],
  ] as const)(
    'to a %s student: the fee comes off the next package with the teacher, under its row',
    async (gender, start, english) => {
      studentOf(gender);
      closed({ feeCarries: true });
      await inBothDirections(panel('closed'), async (_rendered, direction) => {
        await screen.findByText(by(direction, 'انتهت مهلة الدفع', 'The time to pay has passed'));
        inOrder([
          by(direction, '500 ج.م، لا تُسترد', '500 EGP, not refunded'),
          by(
            direction,
            `${start}، خُصمت رسوم حلقة التقييم من ثمن الباقة.`,
            `If you book ${english} again on this track, the assessment session's fee comes off the package's price.`,
          ),
        ]);
      });
    },
  );

  it.each([false, undefined])(
    'says nothing of it where the server does not (%s)',
    async (feeCarries) => {
      closed(feeCarries === undefined ? {} : { feeCarries });
      await renderIn('rtl', panel('closed')());
      await screen.findByText('انتهت مهلة الدفع');
      expect(texts().some((text) => text.includes('خُصمت رسوم'))).toBe(false);
    },
  );

  it.each(['free', 'none'] as const)(
    'after a %s assessment too, with no fee to speak of',
    async (assessmentKind) => {
      closed({ assessmentKind, assessmentPaid_piasters: 0 });
      await renderIn('rtl', panel('closed')());
      expect(await screen.findByText('انتهت مهلة الدفع')).toBeTruthy();
      expect(texts()).not.toContain('رسوم حلقة التقييم');
    },
  );

  // 006:T075 (T067's app side): a fee known in pounds alone (an offer with no quote) is not drawn.
  it('no fee’s row on an offer with no quote, its fee known in pounds alone', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(
      beforeTheQuotes(
        programme({
          state: 'closed',
          assessmentPaid_piasters: 50_000,
          offerLapsed: { bookAgainOpen: false },
        } as Partial<ProgrammeGetOutput>),
      ),
    );
    await renderIn('rtl', panel('closed')());
    expect(await screen.findByText('انتهت مهلة الدفع')).toBeTruthy();
    expect(texts()).not.toContain('رسوم حلقة التقييم');
    expect(screen.queryByText(/ج\.م/)).toBeNull();
  });

  it('the fee’s row hides while the amount paid is unknown', async () => {
    closed({ assessmentPaid_piasters: null });
    await renderIn('rtl', panel('closed')());
    expect(await screen.findByText('انتهت مهلة الدفع')).toBeTruthy();
    expect(texts()).not.toContain('رسوم حلقة التقييم');
  });

  it('nothing on a programme closed for another reason, which the server does not say', async () => {
    closed({}, null);
    await renderIn('rtl', panel('closed')());
    expect(await screen.findByText('منتهٍ')).toBeTruthy();
    expect(texts()).not.toContain('انتهت مهلة الدفع');
    expect(again('rtl')).toBeNull();
  });

  it('«احجز من جديد» hidden while new bookings are off (002:T250)', async () => {
    newBookingsOff(mockApi);
    closed({}, { bookAgainOpen: true });
    await renderIn('rtl', panel('closed', undefined, jest.fn())());
    expect(await screen.findByText('انتهت مهلة الدفع')).toBeTruthy();
    await waitFor(() => expect(again('rtl')).toBeNull());
  });

  it('«احجز من جديد» only where the server says booking again is open', async () => {
    const onBookAgain = jest.fn();
    const withTeacher = () => panel('closed', undefined, onBookAgain)();
    closed({}, { bookAgainOpen: true });
    await inBothDirections(withTeacher, async (_rendered, direction) => {
      await screen.findByText(by(direction, 'انتهت مهلة الدفع', 'The time to pay has passed'));
      expect(again(direction)).not.toBeNull();
      onBookAgain.mockClear();
      await fireEvent.press(again(direction) as never);
      expect(onBookAgain).toHaveBeenCalledTimes(1);
    });
    await cleanup();
    queries.clear();
    studentOf('male');
    closed({}, { bookAgainOpen: false });
    await renderIn('rtl', withTeacher());
    expect(await screen.findByText('انتهت مهلة الدفع')).toBeTruthy();
    expect(again('rtl')).toBeNull();
  });
});
