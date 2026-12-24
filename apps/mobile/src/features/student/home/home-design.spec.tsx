// 002:T233 (diff A G7–G10; frames st23–st30, st66): the student's home in the new look.
//   - the hero (st24, st25, st28): the countdown pill on the label's line, «الدخول متاح الآن» at join
//     time; «اليوم» as the date on the session's day; the teacher's avatar, titled name and the track
//     badge; on the day, before the join opens, «يتاح الدخول قبل الموعد بدقيقتين» from the join period;
//   - «مواعيدك القادمة» (st24): T231's stacked date-tile cards, 3, no link; the teacher's time added
//     under a card when it differs (FR-393 as amended);
//   - «الرئيسية بلا اتصال بالإنترنت» (st29): the quiet line under the greeting, nothing else;
//   - «الرئيسية والاشتراك بانتظار العرض» (st30): the card «بانتظار عرض …» with the due day and
//     «تفاصيل الاشتراك», and «مواعيدك القادمة»'s empty state;
//   - «الرئيسية أول مرة» (st23): «كيف تبدأ» as a hero card with its title line, the tracks' rows with
//     their descriptions, each free teacher with «{tracks} · من {price} للحلقة».
import type {
  DiscoveryAvailableTeacher,
  EnrollmentsHomeOutput,
  ListedSession,
  MeOutput,
  StudentHomeHero,
  StudentHomeSession,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import {
  colour,
  inBothDirections,
  nodesOf,
  renderIn,
  styleOf,
  unmarked,
} from '../../../design/primitives/__tests__/harness';
import { tokens } from '../../../design/tokens';
import { type Locale, type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import {
  formatMonth,
  formatNumber,
  formatStudentPrice,
  formatTime,
  formatWeekday,
  formatWeekdayDate,
  weekdayIn,
} from '../../../lib/formatters';
import { firstNameOf } from '../../../lib/party';
import { fakeApi } from '../../shared/__tests__/api-double';
import { STUDENT_HOME_QUERY_KEY } from './api';
import { Main, StudentHomeEmpty } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockPush = jest.fn();
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockPush(route),
    navigate: (route: unknown) => mockNavigate(route),
  },
}));

jest.mock('../../shared/push/binding', () => {
  const actual = jest.requireActual<typeof import('../../shared/push/binding')>(
    '../../shared/push/binding',
  );
  return {
    ...actual,
    pushBinding: { ask: async () => false, token: async () => null },
    pushAllowed: async () => false,
  };
});

type Direction = 'rtl' | 'ltr';

const E1 = '0193a6f0-0000-7000-8000-0000000000e1';
const E2 = '0193a6f0-0000-7000-8000-0000000000e2';
const TEACHER_ID = '0193a6f0-0000-7000-8000-0000000000d1';
const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };
const NAME = 'هدى سالم';
const TEACHER_ZONE = 'Africa/Cairo';
const STUDENT_ZONE = 'Asia/Riyadh';
const sessionId = (n: number) => `0193a6f0-0000-7000-8000-${String(n).padStart(12, '0')}`;

const female: MeOutput = {
  userId: '0193a6f0-0000-7000-8000-000000000001',
  role: 'student',
  displayName: 'أمل حسن',
  email: 'amal@example.com',
  gender: 'female',
  dateOfBirth: '2004-03-12',
  preferredLanguage: 'ar',
  timezone: STUDENT_ZONE,
  signInMethod: 'google',
  memberSince: '2026-02-02T09:00:00Z',
  accountStatus: 'active',
  landing: 'student_home',
};

const teacher = {
  teacherId: TEACHER_ID,
  displayName: NAME,
  displayNameOrNull: NAME,
  deleted: false,
};
const summary = {
  subject: QURAN,
  track: 'ijazah_track' as const,
  sessionCount: 8,
  sessionDurationMinutes: 45 as const,
};

const sessionOf = (n: number, startsAt: string, endsAt: string): ListedSession => ({
  sessionId: sessionId(n),
  sequenceNumber: n,
  localDate: startsAt.slice(0, 10),
  startTimeLocal: '20:00',
  timezone: TEACHER_ZONE,
  startsAt,
  endsAt,
  status: 'scheduled',
  pendingCancellation: false,
  disputed: false,
});
const homeSession = (session: ListedSession, enrollmentId: string = E1): StudentHomeSession => ({
  ...session,
  enrollmentId,
  teacher,
  summary,
});

