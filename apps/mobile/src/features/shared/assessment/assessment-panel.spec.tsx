// 006:T030 of specs/006-programme (B-FA; SRS DEC-118; FR-755 to FR-757; the owner's Q-10 (a), Q-s8 and
// the screen addition of 2026-12-01): the assessment's panel on its session screen, the same for both
// roles, in Arabic and English, from `sessions.get`. The postponement only while
// `assessmentPostponeOpen` is true, in one sheet (002:T247): the once-per-party rule, the new time from
// `sessions.assessmentPostponeOptions` and the reason, sent keyed with the time (`sessions.postpone`);
// its refusal in its words. «الجلسة لم تتم» on an assessment session past its end, never on one already agreed, keyed
// (`sessions.assessmentNotHeld.claim`), the other party's deadline said once sent, each refusal in its
// words. The student's line after the teacher postponed with no new time booked: «لا يوجد موعد
// مناسب؟ تواصل مع المعلم ليضيف موعدًا» with the chat at hand; not to the teacher.
import type { MeOutput, SessionsGetOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { Text } from '../../../design/primitives';
import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatDate, formatTime } from '../../../lib/formatters';
import { apiError } from '../__tests__/api-double';
import { CAIRO, ENROLLMENT_ID, SESSION_ID, session } from '../room/__tests__/room-api';
import { sessionQueryKey } from '../room/api';
import { AssessmentPanel } from './index';

const mockGet = jest.fn<(input: unknown) => Promise<SessionsGetOutput>>();
const mockPostpone = jest.fn<(input: unknown) => Promise<unknown>>();
const mockClaim = jest.fn<(input: unknown) => Promise<unknown>>();
const mockAnswer = jest.fn<(input: unknown) => Promise<unknown>>();
jest.mock('../../../lib/api', () => ({
  useApi: () => ({
    client: {
      api: {
        sessions: {
          get: { query: mockGet },
          postpone: { mutate: mockPostpone },
          assessmentPostponeOptions: {
            query: () => Promise.resolve({ times: [NEW_TIME], windowDays: 7, noticeHours: 12 }),
          },
          assessmentNotHeld: {
            // 002:T247 (rule d): none free, so the request goes without a new time.
            options: { query: () => Promise.resolve({ times: [], windowDays: 7 }) },
            claim: { mutate: mockClaim },
            answer: { mutate: mockAnswer },
          },
        },
      },
    },
  }),
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (route: unknown) => mockPush(route) } }));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `assessment-key-${String(++mockKey)}` }));

const CHAT_ROUTE = '/(student)/enrollments/[id]/chat';
/** An hour before the session (16:00 to 16:45 UTC on 2026-11-11). */
const BEFORE = '2026-11-11T15:00:00.000Z';
/** Two hours after its end. */
const AFTER = '2026-11-11T18:45:00.000Z';
const ANSWER_BY = '2026-11-13T18:45:00.000Z';
const REASON = 'لم يدخل المعلم الغرفة';
/** 002:T247: the one free make-up time the sheet lists. */
const NEW_TIME = {
  makeupTimeId: '0193a6f0-0000-7000-8000-0000000007b1',
  localDate: '2026-11-16',
  startTimeLocal: '20:00',
  timezone: 'Africa/Cairo',
  startsAt: '2026-11-16T18:00:00.000Z',
  durationMinutes: 45,
};

const me = { userId: '0193a6f0-0000-7000-8000-000000000002', timezone: CAIRO } as MeOutput;
const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
const buttonOf = (direction: Direction, key: MessageKey) =>
  screen.queryByRole('button', { name: said(direction, key) });

let queries: QueryClient;
const panel =
  (chatRoute?: string, viewer: 'student' | 'teacher' = 'student', noTimeCancel?: ReactElement) =>
  (): ReactElement => (
    <QueryClientProvider client={queries}>
      <AssessmentPanel
        sessionId={SESSION_ID}
        viewer={viewer}
        {...(chatRoute === undefined ? {} : { chatRoute })}
        {...(noTimeCancel === undefined ? {} : { noTimeCancel })}
      />
    </QueryClientProvider>
  );

