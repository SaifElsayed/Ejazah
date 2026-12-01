// 006:T031 (B-FA; FR-759; SRS DEC-118; the owner's Q-10 (a) and his «موافق» on lane a's Q-a1,
// 2026-12-01; `sessions.monitor.get`'s `notHeldAgreed`): an assessment both parties agreed did not
// happen is `cancelled_by_agreement`, no new status; on the session monitor its row reads «لم تتم
// (باتفاق الطرفين)» in place of «أُلغيت بالاتفاق», with who asked, the reason and when the other party
// agreed, in both languages. Any other agreed cancellation keeps «أُلغيت بالاتفاق».
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { setLocale, translate } from '../../i18n';
import { dayMonth, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { inBothLocales, mutation, query, renderApp, type Translate } from '../../test/app-harness';

afterEach(() => setLocale('ar'));

const ar: Translate = (key, values) => translate('ar', key, values);
const id = (suffix: string) => `0193a6f0-0000-7000-8000-${suffix.padStart(12, '0')}`;
const E1 = id('e1');
const S1 = id('51');
const S2 = id('52');
const RIYADH = 'Asia/Riyadh';
const ANSWERED_AT = '2026-11-18T08:30:00.000Z';
const REASON = 'انقطع الاتصال طوال الجلسة';

function session(n: number, status: string, more: Record<string, unknown> = {}) {
  const day = String(16 + n).padStart(2, '0');
  return {
    sessionId: [S1, S2][n - 1],
    sequenceNumber: n,
    localDate: `2026-11-${day}`,
    startTimeLocal: '14:00',
    timezone: RIYADH,
    startsAt: `2026-11-${day}T11:00:00.000Z`,
    endsAt: `2026-11-${day}T12:00:00.000Z`,
    status,
    cancellable: false,
    correctable: false,
    ...more,
  };
}

function detailWith(sessions: readonly unknown[]) {
  return {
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
    sessions,
    cases: [],
    cancellationRequests: [],
    events: [],
  };
}

function fakeApi(detail: unknown) {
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
const open = (detail: unknown) => ({
  ...renderApp({ at: `/sessions?enrollment=${E1}`, session: verified, api: fakeApi(detail) }),
});

async function rowOf(n: number, t: Translate = ar) {
  const aside = within(
    await screen.findByRole('complementary', { name: t('admin.sessions.detail.a11y') }),
  );
  await aside.findByRole('region', { name: t('admin.sessions.detail.sessionsTitle') });
  return within(aside.getByRole('listitem', { name: t('admin.sessions.detail.session', { n }) }));
}

describe('an agreed «did not happen» on the session monitor (006:T031, Q-10 (a))', () => {
  it('reads «لم تتم (باتفاق الطرفين)» with who asked, the reason and the agreement’s instant', async () => {
    const agreed = session(1, 'cancelled_by_agreement', {
      notHeldAgreed: { by: 'teacher', reason: REASON, answeredAt: ANSWERED_AT },
    });
    await inBothLocales(
      () => open(detailWith([agreed, session(2, 'scheduled')])),
      async (t, locale) => {
        const zone = panelTimeZone();
        const row = await rowOf(1, t);
        expect(row.getByText(t('admin.notHeld.agreedLabel'))).toBeTruthy();
        expect(row.queryByText(t('admin.status.session.cancelledByAgreement'))).toBeNull();
        expect(row.getByText(t('admin.notHeld.byTeacher'))).toBeTruthy();
        expect(row.getByText(t('admin.notHeld.reasonLabel'))).toBeTruthy();
        expect(row.getByText(REASON)).toBeTruthy();
        expect(
          row.getByText(
            t('admin.notHeld.agreedAt', {
              date: t('admin.common.dateTime', {
                date: dayMonth(ANSWERED_AT, locale, zone),
                time: timeOfDay(ANSWERED_AT, locale, zone),
              }),
            }),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('keeps «أُلغيت بالاتفاق» on an agreed cancellation with no «did not happen» request', async () => {
    open(detailWith([session(1, 'cancelled_by_agreement'), session(2, 'scheduled')]));
    const row = await rowOf(1);
    expect(row.getByText(ar('admin.status.session.cancelledByAgreement'))).toBeTruthy();
    expect(row.queryByText(ar('admin.notHeld.agreedLabel'))).toBeNull();
    expect(row.queryByText(ar('admin.notHeld.reasonLabel'))).toBeNull();
  });
});
