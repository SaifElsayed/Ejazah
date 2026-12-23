// T051 (FR-391, FR-393; screens.md §14): the teacher's «اليوم» against its boards, in both languages.
// The day's date and its line (the sessions, their hours and the teacher's city), what is done and
// what is left today, and the agenda by start: each row with its time in the session's own zone,
// the student, the package line, and a badge once the session has an outcome; a row in another zone
// than the teacher's also says it there (ADR 0009 D5). A day without sessions is `TeacherHomeEmpty`
// with the same date and line. The screen decides only on what it read since it opened (the owner's
// decision of 2026-11-04; T086): a failed read on opening is the retry state, never the earlier
// answer cached; offline, the cached day stays under the offline banner (002:T138).
// 003:T139 (SRS DEC-134; FR-391, FR-415; the notes items 16, 17, 50ح, 55): the new «اليوم». The greeting
// «السلام عليكم يا شيخ/يا معلمة {الاسم}» over the date only; «مطلوب منك», 3 and «عرض الكل (n)»; the
// hero, green with «دخول الحلقة» only at join time; the day's finished sessions in one grey line «تمت
// اليوم: …»; «مواعيدك القادمة», the 3 after the hero on every day (002:T282); a day with no session «{التاريخ} · لا حلقات اليوم», «حلقتك القادمة» and
// «مواعيدك القادمة», exactly 3, no link and no availability button.
// R3 (005:T020's follow-up of #148 Saif r1; Q-4′ (b)): the home is reached only once the teacher is
// approved, and each time it opens it asks for pushes (the system answers without a prompt once
// the teacher has decided) and registers the device's token.
import type {
  MeOutput,
  TeacherHomeRow,
  TeacherTodayOutput,
  TeacherTodaySession,
} from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Text } from 'react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import {
  formatCalendarWeekdayDate,
  formatDate,
  formatTime,
  formatWeekday,
  formatWeekdayDate,
  weekdayIn,
} from '../../../lib/formatters';
import { firstNameOf } from '../../../lib/party';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import type { PushBinding } from '../../shared/push';
import { RequiredAll, TEACHER_TODAY_QUERY_KEY, TeacherHome } from './index';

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

const TOKEN = 'ExponentPushToken[device-1]';
const mockAsk = jest.fn(async () => false);
const mockToken = jest.fn(async (): Promise<string | null> => TOKEN);
/** The bound binding: a fake whose answer each case sets (refused unless a case allows it). */
jest.mock('../../shared/push/binding', () => {
  const actual = jest.requireActual<typeof import('../../shared/push/binding')>(
    '../../shared/push/binding',
  );
  const bound: PushBinding = { ask: () => mockAsk(), token: () => mockToken() };
  return { ...actual, pushBinding: bound };
});

const CAIRO = 'Africa/Cairo';
const DUBAI = 'Asia/Dubai';
const QURAN = {
  id: '0193a6f0-0000-7000-8000-0000000000a1',
  nameAr: 'حفظ القرآن',
  nameEn: 'Quran memorization',
};

function session(
  enrollment: string,
  student: string,
  of: { n: number; total: number; minutes: 30 | 45 | 60; startsAt: string; endsAt: string },
  status: TeacherTodaySession['status'] = 'scheduled',
  timezone = CAIRO,
): TeacherTodaySession {
  return {
    enrollmentId: `0193a6f0-0000-7000-8000-0000000000${enrollment}`,
    student: {
      studentId: '0193a6f0-0000-7000-8000-0000000000b9',
      displayName: student,
      displayNameOrNull: student,
      deleted: false,
    },
    summary: {
      subject: QURAN,
      track: 'recitation',
      sessionCount: of.total,
      sessionDurationMinutes: of.minutes,
    },
    sessionId: `0193a6f0-0000-7000-8000-0000000006${String(of.n).padStart(2, '0')}`,
    sequenceNumber: of.n,
    localDate: '2026-11-04',
    startTimeLocal: '00:00',
    timezone,
    startsAt: of.startsAt,
    endsAt: of.endsAt,
    status,
    pendingCancellation: false,
    disputed: false,
  };
}

/** Another of the day's sessions, its own student and enrollment, at `hour` (UTC) for 45 minutes. */
function later(index: number, hour: number): TeacherTodaySession {
  const at = (minutes: number) =>
    `2026-11-04T${String(hour).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00.000Z`;
  return {
    ...session(`f${index}`, `طالب ${index}`, {
      n: 10 + index,
      total: 20,
      minutes: 45,
      startsAt: at(0),
      endsAt: at(45),
    }),
    student: {
      studentId: `0193a6f0-0000-7000-8000-0000000007${String(index).padStart(2, '0')}`,
      displayName: `طالب ${index}`,
      displayNameOrNull: `طالب ${index}`,
      deleted: false,
    },
  };
}

