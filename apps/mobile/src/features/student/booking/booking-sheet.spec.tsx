// T044 (FR-350, FR-351, FR-386; screens.md §5 BookingSheet and SlotTaken): the booking sheet over the
// teacher's page, in both languages. It shows the package, then the slots of its length as
// `booking.slots` answers them, each as the teacher set it in the teacher's zone and, where the
// student lives in another zone, as it falls in the student's (ADR 0009 D5); the selected slot's first
// and last session dates; «متابعة إلى الدفع» disabled until a free slot is chosen, which places the
// hold keyed (FR-106) and goes to the checkout. `SLOT_TAKEN` keeps the sheet with the taken slot
// marked and disabled; `PREVIOUS_CHECKOUT` goes to `CheckoutPrevious`. Each case waits for the
// slots themselves before reading them (PR #120's pipeline).
// 006:T043 (B-MW lane f; SRS DEC-121; FR-766 to FR-770; owner-decisions §A 1 to 4, §E 30, §H 58):
// one to `maxWeeklyTimes` weekly times, never two on one day in the teacher's zone; continue waits
// for the count chosen; what is held and what is information only said plainly; the preferred
// length alone, optional; the hold sends `slotIds`; each `CONFLICT` cause in its words.
import type { BookingSlotsOutput, DiscoveryTeacherPackage, MeOutput } from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import {
  formatDate,
  formatTime,
  formatWallClock,
  formatWeekday,
  formatWeekdayDate,
  weekdayIn,
} from '../../../lib/formatters';
import {
  apiError,
  fakeApi,
  newBookingsOff,
  NEW_BOOKINGS_OFF,
} from '../../shared/__tests__/api-double';
import { CHECKOUT_CURRENT_QUERY_KEY } from '../checkout/keys';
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
jest.mock('expo-crypto', () => ({ randomUUID: () => `hold-key-${String(++mockKey)}` }));

type Direction = 'rtl' | 'ltr';

const TEACHER_ZONE = 'Africa/Cairo';
/** PR #181 r1 Minor 1: the days of the week as `dayOfWeek` numbers them (Sunday 0). */
const THURSDAY = 4;
const FRIDAY = 5;
const RIYADH = 'Asia/Riyadh';
const QURAN = {
  id: '0193a6f0-0000-7000-8000-0000000000a1',
  nameAr: 'حفظ القرآن',
  nameEn: 'Quran memorization',
};

const item: DiscoveryTeacherPackage = {
  packageId: '0193a6f0-0000-7000-8000-0000000000b1',
  subject: QURAN,
  track: 'recitation',
  sessionCount: 8,
  sessionDurationMinutes: 45,
  price_piasters: 120_000,
  perSession_piasters: 15_000,
};

/** Thursday 20:00 in Cairo (18:00 UTC in November): Thursday 21:00 in Riyadh. */
const thursday = {
  slotId: '0193a6f0-0000-7000-8000-0000000000e1',
  dayOfWeek: 4,
  startTimeLocal: '20:00',
  durationMinutes: 45,
  firstSession: { localDate: '2026-11-12', startsAt: '2026-11-12T18:00:00.000Z' },
  lastSession: { localDate: '2026-12-31', startsAt: '2026-12-31T18:00:00.000Z' },
} as const;
/** Saturday 23:30 in Cairo: past midnight in Riyadh, so a Sunday there. */
const saturday = {
  slotId: '0193a6f0-0000-7000-8000-0000000000e2',
  dayOfWeek: 6,
  startTimeLocal: '23:30',
  durationMinutes: 45,
  firstSession: { localDate: '2026-11-07', startsAt: '2026-11-07T21:30:00.000Z' },
  lastSession: { localDate: '2026-12-26', startsAt: '2026-12-26T21:30:00.000Z' },
} as const;

const answer: BookingSlotsOutput = { teacherTimezone: TEACHER_ZONE, slots: [thursday, saturday] };

const me = (timezone: string): MeOutput => ({
  userId: '0193a6f0-0000-7000-8000-000000000001',
  role: 'student',
  displayName: 'أمل حسن',
  email: 'amal@example.com',
  gender: 'female',
  dateOfBirth: '2004-03-12',
  preferredLanguage: 'ar',
  timezone,
  signInMethod: 'google',
  memberSince: '2026-02-02T09:00:00Z',
  accountStatus: 'active',
  landing: 'student_home',
});

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
/** 003:T137 Q2 (أ): the lines naming the teacher follow the student's gender, a woman here. */
const FEMALE = { gender: 'female' } as const;

type Slot = BookingSlotsOutput['slots'][number];

/** A slot as the teacher set it, in the teacher's zone: «الخميس · 8:00 م». */
const slotLabel = (direction: Direction, slot: Slot) =>
  said(direction, 'common.format.dateTime', {
    date: formatWeekday(slot.dayOfWeek, localeOf(direction)),
    time: formatWallClock(slot.startTimeLocal, localeOf(direction)),
  });

/** The slot's first session as it falls in `zone`, the student's. */
const inZone = (direction: Direction, slot: Slot, zone: string) =>
  said(direction, 'student.booking.inYourZone', {
    slot: said(direction, 'common.format.dateTime', {
      date: formatWeekday(weekdayIn(slot.firstSession.startsAt, zone), localeOf(direction)),
      time: formatTime(slot.firstSession.startsAt, zone, localeOf(direction)),
    }),
  });