/** The panel over `read`, as `sessions.get` answers it. */
function answering(read: SessionsGetOutput): void {
  mockGet.mockResolvedValue(read);
  queries.setQueryData(sessionQueryKey(SESSION_ID), read);
}

/** Session 1 of a programme awaiting its offer, the caller's party still free to postpone. */
const assessment = (of: Partial<SessionsGetOutput> = {}) =>
  session({ sequenceNumber: 1, assessmentPostponeOpen: true, ...of });

beforeEach(() => {
  mockGet.mockReset();
  mockPostpone.mockReset();
  mockClaim.mockReset();
  mockAnswer.mockReset();
  mockPush.mockReset();
  mockKey = 0;
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
  jest.useFakeTimers({ now: new Date(BEFORE) });
});
afterEach(async () => {
  await cleanup();
  queries.clear();
  jest.useRealTimers();
});

describe('the assessment’s postponement (FR-755; 002:T247 in one step)', () => {
  it('while assessmentPostponeOpen: the button, then the sheet with the once-per-party rule, the time and the reason, sent keyed', async () => {
    answering(assessment());
    mockPostpone.mockResolvedValue({ postponementId: 'p1', sessionIds: [SESSION_ID] });
    await inBothDirections(panel(), async (_rendered, direction) => {
      const action = buttonOf(direction, 'session.assessment.postpone.action');
      expect(action).toBeTruthy();
      if (action !== null) await fireEvent.press(action);
      expect(
        await screen.findByText(said(direction, 'session.assessment.postpone.rule', { hours: 12 })),
      ).toBeTruthy();
    });
    await renderIn('rtl', panel()());
    await fireEvent.press(
      screen.getByRole('button', { name: ar('session.assessment.postpone.action') }),
    );
    // 006:T050's rest (rule d): the frame's «السبب» and «تأجيل الحلقة».
    await fireEvent.press((await screen.findAllByRole('radio'))[0]!);
    await fireEvent.changeText(
      screen.getByLabelText(ar('session.assessment.postpone.reason')),
      REASON,
    );
    await fireEvent.press(
      screen.getByRole('button', { name: ar('session.assessment.postpone.send') }),
    );
    await waitFor(() =>
      expect(mockPostpone).toHaveBeenCalledWith({
        enrollmentId: ENROLLMENT_ID,
        reason: REASON,
        makeupTimeId: NEW_TIME.makeupTimeId,
        localDate: NEW_TIME.localDate,
        idempotencyKey: 'assessment-key-1',
      }),
    );
  });

  it('no postponement once this party used it (assessmentPostponeOpen false), nor on a session that is no assessment', async () => {
    for (const read of [assessment({ assessmentPostponeOpen: false }), session()]) {
      answering(read);
      await renderIn('rtl', panel()());
      expect(buttonOf('rtl', 'session.assessment.postpone.action')).toBeNull();
      await cleanup();
    }
  });

  it('refused assessment_postponed_once: lane s’s words, the sheet kept open', async () => {
    answering(assessment());
    mockPostpone.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'cause', code: 'assessment_postponed_once' }]),
    );
    for (const direction of ['rtl', 'ltr'] as const) {
      await renderIn(direction, panel()());
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'session.assessment.postpone.action') }),
      );
      await fireEvent.press((await screen.findAllByRole('radio'))[0]!);
      await fireEvent.changeText(
        screen.getByLabelText(said(direction, 'session.assessment.postpone.reason')),
        REASON,
      );
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'session.assessment.postpone.send') }),
      );
      expect(
        await screen.findByText(said(direction, 'postponement.refused.assessmentPostponedOnce')),
      ).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'session.assessment.postpone.rule', { hours: 12 })),
      ).toBeTruthy();
      await cleanup();
    }
  });
});