// Thursday 26 November, 21:00 in Riyadh (18:00 UTC); the join opens 2 minutes before.
const HERO_START = '2026-11-26T18:00:00Z';
const HERO_END = '2026-11-26T18:45:00Z';
const hero: StudentHomeHero = {
  ...homeSession(sessionOf(3, HERO_START, HERO_END)),
  placed: [
    { startsAt: '2026-11-12T18:00:00Z', status: 'done', counts: true },
    { startsAt: '2026-11-19T18:00:00Z', status: 'done', counts: true },
    { startsAt: HERO_START, status: 'scheduled', counts: false },
  ],
  join: { opensAt: '2026-11-26T17:58:00Z', closesAt: HERO_END },
};
const UPCOMING_STARTS = ['2026-11-27T18:00:00Z', '2026-11-30T18:00:00Z', '2026-12-05T18:00:00Z'];
const upcoming = UPCOMING_STARTS.map((startsAt, index) =>
  homeSession(
    sessionOf(index + 4, startsAt, startsAt.replace('18:00', '18:45')),
    index === 0 ? E2 : E1,
  ),
);
const home = (over: Partial<EnrollmentsHomeOutput> = {}): EnrollmentsHomeOutput => ({
  enrolled: true,
  required: [],
  hero,
  upcoming,
  ...over,
});

const localeOf = (direction: Direction): Locale => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
const titled = (direction: Direction) =>
  said(direction, 'common.party.titled', { gender: 'female', name: NAME });
const track = (direction: Direction) => said(direction, 'student.discovery.tabs.ijazahTrack');

/** The backgrounds of the session cards, each the one holding a date or a time tile. */
const cardTones = (rendered: Awaited<ReturnType<typeof renderIn>>) =>
  nodesOf(rendered)
    .filter(
      (node) =>
        styleOf(node)['borderRadius'] === tokens.radius.xl &&
        JSON.stringify(node).includes(`"minWidth":${tokens.size['date-tile']}`),
    )
    .map((node) => styleOf(node)['backgroundColor']);

let queries: QueryClient;
const within = (ui: ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui}</QueryClientProvider>
);
const answer = (output: EnrollmentsHomeOutput) =>
  mockApi.api.enrollments.home.query.mockResolvedValue(output);

beforeEach(() => {
  mockApi = fakeApi();
  mockPush.mockReset();
  mockNavigate.mockReset();
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, female);
});
afterEach(async () => {
  await cleanup();
  onlineManager.setOnline(true);
  queries.clear();
  jest.useRealTimers();
});

describe('the hero (st24, st25, st28)', () => {
  it('before its day: «بعد يومين» on the label’s line, the weekday date, the titled teacher and the track badge', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-24T09:00:00Z') });
    answer(home());
    await inBothDirections(within(<Main />), async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'student.home.nextSession'))).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'student.home.hero.in.days', { count: 2 })),
      ).toBeTruthy();
      expect(
        screen.getByText(formatWeekdayDate(HERO_START, STUDENT_ZONE, localeOf(direction))),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'student.home.hero.todayDate'))).toBeNull();
      // The teacher's name on a line of its own beside the avatar, the track its badge.
      expect(screen.getByText(titled(direction))).toBeTruthy();
      expect(screen.getAllByText(track(direction)).length).toBeGreaterThan(0);
      expect(
        screen.queryByText(said(direction, 'student.home.hero.joinEarly', { minutes: 2 })),
      ).toBeNull();
    });
  });

  it('on its day, before the join: «بعد 3 ساعات», «اليوم», and «يتاح الدخول قبل الموعد بدقيقتين» from the join period', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-26T15:00:00Z') });
    answer(home());
    await inBothDirections(within(<Main />), async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'student.home.hero.today'))).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'student.home.hero.in.hours', { count: 3 })),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.home.hero.todayDate'))).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'student.home.hero.joinEarly', { minutes: 2 })),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'session.pre.join'))).toBeNull();
    });
    // Within the hour: in minutes.
    await cleanup();
    jest.setSystemTime(new Date('2026-11-26T17:20:00Z'));
    await renderIn('rtl', within(<Main />)());
    expect(await screen.findByText(ar('student.home.hero.in.minutes', { count: 40 }))).toBeTruthy();
  });

  it('the join period’s own lead: five minutes says «بـ5 دقائق»', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-26T15:00:00Z') });
    answer(
      home({ hero: { ...hero, join: { opensAt: '2026-11-26T17:55:00Z', closesAt: HERO_END } } }),
    );
    await renderIn('rtl', within(<Main />)());
    expect(await screen.findByText(ar('student.home.hero.joinEarly', { minutes: 5 }))).toBeTruthy();
  });

  it('at join time: «الدخول متاح الآن» in place of the countdown, «اليوم», no caption, «دخول الحلقة»', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-26T18:05:00Z') });
    answer(home());
    await inBothDirections(within(<Main />), async (rendered, direction) => {
      expect(await screen.findByText(said(direction, 'student.home.hero.live'))).toBeTruthy();
      // The glow's frame is there before it lights: made anew by Android, it lost its round corners.
      const lit = nodesOf(rendered).filter(
        (node) =>
          ((styleOf(node)['boxShadow'] as unknown[] | undefined) ?? []).length > 0 &&
          styleOf(node)['borderRadius'] === tokens.radius.xl,
      );
      expect(lit.map(({ props }) => props['collapsable'])).toEqual([false]);
      expect(screen.getByText(said(direction, 'student.home.hero.todayDate'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'session.pre.join'))).toBeTruthy();
      expect(
        screen.queryByText(said(direction, 'student.home.hero.joinEarly', { minutes: 2 })),
      ).toBeNull();
    });
  });
});