const DONE = session(
  'e1',
  'عبد الرحمن علي',
  {
    n: 6,
    total: 8,
    minutes: 45,
    startsAt: '2026-11-04T07:00:00.000Z',
    endsAt: '2026-11-04T07:45:00.000Z',
  },
  'done',
);
const NEXT = session('e2', 'نور سمير', {
  n: 4,
  total: 12,
  minutes: 60,
  startsAt: '2026-11-04T12:00:00.000Z',
  endsAt: '2026-11-04T13:00:00.000Z',
});
const day = (
  sessions: readonly TeacherTodaySession[],
  more: Partial<TeacherTodayOutput> = {},
): TeacherTodayOutput => ({
  localDate: '2026-11-04',
  timezone: CAIRO,
  sessions: [...sessions],
  ...more,
});
/** NEXT as the hero, its join opening 2 minutes before it. */
const HERO = { ...NEXT, join: { opensAt: '2026-11-04T11:58:00.000Z', closesAt: NEXT.endsAt } };

const male: MeOutput = {
  userId: '0193a6f0-0000-7000-8000-000000000002',
  role: 'teacher',
  displayName: 'أحمد سالم',
  email: 'ahmad@example.com',
  gender: 'male',
  dateOfBirth: '1980-03-12',
  preferredLanguage: 'ar',
  timezone: CAIRO,
  signInMethod: 'google',
  memberSince: '2026-02-02T09:00:00Z',
  accountStatus: 'active',
  landing: 'teacher_home',
};
const female: MeOutput = { ...male, displayName: 'هدى علي', gender: 'female' };

/** A row of «مطلوب منك» about NEXT's enrollment, due at `dueAt`. */
const row = (kind: TeacherHomeRow['kind'], dueAt: string, withSession = false): TeacherHomeRow => ({
  kind,
  enrollmentId: NEXT.enrollmentId,
  student: NEXT.student,
  summary: NEXT.summary,
  ...(withSession
    ? {
        session: {
          sessionId: NEXT.sessionId,
          sequenceNumber: NEXT.sequenceNumber,
          localDate: NEXT.localDate,
          startTimeLocal: NEXT.startTimeLocal,
          timezone: NEXT.timezone,
          startsAt: NEXT.startsAt,
          endsAt: NEXT.endsAt,
          status: NEXT.status,
          pendingCancellation: false,
          disputed: false,
        },
      }
    : {}),
  dueAt,
});
const OFFER = row('write_offer', '2026-11-04T21:00:00.000Z');
const MOVE = row('answer_move', '2026-11-05T07:00:00.000Z', true);
const CHANGE = row('answer_time_change', '2026-11-06T09:00:00.000Z');
const FOURTH = { ...CHANGE, dueAt: '2026-11-07T09:00:00.000Z' };

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: Record<string, string | number>) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);
const city = (direction: Direction, zone = CAIRO) => cityOf(zone, localeOf(direction)) ?? zone;
const track = (direction: Direction) => said(direction, 'common.track.recitation');
/** The owner's six subject-name lines (a), 003:T135: a row names its package by the track. */
const rowTrack = (direction: Direction) => said(direction, 'student.discovery.tabs.recitation');
/** 002:T282: a card of «مواعيدك القادمة»: «{اليوم} · {الوقت}» in the session's zone. */
const cardTitle = (direction: Direction, of: TeacherTodaySession, zone = CAIRO) =>
  said(direction, 'common.format.dateTime', {
    date: formatWeekday(weekdayIn(of.startsAt, zone), localeOf(direction)),
    time: formatTime(of.startsAt, zone, localeOf(direction)),
  });
/** Its second line: «{الباقة} · {الطالب}». */
const cardLine = (
  direction: Direction,
  student: string,
  packageName: string = rowTrack(direction),
) => said(direction, 'teacher.today.upcomingLine', { track: packageName, student });
const HAFS = {
  id: '0193a6f0-0000-7000-8000-0000000000f1',
  nameAr: 'حفص عن عاصم',
  nameEn: 'Hafs from Asim',
};
const greeting = (direction: Direction, me: MeOutput) =>
  said(direction, 'teacher.today.greeting', {
    gender: me.gender,
    name: firstNameOf(me.displayName),
  });
const when = (direction: Direction, instant: string) =>
  said(direction, 'common.format.dateTime', {
    date: formatWeekdayDate(instant, CAIRO, localeOf(direction)),
    time: formatTime(instant, CAIRO, localeOf(direction)),
  });

let queries: QueryClient;
const withQueries = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);
const home = withQueries(() => <TeacherHome notice={<Text>notice</Text>} />);
const today = () => mockApi.api.teacher.today.query;

