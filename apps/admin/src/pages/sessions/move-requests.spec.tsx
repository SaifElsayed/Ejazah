// 004:T090 of specs/004-sessions (R3; SRS DEC-132, FR-CANCEL-1 and FR-CANCEL-4 as amended; the
// task's «The administrator», as FR-785 for time requests) on `/sessions`, in both languages: the
// enrollment's record lists every move request («طلبات النقل») from `sessions.monitor.get`'s
// `cancellationRequests`, each with its session's number, its sender, its old time (its session's)
// and its new time in the time's own zone with the panel's beside it (none until one is chosen),
// its outcome, when it was sent and answered, and its reason (the server's fixed MSA text when none
// was sent, the owner's (أ) of 12/14); and the counts each party sent on this enrollment. None, and it says so.
import { MOVE_REQUEST_NO_REASON_TEXT } from '@ijazah/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { panelTimeZone } from '../../lib/zone';
import {
  inBothLocales,
  mutation,
  query,
  refusal,
  renderApp,
  type Translate,
} from '../../test/app-harness';
import { instant, ownTime, panelTime } from './words';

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
    reason: MOVE_REQUEST_NO_REASON_TEXT,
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
      moveRequests: { withdraw: mutation(), return: mutation() },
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
  it('lists each with its session, sender, old and new times, outcome, dates, and its reason, the fixed text when none was sent', async () => {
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
        expect(pending.getByText(MOVE_REQUEST_NO_REASON_TEXT)).toBeTruthy();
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

// 004:T090 (R3; the owner's B1 (a1) of 2026-12-14): the administrator withdraws a pending request
// (its held time freed) or returns a closed one to its sender's weekly count, each with a mandatory
// reason and a key minted when the dialog opens and reused on its retry; a withdrawn or returned
// request says so, with when and why.
const KEY = /^[A-Za-z0-9_-]{16,128}$/;
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

async function dialog(title: string) {
  const heading = await screen.findByRole('heading', { level: 2, name: title });
  return within(heading.closest('section.dialog') as HTMLElement);
}

const rowOf = (
  moves: ReturnType<typeof within>,
  n: number,
  by: 'student' | 'teacher',
  t: Translate = ar,
) =>
  within(
    moves.getByRole('listitem', {
      name: t('admin.sessions.detail.moves.row', {
        n,
        by: t(`admin.sessions.detail.moves.by.${by}` as MessageKey),
      }),
    }),
  );

const WITHDRAWN = {
  requestId: id('73'),
  sessionId: S2,
  requestedBy: 'student',
  status: 'withdrawn',
  createdAt: '2026-11-13T08:00:00.000Z',
  withdrawnAt: '2026-11-13T09:00:00.000Z',
  withdrawReason: 'طلب مكرر',
  returnedAt: '2026-11-13T10:00:00.000Z',
  returnReason: 'خطأ من النظام',
};

describe('the administrator’s withdraw and return of a move request (004:T090, B1 (a1))', () => {
  it('offers the withdrawal on a pending request and the return on a closed one, none on a returned one', async () => {
    requests = [...MOVES, WITHDRAWN];
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        const moves = await movesOf(t);
        const pending = rowOf(moves, 2, 'teacher', t);
        expect(
          pending.getByRole('button', { name: t('admin.sessions.detail.moves.withdraw.action') }),
        ).toBeTruthy();
        expect(
          pending.queryByRole('button', { name: t('admin.sessions.detail.moves.exclude.action') }),
        ).toBeNull();
        const accepted = rowOf(moves, 1, 'student', t);
        expect(
          accepted.getByRole('button', { name: t('admin.sessions.detail.moves.exclude.action') }),
        ).toBeTruthy();
        expect(
          accepted.queryByRole('button', {
            name: t('admin.sessions.detail.moves.withdraw.action'),
          }),
        ).toBeNull();
        const withdrawn = rowOf(moves, 2, 'student', t);
        expect(withdrawn.getByText(t('admin.sessions.detail.moves.status.withdrawn'))).toBeTruthy();
        expect(
          withdrawn.getByText(
            t('admin.sessions.detail.moves.withdrawnAt', {
              when: instant(WITHDRAWN.withdrawnAt, t, locale, panelTimeZone()),
            }),
          ),
        ).toBeTruthy();
        expect(withdrawn.getByText('طلب مكرر')).toBeTruthy();
        expect(
          withdrawn.getByText(
            t('admin.sessions.detail.moves.excludedAt', {
              when: instant(WITHDRAWN.returnedAt, t, locale, panelTimeZone()),
            }),
          ),
        ).toBeTruthy();
        expect(withdrawn.getByText('خطأ من النظام')).toBeTruthy();
        expect(withdrawn.queryAllByRole('button')).toEqual([]);
      },
    );
  });

  it('withdraws with a mandatory reason and a key, and reads the record again', async () => {
    requests = MOVES;
    const { api } = open();
    api.sessions.moveRequests.withdraw.mutate.mockResolvedValue({
      requestId: id('71'),
      enrollmentId: E1,
      status: 'withdrawn',
      returned: false,
    });
    const moves = await movesOf();
    fireEvent.click(
      rowOf(moves, 2, 'teacher').getByRole('button', {
        name: ar('admin.sessions.detail.moves.withdraw.action'),
      }),
    );
    const box = await dialog(ar('admin.sessions.detail.moves.withdraw.title'));
    expect(box.getByText(ar('admin.sessions.detail.moves.withdraw.effect'))).toBeTruthy();
    const confirm = box.getByRole('button', {
      name: ar('admin.sessions.detail.moves.withdraw.confirm'),
    });
    fireEvent.change(box.getByLabelText(ar('admin.sessions.detail.moves.withdraw.reasonLabel')), {
      target: { value: '   ' },
    });
    fireEvent.click(confirm);
    await settle();
    expect(api.sessions.moveRequests.withdraw.mutate).not.toHaveBeenCalled();
    fireEvent.change(box.getByLabelText(ar('admin.sessions.detail.moves.withdraw.reasonLabel')), {
      target: { value: '  طلب مكرر  ' },
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(api.sessions.monitor.get.query).toHaveBeenCalledTimes(2));
    expect(api.sessions.moveRequests.withdraw.mutate).toHaveBeenCalledWith({
      requestId: id('71'),
      reason: 'طلب مكرر',
      idempotencyKey: expect.stringMatching(KEY),
    });
    expect(api.sessions.moveRequests.return.mutate).not.toHaveBeenCalled();
  });

  it('returns a closed request to its sender’s count', async () => {
    requests = MOVES;
    const { api } = open();
    api.sessions.moveRequests.return.mutate.mockResolvedValue({
      requestId: id('72'),
      enrollmentId: E1,
      status: 'accepted',
      returned: true,
    });
    const moves = await movesOf();
    fireEvent.click(
      rowOf(moves, 1, 'student').getByRole('button', {
        name: ar('admin.sessions.detail.moves.exclude.action'),
      }),
    );
    const box = await dialog(ar('admin.sessions.detail.moves.exclude.title'));
    expect(box.getByText(ar('admin.sessions.detail.moves.exclude.effect'))).toBeTruthy();
    fireEvent.change(box.getByLabelText(ar('admin.sessions.detail.moves.exclude.reasonLabel')), {
      target: { value: 'خطأ من النظام' },
    });
    fireEvent.click(
      box.getByRole('button', { name: ar('admin.sessions.detail.moves.exclude.confirm') }),
    );
    await waitFor(() =>
      expect(api.sessions.moveRequests.return.mutate).toHaveBeenCalledWith({
        requestId: id('72'),
        reason: 'خطأ من النظام',
        idempotencyKey: expect.stringMatching(KEY),
      }),
    );
  });

  it.each([
    ['move_request_not_pending', 'admin.sessions.detail.moves.refused.notPending'],
    ['move_request_returned', 'admin.sessions.detail.moves.refused.excluded'],
    ['move_request_pending', 'admin.sessions.detail.moves.refused.pending'],
  ] as const)(
    'says the refusal %s in place and reuses the key on the retry',
    async (cause, words) => {
      requests = MOVES;
      const { api } = open();
      api.sessions.moveRequests.withdraw.mutate.mockRejectedValue(
        refusal('CONFLICT', [{ path: 'cause', code: cause }]),
      );
      const moves = await movesOf();
      fireEvent.click(
        rowOf(moves, 2, 'teacher').getByRole('button', {
          name: ar('admin.sessions.detail.moves.withdraw.action'),
        }),
      );
      const box = await dialog(ar('admin.sessions.detail.moves.withdraw.title'));
      fireEvent.change(box.getByLabelText(ar('admin.sessions.detail.moves.withdraw.reasonLabel')), {
        target: { value: 'سبب' },
      });
      const confirm = box.getByRole('button', {
        name: ar('admin.sessions.detail.moves.withdraw.confirm'),
      });
      fireEvent.click(confirm);
      expect(await box.findByText(ar(words))).toBeTruthy();
      fireEvent.click(confirm);
      await waitFor(() =>
        expect(api.sessions.moveRequests.withdraw.mutate).toHaveBeenCalledTimes(2),
      );
      const [one, two] = api.sessions.moveRequests.withdraw.mutate.mock.calls.map(
        (call) => (call[0] as { idempotencyKey: string }).idempotencyKey,
      );
      expect(two).toBe(one);
    },
  );
});
