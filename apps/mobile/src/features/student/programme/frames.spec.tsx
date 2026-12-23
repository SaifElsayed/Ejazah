// 006:T050's R2 frames (the owner's «موافق» on the second review, 2026-12-13; the decision under T050):
// the student's programme drawn to the frames' layout, sections, rows, order and wording, from served
// data only, in Arabic and English. «عرض الشيخ بعد التقييم · الإجازة» and «· الحفظ» (`soffer`): the
// section «ملاحظات التقييم», the rows «مدة الحلقة», «عدد الحلقات», «سعر الحلقة», «دفعت في التقييم»,
// «الإجمالي», then «طريقة الدفع» (the ijazah track) or the renewal line (recitation), the deadline,
// «ادفع {المبلغ}» and «رفض العرض» with its sheet. «تم حجز حلقة التقييم» (`sasok`): the line that the
// offer comes and the weekly times stay held. «برنامج الإجازة: الدفع الشهري», «أيام الدفع»,
// «إيقاف التجديد التلقائي» and «متوقف حتى الدفع» (`enrp`): the section «الدفع الشهري» and its rows,
// the saved card's row and «إيقاف» as before (no charge line, T051), the paused banner.
// «حجز حلقة التقييم مجانًا» (`sfree`): «رسوم التقييم» and «مجانًا» on the profile's package.
import type {
  DiscoveryProgrammePackage,
  EnrollmentProgramme,
  MeOutput,
  ProgrammeGetOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { piasters, programmeMonthAmount, shareLeft, usdCents } from '@ijazah/money';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { isolate, type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import {
  formatDate,
  formatDollars,
  formatMoney,
  formatTime,
  formatWeekdayDate,
} from '../../../lib/formatters';
import { fakeApi } from '../../shared/__tests__/api-double';
import { quoteServed } from './__tests__/egypt-quote';
import { ProgrammePackage, ProgrammePanel } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ id: '0193a6f0-0000-7000-8000-0000000000e1' }),
}));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const CAIRO = 'Africa/Cairo';
const PAY_BY = '2026-11-26T16:00:00.000Z';
const OFFER_DUE = '2026-11-20T18:30:00.000Z';
const NEXT_DUE = '2026-12-14T17:30:00.000Z';
const SINCE = '2026-12-14T17:30:00.000Z';
const TOTAL = 1_000_000;
const PRICE = 25_000;
const FEE = 50_000;

const OFFER = {
  assessmentNotes: 'تسميعك سليم في أغلبه، وتحتاج ضبط المدود والغنّة.',
  // The deprecated three are served strings (006:T046) and are never drawn.
  level: 'نص قديم مهمل',
  readiness: 'نص قديم مهمل',
  expectedLength: 'نص قديم مهمل',
  durationMinutes: 60,
  sessionCount: 40,
  total_piasters: TOTAL,
  sessionPrice_piasters: PRICE,
  offeredAt: '2026-11-23T16:00:00.000Z',
} as const;

function programme(of: Partial<ProgrammeGetOutput> = {}): ProgrammeGetOutput {
  return {
    state: 'offered',
    offerDueAt: OFFER_DUE,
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
    assessmentPaid_piasters: FEE,
    ...of,
  } as ProgrammeGetOutput;
}
const running = (of: Partial<ProgrammeGetOutput> = {}) =>
  programme({
    state: 'active',
    payBy: null,
    plan: 'monthly',
    monthsPaid: 2,
    monthCount: 3,
    nextDueAt: NEXT_DUE,
    ...of,
  });

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const pounds = (direction: Direction, amount: number) =>
  formatMoney({ currency: 'EGP', amount_minor: amount }, localeOf(direction));
const dateOf = (direction: Direction, instant: string) =>
  formatDate(instant, CAIRO, localeOf(direction));
const when = (direction: Direction, instant: string) =>
  said(direction, 'common.format.dateTime', {
    date: formatWeekdayDate(instant, CAIRO, localeOf(direction)),
    time: formatTime(instant, CAIRO, localeOf(direction)),
  });
