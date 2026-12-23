// 002:T243 (diff D #12–#14, #16; frames te15–te19): «اليوم» in the new look.
//   - the hero: the countdown pill or «الدخول متاح الآن», «اليوم» (or the day), the time range, the
//     student's initial and name with the track's badge, «الحلقة n من m» by what counted before it
//     (never the stored number), and before the join «يتاح الدخول قبل الموعد …» by the join period;
//   - «بقية اليوم» and «مواعيدك القادمة»: T231's stacked cards, a time tile and a date tile;
//   - «يوم بلا حلقات»: the next session as the same hero, with its day;
//   - a move request on one line, from its time to the new one.
import type { TeacherTodayOutput, TeacherTodaySession } from '@ijazah/contracts';
import { addMinutes } from '@ijazah/time';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';

import {
  colour,
  inBothDirections,
  nodesOf,
  renderIn,
  styleOf,
  unmarked,
} from '../../../design/primitives/__tests__/harness';
import { tokens } from '../../../design/tokens';
import { translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { formatTime, formatWeekday, formatWeekdayDate, weekdayIn } from '../../../lib/formatters';
import { fakeApi } from '../../shared/__tests__/api-double';
import { TeacherHome } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (route: unknown) => mockPush(route), navigate: jest.fn() },
}));
jest.mock('../../shared/push/binding', () => {
  const actual = jest.requireActual<typeof import('../../shared/push/binding')>(
    '../../shared/push/binding',
  );
  return { ...actual, pushBinding: { ask: async () => false, token: async () => null } };
});

const CAIRO = 'Africa/Cairo';
const id = (n: number) => `0193a6f0-0000-7000-8000-${String(n).padStart(12, '0')}`;
/** `before` sessions counted, one cancelled, then the session itself. */
const placedOf = (before: number, startsAt: string) => [
  ...Array.from({ length: before }, (_, index) => ({
    startsAt: `2026-11-${String(index + 1).padStart(2, '0')}T14:00:00.000Z`,
    status: 'done' as const,
    counts: true,
  })),
  {
    startsAt: '2026-11-20T14:00:00.000Z',
    status: 'cancelled_by_agreement' as const,
    counts: false,
  },
  { startsAt, status: 'scheduled' as const, counts: false },
];
function session(
  n: number,
  student: string,
  startsAt: string,
  minutes: 30 | 45 | 60,
  before: number,
  total: number,
  track: 'recitation' | 'ijazah_track' = 'recitation',
): TeacherTodaySession {
  return {
    enrollmentId: id(100 + n),
    student: {
      studentId: id(200 + n),
      displayName: student,
      displayNameOrNull: student,
      deleted: false,
    },
    summary: {
      subject: { id: id(1), nameAr: 'قرآن', nameEn: 'Quran' },
      track,
      sessionCount: total,
      sessionDurationMinutes: minutes,
    },
    sessionId: id(300 + n),
    // Never drawn: the stored number is not the place.
    sequenceNumber: 11,
    localDate: startsAt.slice(0, 10),
    startTimeLocal: '00:00',
    timezone: CAIRO,
    startsAt,
    endsAt: addMinutes(new Date(startsAt), minutes),
    status: 'scheduled',
    pendingCancellation: false,
    disputed: false,
    placed: placedOf(before, startsAt),
  };
}

// Wednesday 2026-12-09, Cairo (+02:00): 4:00 pm for an hour, then 7:30 and 9:00.
const ZIAD = session(1, 'زياد سامي', '2026-12-09T14:00:00.000Z', 60, 4, 12, 'ijazah_track');
const HAMZA = session(2, 'حمزة عادل', '2026-12-09T17:30:00.000Z', 30, 1, 8);
const MALIK = session(3, 'مالك إبراهيم', '2026-12-09T19:00:00.000Z', 45, 6, 8);
const HERO = { ...ZIAD, join: { opensAt: '2026-12-09T13:58:00.000Z', closesAt: ZIAD.endsAt } };
const day = (
  sessions: readonly TeacherTodaySession[],
  more: Partial<TeacherTodayOutput> = {},
): TeacherTodayOutput => ({
  localDate: '2026-12-09',
  timezone: CAIRO,
  sessions: [...sessions],
  required: [],
  upcoming: [],
  ...more,
});

/** The backgrounds of the session cards, each the one holding a date or a time tile. */
const cardTones = (rendered: Awaited<ReturnType<typeof renderIn>>) =>
  nodesOf(rendered)
    .filter(
      (node) =>
        styleOf(node)['borderRadius'] === tokens.radius.xl &&
        [tokens.size['date-tile'], tokens.size['time-tile']].some((width) =>
          JSON.stringify(node).includes(`"minWidth":${width}`),
        ),
    )
    .map((node) => styleOf(node)['backgroundColor']);

let queries: QueryClient;
const home = () => (
  <QueryClientProvider client={queries}>
    <TeacherHome />
  </QueryClientProvider>
);
const textsOf = (rendered: Parameters<typeof nodesOf>[0]) =>
  nodesOf(rendered).flatMap(({ children }) =>
    (children ?? []).flatMap((child) => (typeof child === 'string' ? [unmarked(child)] : [])),
  );
