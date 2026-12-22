// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-755, FR-756; the owner's Q-10 (a) and Q-13
// (a) of 2026-12-01) — the `sessions.assessmentNotHeld.claim` / `.answer` schemas, their causes, the
// assessment's postponement cause and the agreed claim `sessions.get` carries. Written before the
// schemas, and run red first.
//
// The caller names the session and nothing of who asks (R-GENDER-4). The claim's reason is the
// party's own text, bounded and trimmed as a postponement's (1 to 500 characters, never blank).
// The answer is `agreed` or `refused`. Both are keyed by the kernel's idempotency.
import { describe, expect, it } from 'vitest';

import { idempotentProcedures, isIdempotentProcedure } from './idempotent-procedures.js';
import {
  PARTICIPANT_REASON_MAX_LENGTH,
  sessionNotHeldClaim,
  sessionsAssessmentNotHeldAnswerInput,
  sessionsAssessmentNotHeldAnswerOutput,
  sessionsAssessmentNotHeldClaimInput,
  sessionsAssessmentNotHeldClaimOutput,
  sessionsAssessmentNotHeldOptionsOutput,
  sessionsAssessmentNotHeldRefusalCause,
  sessionsGetOutput,
  sessionsPostponeRefusalCause,
} from './sessions.js';

const SESSION = '0199d0a0-0000-7000-8000-0000000000a1';
const OTHER = '0199d0a0-0000-7000-8000-0000000000a2';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const KEY = 'not-held-0199d0a0-0000-7000';

const claimed = { sessionId: SESSION, reason: 'المعلم ما دخلش', idempotencyKey: KEY };

describe('sessions.assessmentNotHeld.claim', () => {
  it('takes the session, a reason trimmed, up to 500 characters, and the key', () => {
    expect(
      sessionsAssessmentNotHeldClaimInput.parse({ ...claimed, reason: '  المعلم ما دخلش  ' }),
    ).toEqual(claimed);
    const longest = { ...claimed, reason: 'ا'.repeat(PARTICIPANT_REASON_MAX_LENGTH) };
    expect(sessionsAssessmentNotHeldClaimInput.parse(longest)).toEqual(longest);
  });

  it.each([
    ['empty', ''],
    ['blank', '   '],
    ['too long', 'ا'.repeat(PARTICIPANT_REASON_MAX_LENGTH + 1)],
  ])('refuses a reason %s', (_name, reason) => {
    expect(sessionsAssessmentNotHeldClaimInput.safeParse({ ...claimed, reason }).success).toBe(
      false,
    );
  });

  it('refuses a claim without its key or with a session id that is not one', () => {
    const { idempotencyKey: _key, ...unkeyed } = claimed;
    expect(sessionsAssessmentNotHeldClaimInput.safeParse(unkeyed).success).toBe(false);
    expect(
      sessionsAssessmentNotHeldClaimInput.safeParse({ ...claimed, sessionId: 'session' }).success,
    ).toBe(false);
  });

  it("answers the claim, its instant and the other party's deadline, and strips any other field", () => {
    const output = {
      sessionId: SESSION,
      claimedAt: '2026-12-02T18:00:00.000Z',
      answerBy: '2026-12-04T18:00:00.000Z',
    };
    expect(sessionsAssessmentNotHeldClaimOutput.parse({ ...output, reason: 'no' })).toEqual(output);
    expect(
      sessionsAssessmentNotHeldClaimOutput.safeParse({ ...output, answerBy: '2026-12-04' }).success,
    ).toBe(false);
  });
});

