// 006:T045 of specs/006-programme (B-MW lane g; SRS DEC-125; FR-785; owner-decisions §C3 23): the
// administrator's read of an enrollment's weekly times (current, held, replaced) and every time
// request with its outcome (`enrollments.timeRequests`), each case run red first on its own assertion.
import { describe, expect, it } from 'vitest';

import {
  enrollmentsTimeRequestsInput,
  enrollmentsTimeRequestsOutput,
  enrollmentTimeAdminView,
  timeRequestAdminView,
} from './time-requests.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000e9001';
const REQUEST = '0199d0a0-0000-7000-8000-0000000e9002';
const ROW = '0199d0a0-0000-7000-8000-0000000e9003';
const OLD = '0199d0a0-0000-7000-8000-0000000e9011';
const NEW = '0199d0a0-0000-7000-8000-0000000e9012';
const ADMIN = '0199d0a0-0000-7000-8000-0000000e9021';

const CURRENT = {
  enrollmentSlotId: ROW,
  slotId: NEW,
  dayOfWeek: 4,
  startTimeLocal: '18:00',
  position: 1,
  status: 'current',
  replacedAt: null,
  heldUntilAt: null,
};
const HELD = {
  ...CURRENT,
  slotId: OLD,
  dayOfWeek: 2,
  status: 'held',
  replacedAt: '2027-02-08T10:00:00.000Z',
  heldUntilAt: '2027-02-16T17:00:00.000Z',
};
const REQUEST_VIEW = {
  id: REQUEST,
  kind: 'swap',
  sentBy: 'student',
  state: 'refused',
  replaced: { slotId: OLD, dayOfWeek: 2, startTimeLocal: '18:00' },
  proposed: { slotId: NEW, dayOfWeek: 4, startTimeLocal: '18:00' },
  answerDueAt: '2027-02-06T10:00:00.000Z',
  pausedAt: null,
  createdAt: '2027-02-04T10:00:00.000Z',
  closedAt: '2027-02-05T10:00:00.000Z',
  closeCause: 'closed_at_renewal',
  isCounted: true,
  returnedAt: '2027-02-07T10:00:00.000Z',
  returnedByAdminId: ADMIN,
  returnReason: 'خطأ في التطبيق',
  proposedActive: true,
  // B-MW lane h, round 5 (rule d; the reviewer's ruling): the undo, required and nullable (rule 105).
  undoneAt: null,
  undoCause: null,
  // B-MW lane h, round 6 (rule d; §H 67): the swap a return request undoes, null on every other kind.
  returnsRequestId: null,
};
const OUTPUT = {
  enrollmentId: ENROLLMENT,
  timezone: 'Africa/Cairo',
  times: [CURRENT, HELD],
  requests: [REQUEST_VIEW],
  terms: { answerHours: 48, graceMinutes: 10, count: 2, waitDays: 7 },
};

