// 003:T137 (SRS DEC-134; FR-390, FR-415, FR-416 as amended and new; the notes items 15–18, 47, 53,
// 54; Q2 (أ)): the student's home reads `enrollments.home`. From the top: the greeting by name and
// the date; «مطلوب منك», at most 3 rows and «عرض الكل (n)» opening them all, hidden when empty; the
// hero, the one nearest session, «حلقتك اليوم» on its day and «حلقتك القادمة» before, «الحلقة N من
// M» from T140's count, opening the session, and at join time «دخول الحلقة»; «مواعيدك القادمة», the
// next 3, hidden when none. With no enrollment the first-time home (`StudentHomeEmpty`). It decides
// only on an answer read since it opened (the owner's decision of 2026-11-04); with no connection,
// the cached home under the offline banner with the time it was read (`MainOffline`).
import type {
  EnrollmentsHomeOutput,
  ListedSession,
  MeOutput,
  StudentHomeHero,
  StudentHomeRow,
  StudentHomeSession,
} from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Text } from 'react-native';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { type Locale, type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { formatTime, formatWeekdayDate } from '../../../lib/formatters';
import { firstNameOf } from '../../../lib/party';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import type { PushBinding } from '../../shared/push';
import { STUDENT_HOME_QUERY_KEY } from './api';
import { Main, RequiredAll, StudentHomeEmpty } from './index';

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

// 002:T226 → T227: the phone's push, observed: whether it is allowed (no prompt), the system's prompt,
// and the token.
const mockAllowed = jest.fn(async () => false);
const mockAsk = jest.fn(async () => false);
const mockToken = jest.fn(async (): Promise<string | null> => 'ExponentPushToken[student-1]');
jest.mock('../../shared/push/binding', () => {
  const actual = jest.requireActual<typeof import('../../shared/push/binding')>(
    '../../shared/push/binding',
  );
  const bound: PushBinding = { ask: () => mockAsk(), token: () => mockToken() };
  return { ...actual, pushBinding: bound, pushAllowed: () => mockAllowed() };
});

type Direction = 'rtl' | 'ltr';

const E1 = '0193a6f0-0000-7000-8000-0000000000e1';
const E2 = '0193a6f0-0000-7000-8000-0000000000e2';
const TEACHER_ID = '0193a6f0-0000-7000-8000-0000000000d1';
const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };
// 002:T233: the bare name; the home titles it by the student's gender (T235's helper).
const TEACHER = 'هدى سالم';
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
const male: MeOutput = { ...female, displayName: 'يوسف أحمد', gender: 'male' };

const teacher = {
  teacherId: TEACHER_ID,
  displayName: TEACHER,
  displayNameOrNull: TEACHER,
  deleted: false,
};
const summary = {
  subject: QURAN,
  track: 'ijazah_track' as const,
  sessionCount: 8,
  sessionDurationMinutes: 45 as const,
};

/** A scheduled session starting at `startsAt` and ending at `endsAt`. */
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

const HERO_START = '2026-11-26T18:00:00Z';
const HERO_END = '2026-11-26T18:45:00Z';
const heroSession = sessionOf(3, HERO_START, HERO_END);
const hero: StudentHomeHero = {
  ...homeSession(heroSession),
  placed: [
    { startsAt: '2026-11-12T18:00:00Z', status: 'done', counts: true },
    { startsAt: '2026-11-19T18:00:00Z', status: 'done', counts: true },
    { startsAt: HERO_START, status: 'scheduled', counts: false },
  ],
  join: { opensAt: '2026-11-26T17:58:00Z', closesAt: HERO_END },
};
const upcoming = [
  homeSession(sessionOf(4, '2026-11-27T18:00:00Z', '2026-11-27T18:45:00Z'), E2),
  homeSession(sessionOf(5, '2026-12-03T18:00:00Z', '2026-12-03T18:45:00Z')),
  homeSession(sessionOf(6, '2026-12-10T18:00:00Z', '2026-12-10T18:45:00Z')),
];
const home = (over: Partial<EnrollmentsHomeOutput> = {}): EnrollmentsHomeOutput => ({
  enrolled: true,
  required: [],
  hero,
  upcoming,
  ...over,
});

/** «معلمون متاحون هذا الأسبوع» as `discovery.available` answers it. */
const AVAILABLE_TEACHERS = [
  {
    teacherId: '0193a6f0-0000-7000-8000-0000000000d4',
    displayName: 'المعلمة هدى سالم',
    nearestSlot: { startsAt: '2026-11-25T17:00:00Z', timezone: TEACHER_ZONE },
  },
  {
    teacherId: '0193a6f0-0000-7000-8000-0000000000d5',
    displayName: 'المعلمة مريم فؤاد',
    nearestSlot: { startsAt: '2026-11-27T18:00:00Z', timezone: TEACHER_ZONE },
  },
];

