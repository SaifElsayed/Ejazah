// 004:T090 (R3, the owner's (أ) of 12/14): a move request may come with no reason, and both reads
// still answer one, required as before the move request (R-API-9): the fixed MSA text
// `MOVE_REQUEST_NO_REASON_TEXT`, never an empty string.
import { describe, expect, it } from 'vitest';

import { sessionsMonitorGetOutput } from './admin/index.js';
import { MOVE_REQUEST_NO_REASON_TEXT, sessionsGetOutput } from './sessions.js';

describe('a move request’s reason stays required (004:T090, R-API-9)', () => {
  it('is the fixed MSA text when none was sent', () => {
    expect(MOVE_REQUEST_NO_REASON_TEXT).toBe('لم يُذكر سبب');
  });

  it('sessions.get refuses a cancellation without a reason', () => {
    const cancellation = sessionsGetOutput.shape.cancellation.unwrap();
    const row = {
      requestId: '0199d0a0-0000-7000-8000-0000000000c1',
      requestedByMe: true,
      status: 'pending',
      expiresAt: '2026-12-20T03:00:00.000Z',
    };
    expect(cancellation.safeParse(row).success).toBe(false);
    expect(
      cancellation.safeParse({ ...row, reason: MOVE_REQUEST_NO_REASON_TEXT }).success,
    ).toBe(true);
  });

  it('sessions.monitor.get refuses a request without a reason', () => {
    const request = sessionsMonitorGetOutput.shape.cancellationRequests.element;
    const row = {
      requestId: '0199d0a0-0000-7000-8000-0000000000c1',
      sessionId: '0199d0a0-0000-7000-8000-0000000000e1',
      requestedBy: 'student',
      status: 'pending',
      createdAt: '2026-12-18T15:00:00.000Z',
    };
    expect(request.safeParse(row).success).toBe(false);
    expect(request.safeParse({ ...row, reason: MOVE_REQUEST_NO_REASON_TEXT }).success).toBe(true);
  });
});