const rangeOf = (direction: Direction, slot: Slot) =>
  said(direction, 'student.booking.range', {
    firstDate: formatDate(slot.firstSession.startsAt, TEACHER_ZONE, localeOf(direction)),
    time: formatTime(slot.firstSession.startsAt, TEACHER_ZONE, localeOf(direction)),
    lastDate: formatDate(slot.lastSession.startsAt, TEACHER_ZONE, localeOf(direction)),
  });

const continueButton = (direction: Direction = 'rtl') =>
  screen.getByRole('button', { name: said(direction, 'student.booking.continueToPayment') });
/** 002:T235: the programme's pay button, «متابعة إلى دفع التقييم». */
const assessmentButton = (direction: Direction = 'rtl') =>
  screen.getByRole('button', { name: said(direction, 'student.booking.continueToAssessment') });

/** A programme's time: «الخميس · 8:00 م · 45 دقيقة», what its row is read out as. */
const programmeLabel = (direction: Direction, slot: Slot) =>
  said(direction, 'programme.student.booking.slot', {
    slot: slotLabel(direction, slot),
    minutes: slot.durationMinutes,
  });
/** 002:T235: the sheet read, its day tiles drawn. */
const loaded = (direction: Direction = 'rtl') =>
  screen.findByLabelText(said(direction, 'student.booking.daysGroup'));
/** 002:T235: a day's tile, its name then its date. */
const tileOf = (direction: Direction, dayOfWeek: number) =>
  screen.getByRole('button', {
    name: new RegExp(`^${formatWeekday(dayOfWeek, localeOf(direction))} `),
  });
/** 002:T235: a time's radio row, read out with its day (and its length on a programme). */
const rowOf = (direction: Direction, slot: Slot, name = slotLabel(direction, slot)) =>
  screen.getByRole('radio', { name });
/** 002:T235: a time chosen as the sheet draws it: its day opened, then its row ticked. */
async function pick(direction: Direction, slot: Slot, name = slotLabel(direction, slot)) {
  await loaded(direction);
  const tile = tileOf(direction, slot.dayOfWeek);
  if (tile.props.accessibilityState?.selected !== true) await fireEvent.press(tile);
  const row = screen.queryByRole('radio', { name });
  if (row !== null && row.props.accessibilityState?.checked !== true) await fireEvent.press(row);
}

/** DC-A integration (question 3): a day open at first, closed with its time. */
async function unpick(direction: Direction, slot: Slot) {
  await loaded(direction);
  const tile = tileOf(direction, slot.dayOfWeek);
  if (tile.props.accessibilityState?.selected === true) await fireEvent.press(tile);
}

const onClose = jest.fn();
let queries: QueryClient;
const sheet = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <BookingSheet item={item} onClose={onClose} />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.api.booking.slots.query.mockResolvedValue(answer);
  mockApi.api.checkout.hold.mutate.mockResolvedValue({});
  mockNavigate.mockReset();
  onClose.mockReset();
  mockKey = 0;
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me(TEACHER_ZONE));
  // 002:T235: the strip starts today; a Saturday (7 November, Cairo), so it starts on Saturday.
  jest.useFakeTimers({ advanceTimers: true, now: new Date('2026-11-07T06:00:00.000Z') });
});
afterEach(() => {
  jest.useRealTimers();
  onlineManager.setOnline(true);
});