beforeEach(() => {
  mockApi = fakeApi();
  mockAsk.mockReset();
  mockAsk.mockResolvedValue(false);
  mockToken.mockClear();
  mockPush.mockReset();
  mockNavigate.mockReset();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, male);
});
afterEach(async () => {
  await cleanup();
  onlineManager.setOnline(true);
  queries.clear();
  jest.useRealTimers();
});

describe('TeacherHome (003:T139; FR-391, FR-415)', () => {
  it('greets the teacher by name over the date only, «يا شيخ» or «يا معلمة» by the teacher’s gender', async () => {
    today().mockResolvedValue(day([DONE, NEXT], { hero: HERO }));
    for (const me of [male, female]) {
      queries.setQueryData(ME_QUERY_KEY, me);
      await inBothDirections(home, async (_rendered, direction) => {
        expect(await screen.findByText(greeting(direction, me))).toBeTruthy();
        expect(
          screen.getByText(formatCalendarWeekdayDate('2026-11-04', localeOf(direction))),
        ).toBeTruthy();
        expect(screen.getByText('notice')).toBeTruthy();
        // The date only: no count, hours or city, no tiles, no page title.
        expect(
          screen.queryByRole('header', { name: said(direction, 'teacher.today.title') }),
        ).toBeNull();
        expect(screen.queryByText(said(direction, 'teacher.today.stats.remaining'))).toBeNull();
        expect(screen.queryByText(new RegExp(city(direction)))).toBeNull();
      });
    }
    expect(said('rtl', 'teacher.today.greeting', { gender: 'male', name: 'أحمد' })).toContain(
      'يا شيخ',
    );
    expect(said('rtl', 'teacher.today.greeting', { gender: 'female', name: 'هدى' })).toContain(
      'يا معلمة',
    );
  });

  // PR #185 r1, M16: the title a teacher wrote in the name is said once.
  it('greets a teacher whose name holds the title without saying it twice', async () => {
    today().mockResolvedValue(day([DONE, NEXT], { hero: HERO }));
    queries.setQueryData(ME_QUERY_KEY, { ...female, displayName: 'المعلمة هدى سالم' });
    await renderIn('rtl', home());
    expect(
      await screen.findByText(
        said('rtl', 'teacher.today.greeting', { gender: 'female', name: 'هدى' }),
      ),
    ).toBeTruthy();
  });

  // 002:T282 (SRS DEC-185): as the student's home, the server's 3 after the hero, today's or later days'.
  it('the finished one in the grey line, the hero, and «مواعيدك القادمة» as the server answers it, across days', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-04T10:00:00Z') });
    const rest = [13, 14, 15, 16].map((hour, index) => later(index + 1, hour));
    const tomorrow: TeacherTodaySession = {
      ...later(9, 14),
      localDate: '2026-11-05',
      startsAt: '2026-11-05T14:00:00.000Z',
      endsAt: '2026-11-05T14:45:00.000Z',
    };
    const upcoming = [...rest.slice(0, 2), tomorrow];
    today().mockResolvedValue(day([DONE, NEXT, ...rest], { hero: HERO, upcoming }));
    await inBothDirections(home, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'teacher.today.upcoming'))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'teacher.today.done.line', {
            sessions: said(direction, 'teacher.today.done.entry', {
              name: DONE.student.displayName,
              time: formatTime(DONE.startsAt, CAIRO, localeOf(direction)),
            }),
          }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'teacher.today.next'))).toBeTruthy();
      // 002:T243: the hero's student and track.
      expect(screen.getAllByText(NEXT.student.displayName)).toHaveLength(1);
      expect(screen.getByText(track(direction))).toBeTruthy();
      for (const one of upcoming) {
        expect(screen.getByText(cardTitle(direction, one))).toBeTruthy();
        expect(screen.getByText(cardLine(direction, one.student.displayName))).toBeTruthy();
      }
      // No other of the day, and the finished one is no card of its own.
      for (const one of [DONE, ...rest.slice(2)]) {
        expect(screen.queryByText(cardTitle(direction, one))).toBeNull();
      }
    });
  });

  it('with none left today: the next day’s session in the hero, the 3 after it, and the grey line', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-04T18:00:00Z') });
    const next: TeacherTodaySession = {
      ...later(1, 14),
      localDate: '2026-11-05',
      startsAt: '2026-11-05T14:00:00.000Z',
      endsAt: '2026-11-05T14:45:00.000Z',
    };
    const after = { ...later(2, 15), startsAt: '2026-11-06T15:00:00.000Z' };
    today().mockResolvedValue(day([DONE], { next, upcoming: [after] }));
    await inBothDirections(home, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'teacher.today.next'))).toBeTruthy();
      expect(screen.getByText(next.student.displayName)).toBeTruthy();
      expect(screen.getByText(cardTitle(direction, after))).toBeTruthy();
      expect(screen.getByText(new RegExp(DONE.student.displayName))).toBeTruthy();
      expect(screen.queryByText(said(direction, 'session.pre.join'))).toBeNull();
    });
  });

  it('draws a deleted student by the stand-in text', async () => {
    const deleted: TeacherTodaySession = {
      ...later(1, 14),
      student: {
        studentId: '0193a6f0-0000-7000-8000-0000000000b9',
        displayName: '',
        displayNameOrNull: null,
        deleted: true,
      },
    };
    today().mockResolvedValue(day([NEXT, deleted], { hero: HERO, upcoming: [deleted] }));
    await inBothDirections(home, async (_rendered, direction) => {
      const student = said(direction, 'common.party.deletedStudent');
      expect(await screen.findByText(cardLine(direction, student))).toBeTruthy();
    });
  });

  // R3 integration, the owner's six subject-name lines (a) (003:T135, FR-358 as amended): a row of
  // the day names an ijazah-track package «إجازة برواية …» by its riwaya of the list, never its subject.
  it('names a row’s ijazah-track package «إجازة برواية …», never its subject', async () => {
    const other = later(1, 14);
    const ijazah: TeacherTodaySession = {
      ...other,
      summary: { ...other.summary, track: 'ijazah_track', riwaya: HAFS },
    };
    today().mockResolvedValue(day([NEXT, ijazah], { hero: HERO, upcoming: [ijazah] }));
    await inBothDirections(home, async (_rendered, direction) => {
      const named = said(direction, 'common.format.ijazahIn', {
        riwaya: direction === 'rtl' ? HAFS.nameAr : HAFS.nameEn,
      });
      expect(
        await screen.findByText(cardLine(direction, ijazah.student.displayName, named)),
      ).toBeTruthy();
    });
  });

  it('opens the enrollment from a card of «مواعيدك القادمة»', async () => {
    const other = later(1, 14);
    today().mockResolvedValue(day([NEXT, other], { hero: HERO, upcoming: [other] }));
    await renderIn('rtl', home());
    await fireEvent.press(await screen.findByText(cardTitle('rtl', other)));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(teacher)/students/[enrollmentId]',
      params: { enrollmentId: other.enrollmentId },
    });
  });

  it('says a session of another zone in the teacher’s too (ADR 0009 D5)', async () => {
    const away = { ...later(1, 14), timezone: DUBAI };
    today().mockResolvedValue(day([NEXT, away], { hero: HERO, upcoming: [away] }));
    await inBothDirections(home, async (_rendered, direction) => {
      expect(await screen.findByText(cardTitle(direction, away, DUBAI))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'teacher.students.inViewerZone', {
            date: formatDate(away.startsAt, CAIRO, localeOf(direction)),
            time: formatTime(away.startsAt, CAIRO, localeOf(direction)),
            city: city(direction),
          }),
          { exact: false },
        ),
      ).toBeTruthy();
    });
  });

  describe('the hero', () => {
    it('before its join: the session, the student and the track, opening the session, no join', async () => {
      jest.useFakeTimers({ now: new Date('2026-11-04T10:00:00Z') });
      today().mockResolvedValue(day([NEXT], { hero: HERO }));
      await inBothDirections(home, async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'teacher.today.next'))).toBeTruthy();
        expect(screen.getByText(NEXT.student.displayName)).toBeTruthy();
        expect(screen.getByText(track(direction))).toBeTruthy();
        expect(screen.queryByText(said(direction, 'session.pre.join'))).toBeNull();
      });
      await renderIn('rtl', home());
      await fireEvent.press(await screen.findByText(ar('teacher.today.next')));
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(teacher)/sessions/[id]',
        params: { id: NEXT.sessionId },
      });
    });

    it('at join time «دخول الحلقة» inside it, opening the room', async () => {
      jest.useFakeTimers({ now: new Date('2026-11-04T12:05:00Z') });
      today().mockResolvedValue(day([NEXT], { hero: HERO }));
      await renderIn('rtl', home());
      await fireEvent.press(await screen.findByRole('button', { name: ar('session.pre.join') }));
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(teacher)/sessions/room',
        params: { id: NEXT.sessionId },
      });
    });

    it('none once the day’s sessions are over and none is ahead: the grey line alone', async () => {
      today().mockResolvedValue(day([DONE]));
      await renderIn('rtl', home());
      expect(await screen.findByText(greeting('rtl', male))).toBeTruthy();
      expect(screen.queryByText(ar('teacher.today.next'))).toBeNull();
      expect(screen.queryByText(ar('teacher.today.upcoming'))).toBeNull();
      expect(screen.getByText(new RegExp(DONE.student.displayName))).toBeTruthy();
    });
  });

  describe('«مطلوب منك» (FR-415)', () => {
    // 006:T079 (SRS DEC-183): an offer whose time is open has no «اكتب قبل…».
    it.each([
      ['before it is late', '2026-11-04T10:00:00Z', false],
      ['once it is late', '2026-11-04T21:00:01Z', true],
    ] as const)('an offer with no limit, %s: no deadline is said', async (_name, now, late) => {
      jest.useFakeTimers({ now: new Date(now) });
      today().mockResolvedValue(
        day([NEXT], { hero: HERO, required: [{ ...OFFER, openEnded: true }] }),
      );
      await inBothDirections(home, async (_rendered, direction) => {
        await screen.findByText(said(direction, 'teacher.today.required.kind.write_offer'));
        expect(
          screen.queryByText(
            said(direction, 'teacher.today.required.due.write', {
              when: when(direction, OFFER.dueAt),
            }),
          ),
        ).toBeNull();
        expect(
          screen.queryByText(said(direction, 'teacher.today.required.due.late')) !== null,
        ).toBe(late);
      });
    });

    it('four rows: the first 3 in the server’s order, and «عرض الكل (4)» opens the page of all', async () => {
      jest.useFakeTimers({ now: new Date('2026-11-04T10:00:00Z') });
      today().mockResolvedValue(
        day([NEXT], { hero: HERO, required: [OFFER, MOVE, CHANGE, FOURTH] }),
      );
      await inBothDirections(home, async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.today.required.title')),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.today.required.kind.write_offer')),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'teacher.today.required.due.write', {
              when: when(direction, OFFER.dueAt),
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'teacher.today.required.due.answer', {
              when: when(direction, MOVE.dueAt),
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getAllByText(said(direction, 'teacher.today.required.kind.answer_time_change')),
        ).toHaveLength(1);
        expect(
          screen.queryByText(
            said(direction, 'teacher.today.required.due.answer', {
              when: when(direction, FOURTH.dueAt),
            }),
          ),
        ).toBeNull();
      });
      await renderIn('rtl', home());
      await fireEvent.press(
        await screen.findByRole('link', { name: ar('teacher.today.required.all', { count: 4 }) }),
      );
      // 002:T266 (M21, P66): a page of its own; no sheet over the day.
      expect(mockPush).toHaveBeenLastCalledWith('/(teacher)/required');
    });

    it('the page: every row in the day’s order, each opening its target (M21, P66)', async () => {
      jest.useFakeTimers({ now: new Date('2026-11-04T10:00:00Z') });
      today().mockResolvedValue(
        day([NEXT], { hero: HERO, required: [OFFER, MOVE, CHANGE, FOURTH] }),
      );
      const page = () => (
        <QueryClientProvider client={queries}>
          <RequiredAll />
        </QueryClientProvider>
      );
      await inBothDirections(page, async (_rendered, direction) => {
        expect(
          await screen.findByText(
            said(direction, 'teacher.today.required.due.answer', {
              when: when(direction, FOURTH.dueAt),
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByRole('header', { name: said(direction, 'teacher.today.required.title') }),
        ).toBeTruthy();
        expect(
          screen.getAllByText(said(direction, 'teacher.today.required.kind.answer_time_change')),
        ).toHaveLength(2);
      });
      await renderIn('rtl', page());
      await fireEvent.press(await screen.findByText(ar('teacher.today.required.kind.answer_move')));
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/(teacher)/sessions/[id]',
        params: { id: NEXT.sessionId },
      });
    });

    it('the page once the last one is done: nothing is left, in words (T269)', async () => {
      today().mockResolvedValue(day([NEXT], { hero: HERO, required: [] }));
      const page = () => (
        <QueryClientProvider client={queries}>
          <RequiredAll />
        </QueryClientProvider>
      );
      await inBothDirections(page, async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.today.required.none')),
        ).toBeTruthy();
      });
    });

    // Review 3, L2-1 (the owner, 2026-12-23): a student's claim that the assessment did not happen.
    describe('a student’s «did not happen» claim', () => {
      const CLAIM = {
        enrollmentId: DONE.enrollmentId,
        sessionId: DONE.sessionId,
        startsAt: DONE.startsAt,
        student: DONE.student,
        answerBy: '2026-11-04T22:00:00.000Z',
      };

      it('one row, worded by the student’s gender, its button opening the session’s page', async () => {
        jest.useFakeTimers({ now: new Date('2026-11-04T10:00:00Z') });
        today().mockResolvedValue(
          day([NEXT], { hero: HERO, required: [], assessmentClaimsWaiting: [CLAIM] }),
        );
        await inBothDirections(home, async (_rendered, direction) => {
          expect(
            await screen.findByText(
              said(direction, 'teacher.today.required.notHeld.title', {
                name: DONE.student.displayName ?? '',
                gender: male.gender,
              }),
            ),
          ).toBeTruthy();
          expect(
            screen.getByText(
              said(direction, 'teacher.today.required.due.answer', {
                when: when(direction, CLAIM.answerBy),
              }),
            ),
          ).toBeTruthy();
        });
        await renderIn('rtl', home());
        expect(
          await screen.findByText(/^يقول .?عبد الرحمن علي.? إن حلقة التقييم لم تتم$/u),
        ).toBeTruthy();
        await fireEvent.press(screen.getByRole('button', { name: 'الرد على الطلب' }));
        expect(mockPush).toHaveBeenLastCalledWith({
          pathname: '/(teacher)/sessions/[id]',
          params: { id: DONE.sessionId },
        });
        await cleanup();
        queries.clear();
        queries.setQueryData(ME_QUERY_KEY, female);
        await renderIn('rtl', home());
        expect(
          await screen.findByText(/^تقول .?عبد الرحمن علي.? إن حلقة التقييم لم تتم$/u),
        ).toBeTruthy();
      });

      it('counts with the others and stands by its deadline, on the home and the page of all', async () => {
        jest.useFakeTimers({ now: new Date('2026-11-04T10:00:00Z') });
        today().mockResolvedValue(
          day([NEXT], {
            hero: HERO,
            required: [OFFER, MOVE, CHANGE],
            assessmentClaimsWaiting: [CLAIM],
          }),
        );
        await renderIn('rtl', home());
        expect(
          await screen.findByRole('link', {
            name: ar('teacher.today.required.all', { count: 4 }),
          }),
        ).toBeTruthy();
        // Second by its deadline: the offer, the claim, the move; the change is on the page of all.
        expect(screen.getByRole('button', { name: 'الرد على الطلب' })).toBeTruthy();
        expect(screen.getByText(ar('teacher.today.required.kind.answer_move'))).toBeTruthy();
        expect(screen.queryByText(ar('teacher.today.required.kind.answer_time_change'))).toBeNull();
        await cleanup();
        await renderIn(
          'rtl',
          <QueryClientProvider client={queries}>
            <RequiredAll />
          </QueryClientProvider>,
        );
        expect(await screen.findByRole('button', { name: 'الرد على الطلب' })).toBeTruthy();
        expect(screen.getByText(ar('teacher.today.required.kind.answer_time_change'))).toBeTruthy();
      });
    });

    it('3 rows or fewer: no «عرض الكل»; none: no section', async () => {
      today().mockResolvedValue(day([NEXT], { hero: HERO, required: [OFFER, MOVE, CHANGE] }));
      await renderIn('rtl', home());
      expect(await screen.findByText(ar('teacher.today.required.title'))).toBeTruthy();
      expect(screen.queryByText(ar('teacher.today.required.all', { count: 3 }))).toBeNull();
      await cleanup();
      queries.clear();
      queries.setQueryData(ME_QUERY_KEY, male);
      today().mockResolvedValue(day([NEXT], { hero: HERO, required: [] }));
      await renderIn('rtl', home());
      expect(await screen.findByText(greeting('rtl', male))).toBeTruthy();
      expect(screen.queryByText(ar('teacher.today.required.title'))).toBeNull();
    });

    // R3 integration (004:T090; FR-391's «with its new time»): a student's move request names the new
    // time it chose, in its own zone and the teacher's; a row without one names none.
    // 002:T243 (te17): on its one line, in the teacher's zone; both zones under it as they differ.
    it('a move row names its new time, in its zone and the teacher’s; none without one', async () => {
      const RIYADH = 'Asia/Riyadh';
      const NEW_AT = '2026-11-12T09:00:00.000Z';
      const timeIn = (direction: Direction, zone: string) =>
        said(direction, 'session.pre.timeIn', {
          date: formatWeekdayDate(NEW_AT, zone, localeOf(direction)),
          time: formatTime(NEW_AT, zone, localeOf(direction)),
          city: city(direction, zone),
        });
      today().mockResolvedValue(
        day([NEXT], {
          hero: HERO,
          required: [OFFER, { ...MOVE, requested: { startsAt: NEW_AT, timezone: RIYADH } }],
        }),
      );
      await inBothDirections(home, async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.today.required.kind.answer_move')),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'teacher.today.required.move', {
              student: NEXT.student.displayName,
              fromDate: formatWeekdayDate(NEXT.startsAt, CAIRO, localeOf(direction)),
              fromTime: formatTime(NEXT.startsAt, CAIRO, localeOf(direction)),
              toDate: formatWeekdayDate(NEW_AT, CAIRO, localeOf(direction)),
              toTime: formatTime(NEW_AT, CAIRO, localeOf(direction)),
            }),
          ),
        ).toBeTruthy();
        expect(screen.getByText(timeIn(direction, RIYADH))).toBeTruthy();
        expect(screen.getByText(timeIn(direction, CAIRO))).toBeTruthy();
      });
      await cleanup();
      queries.clear();
      queries.setQueryData(ME_QUERY_KEY, male);
      today().mockResolvedValue(day([NEXT], { hero: HERO, required: [OFFER, MOVE] }));
      await renderIn('rtl', home());
      expect(await screen.findByText(ar('teacher.today.required.kind.answer_move'))).toBeTruthy();
      expect(
        screen.getByText(
          ar('teacher.today.required.session', {
            student: NEXT.student.displayName,
            date: formatWeekdayDate(NEXT.startsAt, CAIRO, 'ar'),
          }),
        ),
      ).toBeTruthy();
    });

    it('a move opens its session, the offer its page (002:T244), a weekly-time change the enrollment', async () => {
      today().mockResolvedValue(day([NEXT], { hero: HERO, required: [OFFER, MOVE, CHANGE] }));
      await renderIn('rtl', home());
      await fireEvent.press(await screen.findByText(ar('teacher.today.required.kind.answer_move')));
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/(teacher)/sessions/[id]',
        params: { id: NEXT.sessionId },
      });
      for (const [kind, pathname] of [
        ['teacher.today.required.kind.write_offer', '/(teacher)/students/[enrollmentId]/offer'],
        ['teacher.today.required.kind.answer_time_change', '/(teacher)/students/[enrollmentId]'],
      ] as const) {
        await fireEvent.press(screen.getByText(ar(kind)));
        expect(mockPush).toHaveBeenLastCalledWith({
          pathname,
          params: { enrollmentId: NEXT.enrollmentId },
        });
      }
    });
  });

  describe('a day with no session', () => {
    const ahead = (index: number, date: string): TeacherTodaySession => ({
      ...later(index, 12),
      localDate: date,
      startsAt: `${date}T12:00:00.000Z`,
      endsAt: `${date}T12:45:00.000Z`,
    });
    const nextOne = ahead(1, '2026-11-05');
    const three = [ahead(2, '2026-11-06'), ahead(3, '2026-11-07'), ahead(4, '2026-11-08')];

    it('«{التاريخ} · لا حلقات اليوم», «حلقتك القادمة» and «مواعيدك القادمة», exactly 3 with no link', async () => {
      today().mockResolvedValue(day([], { next: nextOne, upcoming: three, required: [] }));
      await inBothDirections(home, async (_rendered, direction) => {
        expect(
          await screen.findByText(
            said(direction, 'teacher.today.dateEmpty', {
              date: formatCalendarWeekdayDate('2026-11-04', localeOf(direction)),
            }),
          ),
        ).toBeTruthy();
        expect(screen.getByText(greeting(direction, male))).toBeTruthy();
        expect(screen.getByText(said(direction, 'teacher.today.next'))).toBeTruthy();
        expect(screen.getByText(nextOne.student.displayName)).toBeTruthy();
        expect(screen.getByText(track(direction))).toBeTruthy();
        expect(screen.getByText(said(direction, 'teacher.today.upcoming'))).toBeTruthy();
        for (const one of three) {
          expect(screen.getByText(String(Number(one.localDate.slice(8))))).toBeTruthy();
          expect(
            screen.getByText(
              said(direction, 'teacher.today.upcomingLine', {
                track: rowTrack(direction),
                student: one.student.displayName,
              }),
            ),
          ).toBeTruthy();
        }
        expect(screen.getByText('notice')).toBeTruthy();
        expect(
          screen.queryByRole('button', {
            name: said(direction, 'teacher.today.empty.availability'),
          }),
        ).toBeNull();
        expect(
          screen.queryByText(said(direction, 'teacher.today.required.all', { count: 3 })),
        ).toBeNull();
      });
    });

    it('nothing ahead at all: the date line alone', async () => {
      today().mockResolvedValue(day([], { required: [], upcoming: [] }));
      await renderIn('rtl', home());
      expect(
        await screen.findByText(
          ar('teacher.today.dateEmpty', { date: formatCalendarWeekdayDate('2026-11-04', 'ar') }),
        ),
      ).toBeTruthy();
      expect(screen.queryByText(ar('teacher.today.next'))).toBeNull();
      expect(screen.queryByText(ar('teacher.today.upcoming'))).toBeNull();
    });
  });
});