const today = () => mockApi.api.teacher.today.query;

beforeEach(() => {
  mockApi = fakeApi();
  mockPush.mockReset();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, {
    role: 'teacher',
    displayName: 'أحمد المصري',
    gender: 'male',
    timezone: CAIRO,
  });
  jest.useFakeTimers({ now: new Date('2026-12-09T12:00:00Z') });
});
afterEach(async () => {
  await cleanup();
  queries.clear();
  jest.useRealTimers();
});

describe('the hero (te15, te16)', () => {
  it('two hours before: the pill, «اليوم», the range, the student and the track, the place, the early join', async () => {
    today().mockResolvedValue(day([ZIAD], { hero: HERO }));
    const rendered = await renderIn('rtl', home());
    expect(await screen.findByText('حلقتك القادمة')).toBeTruthy();
    const texts = textsOf(rendered);
    const range = `${unmarked(formatTime(ZIAD.startsAt, CAIRO, 'ar'))} – ${unmarked(formatTime(ZIAD.endsAt, CAIRO, 'ar'))}`;
    const drawn = [
      'حلقتك القادمة',
      'بعد ساعتين',
      'اليوم',
      range,
      'ز',
      'زياد سامي',
      unmarked(translate('ar', 'common.track.ijazahTrack')),
      'الحلقة 5 من 12',
      'يتاح الدخول قبل الموعد بدقيقتين',
    ];
    const from = texts.indexOf('حلقتك القادمة');
    const inOrder = texts.slice(from).filter((text) => drawn.includes(text));
    expect(new Set(inOrder)).toEqual(new Set(drawn));
    expect(inOrder.indexOf('اليوم')).toBeLessThan(inOrder.indexOf(range));
    expect(inOrder.indexOf(range)).toBeLessThan(inOrder.indexOf('زياد سامي'));
    expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({
      min: 0,
      max: 12,
      now: 5,
    });
    expect(screen.queryByText('دخول الحلقة')).toBeNull();
  });

  it('at join time: «الدخول متاح الآن», the time in green, no early-join line', async () => {
    jest.setSystemTime(new Date('2026-12-09T13:59:00Z'));
    today().mockResolvedValue(day([ZIAD], { hero: HERO }));
    await inBothDirections(home, async (rendered, direction) => {
      const locale = direction === 'rtl' ? 'ar' : 'en';
      expect(await screen.findByText(translate(locale, 'session.pre.join'))).toBeTruthy();
      expect(screen.getByText(translate(locale, 'student.home.hero.live'))).toBeTruthy();
      // The glow's frame is there before it lights: made anew by Android, it lost its round corners.
      const lit = nodesOf(rendered).filter(
        (node) =>
          ((styleOf(node)['boxShadow'] as unknown[] | undefined) ?? []).length > 0 &&
          styleOf(node)['borderRadius'] === tokens.radius.xl,
      );
      expect(lit.map(({ props }) => props['collapsable'])).toEqual([false]);
      expect(
        screen.queryByText(translate(locale, 'student.home.hero.joinEarly', { minutes: 2 })),
      ).toBeNull();
      const start = unmarked(formatTime(ZIAD.startsAt, CAIRO, locale));
      const time = nodesOf(rendered).find((node) =>
        (node.children ?? []).some(
          (child) => typeof child === 'string' && unmarked(child).startsWith(`${start} –`),
        ),
      );
      expect(time && styleOf(time)['color']).toBe(tokens.color.light['primary-strong']);
    });
  });

  it('an older server’s session with no `placed`: no place and no bar', async () => {
    const { placed: _placed, ...older } = HERO;
    today().mockResolvedValue(day([ZIAD], { hero: older }));
    await renderIn('rtl', home());
    expect(await screen.findByText('زياد سامي')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText(/الحلقة/)).toBeNull();
  });
});

describe('«بقية اليوم» (te15)', () => {
  it('stacked cards: the time tile, the student, «المسار · الحلقة n من m · n د», opening the enrollment', async () => {
    today().mockResolvedValue(day([ZIAD, HAMZA, MALIK], { hero: HERO }));
    const rendered = await renderIn('rtl', home());
    expect(await screen.findByText('بقية اليوم')).toBeTruthy();
    const texts = textsOf(rendered);
    expect(texts).toEqual(
      expect.arrayContaining(['7:30 م', '9:00 م', 'حمزة عادل', 'مالك إبراهيم']),
    );
    const track = unmarked(translate('ar', 'student.discovery.tabs.recitation'));
    expect(texts).toContain(`${track} · الحلقة 2 من 8 · 30 د`);
    expect(texts).toContain(`${track} · الحلقة 7 من 8 · 45 د`);
    await fireEvent.press(screen.getByText('حمزة عادل'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(teacher)/students/[enrollmentId]',
      params: { enrollmentId: HAMZA.enrollmentId },
    });
  });

  it('a session with an outcome says it on its card, and no place', async () => {
    const absent: TeacherTodaySession = { ...HAMZA, status: 'student_no_show' };
    today().mockResolvedValue(day([ZIAD, absent], { hero: HERO }));
    const rendered = await renderIn('rtl', home());
    expect(await screen.findByText('غياب الطالب')).toBeTruthy();
    expect(textsOf(rendered).some((text) => text.includes('الحلقة 2 من 8'))).toBe(false);
  });
});

