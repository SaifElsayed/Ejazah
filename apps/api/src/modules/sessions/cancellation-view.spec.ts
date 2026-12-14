// 004:T090 (R3, B1 (a1)): a request an administrator withdrew reads to both parties as over
// (`expired`), the parties' contract unchanged; every other status reads as before.
import { MOVE_REQUEST_NO_REASON_TEXT } from '@ijazah/contracts';
import { describe, expect, it } from 'vitest';

import type { CancellationRequestRow } from './cancellation.repository.js';
import { cancellationViewOf } from './cancellation.service.js';

const STARTS = new Date('2026-12-20T15:00:00Z');
const BEFORE = new Date('2026-12-18T15:00:00Z');
const request = (status: CancellationRequestRow['status']): CancellationRequestRow => ({
  id: '0199d0a0-0000-7000-8000-0000000000c1',
  sessionId: '0199d0a0-0000-7000-8000-0000000000e1',
  requestedByUserId: '0199d0a0-0000-7000-8000-0000000000a1',
  reason: null,
  status,
  requested: null,
  createdAt: BEFORE,
});

describe('cancellationViewOf: an administrator’s withdrawal (004:T090, B1 (a1))', () => {
  it('reads a withdrawn request as expired to the parties', () => {
    const view = cancellationViewOf(
      request('withdrawn'),
      { startsAt: STARTS, status: 'scheduled' },
      '0199d0a0-0000-7000-8000-0000000000a2',
      BEFORE,
      12,
    );
    expect(view.status).toBe('expired');
  });

  it.each(['pending', 'accepted', 'declined'] as const)('reads a %s request as it is', (status) => {
    const view = cancellationViewOf(
      request(status),
      { startsAt: STARTS, status: 'scheduled' },
      '0199d0a0-0000-7000-8000-0000000000a2',
      BEFORE,
      12,
    );
    expect(view.status).toBe(status);
  });
});

describe('cancellationViewOf: the reason (004:T090, the owner’s (أ) of 12/14)', () => {
  it('answers the fixed MSA text when no reason was sent, never an empty string', () => {
    const view = cancellationViewOf(
      request('pending'),
      { startsAt: STARTS, status: 'scheduled' },
      '0199d0a0-0000-7000-8000-0000000000a2',
      BEFORE,
      12,
    );
    expect(view.reason).toBe(MOVE_REQUEST_NO_REASON_TEXT);
  });

  it('keeps a sent reason as it was sent', () => {
    const view = cancellationViewOf(
      { ...request('pending'), reason: 'سفر طارئ' },
      { startsAt: STARTS, status: 'scheduled' },
      '0199d0a0-0000-7000-8000-0000000000a2',
      BEFORE,
      12,
    );
    expect(view.reason).toBe('سفر طارئ');
  });
});
