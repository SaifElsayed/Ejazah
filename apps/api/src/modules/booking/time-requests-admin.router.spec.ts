// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-125; owner-decisions §C3 23):
// `enrollments.cancelTimeRequest` and `enrollments.returnTimeRequest` as the administrator surface
// serves them (`enrollments-admin.router.ts`). The administrator kind refuses an anonymous caller and
// an unverified second factor; the service is handed the session's administrator, the validated input
// and the call's after-commit list; the first run audits `time_request.cancelled` or
// `time_request.returned` on the request's enrollment with the reason, a replay records none, and a
// refusal writes no entry.
import { describe, expect, it } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import { adminContextsOver, SPEC_ADMIN, VERIFIED } from '../../surfaces/admin-surface.fixtures.js';
import type { AdminSurfaceServices } from '../../surfaces/context.js';
import {
  createAdminCallerFactory,
  createAdminRouter,
  toErrorShape,
} from '../../surfaces/procedures.js';
import { enrollmentsAdminRouter } from './enrollments-admin.router.js';

const callerFor = createAdminCallerFactory(
  createAdminRouter({ enrollments: enrollmentsAdminRouter }),
);

const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000e8001';
const REQUEST = '0199d0a0-0000-7000-8000-0000000e8002';
const KEY = 'time-request-admin-0001';
const REASON = 'طلب الطالب إلغاء الطلب بعد اتفاق مع المعلم';

type Actions = AdminSurfaceServices['enrollmentTimeRequests'];
type Answer = Awaited<ReturnType<Actions['cancelTimeRequest']>>;

const CANCELLED: Answer = {
  answer: { requestId: REQUEST, enrollmentId: ENROLLMENT, state: 'cancelled', returned: false },
  replayed: false,
};
const RETURNED: Answer = {
  answer: { requestId: REQUEST, enrollmentId: ENROLLMENT, state: 'refused', returned: true },
  replayed: false,
};

function surface(answer: Answer | Error) {
  const reached: unknown[][] = [];
  const act =
    (name: string) =>
    async (_tx: unknown, adminId: string, input: unknown, live: unknown) => {
      reached.push([name, adminId, input, typeof live === 'object' && live !== null]);
      if (answer instanceof Error) throw answer;
      return answer;
    };
  const contexts = adminContextsOver({
    enrollmentTimeRequests: {
      cancelTimeRequest: act('cancel'),
      returnTimeRequest: act('return'),
    } as Actions,
  });
  return {
    reached,
    written: contexts.written,
    as: (session: Parameters<typeof contexts.contextFor>[0]) =>
      callerFor(contexts.contextFor(session)),
  };
}

async function shapeOf(call: Promise<unknown>) {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (thrown === undefined) throw new Error('expected a refusal');
  return toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body as {
    code: string;
    details?: unknown;
  };
}

const ASKED = { requestId: REQUEST, reason: REASON, idempotencyKey: KEY };

describe('006:T041 the administrator kind', () => {
  it.each(['cancelTimeRequest', 'returnTimeRequest'] as const)(
    'enrollments.%s refuses an anonymous caller and an unverified second factor, writing nothing',
    async (name) => {
      const { as, written, reached } = surface(CANCELLED);
      expect((await shapeOf(as(null).enrollments[name](ASKED))).code).toBe('UNAUTHENTICATED');
      expect(
        (await shapeOf(as({ ...VERIFIED, mfaVerified: false }).enrollments[name](ASKED))).code,
      ).toBe('MFA_REQUIRED');
      expect(written).toEqual([]);
      expect(reached).toEqual([]);
    },
  );
});

