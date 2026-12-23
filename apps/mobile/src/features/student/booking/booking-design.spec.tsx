// 002:T235 (diff B #7, #8, #10; frames st40 «اختيار الموعد», st41 «اختيار الموعد بيومين في الأسبوع»,
// st43 «احجز مجددًا: اختيار المواعيد»): the booking sheet as drawn, in Arabic and English. The title
// «اختر مواعيدك الأسبوعية»; the package line with «حلقة التقييم أولًا», and «بتوقيت {city}» only when
// the student's zone is another (the notes item 32); a strip of the seven days, Saturday first, each
// with its date and a dot per time, a day with no time disabled; a chosen day opens a field of its
// times as a radio list, its first time ticked; the preferred length as a 30/45/60 switch with its
// hint; «متابعة إلى دفع التقييم». On «احجز مجددًا» the line «بلا حلقة تقييم», the length's own hint
// and the line «تُحجز مواعيدك الآن…».
import type {
  BookingSlotsOutput,
  CheckoutHoldOutput,
  DiscoveryTeacherPackage,
  MeOutput,
} from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, within } from '@testing-library/react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import {
  formatTime,
  formatMoney,
  formatWallClock,
  formatWeekday,
  formatWeekdayDate,
  weekdayIn,
} from '../../../lib/formatters';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { BookingSheet } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
  },
}));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${String(++mockKey)}` }));

const CAIRO = 'Africa/Cairo';
const RIYADH = 'Asia/Riyadh';
const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };

const programme: DiscoveryTeacherPackage = {
  packageId: '0193a6f0-0000-7000-8000-0000000000b9',
  subject: QURAN,
  track: 'recitation',
  isProgramme: true,
  prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 },
  priceRange: { lowest_piasters: 15_000, highest_piasters: 25_000 },
  assessmentPrice_piasters: 30_000,
};
const again: DiscoveryTeacherPackage = { ...programme, bookAgainOpen: true };

/** Saturday 12 December 10:00 in Cairo (08:00Z). */
const saturday = {
  slotId: '0193a6f0-0000-7000-8000-0000000000e1',
  dayOfWeek: 6,
  startTimeLocal: '10:00',
  durationMinutes: 60,
  firstSession: { localDate: '2026-12-12', startsAt: '2026-12-12T08:00:00.000Z' },
  lastSession: { localDate: '2026-12-12', startsAt: '2026-12-12T08:00:00.000Z' },
} as const;
/** Tuesday 15 December 16:00 and 21:00 in Cairo. */
const tuesday = {
  slotId: '0193a6f0-0000-7000-8000-0000000000e2',
  dayOfWeek: 2,
  startTimeLocal: '16:00',
  durationMinutes: 60,
  firstSession: { localDate: '2026-12-15', startsAt: '2026-12-15T14:00:00.000Z' },
  lastSession: { localDate: '2026-12-15', startsAt: '2026-12-15T14:00:00.000Z' },
} as const;
const tuesdayLate = {
  ...tuesday,
  slotId: '0193a6f0-0000-7000-8000-0000000000e3',
  startTimeLocal: '21:00',
  firstSession: { localDate: '2026-12-15', startsAt: '2026-12-15T19:00:00.000Z' },
  lastSession: { localDate: '2026-12-15', startsAt: '2026-12-15T19:00:00.000Z' },
} as const;
const answer: BookingSlotsOutput = {
  teacherTimezone: CAIRO,
  slots: [saturday, tuesday, tuesdayLate],
  maxWeeklyTimes: 3,
};
const held = {
  holdId: '0193a6f0-0000-7000-8000-0000000000f1',
  expiresAt: '2026-12-01T12:20:00.000Z',
  payBy: '2026-12-01T12:15:00.000Z',
  summary: {
    teacher: { teacherId: '0193a6f0-0000-7000-8000-0000000000d1', displayName: 'أحمد' },
    subject: QURAN,
    track: 'recitation',
    sessionCount: 1,
    sessionDurationMinutes: 60,
    price_piasters: 30_000,
  },
  firstSession: saturday.firstSession,
  lastSession: saturday.lastSession,
} as unknown as CheckoutHoldOutput;

const meIn = (timezone: string) =>
  ({ userId: '0193a6f0-0000-7000-8000-000000000001', gender: 'male', timezone }) as MeOutput;
const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const MALE = { gender: 'male' } as const;
type Slot = BookingSlotsOutput['slots'][number];

/** A day's tile: its name, then its date. */
const tile = (direction: Direction, dayOfWeek: number) =>
  screen.getByRole('button', {
    name: new RegExp(`^${formatWeekday(dayOfWeek, localeOf(direction))} `),
  });
/** A time's radio row, read out with its day and length. */
const timeRow = (direction: Direction, slot: Slot) =>
  screen.getByRole('radio', {
    name: said(direction, 'programme.student.booking.slot', {
      slot: said(direction, 'common.format.dateTime', {
        date: formatWeekday(slot.dayOfWeek, localeOf(direction)),
        time: formatWallClock(slot.startTimeLocal, localeOf(direction)),
      }),
      minutes: slot.durationMinutes,
    }),
  });

/** 002:T235 (the owner, 2026-12-19): the strip starts today; Saturday 12 December in Cairo here. */
const SATURDAY_NOW = '2026-12-12T06:00:00.000Z';

let queries: QueryClient;
const onClose = jest.fn();
const sheetFor = (item: DiscoveryTeacherPackage) => () => (
  <QueryClientProvider client={queries}>
    <BookingSheet item={item} onClose={onClose} />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.api.booking.slots.query.mockResolvedValue(answer);
  mockApi.api.checkout.hold.mutate.mockResolvedValue(held);
  mockNavigate.mockReset();
  onClose.mockReset();
  mockKey = 0;
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, meIn(CAIRO));
  jest.useFakeTimers({ advanceTimers: true, now: new Date(SATURDAY_NOW) });
});
afterEach(() => {
  jest.useRealTimers();
  cleanup();
  onlineManager.setOnline(true);
});

describe('the booking sheet as drawn (002:T235, st40, st41)', () => {
  it('draws the title, the package line without the city, and seven day tiles, Saturday first', async () => {
    await inBothDirections(sheetFor(programme), async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'student.booking.title'))).toBeTruthy();
      expect(said('rtl', 'student.booking.title')).toBe('اختر مواعيدك الأسبوعية');
      const line = said(direction, 'programme.student.booking.packageLine', {
        subject: said(direction, 'student.discovery.tabs.recitation'),
      });
      expect(screen.getByText(line)).toBeTruthy();
      // The student lives in the teacher's zone: no «بتوقيت القاهرة» (the notes item 32).
      expect(
        screen.queryByText(
          said(direction, 'student.booking.withCity', {
            line,
            city: cityOf(CAIRO, localeOf(direction)) ?? CAIRO,
          }),
        ),
      ).toBeNull();
      expect(screen.getByText(said(direction, 'student.booking.days'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.booking.oneADay'))).toBeTruthy();
      const group = screen.getByLabelText(said(direction, 'student.booking.daysGroup'));
      const tiles = within(group).getAllByRole('button');
      expect(tiles).toHaveLength(7);
      expect(tiles[0]?.props.accessibilityLabel).toBe(
        `${formatWeekday(6, localeOf(direction))} 12`,
      );
      // Saturday one dot, Tuesday two, Monday none and disabled.
      expect(within(tiles[0]!).getByTestId('day-tile-dot')).toBeTruthy();
      expect(within(tile(direction, 2)).getAllByTestId('day-tile-dot')).toHaveLength(2);
      expect(tile(direction, 1).props.accessibilityState).toMatchObject({ disabled: true });
    });
  });

  it('says «بتوقيت {city}» when the student lives in another zone', async () => {
    queries.setQueryData(ME_QUERY_KEY, meIn(RIYADH));
    await inBothDirections(sheetFor(programme), async (_rendered, direction) => {
      const line = said(direction, 'programme.student.booking.packageLine', {
        subject: said(direction, 'student.discovery.tabs.recitation'),
      });
      expect(
        await screen.findByText(
          said(direction, 'student.booking.withCity', {
            line,
            city: cityOf(CAIRO, localeOf(direction)) ?? CAIRO,
          }),
        ),
      ).toBeTruthy();
    });
  });

  it('opens a chosen day as its times with the first ticked, then two days in the summary', async () => {
    await inBothDirections(sheetFor(programme), async (_rendered, direction) => {
      await screen.findByLabelText(said(direction, 'student.booking.daysGroup'));
      // Saturday opens at first (question 3); pressed, it closes: the hint, no times, continue
      // disabled.
      await fireEvent.press(tile(direction, 6));
      expect(screen.getByText(said(direction, 'student.booking.pickDay'))).toBeTruthy();
      expect(screen.queryAllByRole('radio')).toHaveLength(0);
      expect(
        screen.getByRole('button', {
          name: said(direction, 'student.booking.continueToAssessment'),
        }).props.accessibilityState,
      ).toMatchObject({ disabled: true });
      await fireEvent.press(tile(direction, 6));
      expect(tile(direction, 6).props.accessibilityState).toMatchObject({ selected: true });
      // The tile and the open day's field both name it.
      expect(screen.getAllByText(formatWeekday(6, localeOf(direction)))).toHaveLength(2);
      expect(timeRow(direction, saturday).props.accessibilityState).toMatchObject({
        checked: true,
      });
      expect(screen.queryByText(said(direction, 'student.booking.pickDay'))).toBeNull();
      await fireEvent.press(tile(direction, 2));
      expect(timeRow(direction, tuesday).props.accessibilityState).toMatchObject({ checked: true });
      expect(timeRow(direction, tuesdayLate).props.accessibilityState).toMatchObject({
        checked: false,
      });
      await fireEvent.press(timeRow(direction, tuesdayLate));
      expect(timeRow(direction, tuesdayLate).props.accessibilityState).toMatchObject({
        checked: true,
      });
      expect(timeRow(direction, tuesday).props.accessibilityState).toMatchObject({
        checked: false,
      });
      const perWeek = said(direction, 'student.booking.summary.perWeek', { count: 2 });
      expect(
        screen.getByText(
          said(direction, 'student.booking.summary.assessment', {
            perWeek,
            date: formatWeekdayDate(saturday.firstSession.startsAt, CAIRO, localeOf(direction)),
            time: formatTime(saturday.firstSession.startsAt, CAIRO, localeOf(direction)),
          }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.booking.offerAfter', MALE))).toBeTruthy();
      // A chosen day pressed again closes it.
      await fireEvent.press(tile(direction, 6));
      expect(tile(direction, 6).props.accessibilityState).toMatchObject({ selected: false });
      expect(screen.getAllByText(formatWeekday(6, localeOf(direction)))).toHaveLength(1);
    });
  });

  it('holds the times ticked with the length the switch chose, and opens the checkout', async () => {
    await renderIn('rtl', sheetFor(programme)());
    await screen.findByLabelText(said('rtl', 'student.booking.daysGroup'));
    // Saturday, open at first, closed: Tuesday's later time alone.
    await fireEvent.press(tile('rtl', 6));
    await fireEvent.press(tile('rtl', 2));
    await fireEvent.press(timeRow('rtl', tuesdayLate));
    expect(screen.getByText(said('rtl', 'weeklyTimes.booking.preferredLength'))).toBeTruthy();
    expect(screen.getByText(said('rtl', 'student.booking.lengthHint', MALE))).toBeTruthy();
    for (const minutes of [30, 45, 60]) {
      expect(
        screen.getByRole('radio', {
          name: said('rtl', 'teacher.packages.editor.durationOption', { minutes }),
        }).props.accessibilityState,
      ).toMatchObject({ checked: false });
    }
    await fireEvent.press(
      screen.getByRole('radio', {
        name: said('rtl', 'teacher.packages.editor.durationOption', { minutes: 45 }),
      }),
    );
    await fireEvent.press(
      screen.getByRole('button', { name: said('rtl', 'student.booking.continueToAssessment') }),
    );
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenCalledWith({
      packageId: programme.packageId,
      slotIds: [tuesdayLate.slotId],
      preferences: { durationMinutes: 45 },
      idempotencyKey: expect.any(String),
    });
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(student)/checkout',
      params: { assessment: '1' },
    });
  });
});

describe('«احجز مجددًا: اختيار المواعيد» (002:T235, st43)', () => {
  // 006:T080 (SRS DEC-186).
  it('says with it that the fee of an earlier assessment comes off the package, in its own money', async () => {
    const carrying = { ...again, carriedFee: { currency: 'EGP' as const, amount_minor: 50_000 } };
    await inBothDirections(sheetFor(carrying), async (_rendered, direction) => {
      const amount = formatMoney(carrying.carriedFee, localeOf(direction));
      const line = await screen.findByText(
        said(direction, 'student.booking.againLineWithFee', { ...MALE, amount }),
      );
      expect(line).toBeTruthy();
    });
  });

  it('says no assessment, the length’s own hint and the line that nothing is paid before the offer', async () => {
    await inBothDirections(sheetFor(again), async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'programme.student.booking.againLine', {
            subject: said(direction, 'student.discovery.tabs.recitation'),
          }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.booking.againLine', MALE))).toBeTruthy();
      // Saturday is open at first (question 3).
      expect(
        screen.getByText(said(direction, 'student.booking.lengthHintAgain', MALE)),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.booking.againOffer', MALE))).toBeTruthy();
      expect(screen.queryByText(said(direction, 'student.booking.offerAfter', MALE))).toBeNull();
      expect(
        screen.getByRole('button', { name: said(direction, 'student.bookAgain.action') }),
      ).toBeTruthy();
    });
  });
});

// The DC-A integration (T235 with T236 and T237): the sheet's lines to the lanes' screens.
describe('the sheet’s lines to the other screens (002:T235, T236, T237)', () => {
  /** «{weekday} {time}» of a slot's first session in `zone`, as `CheckoutPrevious` writes them. */
  const weeklyOf = (slot: Slot, zone: string) =>
    said('rtl', 'student.checkout.weeklyTimeValue', {
      weekday: formatWeekday(weekdayIn(slot.firstSession.startsAt, zone), 'ar'),
      time: formatTime(slot.firstSession.startsAt, zone, 'ar'),
    });

  it('opens the first day that has times, Saturday first, with its first time ticked', async () => {
    await inBothDirections(sheetFor(programme), async (_rendered, direction) => {
      await screen.findByLabelText(said(direction, 'student.booking.daysGroup'));
      expect(tile(direction, 6).props.accessibilityState).toMatchObject({ selected: true });
      expect(timeRow(direction, saturday).props.accessibilityState).toMatchObject({
        checked: true,
      });
      expect(screen.queryByText(said(direction, 'student.booking.pickDay'))).toBeNull();
      const go = screen.getByRole('button', {
        name: said(direction, 'student.booking.continueToAssessment'),
      });
      expect(go.props.accessibilityState).toMatchObject({ disabled: false });
    });
  });

  it('with no time on Saturday, opens the next day that has one', async () => {
    mockApi.api.booking.slots.query.mockResolvedValue({
      ...answer,
      slots: [tuesday, tuesdayLate],
    });
    await renderIn('rtl', sheetFor(programme)());
    await screen.findByLabelText(said('rtl', 'student.booking.daysGroup'));
    expect(tile('rtl', 2).props.accessibilityState).toMatchObject({ selected: true });
    expect(timeRow('rtl', tuesday).props.accessibilityState).toMatchObject({ checked: true });
    expect(timeRow('rtl', tuesdayLate).props.accessibilityState).toMatchObject({ checked: false });
  });

  it('on PREVIOUS_CHECKOUT passes the times chosen, in the student’s zone, as `wanted`', async () => {
    queries.setQueryData(ME_QUERY_KEY, meIn(RIYADH));
    mockApi.api.checkout.hold.mutate.mockRejectedValue(apiError('PREVIOUS_CHECKOUT'));
    await renderIn('rtl', sheetFor(programme)());
    await screen.findByLabelText(said('rtl', 'student.booking.daysGroup'));
    await fireEvent.press(tile('rtl', 2));
    await fireEvent.press(
      screen.getByRole('button', { name: said('rtl', 'student.booking.continueToAssessment') }),
    );
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(student)/checkout/previous',
      params: {
        wanted: [weeklyOf(saturday, RIYADH), weeklyOf(tuesday, RIYADH)].join(
          said('rtl', 'student.checkout.timesJoin'),
        ),
      },
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('holds the times for the free assessment, then opens its confirm page; nothing booked yet', async () => {
    mockApi.api.booking.assessment.freeStatus.query.mockResolvedValue({
      state: 'available',
      remaining: 1,
      until: null,
    });
    await renderIn('rtl', sheetFor(programme)());
    await fireEvent.press(
      await screen.findByRole('button', { name: said('rtl', 'student.freeAssessment.bookFree') }),
    );
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenCalledWith({
      packageId: programme.packageId,
      slotIds: [saturday.slotId],
      idempotencyKey: expect.any(String),
    });
    expect(mockApi.api.booking.assessment.bookFree.mutate).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(student)/programme/free-confirm',
      params: { track: 'recitation' },
    });
    expect(onClose).toHaveBeenCalled();
  });
});

// The owner's yes of 2026-12-19 («موافق على الأربعة»): the strip from today for seven days, the dates in
// order; booked again, the offer's hours as the server answers them (st43).
describe('the strip from today, and the offer’s hours (002:T235)', () => {
  it('starts the strip today, seven days with their dates in order, and opens the first with times', async () => {
    // Tuesday 15 December 08:00 in Cairo.
    jest.setSystemTime(new Date('2026-12-15T06:00:00.000Z'));
    await inBothDirections(sheetFor(programme), async (_rendered, direction) => {
      const group = await screen.findByLabelText(said(direction, 'student.booking.daysGroup'));
      const labels = within(group)
        .getAllByRole('button')
        .map((one) => one.props.accessibilityLabel as string);
      expect(labels).toEqual(
        [2, 3, 4, 5, 6, 0, 1].map(
          (day, ahead) => `${formatWeekday(day, localeOf(direction))} ${String(15 + ahead)}`,
        ),
      );
      expect(tile(direction, 2).props.accessibilityState).toMatchObject({ selected: true });
      expect(timeRow(direction, tuesday).props.accessibilityState).toMatchObject({
        checked: true,
      });
    });
  });

  it('booked again: «… خلال {hours} ساعة» with the hours the server answers', async () => {
    mockApi.api.booking.slots.query.mockResolvedValue({ ...answer, offerHours: 36 });
    await inBothDirections(sheetFor(again), async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'student.booking.againOfferHours', { ...MALE, hours: 36 }),
        ),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'student.booking.againOffer', MALE))).toBeNull();
    });
    expect(said('rtl', 'student.booking.againOfferHours', { ...MALE, hours: 24 })).toBe(
      'تُحجز مواعيدك الآن، ويرسل لك الشيخ عرضه بعدد الحلقات وسعرها خلال \u206824\u2069 ساعة، ولا تدفع شيئًا قبله.',
    );
  });
});
