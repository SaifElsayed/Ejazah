// R3 004:T095 of specs/004-sessions — the administration's note in the contracts (SRS DEC-146;
// FR-453, FR-476, FR-495 as amended; the owner's Q-E2 (a) of 2026-12-14). Written before the schemas,
// red first against a stub, each case on its own assertion.
import { describe, expect, it } from 'vitest';

import { isIdempotentProcedure } from './idempotent-procedures.js';
import {
  sessionDisputeView,
  sessionsComplaintDecisionInput,
  sessionsComplaintDecisionOutput,
} from './sessions.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const AT = '2026-12-14T10:00:00.000Z';
const OPEN = { status: 'open', raisedByMe: true, closesAt: AT } as const;

describe('a session’s dispute with its outcome and note', () => {
  it('reads an open dispute as before, with neither', () => {
    expect(sessionDisputeView.parse(OPEN)).toEqual(OPEN);
  });

  it('carries a closed dispute’s outcome and the administrator’s note', () => {
    const ruled = { ...OPEN, status: 'resolved', outcome: 'accepted', note: 'ثبت الحضور' } as const;
    expect(sessionDisputeView.parse(ruled)).toEqual(ruled);
    expect(
      sessionDisputeView.parse({ ...ruled, status: 'dismissed', outcome: 'not_accepted' }).outcome,
    ).toBe('not_accepted');
  });

  it('refuses an outcome it does not name and an empty note', () => {
    expect(sessionDisputeView.safeParse({ ...OPEN, outcome: 'partly' }).success).toBe(false);
    expect(sessionDisputeView.safeParse({ ...OPEN, note: '' }).success).toBe(false);
  });
});

describe('sessions.complaint.decision', () => {
  it('takes the enrollment alone', () => {
    expect(sessionsComplaintDecisionInput.parse({ enrollmentId: ENROLLMENT })).toEqual({
      enrollmentId: ENROLLMENT,
    });
    expect(sessionsComplaintDecisionInput.safeParse({ enrollmentId: 'x' }).success).toBe(false);
  });

  it('answers no decision, or the outcome with the note and its instant', () => {
    expect(sessionsComplaintDecisionOutput.parse({})).toEqual({});
    const decided = { decision: { outcome: 'continued', note: 'حضر المعلم', decidedAt: AT } };
    expect(sessionsComplaintDecisionOutput.parse(decided)).toEqual(decided);
    expect(
      sessionsComplaintDecisionOutput.safeParse({
        decision: { outcome: 'paused', note: 'x', decidedAt: AT },
      }).success,
    ).toBe(false);
  });

  it('is a read, not keyed', () => {
    expect(isIdempotentProcedure('sessions.complaint.decision')).toBe(false);
  });
});
