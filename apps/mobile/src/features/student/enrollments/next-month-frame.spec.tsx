// 006:T050's rest, the frame «تجديد اشتراك مسار الحفظ» (`renew`) of the approved mock-up, in Arabic and
// English, from `programme.timeRequests.nextMonth` only (FR-778 to FR-780): «تجديد الاشتراك», that the
// subscription renews with these times, «مواعيدك الأسبوعية» as a list, how to add or swap a time, then
// this month, the price of a session and «الشهر القادم» with its sessions and its total. The removal
// stays a quiet link (FR-779), and there is no pay button: the renewal is paid once it opens as an
// enrollment of its own. A female student reads «المعلمة», a male one «الشيخ».
import type { MeOutput, TimeRequestNextMonthOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatWeekdayDate } from '../../../lib/formatters';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { NextMonthSection } from './components/NextMonthSection';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'next-month-key' }));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const ZONE = 'Africa/Cairo';
const PAST = '2026-01-01T00:00:00.000Z';
const FAR = '2099-01-01T00:00:00.000Z';
const slot = (last: string, dayOfWeek: number) => ({
  slotId: `0193a6f0-0000-7000-8000-0000000008${last}`,
  dayOfWeek,
  startTimeLocal: '20:00',
  durationMinutes: 60,
});
const sunday = slot('01', 0);
const tuesday = slot('02', 2);
const thursday = slot('03', 4);
const monday = slot('11', 1);

const egp = (minor: number) => ({ currency: 'EGP' as const, amount_minor: minor });
/** Two times a week to three: 8 sessions at 100 pounds, then 12: 1,200 pounds. */
const section = (of: Partial<TimeRequestNextMonthOutput> = {}): TimeRequestNextMonthOutput => ({
  shown: true,
  sendable: true,
  opensAt: PAST,
  cutoffAt: FAR,
  times: [sunday, tuesday, thursday],
  cap: 7,
  cut: [],
  leaving: [],
  // 006:T075: Egypt's amounts as served, in pounds, its own currency.
  current: { sessionCount: 8, total_piasters: 80_000, total: egp(80_000) },
  next: {
    sessionCount: 12,
    sessionPrice_piasters: 10_000,
    total_piasters: 120_000,
    unit: egp(10_000),
    total: egp(120_000),
  },
  ...of,
});
const by = (direction: Direction, arabic: string, english: string) =>
  direction === 'rtl' ? arabic : english;
const texts = () => screen.queryAllByText(/./).map((node) => unmarked(String(node.props.children)));

/** `get.requests`: the requests left of the total. */
const counted = (left: number, total: number) => ({ left, total });

let queries: QueryClient;
let nextMonth: jest.Mock<() => Promise<TimeRequestNextMonthOutput>>;
let sendNext: jest.Mock<() => Promise<unknown>>;
const studentOf = (gender: 'female' | 'male') =>
  queries.setQueryData(ME_QUERY_KEY, { gender, timezone: ZONE } as MeOutput);
const switches = (of: Partial<Record<'add' | 'swap', boolean>>) => {
  const base = mockApi.value.client.publicConfig.getMockImplementation();
  mockApi.value.client.publicConfig.mockImplementation(async () => ({
    ...(await base!()),
    weeklyTimes: { multiple: true, add: true, swap: true, remove: true, ...of },
  }));
};
const next = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <NextMonthSection enrollmentId={ENROLLMENT_ID} zone={ZONE} />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  nextMonth = jest.fn(async () => section());
  sendNext = jest.fn(async () => undefined);
  Object.assign(mockApi.api.programme, {
    timeRequests: {
      nextMonth: { query: nextMonth },
      get: {
        query: jest.fn(async () => ({
          open: null,
          nextAllowedAt: null,
          requests: counted(1, 2),
        })),
      },
      nextOptions: { query: jest.fn(async () => ({ times: [] })) },
      sendNext: { mutate: sendNext },
      nextLeaving: { mutate: jest.fn(async () => undefined) },
    },
  });
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  studentOf('male');
  switches({});
});
afterEach(async () => {
  await cleanup();
  queries.clear();
});