// 002:T247 (batch DC-B; SRS DEC-118 as amended): the claim's new time, each field additive, so an
// installed app's calls and the reads it already knows stand.
describe('the claim’s new time (002:T247)', () => {
  const TIME_ID = '0199d0a0-0000-7000-8000-00000000d001';
  const requested = {
    localDate: '2026-12-14',
    startTimeLocal: '20:00',
    timezone: 'Africa/Cairo',
    startsAt: '2026-12-14T18:00:00.000Z',
  };

  it('the claim takes a make-up time and its local date, and stands without them', () => {
    const named = { ...claimed, makeupTimeId: TIME_ID, localDate: '2026-12-14' };
    expect(sessionsAssessmentNotHeldClaimInput.parse(named)).toEqual(named);
    expect(sessionsAssessmentNotHeldClaimInput.parse(claimed)).toEqual(claimed);
    expect(
      sessionsAssessmentNotHeldClaimInput.safeParse({ ...named, localDate: '14/12/2026' }).success,
    ).toBe(false);
  });

  it('the waiting claim carries it, or nothing', () => {
    const waiting = {
      by: 'teacher',
      reason: 'سبب',
      claimedAt: '2026-12-12T10:00:00.000Z',
      answerBy: '2026-12-14T06:00:00.000Z',
    };
    expect(sessionNotHeldClaim.parse({ ...waiting, requested })).toEqual({ ...waiting, requested });
    expect(sessionNotHeldClaim.parse(waiting)).toEqual(waiting);
  });

  it('an agreement answers the make-up booked, or that the time was no longer free', () => {
    const agreed = {
      sessionId: TIME_ID,
      answer: 'agreed',
      answeredAt: '2026-12-12T10:00:00.000Z',
    };
    const makeup = { makeupSessionId: TIME_ID, startsAt: requested.startsAt };
    expect(sessionsAssessmentNotHeldAnswerOutput.parse({ ...agreed, makeup })).toEqual({
      ...agreed,
      makeup,
    });
    expect(
      sessionsAssessmentNotHeldAnswerOutput.parse({ ...agreed, timeUnavailable: true }),
    ).toEqual({ ...agreed, timeUnavailable: true });
  });

  it('the options answer the times and the window’s days', () => {
    const answer = {
      times: [{ ...requested, makeupTimeId: TIME_ID, durationMinutes: 45 }],
      windowDays: 7,
    };
    expect(sessionsAssessmentNotHeldOptionsOutput.parse(answer)).toEqual(answer);
    expect(sessionsAssessmentNotHeldOptionsOutput.parse({ ...answer, times: [] }).times).toEqual(
      [],
    );
  });
});

describe('sessions.assessmentNotHeld.answer', () => {
  const answered = { sessionId: SESSION, answer: 'agreed', idempotencyKey: KEY };

  it('takes the session, agreed or refused, and the key', () => {
    expect(sessionsAssessmentNotHeldAnswerInput.parse(answered)).toEqual(answered);
    expect(
      sessionsAssessmentNotHeldAnswerInput.parse({ ...answered, answer: 'refused' }).answer,
    ).toBe('refused');
  });

  it('refuses any other answer, or an answer without its key', () => {
    expect(
      sessionsAssessmentNotHeldAnswerInput.safeParse({ ...answered, answer: 'maybe' }).success,
    ).toBe(false);
    const { idempotencyKey: _key, ...unkeyed } = answered;
    expect(sessionsAssessmentNotHeldAnswerInput.safeParse(unkeyed).success).toBe(false);
  });

  it('answers the session, the answer and its instant', () => {
    const output = {
      sessionId: SESSION,
      answer: 'refused',
      answeredAt: '2026-12-03T09:00:00.000Z',
    };
    expect(sessionsAssessmentNotHeldAnswerOutput.parse({ ...output, extra: 1 })).toEqual(output);
  });
});

describe('the causes', () => {
  it("names the claim's and the answer's CONFLICT causes (the conflict check's §2.5)", () => {
    expect(sessionsAssessmentNotHeldRefusalCause.options).toEqual([
      'not_held_window_passed',
      'not_held_once',
      'not_held_dispute_open',
      'not_held_not_yours',
      // 006:T029 amended (B-FA lane k, rule d; FR-756's note): an agreement past the offer's stage.
      'not_held_offer_sent',
    ]);
  });

  it("adds `assessment_postponed_once` to the postponement's causes, last (R-API-9)", () => {
    expect(sessionsPostponeRefusalCause.options).toEqual([
      'enrollment_not_confirmed',
      'no_session_in_week',
      'interval_not_passed',
      'assessment_postponed_once',
      // 003:T138 (R3): the postponement's switch off, last (R-API-9).
      'feature_off',
    ]);
  });

  it('keys both procedures, the claim then the answer, directly after sessions.postpone', () => {
    expect(isIdempotentProcedure('sessions.assessmentNotHeld.claim')).toBe(true);
    expect(isIdempotentProcedure('sessions.assessmentNotHeld.answer')).toBe(true);
    const at = idempotentProcedures.indexOf('sessions.postpone');
    expect(idempotentProcedures.indexOf('sessions.assessmentNotHeld.claim')).toBe(at + 1);
    expect(idempotentProcedures.indexOf('sessions.assessmentNotHeld.answer')).toBe(at + 2);
  });
});

