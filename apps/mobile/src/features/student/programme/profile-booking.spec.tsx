// 006:T019 (FR-701, FR-704; DEC-93, DEC-94): a programme package on the teacher's profile and its
// assessment's booking, in Arabic and English. The profile's card shows the subject with the
// track's badge, the per-session range (lowest to highest of the three prices) and the assessment's
// fee, all in pounds from piasters, and its bar opens the booking sheet. The sheet offers only the
// weekly times `booking.slots` answers (none inside a pending window: the server leaves them out),
// each with its own length, and the time chosen says the programme's sessions there last up to that
// length, and when the assessment falls; continuing holds that time for the package.
import type {
  BookingSlotsOutput,
  DiscoveryTeacherOutput,
  DiscoveryTeacherPackage,
  MeOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import {
  formatMoney,
  formatTime,
  formatWallClock,
  formatWeekday,
  formatWeekdayDate,
} from '../../../lib/formatters';
import { fakeApi } from '../../shared/__tests__/api-double';
import { BookingSheet } from '../booking';
import { TeacherProfile } from '../discovery';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
  },
  useLocalSearchParams: () => ({ teacherId: '0193a6f0-0000-7000-8000-0000000000d1' }),
}));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `hold-key-${++mockKey}` }));

const TEACHER_ZONE = 'Africa/Cairo';
// A Sunday in Cairo: the sheet opens on the first day from today that has a time, Monday here. On a
// Tuesday to a Thursday it would open on Thursday, and Monday would be a second choice (PR #182).
const TODAY = new Date('2026-11-29T10:00:00.000Z');
const QURAN = {
  id: '0193a6f0-0000-7000-8000-0000000000a1',
  nameAr: 'حفظ القرآن',
  nameEn: 'Quran memorization',
};

const HAFS = {
  id: '0193a6f0-0000-7000-8000-0000000000f1',
  nameAr: 'حفص عن عاصم',
  nameEn: 'Hafs from Asim',
};

const programmePackage: DiscoveryTeacherPackage = {
  packageId: '0193a6f0-0000-7000-8000-0000000000b9',
  subject: QURAN,
  track: 'ijazah_track',
  isProgramme: true,
  prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 },
  priceRange: { lowest_piasters: 15_000, highest_piasters: 25_000 },
  assessmentPrice_piasters: 50_000,
  // 006:T075: Egypt's prices as served, in pounds, its own currency.
  sessionPriceRange: {
    lowest: { price: { currency: 'EGP', amount_minor: 15_000 } },
    highest: { price: { currency: 'EGP', amount_minor: 25_000 } },
  },
  assessmentPrice: { price: { currency: 'EGP', amount_minor: 50_000 } },
  // The owner's six subject-name lines (a), 003:T135: the approved ijazah the package names.
  ijazah: { credentialId: '0193a6f0-0000-7000-8000-0000000000c7', riwaya: HAFS },
};

/** A recitation programme package names no ijazah (003:T135): named by its track. */
const { ijazah: _none, ...unnamed } = programmePackage;
const recitationProgramme = { ...unnamed, track: 'recitation' as const };

const teacher: DiscoveryTeacherOutput = {
  teacherId: '0193a6f0-0000-7000-8000-0000000000d1',
  displayName: 'الشيخ أحمد المصري',
  gender: 'male',
  bio: 'أدرّس الحفظ والمراجعة.',
  qualificationSummary: 'إجازة في القراءات',
  subjects: [QURAN],
  reviewCount: 0,
  packages: [programmePackage],
};

/** Monday 20:00 in Cairo, 60 minutes; Thursday 18:00, 45 minutes. One session as both previews. */
const monday = {
  slotId: '0193a6f0-0000-7000-8000-0000000000e1',
  dayOfWeek: 1,
  startTimeLocal: '20:00',
  durationMinutes: 60,
  firstSession: { localDate: '2026-11-30', startsAt: '2026-11-30T18:00:00.000Z' },
  lastSession: { localDate: '2026-11-30', startsAt: '2026-11-30T18:00:00.000Z' },
} as const;
const thursday = {
  slotId: '0193a6f0-0000-7000-8000-0000000000e2',
  dayOfWeek: 4,
  startTimeLocal: '18:00',
  durationMinutes: 45,
  firstSession: { localDate: '2026-11-26', startsAt: '2026-11-26T16:00:00.000Z' },
  lastSession: { localDate: '2026-11-26', startsAt: '2026-11-26T16:00:00.000Z' },
} as const;
const answer: BookingSlotsOutput = { teacherTimezone: TEACHER_ZONE, slots: [monday, thursday] };

