// 006:T050's rest, the frames «تأجيل حلقة التقييم» (`aspost`) and «حلقة التقييم لم تتم: طلب إعادتها»
// (`asredo`) of the approved mock-up, in Arabic and English, from `sessions.get` only. The
// postponement's sheet: whose assessment and when (both zones when they differ, 003:T136 (32)), once
// per party with the notice hours, «موعدها الجديد» from the teacher's make-up times inside the window
// (002:T247), «السبب» with who reads it, then «تأجيل الحلقة». The other party's request: who says the assessment of which day was not held, the
// reason, what agreeing records and until when, then «موافق، تُعاد الحلقة» and «رفض، الحلقة تمّت». A
// student reads «الشيخ» or «المعلمة» by his own gender, a teacher «الطالب» or «الطالبة» by hers.
import type { MeOutput, SessionsGetOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatDate, formatTime } from '../../../lib/formatters';
import { CAIRO, DUBAI, SESSION_ID, session } from '../room/__tests__/room-api';
import { sessionQueryKey } from '../room/api';
import { AssessmentPanel } from './index';

const mockGet = jest.fn<(input: unknown) => Promise<SessionsGetOutput>>();
const mockPostpone = jest.fn<(input: unknown) => Promise<unknown>>();
const mockAnswer = jest.fn<(input: unknown) => Promise<unknown>>();
jest.mock('../../../lib/api', () => ({
  useApi: () => ({
    client: {
      api: {
        sessions: {
          get: { query: mockGet },
          postpone: { mutate: mockPostpone },
          assessmentPostponeOptions: {
            query: () =>
              Promise.resolve({
                times: [
                  {
                    makeupTimeId: '0193a6f0-0000-7000-8000-0000000007b1',
                    localDate: '2026-11-16',
                    startTimeLocal: '20:00',
                    timezone: 'Africa/Cairo',
                    startsAt: '2026-11-16T18:00:00.000Z',
                    durationMinutes: 45,
                  },
                ],
                windowDays: 7,
                noticeHours: 12,
              }),
          },
          assessmentNotHeld: { claim: { mutate: jest.fn() }, answer: { mutate: mockAnswer } },
        },
      },
    },
  }),
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'assessment-frame-key' }));

type Viewer = 'student' | 'teacher';
type Gender = 'female' | 'male';

/** An hour before the session (16:00 to 16:45 UTC on 2026-11-11), and two hours after its end. */
const BEFORE = '2026-11-11T15:00:00.000Z';
const AFTER = '2026-11-11T18:45:00.000Z';
const ANSWER_BY = '2026-11-13T18:45:00.000Z';
const REASON = 'انقطع الاتصال قبل أن نبدأ';
const CHAT_ROUTE = '/(student)/enrollments/[id]/chat';

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const by = (direction: Direction, arabic: string, english: string) =>
  direction === 'rtl' ? arabic : english;
/** Every text on the screen without its marks, in the order it is drawn. */
const texts = () => screen.queryAllByText(/./).map((node) => unmarked(String(node.props.children)));
const named = (role: 'button' | 'link', label: string) =>
  screen.queryAllByRole(role).filter((node) => node.props.accessibilityLabel === label);

let queries: QueryClient;
const meOf = (gender: Gender, timezone: string = CAIRO) =>
  ({ userId: '0193a6f0-0000-7000-8000-000000000002', gender, timezone }) as MeOutput;
const panel = (viewer: Viewer) => (): ReactElement => (
  <QueryClientProvider client={queries}>
    <AssessmentPanel
      sessionId={SESSION_ID}
      viewer={viewer}
      {...(viewer === 'student' ? { chatRoute: CHAT_ROUTE } : {})}
    />
  </QueryClientProvider>
);
function answering(read: SessionsGetOutput, me: MeOutput): void {
  mockGet.mockResolvedValue(read);
  queries.setQueryData(sessionQueryKey(SESSION_ID), read);
  queries.setQueryData(ME_QUERY_KEY, me);
}
const assessment = (of: Partial<SessionsGetOutput> = {}) =>
  session({ sequenceNumber: 1, assessmentPostponeOpen: true, ...of });
const VIEWERS = [
  ['student', 'male'],
  ['student', 'female'],
  ['teacher', 'male'],
  ['teacher', 'female'],
] as const;

beforeEach(() => {
  mockGet.mockReset();
  mockPostpone.mockReset();
  mockAnswer.mockReset();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest.useFakeTimers({ now: new Date(BEFORE) });
});
afterEach(async () => {
  await cleanup();
  queries.clear();
  jest.useRealTimers();
});

