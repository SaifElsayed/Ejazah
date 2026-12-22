// 006:T030 of specs/006-programme (B-FA; SRS DEC-116, FR-761; the owner's Q-9 (a), Q-p4 (a) and the
// top switches of 2026-12-01, FR-763): a later recitation package with the same teacher, booked with no
// assessment, in Arabic and English. While the profile answers `bookAgainOpen` (the teacher already
// held an assessment with the student, and the switch is on), the sheet draws no assessment line, reads
// no free allowance and offers «احجز مجددًا» alone: the chosen time held keyed, then booked on that
// hold with the summary it answered (`booking.programme.bookAgain`, keyed once per choice), no gateway,
// the enrollment opened. Each refusal in a race said in its words (`assessment_needed`,
// `feature_off`). Without `bookAgainOpen` the sheet is today's.
import type {
  BookingSlotsOutput,
  CheckoutHoldOutput,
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
import { formatWallClock, formatWeekday } from '../../../lib/formatters';
import { apiError, fakeApi, NEW_BOOKINGS_OFF } from '../../shared/__tests__/api-double';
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

const ZONE = 'Africa/Cairo';
const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };
const HOLD_ID = '0193a6f0-0000-7000-8000-0000000000f1';
const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000f2';

/** A recitation programme package of a teacher who already held an assessment with the student. */
const again: DiscoveryTeacherPackage = {
  packageId: '0193a6f0-0000-7000-8000-0000000000b9',
  subject: QURAN,
  track: 'recitation',
  isProgramme: true,
  prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 },
  priceRange: { lowest_piasters: 15_000, highest_piasters: 25_000 },
  assessmentPrice_piasters: 30_000,
  bookAgainOpen: true,
};