describe('«الجلسة لم تتم؟», the small link (FR-756; the owner’s amendment of 2026-12-01)', () => {
  const ended = (of: Partial<SessionsGetOutput> = {}) =>
    assessment({ status: 'done', assessmentPostponeOpen: false, ...of });
  const linkOf = (direction: Direction) =>
    screen.queryByRole('link', { name: said(direction, 'session.assessment.notHeld.link') });
  const waitingLine = (direction: Direction, instant: string) =>
    said(direction, 'session.assessment.notHeld.waiting', {
      when: said(direction, 'common.format.dateTime', {
        date: formatDate(instant, CAIRO, localeOf(direction)),
        time: formatTime(instant, CAIRO, localeOf(direction)),
      }),
    });

  it('past the session’s end: a small link, never a button; the request with its reason, sent keyed, then the waiting line', async () => {
    jest.setSystemTime(new Date(AFTER));
    answering(ended());
    mockClaim.mockResolvedValue({
      sessionId: SESSION_ID,
      claimedAt: AFTER,
      answerBy: ANSWER_BY,
    });
    for (const direction of ['rtl', 'ltr'] as const) {
      await renderIn(direction, panel()());
      expect(buttonOf(direction, 'session.assessment.notHeld.link')).toBeNull();
      const link = linkOf(direction);
      expect(link).toBeTruthy();
      if (link !== null) await fireEvent.press(link);
      expect(screen.getByText(said(direction, 'session.assessment.notHeld.text'))).toBeTruthy();
      await screen.findByText(said(direction, 'session.assessment.notHeld.timeLater'));
      await fireEvent.changeText(
        screen.getByLabelText(said(direction, 'session.assessment.notHeld.reason')),
        REASON,
      );
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'common.action.send') }),
      );
      expect(await screen.findByText(waitingLine(direction, ANSWER_BY))).toBeTruthy();
      expect(linkOf(direction)).toBeNull();
      await cleanup();
    }
    expect(mockClaim).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      reason: REASON,
      idempotencyKey: 'assessment-key-1',
    });
  });

  it('no link before the session’s end, on an agreed one, on a postponed one, while a request waits, or on a session that is no assessment', async () => {
    const agreed = {
      by: 'teacher' as const,
      reason: REASON,
      answeredAt: '2026-11-12T09:00:00.000Z',
    };
    const waiting = {
      by: 'student' as const,
      reason: REASON,
      claimedAt: AFTER,
      answerBy: ANSWER_BY,
    };
    for (const [now, read] of [
      [BEFORE, ended()],
      [AFTER, ended({ status: 'cancelled_by_agreement', notHeldAgreed: agreed })],
      [AFTER, ended({ status: 'postponed' })],
      [AFTER, ended({ notHeldClaim: waiting })],
      [AFTER, ended({ notHeldClaim: { ...waiting, by: 'teacher' } })],
      [AFTER, session({ status: 'done' })],
    ] as const) {
      jest.setSystemTime(new Date(now));
      answering(read);
      await renderIn('rtl', panel()());
      expect(linkOf('rtl')).toBeNull();
      await cleanup();
    }
  });

  it.each([
    ['not_held_window_passed', 'session.assessment.notHeld.refused.windowPassed'],
    ['not_held_once', 'session.assessment.notHeld.refused.once'],
    ['not_held_dispute_open', 'session.assessment.notHeld.refused.disputeOpen'],
  ] as const)('refused %s: said in its words', async (cause, key) => {
    jest.setSystemTime(new Date(AFTER));
    answering(ended());
    mockClaim.mockRejectedValue(apiError('CONFLICT', [{ path: 'cause', code: cause }]));
    for (const direction of ['rtl', 'ltr'] as const) {
      await renderIn(direction, panel()());
      const link = linkOf(direction);
      if (link !== null) await fireEvent.press(link);
      await screen.findByText(said(direction, 'session.assessment.notHeld.timeLater'));
      await fireEvent.changeText(
        screen.getByLabelText(said(direction, 'session.assessment.notHeld.reason')),
        REASON,
      );
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'common.action.send') }),
      );
      expect(await screen.findByText(said(direction, key))).toBeTruthy();
      await cleanup();
    }
  });

  // Q-p10 (a), the owner's «موافق»; lane k's `notHeldClaimOpen`, the claim's own rule: the link only while
  // the server would admit the request. Session 1 ended Wed 18:45 Cairo: open on Thu, closed from Fri
  // 18:45 (48 h) and after a refused request; absent, today's rules.
  it('the link only while notHeldClaimOpen is true; hidden when false (past 48 h, or a request refused)', async () => {
    jest.setSystemTime(new Date(AFTER));
    for (const [notHeldClaimOpen, shown] of [
      [true, true],
      [false, false],
      [undefined, true],
    ] as const) {
      answering(ended(notHeldClaimOpen === undefined ? {} : { notHeldClaimOpen }));
      await inBothDirections(panel(), async (_rendered, direction) => {
        expect(linkOf(direction) !== null).toBe(shown);
      });
    }
  });

  it('my request waiting: the line until its answer’s deadline, to either role', async () => {
    jest.setSystemTime(new Date(AFTER));
    for (const viewer of ['student', 'teacher'] as const) {
      answering(
        ended({
          notHeldClaim: { by: viewer, reason: REASON, claimedAt: AFTER, answerBy: ANSWER_BY },
        }),
      );
      await inBothDirections(panel(undefined, viewer), async (_rendered, direction) => {
        expect(screen.getByText(waitingLine(direction, ANSWER_BY))).toBeTruthy();
        expect(buttonOf(direction, 'session.assessment.notHeld.agree')).toBeNull();
      });
    }
  });
});

