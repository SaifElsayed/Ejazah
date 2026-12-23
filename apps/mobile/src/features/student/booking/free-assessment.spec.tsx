// 006:T030 of specs/006-programme (B-FA; SRS DEC-115; FR-738 to FR-745; the conflict check's §2.2 and
// §2.8): the free assessment on the booking sheet of a programme package, in Arabic and English.
// `booking.assessment.freeStatus` on the package's track says what is drawn: the free assessments left
// and until when, the next day another one may be booked, or the day's places taken; with no open
// offer, the allowance used up or the period over, nothing is drawn and the pay option stays alone.
// «احجز مجانًا» holds the chosen time keyed as the pay option does, then (the DC-A integration, 002:T237)
// opens «حجز حلقة التقييم مجانًا», whose «تأكيد الحجز» books it free on that hold with the summary
// the hold answered (`booking.assessment.bookFree`, keyed) and calls no gateway. Each refusal of the
// free booking is said there in its words. A package that is no programme reads no allowance.
import type {
  BookingSlotsOutput,
  CheckoutHoldOutput,
  DiscoveryTeacherPackage,
  FreeStatusOutput,
  MeOutput,
  StudentPricing,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import {
  formatCalendarDate,
  formatDate,
  formatWallClock,
  formatWeekday,
} from '../../../lib/formatters';
import { playCountry } from '../../../lib/play-country';
import { apiError, fakeApi, NEW_BOOKINGS_OFF } from '../../shared/__tests__/api-double';
import { FreeAssessmentConfirm } from '../programme/screens/FreeAssessmentConfirm';
import { BookingSheet } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    replace: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
  },
  useLocalSearchParams: () => ({ track: 'recitation' }),
}));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${String(++mockKey)}` }));

const ZONE = 'Africa/Cairo';
const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };
const HOLD_ID = '0193a6f0-0000-7000-8000-0000000000f1';
const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000f2';
const UNTIL = '2026-12-08T21:59:59.000Z';
const NEXT_DAY = '2026-12-03';

/** A recitation programme package, fee 300 (SRS DEC-116's worked example). */
const programmePackage: DiscoveryTeacherPackage = {
  packageId: '0193a6f0-0000-7000-8000-0000000000b9',
  subject: QURAN,
  track: 'recitation',
  isProgramme: true,
  prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 },
  priceRange: { lowest_piasters: 15_000, highest_piasters: 25_000 },
  assessmentPrice_piasters: 30_000,
};
const fixedPackage: DiscoveryTeacherPackage = {
  packageId: '0193a6f0-0000-7000-8000-0000000000b1',
  subject: QURAN,
  track: 'recitation',
  sessionCount: 8,
  sessionDurationMinutes: 45,
  price_piasters: 120_000,
  perSession_piasters: 15_000,
};

const monday = {
  slotId: '0193a6f0-0000-7000-8000-0000000000e1',
  dayOfWeek: 1,
  startTimeLocal: '20:00',
  durationMinutes: 30,
  firstSession: { localDate: '2026-12-07', startsAt: '2026-12-07T18:00:00.000Z' },
  lastSession: { localDate: '2026-12-07', startsAt: '2026-12-07T18:00:00.000Z' },
} as const;
const answer: BookingSlotsOutput = { teacherTimezone: ZONE, slots: [monday] };

const summary = {
  teacher: { teacherId: '0193a6f0-0000-7000-8000-0000000000d1', displayName: 'الشيخ أحمد' },
  subject: QURAN,
  track: 'recitation',
  sessionCount: 1,
  sessionDurationMinutes: 30,
  price_piasters: 30_000,
} as const;
const held: CheckoutHoldOutput = {
  holdId: HOLD_ID,
  expiresAt: '2026-12-01T12:20:00.000Z',
  payBy: '2026-12-01T12:15:00.000Z',
  summary,
  firstSession: monday.firstSession,
  lastSession: monday.lastSession,
};

const me = { userId: '0193a6f0-0000-7000-8000-000000000001', timezone: ZONE } as MeOutput;
const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
const slotLabel = (direction: Direction) =>
  said(direction, 'programme.student.booking.slot', {
    slot: said(direction, 'common.format.dateTime', {
      date: formatWeekday(monday.dayOfWeek, localeOf(direction)),
      time: formatWallClock(monday.startTimeLocal, localeOf(direction)),
    }),
    minutes: monday.durationMinutes,
  });
/** 002:T235: the one time chosen as the sheet draws it: its day's tile pressed, its first time ticked. */
async function pickTime(direction: Direction): Promise<void> {
  const tile = await screen.findByRole('button', {
    name: new RegExp(`^${formatWeekday(monday.dayOfWeek, localeOf(direction))} `),
  });
  if (tile.props.accessibilityState?.selected !== true) await fireEvent.press(tile);
}
const freeButton = (direction: Direction) =>
  screen.queryByRole('button', { name: said(direction, 'student.freeAssessment.bookFree') });
const payButton = (direction: Direction) =>
  screen.queryByRole('button', { name: said(direction, 'student.booking.continueToAssessment') });
const remainingLine = (direction: Direction, count: number) =>
  said(direction, 'student.freeAssessment.remaining', { count });
const nextDayLine = (direction: Direction) =>
  said(direction, 'student.freeAssessment.nextDay', {
    date: formatCalendarDate(NEXT_DAY, localeOf(direction)),
  });

const status = () => mockApi.api.booking.assessment.freeStatus.query;
const bookFree = () => mockApi.api.booking.assessment.bookFree.mutate;

let queries: QueryClient;
const onClose = jest.fn();
const sheetFor = (item: DiscoveryTeacherPackage, pricing?: StudentPricing) => () => (
  <QueryClientProvider client={queries}>
    <BookingSheet item={item} pricing={pricing} onClose={onClose} />
  </QueryClientProvider>
);
const sheet = sheetFor(programmePackage);

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.api.booking.slots.query.mockResolvedValue(answer);
  mockApi.api.checkout.hold.mutate.mockResolvedValue(held);
  bookFree().mockResolvedValue({ enrollmentId: ENROLLMENT_ID });
  mockNavigate.mockReset();
  onClose.mockReset();
  mockKey = 0;
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});
afterEach(async () => {
  await cleanup();
  queries.clear();
});

const planted = (answered: FreeStatusOutput) => status().mockResolvedValue(answered);

/** The sheet with its slot chosen, in `direction`. */
async function chosen(direction: Direction): Promise<void> {
  await renderIn(direction, sheet());
  await pickTime(direction);
}

describe('what the allowance draws (FR-745)', () => {
  it('available: the free assessments left and until when, and «احجز مجانًا» beside the pay option', async () => {
    planted({ state: 'available', remaining: 1, until: UNTIL });
    await inBothDirections(sheet, async (_rendered, direction) => {
      expect(await screen.findByText(remainingLine(direction, 1))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'student.freeAssessment.until', {
            date: formatDate(UNTIL, ZONE, localeOf(direction)),
          }),
        ),
      ).toBeTruthy();
      await pickTime(direction);
      expect(freeButton(direction)).toBeTruthy();
      expect(payButton(direction)).toBeTruthy();
    });
    expect(status()).toHaveBeenCalledWith({ track: 'recitation' });
  });

  it('available with no end: no «until» line', async () => {
    planted({ state: 'available', remaining: 2, until: null });
    await renderIn('rtl', sheet());
    expect(await screen.findByText(remainingLine('rtl', 2))).toBeTruthy();
    expect(screen.queryByText(/متاحة حتى/)).toBeNull();
  });

  it('wait: the next day another may be booked, and the pay option alone', async () => {
    planted({ state: 'wait', nextDay: NEXT_DAY });
    await inBothDirections(sheet, async (_rendered, direction) => {
      expect(await screen.findByText(nextDayLine(direction))).toBeTruthy();
      await pickTime(direction);
      expect(freeButton(direction)).toBeNull();
      expect(payButton(direction)).toBeTruthy();
    });
  });

  it('cap_today: the day’s places are taken, and the pay option alone', async () => {
    planted({ state: 'cap_today' });
    await inBothDirections(sheet, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'student.freeAssessment.capToday')),
      ).toBeTruthy();
      await pickTime(direction);
      expect(freeButton(direction)).toBeNull();
      expect(payButton(direction)).toBeTruthy();
    });
  });

  it.each(['off', 'used_up', 'period_ended'] as const)(
    '%s: nothing of the free assessment, the pay option alone',
    async (state) => {
      planted({ state });
      await inBothDirections(sheet, async (_rendered, direction) => {
        await pickTime(direction);
        await waitFor(() => expect(status()).toHaveBeenCalled());
        expect(freeButton(direction)).toBeNull();
        expect(payButton(direction)).toBeTruthy();
        expect(screen.queryByText(remainingLine(direction, 1))).toBeNull();
        expect(screen.queryByText(said(direction, 'student.freeAssessment.capToday'))).toBeNull();
      });
    },
  );

  it('a package that is no programme reads no allowance', async () => {
    mockApi.api.booking.slots.query.mockResolvedValue({
      teacherTimezone: ZONE,
      slots: [{ ...monday, durationMinutes: 45 }],
    });
    await renderIn('rtl', sheetFor(fixedPackage)());
    await screen.findByRole('button', { name: ar('student.booking.continueToPayment') });
    expect(status()).not.toHaveBeenCalled();
    expect(freeButton('rtl')).toBeNull();
  });
});

// 006:T059 (FR-805).
describe('a country that cannot be paid from (006:T059)', () => {
  it.each([
    ['country_off', 'pricing.unavailable'],
    ['rate_missing', 'pricing.unavailable'],
  ] as const)(
    '%s: the reason in place of every button, the times still read',
    async (cause, key) => {
      planted({ state: 'available', remaining: 1, until: null });
      const again = { ...programmePackage, bookAgainOpen: true } as DiscoveryTeacherPackage;
      for (const item of [programmePackage, again]) {
        await inBothDirections(
          sheetFor(item, { payable: false, cause }),
          async (_rendered, direction) => {
            await pickTime(direction);
            expect(screen.getByText(said(direction, key))).toBeTruthy();
            expect(freeButton(direction)).toBeNull();
            expect(payButton(direction)).toBeNull();
            expect(
              screen.queryByRole('button', { name: said(direction, 'student.bookAgain.action') }),
            ).toBeNull();
            expect(screen.queryByText(remainingLine(direction, 1))).toBeNull();
          },
        );
      }
      expect(status()).not.toHaveBeenCalled();
    },
  );

  it('country_unknown keeps the buttons; the tap asks Play, holds, and says the line when refused', async () => {
    const order: string[] = [];
    const asked = jest.spyOn(playCountry, 'askBeforeBooking').mockImplementation(async () => {
      order.push('play');
      return false;
    });
    planted({ state: 'available', remaining: 1, until: null });
    mockApi.api.checkout.hold.mutate.mockImplementation(async () => {
      order.push('hold');
      throw apiError('CONFLICT', [{ path: 'cause', code: 'country_unknown' }]);
    });
    await inBothDirections(
      sheetFor(programmePackage, { payable: false, cause: 'country_unknown' }),
      async (_rendered, direction) => {
        await pickTime(direction);
        const pay = payButton(direction);
        if (pay === null) throw new Error('no button to press');
        expect(freeButton(direction)).toBeTruthy();
        await fireEvent.press(pay);
        expect(await screen.findByText(said(direction, 'pricing.tryAgain'))).toBeTruthy();
        expect(payButton(direction)).toBeTruthy();
      },
    );
    expect(order).toEqual(['play', 'hold', 'play', 'hold']);
    asked.mockRestore();
  });

  it('a hold refused for the country meanwhile says the line, the sheet open', async () => {
    planted({ state: 'off' });
    mockApi.api.checkout.hold.mutate.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'cause', code: 'country_off' }]),
    );
    await renderIn('rtl', sheetFor(programmePackage, { payable: true })());
    await pickTime('rtl');
    await fireEvent.press(
      screen.getByRole('button', { name: ar('student.booking.continueToAssessment') }),
    );
    expect(await screen.findByText(ar('pricing.unavailable'))).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});

/** «حجز حلقة التقييم مجانًا» on the student's open hold (`checkout.current`), `answered` its hold. */
async function confirmPage(
  direction: Direction,
  answered: CheckoutHoldOutput = held,
): Promise<void> {
  mockApi.api.checkout.current.query.mockResolvedValue({
    hold: { ...answered, enrollmentId: ENROLLMENT_ID },
  });
  await renderIn(
    direction,
    <QueryClientProvider client={queries}>
      <FreeAssessmentConfirm />
    </QueryClientProvider>,
  );
  await screen.findByRole('button', {
    name: said(direction, 'programme.student.freeConfirm.confirm'),
  });
}
const confirmButton = (direction: Direction) =>
  screen.getByRole('button', { name: said(direction, 'programme.student.freeConfirm.confirm') });

// L10-3 (deep review 3): back, another time: the page opened on the time chosen before, its button on.
it('waits for the hold as it is now, never drawing the one chosen before', async () => {
  planted({ state: 'available', remaining: 1, until: null });
  await confirmPage('rtl');
  await cleanup();
  let answer: (value: unknown) => void = () => undefined;
  mockApi.api.checkout.current.query.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  await renderIn(
    'rtl',
    <QueryClientProvider client={queries}>
      <FreeAssessmentConfirm />
    </QueryClientProvider>,
  );
  const button = () =>
    screen.queryByRole('button', { name: ar('programme.student.freeConfirm.confirm') });
  expect(button()).toBeNull();
  await act(async () => answer({ hold: { ...held, enrollmentId: ENROLLMENT_ID } }));
  await waitFor(() => expect(button()).not.toBeNull());
});

describe('booking free (FR-743)', () => {
  it('holds the time keyed, then opens the confirm page; nothing is booked on the sheet', async () => {
    planted({ state: 'available', remaining: 1, until: null });
    await chosen('rtl');
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('student.freeAssessment.bookFree') }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenCalledWith({
      packageId: programmePackage.packageId,
      slotIds: [monday.slotId],
      idempotencyKey: 'key-1',
    });
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(student)/programme/free-confirm',
      params: { track: 'recitation' },
    });
    expect(bookFree()).not.toHaveBeenCalled();
    expect(mockApi.api.checkout.pay.mutate).not.toHaveBeenCalled();
  });

  it('«تأكيد الحجز» refused because new bookings were turned off meanwhile (002:T250): said, the page kept', async () => {
    bookFree().mockRejectedValue(apiError('CONFLICT', NEW_BOOKINGS_OFF));
    for (const direction of ['rtl', 'ltr'] as const) {
      await confirmPage(direction);
      await fireEvent.press(confirmButton(direction));
      expect(
        await screen.findByText(said(direction, 'student.booking.newBookings.turnedOff')),
      ).toBeTruthy();
      await cleanup();
    }
  });

  it('«تأكيد الحجز» books free on the hold with its summary, calls no gateway, and opens the result', async () => {
    await confirmPage('rtl');
    await fireEvent.press(confirmButton('rtl'));
    await waitFor(() => expect(bookFree()).toHaveBeenCalled());
    expect(bookFree()).toHaveBeenCalledWith({
      holdId: HOLD_ID,
      quoted: {
        price_piasters: 30_000,
        sessionCount: 1,
        sessionDurationMinutes: 30,
        track: 'recitation',
      },
      idempotencyKey: expect.any(String),
    });
    expect(mockApi.api.checkout.pay.mutate).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(student)/programme/assessment-booked',
      params: { id: ENROLLMENT_ID },
    });
  });

  it('books free with the price as it came (FR-808)', async () => {
    const price = { currency: 'SAR', amount_minor: 1_200 } as const;
    await confirmPage('rtl', { ...held, summary: { ...summary, price } });
    await fireEvent.press(confirmButton('rtl'));
    await waitFor(() =>
      expect(bookFree()).toHaveBeenCalledWith(
        expect.objectContaining({
          quoted: expect.objectContaining({ price, price_piasters: 30_000 }),
        }),
      ),
    );
  });

  it('a second press after a lost answer sends the same key', async () => {
    bookFree().mockRejectedValueOnce(new TypeError('Network request failed'));
    await confirmPage('rtl');
    await fireEvent.press(confirmButton('rtl'));
    await waitFor(() => expect(bookFree()).toHaveBeenCalledTimes(1));
    await fireEvent.press(confirmButton('rtl'));
    await waitFor(() => expect(bookFree()).toHaveBeenCalledTimes(2));
    const keys = bookFree().mock.calls.map(
      ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
    );
    expect(keys[0]).toBe(keys[1]);
  });

  const refusals = [
    ['free_off', 'student.freeAssessment.refused.freeOff'],
    ['free_used_up', 'student.freeAssessment.refused.usedUp'],
    ['free_period_ended', 'student.freeAssessment.refused.periodEnded'],
    ['assessment_fee_unset', 'student.freeAssessment.refused.feeUnset'],
    ['free_cap_today', 'student.freeAssessment.capToday'],
  ] as const;

  it.each(refusals)('refused %s: said in its words on the confirm page', async (cause, key) => {
    for (const direction of ['rtl', 'ltr'] as const) {
      bookFree().mockRejectedValueOnce(apiError('CONFLICT', [{ path: 'cause', code: cause }]));
      await confirmPage(direction);
      await fireEvent.press(confirmButton(direction));
      expect(await screen.findByText(said(direction, key))).toBeTruthy();
      expect(mockNavigate).not.toHaveBeenCalled();
      await cleanup();
    }
  });

  it('refused free_wait_days: the next day the server names', async () => {
    for (const direction of ['rtl', 'ltr'] as const) {
      bookFree().mockRejectedValueOnce(
        apiError('CONFLICT', [
          { path: 'cause', code: 'free_wait_days' },
          { path: 'nextDay', code: NEXT_DAY },
        ]),
      );
      await confirmPage(direction);
      await fireEvent.press(confirmButton(direction));
      expect(await screen.findByText(nextDayLine(direction))).toBeTruthy();
      await cleanup();
    }
  });

  it('a slot taken meanwhile is marked as the pay option marks it, and nothing is booked free', async () => {
    planted({ state: 'available', remaining: 1, until: null });
    mockApi.api.checkout.hold.mutate.mockRejectedValueOnce(apiError('SLOT_TAKEN'));
    await chosen('rtl');
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('student.freeAssessment.bookFree') }),
    );
    expect(
      await screen.findByText(ar('student.booking.slotTaken', { slot: slotLabel('rtl') })),
    ).toBeTruthy();
    expect(bookFree()).not.toHaveBeenCalled();
  });
});