const PAY_BY = '2026-11-24T21:00:00Z';
const PICK_BY = '2026-11-25T09:00:00Z';
const MOVE_BY = '2026-11-25T15:00:00Z';
const CHANGE_BY = '2026-11-28T09:00:00Z';
const missed = sessionOf(2, '2026-11-19T18:00:00Z', '2026-11-19T18:45:00Z');
const moved = sessionOf(5, '2026-12-03T18:00:00Z', '2026-12-03T18:45:00Z');
const fourRows: StudentHomeRow[] = [
  { kind: 'pay_offer', enrollmentId: E2, teacher, summary, dueAt: PAY_BY },
  { kind: 'pick_makeup', enrollmentId: E1, teacher, summary, session: missed, dueAt: PICK_BY },
  { kind: 'answer_move', enrollmentId: E1, teacher, summary, session: moved, dueAt: MOVE_BY },
  { kind: 'answer_time_change', enrollmentId: E1, teacher, summary, dueAt: CHANGE_BY },
];

const localeOf = (direction: Direction): Locale => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
/** A deadline or a free time as the home says it: the day and the time in the student's zone. */
const at = (direction: Direction, instant: string) =>
  said(direction, 'common.format.dateTime', {
    date: formatWeekdayDate(instant, STUDENT_ZONE, localeOf(direction)),
    time: formatTime(instant, STUDENT_ZONE, localeOf(direction)),
  });
/** 002:T233: the teacher as the home names them, titled by the (female) student's gender. */
const titledTeacher = (direction: Direction) =>
  said(direction, 'common.party.titled', { gender: 'female', name: TEACHER });
// The owner's six subject-name lines (a), 003:T135: the package named by its track, «مسار الإجازة».
const ijazahTrack = (direction: Direction) => said(direction, 'student.discovery.tabs.ijazahTrack');
/** 002:T233: a line that opens with `start` (an upcoming card's caption adds the teacher's time). */
const opening = (start: string) => new RegExp('^' + start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const HAFS = {
  id: '0193a6f0-0000-7000-8000-0000000000f1',
  nameAr: 'حفص عن عاصم',
  nameEn: 'Hafs from Asim',
};
const inHafs = (direction: Direction) =>
  said(direction, 'common.format.ijazahIn', {
    riwaya: direction === 'rtl' ? HAFS.nameAr : HAFS.nameEn,
  });

let queries: QueryClient;
const within = (ui: ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui}</QueryClientProvider>
);
const answer = (output: EnrollmentsHomeOutput) =>
  mockApi.api.enrollments.home.query.mockResolvedValue(output);
/** Unmounts and starts again from an empty cache, the student's account read. */
const again = async () => {
  await cleanup();
  queries.clear();
  queries.setQueryData(ME_QUERY_KEY, female);
};

beforeEach(() => {
  mockApi = fakeApi();
  mockPush.mockReset();
  mockNavigate.mockReset();
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, female);
});
afterEach(async () => {
  // Unmounted before the cache is cleared, so no observer schedules a collection after it.
  await cleanup();
  onlineManager.setOnline(true);
  queries.clear();
  jest.useRealTimers();
});

