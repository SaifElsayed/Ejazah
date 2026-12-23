// 002:T247's screens (frames st62, te28; `aspost`, app.js:333): «تأجيل حلقة التقييم» in one step, both
// roles, in Arabic and English. The sheet says whose assessment and when and the once-per-party rule
// with the served notice hours; «موعدها الجديد» lists `sessions.assessmentPostponeOptions`' times as
// served, with the window's days; «تأجيل الحلقة» is enabled only once a time is picked (and a reason
// written), and sends the time with the reason in one `sessions.postpone`. No free time: the sheet says
// so and the button stays off. A time no longer offered: its words, the pick dropped, the list read
// again.
import type {
  AssessmentPostponeTime,
  MeOutput,
  SessionsAssessmentPostponeOptionsOutput,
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
import { formatTime, formatWeekdayDate } from '../../../lib/formatters';
import { apiError } from '../__tests__/api-double';
import { CAIRO, ENROLLMENT_ID, SESSION_ID, session } from '../room/__tests__/room-api';
import { sessionQueryKey } from '../room/api';
import { AssessmentPanel } from './index';

const mockGet = jest.fn<(input: unknown) => Promise<SessionsGetOutput>>();
const mockPostpone = jest.fn<(input: unknown) => Promise<unknown>>();
const mockOptions = jest.fn<(input: unknown) => Promise<SessionsAssessmentPostponeOptionsOutput>>();
jest.mock('../../../lib/api', () => ({
  useApi: () => ({
    client: {
      api: {
        sessions: {
          get: { query: mockGet },
          postpone: { mutate: mockPostpone },
          assessmentPostponeOptions: { query: mockOptions },
          assessmentNotHeld: { claim: { mutate: jest.fn() }, answer: { mutate: jest.fn() } },
        },
      },
    },
  }),
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `assessment-key-${String(++mockKey)}` }));

/** An hour before the session (16:00 UTC on 2026-11-11). */
const BEFORE = '2026-11-11T15:00:00.000Z';
const REASON = 'سفر طارئ';

const time = (n: number, startsAt: string): AssessmentPostponeTime => ({
  makeupTimeId: `0193a6f0-0000-7000-8000-0000000007b${String(n)}`,
  localDate: startsAt.slice(0, 10),
  startTimeLocal: '20:00',
  timezone: CAIRO,
  startsAt,
  durationMinutes: 45,
});
const MONDAY = time(1, '2026-11-16T18:00:00.000Z');
const THURSDAY = time(2, '2026-11-19T15:00:00.000Z');
const FRIDAY = time(3, '2026-11-20T15:00:00.000Z');
const served = (
  times: readonly AssessmentPostponeTime[] = [MONDAY, THURSDAY, FRIDAY],
): SessionsAssessmentPostponeOptionsOutput => ({
  times: [...times],
  windowDays: 7,
  noticeHours: 12,
});

const me = (role: 'student' | 'teacher') =>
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
const buttonOf = (direction: Direction, key: MessageKey) =>
  screen.queryByRole('button', { name: said(direction, key) });
const disabled = (node: { props: { accessibilityState?: { disabled?: boolean } } } | null) =>
  node?.props.accessibilityState?.disabled === true;
const rowOf = (direction: Direction, of: AssessmentPostponeTime) =>
  said(direction, 'common.format.dateTime', {
    date: formatWeekdayDate(of.startsAt, CAIRO, localeOf(direction)),
    time: formatTime(of.startsAt, CAIRO, localeOf(direction)),
  });

let queries: QueryClient;
const panel =
  (viewer: 'student' | 'teacher' = 'student') =>
  (): ReactElement => (
    <QueryClientProvider client={queries}>
      <AssessmentPanel sessionId={SESSION_ID} viewer={viewer} />
    </QueryClientProvider>
  );

beforeEach(() => {
  mockGet.mockReset();
  mockPostpone.mockReset();
  mockOptions.mockReset();
  mockOptions.mockResolvedValue(served());
  mockPostpone.mockResolvedValue({ postponementId: 'p1', sessionIds: [SESSION_ID] });
  mockKey = 0;
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me('student'));
  const read = session({ sequenceNumber: 1, assessmentPostponeOpen: true });
  mockGet.mockResolvedValue(read);
  queries.setQueryData(sessionQueryKey(SESSION_ID), read);
  jest.useFakeTimers({ now: new Date(BEFORE) });
});
afterEach(async () => {
  await cleanup();
  queries.clear();
  jest.useRealTimers();
});

async function open(direction: Direction): Promise<void> {
  await fireEvent.press(buttonOf(direction, 'session.assessment.postpone.action')!);
}