describe('the agreed claim as sessions.get shows it (Q-10 (a))', () => {
  const got = {
    sessionId: SESSION,
    enrollmentId: ENROLLMENT,
    sequenceNumber: 1,
    localDate: '2026-12-02',
    startTimeLocal: '17:00',
    timezone: 'Africa/Cairo',
    startsAt: '2026-12-02T15:00:00.000Z',
    endsAt: '2026-12-02T15:30:00.000Z',
    lengthMinutes: 30,
    status: 'cancelled_by_agreement',
    counterparty: { userId: OTHER, displayName: 'أحمد سالم', deleted: false },
    join: { opensAt: '2026-12-02T14:50:00.000Z', closesAt: '2026-12-02T15:30:00.000Z' },
    counterpartyInRoom: false,
  };
  const notHeldAgreed = {
    by: 'student',
    reason: 'المعلم ما دخلش',
    answeredAt: '2026-12-03T09:00:00.000Z',
  };

  it('carries who claimed, the reason and when the other agreed; null and absent both parse', () => {
    expect(sessionsGetOutput.parse({ ...got, notHeldAgreed }).notHeldAgreed).toEqual(notHeldAgreed);
    expect(sessionsGetOutput.parse({ ...got, notHeldAgreed: null }).notHeldAgreed).toBeNull();
    expect(sessionsGetOutput.parse(got).notHeldAgreed).toBeUndefined();
  });

  it('refuses a claim by anyone else, a blank or over-long reason, or a time not an instant', () => {
    for (const refused of [
      { ...notHeldAgreed, by: 'admin' },
      { ...notHeldAgreed, reason: ' ' },
      { ...notHeldAgreed, reason: 'ا'.repeat(501) },
      { ...notHeldAgreed, answeredAt: '2026-12-03' },
    ]) {
      expect(sessionsGetOutput.safeParse({ ...got, notHeldAgreed: refused }).success).toBe(false);
    }
  });
});

// 006:T029 (the coordinator's word for lane p, 2026-12-01): whether the caller may still postpone the
// assessment (its programme awaits the offer and the caller's party has not postponed it), for the
// postpone button's confirmation line; additive, absent on other sessions.
describe('assessmentPostponeOpen on sessions.get (006:T029)', () => {
  const base = {
    sessionId: SESSION,
    enrollmentId: ENROLLMENT,
    sequenceNumber: 1,
    localDate: '2026-12-02',
    startTimeLocal: '17:00',
    timezone: 'Africa/Cairo',
    startsAt: '2026-12-02T15:00:00.000Z',
    endsAt: '2026-12-02T15:30:00.000Z',
    lengthMinutes: 30,
    status: 'scheduled',
    counterparty: { userId: OTHER, displayName: 'أحمد سالم', deleted: false },
    join: { opensAt: '2026-12-02T14:50:00.000Z', closesAt: '2026-12-02T15:30:00.000Z' },
    counterpartyInRoom: false,
  };

  it('carries true or false, and parses without it', () => {
    expect(
      sessionsGetOutput.parse({ ...base, assessmentPostponeOpen: true }).assessmentPostponeOpen,
    ).toBe(true);
    expect(
      sessionsGetOutput.parse({ ...base, assessmentPostponeOpen: false }).assessmentPostponeOpen,
    ).toBe(false);
    expect(sessionsGetOutput.parse(base).assessmentPostponeOpen).toBeUndefined();
    expect(sessionsGetOutput.safeParse({ ...base, assessmentPostponeOpen: 'yes' }).success).toBe(
      false,
    );
  });
});