describe('Main (003:T137)', () => {
  it('greets the student by name over today’s date, and reads `enrollments.home`', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-24T09:00:00Z') });
    answer(home());
    await inBothDirections(within(<Main />), async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'student.home.greetingName', { name: firstNameOf(female.displayName) }),
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(
          formatWeekdayDate('2026-11-24T09:00:00Z', STUDENT_ZONE, localeOf(direction)),
        ),
      ).toBeTruthy();
    });
    expect(mockApi.api.enrollments.home.query).toHaveBeenCalledWith({});
    expect(mockApi.api.enrollments.list.query).not.toHaveBeenCalled();
  });

  describe('«مطلوب منك» (FR-415)', () => {
    it('four rows waiting: the first 3 as the server orders them, and «عرض الكل (4)» opens the page of all', async () => {
      jest.useFakeTimers({ now: new Date('2026-11-24T09:00:00Z') });
      answer(home({ required: fourRows }));
      await inBothDirections(within(<Main />), async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'student.home.required.title')),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'student.home.required.kind.pay_offer')),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'student.home.required.due.pay', { when: at(direction, PAY_BY) }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'student.home.required.kind.pick_makeup')),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'student.home.required.due.pick', { when: at(direction, PICK_BY) }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'student.home.required.kind.answer_move')),
        ).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'student.home.required.kind.answer_time_change')),
        ).toBeNull();
        await fireEvent.press(
          screen.getByText(said(direction, 'student.home.required.all', { count: 4 })),
        );
        // 002:T266 (M21, P66): a page of its own; no sheet over the home.
        expect(mockPush).toHaveBeenLastCalledWith('/(student)/required');
        expect(
          screen.queryByText(said(direction, 'student.home.required.kind.answer_time_change')),
        ).toBeNull();
      });
    });

    it('the page: every row in the home’s order, each opening its target (M21, P66)', async () => {
      jest.useFakeTimers({ now: new Date('2026-11-24T09:00:00Z') });
      answer(home({ required: fourRows }));
      await inBothDirections(within(<RequiredAll />), async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'student.home.required.kind.answer_time_change')),
        ).toBeTruthy();
        expect(
          screen.getByRole('header', { name: said(direction, 'student.home.required.title') }),
        ).toBeTruthy();
        for (const kind of ['pay_offer', 'pick_makeup', 'answer_move'] as const) {
          expect(
            screen.getByText(said(direction, `student.home.required.kind.${kind}`)),
          ).toBeTruthy();
        }
        expect(
          screen.getByText(
            said(direction, 'student.home.required.due.answer', {
              when: at(direction, CHANGE_BY),
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'student.home.required.all', { count: 4 })),
        ).toBeNull();
      });
      await renderIn('rtl', within(<RequiredAll />)());
      await fireEvent.press(
        await screen.findByText(ar('student.home.required.kind.answer_time_change')),
      );
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/(student)/enrollments/[id]',
        params: { id: E1 },
      });
    });

    it('a payment comes before the claim and the name, on the home and on the page (P66)', async () => {
      jest.useFakeTimers({ now: new Date('2026-11-24T09:00:00Z') });
      answer(
        home({
          required: fourRows,
          assessmentClaimWaiting: {
            enrollmentId: E1,
            sessionId: missed.sessionId,
            startsAt: missed.startsAt,
            teacher,
            answerBy: '2026-11-26T10:00:00Z',
          },
          certificateNameWanted: { enrollmentId: E2, teacher },
        }),
      );
      const order = [
        'student.home.required.kind.pay_offer',
        'student.home.required.kind.answer_not_held',
        'student.home.required.certificateName',
        'student.home.required.kind.pick_makeup',
        'student.home.required.kind.answer_move',
        'student.home.required.kind.answer_time_change',
      ] as const;
      const titles = () => {
        const wanted = order.map((key) => ar(key, { gender: 'female' }));
        return screen
          .queryAllByText(/./)
          .map((node) => String(node.props.children))
          .filter((text) => wanted.includes(text));
      };
      const wanted = order.map((key) => ar(key, { gender: 'female' }));
      const shown = await renderIn('rtl', within(<Main />)());
      await screen.findByText(wanted[0]!);
      expect(titles()).toEqual(wanted.slice(0, 3));
      await shown.unmount();
      await renderIn('rtl', within(<RequiredAll />)());
      await screen.findByText(wanted[5]!);
      expect(titles()).toEqual(wanted);
    });

    it('the page once the last one is done: nothing is left, in words (T269)', async () => {
      answer(home({ required: [] }));
      await inBothDirections(within(<RequiredAll />), async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'student.home.required.none'))).toBeTruthy();
      });
    });

    it('the page of a failed read: the usual error with its retry', async () => {
      mockApi.api.enrollments.home.query.mockRejectedValue(new Error('down'));
      await renderIn('rtl', within(<RequiredAll />)());
      expect(await screen.findByRole('button', { name: ar('common.action.retry') })).toBeTruthy();
    });

    it('three rows or fewer: no «عرض الكل»; none: no section', async () => {
      answer(home({ required: fourRows.slice(0, 3) }));
      await renderIn('rtl', within(<Main />)());
      expect(await screen.findByText(ar('student.home.required.title'))).toBeTruthy();
      expect(screen.queryByText(ar('student.home.required.all', { count: 3 }))).toBeNull();
      await again();
      answer(home({ required: [] }));
      await renderIn('rtl', within(<Main />)());
      expect(await screen.findByText(ar('student.home.nextSession'))).toBeTruthy();
      expect(screen.queryByText(ar('student.home.required.title'))).toBeNull();
    });

    it('each row opens its target: a payment or a time change the enrollment, a make-up or a move the session', async () => {
      answer(home({ required: fourRows }));
      await renderIn('rtl', within(<Main />)());
      await fireEvent.press(await screen.findByText(ar('student.home.required.kind.pay_offer')));
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/(student)/enrollments/[id]',
        params: { id: E2 },
      });
      await fireEvent.press(screen.getByText(ar('student.home.required.kind.pick_makeup')));
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/(student)/sessions/[id]',
        params: { id: missed.sessionId },
      });
      await fireEvent.press(screen.getByText(ar('student.home.required.kind.answer_move')));
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/(student)/sessions/[id]',
        params: { id: moved.sessionId },
      });
    });
  });

  // 004:T106 (decision 7; M7): the teacher's claim that the assessment did not happen, a field of its
  // own (`assessmentClaimWaiting`), drawn as a row of «مطلوب منك» opening the session's page.
  describe('the teacher’s claim waiting on the student (004:T106)', () => {
    const ANSWER_BY = '2026-11-26T10:00:00Z';
    const claimed = sessionOf(1, '2026-11-24T18:00:00Z', '2026-11-24T18:45:00Z');
    const assessmentClaimWaiting = {
      enrollmentId: E1,
      sessionId: claimed.sessionId,
      startsAt: claimed.startsAt,
      teacher,
      answerBy: ANSWER_BY,
    };

    it('draws its row, with the session and until when to answer, opening the session', async () => {
      jest.useFakeTimers({ now: new Date('2026-11-24T21:00:00Z') });
      answer(home({ assessmentClaimWaiting }));
      await inBothDirections(within(<Main />), async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'student.home.required.kind.answer_not_held')),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'student.home.required.session', {
              date: formatWeekdayDate(claimed.startsAt, STUDENT_ZONE, localeOf(direction)),
              teacher: titledTeacher(direction),
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'student.home.required.due.answer', { when: at(direction, ANSWER_BY) }),
          ),
        ).toBeTruthy();
      });
      jest.useRealTimers();
      await renderIn('rtl', within(<Main />)());
      await fireEvent.press(
        await screen.findByText(ar('student.home.required.kind.answer_not_held')),
      );
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/(student)/sessions/[id]',
        params: { id: claimed.sessionId },
      });
    });

    it('draws no such row, and no section, without the field', async () => {
      answer(home());
      await renderIn('rtl', within(<Main />)());
      expect(await screen.findByText(ar('student.home.nextSession'))).toBeTruthy();
      expect(screen.queryByText(ar('student.home.required.kind.answer_not_held'))).toBeNull();
      expect(screen.queryByText(ar('student.home.required.title'))).toBeNull();
    });
  });

  // 005:T048 (decisions 11, 29; M11): the teacher's request waiting on the student's name
  // (`certificateNameWanted`, 006:T047) is a row of «مطلوب منك» opening the page that takes the
  // name (002:T240). The teacher is named by the student's own gender, as the first-time home
  // names them: every pairing is of one gender (SRS §3.7).
  describe('the certificate’s name wanted (005:T048)', () => {
    const certificateNameWanted = { enrollmentId: E2, teacher };

    it.each([
      ['female', female],
      ['male', male],
    ] as const)(
      'draws its row by a %s student’s teachers, opening the name’s page',
      async (gender, account) => {
        queries.setQueryData(ME_QUERY_KEY, account);
        mockApi.api.account.me.query.mockResolvedValue(account);
        answer(home({ certificateNameWanted }));
        await inBothDirections(within(<Main />), async (_rendered, direction) => {
          expect(
            await screen.findByText(
              said(direction, 'student.home.required.certificateName', { gender }),
            ),
          ).toBeTruthy();
          expect(screen.getByText(said(direction, 'student.home.required.title'))).toBeTruthy();
        });
        await renderIn('rtl', within(<Main />)());
        await fireEvent.press(
          await screen.findByText(ar('student.home.required.certificateName', { gender })),
        );
        expect(mockPush).toHaveBeenLastCalledWith('/(student)/enrollments/certificate-name');
      },
    );

    it('draws no such row, and no section, once the field is gone', async () => {
      answer(home());
      await renderIn('rtl', within(<Main />)());
      expect(await screen.findByText(ar('student.home.nextSession'))).toBeTruthy();
      expect(
        screen.queryByText(ar('student.home.required.certificateName', { gender: 'female' })),
      ).toBeNull();
      expect(screen.queryByText(ar('student.home.required.title'))).toBeNull();
    });
  });

  // R3 integration (Q-D1 (a), the owner's word): «a month's instalment», a payment row by its due
  // point, opening the enrollment where it is paid.
  it('a month to pay: «ادفع قسط الشهر» with its due point, opening the enrollment', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-24T09:00:00Z') });
    const MONTH_DUE = '2026-11-27T18:45:00Z';
    answer(
      home({
        required: [{ kind: 'pay_month', enrollmentId: E2, teacher, summary, dueAt: MONTH_DUE }],
      }),
    );
    await inBothDirections(within(<Main />), async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'student.home.required.kind.pay_month')),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'student.home.required.due.pay', { when: at(direction, MONTH_DUE) }),
        ),
      ).toBeTruthy();
    });
    await renderIn('rtl', within(<Main />)());
    await fireEvent.press(await screen.findByText(ar('student.home.required.kind.pay_month')));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/(student)/enrollments/[id]',
      params: { id: E2 },
    });
  });

  // R3 integration, the owner's six subject-name lines (a) (003:T135, FR-358 as amended): the hero,
  // «مواعيدك القادمة» and «مطلوب منك» name an ijazah-track package «إجازة برواية …», never its subject.
  it('names an ijazah-track package «إجازة برواية …» on the hero, the upcoming and the rows', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-24T09:00:00Z') });
    const named = { ...summary, riwaya: HAFS };
    answer(
      home({
        hero: { ...hero, summary: named },
        upcoming: upcoming.map((session) => ({ ...session, summary: named })),
        required: [{ kind: 'pay_offer', enrollmentId: E2, teacher, summary: named, dueAt: PAY_BY }],
      }),
    );
    await inBothDirections(within(<Main />), async (_rendered, direction) => {
      // 002:T233: the hero's badge; the row's line and the three upcoming cards' captions.
      expect(await screen.findByText(inHafs(direction))).toBeTruthy();
      const line = said(direction, 'student.home.required.package', {
        track: inHafs(direction),
        teacher: titledTeacher(direction),
      });
      expect(screen.getAllByText(opening(line))).toHaveLength(4);
    });
  });

  describe('the hero', () => {
    it('«حلقتك القادمة» before its day: the teacher, the track and «الحلقة N من M», opening the session', async () => {
      jest.useFakeTimers({ now: new Date('2026-11-24T09:00:00Z') });
      answer(home());
      await inBothDirections(within(<Main />), async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'student.home.nextSession'))).toBeTruthy();
        expect(screen.queryByText(said(direction, 'student.home.hero.today'))).toBeNull();
        // 002:T233: the titled teacher beside the avatar, the track the badge.
        expect(screen.getByText(titledTeacher(direction))).toBeTruthy();
        expect(screen.getByText(ijazahTrack(direction))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'common.format.sessionOf', { n: 3, total: 8 })),
        ).toBeTruthy();
        expect(screen.queryByText(said(direction, 'session.pre.join'))).toBeNull();
      });
      await renderIn('rtl', within(<Main />)());
      await fireEvent.press(await screen.findByText(ar('student.home.nextSession')));
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(student)/sessions/[id]',
        params: { id: heroSession.sessionId },
      });
    });

    // 002:T266 (PR #185 r1 A2 N1; P91): two clocks, so each line names its city; one clock, no city.
    it('names the student’s own city too, only while the teacher’s time shows', async () => {
      jest.useFakeTimers({ now: new Date('2026-11-24T09:00:00Z') });
      const city = (direction: Direction, zone: string) =>
        said(direction, 'common.format.timeZone', {
          city: cityOf(zone, direction === 'rtl' ? 'ar' : 'en') ?? zone,
        });
      answer(home());
      await inBothDirections(within(<Main />), async (_rendered, direction) => {
        expect(await screen.findByText(city(direction, STUDENT_ZONE))).toBeTruthy();
      });
      answer(home({ hero: { ...hero, timezone: STUDENT_ZONE } }));
      queries.clear();
      queries.setQueryData(ME_QUERY_KEY, female);
      await renderIn('rtl', within(<Main />)());
      expect(await screen.findByText(ar('student.home.nextSession'))).toBeTruthy();
      expect(screen.queryByText(city('rtl', STUDENT_ZONE))).toBeNull();
    });

    it('«حلقتك اليوم» on its day, before the join opens', async () => {
      jest.useFakeTimers({ now: new Date('2026-11-26T09:00:00Z') });
      answer(home());
      await renderIn('rtl', within(<Main />)());
      expect(await screen.findByText(ar('student.home.hero.today'))).toBeTruthy();
      expect(screen.queryByText(ar('student.home.nextSession'))).toBeNull();
      expect(screen.queryByText(ar('session.pre.join'))).toBeNull();
    });

    it('at join time «دخول الحلقة» inside it, opening the room', async () => {
      jest.useFakeTimers({ now: new Date('2026-11-26T18:05:00Z') });
      answer(home());
      await inBothDirections(within(<Main />), async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'session.pre.join'))).toBeTruthy();
      });
      await renderIn('rtl', within(<Main />)());
      await fireEvent.press(await screen.findByRole('button', { name: ar('session.pre.join') }));
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(student)/sessions/room',
        params: { id: heroSession.sessionId },
      });
    });

    // Q2 (a), 2026-12-12: N counts the sessions that count before it by time, never the stored
    // sequence number (3 here in every case).
    it.each([
      {
        name: 'a programme, its assessment counted as session 1',
        sessionCount: 9,
        placed: [
          { startsAt: '2026-11-12T18:00:00Z', status: 'done' as const, counts: true },
          { startsAt: HERO_START, status: 'scheduled' as const, counts: false },
        ],
        n: 2,
      },
      {
        name: 'a moved session (cancelled, then its make-up)',
        sessionCount: 8,
        placed: [
          { startsAt: '2026-11-12T18:00:00Z', status: 'done' as const, counts: true },
          {
            startsAt: '2026-11-19T18:00:00Z',
            status: 'cancelled_by_agreement' as const,
            counts: false,
          },
          { startsAt: '2026-11-21T18:00:00Z', status: 'done' as const, counts: true },
          { startsAt: HERO_START, status: 'scheduled' as const, counts: false },
        ],
        n: 3,
      },
      {
        name: 'a make-up after the last session',
        sessionCount: 4,
        placed: [
          { startsAt: '2026-11-05T18:00:00Z', status: 'done' as const, counts: true },
          { startsAt: '2026-11-12T18:00:00Z', status: 'teacher_no_show' as const, counts: false },
          { startsAt: '2026-11-19T18:00:00Z', status: 'done' as const, counts: true },
          { startsAt: '2026-11-24T18:00:00Z', status: 'done' as const, counts: true },
          { startsAt: HERO_START, status: 'scheduled' as const, counts: false },
        ],
        n: 4,
      },
    ])('«الحلقة N من M» on $name', async ({ sessionCount, placed, n }) => {
      answer(home({ hero: { ...hero, summary: { ...summary, sessionCount }, placed } }));
      await renderIn('rtl', within(<Main />)());
      expect(
        await screen.findByText(ar('common.format.sessionOf', { n, total: sessionCount })),
      ).toBeTruthy();
    });
  });

  it('«مواعيدك القادمة»: the next 3 the server answers, each opening its enrollment; none: no section', async () => {
    answer(home());
    await inBothDirections(within(<Main />), async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'student.home.upcoming.title'))).toBeTruthy();
      // 002:T233: the three cards' captions (the stacked cards, home-design.spec.tsx).
      const line = said(direction, 'student.home.required.package', {
        track: ijazahTrack(direction),
        teacher: titledTeacher(direction),
      });
      expect(screen.getAllByText(opening(line))).toHaveLength(3);
    });
    await renderIn('rtl', within(<Main />)());
    const rows = await screen.findAllByText(
      opening(
        ar('student.home.required.package', {
          track: ijazahTrack('rtl'),
          teacher: titledTeacher('rtl'),
        }),
      ),
    );
    await fireEvent.press(rows[0]!);
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/(student)/enrollments/[id]',
      params: { id: E2 },
    });
    await again();
    answer(home({ upcoming: [] }));
    await renderIn('rtl', within(<Main />)());
    expect(await screen.findByText(ar('student.home.nextSession'))).toBeTruthy();
    expect(screen.queryByText(ar('student.home.upcoming.title'))).toBeNull();
  });

  it('enrolled with nothing ahead and nothing waiting: the greeting only, not the first-time home', async () => {
    answer({ enrolled: true, required: [], upcoming: [] });
    await renderIn('rtl', within(<Main />)());
    expect(
      await screen.findByText(
        ar('student.home.greetingName', { name: firstNameOf(female.displayName) }),
      ),
    ).toBeTruthy();
    expect(screen.queryByText(ar('student.home.start.title'))).toBeNull();
    expect(screen.queryByText(ar('student.home.nextSession'))).toBeNull();
  });

  it('with no enrollment: the first-time home, with the notice it is given', async () => {
    answer({ enrolled: false, required: [], upcoming: [] });
    await inBothDirections(
      within(<Main notice={<Text>notice</Text>} />),
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'student.home.start.title'))).toBeTruthy();
        expect(screen.getByText('notice')).toBeTruthy();
      },
    );
  });

  // R3 integration (lane D's item 4): the first-time home's «معلمون متاحون هذا الأسبوع» is read from
  // `discovery.available`, and only when the home answers no enrollment.
  it('with no enrollment: «معلمون متاحون هذا الأسبوع» from `discovery.available`, each teacher with the nearest time', async () => {
    answer({ enrolled: false, required: [], upcoming: [] });
    mockApi.api.discovery.available.query.mockResolvedValue({ teachers: AVAILABLE_TEACHERS });
    await inBothDirections(within(<Main />), async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'student.home.available.title', { gender: 'female' }),
        ),
      ).toBeTruthy();
      for (const one of AVAILABLE_TEACHERS) {
        expect(screen.getByText(one.displayName)).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'student.discovery.card.nearestSlot', {
              slot: at(direction, one.nearestSlot.startsAt),
            }),
          ),
        ).toBeTruthy();
      }
    });
    expect(mockApi.api.discovery.available.query).toHaveBeenCalledWith({});
  });

  it('enrolled: `discovery.available` is never read', async () => {
    answer(home());
    await renderIn('rtl', within(<Main />)());
    expect(await screen.findByText(ar('student.home.nextSession'))).toBeTruthy();
    expect(mockApi.api.discovery.available.query).not.toHaveBeenCalled();
  });

  // 002:T233 (st29): the quiet line under the greeting replaced the banner and «آخر تحديث».
  it('MainOffline: the cached home under the offline line', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-25T09:30:00Z') });
    queries.setQueryData(STUDENT_HOME_QUERY_KEY, home());
    onlineManager.setOnline(false);
    await renderIn('rtl', within(<Main />)());
    expect(await screen.findByText(ar('student.home.offline'))).toBeTruthy();
    expect(screen.getByText(ar('student.home.nextSession'))).toBeTruthy();
    expect(mockApi.api.enrollments.home.query).not.toHaveBeenCalled();
  });

  it('a failed read on opening, with an earlier answer cached: the retry state, never the cached answer', async () => {
    queries.setQueryData(STUDENT_HOME_QUERY_KEY, home());
    mockApi.api.enrollments.home.query.mockRejectedValue(apiError('INTERNAL_SERVER_ERROR'));
    await renderIn('rtl', within(<Main />)());
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
    expect(screen.queryByText(ar('student.home.nextSession'))).toBeNull();
    expect(screen.queryByText(ar('student.home.start.title'))).toBeNull();
  });
});