const me = { userId: '0193a6f0-0000-7000-8000-000000000001', timezone: TEACHER_ZONE } as MeOutput;
const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
/** 003:T135 (the owner's six subject-name lines (a)): the package «إجازة برواية …», never its subject. */
const named = (direction: Direction) =>
  said(direction, 'common.format.ijazahIn', {
    riwaya: direction === 'rtl' ? HAFS.nameAr : HAFS.nameEn,
  });
const pounds = (direction: Direction, amount: number) =>
  formatMoney({ currency: 'EGP', amount_minor: amount }, localeOf(direction));

type Slot = typeof monday | typeof thursday;
/** A weekly time as the teacher set it, with its own length. */
const slotLabel = (direction: Direction, slot: Slot) =>
  said(direction, 'programme.student.booking.slot', {
    slot: said(direction, 'common.format.dateTime', {
      date: formatWeekday(slot.dayOfWeek, localeOf(direction)),
      time: formatWallClock(slot.startTimeLocal, localeOf(direction)),
    }),
    minutes: slot.durationMinutes,
  });
/** 002:T235: a day's tile in the booking sheet, its name then its date. */
const tileOf = (direction: Direction, dayOfWeek: number) =>
  screen.getByRole('button', {
    name: new RegExp(`^${formatWeekday(dayOfWeek, localeOf(direction))} `),
  });
/** 002:T235: the sheet read, its day tiles drawn. */
const loaded = (direction: Direction) =>
  screen.findByLabelText(said(direction, 'student.booking.daysGroup'));
/** 002:T235: a time chosen as the sheet draws it: its day opened, then its row ticked. */
async function pick(direction: Direction, slot: Slot): Promise<void> {
  await loaded(direction);
  const tile = tileOf(direction, slot.dayOfWeek);
  if (tile.props.accessibilityState?.selected !== true) await fireEvent.press(tile);
  const row = screen.getByRole('radio', { name: slotLabel(direction, slot) });
  if (row.props.accessibilityState?.checked !== true) await fireEvent.press(row);
}

let queries: QueryClient;
const onClose = jest.fn();
const profile = () => (
  <QueryClientProvider client={queries}>
    <TeacherProfile />
  </QueryClientProvider>
);
const sheet = () => (
  <QueryClientProvider client={queries}>
    <BookingSheet item={programmePackage} onClose={onClose} />
  </QueryClientProvider>
);

beforeEach(() => {
  jest.useFakeTimers({ now: TODAY });
  mockApi = fakeApi();
  mockApi.api.discovery.teacher.query.mockResolvedValue(teacher);
  mockApi.api.booking.slots.query.mockResolvedValue(answer);
  mockApi.api.checkout.hold.mutate.mockResolvedValue({});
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
  jest.useRealTimers();
});

