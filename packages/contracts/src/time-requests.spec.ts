// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-123, DEC-125; FR-774 to FR-786, FR-790):
// the time requests' contract, user and administrator, each case run red first on its own assertion.
import { describe, expect, it } from 'vitest';

import {
  enrollmentsCancelTimeRequestInput,
  enrollmentsReturnTimeRequestInput,
  enrollmentsTimeRequestActionOutput,
  timeRequestAdminRefusal,
} from './admin/time-requests.js';
import {
  timeRequestActionInput,
  timeRequestGetOutput,
  timeRequestOptionsOutput,
  timeRequestRefusal,
  timeRequestSendInput,
  timeRequestView,
} from './time-requests.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000e1001';
const REQUEST = '0199d0a0-0000-7000-8000-0000000e1002';
const OLD = '0199d0a0-0000-7000-8000-0000000e1011';
const NEW = '0199d0a0-0000-7000-8000-0000000e1012';
const KEY = 'time-request-key-0001';

const SEND = { enrollmentId: ENROLLMENT, replacedSlotId: OLD, proposedSlotId: NEW, idempotencyKey: KEY };

const VIEW = {
  id: REQUEST,
  enrollmentId: ENROLLMENT,
  kind: 'swap',
  sentBy: 'student',
  state: 'open',
  replaced: { slotId: OLD, dayOfWeek: 2, startTimeLocal: '18:00' },
  proposed: { slotId: NEW, dayOfWeek: 4, startTimeLocal: '18:00' },
  answerDueAt: '2026-08-14T10:00:00.000Z',
  pausedAt: null,
  graceEndsAt: '2026-08-12T10:10:00.000Z',
  createdAt: '2026-08-12T10:00:00.000Z',
  closedAt: null,
  proposedActive: true,
};

describe('006:T041 programme.timeRequests (user surface)', () => {
  it('sends a swap naming the enrollment, the time it replaces and the proposed one, keyed', () => {
    expect(timeRequestSendInput.parse(SEND)).toEqual(SEND);
  });

  it('refuses any field naming a party or a gender (R-GENDER-4)', () => {
    expect(timeRequestSendInput.safeParse({ ...SEND, gender: 'female' }).success).toBe(false);
    expect(timeRequestSendInput.safeParse({ ...SEND, sentBy: 'teacher' }).success).toBe(false);
  });

  it('refuses a send with no key, and an answer with no request', () => {
    const { idempotencyKey: _key, ...unkeyed } = SEND;
    expect(timeRequestSendInput.safeParse(unkeyed).success).toBe(false);
    expect(timeRequestActionInput.safeParse({ idempotencyKey: KEY }).success).toBe(false);
  });

  it('answers the request as both parties see it, the window, the pause and the grace', () => {
    expect(timeRequestView.parse(VIEW)).toEqual(VIEW);
    expect(timeRequestView.safeParse({ ...VIEW, state: 'pending' }).success).toBe(false);
  });

  it('answers the open request and the caller’s next allowed date', () => {
    const answer = { open: VIEW, nextAllowedAt: '2026-08-19T10:00:00.000Z' };
    expect(timeRequestGetOutput.parse(answer)).toEqual(answer);
    expect(timeRequestGetOutput.parse({ open: null, nextAllowedAt: null })).toEqual({
      open: null,
      nextAllowedAt: null,
    });
  });

  it('lists the times a swap may propose, the enrollment’s own marked', () => {
    const times = { times: [{ slotId: NEW, dayOfWeek: 4, startTimeLocal: '18:00', own: false }] };
    expect(timeRequestOptionsOutput.parse(times)).toEqual(times);
  });

  it('names every request cause', () => {
    expect(timeRequestRefusal.options).toEqual(
      expect.arrayContaining([
        'not_in_subscription',
        'feature_off',
        'time_request_open',
        'time_request_wait',
        'time_not_held',
        'swap_time_not_offered',
        'weekly_times_same_day',
        'weekly_times_mixed_zones',
        'time_request_not_open',
        'time_request_own',
        'time_request_other',
        'time_request_grace_passed',
        'time_request_paused',
        'time_request_expired',
      ]),
    );
  });
});

describe('006:T041 enrollments.cancelTimeRequest and .returnTimeRequest (administrator)', () => {
  const ACTION = { requestId: REQUEST, reason: 'طلب من الطالب', idempotencyKey: KEY };

  it('takes a request, a mandatory reason and a key', () => {
    expect(enrollmentsCancelTimeRequestInput.parse(ACTION)).toEqual(ACTION);
    expect(enrollmentsReturnTimeRequestInput.parse(ACTION)).toEqual(ACTION);
    expect(enrollmentsCancelTimeRequestInput.safeParse({ ...ACTION, reason: '  ' }).success).toBe(
      false,
    );
  });

  it('bounds the reason at 500 characters, the column’s (ERD §15 rule 98)', () => {
    const long = { ...ACTION, reason: 'x'.repeat(501) };
    expect(enrollmentsReturnTimeRequestInput.safeParse(long).success).toBe(false);
    expect(
      enrollmentsReturnTimeRequestInput.safeParse({ ...ACTION, reason: 'x'.repeat(500) }).success,
    ).toBe(true);
  });

  it('answers the request’s state and whether it is returned', () => {
    const out = { requestId: REQUEST, enrollmentId: ENROLLMENT, state: 'cancelled', returned: false };
    expect(enrollmentsTimeRequestActionOutput.parse(out)).toEqual(out);
  });

  it('names the administrator’s causes', () => {
    expect(timeRequestAdminRefusal.options).toEqual([
      'time_request_not_open',
      'time_request_open',
      'time_request_returned',
      'time_request_not_counted',
    ]);
  });
});
