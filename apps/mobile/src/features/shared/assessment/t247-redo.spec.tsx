// 002:T247's screens (batch DC-B; st63; `asredo` and the picker of `aspost`, app.js:333-334): «حلقة
// التقييم لم تتم: طلب إعادتها» with its new time, both roles, in Arabic and English. The sheet lists
// `sessions.assessmentNotHeld.options`' times as served, all of them; the request goes with the time
// picked. None free (or not read): it goes without one, and one line says the time is chosen after the
// agreement. A time no longer offered: its words, the pick dropped, the list read again. The other
// party's card names the time and the answer's deadline; an agreement whose time was no longer free
// says so.
import type {
  AssessmentPostponeTime,
  MeOutput,
  SessionsAssessmentNotHeldOptionsOutput,
  SessionsGetOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatDate, formatTime, formatWeekdayDate } from '../../../lib/formatters';
import { apiError } from '../__tests__/api-double';
import { CAIRO, SESSION_ID, session } from '../room/__tests__/room-api';
import { sessionQueryKey } from '../room/api';
import { AssessmentPanel } from './index';

const mockGet = jest.fn<(input: unknown) => Promise<SessionsGetOutput>>();
const mockClaim = jest.fn<(input: unknown) => Promise<unknown>>();
const mockAnswer = jest.fn<(input: unknown) => Promise<unknown>>();
const mockOptions = jest.fn<(input: unknown) => Promise<SessionsAssessmentNotHeldOptionsOutput>>();
jest.mock('../../../lib/api', () => ({
  useApi: () => ({
    client: {
      api: {
        sessions: {
          get: { query: mockGet },
          assessmentNotHeld: {
            options: { query: mockOptions },
            claim: { mutate: mockClaim },
            answer: { mutate: mockAnswer },
          },
        },
      },
    },
  }),
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `redo-key-${String(++mockKey)}` }));

/** Two hours after the session's end (16:00 to 16:45 UTC on 2026-11-11). */
const AFTER = '2026-11-11T18:45:00.000Z';
const ANSWER_BY = '2026-11-13T18:45:00.000Z';
const REASON = 'انقطع الاتصال';

const time = (n: number, startsAt: string): AssessmentPostponeTime => ({
  makeupTimeId: `0193a6f0-0000-7000-8000-0000000007b${String(n)}`,
  localDate: startsAt.slice(0, 10),
  startTimeLocal: '20:00',
  timezone: CAIRO,
  startsAt,
  durationMinutes: 45,
});
const MONDAY = time(1, '2026-11-16T18:00:00.000Z');
const TUESDAY = time(2, '2026-11-17T18:00:00.000Z');
const WEDNESDAY = time(3, '2026-11-18T15:00:00.000Z');

type Viewer = 'student' | 'teacher';
const me = (role: Viewer) =>
  ({
    userId: '0193a6f0-0000-7000-8000-000000000002',
    role,
    timezone: CAIRO,
    gender: 'male',
  }) as MeOutput;
const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
const sendOf = (direction: Direction) =>
  screen.getByRole('button', { name: said(direction, 'common.action.send') });
const disabled = (node: { props: { accessibilityState?: { disabled?: boolean } } }) =>
  node.props.accessibilityState?.disabled === true;
const rowOf = (direction: Direction, of: AssessmentPostponeTime) =>
  said(direction, 'common.format.dateTime', {
    date: formatWeekdayDate(of.startsAt, CAIRO, localeOf(direction)),
    time: formatTime(of.startsAt, CAIRO, localeOf(direction)),
  });

let queries: QueryClient;
const panel =
  (viewer: Viewer = 'student') =>
  (): ReactElement => (
    <QueryClientProvider client={queries}>
      <AssessmentPanel sessionId={SESSION_ID} viewer={viewer} />
    </QueryClientProvider>
  );
