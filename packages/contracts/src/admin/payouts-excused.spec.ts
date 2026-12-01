// 006:T032 (B-FA; SRS DEC-120, FR-762; the owner's «ب» on DEC-119's excuse and his (b), 2026-12-01):
// an administrator's excused release on a recitation teacher's dropout and its cancel. The inputs are
// keyed; the amount crosses as a number the service judges (`amount_invalid` when it is not whole
// piasters above zero, a `CONFLICT` the panel words, not a malformed request); each reason 1 to 500
// characters, the column's bound (ERD §15 rule 94). Additive (R-API-9): the milestone
// `dropout_excused` joins the enum, and both procedures join the keyed list. Run red first on stubs.
import { describe, expect, it } from 'vitest';

import { idempotentProcedures } from '../idempotent-procedures.js';
import { shareReleaseMilestone } from '../teacher-dues.js';
import { payoutsAddExcusedInput, payoutsCancelExcusedInput } from './payouts.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-000000000001';
const RELEASE = '0199d0a0-0000-7000-8000-000000000002';
const KEY = 'excused-key-0000000001';

describe('payouts.addExcused’s input (006:T032)', () => {
  it('takes the enrollment, the amount in piasters, a reason and the key: 822.50 EGP', () => {
    const input = {
      enrollmentId: ENROLLMENT,
      amount_piasters: 82_250,
      reason: 'the teacher fell ill',
      idempotencyKey: KEY,
    };
    expect(payoutsAddExcusedInput.parse(input)).toEqual(input);
  });

  it('lets the service judge an amount that is not whole piasters above zero (amount_invalid)', () => {
    for (const amount_piasters of [0, -1, 1.5]) {
      expect(
        payoutsAddExcusedInput.safeParse({
          enrollmentId: ENROLLMENT,
          amount_piasters,
          reason: 'r',
          idempotencyKey: KEY,
        }).success,
      ).toBe(true);
    }
  });

  it('refuses a blank reason, one past 500 characters, and a missing key', () => {
    const base = { enrollmentId: ENROLLMENT, amount_piasters: 100, idempotencyKey: KEY };
    expect(payoutsAddExcusedInput.safeParse({ ...base, reason: '  ' }).success).toBe(false);
    expect(payoutsAddExcusedInput.safeParse({ ...base, reason: 'x'.repeat(501) }).success).toBe(
      false,
    );
    expect(
      payoutsAddExcusedInput.safeParse({
        enrollmentId: ENROLLMENT,
        amount_piasters: 100,
        reason: 'r',
      }).success,
    ).toBe(false);
  });
});

describe('payouts.cancelExcused’s input (006:T032, the owner’s (b))', () => {
  it('takes the release, a reason of 1 to 500 characters and the key', () => {
    const input = { releaseId: RELEASE, reason: 'the wrong amount was typed', idempotencyKey: KEY };
    expect(payoutsCancelExcusedInput.parse(input)).toEqual(input);
    expect(payoutsCancelExcusedInput.safeParse({ ...input, reason: '' }).success).toBe(false);
  });
});

describe('the excused release’s milestone and keys (006:T032)', () => {
  it('names dropout_excused among the milestones, and keys both procedures', () => {
    expect(shareReleaseMilestone.options).toContain('dropout_excused');
    expect(idempotentProcedures).toEqual(
      expect.arrayContaining(['payouts.addExcused', 'payouts.cancelExcused']),
    );
  });
});