/** A drawn text without its marks and isolates (an LTR run, `ltr`, is isolated). */
const plain = (text: string) => unmarked(text).replace(/[\u2066\u2067]/g, '');
/** Every text on the screen, in the order it is drawn. */
const texts = () => screen.queryAllByText(/./).map((node) => plain(String(node.props.children)));
/** Each of `wanted` is drawn, in this order. */
function inOrder(wanted: readonly string[]): void {
  const drawn = texts();
  const places = wanted.map((text) => drawn.indexOf(plain(text)));
  expect(places.every((place) => place >= 0)).toBe(true);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
}

let queries: QueryClient;
/** The student's account, of `gender` (003:T137 Q2 (أ)). */
const studentOf = (gender: 'female' | 'male'): MeOutput => ({
  userId: '0193a6f0-0000-7000-8000-000000000001',
  role: 'student',
  displayName: gender === 'female' ? 'أمل حسن' : 'يوسف أحمد',
  email: 'student@example.com',
  gender,
  dateOfBirth: '2004-03-12',
  preferredLanguage: 'ar',
  timezone: CAIRO,
  signInMethod: 'google',
  memberSince: '2026-02-02T09:00:00Z',
  accountStatus: 'active',
  landing: 'student_home',
});
// 006:T075: the offer served as Egypt's is quoted, in pounds (`__tests__/egypt-quote.ts`).
const panel = (marker: EnrollmentProgramme, weeklyTimes?: number) => (): ReactElement => {
  quoteServed(mockApi.api.programme.get.query, weeklyTimes);
  return (
    <QueryClientProvider client={queries}>
      <ProgrammePanel
        track="ijazah_track"
        enrollmentId={ENROLLMENT_ID}
        programme={marker}
        zone={CAIRO}
        weeklyTimes={weeklyTimes}
      />
    </QueryClientProvider>
  );
};
const offeredMarker: EnrollmentProgramme = {
  state: 'offered',
  payBy: PAY_BY,
  payReminderFrom: null,
};
const marker = (state: EnrollmentProgramme['state']): EnrollmentProgramme => ({
  state,
  payBy: null,
  payReminderFrom: null,
});