/** The held assessment, past its end. */
const ended = (of: Partial<SessionsGetOutput> = {}) =>
  session({ sequenceNumber: 1, status: 'done', assessmentPostponeOpen: false, ...of });
function answering(read: SessionsGetOutput): void {
  mockGet.mockResolvedValue(read);
  queries.setQueryData(sessionQueryKey(SESSION_ID), read);
}

beforeEach(() => {
  mockGet.mockReset();
  mockClaim.mockReset();
  mockAnswer.mockReset();
  mockOptions.mockReset();
  mockOptions.mockResolvedValue({ times: [MONDAY, TUESDAY, WEDNESDAY], windowDays: 7 });
  mockClaim.mockResolvedValue({ sessionId: SESSION_ID, claimedAt: AFTER, answerBy: ANSWER_BY });
  mockKey = 0;
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me('student'));
  answering(ended());
  jest.useFakeTimers({ now: new Date(AFTER) });
});
afterEach(async () => {
  await cleanup();
  queries.clear();
  jest.useRealTimers();
});

async function open(direction: Direction): Promise<void> {
  await fireEvent.press(
    screen.getByRole('link', { name: said(direction, 'session.assessment.notHeld.link') }),
  );
}
async function write(direction: Direction): Promise<void> {
  await fireEvent.changeText(
    screen.getByLabelText(said(direction, 'session.assessment.notHeld.reason')),
    REASON,
  );
}
const press = (node: Parameters<typeof fireEvent.press>[0]) =>
  act(async () => {
    await fireEvent.press(node);
  });