// The owner's choice أ of 2026-12-23: one session is a white card, two or more the pile.
describe('one session alone (002:T273)', () => {
  it('«بقية اليوم» and «مواعيدك القادمة»: white alone, the pile from two', async () => {
    const days = [
      [day([ZIAD, HAMZA], { hero: HERO }), 1, 'surface'],
      [day([ZIAD, HAMZA, MALIK], { hero: HERO }), 2, 'pile-top'],
      [day([], { next: ZIAD, upcoming: [HAMZA] }), 1, 'surface'],
      [day([], { next: ZIAD, upcoming: [HAMZA, MALIK] }), 2, 'pile-top'],
    ] as const;
    for (const [answer, count, tone] of days) {
      queries.removeQueries({ queryKey: ['teacher'] });
      today().mockResolvedValue(answer);
      const rendered = await renderIn('rtl', home());
      await waitFor(() => expect(cardTones(rendered)).toHaveLength(count));
      expect(cardTones(rendered)[0]).toBe(colour('light', tone));
      await rendered.unmount();
    }
  });
});

describe('«يوم بلا حلقات» (te19)', () => {
  const NEXT = session(4, 'يوسف أحمد', '2026-12-12T16:00:00.000Z', 45, 3, 8);
  const AFTER = [
    session(5, 'عمر حسن', '2026-12-15T18:00:00.000Z', 45, 3, 8),
    session(6, 'زياد سامي', '2026-12-16T14:00:00.000Z', 60, 5, 12),
  ];

  it('the next session as the hero, with its day, «بعد 3 أيام» and its place; no early-join line', async () => {
    today().mockResolvedValue(day([], { next: NEXT, upcoming: AFTER }));
    const rendered = await renderIn('rtl', home());
    expect(await screen.findByText('حلقتك القادمة')).toBeTruthy();
    const texts = textsOf(rendered);
    expect(texts).toContain('بعد 3 أيام');
    expect(texts).toContain(formatWeekdayDate(NEXT.startsAt, CAIRO, 'ar'));
    expect(texts).toContain(
      `${unmarked(formatTime(NEXT.startsAt, CAIRO, 'ar'))} – ${unmarked(formatTime(NEXT.endsAt, CAIRO, 'ar'))}`,
    );
    expect(texts).toEqual(expect.arrayContaining(['يوسف أحمد', 'الحلقة 4 من 8']));
    expect(texts.some((text) => text.startsWith('يتاح الدخول'))).toBe(false);
    await fireEvent.press(screen.getByText('يوسف أحمد'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(teacher)/sessions/[id]',
      params: { id: NEXT.sessionId },
    });
  });

  it('«مواعيدك القادمة»: the date tile, «{اليوم} · {الوقت}», «{المسار} · {الطالب}»', async () => {
    today().mockResolvedValue(day([], { next: NEXT, upcoming: AFTER }));
    const rendered = await renderIn('rtl', home());
    expect(await screen.findByText('مواعيدك القادمة')).toBeTruthy();
    const texts = textsOf(rendered);
    expect(texts).toEqual(expect.arrayContaining(['15', '16', 'ديسمبر']));
    const track = unmarked(translate('ar', 'student.discovery.tabs.recitation'));
    for (const one of AFTER) {
      const weekday = formatWeekday(weekdayIn(one.startsAt, CAIRO), 'ar');
      expect(texts).toContain(`${weekday} · ${unmarked(formatTime(one.startsAt, CAIRO, 'ar'))}`);
      expect(texts).toContain(`${track} · ${one.student.displayName}`);
    }
  });
});

describe('«مطلوب منك» (te17)', () => {
  it('a move on one line, from its time to the new one, «… نقل حلقة واحدة»', async () => {
    const { enrollmentId, student, summary, placed: _placed, ...listed } = MALIK;
    const to = '2026-12-14T18:00:00.000Z';
    today().mockResolvedValue(
      day([ZIAD], {
        hero: HERO,
        required: [
          {
            kind: 'answer_move',
            enrollmentId,
            student,
            summary,
            session: listed,
            requested: { startsAt: to, timezone: CAIRO },
            dueAt: '2026-12-09T07:00:00.000Z',
          },
        ],
      }),
    );
    const rendered = await renderIn('rtl', home());
    expect(await screen.findByText('الرد على طلب نقل حلقة واحدة')).toBeTruthy();
    const at = (instant: string) =>
      `${formatWeekdayDate(instant, CAIRO, 'ar')} ${unmarked(formatTime(instant, CAIRO, 'ar'))}`;
    expect(textsOf(rendered)).toContain(`مالك إبراهيم · حلقة ${at(MALIK.startsAt)} إلى ${at(to)}`);
    expect(screen.queryByText('الجديد')).toBeNull();
  });
});