beforeEach(() => {
  mockApi = fakeApi();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('«عرض الشيخ بعد التقييم» (soffer; 006:T050 R2)', () => {
  it('draws the ijazah offer: the notes, the five rows in order, the plan, the deadline and the two buttons', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(programme());
    const rest_piasters = shareLeft(piasters(TOTAL), [], piasters(FEE));
    // 006:T075: one weekly time, so the quote carries its months and the plan is offered.
    await inBothDirections(panel(offeredMarker, 1), async (_rendered, direction) => {
      expect(
        await screen.findByRole('header', {
          name: said(direction, 'programme.student.offer.notes'),
        }),
      ).toBeTruthy();
      inOrder([
        said(direction, 'programme.student.offer.notes'),
        OFFER.assessmentNotes,
        said(direction, 'programme.student.offer.duration'),
        said(direction, 'common.format.duration', { minutes: 60 }),
        said(direction, 'programme.student.offer.sessionCount'),
        said(direction, 'common.format.sessions', { count: 40 }),
        said(direction, 'programme.student.offer.sessionPrice'),
        pounds(direction, PRICE),
        said(direction, 'programme.student.offer.assessmentPaid'),
        said(direction, 'programme.student.offer.total'),
        pounds(direction, Number(rest_piasters)),
        said(direction, 'programme.student.pay.plan'),
        said(direction, 'programme.student.pay.inFullHint'),
        said(direction, 'programme.student.offer.deadline', { when: when(direction, PAY_BY) }),
        said(direction, 'programme.student.pay.amount', {
          amount: pounds(direction, Number(rest_piasters)),
        }),
        said(direction, 'programme.student.cancel.action'),
      ]);
      // The rows the frame does not draw: the package line, and the pay-by as a row of its own.
      expect(
        screen.queryByText(
          said(direction, 'common.format.packageLine', { count: 40, minutes: 60 }),
        ),
      ).toBeNull();
      expect(screen.queryByText(when(direction, PAY_BY))).toBeNull();
    });
  });

  it('on «شهريًا», the months and the consent in place of the hint, and the first month’s amount on the button', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(programme());
    const rest_piasters = shareLeft(piasters(TOTAL), [], piasters(FEE));
    const first_piasters = programmeMonthAmount(rest_piasters, 40, 1, 1);
    await inBothDirections(panel(offeredMarker, 1), async (_rendered, direction) => {
      await fireEvent.press(
        await screen.findByText(said(direction, 'programme.student.pay.planMonthly')),
      );
      expect(screen.queryByText(said(direction, 'programme.student.pay.inFullHint'))).toBeNull();
      expect(
        screen.getByText(
          said(direction, 'weeklyTimes.offer.monthsFull', { months: 10, sessions: 4 }),
        ),
      ).toBeTruthy();
      // 006:T051 (rule d): the two ticks, the first with the month's amount.
      expect(
        await screen.findByText(
          said(direction, 'programme.student.autoRenewConsent', {
            amount: formatMoney(
              { currency: 'EGP', amount_minor: 95_000 },
              direction === 'rtl' ? 'ar' : 'en',
            ),
          }),
        ),
      ).toBeTruthy();
      expect(screen.getAllByRole('checkbox')).toHaveLength(2);
      expect(
        screen.getByText(
          said(direction, 'programme.student.pay.amount', {
            amount: pounds(direction, Number(first_piasters)),
          }),
        ),
      ).toBeTruthy();
    });
  });

  it('draws the recitation offer: the renewal line in place of the plan, paid in full', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(
      programme({ monthCount: null, assessmentPaid_piasters: 0 }),
    );
    await inBothDirections(panel(offeredMarker), async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'programme.student.offer.recitationRenews')),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'programme.student.pay.plan'))).toBeNull();
      inOrder([
        said(direction, 'programme.student.offer.total'),
        said(direction, 'programme.student.offer.recitationRenews'),
        said(direction, 'programme.student.offer.deadline', { when: when(direction, PAY_BY) }),
        said(direction, 'programme.student.pay.amount', { amount: pounds(direction, TOTAL) }),
      ]);
    });
  });

  it('says no deadline that frees the time while the administration decides', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(programme({ payBlocked: true }));
    await inBothDirections(panel(offeredMarker), async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'programme.student.payBlocked'))).toBeTruthy();
      expect(
        screen.queryByText(
          said(direction, 'programme.student.offer.deadline', { when: when(direction, PAY_BY) }),
        ),
      ).toBeNull();
    });
  });

  // 006:T080 (SRS DEC-186).
  it('says beside the fee not refunded that it comes off the next package, where the server says so', async () => {
    for (const feeCarries of [true, false]) {
      mockApi.api.programme.get.query.mockResolvedValue(programme({ feeCarries }));
      await inBothDirections(panel(offeredMarker), async (_rendered, direction) => {
        await fireEvent.press(
          await screen.findByText(said(direction, 'programme.student.cancel.action')),
        );
        const line = screen.queryByText(
          said(direction, 'programme.student.feeCarries', { gender: 'male' }),
        );
        expect(line === null).toBe(!feeCarries);
      });
    }
  });

  it('declines from «رفض العرض»’s sheet, «نعم، ارفض العرض»', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(programme());
    await inBothDirections(panel(offeredMarker), async (_rendered, direction) => {
      await fireEvent.press(
        await screen.findByText(said(direction, 'programme.student.cancel.action')),
      );
      expect(
        screen.getByText(said(direction, 'programme.student.cancel.dialog.text')),
      ).toBeTruthy();
      await fireEvent.press(
        screen.getByText(said(direction, 'programme.student.cancel.dialog.confirm')),
      );
      await waitFor(() => expect(mockApi.api.programme.cancel.mutate).toHaveBeenCalled());
    });
  });
});

