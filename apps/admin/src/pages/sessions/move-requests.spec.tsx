// 004:T090 of specs/004-sessions (R3; SRS DEC-132, FR-CANCEL-1 and FR-CANCEL-4 as amended; the
// task's «The administrator», as FR-785 for time requests) on `/sessions`, in both languages: the
// enrollment's record lists every move request («طلبات النقل») from `sessions.monitor.get`'s
// `cancellationRequests`, each with its session's number, its sender, its old time (its session's)
// and its new time in the time's own zone with the panel's beside it (none until one is chosen),
// its outcome, when it was sent and answered, and its reason only when one was sent; and the counts
// each party sent on this enrollment. None, and it says so.
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { panelTimeZone } from '../../lib/zone';
import { inBothLocales, mutation, query, renderApp, type Translate } from '../../test/app-harness';
import { ownTime, panelTime } from './words';

afterEach(() => setLocale('ar'));

const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);
const id = (suffix: string) => `0193a6f0-0000-7000-8000-${suffix.padStart(12, '0')}`;
const E1 = id('e1');
const S1 = id('51');
const S2 = id('52');
const C1 = id('c1');
const CAIRO = 'Africa/Cairo';

function session(n: number, status: string) {
  const day = String(16 + n).padStart(2, '0');
  return {
    sessionId: [S1, S2][n - 1],
    sequenceNumber: n,
    localDate: `2026-11-${day}`,
    startTimeLocal: '14:00',
    timezone: CAIRO,
    startsAt: `2026-11-${day}T12:00:00.000Z`,
    endsAt: `2026-11-${day}T13:00:00.000Z`,
    status,
    cancellable: status === 'scheduled',
    correctable: false,
  };
}

/** The new time of the student's accepted move of session 1: 20:00 in Cairo on 2026-11-20. */
const NEW_TIME = {
  localDate: '2026-11-20',
  startTimeLocal: '20:00',
  timezone: CAIRO,
  startsAt: '2026-11-20T18:00:00.000Z',
};

const MOVES = [
  {
    requestId: id('71'),
    sessionId: S2,
    requestedBy: 'teacher',
    status: 'pending',
    createdAt: '2026-11-15T08:00:00.000Z',
  },
  {
    requestId: id('72'),
    sessionId: S1,
    requestedBy: 'student',
    reason: 'سفر طارئ',
    status: 'accepted',
    createdAt: '2026-11-14T08:00:00.000Z',
    respondedAt: '2026-11-14T09:30:00.000Z',
    requested: NEW_TIME,
  },
];

let requests: readonly unknown[] = MOVES;

const detail = () => ({
  enrollment: {
    enrollmentId: E1,
    student: { userId: id('a1'), displayName: 'آمال علي', deleted: false },
    teacher: { userId: id('b1'), displayName: 'المعلمة سارة', deleted: false },
    status: 'confirmed',
    track: 'recitation',
    sessionCount: 2,
    completed: 0,
    remaining: 2,
    teacherNoShows: 0,
    repeatedAbsence: false,
    enrollmentRestoreWindowDays: 14,
  },
  sessions: [session(1, 'cancelled_by_agreement'), session(2, 'scheduled')],
  cases: [],
  cancellationRequests: requests,
  events: [],
});