describe('StudentHomeEmpty (003:T137, FR-416)', () => {
  const AVAILABLE = [
    {
      teacherId: '0193a6f0-0000-7000-8000-0000000000d2',
      displayName: 'المعلمة منى فتحي',
      nearestSlot: { startsAt: '2026-11-25T17:00:00Z', timezone: TEACHER_ZONE },
    },
    {
      teacherId: '0193a6f0-0000-7000-8000-0000000000d3',
      displayName: 'المعلمة سلمى المصري',
      nearestSlot: { startsAt: '2026-11-27T18:00:00Z', timezone: TEACHER_ZONE },
    },
  ];
  const student = { name: female.displayName, gender: 'female' as const, zone: STUDENT_ZONE };

  it('«كيف تبدأ» with three numbered steps and no button, «ابدأ باختيار مسارك» opening Explore on each track', async () => {
    await inBothDirections(
      within(<StudentHomeEmpty student={student} />),
      (_rendered, direction) => {
        expect(
          screen.getByText(
            said(direction, 'student.home.greetingName', { name: firstNameOf(student.name) }),
          ),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'student.home.start.title'))).toBeTruthy();
        for (const step of ['step1', 'step2', 'step3'] as const) {
          expect(
            screen.getByText(said(direction, `student.home.start.${step}`, { gender: 'female' })),
          ).toBeTruthy();
        }
        expect(screen.getByText(said(direction, 'student.home.tracks.title'))).toBeTruthy();
        expect(screen.queryAllByRole('button')).toHaveLength(2);
      },
    );
    await renderIn('rtl', within(<StudentHomeEmpty student={student} />)());
    await fireEvent.press(screen.getByText(ar('student.discovery.tabs.ijazahTrack')));
    expect(mockNavigate).toHaveBeenLastCalledWith({
      pathname: '/(student)/(tabs)/discovery',
      params: { track: 'ijazah_track' },
    });
    await fireEvent.press(screen.getByText(ar('student.discovery.tabs.recitation')));
    expect(mockNavigate).toHaveBeenLastCalledWith({
      pathname: '/(student)/(tabs)/discovery',
      params: { track: 'recitation' },
    });
  });

  // The frame «الرئيسية: طالبة مع معلمة» (Q2 (أ)): every line naming the teacher follows the
  // student's own gender.
  it('a female student reads «المعلمة», a male student «الشيخ»', async () => {
    await renderIn('rtl', within(<StudentHomeEmpty student={student} available={AVAILABLE} />)());
    expect(screen.getByText(ar('student.home.start.step1', { gender: 'female' }))).toBeTruthy();
    expect(ar('student.home.start.step1', { gender: 'female' })).toContain('المعلمة');
    expect(ar('student.home.start.step3', { gender: 'female' })).toContain('المعلمة');
    expect(screen.getByText(ar('student.home.available.title', { gender: 'female' }))).toBeTruthy();
    await cleanup();
    await renderIn(
      'rtl',
      within(
        <StudentHomeEmpty
          student={{ ...student, name: male.displayName, gender: 'male' }}
          available={AVAILABLE}
        />,
      )(),
    );
    expect(screen.getByText(ar('student.home.start.step1', { gender: 'male' }))).toBeTruthy();
    expect(ar('student.home.start.step1', { gender: 'male' })).toContain('الشيخ');
    expect(ar('student.home.start.step3', { gender: 'male' })).toContain('الشيخ');
    expect(screen.getByText(ar('student.home.available.title', { gender: 'male' }))).toBeTruthy();
  });

  // 002:T233 (PR #181, F4): a bare name is titled by the student's own gender, not another's.
  it.each([
    ['female', 'المعلمة منى فتحي', 'Muallimah منى فتحي'],
    ['male', 'الشيخ منى فتحي', 'Shaykh منى فتحي'],
  ] as const)(
    'a teacher named without a title is titled for a %s student',
    async (gender, inArabic, inEnglish) => {
      const untitled = [{ ...AVAILABLE[0]!, displayName: 'منى فتحي' }];
      await inBothDirections(
        within(<StudentHomeEmpty student={{ ...student, gender }} available={untitled} />),
        (_rendered, direction) => {
          const drawn = screen.getByText(/منى فتحي/).props.children as string;
          expect(unmarked(drawn)).toBe(direction === 'rtl' ? inArabic : inEnglish);
        },
      );
    },
  );

  it('«معلمون متاحون هذا الأسبوع»: each teacher with the nearest time, opening the page; «عرض الكل» opens Explore; hidden when none', async () => {
    await inBothDirections(
      within(<StudentHomeEmpty student={student} available={AVAILABLE} />),
      (_rendered, direction) => {
        for (const one of AVAILABLE) {
          expect(screen.getByText(one.displayName)).toBeTruthy();
          expect(
            screen.getByText(
              said(direction, 'student.discovery.card.nearestSlot', {
                slot: at(direction, one.nearestSlot.startsAt),
              }),
            ),
          ).toBeTruthy();
        }
      },
    );
    await renderIn('rtl', within(<StudentHomeEmpty student={student} available={AVAILABLE} />)());
    await fireEvent.press(screen.getByText(AVAILABLE[1]!.displayName));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/(student)/discovery/[teacherId]',
      params: { teacherId: AVAILABLE[1]!.teacherId },
    });
    await fireEvent.press(screen.getByText(ar('student.home.available.all')));
    expect(mockNavigate).toHaveBeenLastCalledWith('/(student)/(tabs)/discovery');
    await cleanup();
    await renderIn('rtl', within(<StudentHomeEmpty student={student} available={[]} />)());
    expect(screen.queryByText(ar('student.home.available.title', { gender: 'female' }))).toBeNull();
    await cleanup();
    await renderIn('rtl', within(<StudentHomeEmpty student={student} />)());
    expect(screen.queryByText(ar('student.home.available.title', { gender: 'female' }))).toBeNull();
  });
});