describe('«مواعيدك القادمة» (st24)', () => {
  /** A card's lines: the day number over the month, the weekday and time, the package and teacher. */
  const cardOf = (direction: Direction, startsAt: string) => {
    const locale = localeOf(direction);
    // 21:00 in Riyadh on the UTC date's own day.
    const day = Number(startsAt.slice(8, 10));
    const month = Number(startsAt.slice(5, 7));
    return {
      day: formatNumber(day, locale),
      month: formatMonth(month, locale),
      title: said(direction, 'common.format.dateTime', {
        date: formatWeekday(weekdayIn(startsAt, STUDENT_ZONE), locale),
        time: formatTime(startsAt, STUDENT_ZONE, locale),
      }),
      caption: [
        said(direction, 'student.home.required.package', {
          track: track(direction),
          teacher: titled(direction),
        }),
        said(direction, 'student.home.upcoming.otherZone', {
          time: formatTime(startsAt, TEACHER_ZONE, locale),
          city: direction === 'rtl' ? 'القاهرة' : 'Cairo',
        }),
      ].join('\n'),
    };
  };

  it('the next 3 as stacked cards with a date tile, each opening its enrollment, no «عرض الكل»', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-24T09:00:00Z') });
    answer(home());
    await inBothDirections(within(<Main />), async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'student.home.upcoming.title'))).toBeTruthy();
      for (const startsAt of UPCOMING_STARTS) {
        const card = cardOf(direction, startsAt);
        expect(screen.getByText(card.title)).toBeTruthy();
        // The same package, teacher and teacher's time on the three cards.
        expect(screen.getAllByText(card.caption)).toHaveLength(3);
        expect(screen.getAllByText(card.month).length).toBeGreaterThan(0);
        expect(screen.getAllByText(card.day).length).toBeGreaterThan(0);
      }
      expect(screen.queryByText(said(direction, 'student.home.available.all'))).toBeNull();
    });
    await renderIn('rtl', within(<Main />)());
    await fireEvent.press(await screen.findByText(cardOf('rtl', UPCOMING_STARTS[0]!).title));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/(student)/enrollments/[id]',
      params: { id: E2 },
    });
  });

  it('one zone: no second time under the card', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-24T09:00:00Z') });
    queries.setQueryData(ME_QUERY_KEY, { ...female, timezone: TEACHER_ZONE });
    answer(home());
    await renderIn('rtl', within(<Main />)());
    expect(
      await screen.findAllByText(
        ar('student.home.required.package', { track: track('rtl'), teacher: titled('rtl') }),
      ),
    ).toHaveLength(3);
  });
});

describe('«مواعيدك القادمة» with one session (002:T273)', () => {
  it('is a white card; two are the pile', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-24T09:00:00Z') });
    for (const [count, tone] of [
      [1, 'surface'],
      [2, 'pile-top'],
    ] as const) {
      answer(home({ upcoming: upcoming.slice(0, count) }));
      const rendered = await renderIn('rtl', within(<Main />)());
      expect(await screen.findByText(ar('student.home.upcoming.title'))).toBeTruthy();
      expect(cardTones(rendered)[0]).toBe(colour('light', tone));
      expect(cardTones(rendered)).toHaveLength(count);
      await rendered.unmount();
      queries.removeQueries({ queryKey: STUDENT_HOME_QUERY_KEY });
    }
  });
});