describe('TeacherHome reads since it opened (the owner’s decision of 2026-11-04; T086)', () => {
  const emptyLine = () =>
    ar('teacher.today.dateEmpty', { date: formatCalendarWeekdayDate('2026-11-04', 'ar') });

  it('shows the retry state, not the earlier day cached, when the read on opening fails', async () => {
    queries.setQueryData(TEACHER_TODAY_QUERY_KEY, day([DONE]));
    today().mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', home());
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
    expect(screen.queryByText(new RegExp(DONE.student.displayName))).toBeNull();
    expect(screen.queryByText(emptyLine())).toBeNull();
    today().mockResolvedValue(day([NEXT], { hero: HERO }));
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.retry') }));
    expect(await screen.findByText(NEXT.student.displayName, { exact: false })).toBeTruthy();
  });

  it('does not decide on the cached day while its own read is on the way', async () => {
    queries.setQueryData(TEACHER_TODAY_QUERY_KEY, day([]));
    today().mockReturnValue(new Promise(() => undefined));
    await renderIn('rtl', home());
    expect(screen.queryByText(emptyLine())).toBeNull();
    expect(screen.queryByText(ar('common.state.loadError'))).toBeNull();
  });

  it('keeps the cached day under the offline banner with no connection (002:T138)', async () => {
    queries.setQueryData(
      TEACHER_TODAY_QUERY_KEY,
      day([NEXT, later(1, 14)], { hero: HERO, upcoming: [later(1, 14)] }),
    );
    onlineManager.setOnline(false);
    await renderIn('rtl', home());
    expect(screen.getByText(ar('common.state.offline'))).toBeTruthy();
    expect(screen.getByText(cardTitle('rtl', later(1, 14)))).toBeTruthy();
  });
});