const TITLE = ['تجديد الاشتراك', 'Renew the subscription'] as const;
const INTRO = {
  male: 'تجديد اشتراكك مع الشيخ للشهر القادم يكون بهذه المواعيد.',
  female: 'تجديد اشتراكك مع المعلمة للشهر القادم يكون بهذه المواعيد.',
} as const;
const HINT = {
  male: 'لإضافة موعد أو تبديله أرسل طلبًا للشيخ.',
  female: 'لإضافة موعد أو تبديله أرسلي طلبًا للمعلمة.',
} as const;
/** The teacher in English, as the Arabic names them (002:T265). */
const TEACHER = { male: 'Shaykh', female: 'Muallimah' } as const;

describe('«تجديد اشتراك مسار الحفظ» (renew)', () => {
  it.each(['male', 'female'] as const)(
    'to a %s student: the times, how to add or swap, and 12 sessions for 1,200 pounds, in the frame’s order',
    async (gender) => {
      studentOf(gender);
      await inBothDirections(next, async (_rendered, direction) => {
        expect(await screen.findByText(by(direction, ...TITLE))).toBeTruthy();
        expect(await screen.findByText(by(direction, 'إضافة موعد', 'Add a time'))).toBeTruthy();
        const wanted = [
          by(direction, ...TITLE),
          by(
            direction,
            INTRO[gender],
            `Your subscription with the ${TEACHER[gender]} renews next month with these times.`,
          ),
          by(direction, 'مواعيدك الأسبوعية', 'Your weekly times'),
          by(
            direction,
            HINT[gender],
            `To add a time or swap one, send the ${TEACHER[gender]} a request.`,
          ),
          by(direction, 'هذا الشهر', 'This month'),
          by(direction, '8 حلقات · 800 ج.م', '8 sessions · 800 EGP'),
          by(direction, 'سعر الحلقة', 'Price per session'),
          by(direction, '100 ج.م', '100 EGP'),
          by(direction, 'الشهر القادم', 'Next month'),
          by(direction, '12 حلقة · 1,200 ج.م', '12 sessions · 1,200 EGP'),
        ];
        const drawn = texts();
        const places = wanted.map((text) => drawn.indexOf(text));
        expect(wanted.filter((_text, index) => places[index] === -1)).toEqual([]);
        expect(places).toEqual(places.toSorted((a, b) => a - b));
      });
    },
  );

  it('the amounts in the student’s own currency where the server answers it (006:T060)', async () => {
    const riyals = (halalas: number) => ({ currency: 'SAR' as const, amount_minor: halalas });
    nextMonth.mockResolvedValue(
      section({
        current: { sessionCount: 8, total_piasters: 80_000, total: riyals(15_200) },
        next: {
          sessionCount: 12,
          sessionPrice_piasters: 10_000,
          total_piasters: 120_000,
          unit: riyals(1_900),
          total: riyals(22_800),
        },
      }),
    );
    await inBothDirections(next, async (_rendered, direction) => {
      expect(await screen.findByText(by(direction, ...TITLE))).toBeTruthy();
      const drawn = texts().join('\n');
      for (const amount of ['152', '19', '228']) {
        expect(drawn).toMatch(new RegExp(`(^|[^0-9])${amount}([^0-9]|$)`, 'm'));
      }
      expect(drawn).not.toMatch(/ج\.م|EGP/);
    });
  });

  // 006:T075 (T067's app side): amounts known in pounds alone (no quote) are not drawn.
  it('no amounts where the server answers none in the student’s currency', async () => {
    nextMonth.mockResolvedValue(
      section({
        current: { sessionCount: 8, total_piasters: 80_000 },
        next: { sessionCount: 12, sessionPrice_piasters: 10_000, total_piasters: 120_000 },
      }),
    );
    await inBothDirections(next, async (_rendered, direction) => {
      expect(await screen.findByText(by(direction, 'إضافة موعد', 'Add a time'))).toBeTruthy();
      expect(texts().join('\n')).not.toMatch(/ج\.م|EGP/);
    });
  });

  it('no pay button, and the removal stays a quiet link (FR-779)', async () => {
    await inBothDirections(next, async (_rendered, direction) => {
      expect(await screen.findByText(by(direction, ...TITLE))).toBeTruthy();
      expect(
        screen
          .queryAllByRole('button')
          .some((node) => /ادفع|Pay/.test(String(node.props.accessibilityLabel))),
      ).toBe(false);
      expect(screen.queryAllByRole('checkbox')).toEqual([]);
      expect(
        screen.getByRole('link', { name: by(direction, 'إزالة موعد', 'Remove a time') }),
      ).toBeTruthy();
    });
  });

  it.each([
    [{ swap: false }, 'لإضافة موعد أرسل طلبًا للشيخ.', 'To add a time, send the Shaykh a request.'],
    [{ add: false }, 'لتبديل موعد أرسل طلبًا للشيخ.', 'To swap a time, send the Shaykh a request.'],
  ] as const)(
    'with the switch off (%j) the hint names the one request left',
    async (off, arabic, english) => {
      switches(off);
      await inBothDirections(next, async (_rendered, direction) => {
        expect(await screen.findByText(by(direction, ...TITLE))).toBeTruthy();
        await screen.findByRole('button', {
          name:
            'swap' in off
              ? by(direction, 'إضافة موعد', 'Add a time')
              : by(direction, 'تبديل موعد', 'Swap a time'),
        });
        expect(texts()).toContain(by(direction, arabic, english));
      });
    },
  );

  it('no hint once no request can be sent, and no «these times» while he must choose which to keep', async () => {
    nextMonth.mockResolvedValue(section({ sendable: false }));
    await renderIn('rtl', next());
    expect(await screen.findByText(TITLE[0])).toBeTruthy();
    expect(texts()).toContain(INTRO.male);
    expect(texts()).not.toContain(HINT.male);
    await cleanup();
    queries.clear();
    studentOf('male');
    nextMonth.mockResolvedValue(section({ cap: 2 }));
    await renderIn('rtl', next());
    expect(await screen.findByText(TITLE[0])).toBeTruthy();
    expect(texts()).not.toContain(INTRO.male);
  });
});