describe('006:T045 enrollments.timeRequests (administrator read)', () => {
  it('takes the enrollment alone, strictly', () => {
    expect(enrollmentsTimeRequestsInput.safeParse({ enrollmentId: ENROLLMENT }).success).toBe(true);
    expect(
      enrollmentsTimeRequestsInput.safeParse({ enrollmentId: ENROLLMENT, studentId: ADMIN }).success,
    ).toBe(false);
    expect(enrollmentsTimeRequestsInput.safeParse({ enrollmentId: 'enrollment-1' }).success).toBe(
      false,
    );
  });

  it('answers the times and every request with its outcome', () => {
    expect(enrollmentsTimeRequestsOutput.parse(OUTPUT)).toEqual(OUTPUT);
  });

  it('refuses an answer without the rules in force', () => {
    const { terms: _terms, ...bare } = OUTPUT;
    expect(enrollmentsTimeRequestsOutput.safeParse(bare).success).toBe(false);
    expect(
      enrollmentsTimeRequestsOutput.safeParse({ ...OUTPUT, terms: { ...OUTPUT.terms, count: 0 } })
        .success,
    ).toBe(false);
  });

  it('names a time current, held or replaced, nothing else', () => {
    expect(enrollmentTimeAdminView.safeParse({ ...CURRENT, status: 'removed' }).success).toBe(false);
    expect(
      enrollmentTimeAdminView.safeParse({ ...HELD, status: 'replaced', heldUntilAt: null }).success,
    ).toBe(true);
  });

  it('refuses a current time with a replacement and a held time with no hold', () => {
    expect(
      enrollmentTimeAdminView.safeParse({ ...CURRENT, replacedAt: HELD.replacedAt }).success,
    ).toBe(false);
    expect(enrollmentTimeAdminView.safeParse({ ...HELD, heldUntilAt: null }).success).toBe(false);
  });

  it('answers a time booked before the weekly-times rows with no row id', () => {
    expect(enrollmentTimeAdminView.safeParse({ ...CURRENT, enrollmentSlotId: null }).success).toBe(
      true,
    );
  });

  it('refuses a return set in part', () => {
    expect(timeRequestAdminView.safeParse({ ...REQUEST_VIEW, returnReason: null }).success).toBe(
      false,
    );
    expect(
      timeRequestAdminView.safeParse({
        ...REQUEST_VIEW,
        returnedAt: null,
        returnedByAdminId: null,
        returnReason: null,
      }).success,
    ).toBe(true);
  });

  it('names the cause of a close (§H 59 (2)), null while open or on a row closed before', () => {
    expect(timeRequestAdminView.safeParse({ ...REQUEST_VIEW, closeCause: 'teacher_left' }).success).toBe(
      false,
    );
    expect(
      timeRequestAdminView.safeParse({ ...REQUEST_VIEW, state: 'open', closedAt: null, closeCause: null })
        .success,
    ).toBe(true);
    expect(timeRequestAdminView.safeParse({ ...REQUEST_VIEW, closeCause: null }).success).toBe(true);
  });

  it('refuses a cause that disagrees with the state (ERD §15 rule 103)', () => {
    expect(timeRequestAdminView.safeParse({ ...REQUEST_VIEW, closeCause: 'expired' }).success).toBe(
      false,
    );
    expect(
      timeRequestAdminView.safeParse({ ...REQUEST_VIEW, state: 'cancelled', closeCause: 'cancelled_by_admin' })
        .success,
    ).toBe(true);
  });

  // B-MW lane h, round 5 (the reviewer's ruling; owner-decisions §H 66 (3)): the student's undo of an
  // accepted next-month change, always sent (null when none), set whole and only where rule 105 admits.
  it('requires the undo, set whole, only on an accepted next-month request (ERD §15 rule 105)', () => {
    const { undoneAt: _at, undoCause: _cause, ...older } = REQUEST_VIEW;
    expect(timeRequestAdminView.safeParse(older).success).toBe(false);
    const undone = {
      ...REQUEST_VIEW,
      kind: 'next_add',
      replaced: null,
      state: 'accepted',
      closeCause: 'accepted',
      undoneAt: '2027-02-06T12:00:00.000Z',
      undoCause: 'removed_by_student',
    };
    expect(timeRequestAdminView.safeParse(undone).success).toBe(true);
    expect(timeRequestAdminView.safeParse({ ...undone, undoCause: null }).success).toBe(false);
    expect(timeRequestAdminView.safeParse({ ...undone, kind: 'swap' }).success).toBe(false);
    expect(
      timeRequestAdminView.safeParse({ ...undone, state: 'refused', closeCause: 'refused_by_receiver' })
        .success,
    ).toBe(false);
    expect(timeRequestAdminView.safeParse({ ...undone, undoCause: 'other' }).success).toBe(false);
  });

  it('refuses an unknown state or kind', () => {
    expect(timeRequestAdminView.safeParse({ ...REQUEST_VIEW, state: 'lapsed' }).success).toBe(false);
    expect(timeRequestAdminView.safeParse({ ...REQUEST_VIEW, kind: 'add' }).success).toBe(false);
  });
});
