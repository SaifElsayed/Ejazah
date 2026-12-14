// 003:T134 (SRS DEC-111, FR-ADMIN-20, the admin final-control rule; B-MK's Q-9 (a), Q-8 (a)) on
// `/sessions`, in both languages: each session's remedy says where its make-up is placed (the
// teacher's make-up times, or the proposal after the package's end) and, on a proposal only, why it
// fell back (too few times, none free in the days shown); a make-up withdrawn before it started is
// named under the remedy it was booked for, and a held remedy says what its ruling decides. The
// withdrawn make-up reads «تعويض مسحوب» on its row and in the timeline, and on the panel's other
// session-status maps (disputes, telemetry); `held` has its words in the remedy maps.
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import arCatalogue from '../../i18n/ar.json';
import enCatalogue from '../../i18n/en.json';
import { type MessageKey, setLocale, translate } from '../../i18n';
import { cityName, dayMonth, timeOfDay } from '../../lib/format';
import { inBothLocales, query, mutation, renderApp, type Translate } from '../../test/app-harness';
import { REMEDY_STATUS as CASE_REMEDY_STATUS } from '../cases/words';
import { SESSION_STATUS as DISPUTE_SESSION_STATUS } from '../disputes/labels';
import { SESSION_STATUS as TELEMETRY_SESSION_STATUS } from '../review/TelemetryPanel';
import { REMEDY_STATUS, SESSION_STATUS } from './words';

afterEach(() => setLocale('ar'));

const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);
const id = (suffix: string) => `0193a6f0-0000-7000-8000-${suffix.padStart(12, '0')}`;
const E1 = id('e1');
const S = (n: number) => id(`5${n}`);
const R = (n: number) => id(`7${n}`);
const RIYADH = 'Asia/Riyadh';
const OFFERED = '2026-11-23T09:00:00.000Z';
const CLOSES = '2026-11-30T09:00:00.000Z';

function session(n: number, status: string, extra: Record<string, unknown> = {}) {
  const day = String(10 + n).padStart(2, '0');
  return {
    sessionId: S(n),
    sequenceNumber: n,
    localDate: `2026-11-${day}`,
    startTimeLocal: '18:00',
    timezone: RIYADH,
    startsAt: `2026-11-${day}T15:00:00.000Z`,
    endsAt: `2026-11-${day}T15:45:00.000Z`,
    status,
    cancellable: status === 'scheduled',
    correctable: false,
    ...extra,
  };
}

function remedy(n: number, status: string, extra: Record<string, unknown> = {}) {
  return {
    remedyId: R(n),
    kind: 'makeup',
    status,
    offeredAt: OFFERED,
    choiceClosesAt: CLOSES,
    ...extra,
  };
}

const proposal = {
  localDate: '2026-12-21',
  startTimeLocal: '18:00',
  timezone: RIYADH,
  startsAt: '2026-12-21T15:00:00.000Z',
};