describe('«الرئيسية بلا اتصال بالإنترنت» (st29)', () => {
  it('the cached home with the quiet line under the greeting, no banner, no retry, no «آخر تحديث»', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-25T09:30:00Z') });
    queries.setQueryData(STUDENT_HOME_QUERY_KEY, home());
    onlineManager.setOnline(false);
    await inBothDirections(within(<Main />), async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'student.home.offline'))).toBeTruthy();
      expect(screen.queryByText(said(direction, 'common.state.offline'))).toBeNull();
      expect(screen.queryByText(said(direction, 'common.action.retry'))).toBeNull();
      expect(screen.getByText(said(direction, 'student.home.nextSession'))).toBeTruthy();
    });
    expect(mockApi.api.enrollments.home.query).not.toHaveBeenCalled();
  });
});

describe('«الرئيسية والاشتراك بانتظار العرض» (st30)', () => {
  const OFFER_DUE = '2026-11-29T07:00:00Z';
  const waiting: EnrollmentsHomeOutput = {
    enrolled: true,
    required: [],
    upcoming: [],
    // 006:T079 (SRS DEC-183): with the limit an administrator set.
    awaitingOffer: {
      enrollmentId: E1,
      teacher,
      offerDueAt: OFFER_DUE,
      offerClosesAt: OFFER_DUE,
    },
  };
  const openTime = (reportedAt?: string): EnrollmentsHomeOutput => ({
    ...waiting,
    awaitingOffer: {
      enrollmentId: E1,
      teacher,
      offerDueAt: OFFER_DUE,
      ...(reportedAt === undefined ? {} : { reportedAt }),
    },
  });

  it.each([
    [
      'before it is late',
      '2026-11-28T09:00:00Z',
      undefined,
      'ترسل لك المعلمة عرضها، ونخبرك حين يصل.',
    ],
    [
      'once it is late',
      '2026-11-29T07:00:01Z',
      undefined,
      'لم يصلك عرض المعلمة بعد. يمكنك الإبلاغ عن تأخره من تفاصيل الاشتراك.',
    ],
    [
      'once reported',
      '2026-11-29T09:00:00Z',
      '2026-11-29T08:00:00Z',
      'وصل بلاغك إلى الإدارة، وذكّرنا المعلمة بإرسال العرض.',
    ],
  ] as const)(
    'an open time, %s: its own sentence, and no instant',
    async (_name, now, at, line) => {
      jest.useFakeTimers({ now: new Date(now) });
      answer(openTime(at));
      await renderIn('rtl', within(<Main />)());
      await screen.findByRole('button', { name: ar('student.home.awaitingOffer.details') });
      const drawn = screen
        .getAllByText(/./)
        .map((node) => unmarked([node.props.children].flat().join('')));
      expect(drawn).toContain(line);
      expect(drawn.some((text) => text.includes('قبل الأحد'))).toBe(false);
    },
  );

  // Deep review 3, L10-5: the owner's words, true whether the assessment was held, missed or none.
  it('the sentence says nothing of the assessment, to a student either way', () => {
    const line = (gender: 'female' | 'male') =>
      unmarked(
        ar('student.home.awaitingOffer.text', { gender, when: 'السبت، 26 ديسمبر · 1:00 م' }),
      );
    expect(line('male')).toBe('يرسل لك الشيخ عرضه قبل السبت، 26 ديسمبر · 1:00 م. نخبرك حين يصل.');
    expect(line('female')).toBe(
      'ترسل لك المعلمة عرضها قبل السبت، 26 ديسمبر · 1:00 م. نخبرك حين يصل.',
    );
  });

  it('a kept home whose due instant has passed names no past date', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-29T07:00:01Z') });
    answer(waiting);
    await renderIn('rtl', within(<Main />)());
    expect(
      await screen.findByRole('button', { name: ar('student.home.awaitingOffer.details') }),
    ).toBeTruthy();
    expect(screen.queryByText(/نخبرك حين يصل/)).toBeNull();
  });

  it('the card with the teacher, the due day and hour and «تفاصيل الاشتراك», then «مواعيدك القادمة» empty', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-28T09:00:00Z') });
    answer(waiting);
    await inBothDirections(within(<Main />), async (_rendered, direction) => {
      const locale = localeOf(direction);
      expect(
        await screen.findByText(
          said(direction, 'student.home.awaitingOffer.title', { teacher: titled(direction) }),
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'student.home.awaitingOffer.text', {
            gender: 'female',
            when: said(direction, 'common.format.dateTime', {
              date: formatWeekdayDate(OFFER_DUE, STUDENT_ZONE, locale),
              time: formatTime(OFFER_DUE, STUDENT_ZONE, locale),
            }),
          }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.home.upcoming.title'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.home.upcoming.emptyTitle'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.home.upcoming.emptyText'))).toBeTruthy();
    });
    await renderIn('rtl', within(<Main />)());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('student.home.awaitingOffer.details') }),
    );
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/(student)/enrollments/[id]',
      params: { id: E1 },
    });
  });

  it('none awaited: no card, and no empty «مواعيدك القادمة»', async () => {
    answer({ enrolled: true, required: [], upcoming: [] });
    await renderIn('rtl', within(<Main />)());
    expect(
      await screen.findByText(
        ar('student.home.greetingName', { name: firstNameOf(female.displayName) }),
      ),
    ).toBeTruthy();
    expect(screen.queryByText(ar('student.home.awaitingOffer.details'))).toBeNull();
    expect(screen.queryByText(ar('student.home.upcoming.emptyTitle'))).toBeNull();
  });
});