describe('the other party’s request waiting: its answer (FR-756)', () => {
  const incoming = (viewer: 'student' | 'teacher') =>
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
  const whenOf = (direction: Direction) =>
    said(direction, 'common.format.dateTime', {
      date: formatDate(ANSWER_BY, CAIRO, localeOf(direction)),
      time: formatTime(ANSWER_BY, CAIRO, localeOf(direction)),
    });

  it('who sent it, the reason and the deadline, with «agree» and «do not agree», to either role', async () => {
    jest.setSystemTime(new Date(AFTER));
    for (const viewer of ['student', 'teacher'] as const) {
      answering(incoming(viewer));
      await inBothDirections(panel(undefined, viewer), async (_rendered, direction) => {
        expect(
          screen.getByText(
            said(direction, 'session.assessment.notHeld.incoming', {
              by: viewer === 'student' ? 'teacher' : 'student',
              gender: 'male',
              date: formatDate('2026-11-11T16:00:00.000Z', CAIRO, localeOf(direction)),
            }),
          ),
        ).toBeTruthy();
        // 006:T050's rest (rule d): the reason and the deadline are lines of their own.
        expect(
          screen.getByText(
            said(direction, 'session.assessment.notHeld.incomingReason', { reason: REASON }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'session.assessment.notHeld.ifAgreed', { when: whenOf(direction) }),
          ),
        ).toBeTruthy();
        expect(buttonOf(direction, 'session.assessment.notHeld.agree')).toBeTruthy();
        expect(buttonOf(direction, 'session.assessment.notHeld.disagree')).toBeTruthy();
      });
    }
  });

  it.each([
    ['agree', 'agreed'],
    ['disagree', 'refused'],
  ] as const)('«%s» sends the answer keyed, the session read again', async (button, answer) => {
    jest.setSystemTime(new Date(AFTER));
    answering(incoming('student'));
    mockAnswer.mockResolvedValue({ sessionId: SESSION_ID, answer, answeredAt: AFTER });
    await renderIn('rtl', panel(undefined, 'student')());
    await fireEvent.press(
      screen.getByRole('button', { name: ar(`session.assessment.notHeld.${button}`) }),
    );
    await waitFor(() =>
      expect(mockAnswer).toHaveBeenCalledWith({
        sessionId: SESSION_ID,
        answer,
        idempotencyKey: 'assessment-key-1',
      }),
    );
    await waitFor(() => expect(mockGet).toHaveBeenCalled());
  });

  it.each([
    ['not_held_offer_sent', 'session.assessment.notHeld.answer.refused.offerSent'],
    ['not_held_window_passed', 'session.assessment.notHeld.answer.refused.windowPassed'],
    ['not_held_once', 'session.assessment.notHeld.answer.refused.once'],
  ] as const)('an answer refused %s: said in its words', async (cause, key) => {
    jest.setSystemTime(new Date(AFTER));
    answering(incoming('teacher'));
    mockAnswer.mockRejectedValue(apiError('CONFLICT', [{ path: 'cause', code: cause }]));
    for (const direction of ['rtl', 'ltr'] as const) {
      await renderIn(direction, panel(undefined, 'teacher')());
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'session.assessment.notHeld.agree') }),
      );
      expect(await screen.findByText(said(direction, key))).toBeTruthy();
      await cleanup();
    }
  });
});