describe('«تأجيل حلقة التقييم» (aspost)', () => {
  const open = async (direction: Direction) =>
    fireEvent.press(
      screen.getByRole('button', {
        name: by(direction, 'تأجيل حلقة التقييم', 'Postpone the assessment'),
      }),
    );
  // 002:T247: «موعدها الجديد» and whose make-up times, inside the served window.
  const FROM: Readonly<Record<Viewer, Readonly<Record<Gender, readonly [string, string]>>>> = {
    student: {
      male: [
        'من مواعيد التعويض عند الشيخ، بعد موعدها الحالي وخلال 7 أيام منه',
        "From the Shaykh's make-up times, after its current time and within 7 days of it",
      ],
      female: [
        'من مواعيد التعويض عند المعلمة، بعد موعدها الحالي وخلال 7 أيام منه',
        "From the Muallimah's make-up times, after its current time and within 7 days of it",
      ],
    },
    teacher: {
      male: [
        'من مواعيد التعويض عندك، بعد موعدها الحالي وخلال 7 أيام منه',
        'From your make-up times, after its current time and within 7 days of it',
      ],
      female: [
        'من مواعيد التعويض عندك، بعد موعدها الحالي وخلال 7 أيام منه',
        'From your make-up times, after its current time and within 7 days of it',
      ],
    },
  };
  // PR #185 r1, M16: the student reads the teacher's title before the name.
  const STUDENT = ['يوسف أحمد', 'يوسف أحمد'] as const;
  const WITH: Readonly<Record<Viewer, Readonly<Record<Gender, readonly [string, string]>>>> = {
    student: {
      male: ['الشيخ يوسف أحمد', 'Shaykh يوسف أحمد'],
      female: ['المعلمة يوسف أحمد', 'Muallimah يوسف أحمد'],
    },
    teacher: { male: STUDENT, female: STUDENT },
  };
  const READS: Readonly<Record<Viewer, Readonly<Record<Gender, readonly [string, string]>>>> = {
    student: {
      male: ['يظهر السبب للشيخ.', 'The Shaykh sees the reason.'],
      female: ['يظهر السبب للمعلمة.', 'The Muallimah sees the reason.'],
    },
    teacher: {
      male: ['يظهر السبب للطالب.', 'The student sees the reason.'],
      female: ['يظهر السبب للطالبة.', 'The student sees the reason.'],
    },
  };

  it.each(VIEWERS)(
    'to the %s (%s): whose and when, once per party, «موعدها الجديد», the reason and who reads it, «تأجيل الحلقة»',
    async (viewer, gender) => {
      answering(assessment(), meOf(gender));
      await inBothDirections(panel(viewer), async (_rendered, direction) => {
        const locale = localeOf(direction);
        await open(direction);
        await screen.findAllByRole('radio');
        const drawn = texts();
        const wanted = [
          by(
            direction,
            `حلقة التقييم مع ${WITH[viewer][gender][0]}`,
            `The assessment session with ${WITH[viewer][gender][1]}`,
          ),
          by(
            direction,
            'يمكن لكل طرف تأجيلها مرة واحدة، قبل موعدها بـ 12 ساعة على الأقل.',
            'Each party may postpone it once, at least 12 hours before it starts.',
          ),
          by(direction, 'موعدها الجديد', 'Its new time'),
          by(direction, ...FROM[viewer][gender]),
          by(direction, 'السبب', 'Reason'),
          by(direction, ...READS[viewer][gender]),
          by(direction, 'تأجيل الحلقة', 'Postpone the session'),
        ];
        const places = wanted.map((text) => drawn.indexOf(text));
        expect(wanted.filter((_text, index) => places[index] === -1)).toEqual([]);
        expect(places).toEqual(places.toSorted((a, b) => a - b));
        // The day and the time, in the viewer's zone.
        const time = unmarked(formatTime('2026-11-11T16:00:00.000Z', CAIRO, locale));
        expect(drawn.filter((text) => text.includes(time)).length).toBe(1);
      });
    },
  );

  it('the session’s time in both zones when the viewer’s gives another', async () => {
    answering(assessment(), meOf('male', DUBAI));
    await inBothDirections(panel('student'), async (_rendered, direction) => {
      await open(direction);
      const drawn = texts().join('\n');
      for (const zone of [CAIRO, DUBAI]) {
        expect(drawn).toContain(
          unmarked(formatTime('2026-11-11T16:00:00.000Z', zone, localeOf(direction))),
        );
      }
    });
  });
});