describe('the profile’s programme card (FR-704)', () => {
  it('shows the package’s name, the track, the per-session range and the assessment’s fee', async () => {
    await inBothDirections(profile, async (_rendered, direction) => {
      // 003:T135 (the owner's six subject-name lines (a)): the card names the package «إجازة برواية …»;
      // the subject is drawn nowhere.
      expect(
        await screen.findByText(
          said(direction, 'programme.student.profile.range', {
            lowest: pounds(direction, 15_000),
            highest: pounds(direction, 25_000),
          }),
        ),
      ).toBeTruthy();
      expect(
        screen.queryByText(new RegExp(direction === 'rtl' ? QURAN.nameAr : QURAN.nameEn)),
      ).toBeNull();
      expect(screen.getAllByText(named(direction))).toHaveLength(1);
      expect(screen.getByText(said(direction, 'common.track.ijazahTrack'))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'programme.student.profile.range', {
            lowest: pounds(direction, 15_000),
            highest: pounds(direction, 25_000),
          }),
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'programme.student.profile.fee', { fee: pounds(direction, 50_000) }),
        ),
      ).toBeTruthy();
    });
  });

  // 006:T030 (B-FA; SRS DEC-116, FR-752): a recitation programme package is drawn with its own
  // track's badge and its own track's fee, as the server answers them.
  it('a recitation programme package shows the recitation badge and its own fee', async () => {
    mockApi.api.discovery.teacher.query.mockResolvedValue({
      ...teacher,
      packages: [
        {
          ...recitationProgramme,
          assessmentPrice_piasters: 30_000,
          assessmentPrice: { price: { currency: 'EGP', amount_minor: 30_000 } },
        },
      ],
    });
    await inBothDirections(profile, async (_rendered, direction) => {
      expect(
        (await screen.findAllByText(said(direction, 'student.discovery.tabs.recitation'))).length,
      ).toBeGreaterThan(0);
      expect(screen.queryByText(direction === 'rtl' ? QURAN.nameAr : QURAN.nameEn)).toBeNull();
      // The badge (in Arabic the track's name and the badge read alike, «مسار الحفظ»).
      expect(
        screen.getAllByText(said(direction, 'common.track.recitation')).length,
      ).toBeGreaterThan(0);
      expect(screen.queryByText(said(direction, 'common.track.ijazahTrack'))).toBeNull();
      expect(
        screen.getByText(
          said(direction, 'programme.student.profile.fee', { fee: pounds(direction, 30_000) }),
        ),
      ).toBeTruthy();
    });
  });

  // 006:T030 (B-FA; SRS DEC-116, FR-761; Q-p4 (a)): a recitation package the student may book again
  // with no assessment (`bookAgainOpen`) shows no assessment fee and no «مجاني», and reads no allowance.
  it('bookAgainOpen: no assessment fee, no «مجاني», no allowance read', async () => {
    mockApi.api.booking.assessment.freeStatus.query.mockResolvedValue({
      state: 'available',
      remaining: 1,
      until: null,
    });
    mockApi.api.discovery.teacher.query.mockResolvedValue({
      ...teacher,
      packages: [
        {
          ...recitationProgramme,
          assessmentPrice_piasters: 30_000,
          bookAgainOpen: true,
        },
      ],
    });
    await inBothDirections(profile, async (_rendered, direction) => {
      expect(
        (await screen.findAllByText(said(direction, 'student.discovery.tabs.recitation'))).length,
      ).toBeGreaterThan(0);
      expect(
        screen.queryByText(
          said(direction, 'programme.student.profile.fee', { fee: pounds(direction, 30_000) }),
        ),
      ).toBeNull();
      expect(screen.queryByText(said(direction, 'programme.student.profile.free'))).toBeNull();
    });
    expect(mockApi.api.booking.assessment.freeStatus.query).not.toHaveBeenCalled();
  });

  // 006:T030 (B-FA; SRS DEC-115, FR-745; the conflict check's §2.8): «مجاني» beside the fee while the
  // student's free assessment on the package's track is available; nothing while it is not. 006:T050's
  // R2 frame «حجز حلقة التقييم مجانًا» (rule d): the mark is the text «مجانًا».
  it('«مجاني» beside the fee while a free assessment of the track is available, read on its track', async () => {
    mockApi.api.booking.assessment.freeStatus.query.mockResolvedValue({
      state: 'available',
      remaining: 1,
      until: null,
    });
    await inBothDirections(profile, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'programme.student.profile.free')),
      ).toBeTruthy();
    });
    expect(mockApi.api.booking.assessment.freeStatus.query).toHaveBeenCalledWith({
      track: 'ijazah_track',
    });
  });

  it.each(['off', 'wait', 'cap_today', 'used_up', 'period_ended'] as const)(
    'no «مجاني» while the allowance is %s',
    async (state) => {
      mockApi.api.booking.assessment.freeStatus.query.mockResolvedValue(
        state === 'wait' ? { state, nextDay: '2026-12-03' } : { state },
      );
      await renderIn('rtl', profile());
      expect(await screen.findAllByText(named('rtl'))).toHaveLength(1);
      await waitFor(() =>
        expect(mockApi.api.booking.assessment.freeStatus.query).toHaveBeenCalled(),
      );
      expect(screen.queryByText(said('rtl', 'programme.student.profile.free'))).toBeNull();
    },
  );

  it('its bar names the assessment and opens the booking sheet for the package', async () => {
    await inBothDirections(profile, async (_rendered, direction) => {
      const bar = await screen.findByRole('button', {
        name: said(direction, 'programme.student.profile.chooseSlot', {
          subject: named(direction),
        }),
      });
      await fireEvent.press(bar);
      expect(await loaded(direction)).toBeTruthy();
    });
    expect(mockApi.api.booking.slots.query).toHaveBeenCalledWith({
      packageId: programmePackage.packageId,
    });
  });
});