describe('«تأجيل حلقة التقييم» in one step (st62, te28)', () => {
  // PR #185 r1, M16.
  it('names the teacher by their title to the student, and the student by their name to the teacher', async () => {
    const titled = ar('common.party.titled', { gender: 'male', name: 'يوسف أحمد' });
    for (const [viewer, name] of [
      ['student', titled],
      ['teacher', 'يوسف أحمد'],
    ] as const) {
      await renderIn('rtl', panel(viewer)());
      await open('rtl');
      expect(
        await screen.findByText(ar('session.assessment.postpone.with', { name })),
      ).toBeTruthy();
      await cleanup();
    }
  });

  it('the student: the rule, «موعدها الجديد» as served, «تأجيل الحلقة» off until a pick, then sent with it', async () => {
    await inBothDirections(panel(), async (_rendered, direction) => {
      await open(direction);
      expect(
        await screen.findByText(said(direction, 'session.assessment.postpone.rule', { hours: 12 })),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'session.assessment.postpone.newTime'))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'session.assessment.postpone.fromMakeupAfter', {
            viewer: 'student',
            gender: 'male',
            days: 7,
          }),
        ),
      ).toBeTruthy();
      // As served: all three, nearest first.
      expect(screen.getAllByRole('radio')).toHaveLength(3);
      expect(
        within(screen.getAllByRole('radio')[0]!).getByText(rowOf(direction, MONDAY)),
      ).toBeTruthy();
      await fireEvent.changeText(
        screen.getByLabelText(said(direction, 'session.assessment.postpone.reason')),
        REASON,
      );
      expect(disabled(buttonOf(direction, 'session.assessment.postpone.send'))).toBe(true);
      await fireEvent.press(screen.getByText(rowOf(direction, THURSDAY)));
      expect(disabled(buttonOf(direction, 'session.assessment.postpone.send'))).toBe(false);
    });
    expect(mockOptions).toHaveBeenCalledWith({ enrollmentId: ENROLLMENT_ID });
    await renderIn('rtl', panel()());
    await open('rtl');
    await fireEvent.press(await screen.findByText(rowOf('rtl', THURSDAY)));
    await fireEvent.changeText(
      screen.getByLabelText(ar('session.assessment.postpone.reason')),
      REASON,
    );
    await act(async () => {
      await fireEvent.press(buttonOf('rtl', 'session.assessment.postpone.send')!);
    });
    expect(mockPostpone).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      reason: REASON,
      makeupTimeId: THURSDAY.makeupTimeId,
      localDate: THURSDAY.localDate,
      idempotencyKey: 'assessment-key-1',
    });
  });

  it('nothing is sent before a time is picked', async () => {
    await renderIn('rtl', panel()());
    await open('rtl');
    await screen.findAllByRole('radio');
    await fireEvent.changeText(
      screen.getByLabelText(ar('session.assessment.postpone.reason')),
      REASON,
    );
    await act(async () => {
      await fireEvent.press(buttonOf('rtl', 'session.assessment.postpone.send')!);
    });
    expect(mockPostpone).not.toHaveBeenCalled();
  });

  it('the teacher: his own make-up times, sent the same way', async () => {
    queries.setQueryData(ME_QUERY_KEY, me('teacher'));
    await inBothDirections(panel('teacher'), async (_rendered, direction) => {
      await open(direction);
      expect(
        await screen.findByText(
          said(direction, 'session.assessment.postpone.fromMakeupAfter', {
            viewer: 'teacher',
            gender: 'male',
            days: 7,
          }),
        ),
      ).toBeTruthy();
    });
    await renderIn('rtl', panel('teacher')());
    await open('rtl');
    await fireEvent.press(await screen.findByText(rowOf('rtl', MONDAY)));
    await fireEvent.changeText(
      screen.getByLabelText(ar('session.assessment.postpone.reason')),
      REASON,
    );
    await act(async () => {
      await fireEvent.press(buttonOf('rtl', 'session.assessment.postpone.send')!);
    });
    expect(mockPostpone).toHaveBeenCalledWith(
      expect.objectContaining({ makeupTimeId: MONDAY.makeupTimeId, localDate: MONDAY.localDate }),
    );
  });

  it('no free time inside the window: the sheet says so and «تأجيل الحلقة» stays off', async () => {
    mockOptions.mockResolvedValue(served([]));
    await inBothDirections(panel(), async (_rendered, direction) => {
      await open(direction);
      expect(
        await screen.findByText(
          said(direction, 'session.assessment.postpone.noTime', {
            viewer: 'student',
            gender: 'male',
            days: 7,
          }),
        ),
      ).toBeTruthy();
      expect(screen.queryAllByRole('radio')).toHaveLength(0);
      await fireEvent.changeText(
        screen.getByLabelText(said(direction, 'session.assessment.postpone.reason')),
        REASON,
      );
      expect(disabled(buttonOf(direction, 'session.assessment.postpone.send'))).toBe(true);
    });
  });

  it('a time no longer offered: its words, the pick dropped, the list read again', async () => {
    mockPostpone.mockRejectedValueOnce(apiError('SLOT_NOT_OFFERED'));
    await renderIn('rtl', panel()());
    await open('rtl');
    await fireEvent.press(await screen.findByText(rowOf('rtl', THURSDAY)));
    await fireEvent.changeText(
      screen.getByLabelText(ar('session.assessment.postpone.reason')),
      REASON,
    );
    const reads = mockOptions.mock.calls.length;
    await act(async () => {
      await fireEvent.press(buttonOf('rtl', 'session.assessment.postpone.send')!);
    });
    expect(await screen.findByText(ar('session.cancellation.refused.taken'))).toBeTruthy();
    expect(disabled(buttonOf('rtl', 'session.assessment.postpone.send'))).toBe(true);
    await waitFor(() => expect(mockOptions.mock.calls.length).toBeGreaterThan(reads));
  });
});
