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
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import {
  formatDate,
  formatNumber,
  formatTime,
  formatWallClock,
  formatWeekday,
  weekdayIn,
} from '../../../lib/formatters';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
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
});
afterEach(() => onlineManager.setOnline(true));

describe('BookingSheet (FR-350, FR-386)', () => {
  it("shows the package, then its slots in the teacher's zone, with continue disabled", async () => {
    await inBothDirections(sheet, async (_rendered, direction) => {
      expect(await screen.findByText(slotLabel(direction, thursday))).toBeTruthy();
      expect(screen.getByText(slotLabel(direction, saturday))).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.booking.title'))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'student.booking.packageLine', {
            subject: direction === 'rtl' ? QURAN.nameAr : QURAN.nameEn,
            sessions: item.sessionCount,
            minutes: item.sessionDurationMinutes,
            city: cityOf(TEACHER_ZONE, localeOf(direction)) ?? TEACHER_ZONE,
          }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'common.track.recitation'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.booking.availableSlots'))).toBeTruthy();
      // The student lives in the teacher's zone: one time each, no second line.
      expect(screen.queryByText(inZone(direction, thursday, TEACHER_ZONE))).toBeNull();
      expect(continueButton(direction).props.accessibilityState).toMatchObject({ disabled: true });
    });
    expect(mockApi.api.booking.slots.query).toHaveBeenCalledWith({ packageId: item.packageId });
  });

  it("adds each slot as it falls in the student's own zone when it is another (ADR 0009 D5)", async () => {
    queries.setQueryData(ME_QUERY_KEY, me(RIYADH));
    await inBothDirections(sheet, async (_rendered, direction) => {
      expect(await screen.findByText(slotLabel(direction, thursday))).toBeTruthy();
      expect(screen.getByText(inZone(direction, thursday, RIYADH))).toBeTruthy();
      // 23:30 in Cairo is past midnight in Riyadh: the day the student sees is Sunday.
      const sunday = inZone(direction, saturday, RIYADH);
      expect(sunday).toContain(formatWeekday(0, localeOf(direction)));
      expect(screen.getByText(sunday)).toBeTruthy();
    });
  });

  it('shows the chosen slot’s first and last session dates and enables continue', async () => {
    await inBothDirections(sheet, async (_rendered, direction) => {
      await fireEvent.press(await screen.findByText(slotLabel(direction, thursday)));
      expect(screen.getByText(rangeOf(direction, thursday))).toBeTruthy();
      expect(continueButton(direction).props.accessibilityState).toMatchObject({ disabled: false });
      await fireEvent.press(screen.getByText(slotLabel(direction, saturday)));
      expect(screen.getByText(rangeOf(direction, saturday))).toBeTruthy();
      expect(screen.queryByText(rangeOf(direction, thursday))).toBeNull();
    });
  });

  it('places the hold keyed, closes the sheet and goes to the checkout (FR-351)', async () => {
    await renderIn('rtl', sheet());
    await fireEvent.press(await screen.findByText(slotLabel('rtl', thursday)));
    await fireEvent.press(continueButton());
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenCalledWith({
      packageId: item.packageId,
      slotIds: [thursday.slotId],
      idempotencyKey: 'hold-key-1',
    });
    expect(onClose).toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith('/(student)/checkout');
  });

  it('sends the same key again after a failure, and a new one for another slot', async () => {
    mockApi.api.checkout.hold.mutate.mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', sheet());
    await fireEvent.press(await screen.findByText(slotLabel('rtl', thursday)));
    await fireEvent.press(continueButton());
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    await fireEvent.press(continueButton());
    await fireEvent.press(screen.getByText(slotLabel('rtl', saturday)));
    await fireEvent.press(continueButton());
    const keys = mockApi.api.checkout.hold.mutate.mock.calls.map(
      ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
    );
    expect(keys).toEqual(['hold-key-1', 'hold-key-1', 'hold-key-2']);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('on SLOT_TAKEN says so, marks the slot booked and disabled, and waits for another', async () => {
    mockApi.api.checkout.hold.mutate.mockRejectedValueOnce(apiError('SLOT_TAKEN'));
    await inBothDirections(sheet, async (_rendered, direction) => {
      await fireEvent.press(await screen.findByText(slotLabel(direction, thursday)));
      await fireEvent.press(continueButton(direction));
      const label = slotLabel(direction, thursday);
      expect(
        await screen.findByText(said(direction, 'student.booking.slotTaken', { slot: label })),
      ).toBeTruthy();
      const taken = screen.getByRole('button', {
        name: said(direction, 'student.booking.slotBooked', { slot: label }),
      });
      expect(taken.props.accessibilityState).toMatchObject({ disabled: true });
      expect(screen.queryByText(rangeOf(direction, thursday))).toBeNull();
      expect(continueButton(direction).props.accessibilityState).toMatchObject({ disabled: true });
      await fireEvent.press(screen.getByText(slotLabel(direction, saturday)));
      expect(continueButton(direction).props.accessibilityState).toMatchObject({ disabled: false });
      mockApi.api.checkout.hold.mutate.mockRejectedValueOnce(apiError('SLOT_TAKEN'));
    });
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('on PREVIOUS_CHECKOUT closes the sheet and goes to the unfinished payment (FR-BOOK-12)', async () => {
    mockApi.api.checkout.hold.mutate.mockRejectedValue(apiError('PREVIOUS_CHECKOUT'));
    await renderIn('rtl', sheet());
    await fireEvent.press(await screen.findByText(slotLabel('rtl', saturday)));
    await fireEvent.press(continueButton());
    expect(mockNavigate).toHaveBeenCalledWith('/(student)/checkout/previous');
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
    await fireEvent.press(await screen.findByText(slotLabel('rtl', saturday)));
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
    expect(await screen.findByText(slotLabel('rtl', thursday))).toBeTruthy();
    expect(mockApi.api.booking.slots.query).toHaveBeenCalledTimes(2);
  });

  it('closes from its close button', async () => {
    await renderIn('rtl', sheet());
    expect(await screen.findByText(slotLabel('rtl', thursday))).toBeTruthy();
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
  const countOption = (direction: Direction, count: number) =>
    screen.getByRole('radio', { name: formatNumber(count, localeOf(direction)) });
  const chooseLine = (direction: Direction, count: number) =>
    said(direction, 'weeklyTimes.booking.choose', { count });

  beforeEach(() => {
    mockApi.api.booking.slots.query.mockResolvedValue(several);
  });

  it('offers the count up to maxWeeklyTimes, and continue waits for that many times', async () => {
    await inBothDirections(sheet, async (_rendered, direction) => {
      expect(await screen.findByText(slotLabel(direction, thursday))).toBeTruthy();
      expect(screen.getByText(said(direction, 'weeklyTimes.booking.count'))).toBeTruthy();
      expect(screen.getAllByRole('radio')).toHaveLength(several.maxWeeklyTimes ?? 0);
      await fireEvent.press(countOption(direction, 2));
      expect(screen.getByText(chooseLine(direction, 2))).toBeTruthy();
      await fireEvent.press(screen.getByText(slotLabel(direction, thursday)));
      expect(continueButton(direction).props.accessibilityState).toMatchObject({ disabled: true });
      await fireEvent.press(screen.getByText(slotLabel(direction, saturday)));
      expect(continueButton(direction).props.accessibilityState).toMatchObject({ disabled: false });
    });
    await renderIn('rtl', sheet());
    await screen.findByText(slotLabel('rtl', saturday));
    await fireEvent.press(countOption('rtl', 2));
    await fireEvent.press(screen.getByText(slotLabel('rtl', saturday)));
    await fireEvent.press(screen.getByText(slotLabel('rtl', thursday)));
    await fireEvent.press(continueButton());
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenLastCalledWith({
      packageId: item.packageId,
      slotIds: [saturday.slotId, thursday.slotId],
      idempotencyKey: expect.any(String),
    });
  });

  it("refuses a second time on a day already chosen, read in the teacher's zone (§A 4)", async () => {
    await inBothDirections(sheet, async (_rendered, direction) => {
      await screen.findByText(slotLabel(direction, thursday));
      await fireEvent.press(countOption(direction, 2));
      await fireEvent.press(screen.getByText(slotLabel(direction, thursday)));
      await fireEvent.press(screen.getByText(slotLabel(direction, thursdayLate)));
      expect(screen.getByText(said(direction, 'weeklyTimes.booking.sameDay'))).toBeTruthy();
      const late = screen.getByRole('button', { name: slotLabel(direction, thursdayLate) });
      expect(late.props.accessibilityState).toMatchObject({ selected: false });
      expect(continueButton(direction).props.accessibilityState).toMatchObject({ disabled: true });
    });
  });

  it('shows no count with maxWeeklyTimes absent or one, and one press replaces the time', async () => {
    mockApi.api.booking.slots.query.mockResolvedValue({ ...several, maxWeeklyTimes: 1 });
    await renderIn('rtl', sheet());
    await fireEvent.press(await screen.findByText(slotLabel('rtl', thursday)));
    await fireEvent.press(screen.getByText(slotLabel('rtl', thursdayLate)));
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
    await fireEvent.press(await screen.findByText(slotLabel('rtl', thursday)));
    await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(ar('weeklyTimes.booking.count'))).toBeNull());
    await fireEvent.press(continueButton());
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenLastCalledWith(
      expect.objectContaining({ slotIds: [thursday.slotId] }),
    );
  });

  it('says what is held and what is information, and sends the preferred length alone (§A 3, §H 58)', async () => {
    await inBothDirections(programmeSheet, async (_rendered, direction) => {
      await fireEvent.press(await screen.findByText(slotLabel(direction, thursday), { exact: false }));
      expect(screen.getByText(said(direction, 'weeklyTimes.booking.held'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'weeklyTimes.booking.info'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'weeklyTimes.booking.preferredLength'))).toBeTruthy();
    });
    await renderIn('rtl', programmeSheet());
    await fireEvent.press(await screen.findByText(slotLabel('rtl', thursday), { exact: false }));
    await fireEvent.press(
      screen.getByRole('button', {
        name: ar('teacher.packages.editor.durationOption', { minutes: 45 }),
      }),
    );
    await fireEvent.press(continueButton());
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        slotIds: [thursday.slotId],
        preferences: { durationMinutes: 45 },
      }),
    );
  });

  it('sends no preferences when no length is chosen', async () => {
    await renderIn('rtl', programmeSheet());
    await fireEvent.press(await screen.findByText(slotLabel('rtl', thursday), { exact: false }));
    await fireEvent.press(continueButton());
    const [input] = mockApi.api.checkout.hold.mutate.mock.calls.at(-1) ?? [];
    expect(input).not.toHaveProperty('preferences');
  });

  it('puts the assessment on the earliest chosen time (FR-770)', async () => {
    await renderIn('rtl', programmeSheet());
    await screen.findByText(slotLabel('rtl', thursday), { exact: false });
    await fireEvent.press(countOption('rtl', 2));
    await fireEvent.press(screen.getByText(slotLabel('rtl', thursday), { exact: false }));
    await fireEvent.press(screen.getByText(slotLabel('rtl', saturday), { exact: false }));
    expect(
      screen.getByText(
        ar('weeklyTimes.booking.assessmentEarliest', {
          when: ar('common.format.dateTime', {
            date: formatDate(saturday.firstSession.startsAt, TEACHER_ZONE, 'ar'),
            time: formatTime(saturday.firstSession.startsAt, TEACHER_ZONE, 'ar'),
          }),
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
    await screen.findByText(slotLabel('rtl', thursday));
    await fireEvent.press(countOption('rtl', 2));
    await fireEvent.press(screen.getByText(slotLabel('rtl', thursday)));
    await fireEvent.press(screen.getByText(slotLabel('rtl', saturday)));
    await fireEvent.press(continueButton());
    expect(await screen.findByText(ar(key))).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('on SLOT_TAKEN marks the slot the server names, keeping the others chosen', async () => {
    mockApi.api.checkout.hold.mutate.mockRejectedValue(
      apiError('SLOT_TAKEN', [{ path: 'slotId', code: saturday.slotId }]),
    );
    await renderIn('rtl', sheet());
    await screen.findByText(slotLabel('rtl', thursday));
    await fireEvent.press(countOption('rtl', 2));
    await fireEvent.press(screen.getByText(slotLabel('rtl', thursday)));
    await fireEvent.press(screen.getByText(slotLabel('rtl', saturday)));
    await fireEvent.press(continueButton());
    const label = slotLabel('rtl', saturday);
    expect(await screen.findByText(ar('student.booking.slotTaken', { slot: label }))).toBeTruthy();
    expect(
      screen.getByRole('button', { name: ar('student.booking.slotBooked', { slot: label }) }).props
        .accessibilityState,
    ).toMatchObject({ disabled: true });
    expect(
      screen.getByRole('button', { name: slotLabel('rtl', thursday) }).props.accessibilityState,
    ).toMatchObject({ selected: true });
    expect(continueButton().props.accessibilityState).toMatchObject({ disabled: true });
  });
});