describe('«الرئيسية أول مرة» (st23)', () => {
  const student = { name: female.displayName, gender: 'female' as const, zone: STUDENT_ZONE };
  const SAR = { price: { currency: 'SAR' as const, amount_minor: 4_500 } };
  const AVAILABLE: DiscoveryAvailableTeacher[] = [
    {
      teacherId: '0193a6f0-0000-7000-8000-0000000000d2',
      displayName: 'مريم فؤاد',
      nearestSlot: { startsAt: '2026-11-25T17:00:00Z', timezone: TEACHER_ZONE },
      tracks: ['ijazah_track', 'recitation'],
      lowestPerSession: SAR,
    },
    {
      teacherId: '0193a6f0-0000-7000-8000-0000000000d3',
      displayName: 'سارة علي',
      nearestSlot: { startsAt: '2026-11-27T18:00:00Z', timezone: TEACHER_ZONE },
      tracks: ['recitation'],
    },
  ];

  it('«كيف تبدأ» as a hero card with «ثلاث خطوات حتى أول حلقة», and each track’s row with its description', async () => {
    await inBothDirections(
      within(<StudentHomeEmpty student={student} />),
      (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'student.home.start.title'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'student.home.start.heading'))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'student.discovery.tabs.ijazahTrack')),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'student.discovery.tabs.recitation'))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'student.home.tracks.ijazahText', { gender: 'female' })),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'student.home.tracks.recitationText', { gender: 'female' }),
          ),
        ).toBeTruthy();
      },
    );
    await renderIn('rtl', within(<StudentHomeEmpty student={student} />)());
    await fireEvent.press(screen.getByText(ar('student.discovery.tabs.recitation')));
    expect(mockNavigate).toHaveBeenLastCalledWith({
      pathname: '/(student)/(tabs)/discovery',
      params: { track: 'recitation' },
    });
  });

  it('a male student reads «شيخ» in the tracks’ descriptions', async () => {
    await renderIn('rtl', within(<StudentHomeEmpty student={{ ...student, gender: 'male' }} />)());
    expect(screen.getByText(ar('student.home.tracks.ijazahText', { gender: 'male' }))).toBeTruthy();
    expect(ar('student.home.tracks.ijazahText', { gender: 'male' })).toContain('شيخ');
    expect(ar('student.home.tracks.ijazahText', { gender: 'female' })).toContain('معلمة');
  });

  it('each free teacher titled, with «{tracks} · من {price} للحلقة», the price left out where none is answered', async () => {
    await inBothDirections(
      within(<StudentHomeEmpty student={student} available={AVAILABLE} />),
      (_rendered, direction) => {
        const locale = localeOf(direction);
        expect(
          screen.getByText(
            said(direction, 'common.party.titled', { gender: 'female', name: 'مريم فؤاد' }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'student.home.available.meta', {
              tracks: said(direction, 'student.home.available.tracks', { tracks: 'both' }),
              price: said(direction, 'student.home.available.from', {
                price: formatStudentPrice(SAR, locale),
              }),
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'student.home.available.tracks', { tracks: 'recitation' }),
          ),
        ).toBeTruthy();
      },
    );
  });
});