describe('«حلقة التقييم لم تتم: طلب إعادتها» (asredo)', () => {
  const incoming = (viewer: Viewer) =>
    assessment({
      status: 'done',
      assessmentPostponeOpen: false,
      notHeldClaim: {
        by: viewer === 'student' ? 'teacher' : 'student',
        reason: REASON,
        claimedAt: AFTER,
        answerBy: ANSWER_BY,
      },
    });
  const SAYS: Readonly<Record<Viewer, Readonly<Record<Gender, string>>>> = {
    student: {
      male: 'يقول الشيخ إن حلقة التقييم يوم {date} لم تتم، ويطلب إعادتها.',
      female: 'تقول المعلمة إن حلقة التقييم يوم {date} لم تتم، وتطلب إعادتها.',
    },
    teacher: {
      male: 'يقول الطالب إن حلقة التقييم يوم {date} لم تتم، ويطلب إعادتها.',
      female: 'تقول الطالبة إن حلقة التقييم يوم {date} لم تتم، وتطلب إعادتها.',
    },
  };

  it.each(VIEWERS)(
    'to the %s (%s): who says so and of which day, the reason, what agreeing does, the two answers',
    async (viewer, gender) => {
      jest.setSystemTime(new Date(AFTER));
      answering(incoming(viewer), meOf(gender));
      await inBothDirections(panel(viewer), async (_rendered, direction) => {
        const locale = localeOf(direction);
        const date = unmarked(formatDate('2026-11-11T16:00:00.000Z', CAIRO, locale));
        const when = `${unmarked(formatDate(ANSWER_BY, CAIRO, locale))} · ${unmarked(formatTime(ANSWER_BY, CAIRO, locale))}`;
        const teacher = gender === 'female' ? 'Muallimah' : 'Shaykh';
        const other = viewer === 'student' ? teacher : 'student';
        const wanted = [
          by(direction, 'إعادة حلقة التقييم', 'Repeat the assessment session'),
          by(
            direction,
            SAYS[viewer][gender].replace('{date}', date),
            `The ${other} says the assessment session of ${date} did not happen, and asks to repeat it.`,
          ),
          by(direction, `السبب: ${REASON}`, `Reason: ${REASON}`),
          by(
            direction,
            `إذا وافقت تُسجَّل الحلقة «لم تتم (باتفاق الطرفين)» وتُعاد مرة واحدة. ردّ قبل ${when}.`,
            `If you agree, the session is recorded “Did not happen (both sides agreed)” and is repeated once. Answer before ${when}.`,
          ),
          by(direction, 'موافق، تُعاد الحلقة', 'I agree, repeat the session'),
          by(direction, 'رفض، الحلقة تمّت', 'Refuse, the session happened'),
        ];
        const drawn = texts();
        const places = wanted.map((text) => drawn.indexOf(text));
        expect(wanted.filter((_text, index) => places[index] === -1)).toEqual([]);
        expect(places).toEqual(places.toSorted((a, b) => a - b));
      });
    },
  );

  it.each([
    ['موافق، تُعاد الحلقة', 'agreed'],
    ['رفض، الحلقة تمّت', 'refused'],
  ] as const)('«%s» sends %s, keyed', async (label, answer) => {
    jest.setSystemTime(new Date(AFTER));
    answering(incoming('student'), meOf('female'));
    mockAnswer.mockResolvedValue({ sessionId: SESSION_ID, answer, answeredAt: AFTER });
    await renderIn('rtl', panel('student')());
    await fireEvent.press(screen.getByRole('button', { name: label }));
    await waitFor(() =>
      expect(mockAnswer).toHaveBeenCalledWith({
        sessionId: SESSION_ID,
        answer,
        idempotencyKey: 'assessment-frame-key',
      }),
    );
  });

  it('names no new time, and the request is not drawn to its own sender', async () => {
    jest.setSystemTime(new Date(AFTER));
    answering(incoming('student'), meOf('male'));
    await renderIn('rtl', panel('student')());
    expect(texts()).toContain('إعادة حلقة التقييم');
    expect(texts().some((text) => text.includes('موعدها الجديد'))).toBe(false);
    await cleanup();
    answering(incoming('student'), meOf('male'));
    await renderIn('rtl', panel('teacher')());
    expect(texts()).not.toContain('إعادة حلقة التقييم');
    expect(named('button', 'موافق، تُعاد الحلقة')).toEqual([]);
  });
});

describe('«لا يوجد موعد مناسب؟» names the teacher by the student’s gender', () => {
  it.each([
    ['male', 'لا يوجد موعد مناسب؟ تواصل مع الشيخ ليضيف موعدًا', 'Shaykh'],
    ['female', 'لا يوجد موعد مناسب؟ تواصلي مع المعلمة لتضيف موعدًا', 'Muallimah'],
  ] as const)('to a %s student', async (gender, line, english) => {
    answering(
      assessment({
        status: 'postponed',
        postponement: { by: 'teacher', reason: 'سفر', at: '2026-11-10T09:00:00.000Z' },
      }),
      meOf(gender),
    );
    await inBothDirections(panel('student'), async (_rendered, direction) => {
      expect(texts()).toContain(
        by(direction, line, `No suitable time? Contact the ${english} to add one`),
      );
    });
  });
});