describe('«لا يوجد موعد مناسب» after the teacher’s postponement (Q-s8)', () => {
  const teacherPostponed = (of: Partial<SessionsGetOutput> = {}) =>
    assessment({
      status: 'postponed',
      postponement: { by: 'teacher', reason: 'سفر', at: '2026-11-10T09:00:00.000Z' },
      ...of,
    });

  it('the student reads the line and opens the chat with the teacher', async () => {
    answering(teacherPostponed());
    await inBothDirections(panel(CHAT_ROUTE), async (_rendered, direction) => {
      expect(
        screen.getByText(said(direction, 'session.assessment.noTime.line', { gender: 'male' })),
      ).toBeTruthy();
      expect(buttonOf(direction, 'student.enrollmentDetail.chat')).toBeTruthy();
    });
    await renderIn('rtl', panel(CHAT_ROUTE)());
    await fireEvent.press(
      screen.getByRole('button', { name: ar('student.enrollmentDetail.chat') }),
    );
    expect(mockPush).toHaveBeenCalledWith({ pathname: CHAT_ROUTE, params: { id: ENROLLMENT_ID } });
  });

  it('no line once a new time is booked, after the student’s own postponement, or to the teacher', async () => {
    const booked = {
      status: 'booked' as const,
      kind: 'makeup' as const,
      offeredAt: '2026-11-10T09:00:00.000Z',
      choiceClosesAt: '2026-11-12T09:00:00.000Z',
      canChooseRefund: false,
    };
    for (const [read, chat] of [
      [teacherPostponed({ remedy: booked }), CHAT_ROUTE],
      [
        teacherPostponed({
          postponement: { by: 'student', reason: 'سفر', at: '2026-11-10T09:00:00.000Z' },
        }),
        CHAT_ROUTE,
      ],
      [teacherPostponed(), undefined],
    ] as const) {
      answering(read);
      await renderIn('rtl', panel(chat)());
      expect(
        screen.queryByText(ar('session.assessment.noTime.line', { gender: 'male' })),
      ).toBeNull();
      await cleanup();
    }
  });

  // Q-p2 (the owner's «موافق», lane x's `noTimeCancelOpensAt`): the cancel only from the instant the
  // server admits it; the student's wrapper gives what it draws (`noTimeCancel`).
  it('the cancel shows only from noTimeCancelOpensAt, never before it, nor without it', async () => {
    const OPENS = '2026-11-13T22:00:00.000Z';
    const cancel = <Text>{'the cancel'}</Text>;
    for (const [now, opensAt, shown] of [
      ['2026-11-13T21:59:00.000Z', OPENS, false],
      ['2026-11-13T22:00:00.000Z', OPENS, true],
      ['2026-11-14T10:00:00.000Z', null, false],
    ] as const) {
      jest.setSystemTime(new Date(now));
      answering(teacherPostponed({ noTimeCancelOpensAt: opensAt }));
      await renderIn('rtl', panel(CHAT_ROUTE, 'student', cancel)());
      expect(screen.queryByText('the cancel') !== null).toBe(shown);
      await cleanup();
    }
  });
});