describe('«تم حجز حلقة التقييم» (sasok; 006:T050 R2)', () => {
  it('says the teacher’s offer comes by its deadline and the weekly times stay held', async () => {
    queries.setQueryData(ME_QUERY_KEY, studentOf('female'));
    mockApi.api.programme.get.query.mockResolvedValue(
      programme({
        state: 'awaiting_offer',
        offer: null,
        payBy: null,
        offerClosesAt: OFFER_DUE,
      }),
    );
    await inBothDirections(panel(marker('awaiting_offer')), async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'programme.student.awaiting.by', {
            when: when(direction, OFFER_DUE),
            gender: 'female',
          }),
        ),
      ).toBeTruthy();
    });
  });

  // 006:T079 (SRS DEC-183): the due instant is no promise of an end while the time is open.
  it('names no instant once the due one is set, with no limit', async () => {
    queries.setQueryData(ME_QUERY_KEY, studentOf('male'));
    mockApi.api.programme.get.query.mockResolvedValue(
      programme({ state: 'awaiting_offer', offer: null, payBy: null }),
    );
    await renderIn('rtl', panel(marker('awaiting_offer'))());
    expect(
      await screen.findByText(said('rtl', 'programme.student.awaiting.after', { gender: 'male' })),
    ).toBeTruthy();
  });

  it('says it comes after the assessment while its deadline is not set yet', async () => {
    queries.setQueryData(ME_QUERY_KEY, studentOf('female'));
    mockApi.api.programme.get.query.mockResolvedValue(
      programme({ state: 'awaiting_offer', offer: null, payBy: null, offerDueAt: null }),
    );
    await inBothDirections(panel(marker('awaiting_offer')), async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'programme.student.awaiting.after', { gender: 'female' }),
        ),
      ).toBeTruthy();
    });
  });

  // 003:T137 Q2 (أ): «المعلمة» for a female student, «الشيخ» for a male one, on both lines.
  it('names the teacher by the student’s gender: «المعلمة» for her, «الشيخ» for him', async () => {
    for (const gender of ['female', 'male'] as const) {
      const word = gender === 'female' ? 'المعلمة' : 'الشيخ';
      queries.setQueryData(ME_QUERY_KEY, studentOf(gender));
      mockApi.api.programme.get.query.mockResolvedValue(
        programme({
          state: 'awaiting_offer',
          offer: null,
          payBy: null,
          offerClosesAt: OFFER_DUE,
        }),
      );
      await renderIn('rtl', panel(marker('awaiting_offer'))());
      const by = said('rtl', 'programme.student.awaiting.by', {
        when: when('rtl', OFFER_DUE),
        gender,
      });
      expect(by).toContain(word);
      expect(await screen.findByText(by)).toBeTruthy();
      await cleanup();
      queries.clear();
      queries.setQueryData(ME_QUERY_KEY, studentOf(gender));
      mockApi.api.programme.get.query.mockResolvedValue(
        programme({ state: 'awaiting_offer', offer: null, payBy: null, offerDueAt: null }),
      );
      await renderIn('rtl', panel(marker('awaiting_offer'))());
      const after = said('rtl', 'programme.student.awaiting.after', { gender });
      expect(after).toContain(word);
      expect(await screen.findByText(after)).toBeTruthy();
      await cleanup();
      queries.clear();
    }
  });
});