describe('TeacherHome asks for pushes (Q-4′ (b); FR-623)', () => {
  const register = jest.fn(async (_input: unknown) => undefined);

  beforeEach(() => {
    register.mockReset();
    Object.assign(mockApi.api.account, { pushToken: { register: { mutate: register } } });
    mockAsk.mockResolvedValue(true);
  });

  it('asks once the home opens, and registers the device’s token', async () => {
    today().mockResolvedValue(day([NEXT, later(1, 14)], { hero: HERO, upcoming: [later(1, 14)] }));
    await renderIn('rtl', home());
    expect(await screen.findByText(cardTitle('rtl', later(1, 14)))).toBeTruthy();
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1));
    expect(mockAsk).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith({ token: TOKEN, platform: 'ios' });
  });

  it('asks on a day without sessions too, and once for the opening, however often it redraws', async () => {
    today().mockResolvedValue(day([]));
    await renderIn('rtl', home());
    expect(
      await screen.findByText(
        ar('teacher.today.dateEmpty', { date: formatCalendarWeekdayDate('2026-11-04', 'ar') }),
      ),
    ).toBeTruthy();
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1));
    today().mockResolvedValue(day([NEXT, later(1, 14)], { hero: HERO, upcoming: [later(1, 14)] }));
    await act(() => queries.invalidateQueries({ queryKey: TEACHER_TODAY_QUERY_KEY }));
    expect(await screen.findByText(cardTitle('rtl', later(1, 14)))).toBeTruthy();
    expect(mockAsk).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledTimes(1);
  });
});