// 005:T029 (FR-632; SRS DEC-142): the bell on the greeting's line, on both student homes.
describe('the bell on the student’s home (005:T029)', () => {
  it.each([
    ['with an enrollment', home()],
    ['with none', home({ enrolled: false, upcoming: [] })],
  ])('%s: its dot says something is unread, and it opens «الإشعارات»', async (_name, output) => {
    answer(output);
    mockApi.api.notifications.unreadCount.query.mockResolvedValue({ unread: 1 });
    await renderIn('rtl', within(<Main />)());
    await fireEvent.press(await screen.findByLabelText(ar('common.a11y.notificationsUnread')));
    expect(mockPush).toHaveBeenCalledWith('/(student)/notifications');
  });

  it('is not there with the switch off', async () => {
    answer(home());
    const config = await mockApi.value.client.publicConfig();
    queries.setQueryData(['platform', 'publicConfig'], { ...config, notificationCentre: false });
    mockApi.value.client.publicConfig.mockResolvedValue({ ...config, notificationCentre: false });
    await renderIn('rtl', within(<Main />)());
    expect(await screen.findByText(ar('student.home.nextSession'))).toBeTruthy();
    expect(screen.queryByLabelText(ar('common.a11y.notifications'))).toBeNull();
  });
});

// 002:T227 (decision 23; m4): the student's home registers the phone's push when it is already allowed,
// and asks nothing.
describe('the phone’s push on the student’s home (002:T227)', () => {
  const register = jest.fn(async (_input: unknown) => undefined);

  beforeEach(() => {
    register.mockReset();
    mockAsk.mockClear();
    Object.assign(mockApi.api.account, { pushToken: { register: { mutate: register } } });
  });

  it.each([
    ['with an enrollment', home()],
    ['with none', home({ enrolled: false, upcoming: [] })],
  ])('%s: allowed already, the token is registered, nothing asked', async (_name, output) => {
    mockAllowed.mockResolvedValue(true);
    answer(output);
    await renderIn('rtl', within(<Main />)());
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1));
    expect(register).toHaveBeenCalledWith({
      token: 'ExponentPushToken[student-1]',
      platform: 'ios',
    });
    expect(mockAsk).not.toHaveBeenCalled();
  });

  it('not allowed: no prompt, and nothing registered', async () => {
    mockAllowed.mockResolvedValue(false);
    answer(home());
    await renderIn('rtl', within(<Main />)());
    expect(await screen.findByText(ar('student.home.nextSession'))).toBeTruthy();
    await waitFor(() => expect(mockAllowed).toHaveBeenCalled());
    expect(mockAsk).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
  });
});