describe('«برنامج الإجازة» running and paused (enrp; 006:T050 R2)', () => {
  // The frame's charge row «يُخصم {date}» and its caption «يُخصم كل شهر تلقائيًا» are dropped by the
  // owner's later word (2026-12-13, under 006:T051): no charge line on the subscription card. The
  // renewal's state is the frame's «البطاقة المحفوظة •••• {last4}» row and, over «إيقاف», the line
  // «التجديد التلقائي مفعّل على بطاقة … المنتهية بـ …» as before (PR #173 r1 Major 3: the owner
  // dropped only the charge line); «إيقاف» keeps its words and its confirmation; T051 (R4) owns
  // their final look.
  it('draws «الدفع الشهري»: the months paid, the next month due, the saved card, and the stop as before', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(
      running({ card: { last4: '4242', brand: 'Visa' } }),
    );
    await inBothDirections(panel(marker('active')), async (_rendered, direction) => {
      expect(
        await screen.findByRole('header', {
          name: said(direction, 'programme.student.monthly.title'),
        }),
      ).toBeTruthy();
      inOrder([
        said(direction, 'programme.student.monthly.title'),
        said(direction, 'programme.student.monthly.paid'),
        said(direction, 'common.format.progress', { done: 2, total: 3 }),
        said(direction, 'programme.student.monthly.next'),
        said(direction, 'programme.student.monthly.due', { date: dateOf(direction, NEXT_DUE) }),
        said(direction, 'programme.student.monthly.card'),
        said(direction, 'programme.student.monthly.cardValue', { last4: '4242' }),
      ]);
      expect(screen.queryByText(/يُخصم|charged/i)).toBeNull();
      // PR #173 r1 Major 3: the renewal's state line stays over «إيقاف» (only the charge line went).
      // T260: one sentence, «إيقاف» its link.
      expect(
        screen.getByText(
          said(direction, 'programme.student.autoRenew.cardLine', {
            brand: 'Visa',
            last4: '4242',
            off: 'OFF',
          }).split(isolate('OFF'))[0] ?? '',
          { exact: false },
        ),
      ).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('link', { name: said(direction, 'programme.student.autoRenew.off') }),
      );
      expect(
        screen.getByText(said(direction, 'programme.student.autoRenew.dialog.text')),
      ).toBeTruthy();
    });
  });

  it('keeps «إيقاف التجديد التلقائي»’s confirmation in its words from before the frames', () => {
    expect(said('rtl', 'programme.student.autoRenew.dialog.text')).toBe(
      'ستُحذف بطاقتك المحفوظة، وتجدّد كل شهر بعد ذلك بنفسك.',
    );
    expect(said('ltr', 'programme.student.autoRenew.dialog.text')).toBe(
      'Your saved card is removed, and from then on you renew each month yourself.',
    );
  });

  it('says the next month is due, with no card, and offers «جدّد الآن» where the server opens it', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(running({ renewOpen: true }));
    await inBothDirections(panel(marker('active')), async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'programme.student.monthly.due', { date: dateOf(direction, NEXT_DUE) }),
        ),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'programme.student.monthly.card'))).toBeNull();
      expect(screen.getByText(said(direction, 'programme.student.renew.now'))).toBeTruthy();
    });
  });

  it('draws «متوقف حتى الدفع»: the banner and the month due since the pause', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(
      running({ state: 'paused', paused: { since: SINCE }, renewOpen: true }),
    );
    await inBothDirections(panel(marker('paused')), async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'programme.student.paused', { date: dateOf(direction, SINCE) }),
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'programme.student.monthly.dueSince', {
            date: dateOf(direction, NEXT_DUE),
          }),
        ),
      ).toBeTruthy();
    });
  });
});

