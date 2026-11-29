// 003:T134 (SRS DEC-111; B-MK's Q-8 (a), T131 «The sets»): a case's page, in both languages, names a
// covered make-up the teacher's dispute withdrew by «تعويض مسحوب», and a covered session's held
// remedy by its words.
import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { setLocale } from '../../i18n';
import { inBothLocales, mutation, query, renderApp } from '../../test/app-harness';

afterEach(() => setLocale('ar'));

const id = (n: number) => `0193a6f0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ENROLLMENT = id(901);
const CASE = id(11);
const ADMIN = id(99);

function fakeApi() {
  const api = {
    cases: {
      list: query(),
      get: query(),
      resolve: mutation(),
      dismiss: mutation(),
      decideComplaint: mutation(),
      openManual: mutation(),
    },
    payments: { caseAmount: query() },
    disputes: { heldFiles: query(), heldFileLink: mutation() },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.cases.list.query.mockResolvedValue({ items: [] });
  api.cases.get.query.mockResolvedValue({
    case: {
      caseId: CASE,
      kind: 'compensation_case',
      enrollmentId: ENROLLMENT,
      reason: 'admin_opened_for_student',
      status: 'open',
      openedAt: '2026-11-25T09:00:00.000Z',
    },
    enrollment: {
      enrollmentId: ENROLLMENT,
      student: { userId: id(51), displayName: 'عبد الله حسن', deleted: false },
      teacher: { userId: id(52), displayName: 'Sara Adel', deleted: false },
      status: 'confirmed',
      track: 'recitation',
      teacherNoShows: 1,
      repeatedAbsence: false,
    },
    covers: [
      {
        sessionId: id(501),
        sequenceNumber: 2,
        status: 'teacher_no_show',
        remedy: { remedyId: id(701), kind: 'makeup', status: 'held' },
      },
      { sessionId: id(502), sequenceNumber: 9, status: 'makeup_withdrawn' },
    ],
    paymentsLink: { enrollmentId: ENROLLMENT },
  });
  api.payments.caseAmount.query.mockResolvedValue({});
  api.home.summary.query.mockResolvedValue({
    queues: {
      applications: { open: 0, waitingOnApplicant: 0 },
      credentials: { open: 0, addedSubjects: 0 },
    },
    latestActions: [],
  });
  api.auth.me.query.mockResolvedValue({ adminId: ADMIN, displayName: 'سارة عادل', email: 'a@b.c' });
  return api;
}

const verified = { token: 't', step: 'verified' } as const;

describe('a case covering a withdrawn make-up and a held remedy (003:T134, Q-8 (a))', () => {
  it('names the withdrawn make-up by «تعويض مسحوب» and the held remedy by its words', async () => {
    await inBothLocales(
      () => ({
        view: renderApp({ at: `/cases?case=${CASE}`, session: verified, api: fakeApi() }).view,
      }),
      async (t) => {
        expect(await screen.findByText(t('admin.status.session.makeupWithdrawn'))).toBeTruthy();
        expect(screen.getByText(t('admin.cases.detail.remedyStatus.held'))).toBeTruthy();
      },
    );
  });
});