describe('BookingSheet (FR-350, FR-386)', () => {
  it("shows the package, then its slots in the teacher's zone, with continue disabled", async () => {
    await inBothDirections(sheet, async (_rendered, direction) => {
      expect(await loaded(direction)).toBeTruthy();
      // 002:T235: the days are tiles; a day's times show once it is opened, the first day with
      // times at first (the DC-A integration, question 3).
      expect(rowOf(direction, saturday)).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.booking.title'))).toBeTruthy();
      expect(
        screen.getByText(
          // The owner's six subject-name lines (a), 003:T135: the package by its track. 002:T235:
          // the student lives in the teacher's zone, so no «بتوقيت {city}» (the notes item 32).
          said(direction, 'student.booking.packageLine', {
            subject: said(direction, 'student.discovery.tabs.recitation'),
            sessions: item.sessionCount,
            minutes: item.sessionDurationMinutes,
          }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'common.track.recitation'))).toBeTruthy();
      // The student lives in the teacher's zone: one time each, no second line.
      expect(screen.queryByText(inZone(direction, saturday, TEACHER_ZONE))).toBeNull();
      // Its day closed, no time is chosen: continue disabled.
      await fireEvent.press(tileOf(direction, saturday.dayOfWeek));
      expect(continueButton(direction).props.accessibilityState).toMatchObject({ disabled: true });
    });
    expect(mockApi.api.booking.slots.query).toHaveBeenCalledWith({ packageId: item.packageId });
  });

  // PR #181 r1 Minor 1 (R-TIME-2): the strip steps calendar days, never 24 h; the night Cairo's
  // clocks go forward (Thursday 29 April 2027, at midnight), Friday stays the second tile.
  it('keeps every day of the week in the strip on the night the clocks go forward', async () => {
    jest.setSystemTime(new Date('2027-04-29T21:30:00.000Z'));
    await inBothDirections(sheet, async (_rendered, direction) => {
      expect(await loaded(direction)).toBeTruthy();
      expect(tileOf(direction, FRIDAY)).toBeTruthy();
      // Seven days from Thursday: one Thursday, not a second one in place of the lost Friday.
      expect(tileOf(direction, THURSDAY)).toBeTruthy();
    });
  });

  // R3 integration, the owner's six subject-name lines (a) (003:T135, FR-358 as amended).
  it('names an ijazah-track package «إجازة برواية …» by its riwaya, never its subject', async () => {
    const hafs = {
      id: '0193a6f0-0000-7000-8000-0000000000f1',
      nameAr: 'حفص عن عاصم',
      nameEn: 'Hafs from Asim',
    };
    const named: DiscoveryTeacherPackage = {
      ...item,
      track: 'ijazah_track',
      ijazah: { credentialId: '0193a6f0-0000-7000-8000-0000000000c7', riwaya: hafs },
    };
    await inBothDirections(
      () => (
        <QueryClientProvider client={queries}>
          <BookingSheet item={named} onClose={onClose} />
        </QueryClientProvider>
      ),
      async (_rendered, direction) => {
        expect(await loaded(direction)).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'student.booking.packageLine', {
              subject: said(direction, 'common.format.ijazahIn', {
                riwaya: direction === 'rtl' ? hafs.nameAr : hafs.nameEn,
              }),
              sessions: item.sessionCount,
              minutes: item.sessionDurationMinutes,
            }),
          ),
        ).toBeTruthy();
      },
    );
  });

  it("adds each slot as it falls in the student's own zone when it is another (ADR 0009 D5)", async () => {
    queries.setQueryData(ME_QUERY_KEY, me(RIYADH));
    await inBothDirections(sheet, async (_rendered, direction) => {
      // 002:T235: «بتوقيت {city}» on the package line, the student living in another zone.
      expect(
        await screen.findByText(
          said(direction, 'student.booking.withCity', {
            line: said(direction, 'student.booking.packageLine', {
              subject: said(direction, 'student.discovery.tabs.recitation'),
              sessions: item.sessionCount,
              minutes: item.sessionDurationMinutes,
            }),
            city: cityOf(TEACHER_ZONE, localeOf(direction)) ?? TEACHER_ZONE,
          }),
        ),
      ).toBeTruthy();
      await fireEvent.press(tileOf(direction, thursday.dayOfWeek));
      expect(screen.getByText(inZone(direction, thursday, RIYADH))).toBeTruthy();
      await fireEvent.press(tileOf(direction, saturday.dayOfWeek));
      // 23:30 in Cairo is past midnight in Riyadh: the day the student sees is Sunday.
      const sunday = inZone(direction, saturday, RIYADH);
      expect(sunday).toContain(formatWeekday(0, localeOf(direction)));
      expect(screen.getByText(sunday)).toBeTruthy();
    });
  });

  // 003:T136 part (32) (FR-393 as amended; notes item 32): the student's line under a slot follows
  // ZoneLines' rule (`zonesShown`): only when the student's zone gives another local time at the
  // slot's first session. Cairo and Riyadh in July (Egypt's summer time, both UTC+3): none; in
  // December (Cairo UTC+2, Riyadh UTC+3): the line.
  describe('the student’s zone line by the local time (003:T136 (32))', () => {
    /** Thursday 20:00 in Cairo, first in July (17:00Z, UTC+3): 20:00 in Riyadh too. */
    const julyThursday = {
      slotId: '0193a6f0-0000-7000-8000-0000000000e7',
      dayOfWeek: 4,
      startTimeLocal: '20:00',
      durationMinutes: 45,
      firstSession: { localDate: '2026-07-16', startsAt: '2026-07-16T17:00:00.000Z' },
      lastSession: { localDate: '2026-09-03', startsAt: '2026-09-03T17:00:00.000Z' },
    } as const;
    /** Saturday 18:00 in Cairo, first in December (16:00Z, UTC+2): 19:00 in Riyadh (UTC+3). */
    const decemberSaturday = {
      slotId: '0193a6f0-0000-7000-8000-0000000000e8',
      dayOfWeek: 6,
      startTimeLocal: '18:00',
      durationMinutes: 45,
      firstSession: { localDate: '2026-12-19', startsAt: '2026-12-19T16:00:00.000Z' },
      lastSession: { localDate: '2027-02-06', startsAt: '2027-02-06T16:00:00.000Z' },
    } as const;

    beforeEach(() => {
      mockApi.api.booking.slots.query.mockResolvedValue({
        teacherTimezone: TEACHER_ZONE,
        slots: [julyThursday, decemberSaturday],
      });
      queries.setQueryData(ME_QUERY_KEY, me(RIYADH));
    });

    it('draws no second line for a Riyadh student when July gives Cairo the same time', async () => {
      await inBothDirections(sheet, async (_rendered, direction) => {
        expect(await loaded(direction)).toBeTruthy();
        await fireEvent.press(tileOf(direction, julyThursday.dayOfWeek));
        expect(rowOf(direction, julyThursday)).toBeTruthy();
        expect(screen.queryByText(inZone(direction, julyThursday, RIYADH))).toBeNull();
      });
    });

    it('draws the second line for a Riyadh student when December gives another time', async () => {
      await inBothDirections(sheet, async (_rendered, direction) => {
        expect(await loaded(direction)).toBeTruthy();
        // Saturday, the first day with times, is open at first.
        expect(screen.getByText(inZone(direction, decemberSaturday, RIYADH))).toBeTruthy();
      });
    });
  });

  it('shows the chosen slot’s first and last session dates and enables continue', async () => {
    await inBothDirections(sheet, async (_rendered, direction) => {
      await pick(direction, thursday);
      expect(screen.getByText(rangeOf(direction, thursday))).toBeTruthy();
      expect(continueButton(direction).props.accessibilityState).toMatchObject({ disabled: false });
      await pick(direction, saturday);
      expect(screen.getByText(rangeOf(direction, saturday))).toBeTruthy();
      expect(screen.queryByText(rangeOf(direction, thursday))).toBeNull();
    });
  });

  it('places the hold keyed, closes the sheet and goes to the checkout (FR-351)', async () => {
    await renderIn('rtl', sheet());
    await pick('rtl', thursday);
    await fireEvent.press(continueButton());
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenCalledWith({
      packageId: item.packageId,
      slotIds: [thursday.slotId],
      idempotencyKey: expect.stringMatching(/^hold-key-/),
    });
    expect(onClose).toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith('/(student)/checkout');
  });

  it('sends the same key again after a failure, and a new one for another slot', async () => {
    mockApi.api.checkout.hold.mutate.mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', sheet());
    await pick('rtl', thursday);
    await fireEvent.press(continueButton());
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    await fireEvent.press(continueButton());
    await pick('rtl', saturday);
    await fireEvent.press(continueButton());
    const keys = mockApi.api.checkout.hold.mutate.mock.calls.map(
      ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
    );
    // The first day's time, ticked at first, drew a key of its own (question 3).
    expect(keys).toEqual(['hold-key-2', 'hold-key-2', 'hold-key-3']);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('on SLOT_TAKEN says so, marks the slot booked and disabled, and waits for another', async () => {
    mockApi.api.checkout.hold.mutate.mockRejectedValueOnce(apiError('SLOT_TAKEN'));
    await inBothDirections(sheet, async (_rendered, direction) => {
      await pick(direction, thursday);
      await fireEvent.press(continueButton(direction));
      const label = slotLabel(direction, thursday);
      expect(
        await screen.findByText(said(direction, 'student.booking.slotTaken', { slot: label })),
      ).toBeTruthy();
      const taken = screen.getByRole('radio', {
        name: said(direction, 'student.booking.slotBooked', { slot: label }),
      });
      expect(taken.props.accessibilityState).toMatchObject({ disabled: true });
      expect(screen.queryByText(rangeOf(direction, thursday))).toBeNull();
      expect(continueButton(direction).props.accessibilityState).toMatchObject({ disabled: true });
      await pick(direction, saturday);
      expect(continueButton(direction).props.accessibilityState).toMatchObject({ disabled: false });
      mockApi.api.checkout.hold.mutate.mockRejectedValueOnce(apiError('SLOT_TAKEN'));
    });
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('on PREVIOUS_CHECKOUT closes the sheet and goes to the unfinished payment (FR-BOOK-12)', async () => {
    mockApi.api.checkout.hold.mutate.mockRejectedValue(apiError('PREVIOUS_CHECKOUT'));
    await renderIn('rtl', sheet());
    await pick('rtl', saturday);
    await fireEvent.press(continueButton());
    // DC-A integration (002:T236): the time chosen, as `CheckoutPrevious`'s lede writes it.
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(student)/checkout/previous',
      params: {
        wanted: ar('student.checkout.weeklyTimeValue', {
          weekday: formatWeekday(weekdayIn(saturday.firstSession.startsAt, TEACHER_ZONE), 'ar'),
          time: formatTime(saturday.firstSession.startsAt, TEACHER_ZONE, 'ar'),
        }),
      },
    });
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByText(ar('common.state.actionError'))).toBeNull();
  });

  // PR #121's review, round 1 (the note under T045): the checkout's cached `checkout.current` is
  // marked stale, so the screen the sheet leads to reads it again.
  it.each([
    ['a hold placed', undefined],
    ['a hold refused PREVIOUS_CHECKOUT', 'PREVIOUS_CHECKOUT'],
  ] as const)('marks the checkout’s cached summary stale after %s', async (_case, refusal) => {
    if (refusal !== undefined) {
      mockApi.api.checkout.hold.mutate.mockRejectedValue(apiError(refusal));
    }
    queries.setQueryData(CHECKOUT_CURRENT_QUERY_KEY, { hold: undefined });
    await renderIn('rtl', sheet());
    await pick('rtl', saturday);
    await fireEvent.press(continueButton());
    expect(onClose).toHaveBeenCalled();
    expect(queries.getQueryState(CHECKOUT_CURRENT_QUERY_KEY)?.isInvalidated).toBe(true);
  });

  it('with no free slot of the package’s length, says so and offers another package', async () => {
    mockApi.api.booking.slots.query.mockResolvedValue({ teacherTimezone: TEACHER_ZONE, slots: [] });
    await inBothDirections(sheet, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'student.booking.noSlots.title')),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.booking.noSlots.text'))).toBeTruthy();
      expect(
        screen.queryByRole('button', {
          name: said(direction, 'student.booking.continueToPayment'),
        }),
      ).toBeNull();
    });
    await renderIn('rtl', sheet());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('student.booking.noSlots.action') }),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('says so and reads again on retry when the slots cannot be read', async () => {
    mockApi.api.booking.slots.query.mockRejectedValueOnce(apiError('INTERNAL'));
    await renderIn('rtl', sheet());
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.retry') }));
    expect(await loaded('rtl')).toBeTruthy();
    expect(mockApi.api.booking.slots.query).toHaveBeenCalledTimes(2);
  });

  it('closes from its close button', async () => {
    await renderIn('rtl', sheet());
    expect(await loaded('rtl')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: ar('common.a11y.close') }));
    expect(onClose).toHaveBeenCalled();
  });
});