// 1: placed on the make-up times, its make-up (7) withdrawn by the teacher's dispute, held.
// 2: a proposal, too few times. 3: a proposal, none free. 4: an older remedy with no placement, its
// make-up (8) still booked. 5: the make-up times with a stray fallback reason, never drawn.
const withdrawnMakeup = session(7, 'makeup_withdrawn', {
  localDate: '2026-11-25',
  startsAt: '2026-11-25T17:00:00.000Z',
  endsAt: '2026-11-25T17:45:00.000Z',
  startTimeLocal: '20:00',
  makeupFor: { sessionId: S(1), sequenceNumber: 1 },
});
const detail = {
  enrollment: {
    enrollmentId: E1,
    student: { userId: id('a1'), displayName: 'آمال علي', deleted: false },
    teacher: { userId: id('b1'), displayName: 'المعلمة سارة', deleted: false },
    status: 'confirmed',
    track: 'recitation',
    sessionCount: 8,
    completed: 2,
    remaining: 6,
    teacherNoShows: 2,
    repeatedAbsence: false,
    enrollmentRestoreWindowDays: 14,
  },
  sessions: [
    session(1, 'teacher_no_show', { remedy: remedy(1, 'held', { placement: 'makeup_times' }) }),
    session(2, 'teacher_no_show', {
      remedy: remedy(2, 'proposed', {
        placement: 'proposal',
        fallbackReason: 'too_few_times',
        proposal,
      }),
    }),
    session(3, 'both_no_show', {
      remedy: remedy(3, 'awaiting_choice', {
        placement: 'proposal',
        fallbackReason: 'no_free_occurrence',
        proposal,
      }),
    }),
    session(4, 'teacher_no_show', {
      remedy: remedy(4, 'booked', { decidedAt: '2026-11-24T09:00:00.000Z' }),
    }),
    session(5, 'teacher_no_show', {
      remedy: remedy(5, 'awaiting_choice', {
        placement: 'makeup_times',
        fallbackReason: 'no_free_occurrence',
      }),
    }),
    session(6, 'scheduled'),
    withdrawnMakeup,
    session(8, 'scheduled', { makeupFor: { sessionId: S(4), sequenceNumber: 4 } }),
    // 9: lapsed by a ruling (`remedy_lapsed_by_ruling`); 10: lapsed by a deletion (`remedy_lapsed`).
    session(9, 'teacher_no_show', {
      remedy: remedy(9, 'lapsed', { decidedAt: '2026-11-26T09:00:00.000Z' }),
    }),
    session(10, 'teacher_no_show', {
      remedy: remedy(10, 'lapsed', { decidedAt: '2026-11-26T09:00:00.000Z' }),
    }),
    // 11 (004:T091, B2 (a)): a Teacher-No-Show with no free make-up time at all, recorded against
    // the teacher on the make-up times and handed to its case.
    session(11, 'teacher_no_show', {
      remedy: remedy(11, 'refund_case', {
        placement: 'makeup_times',
        fallbackReason: 'teacher_absent_none_free',
        caseId: id('c11'),
        decidedAt: OFFERED,
      }),
    }),
  ],
  cases: [{ caseId: id('c11'), reason: 'no_free_makeup_time', status: 'open' }],
  cancellationRequests: [],
  events: [
    {
      source: 'session',
      kind: 'makeup_withdrawn',
      sessionId: S(7),
      occurredAt: '2026-11-24T10:00:00.000Z',
    },
    {
      source: 'session',
      kind: 'remedy_lapsed_by_ruling',
      sessionId: S(9),
      occurredAt: '2026-11-26T09:00:00.000Z',
    },
    {
      source: 'session',
      kind: 'remedy_lapsed',
      sessionId: S(10),
      occurredAt: '2026-11-26T09:00:00.000Z',
    },
  ],
};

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
  api.sessions.monitor.get.query.mockResolvedValue(detail);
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
const open = () =>
  renderApp({ at: `/sessions?enrollment=${E1}`, session: verified, api: fakeApi() });

async function panelOf(t: Translate = ar) {
  const aside = await screen.findByRole('complementary', { name: t('admin.sessions.detail.a11y') });
  const panel = within(aside);
  await panel.findByRole('region', { name: t('admin.sessions.detail.sessionsTitle') });
  return panel;
}

function rowOf(panel: ReturnType<typeof within>, n: number, t: Translate = ar) {
  return within(panel.getByRole('listitem', { name: t('admin.sessions.detail.session', { n }) }));
}

/** A time a session names, in its own zone with its city. */
function own(
  t: Translate,
  locale: 'ar' | 'en',
  time: { localDate: string; timezone: string; startsAt: string },
): string {
  return t('admin.sessions.time.session', {
    date: dayMonth(time.localDate, locale, time.timezone),
    time: timeOfDay(time.startsAt, locale, time.timezone),
    city: cityName(time.timezone, locale),
  });
}

const PLACEMENTS: readonly MessageKey[] = [
  'admin.sessions.remedy.placement.makeupTimes',
  'admin.sessions.remedy.placement.proposal',
];
const FALLBACKS: readonly MessageKey[] = [
  'admin.sessions.remedy.fallback.tooFewTimes',
  'admin.sessions.remedy.fallback.noFreeOccurrence',
];