describe('the request with its new time (002:T247)', () => {
  it.each(['student', 'teacher'] as const)(
    'the %s: «موعدها الجديد» as served, the send off until a pick, then sent with it',
    async (viewer) => {
      queries.setQueryData(ME_QUERY_KEY, me(viewer));
      await inBothDirections(panel(viewer), async (_rendered, direction) => {
        await open(direction);
        expect(
          await screen.findByText(
            said(direction, 'session.assessment.postpone.fromMakeup', {
              viewer,
              gender: 'male',
              days: 7,
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'session.assessment.postpone.newTime')),
        ).toBeTruthy();
        const rows = screen.getAllByRole('radio');
        expect(rows).toHaveLength(3);
        expect(within(rows[0]!).getByText(rowOf(direction, MONDAY))).toBeTruthy();
        await write(direction);
        expect(disabled(sendOf(direction))).toBe(true);
        await fireEvent.press(screen.getByText(rowOf(direction, TUESDAY)));
        expect(disabled(sendOf(direction))).toBe(false);
      });
      await renderIn('rtl', panel(viewer)());
      await open('rtl');
      await fireEvent.press(await screen.findByText(rowOf('rtl', TUESDAY)));
      await write('rtl');
      await press(sendOf('rtl'));
      expect(mockOptions).toHaveBeenCalledWith({ sessionId: SESSION_ID });
      expect(mockClaim).toHaveBeenCalledWith({
        sessionId: SESSION_ID,
        reason: REASON,
        makeupTimeId: TUESDAY.makeupTimeId,
        localDate: TUESDAY.localDate,
        idempotencyKey: 'redo-key-1',
      });
    },
  );

  it.each([
    ['none free', () => Promise.resolve({ times: [], windowDays: 7 })],
    ['the times not read', () => Promise.reject(apiError('INTERNAL'))],
  ] as const)(
    '%s: one line says the time is chosen after the agreement, and it goes without one',
    async (_case, answer) => {
      mockOptions.mockImplementation(answer);
      await inBothDirections(panel(), async (_rendered, direction) => {
        await open(direction);
        expect(
          await screen.findByText(said(direction, 'session.assessment.notHeld.timeLater')),
        ).toBeTruthy();
        expect(screen.queryAllByRole('radio')).toHaveLength(0);
      });
      await renderIn('rtl', panel()());
      await open('rtl');
      await screen.findByText(ar('session.assessment.notHeld.timeLater'));
      await write('rtl');
      await press(sendOf('rtl'));
      expect(mockClaim).toHaveBeenCalledWith({
        sessionId: SESSION_ID,
        reason: REASON,
        idempotencyKey: 'redo-key-1',
      });
    },
  );

  it('nothing is sent while the times are being read', async () => {
    mockOptions.mockImplementation(() => new Promise(() => undefined));
    await renderIn('rtl', panel()());
    await open('rtl');
    await write('rtl');
    await press(sendOf('rtl'));
    expect(disabled(sendOf('rtl'))).toBe(true);
    expect(mockClaim).not.toHaveBeenCalled();
  });

  it('a time no longer offered: its words, the pick dropped, the list read again', async () => {
    mockClaim.mockRejectedValueOnce(apiError('SLOT_NOT_OFFERED'));
    await renderIn('rtl', panel()());
    await open('rtl');
    await fireEvent.press(await screen.findByText(rowOf('rtl', TUESDAY)));
    await write('rtl');
    const reads = mockOptions.mock.calls.length;
    await press(sendOf('rtl'));
    expect(await screen.findByText(ar('session.cancellation.refused.taken'))).toBeTruthy();
    expect(disabled(sendOf('rtl'))).toBe(true);
    await waitFor(() => expect(mockOptions.mock.calls.length).toBeGreaterThan(reads));
  });
});

describe('the other party’s card (st63)', () => {
  const asked = (viewer: Viewer, requested?: AssessmentPostponeTime) =>
    ended({
      notHeldClaim: {
        by: viewer === 'student' ? 'teacher' : 'student',
        reason: REASON,
        claimedAt: AFTER,
        answerBy: ANSWER_BY,
        ...(requested === undefined
          ? {}
          : {
              requested: {
                localDate: requested.localDate,
                startTimeLocal: requested.startTimeLocal,
                timezone: requested.timezone,
                startsAt: requested.startsAt,
              },
            }),
      },
    });

  it('names the new time and the deadline to either role; a request without one names none', async () => {
    for (const viewer of ['student', 'teacher'] as const) {
      answering(asked(viewer, MONDAY));
      await inBothDirections(panel(viewer), async (_rendered, direction) => {
        expect(
          screen.getByText(said(direction, 'session.assessment.postpone.newTime')),
        ).toBeTruthy();
        expect(screen.getByText(rowOf(direction, MONDAY))).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'session.assessment.notHeld.ifAgreed', {
              when: said(direction, 'common.format.dateTime', {
                date: formatDate(ANSWER_BY, CAIRO, localeOf(direction)),
                time: formatTime(ANSWER_BY, CAIRO, localeOf(direction)),
              }),
            }),
          ),
        ).toBeTruthy();
      });
    }
    answering(asked('student'));
    await renderIn('rtl', panel()());
    expect(screen.queryByText(ar('session.assessment.postpone.newTime'))).toBeNull();
  });

  it.each([
    [true, 'said'],
    [undefined, 'not said'],
  ] as const)('agreed with timeUnavailable %s: the line is %s', async (timeUnavailable, _line) => {
    answering(asked('student', MONDAY));
    mockAnswer.mockImplementation(() => {
      // The session read again after the answer: agreed, nothing waiting.
      mockGet.mockResolvedValue(ended({ status: 'cancelled_by_agreement' }));
      return Promise.resolve({
        sessionId: SESSION_ID,
        answer: 'agreed',
        answeredAt: AFTER,
        ...(timeUnavailable === undefined ? {} : { timeUnavailable }),
      });
    });
    await renderIn('rtl', panel()());
    await press(screen.getByRole('button', { name: ar('session.assessment.notHeld.agree') }));
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: ar('session.assessment.notHeld.agree') }),
      ).toBeNull(),
    );
    const line = screen.queryByText(ar('session.assessment.notHeld.timeUnavailable'));
    expect(line !== null).toBe(timeUnavailable === true);
  });
});