function fakeApi() {
  const api = {
    sessions: {
      monitor: { list: query(), get: query() },
      cancel: mutation(),
      restore: mutation(),
      endEnrollment: mutation(),
      review: { revise: mutation() },
    },
    enrollments: { releaseSlot: mutation() },
    cases: { openManual: mutation() },
    payments: { list: query(), get: query() },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.sessions.monitor.list.query.mockResolvedValue({ items: [] });
  api.sessions.monitor.get.query.mockResolvedValue(detail());
  api.sessions.endEnrollment.mutate.mockResolvedValue({
    enrollmentId: E1,
    caseId: C1,
    slot: 'hold',
    cancelledSessions: 1,
  });
  api.home.summary.query.mockResolvedValue({
    queues: {
      applications: { open: 0, waitingOnApplicant: 0 },
      credentials: { open: 0, addedSubjects: 0 },
    },
    latestActions: [],
  });
  api.auth.me.query.mockResolvedValue({ adminId: id('99'), displayName: 'سارة', email: 'a@b.c' });
  return api;
}

const verified = { token: 't', step: 'verified' } as const;
const open = (api = fakeApi()) => ({
  ...renderApp({ at: `/sessions?enrollment=${E1}`, session: verified, api }),
  api,
});

async function panelOf(t: Translate = ar) {
  const aside = await screen.findByRole('complementary', { name: t('admin.sessions.detail.a11y') });
  const panel = within(aside);
  await panel.findByRole('region', { name: t('admin.sessions.detail.sessionsTitle') });
  return panel;
}

async function movesOf(t: Translate = ar) {
  const aside = await screen.findByRole('complementary', { name: t('admin.sessions.detail.a11y') });
  return within(
    await within(aside).findByRole('region', { name: t('admin.sessions.detail.moves.title') }),
  );
}

describe('the move requests on the enrollment’s record (004:T090)', () => {
  it('lists each with its session, sender, old and new times, outcome, dates, and a reason only when sent', async () => {
    requests = MOVES;
    await inBothLocales(
      () => open(),
      async (t) => {
        const moves = await movesOf(t);
        const accepted = within(
          moves.getByRole('listitem', {
            name: t('admin.sessions.detail.moves.row', {
              n: 1,
              by: t('admin.sessions.detail.moves.by.student'),
            }),
          }),
        );
        expect(accepted.getByText(t('admin.sessions.detail.moves.status.accepted'))).toBeTruthy();
        expect(accepted.getByText(t('admin.sessions.detail.moves.old'))).toBeTruthy();
        expect(accepted.getByText(t('admin.sessions.detail.moves.new'))).toBeTruthy();
        expect(accepted.getByText('سفر طارئ')).toBeTruthy();
        expect(accepted.queryByText(t('admin.sessions.detail.moves.newNone'))).toBeNull();
        const pending = within(
          moves.getByRole('listitem', {
            name: t('admin.sessions.detail.moves.row', {
              n: 2,
              by: t('admin.sessions.detail.moves.by.teacher'),
            }),
          }),
        );
        expect(pending.getByText(t('admin.sessions.detail.moves.status.pending'))).toBeTruthy();
        expect(pending.getByText(t('admin.sessions.detail.moves.newNone'))).toBeTruthy();
        expect(pending.queryByText(t('admin.sessions.detail.moves.reason'))).toBeNull();
        expect(
          moves.getByText(t('admin.sessions.detail.moves.counts', { student: 1, teacher: 1 })),
        ).toBeTruthy();
      },
    );
  });

  it('draws the new time in its own zone and the panel’s, and the old as its session’s', async () => {
    requests = MOVES;
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        const moves = await movesOf(t);
        const accepted = within(
          moves.getByRole('listitem', {
            name: t('admin.sessions.detail.moves.row', {
              n: 1,
              by: t('admin.sessions.detail.moves.by.student'),
            }),
          }),
        );
        expect(accepted.getByText(ownTime(session(1, 'scheduled'), t, locale))).toBeTruthy();
        expect(accepted.getByText(ownTime(NEW_TIME, t, locale))).toBeTruthy();
        expect(
          accepted.getByText(panelTime(NEW_TIME.startsAt, t, locale, panelTimeZone())),
        ).toBeTruthy();
      },
    );
  });

  it('says there is none when the enrollment has no move request', async () => {
    requests = [];
    await inBothLocales(
      () => open(),
      async (t) => {
        const moves = await movesOf(t);
        expect(moves.getByText(t('admin.sessions.detail.moves.empty'))).toBeTruthy();
      },
    );
  });
});