describe('the remedy’s placement and fallback reason (003:T134, Q-9 (a))', () => {
  it('says where each make-up is placed and, on a proposal, why it fell back', async () => {
    await inBothLocales(
      () => ({ view: open().view }),
      async (t) => {
        const panel = await panelOf(t);
        const times = rowOf(panel, 1, t);
        expect(times.getByText(t('admin.sessions.remedy.placement.makeupTimes'))).toBeTruthy();
        const tooFew = rowOf(panel, 2, t);
        expect(tooFew.getByText(t('admin.sessions.remedy.placement.proposal'))).toBeTruthy();
        expect(tooFew.getByText(t('admin.sessions.remedy.fallback.tooFewTimes'))).toBeTruthy();
        const noneFree = rowOf(panel, 3, t);
        expect(noneFree.getByText(t('admin.sessions.remedy.placement.proposal'))).toBeTruthy();
        expect(
          noneFree.getByText(t('admin.sessions.remedy.fallback.noFreeOccurrence')),
        ).toBeTruthy();
      },
    );
  });

  it('draws no placement line on a remedy the server answers without one', async () => {
    open();
    const older = rowOf(await panelOf(), 4);
    expect(older.getByText(ar('admin.sessions.remedy.status.booked'))).toBeTruthy();
    for (const key of [...PLACEMENTS, ...FALLBACKS]) expect(older.queryByText(ar(key))).toBeNull();
  });

  it('draws no fallback reason on a remedy placed on the make-up times', async () => {
    open();
    const times = rowOf(await panelOf(), 5);
    expect(times.getByText(ar('admin.sessions.remedy.placement.makeupTimes'))).toBeTruthy();
    for (const key of FALLBACKS) expect(times.queryByText(ar(key))).toBeNull();
  });
});