describe('006:T041 enrollments.cancelTimeRequest and enrollments.returnTimeRequest (§C3 23)', () => {
  it('cancels with the actor and audits time_request.cancelled on the enrollment with the reason', async () => {
    const { as, written, reached } = surface(CANCELLED);
    expect(await as(VERIFIED).enrollments.cancelTimeRequest(ASKED)).toEqual(CANCELLED.answer);
    expect(reached).toEqual([['cancel', SPEC_ADMIN, ASKED, true]]);
    expect(written).toEqual([
      {
        adminId: SPEC_ADMIN,
        action: 'time_request.cancelled',
        targetType: 'enrollment',
        targetId: ENROLLMENT,
        reason: REASON,
      },
    ]);
  });

  it('returns with the actor and audits time_request.returned on the enrollment with the reason', async () => {
    const { as, written } = surface(RETURNED);
    expect(await as(VERIFIED).enrollments.returnTimeRequest(ASKED)).toEqual(RETURNED.answer);
    expect(written).toEqual([
      {
        adminId: SPEC_ADMIN,
        action: 'time_request.returned',
        targetType: 'enrollment',
        targetId: ENROLLMENT,
        reason: REASON,
      },
    ]);
  });

  it('answers a replay the first result and records no second entry', async () => {
    const { as, written } = surface({ ...CANCELLED, replayed: true });
    expect(await as(VERIFIED).enrollments.cancelTimeRequest(ASKED)).toEqual(CANCELLED.answer);
    expect(written).toEqual([]);
  });

  it.each([
    ['a blank reason', { reason: '   ' }],
    ['a reason of 501 characters', { reason: 'ب'.repeat(501) }],
    ['no key', { idempotencyKey: undefined }],
    ['a request id that is not one', { requestId: 'request-1' }],
  ])('refuses %s VALIDATION_FAILED, reaching and writing nothing', async (_name, change) => {
    const { as, written, reached } = surface(CANCELLED);
    expect(
      (await shapeOf(as(VERIFIED).enrollments.returnTimeRequest({ ...ASKED, ...change } as typeof ASKED)))
        .code,
    ).toBe('VALIDATION_FAILED');
    expect(written).toEqual([]);
    expect(reached).toEqual([]);
  });

  it('answers the service’s refusal with its cause and keeps no entry', async () => {
    const { as, written } = surface(
      new DomainError('CONFLICT', undefined, {
        details: [{ path: 'cause', code: 'time_request_not_open' }],
      }),
    );
    const shape = await shapeOf(as(VERIFIED).enrollments.cancelTimeRequest(ASKED));
    expect(shape).toMatchObject({
      code: 'CONFLICT',
      details: [{ path: 'cause', code: 'time_request_not_open' }],
    });
    expect(written).toEqual([]);
  });
});