// 005:T029 (FR-632; SRS DEC-142): the bell on the greeting's line, on a day with sessions and without.
describe('the bell on the teacher’s «اليوم» (005:T029)', () => {
  it.each([
    ['a day with sessions', day([DONE, NEXT], { hero: HERO })],
    ['a day with none', day([], { upcoming: [], required: [] })],
  ])('%s: its dot says something is unread, and it opens «الإشعارات»', async (_name, output) => {
    today().mockResolvedValue(output);
    mockApi.api.notifications.unreadCount.query.mockResolvedValue({ unread: 3 });
    await renderIn('rtl', home());
    await fireEvent.press(await screen.findByLabelText(ar('common.a11y.notificationsUnread')));
    expect(mockPush).toHaveBeenCalledWith('/(teacher)/notifications');
  });

  it('is not there with the switch off', async () => {
    today().mockResolvedValue(day([DONE, NEXT], { hero: HERO }));
    const config = await mockApi.value.client.publicConfig();
    queries.setQueryData(['platform', 'publicConfig'], { ...config, notificationCentre: false });
    mockApi.value.client.publicConfig.mockResolvedValue({ ...config, notificationCentre: false });
    await renderIn('rtl', home());
    expect(await screen.findByText(greeting('rtl', male))).toBeTruthy();
    expect(screen.queryByLabelText(ar('common.a11y.notifications'))).toBeNull();
  });
});