// 006:T043 (B-MW lane f; SRS DEC-121; FR-766 to FR-770; owner-decisions §A 1 to 4, §E 30, §H 58).
describe('BookingSheet, several weekly times (006:T043)', () => {
  /** Thursday 21:30 in Cairo: a second time on Thursday, the teacher's day. */
  const thursdayLate = {
    slotId: '0193a6f0-0000-7000-8000-0000000000e3',
    dayOfWeek: 4,
    startTimeLocal: '21:30',
    durationMinutes: 45,
    firstSession: { localDate: '2026-11-12', startsAt: '2026-11-12T19:30:00.000Z' },
    lastSession: { localDate: '2026-12-31', startsAt: '2026-12-31T19:30:00.000Z' },
  } as const;
  const several: BookingSlotsOutput = {
    teacherTimezone: TEACHER_ZONE,
    slots: [thursday, thursdayLate, saturday],
    maxWeeklyTimes: 3,
  };
  const programmeItem: DiscoveryTeacherPackage = {
    packageId: '0193a6f0-0000-7000-8000-0000000000b9',
    subject: QURAN,
    track: 'recitation',
    isProgramme: true,
    prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 },
    priceRange: { lowest_piasters: 15_000, highest_piasters: 25_000 },
    assessmentPrice_piasters: 30_000,
  };
  const programmeSheet = (): ReactElement => (
    <QueryClientProvider client={queries}>
      <BookingSheet item={programmeItem} onClose={onClose} />
    </QueryClientProvider>
  );
  beforeEach(() => {
    mockApi.api.booking.slots.query.mockResolvedValue(several);
  });

  // 003:T141 (rule d: the count's control is gone; the days chosen are the count): one to
  // `maxWeeklyTimes` days, a time each; continue opens with the first.
  it('takes one time a day up to maxWeeklyTimes, and continue opens with the first', async () => {
    await inBothDirections(sheet, async (_rendered, direction) => {
      expect(await loaded(direction)).toBeTruthy();
      expect(screen.queryByText(said(direction, 'weeklyTimes.booking.count'))).toBeNull();
      await unpick(direction, saturday);
      expect(continueButton(direction).props.accessibilityState).toMatchObject({ disabled: true });
      await pick(direction, thursday);
      expect(continueButton(direction).props.accessibilityState).toMatchObject({ disabled: false });
      await pick(direction, saturday);
      expect(continueButton(direction).props.accessibilityState).toMatchObject({ disabled: false });
    });
    await renderIn('rtl', sheet());
    await loaded('rtl');
    await pick('rtl', saturday);
    await pick('rtl', thursday);
    await fireEvent.press(continueButton());
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenLastCalledWith({
      packageId: item.packageId,
      slotIds: [saturday.slotId, thursday.slotId],
      idempotencyKey: expect.any(String),
    });
  });

  // 002:T235: one time a day, the day's times a radio list: a second time on a day already chosen
  // (the teacher's zone, §A 4) takes the first one's place, with no refusal to say.
  it("keeps one time a day, read in the teacher's zone: a second one replaces the first (§A 4)", async () => {
    await inBothDirections(sheet, async (_rendered, direction) => {
      await loaded(direction);
      await pick(direction, thursday);
      await pick(direction, thursdayLate);
      expect(screen.queryByText(said(direction, 'weeklyTimes.booking.sameDay'))).toBeNull();
      const late = screen.getByRole('radio', { name: slotLabel(direction, thursdayLate) });
      expect(late.props.accessibilityState).toMatchObject({ checked: true });
      const first = screen.getByRole('radio', { name: slotLabel(direction, thursday) });
      expect(first.props.accessibilityState).toMatchObject({ checked: false });
    });
    await renderIn('rtl', sheet());
    await unpick('rtl', saturday);
    await pick('rtl', thursday);
    await pick('rtl', thursdayLate);
    await fireEvent.press(continueButton());
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenLastCalledWith(
      expect.objectContaining({ slotIds: [thursdayLate.slotId] }),
    );
  });

  it('shows no count with maxWeeklyTimes absent or one, and one press replaces the time', async () => {
    mockApi.api.booking.slots.query.mockResolvedValue({ ...several, maxWeeklyTimes: 1 });
    await renderIn('rtl', sheet());
    await pick('rtl', thursday);
    await pick('rtl', thursdayLate);
    expect(screen.queryByText(ar('weeklyTimes.booking.count'))).toBeNull();
    expect(screen.queryByText(ar('weeklyTimes.booking.sameDay'))).toBeNull();
    await fireEvent.press(continueButton());
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenLastCalledWith(
      expect.objectContaining({ slotIds: [thursdayLate.slotId] }),
    );
  });

  // Q-f5 (owner-decisions §H 63: off = hidden): `platform.publicConfig.weeklyTimes.multiple` off, the
  // sheet asks for one time whatever `maxWeeklyTimes` says; the server refuses more as well.
  it('the multiple-times switch off: no count, one time', async () => {
    const base = mockApi.value.client.publicConfig.getMockImplementation();
    mockApi.value.client.publicConfig.mockImplementation(async () => ({
      ...(await base!()),
      weeklyTimes: { multiple: false, add: true, swap: true, remove: true },
    }));
    await renderIn('rtl', sheet());
    await pick('rtl', thursday);
    await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(ar('weeklyTimes.booking.count'))).toBeNull());
    await fireEvent.press(continueButton());
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenLastCalledWith(
      expect.objectContaining({ slotIds: [thursday.slotId] }),
    );
  });

  // 002:T250 (SRS DEC-165): the switch of every new booking.
  it('new bookings off: the line in place of the button, nothing sent', async () => {
    newBookingsOff(mockApi);
    await inBothDirections(sheet, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'student.booking.newBookings.off')),
      ).toBeTruthy();
      expect(
        screen.queryByRole('button', {
          name: said(direction, 'student.booking.continueToPayment'),
        }),
      ).toBeNull();
    });
    expect(mockApi.api.checkout.hold.mutate).not.toHaveBeenCalled();
  });

  it('new bookings turned off while the student books: said in its words, then the line in place of the button', async () => {
    mockApi.api.checkout.hold.mutate.mockRejectedValue(apiError('CONFLICT', NEW_BOOKINGS_OFF));
    await renderIn('rtl', sheet());
    await pick('rtl', thursday);
    newBookingsOff(mockApi);
    await fireEvent.press(continueButton());
    expect(await screen.findByText(ar('student.booking.newBookings.turnedOff'))).toBeTruthy();
    expect(await screen.findByText(ar('student.booking.newBookings.off'))).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says what is held and what is information, and sends the preferred length alone (§A 3, §H 58)', async () => {
    await inBothDirections(programmeSheet, async (_rendered, direction) => {
      await pick(direction, thursday, programmeLabel(direction, thursday));
      // 002:T235: the times «ويُحجز لك», the length «معلومة للشيخ» (the frames' words).
      expect(screen.getByText(said(direction, 'student.booking.oneADay'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.booking.lengthHint', FEMALE))).toBeTruthy();
      expect(screen.getByText(said(direction, 'weeklyTimes.booking.preferredLength'))).toBeTruthy();
    });
    await renderIn('rtl', programmeSheet());
    await unpick('rtl', saturday);
    await pick('rtl', thursday, programmeLabel('rtl', thursday));
    await fireEvent.press(
      screen.getByRole('radio', {
        name: ar('teacher.packages.editor.durationOption', { minutes: 45 }),
      }),
    );
    await fireEvent.press(assessmentButton());
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        slotIds: [thursday.slotId],
        preferences: { durationMinutes: 45 },
      }),
    );
  });

  it('sends no preferences when no length is chosen', async () => {
    await renderIn('rtl', programmeSheet());
    await pick('rtl', thursday, programmeLabel('rtl', thursday));
    await fireEvent.press(assessmentButton());
    const [input] = mockApi.api.checkout.hold.mutate.mock.calls.at(-1) ?? [];
    expect(input).not.toHaveProperty('preferences');
  });

  it('puts the assessment on the earliest chosen time (FR-770)', async () => {
    await renderIn('rtl', programmeSheet());
    await loaded('rtl');
    await pick('rtl', thursday, programmeLabel('rtl', thursday));
    await pick('rtl', saturday, programmeLabel('rtl', saturday));
    // 003:T141 (rule d): the assessment's day and time are the fixed summary's (50ب9).
    expect(
      screen.getByText(
        ar('student.booking.summary.assessment', {
          perWeek: ar('student.booking.summary.perWeek', { count: 2 }),
          date: formatWeekdayDate(saturday.firstSession.startsAt, TEACHER_ZONE, 'ar'),
          time: formatTime(saturday.firstSession.startsAt, TEACHER_ZONE, 'ar'),
        }),
      ),
    ).toBeTruthy();
  });

  it.each([
    ['weekly_times_same_day', 'weeklyTimes.booking.sameDay'],
    ['weekly_times_above_cap', 'weeklyTimes.booking.aboveCap'],
    ['weekly_times_disabled', 'weeklyTimes.booking.disabled'],
    ['weekly_times_mixed_zones', 'weeklyTimes.booking.mixedZones'],
  ] as const)('says the refusal %s in its words, the sheet open', async (cause, key) => {
    mockApi.api.checkout.hold.mutate.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'cause', code: cause }]),
    );
    await renderIn('rtl', sheet());
    await loaded('rtl');
    await pick('rtl', thursday);
    await pick('rtl', saturday);
    await fireEvent.press(continueButton());
    expect(await screen.findByText(ar(key))).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('on SLOT_TAKEN marks the slot the server names, keeping the others chosen', async () => {
    mockApi.api.checkout.hold.mutate.mockRejectedValue(
      apiError('SLOT_TAKEN', [{ path: 'slotId', code: saturday.slotId }]),
    );
    await renderIn('rtl', sheet());
    await loaded('rtl');
    await pick('rtl', thursday);
    await pick('rtl', saturday);
    await fireEvent.press(continueButton());
    const label = slotLabel('rtl', saturday);
    expect(await screen.findByText(ar('student.booking.slotTaken', { slot: label }))).toBeTruthy();
    expect(
      screen.getByRole('radio', { name: ar('student.booking.slotBooked', { slot: label }) }).props
        .accessibilityState,
    ).toMatchObject({ disabled: true });
    expect(
      screen.getByRole('radio', { name: slotLabel('rtl', thursday) }).props.accessibilityState,
    ).toMatchObject({ checked: true });
    // 003:T141 (rule d): the days chosen are the count, so the time kept may continue alone.
    expect(continueButton().props.accessibilityState).toMatchObject({ disabled: false });
  });
});

