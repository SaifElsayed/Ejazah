// 006:T030 of specs/006-programme (B-FA; SRS DEC-116's note, FR-754's note of 2026-12-01; the owner's «لا
// انا عايز زر التجديد يكون لكل اشتراك», «يبقى شغال ديفولت», «يبقى باهت وهو مفتوح لو ممنوع يتقفل والعكس صحيح»
// and «المفروض … مش احترافية انه يضغط وبعدين يظهرله»): the renewal switch of one recitation enrollment, on
// the teacher's screen of that student's enrollment, in Arabic and English. From `programme.get`:
// on, the line that the student is offered the renewal with the weekly time held `renewalPayDays`; off,
// that none is; while the renewal is open (`renewalLockedUntil`), the switch stays on, faded and
// disabled, with the caption naming the student and the date. Ended with the switch off, the late open's
// state is shown before any press (`renewalLateOpen`): `can_open` with its dates, the switch enabled;
// `late_open_passed` and `time_taken` with their lines, the switch disabled. A press sends
// `programme.setRenewal` keyed; a race's refusal is said in its words. No switch on an ijazah programme.
import type { ProgrammeGetOutput, TeacherStudentsGetOutput } from '@ijazah/contracts';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { StyleSheet } from 'react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { tokens } from '../../../design/tokens';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatDate } from '../../../lib/formatters';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { TeacherEnrollment } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn() },
  useLocalSearchParams: () => ({ enrollmentId: '0193a6f0-0000-7000-8000-0000000000e1' }),
}));
jest.mock('expo-linking', () => ({ openURL: jest.fn(async () => undefined) }));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `renewal-key-${++mockKey}` }));

const CAIRO = 'Africa/Cairo';
const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };
const STUDENT = 'يوسف أحمد';
const PAY_DAYS = 5;
const LOCKED_UNTIL = '2026-12-06T10:00:00.000Z';
const ENDED_AT = '2026-11-28T17:00:00.000Z';
const LATE_UNTIL = '2026-12-05T17:00:00.000Z';

const session = {
  sessionId: '0193a6f0-0000-7000-8000-000000000501',
  sequenceNumber: 1,
  localDate: '2026-11-19',
  startTimeLocal: '20:00',
  timezone: CAIRO,
  startsAt: '2026-11-19T18:00:00.000Z',
  endsAt: '2026-11-19T18:45:00.000Z',
  status: 'done' as const,
  pendingCancellation: false,
  disputed: false,
};

function enrollment(of: Partial<TeacherStudentsGetOutput> = {}): TeacherStudentsGetOutput {
  return {
    enrollmentId: ENROLLMENT_ID,
    student: {
      studentId: '0193a6f0-0000-7000-8000-0000000000b9',
      displayName: STUDENT,
      displayNameOrNull: STUDENT,
      deleted: false,
    },
    summary: { subject: QURAN, track: 'recitation', sessionCount: 4, sessionDurationMinutes: 45 },
    status: 'confirmed',
    paused: false,
    last: session,
    upcoming: 0,
    completed: 1,
    remaining: 3,
    sessions: [session],
    ijazahRequest: null,
    programme: { state: 'active', payBy: null, payReminderFrom: null },
    ...of,
  };
}

function programme(of: Partial<ProgrammeGetOutput> = {}): ProgrammeGetOutput {
  return {
    state: 'active',
    offerDueAt: null,
    payBy: null,
    offer: null,
    plan: 'in_full',
    monthsPaid: 0,
    monthCount: null,
    nextDueAt: null,
    paused: null,
    renewOpen: false,
    chargePending: false,
    payeePending: false,
    payBlocked: false,
    teacherUnavailable: false,
    card: null,
    stopRequestFrom: null,
    payReminderFrom: null,
    offerTerms: null,
    stopRequestOpen: false,
    ...of,
  };
}

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
const dateIn = (direction: Direction, instant: string) =>
  formatDate(instant, CAIRO, localeOf(direction));

let queries: QueryClient;
const within = (ui: ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui}</QueryClientProvider>
);

function planting(read: TeacherStudentsGetOutput, answer: ProgrammeGetOutput): void {
  mockApi.api.teacher.students.get.query.mockResolvedValue(read);
  mockApi.api.programme.get.query.mockResolvedValue(answer);
}

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.value.client.publicConfig.mockImplementation(async () => ({
    supportEmail: 'support@ijazah.test',
    termsVersion: '2026-10',
    checkout: {
      confirmationTimeoutSeconds: 15,
      processingPollSeconds: 2,
      confirmingPollSeconds: 30,
      confirmingPollWindowMinutes: 10,
    },
    teacherSharePercent: 70,
    paymentMode: 'test',
    programmeEnabled: true,
    packageCreation: { ijazah: true, recitation: true },
    renewalPayDays: PAY_DAYS,
  }));
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, {
    userId: '0193a6f0-0000-7000-8000-000000000002',
    role: 'teacher',
    displayName: 'سارة عادل',
    timezone: CAIRO,
  });
  mockKey = 0;
});