describe('«حجز حلقة التقييم مجانًا» (sfree; 006:T050 R2)', () => {
  const item = {
    id: '0193a6f0-0000-7000-8000-0000000000c1',
    subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' },
    track: 'recitation',
    isProgramme: true,
    priceRange: { lowest_piasters: 15_000, highest_piasters: 25_000 },
    assessmentPrice_piasters: 10_000,
    // 006:T075: Egypt's fee as served, in pounds.
    assessmentPrice: { price: { currency: 'EGP', amount_minor: 10_000 } },
  } as unknown as DiscoveryProgrammePackage;

  it('says «رسوم التقييم» and, while the student’s free assessment is open, «مجانًا»', async () => {
    mockApi.api.booking.assessment.freeStatus.query.mockResolvedValue({ state: 'available' });
    await inBothDirections(
      () => (
        <QueryClientProvider client={queries}>
          <ProgrammePackage item={item} selected={false} onPress={() => undefined} />
        </QueryClientProvider>
      ),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'programme.student.profile.free')),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'programme.student.profile.fee', { fee: pounds(direction, 10_000) }),
          ),
        ).toBeTruthy();
      },
    );
  });

  // The DC-A integration (002:T235, st42): booked again, no fee; the line that no assessment is
  // needed, by the student's gender.
  it('booked again: no fee, and the line that no assessment is needed', async () => {
    queries.setQueryData(ME_QUERY_KEY, studentOf('female'));
    await inBothDirections(
      () => (
        <QueryClientProvider client={queries}>
          <ProgrammePackage
            item={{ ...item, bookAgainOpen: true }}
            selected={false}
            onPress={() => undefined}
          />
        </QueryClientProvider>
      ),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(
            said(direction, 'student.booking.againLine', { gender: 'female' }),
          ),
        ).toBeTruthy();
        expect(
          screen.queryByText(
            said(direction, 'programme.student.profile.fee', { fee: pounds(direction, 10_000) }),
          ),
        ).toBeNull();
      },
    );
  });

  // 006:T059 (FR-805, FR-807).
  it('draws the student’s own amounts, with those before an explained discount', async () => {
    mockApi.api.booking.assessment.freeStatus.query.mockResolvedValue({ state: 'off' });
    const sar = (halalas: number) => ({ currency: 'SAR', amount_minor: halalas }) as const;
    const priced = {
      ...item,
      sessionPriceRange: {
        lowest: { price: sar(950), before: sar(1_900) },
        highest: { price: sar(1_700), before: sar(3_400) },
      },
      assessmentPrice: { price: sar(600), before: sar(1_200) },
    };
    await renderIn(
      'rtl',
      <QueryClientProvider client={queries}>
        <ProgrammePackage item={priced} selected={false} onPress={() => undefined} />
      </QueryClientProvider>,
    );
    const riyals = (halalas: number) => formatMoney(sar(halalas), 'ar');
    const range = (lowest: number, highest: number) =>
      said('rtl', 'programme.student.profile.range', {
        lowest: riyals(lowest),
        highest: riyals(highest),
      });
    expect(screen.getByText(range(950, 1_700))).toBeTruthy();
    expect(
      screen.getByText(said('rtl', 'pricing.before', { price: range(1_900, 3_400) })),
    ).toBeTruthy();
    expect(
      screen.getByText(said('rtl', 'programme.student.profile.fee', { fee: riyals(600) })),
    ).toBeTruthy();
    expect(screen.getByText(said('rtl', 'pricing.before', { price: riyals(1_200) }))).toBeTruthy();
  });

  it('draws dollars where nothing is payable, and reads and offers no free assessment', async () => {
    mockApi.api.booking.assessment.freeStatus.query.mockResolvedValue({ state: 'available' });
    const dollars = {
      ...item,
      sessionPriceRange: { lowest: { price_usd_cents: 500 }, highest: { price_usd_cents: 900 } },
      assessmentPrice: { price_usd_cents: 300 },
    };
    await renderIn(
      'ltr',
      <QueryClientProvider client={queries}>
        <ProgrammePackage item={dollars} selected={false} onPress={() => undefined} />
      </QueryClientProvider>,
    );
    expect(
      screen.getByText(
        said('ltr', 'programme.student.profile.range', {
          lowest: formatDollars(usdCents(500), 'en'),
          highest: formatDollars(usdCents(900), 'en'),
        }),
      ),
    ).toBeTruthy();
    expect(mockApi.api.booking.assessment.freeStatus.query).not.toHaveBeenCalled();
  });
});