// 006:T047's `monthEndsAt`: the server's instant alone, in the student's zone; none from an older one.
describe('when the month ends', () => {
  // 23:30 in Cairo, far ahead; and a day long past.
  const AHEAD = '2099-12-29T21:30:00.000Z';
  const ends = (monthEndsAt?: string | null) =>
    nextMonth.mockResolvedValue(
      section(monthEndsAt === undefined ? {} : ({ monthEndsAt } as never)),
    );
  const dayOf = (direction: Direction, instant: string) =>
    unmarked(formatWeekdayDate(instant, ZONE, direction === 'rtl' ? 'ar' : 'en'));

  it.each([
    ['male', 'ينتهي شهرك مع الشيخ', 'انتهى شهرك مع الشيخ'],
    ['female', 'ينتهي شهرك مع المعلمة', 'انتهى شهرك مع المعلمة'],
  ] as const)('to a %s student, ahead and once it has ended', async (gender, ahead, past) => {
    studentOf(gender);
    ends(AHEAD);
    await inBothDirections(next, async (_rendered, direction) => {
      const line = by(
        direction,
        `${ahead} ${dayOf(direction, AHEAD)}.`,
        `Your month with the ${TEACHER[gender]} ends on ${dayOf(direction, AHEAD)}.`,
      );
      expect(await screen.findByText(by(direction, ...TITLE))).toBeTruthy();
      expect(texts()).toContain(line);
      expect(texts().indexOf(line)).toBeLessThan(
        texts().indexOf(by(direction, 'مواعيدك الأسبوعية', 'Your weekly times')),
      );
    });
    await cleanup();
    queries.clear();
    studentOf(gender);
    ends(PAST);
    await inBothDirections(next, async (_rendered, direction) => {
      expect(await screen.findByText(by(direction, ...TITLE))).toBeTruthy();
      expect(texts()).toContain(
        by(
          direction,
          `${past} ${dayOf(direction, PAST)}.`,
          `Your month with the ${TEACHER[gender]} ended on ${dayOf(direction, PAST)}.`,
        ),
      );
    });
  });

  it.each([undefined, null])('no line when the server sends %s', async (none) => {
    ends(none);
    await renderIn('rtl', next());
    expect(await screen.findByText(TITLE[0])).toBeTruthy();
    expect(texts().some((text) => text.includes('شهرك مع'))).toBe(false);
  });
});

