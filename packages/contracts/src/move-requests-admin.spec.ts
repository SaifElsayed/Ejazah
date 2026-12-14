// 004:T090 (R3; the owner's B1 (a1) of 2026-12-14): the administrator's withdrawal and return of a
// move request: both keyed, each with a mandatory reason of 1 to 500 characters after trimming, and
// the monitor's `withdrawn` status with the two actions' fields, all additive.
import { describe, expect, it } from 'vitest';

import {
  monitorCancellationRequest,
  sessionsMoveRequestReturnInput,
  sessionsMoveRequestWithdrawInput,
} from './admin/sessions.js';
import { idempotentProcedures } from './idempotent-procedures.js';

const REQUEST = '0199d0a0-0000-7000-8000-0000000000c1';
const KEY = 'probe-key-0000000001';

describe('sessions.moveRequests (004:T090, B1 (a1))', () => {
  it('keys both actions', () => {
    expect(idempotentProcedures).toContain('sessions.moveRequests.withdraw');
    expect(idempotentProcedures).toContain('sessions.moveRequests.return');
  });

  it.each([
    ['withdraw', sessionsMoveRequestWithdrawInput],
    ['return', sessionsMoveRequestReturnInput],
  ] as const)(
    '%s takes a trimmed reason of 1 to 500 characters, and nothing else',
    (_name, input) => {
      expect(
        input.parse({ requestId: REQUEST, reason: '  سبب  ', idempotencyKey: KEY }).reason,
      ).toBe('سبب');
      expect(
        input.safeParse({ requestId: REQUEST, reason: '   ', idempotencyKey: KEY }).success,
      ).toBe(false);
      expect(
        input.safeParse({ requestId: REQUEST, reason: 'x'.repeat(501), idempotencyKey: KEY })
          .success,
      ).toBe(false);
      expect(
        input.safeParse({ requestId: REQUEST, reason: 'x'.repeat(500), idempotencyKey: KEY })
          .success,
      ).toBe(true);
      expect(
        input.safeParse({ requestId: REQUEST, reason: 'سبب', idempotencyKey: KEY, extra: 1 })
          .success,
      ).toBe(false);
    },
  );

  it('reads a withdrawn request with its admin fields on the monitor', () => {
    expect(
      monitorCancellationRequest.parse({
        requestId: REQUEST,
        sessionId: REQUEST,
        requestedBy: 'student',
        reason: 'سفر',
        status: 'withdrawn',
        createdAt: '2026-12-14T10:00:00.000Z',
        withdrawnAt: '2026-12-14T11:00:00.000Z',
        withdrawReason: 'طلب مكرر',
        returnedAt: '2026-12-14T12:00:00.000Z',
        returnReason: 'خطأ',
      }).status,
    ).toBe('withdrawn');
  });
});