describe('the withdrawn make-up and the held remedy (003:T134, Q-8a)', () => {
  it('names the withdrawn make-up under its remedy, and says what the held remedy’s ruling decides', async () => {
    await inBothLocales(
      () => ({ view: open().view }),
      async (t, locale) => {
        const panel = await panelOf(t);
        const held = rowOf(panel, 1, t);
        expect(held.getByText(t('admin.sessions.remedy.status.held'))).toBeTruthy();
        expect(held.getByText(t('admin.sessions.remedy.heldNote'))).toBeTruthy();
        expect(
          held.getByText(
            t('admin.sessions.remedy.withdrawn', { n: 7, time: own(t, locale, withdrawnMakeup) }),
          ),
        ).toBeTruthy();
        const makeup = rowOf(panel, 7, t);
        expect(makeup.getByText(t('admin.status.session.makeupWithdrawn'))).toBeTruthy();
        expect(makeup.getByText(t('admin.sessions.detail.makeupFor', { n: 1 }))).toBeTruthy();
        expect(
          panel.getByText(
            t('admin.sessions.event.withSession', {
              event: t('admin.sessions.event.kind.makeupWithdrawn'),
              n: 7,
            }),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('names a withdrawn make-up only when its make-up is withdrawn, never a booked one', async () => {
    open();
    const panel = await panelOf();
    const booked = rowOf(panel, 4);
    const makeup = session(8, 'scheduled');
    expect(
      booked.queryByText(
        ar('admin.sessions.remedy.withdrawn', { n: 8, time: own(ar, 'ar', makeup) }),
      ),
    ).toBeNull();
    expect(booked.queryByText(ar('admin.sessions.remedy.heldNote'))).toBeNull();
  });
});

describe('a remedy a ruling left owing nothing (003:T134, T131; the owner’s «أ» of 2026-11-29)', () => {
  it('reads the ruling’s lapse on its remedy and in the timeline, not the deletion’s', async () => {
    await inBothLocales(
      () => ({ view: open().view }),
      async (t) => {
        const panel = await panelOf(t);
        const ruled = rowOf(panel, 9, t);
        expect(ruled.getByText(t('admin.sessions.remedy.status.lapsedByRuling'))).toBeTruthy();
        expect(ruled.queryByText(t('admin.sessions.remedy.status.lapsed'))).toBeNull();
        expect(
          panel.getByText(
            t('admin.sessions.event.withSession', {
              event: t('admin.sessions.event.kind.remedyLapsedByRuling'),
              n: 9,
            }),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('keeps the deletion’s words on a remedy that lapsed without a ruling', async () => {
    open();
    const deleted = rowOf(await panelOf(), 10);
    expect(deleted.getByText(ar('admin.sessions.remedy.status.lapsed'))).toBeTruthy();
    expect(deleted.queryByText(ar('admin.sessions.remedy.status.lapsedByRuling'))).toBeNull();
  });
});

describe('the held remedy goes to the student’s case (003:T134, round 3 (c))', () => {
  it('offers «hand to the student’s case» beside a held remedy', async () => {
    open();
    const held = rowOf(await panelOf(), 1);
    expect(held.getByText(ar('admin.sessions.remedy.status.held'))).toBeTruthy();
    expect(held.getByRole('button', { name: ar('admin.sessions.remedy.handToCase') })).toBeTruthy();
  });
});

/** Every string of a catalogue, however deep. */
function stringsOf(node: unknown): string[] {
  if (typeof node === 'string') return [node];
  if (node === null || typeof node !== 'object') return [];
  return Object.values(node).flatMap(stringsOf);
}

describe('the panel never names «النظام القديم» (003:T134, round 3, the owner’s «موافق» of 2026-11-29)', () => {
  it('words the proposal as the time after the package’s end, in both languages', () => {
    expect(ar('admin.sessions.remedy.placement.proposal')).toBe(
      'المكان: موعد مقترح بعد نهاية الباقة',
    );
    expect(translate('en', 'admin.sessions.remedy.placement.proposal')).toBe(
      "Placed on: a time proposed after the package's end",
    );
  });

  it('holds no «النظام القديم», «earlier way», «earlier placement» or «old system» in either catalogue', () => {
    const removed = ['النظام القديم', 'earlier way', 'earlier placement', 'old system'];
    const found = [...stringsOf(arCatalogue), ...stringsOf(enCatalogue)].filter((text) =>
      removed.some((words) => text.toLowerCase().includes(words)),
    );
    expect(found).toEqual([]);
  });
});

describe('every admin status map names the new members (003:T134, T131 «The sets»)', () => {
  it('reads «تعويض مسحوب» on the monitor, the disputes page and the telemetry', () => {
    expect(SESSION_STATUS.makeup_withdrawn?.label).toBe('admin.status.session.makeupWithdrawn');
    expect(DISPUTE_SESSION_STATUS.makeup_withdrawn).toBe('admin.status.session.makeupWithdrawn');
    expect(TELEMETRY_SESSION_STATUS.makeup_withdrawn?.label).toBe(
      'admin.status.session.makeupWithdrawn',
    );
  });

  it('names a held remedy on the monitor and on the case', () => {
    expect(REMEDY_STATUS.held).toBe('admin.sessions.remedy.status.held');
    expect(CASE_REMEDY_STATUS.held).toBe('admin.cases.detail.remedyStatus.held');
  });
});

// 004:T091 (R3; the owner's B2 (a) of 2026-12-14; R6 (a)): a Teacher-No-Show with no free make-up
// time at all is recorded against the teacher on its remedy, whatever its placement, and its case
// is named by its reason on the enrollment's record.
describe('a teacher’s absence with no free make-up time (004:T091, B2 (a))', () => {
  it('names the fallback on the remedy and the case by its reason', async () => {
    await inBothLocales(
      () => ({ view: open().view }),
      async (t) => {
        const panel = await panelOf(t);
        const absent = rowOf(panel, 11, t);
        expect(
          absent.getByText(t('admin.sessions.remedy.fallback.teacherAbsentNoneFree')),
        ).toBeTruthy();
        const cases = within(
          panel.getByRole('region', { name: t('admin.sessions.detail.casesTitle') }),
        );
        expect(cases.getByText(t('admin.sessions.caseReason.noFreeMakeupTime'))).toBeTruthy();
      },
    );
  });
});