describe('the section names the teacher by the student’s gender', () => {
  const swapped = {
    ...monday,
    acceptedChange: {
      kind: 'next_swap' as const,
      requestId: '0193a6f0-0000-7000-8000-0000000000f3',
      replaced: thursday,
    },
  };
  const returnable = [
    { requestId: '0193a6f0-0000-7000-8000-0000000000f3', from: thursday, to: monday },
  ];
  const WORDS = {
    male: {
      note: 'سيُرسل طلب إلى الشيخ',
      gone: 'متاحًا عند الشيخ',
      again: 'طلبًا جديدًا للشيخ',
      accepted: 'وافق الشيخ:',
    },
    female: {
      note: 'سيُرسل طلب إلى المعلمة',
      gone: 'متاحًا عند المعلمة',
      again: 'طلبًا جديدًا للمعلمة',
      accepted: 'وافقت المعلمة:',
    },
  } as const;
  const says = (part: string) => texts().some((text) => text.includes(part));

  it.each(['male', 'female'] as const)(
    'the return to the old time, to a %s student',
    async (gender) => {
      studentOf(gender);
      nextMonth.mockResolvedValue(section({ times: [sunday, swapped], returnable }));
      sendNext.mockRejectedValueOnce(
        apiError('CONFLICT', [{ path: 'cause', code: 'swap_time_not_offered' }]),
      );
      await renderIn('rtl', next());
      await fireEvent.press(
        (await screen.findAllByRole('button')).find((node) =>
          String(node.props.accessibilityLabel).startsWith('الرجوع إلى'),
        ) as never,
      );
      expect(says(WORDS[gender].note)).toBe(true);
      await fireEvent.press(screen.getByRole('button', { name: 'تأكيد' }));
      expect(await screen.findByText(new RegExp('فلا يمكن الرجوع إليه'))).toBeTruthy();
      expect(says(WORDS[gender].gone)).toBe(true);
    },
  );

  it.each(['male', 'female'] as const)(
    'an added time and an accepted return, to a %s student',
    async (gender) => {
      studentOf(gender);
      const added = {
        ...monday,
        acceptedChange: {
          kind: 'next_add' as const,
          requestId: swapped.acceptedChange.requestId,
          replaced: null,
        },
      };
      nextMonth.mockResolvedValue(
        section({
          times: [sunday, tuesday, added],
          undone: [
            {
              requestId: '0193a6f0-0000-7000-8000-0000000000f4',
              kind: 'next_swap',
              replaced: thursday,
              proposed: monday,
              undoneAt: PAST,
              cause: 'returned_by_request',
            },
          ],
        }),
      );
      await renderIn('rtl', next());
      await fireEvent.press(await screen.findByRole('link', { name: 'إزالة موعد' }));
      await fireEvent.press(screen.getAllByRole('checkbox')[2] as never);
      expect(says(WORDS[gender].again)).toBe(true);
      expect(says(WORDS[gender].accepted)).toBe(true);
    },
  );
});