// 003:T141 (SRS DEC-134's display rules, no rule change; the notes items 24, 25, 50ب9; 006:T043's
// sheet): the sheet by days, one card a day with its times, one time a day; what is held and what is
// the preference drawn apart; the title, a one-line summary and the button fixed at 92 % of the
// screen, the rest scrolling; the offer's line under the length; on «احجز مجددًا» its one line in
// the scroll; and the checkout opened as a paid assessment's on that path only.
describe('BookingSheet by days (003:T141)', () => {
  const thursdayLate = {
    slotId: '0193a6f0-0000-7000-8000-0000000000e3',
    dayOfWeek: 4,
    startTimeLocal: '21:30',
    durationMinutes: 45,
    firstSession: { localDate: '2026-11-12', startsAt: '2026-11-12T19:30:00.000Z' },
    lastSession: { localDate: '2026-12-31', startsAt: '2026-12-31T19:30:00.000Z' },
  } as const;
  /** Monday 10:00 in Cairo, a third day. */
  const monday = {
    slotId: '0193a6f0-0000-7000-8000-0000000000e4',
    dayOfWeek: 1,
    startTimeLocal: '10:00',
    durationMinutes: 45,
    firstSession: { localDate: '2026-11-09', startsAt: '2026-11-09T08:00:00.000Z' },
    lastSession: { localDate: '2026-12-28', startsAt: '2026-12-28T08:00:00.000Z' },
  } as const;
  const days: BookingSlotsOutput = {
    teacherTimezone: TEACHER_ZONE,
    slots: [thursday, thursdayLate, saturday, monday],
    maxWeeklyTimes: 2,
  };
  const programmeItem: DiscoveryTeacherPackage = {
    packageId: '0193a6f0-0000-7000-8000-0000000000b9',
    subject: QURAN,
    track: 'recitation',
    isProgramme: true,
    prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 },
    priceRange: { lowest_piasters: 15_000, highest_piasters: 25_000 },
    assessmentPrice_piasters: 30_000,
  };
  const againItem: DiscoveryTeacherPackage = { ...programmeItem, bookAgainOpen: true };
  const sheetOf = (of: DiscoveryTeacherPackage) => (): ReactElement => (
    <QueryClientProvider client={queries}>
      <BookingSheet item={of} onClose={onClose} />
    </QueryClientProvider>
  );
  /** A programme's time: «الخميس · 8:00 م · 45 دقيقة». */
  const timeOf = (direction: Direction, slot: Slot) =>
    said(direction, 'programme.student.booking.slot', {
      slot: slotLabel(direction, slot),
      minutes: slot.durationMinutes,
    });
  const perWeek = (direction: Direction, count: number) =>
    said(direction, 'student.booking.summary.perWeek', { count });
  const assessmentSummary = (direction: Direction, count: number, slot: Slot) =>
    said(direction, 'student.booking.summary.assessment', {
      perWeek: perWeek(direction, count),
      date: formatWeekdayDate(slot.firstSession.startsAt, TEACHER_ZONE, localeOf(direction)),
      time: formatTime(slot.firstSession.startsAt, TEACHER_ZONE, localeOf(direction)),
    });

  beforeEach(() => {
    mockApi.api.booking.slots.query.mockResolvedValue(days);
  });

  // 002:T235: the day's times a radio list, one a day: the second takes the first's place.
  it('keeps one time a day with no count to choose first: a second replaces the first', async () => {
    await inBothDirections(sheet, async (_rendered, direction) => {
      await pick(direction, thursday);
      await pick(direction, thursdayLate);
      expect(screen.queryByText(said(direction, 'weeklyTimes.booking.sameDay'))).toBeNull();
      expect(
        screen.getByRole('radio', { name: slotLabel(direction, thursday) }).props
          .accessibilityState,
      ).toMatchObject({ checked: false });
      expect(
        screen.getByRole('radio', { name: slotLabel(direction, thursdayLate) }).props
          .accessibilityState,
      ).toMatchObject({ checked: true });
    });
  });

  it('takes no more days than maxWeeklyTimes', async () => {
    await renderIn('rtl', sheet());
    await unpick('rtl', saturday);
    await pick('rtl', thursday);
    await pick('rtl', saturday);
    await pick('rtl', monday);
    // 002:T235: the third day's tile does not open.
    expect(tileOf('rtl', monday.dayOfWeek).props.accessibilityState).toMatchObject({
      selected: false,
    });
    expect(screen.queryByRole('radio', { name: slotLabel('rtl', monday) })).toBeNull();
    await fireEvent.press(continueButton());
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenLastCalledWith(
      expect.objectContaining({ slotIds: [thursday.slotId, saturday.slotId] }),
    );
  });

  it('says the times chosen in one line: how many a week and the assessment’s day and time', async () => {
    await inBothDirections(sheetOf(programmeItem), async (_rendered, direction) => {
      await unpick(direction, saturday);
      await pick(direction, thursday, timeOf(direction, thursday));
      expect(screen.getByText(assessmentSummary(direction, 1, thursday))).toBeTruthy();
      await pick(direction, saturday, timeOf(direction, saturday));
      // Saturday the 7th comes before Thursday the 12th: the assessment is the earliest (FR-770).
      expect(screen.getByText(assessmentSummary(direction, 2, saturday))).toBeTruthy();
      expect(screen.queryByText(assessmentSummary(direction, 1, thursday))).toBeNull();
    });
  });

  it('says how many a week on a package, and no summary before a time is chosen', async () => {
    await inBothDirections(sheet, async (_rendered, direction) => {
      expect(await loaded(direction)).toBeTruthy();
      await unpick(direction, saturday);
      expect(screen.queryByText(perWeek(direction, 1))).toBeNull();
      await pick(direction, thursday);
      await pick(direction, monday);
      expect(screen.getByText(perWeek(direction, 2))).toBeTruthy();
    });
  });

  it('on «احجز مجددًا»: nothing to pay now in the summary, and its one line in the scroll', async () => {
    await inBothDirections(sheetOf(againItem), async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'student.booking.againLine', FEMALE)),
      ).toBeTruthy();
      await unpick(direction, saturday);
      await pick(direction, thursday, timeOf(direction, thursday));
      expect(
        screen.getByText(
          said(direction, 'student.booking.summary.noPayment', {
            perWeek: perWeek(direction, 1),
          }),
        ),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'student.booking.offerAfter', FEMALE))).toBeNull();
    });
  });

  it('draws the held times and the preferred length apart, the offer’s line under the length', async () => {
    await inBothDirections(sheetOf(programmeItem), async (_rendered, direction) => {
      await pick(direction, thursday, timeOf(direction, thursday));
      const held = screen.getByTestId('booking-held');
      const preference = screen.getByTestId('booking-preference');
      // 002:T235: the times «ويُحجز لك» in the days' part, the length «معلومة للشيخ» in its own.
      expect(within(held).getByText(said(direction, 'student.booking.oneADay'))).toBeTruthy();
      expect(within(held).getByRole('radio', { name: timeOf(direction, thursday) })).toBeTruthy();
      expect(
        within(held).queryByText(said(direction, 'weeklyTimes.booking.preferredLength')),
      ).toBeNull();
      expect(
        within(preference).getByText(said(direction, 'weeklyTimes.booking.preferredLength')),
      ).toBeTruthy();
      expect(
        within(preference).getByText(said(direction, 'student.booking.lengthHint', FEMALE)),
      ).toBeTruthy();
      expect(within(preference).queryByText(said(direction, 'student.booking.oneADay'))).toBeNull();
      expect(
        within(preference).getByText(said(direction, 'student.booking.offerAfter', FEMALE)),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'student.booking.againLine', FEMALE))).toBeNull();
    });
  });

  // 003:T137 Q2 (أ): «المعلمة» for a female student, «الشيخ» for a male one, on both lines.
  it('names the teacher by the student’s gender: «المعلمة» for her, «الشيخ» for him', async () => {
    await renderIn('rtl', sheetOf(programmeItem)());
    await pick('rtl', thursday, timeOf('rtl', thursday));
    const forHer = ar('student.booking.offerAfter', { gender: 'female' });
    expect(forHer).toContain('المعلمة');
    expect(screen.getByText(forHer)).toBeTruthy();
    await cleanup();
    await renderIn('rtl', sheetOf(againItem)());
    const againForHer = ar('student.booking.againLine', { gender: 'female' });
    expect(againForHer).toContain('المعلمة');
    // PR #174 r1 C3: her verbs too («درستِ… لا تحتاجين»), which the owner was told the line carries.
    expect(againForHer).toContain('درستِ مع المعلمة في هذا المسار، فلا تحتاجين');
    expect(await screen.findByText(againForHer)).toBeTruthy();
    await cleanup();
    queries.setQueryData(ME_QUERY_KEY, { ...me(TEACHER_ZONE), gender: 'male' });
    await renderIn('rtl', sheetOf(programmeItem)());
    await pick('rtl', thursday, timeOf('rtl', thursday));
    const forHim = ar('student.booking.offerAfter', { gender: 'male' });
    expect(forHim).toContain('الشيخ');
    expect(screen.getByText(forHim)).toBeTruthy();
    await cleanup();
    await renderIn('rtl', sheetOf(againItem)());
    const againForHim = ar('student.booking.againLine', { gender: 'male' });
    expect(againForHim).toContain('الشيخ');
    expect(await screen.findByText(againForHim)).toBeTruthy();
  });

  it('opens the checkout as the paid assessment’s on a programme package', async () => {
    await renderIn('rtl', sheetOf(programmeItem)());
    await pick('rtl', thursday, timeOf('rtl', thursday));
    await fireEvent.press(assessmentButton());
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(student)/checkout',
      params: { assessment: '1' },
    });
  });
});
