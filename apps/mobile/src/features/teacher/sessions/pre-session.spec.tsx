// T018 of specs/004-sessions (FR-434; screens.md `TeacherPreSession`): the teacher's pre-session screen, in
// Arabic and English: a deleted counterparty is the teacher's stand-in for the other role (T007), and
// the join opens the teacher's own room with the session's id. The screen's body is the shared one
// (`features/shared/room/pre-session.spec.tsx`).
import type { MeOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { PermissionsAndroid, Platform } from 'react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import {
  CAIRO,
  ENROLLMENT_ID,
  roomApi,
  SESSION_ID,
  session,
} from '../../shared/room/__tests__/room-api';
import { TeacherPreSession, TEACHER_ROOM_ROUTE } from './index';

jest.mock('livekit-client', () => require('../../shared/room/__tests__/fake-room'));
// 005:T021: the report's idempotency key.
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `report-key-${++mockKey}` }));

let mockApi = roomApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    back: jest.fn(),
    push: (to: unknown) => mockPush(to),
    replace: (to: unknown) => mockReplace(to),
  },
  useLocalSearchParams: () => ({ id: '0193a6f0-0000-7000-8000-0000000000c1' }),
}));

const said = (direction: Direction, key: Parameters<typeof translate>[1]) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);
const me = { userId: '0193a6f0-0000-7000-8000-000000000002', timezone: CAIRO } as MeOutput;

let queries: QueryClient;
const ui = () => (
  <QueryClientProvider client={queries}>
    <TeacherPreSession />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = roomApi();
  mockPush.mockReset();
  mockReplace.mockReset();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
  jest.useFakeTimers({ now: new Date('2026-11-11T15:50:00.000Z') });
});

afterEach(() => {
  queries.clear();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('TeacherPreSession (FR-434)', () => {
  it('names a deleted counterparty by the stand-in, and opens the teacher’s room', async () => {
    mockApi.sessions.get.query.mockResolvedValue(
      session({
        counterparty: {
          userId: '0193a6f0-0000-7000-8000-0000000000b8',
          displayName: null,
          deleted: true,
        },
      }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'common.party.deletedStudent'))).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'session.pre.join') }),
      );
    });
    expect(mockPush).toHaveBeenCalledWith({
      pathname: TEACHER_ROOM_ROUTE,
      params: { id: SESSION_ID },
    });
    expect(TEACHER_ROOM_ROUTE).toBe('/(teacher)/sessions/room');
    expect(mockApi.sessions.join.mutate).not.toHaveBeenCalled();
  });
});

// 005:T021 (FR-614; the note under T021, Q-T4 (a), Q-T5 (a)): from a session, the teacher's
// «gender incorrect» files a gender flag on the student `sessions.get`'s `counterparty.userId`
// names, never a report.
describe('the report from the session (005:T021, FR-614)', () => {
  it('flags the student’s declared gender, and answers «received» only', async () => {
    const read = session();
    const create = jest.fn(async (_input: unknown) => ({ received: true }));
    const raise = jest.fn(async (_input: unknown) => ({ received: true }));
    Object.assign(mockApi.api, {
      reports: { create: { mutate: create } },
      genderFlags: { raise: { mutate: raise } },
    });
    mockApi.sessions.get.query.mockResolvedValue(read);
    await inBothDirections(ui, async (_rendered, direction) => {
      const name = read.counterparty.displayName ?? '';
      expect(await screen.findByText(name)).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'common.a11y.report') }),
      );
      const locale = direction === 'rtl' ? 'ar' : 'en';
      expect(
        screen.getByText(translate(locale, 'teacher.report.title', { student: name })),
      ).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('radio', {
          name: said(direction, 'teacher.report.reasons.genderIncorrect'),
        }),
      );
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'teacher.report.submit') }),
      );
      expect(await screen.findByText(said(direction, 'common.toast.reportSent'))).toBeTruthy();
      expect(raise).toHaveBeenLastCalledWith({
        flaggedUserId: read.counterparty.userId,
        reason: said(direction, 'teacher.report.reasons.genderIncorrect'),
        idempotencyKey: expect.any(String),
      });
    });
    expect(create).not.toHaveBeenCalled();
  });
});

// 002:T241 (frame te2): «الحلقة» names the enrollment's track and the session's place in it, read
// from the teacher's own read of the enrollment (`sessions.get` answers neither).
describe('the session’s place (002:T241)', () => {
  it('names the track and «n من m» from the enrollment', async () => {
    mockApi.sessions.get.query.mockResolvedValue(session());
    const get = jest.fn(async (_input: unknown) => ({
      summary: { track: 'recitation', sessionCount: 4 },
      sessions: [{ sessionId: SESSION_ID, startsAt: session().startsAt, status: 'scheduled' }],
    }));
    Object.assign(mockApi.api, { teacher: { students: { get: { query: get } } } });
    await inBothDirections(ui, async (_rendered, direction) => {
      const locale = direction === 'rtl' ? 'ar' : 'en';
      expect(
        await screen.findByText(
          translate(locale, 'session.pre.sessionPlace', {
            track: translate(locale, 'common.track.recitation'),
            n: 1,
            total: 4,
          }),
        ),
      ).toBeTruthy();
    });
    expect(get).toHaveBeenCalledWith({ enrollmentId: ENROLLMENT_ID });
  });
});

// 002:T266 (PR #185 r1 m10): an old notification opens this route with a session long over.
describe('a session with its result (002:T266)', () => {
  it.each([
    ['done', true],
    ['cancelled_by_agreement', false],
  ] as const)('%s: gives its place to the past page: %s', async (status, leaves) => {
    mockApi.sessions.get.query.mockResolvedValue(session({ status }));
    const get = jest.fn(async (_input: unknown) => ({
      summary: { track: 'recitation', sessionCount: 4 },
      sessions: [{ sessionId: SESSION_ID, startsAt: session().startsAt, status }],
    }));
    Object.assign(mockApi.api, { teacher: { students: { get: { query: get } } } });
    await renderIn('rtl', ui());
    if (leaves) {
      await waitFor(() =>
        expect(mockReplace).toHaveBeenCalledWith({
          pathname: '/(teacher)/students/[enrollmentId]/sessions',
          params: { enrollmentId: ENROLLMENT_ID, session: SESSION_ID },
        }),
      );
      expect(mockReplace).toHaveBeenCalledTimes(1);
    } else {
      expect(await screen.findByText(said('rtl', 'session.pre.unavailable'))).toBeTruthy();
      expect(mockReplace).not.toHaveBeenCalled();
    }
    expect(screen.queryByRole('button', { name: said('rtl', 'session.pre.join') })).toBeNull();
  });
});