const monday = {
  slotId: '0193a6f0-0000-7000-8000-0000000000e1',
  dayOfWeek: 1,
  startTimeLocal: '20:00',
  durationMinutes: 45,
  firstSession: { localDate: '2026-12-07', startsAt: '2026-12-07T18:00:00.000Z' },
  lastSession: { localDate: '2026-12-07', startsAt: '2026-12-07T18:00:00.000Z' },
} as const;
const answer: BookingSlotsOutput = { teacherTimezone: ZONE, slots: [monday] };
const summary = {
  teacher: { teacherId: '0193a6f0-0000-7000-8000-0000000000d1', displayName: 'الشيخ أحمد' },
  subject: QURAN,
  track: 'recitation',
  sessionCount: 1,
  sessionDurationMinutes: 45,
  price_piasters: 20_000,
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
const buttonOf = (direction: Direction, key: MessageKey) =>
  screen.queryByRole('button', { name: said(direction, key) });
const bookAgain = () => mockApi.api.booking.programme.bookAgain.mutate;

let queries: QueryClient;
const onClose = jest.fn();
const sheetFor = (item: DiscoveryTeacherPackage) => () => (
  <QueryClientProvider client={queries}>
    <BookingSheet item={item} onClose={onClose} />
  </QueryClientProvider>
);
const sheet = sheetFor(again);

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.api.booking.slots.query.mockResolvedValue(answer);
  mockApi.api.checkout.hold.mutate.mockResolvedValue(held);
  bookAgain().mockResolvedValue({ enrollmentId: ENROLLMENT_ID });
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

async function chosen(direction: Direction): Promise<void> {
  await renderIn(direction, sheet());
  await pickTime(direction);
}

describe('«احجز مجددًا» (FR-761)', () => {
  it('bookAgainOpen: «احجز مجددًا» alone, no pay, no free option, no assessment line, no allowance read', async () => {
    await inBothDirections(sheet, async (_rendered, direction) => {
      await pickTime(direction);
      expect(buttonOf(direction, 'student.bookAgain.action')).toBeTruthy();
      expect(buttonOf(direction, 'student.booking.continueToAssessment')).toBeNull();
      expect(buttonOf(direction, 'student.freeAssessment.bookFree')).toBeNull();
      expect(
        screen.queryByText(
          said(direction, 'programme.student.booking.upTo', { minutes: monday.durationMinutes }),
        ),
      ).toBeNull();
    });
    expect(mockApi.api.booking.assessment.freeStatus.query).not.toHaveBeenCalled();
  });

  it('holds the time keyed, books on that hold keyed, no gateway, then opens the enrollment', async () => {
    await chosen('rtl');
    await fireEvent.press(screen.getByRole('button', { name: ar('student.bookAgain.action') }));
    await waitFor(() =>
      expect(bookAgain()).toHaveBeenCalledWith({
        holdId: HOLD_ID,
        quoted: expect.objectContaining({ price_piasters: 20_000 }),
        idempotencyKey: 'key-2',
      }),
    );
    expect(mockApi.api.checkout.hold.mutate).toHaveBeenCalledWith({
      packageId: again.packageId,
      slotIds: [monday.slotId],
      idempotencyKey: 'key-1',
    });
    expect(onClose).toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(student)/enrollments/[id]',
      params: { id: ENROLLMENT_ID },
    });
    expect(mockNavigate).not.toHaveBeenCalledWith('/(student)/checkout');
    expect(mockApi.api.booking.assessment.bookFree.mutate).not.toHaveBeenCalled();
  });

  it('a retry after a lost answer sends the same keys', async () => {
    bookAgain().mockRejectedValueOnce(new Error('network'));
    await chosen('rtl');
    await fireEvent.press(screen.getByRole('button', { name: ar('student.bookAgain.action') }));
    await screen.findByText(ar('common.state.actionError'));
    await fireEvent.press(screen.getByRole('button', { name: ar('student.bookAgain.action') }));
    await waitFor(() => expect(bookAgain()).toHaveBeenCalledTimes(2));
    const keys = bookAgain().mock.calls.map(
      ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
    );
    expect(keys[1]).toBe(keys[0]);
  });

  it('refused because every new booking was turned off (002:T250): its own words, not the switch’s of booking again', async () => {
    bookAgain().mockRejectedValue(apiError('CONFLICT', NEW_BOOKINGS_OFF));
    await chosen('rtl');
    await fireEvent.press(
      screen.getByRole('button', { name: said('rtl', 'student.bookAgain.action') }),
    );
    expect(
      await screen.findByText(said('rtl', 'student.booking.newBookings.turnedOff')),
    ).toBeTruthy();
    expect(screen.queryByText(said('rtl', 'student.bookAgain.refused.off'))).toBeNull();
  });

  it.each([
    ['assessment_needed', 'student.bookAgain.refused.assessmentNeeded'],
    ['feature_off', 'student.bookAgain.refused.off'],
  ] as const)(
    'refused %s in a race: said in its words, the sheet kept open',
    async (cause, key) => {
      bookAgain().mockRejectedValue(apiError('CONFLICT', [{ path: 'cause', code: cause }]));
      for (const direction of ['rtl', 'ltr'] as const) {
        await chosen(direction);
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'student.bookAgain.action') }),
        );
        expect(await screen.findByText(said(direction, key))).toBeTruthy();
        expect(onClose).not.toHaveBeenCalled();
        await cleanup();
      }
    },
  );

  it('bookAgainOpen false or absent (the switch off, or no earlier assessment): today’s sheet, no «احجز مجددًا»', async () => {
    const { bookAgainOpen: _open, ...absent } = again as DiscoveryTeacherPackage & {
      bookAgainOpen?: boolean;
    };
    for (const item of [{ ...again, bookAgainOpen: false }, absent] as DiscoveryTeacherPackage[]) {
      await renderIn('rtl', sheetFor(item)());
      await pickTime('rtl');
      expect(buttonOf('rtl', 'student.bookAgain.action')).toBeNull();
      expect(buttonOf('rtl', 'student.booking.continueToAssessment')).toBeTruthy();
      await cleanup();
    }
  });
});