describe('the assessment’s booking (FR-701)', () => {
  it('the package line, and each weekly time the server answers with its own length, no other', async () => {
    await inBothDirections(sheet, async (_rendered, direction) => {
      expect(await loaded(direction)).toBeTruthy();
      // 002:T235: the student lives in the teacher's zone, so no «بتوقيت {city}» (the notes item 32).
      expect(
        screen.getByText(
          said(direction, 'programme.student.booking.packageLine', { subject: named(direction) }),
        ),
      ).toBeTruthy();
      // Hidden times: only what `booking.slots` answered is offered. 002:T235: only the days with
      // a time open, each with its time and its own length.
      for (const day of [0, 2, 3, 5, 6]) {
        expect(tileOf(direction, day).props.accessibilityState).toMatchObject({ disabled: true });
      }
      // Monday, the first day with a time, is open at first (the DC-A integration, question 3).
      for (const slot of [monday, thursday]) {
        const tile = tileOf(direction, slot.dayOfWeek);
        if (tile.props.accessibilityState?.selected !== true) await fireEvent.press(tile);
        expect(screen.getAllByRole('radio', { name: slotLabel(direction, slot) })).toHaveLength(1);
      }
    });
  });

  it('the time chosen: the sessions there last up to its length, and the assessment’s date', async () => {
    await inBothDirections(sheet, async (_rendered, direction) => {
      await pick(direction, thursday);
      expect(
        screen.getByText(said(direction, 'programme.student.booking.upTo', { minutes: 45 })),
      ).toBeTruthy();
      // 003:T141 (rule d): the assessment's day and time are the fixed summary's (50ب9).
      expect(
        screen.getByText(
          said(direction, 'student.booking.summary.assessment', {
            perWeek: said(direction, 'student.booking.summary.perWeek', { count: 1 }),
            date: formatWeekdayDate(
              thursday.firstSession.startsAt,
              TEACHER_ZONE,
              localeOf(direction),
            ),
            time: formatTime(thursday.firstSession.startsAt, TEACHER_ZONE, localeOf(direction)),
          }),
        ),
      ).toBeTruthy();
      await pick(direction, monday);
      expect(
        screen.getByText(said(direction, 'programme.student.booking.upTo', { minutes: 60 })),
      ).toBeTruthy();
      expect(
        screen.queryByText(said(direction, 'programme.student.booking.upTo', { minutes: 45 })),
      ).toBeNull();
    });
  });

  it('continuing holds the chosen time for the package and goes to the checkout', async () => {
    await renderIn('rtl', sheet());
    await pick('rtl', monday);
    await fireEvent.press(
      screen.getByRole('button', { name: said('rtl', 'student.booking.continueToAssessment') }),
    );
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenCalledWith({
      packageId: programmePackage.packageId,
      slotIds: [monday.slotId],
      idempotencyKey: 'hold-key-1',
    });
    // 003:T141 (rule d): a paid assessment's checkout, which draws the line on its fee.
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(student)/checkout',
      params: { assessment: '1' },
    });
  });
});