/** The switch, its value, whether it can be pressed, and whether it is drawn faded. */
async function theSwitch(direction: Direction) {
  const found = await screen.findByRole('switch', {
    name: said(direction, 'teacher.programme.renewal.title'),
  });
  return found;
}
function faded(node: { parent: unknown }): boolean {
  let at = node as { parent: unknown; props?: { style?: unknown } } | null;
  while (at !== null && at !== undefined) {
    const style = StyleSheet.flatten(at.props?.style as never) as { opacity?: number } | undefined;
    if (style?.opacity === tokens.opacity.disabled) return true;
    at = at.parent as typeof at;
  }
  return false;
}

describe('the renewal switch of a recitation enrollment (FR-754, the owner 2026-12-01)', () => {
  it('on: drawn on, the line naming the student and the days the time is held, and turned off keyed', async () => {
    planting(enrollment(), programme({ renewalEnabled: true }));
    mockApi.api.programme.setRenewal.mutate.mockResolvedValue({ renewalEnabled: false });
    await inBothDirections(within(<TeacherEnrollment />), async (_rendered, direction) => {
      const toggle = await theSwitch(direction);
      expect(toggle.props.value).toBe(true);
      expect(toggle.props.disabled).not.toBe(true);
      expect(faded(toggle)).toBe(false);
      expect(
        await screen.findByText(
          said(direction, 'teacher.programme.renewal.onLine', { name: STUDENT, days: PAY_DAYS }),
        ),
      ).toBeTruthy();
    });
    await renderIn('rtl', within(<TeacherEnrollment />)());
    fireEvent(await theSwitch('rtl'), 'valueChange', false);
    await waitFor(() =>
      expect(mockApi.api.programme.setRenewal.mutate).toHaveBeenCalledWith({
        enrollmentId: ENROLLMENT_ID,
        on: false,
        idempotencyKey: expect.any(String),
      }),
    );
    await waitFor(() =>
      expect(mockApi.api.programme.get.query.mock.calls.length).toBeGreaterThanOrEqual(2),
    );
  });

  it('off: drawn off, the line that no renewal is offered, and turned on keyed', async () => {
    planting(enrollment(), programme({ renewalEnabled: false }));
    mockApi.api.programme.setRenewal.mutate.mockResolvedValue({ renewalEnabled: true });
    await inBothDirections(within(<TeacherEnrollment />), async (_rendered, direction) => {
      const toggle = await theSwitch(direction);
      expect(toggle.props.value).toBe(false);
      expect(toggle.props.disabled).not.toBe(true);
      expect(
        screen.getByText(said(direction, 'teacher.programme.renewal.offLine', { name: STUDENT })),
      ).toBeTruthy();
    });
    await renderIn('rtl', within(<TeacherEnrollment />)());
    fireEvent(await theSwitch('rtl'), 'valueChange', true);
    await waitFor(() =>
      expect(mockApi.api.programme.setRenewal.mutate).toHaveBeenCalledWith({
        enrollmentId: ENROLLMENT_ID,
        on: true,
        idempotencyKey: expect.any(String),
      }),
    );
  });

  it('a retry after a lost answer sends the same key; another wanted state a new one', async () => {
    planting(enrollment(), programme({ renewalEnabled: true }));
    mockApi.api.programme.setRenewal.mutate.mockRejectedValueOnce(new Error('network'));
    mockApi.api.programme.setRenewal.mutate.mockResolvedValueOnce({ renewalEnabled: false });
    await renderIn('rtl', within(<TeacherEnrollment />)());
    fireEvent(await theSwitch('rtl'), 'valueChange', false);
    await screen.findByText(ar('common.state.actionError'));
    fireEvent(await theSwitch('rtl'), 'valueChange', false);
    await waitFor(() => expect(mockApi.api.programme.setRenewal.mutate).toHaveBeenCalledTimes(2));
    const [first, second] = mockApi.api.programme.setRenewal.mutate.mock.calls.map(
      ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
    );
    expect(second).toBe(first);
  });

  it('locked while the renewal is open: on, faded and disabled, the caption naming the student and the date', async () => {
    planting(enrollment(), programme({ renewalEnabled: true, renewalLockedUntil: LOCKED_UNTIL }));
    await inBothDirections(within(<TeacherEnrollment />), async (_rendered, direction) => {
      const toggle = await theSwitch(direction);
      expect(toggle.props.value).toBe(true);
      expect(toggle.props.disabled).toBe(true);
      expect(faded(toggle)).toBe(true);
      expect(
        screen.getByText(
          said(direction, 'teacher.programme.renewalLocked', {
            date: dateIn(direction, LOCKED_UNTIL),
            name: STUDENT,
          }),
        ),
      ).toBeTruthy();
    });
    expect(mockApi.api.programme.setRenewal.mutate).not.toHaveBeenCalled();
  });

  it('ended, can open: the end and the last day shown before any press, the switch off and enabled', async () => {
    planting(
      enrollment({ status: 'completed' }),
      programme({
        state: 'closed',
        renewalEnabled: false,
        renewalLateOpen: { state: 'can_open', endedAt: ENDED_AT, until: LATE_UNTIL },
      }),
    );
    mockApi.api.programme.setRenewal.mutate.mockResolvedValue({
      renewalEnabled: true,
      lateOpen: { outcome: 'opened', enrollmentId: '0193a6f0-0000-7000-8000-0000000000e2' },
    });
    await inBothDirections(within(<TeacherEnrollment />), async (_rendered, direction) => {
      const toggle = await theSwitch(direction);
      expect(toggle.props.value).toBe(false);
      expect(toggle.props.disabled).not.toBe(true);
      expect(
        screen.getByText(
          said(direction, 'teacher.programme.renewal.canOpen', {
            date: dateIn(direction, ENDED_AT),
            until: dateIn(direction, LATE_UNTIL),
          }),
        ),
      ).toBeTruthy();
    });
    await renderIn('rtl', within(<TeacherEnrollment />)());
    fireEvent(await theSwitch('rtl'), 'valueChange', true);
    await waitFor(() =>
      expect(mockApi.api.programme.setRenewal.mutate).toHaveBeenCalledWith({
        enrollmentId: ENROLLMENT_ID,
        on: true,
        idempotencyKey: expect.any(String),
      }),
    );
  });

  it('ended, the days passed: said before any press, the switch off and disabled, nothing sent', async () => {
    planting(
      enrollment({ status: 'completed' }),
      programme({
        state: 'closed',
        renewalEnabled: false,
        renewalLateOpen: { state: 'late_open_passed', endedAt: ENDED_AT, until: LATE_UNTIL },
      }),
    );
    await inBothDirections(within(<TeacherEnrollment />), async (_rendered, direction) => {
      const toggle = await theSwitch(direction);
      expect(toggle.props.value).toBe(false);
      expect(toggle.props.disabled).toBe(true);
      expect(faded(toggle)).toBe(true);
      expect(
        screen.getByText(
          said(direction, 'teacher.programme.renewal.latePassed', {
            until: dateIn(direction, LATE_UNTIL),
          }),
        ),
      ).toBeTruthy();
    });
    expect(mockApi.api.programme.setRenewal.mutate).not.toHaveBeenCalled();
  });

  it('ended, the weekly time taken: said before any press, the switch off and disabled', async () => {
    planting(
      enrollment({ status: 'completed' }),
      programme({
        state: 'closed',
        renewalEnabled: false,
        renewalLateOpen: { state: 'time_taken', endedAt: ENDED_AT, until: LATE_UNTIL },
      }),
    );
    await inBothDirections(within(<TeacherEnrollment />), async (_rendered, direction) => {
      const toggle = await theSwitch(direction);
      expect(toggle.props.value).toBe(false);
      expect(toggle.props.disabled).toBe(true);
      expect(screen.getByText(said(direction, 'teacher.programme.renewal.timeTaken'))).toBeTruthy();
    });
  });

  describe('a race: each refusal in its words, the switch read again', () => {
    const cases: readonly {
      readonly name: string;
      readonly enabled: boolean;
      readonly error: unknown;
      readonly key: MessageKey;
      readonly values?: MessageValues;
    }[] = [
      {
        name: 'renewal_lock',
        enabled: true,
        error: apiError('CONFLICT', [
          { path: 'cause', code: 'renewal_lock' },
          { path: 'until', code: LOCKED_UNTIL },
        ]),
        key: 'teacher.programme.renewalLocked',
        values: { date: dateIn('rtl', LOCKED_UNTIL), name: STUDENT },
      },
      {
        name: 'late_open_passed',
        enabled: false,
        error: apiError('CONFLICT', [
          { path: 'cause', code: 'late_open_passed' },
          { path: 'until', code: LATE_UNTIL },
        ]),
        key: 'teacher.programme.renewal.latePassed',
        values: { until: dateIn('rtl', LATE_UNTIL) },
      },
      {
        name: 'time_taken',
        enabled: false,
        error: apiError('CONFLICT', [{ path: 'cause', code: 'time_taken' }]),
        key: 'teacher.programme.renewal.timeTaken',
      },
      {
        name: 'NOT_FOUND',
        enabled: false,
        error: apiError('NOT_FOUND'),
        key: 'common.state.actionError',
      },
    ];
    for (const { name, enabled, error, key, values } of cases) {
      it(name, async () => {
        planting(enrollment(), programme({ renewalEnabled: enabled }));
        mockApi.api.programme.setRenewal.mutate.mockRejectedValue(error);
        await renderIn('rtl', within(<TeacherEnrollment />)());
        fireEvent(await theSwitch('rtl'), 'valueChange', !enabled);
        expect(await screen.findByText(ar(key, values))).toBeTruthy();
        await waitFor(() =>
          expect(mockApi.api.programme.get.query.mock.calls.length).toBeGreaterThanOrEqual(2),
        );
      });
    }
  });

  // PR #165 r1, the owner's «موافق ب» (2026-12-02; «يبان مقفول من الأول، مش يضغط ويترفض»): Follow-up 1's
  // three states are shown before a press, as `time_taken` is, and a race's refusal of each keeps the
  // switch off with the same line. `renewal_unavailable` (the review session, 2026-12-02: a suspended
  // party, never named on the wire) has a line that names no party and no suspension.
  describe('Follow-up 1’s three: closed before a press, and the same line after a refused one', () => {
    const states = [
      { state: 'package_inactive', key: 'teacher.programme.renewal.packageInactive' },
      { state: 'payee_unverified', key: 'teacher.programme.renewal.payeeUnverified' },
      { state: 'renewal_unavailable', key: 'teacher.programme.renewal.unavailable' },
    ] as const;

    for (const { state, key } of states) {
      it(`${state}: said before any press, the switch off, faded and disabled, nothing sent`, async () => {
        planting(
          enrollment({ status: 'completed' }),
          programme({
            state: 'closed',
            renewalEnabled: false,
            renewalLateOpen: { state, endedAt: ENDED_AT, until: LATE_UNTIL },
          }),
        );
        await inBothDirections(within(<TeacherEnrollment />), async (_rendered, direction) => {
          const toggle = await theSwitch(direction);
          expect(toggle.props.value).toBe(false);
          expect(toggle.props.disabled).toBe(true);
          expect(faded(toggle)).toBe(true);
          expect(screen.getByText(said(direction, key))).toBeTruthy();
          expect(screen.queryByText(new RegExp(state))).toBeNull();
        });
        expect(mockApi.api.programme.setRenewal.mutate).not.toHaveBeenCalled();
      });

      for (const direction of ['rtl', 'ltr'] as const) {
        it(`${state}, ${direction}: a refused press in a race keeps the switch off with the same line`, async () => {
          planting(
            enrollment({ status: 'completed' }),
            programme({
              state: 'closed',
              renewalEnabled: false,
              renewalLateOpen: { state: 'can_open', endedAt: ENDED_AT, until: LATE_UNTIL },
            }),
          );
          mockApi.api.programme.setRenewal.mutate.mockRejectedValue(
            apiError('CONFLICT', [{ path: 'cause', code: state }]),
          );
          await renderIn(direction, within(<TeacherEnrollment />)());
          fireEvent(await theSwitch(direction), 'valueChange', true);
          expect(await screen.findByText(said(direction, key))).toBeTruthy();
          expect((await theSwitch(direction)).props.value).toBe(false);
          expect(screen.queryByText(new RegExp(state))).toBeNull();
        });
      }
    }
  });

  it('no switch on an ijazah programme (the read carries none), nor on an enrollment that is no programme', async () => {
    planting(
      enrollment({
        summary: {
          subject: QURAN,
          track: 'ijazah_track',
          sessionCount: 1,
          sessionDurationMinutes: 30,
        },
      }),
      programme(),
    );
    await inBothDirections(within(<TeacherEnrollment />), async (_rendered, direction) => {
      expect(await screen.findByText(STUDENT)).toBeTruthy();
      await waitFor(() => expect(mockApi.api.programme.get.query).toHaveBeenCalled());
      expect(screen.queryByRole('switch')).toBeNull();
      expect(screen.queryByText(said(direction, 'teacher.programme.renewal.title'))).toBeNull();
    });
  });
});