// 006:T045 (B-MW lane g; FR-785): `enrollments.timeRequests`, the administrator's read of an
// enrollment's weekly times and every time request, audited `time_requests.viewed` on the enrollment.
describe('006:T045 enrollments.timeRequests (FR-785)', () => {
  const READ = {
    enrollmentId: ENROLLMENT,
    timezone: 'Africa/Cairo',
    times: [
      {
        enrollmentSlotId: '0199d0a0-0000-7000-8000-0000000e8011',
        slotId: '0199d0a0-0000-7000-8000-0000000e8012',
        dayOfWeek: 4,
        startTimeLocal: '18:00',
        position: 1,
        status: 'current',
        replacedAt: null,
        heldUntilAt: null,
      },
    ],
    requests: [],
    terms: { answerHours: 48, graceMinutes: 10, count: 2, waitDays: 7 },
  } as const;

  function reader(answer: typeof READ | Error) {
    const reached: unknown[][] = [];
    const contexts = adminContextsOver({
      enrollmentTimeRequests: {
        timeRequests: async (_tx: unknown, adminId: string, input: unknown) => {
          reached.push([adminId, input]);
          if (answer instanceof Error) throw answer;
          return answer;
        },
      } as unknown as Actions,
    });
    return {
      reached,
      written: contexts.written,
      as: (session: Parameters<typeof contexts.contextFor>[0]) =>
        callerFor(contexts.contextFor(session)),
    };
  }

  it('refuses an anonymous caller and an unverified second factor, reading nothing', async () => {
    const { as, written, reached } = reader(READ);
    const asked = { enrollmentId: ENROLLMENT };
    expect((await shapeOf(as(null).enrollments.timeRequests(asked))).code).toBe('UNAUTHENTICATED');
    expect(
      (await shapeOf(as({ ...VERIFIED, mfaVerified: false }).enrollments.timeRequests(asked))).code,
    ).toBe('MFA_REQUIRED');
    expect(written).toEqual([]);
    expect(reached).toEqual([]);
  });

  it('answers the read for the session’s administrator and audits time_requests.viewed on the enrollment', async () => {
    const { as, written, reached } = reader(READ);
    expect(await as(VERIFIED).enrollments.timeRequests({ enrollmentId: ENROLLMENT })).toEqual(READ);
    expect(reached).toEqual([[SPEC_ADMIN, { enrollmentId: ENROLLMENT }]]);
    expect(written).toEqual([
      {
        adminId: SPEC_ADMIN,
        action: 'time_requests.viewed',
        targetType: 'enrollment',
        targetId: ENROLLMENT,
      },
    ]);
  });

  it('refuses an enrollment id that is not one VALIDATION_FAILED, reading and writing nothing', async () => {
    const { as, written, reached } = reader(READ);
    expect(
      (await shapeOf(as(VERIFIED).enrollments.timeRequests({ enrollmentId: 'enrollment-1' }))).code,
    ).toBe('VALIDATION_FAILED');
    expect(written).toEqual([]);
    expect(reached).toEqual([]);
  });

  it('answers the service’s NOT_FOUND and keeps no entry', async () => {
    const { as, written } = reader(new DomainError('NOT_FOUND'));
    expect(
      (await shapeOf(as(VERIFIED).enrollments.timeRequests({ enrollmentId: ENROLLMENT }))).code,
    ).toBe('NOT_FOUND');
    expect(written).toEqual([]);
  });

  // B-MW lane h (owner-decisions §H 66 (3); ERD §15 rule 105): the output carries an undone change, and
  // its parser refuses an undo the database would refuse (an instant with no cause, or on a request not
  // accepted), so a broken read never reaches the panel.
  it('answers an undone next-month change, and refuses an undo rule 105 refuses', async () => {
    const undone = {
      id: '0199d0a0-0000-7000-8000-0000000e8021',
      kind: 'next_add',
      sentBy: 'student',
      state: 'accepted',
      replaced: null,
      proposed: {
        slotId: '0199d0a0-0000-7000-8000-0000000e8013',
        dayOfWeek: 1,
        startTimeLocal: '18:00',
      },
      answerDueAt: null,
      pausedAt: null,
      createdAt: '2027-02-03T10:00:00.000Z',
      closedAt: '2027-02-05T10:00:00.000Z',
      closeCause: 'accepted',
      isCounted: true,
      returnedAt: null,
      returnedByAdminId: null,
      returnReason: null,
      proposedActive: true,
      undoneAt: '2027-02-06T12:00:00.000Z',
      undoCause: 'removed_by_student',
      returnsRequestId: null,
    } as const;
    const read = { ...READ, requests: [undone] } as unknown as typeof READ;
    expect(
      await reader(read).as(VERIFIED).enrollments.timeRequests({ enrollmentId: ENROLLMENT }),
    ).toEqual(read);
    for (const broken of [
      { ...undone, undoCause: null },
      { ...undone, state: 'refused', closeCause: 'refused_by_receiver' },
    ]) {
      const answer = { ...READ, requests: [broken] } as unknown as typeof READ;
      expect(
        (
          await shapeOf(
            reader(answer).as(VERIFIED).enrollments.timeRequests({ enrollmentId: ENROLLMENT }),
          )
        ).code,
      ).toBe('INTERNAL');
    }
  });
});
