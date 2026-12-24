// 006:T079 of specs/006-programme (SRS DEC-183; the second review of PR #187, its first follow-up): only a
// ruling that takes the student's absence back asks booking for the assessment's fee, on its transaction.
// 006:T084 (SRS DEC-203): and only one that says a lesson counted as taken was not asks for its price.
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import {
  endCaseLeftOpen,
  feeCaseLeftOpen,
  settleFeeAfterReview,
  settleFeeAfterRuling,
} from './fee-after-ruling.js';

const tx = {} as Transaction;
const ENROLLMENT = '0193a6f0-0000-7000-8000-0000000000e1';

describe('the assessment’s fee after a ruling (006:T079)', () => {
  it.each([
    ['student_no_show', 'done', true],
    ['student_no_show', 'teacher_no_show', true],
    ['student_no_show', 'both_no_show', true],
    ['student_no_show', 'student_no_show', false],
    ['done', 'teacher_no_show', false],
    ['teacher_no_show', 'student_no_show', false],
    [null, 'done', false],
  ] as const)('recorded %s and ruled %s: asked, %s', async (was, outcome, asked) => {
    const calls: unknown[] = [];
    await settleFeeAfterRuling(
      tx,
      {
        openFeeCaseAfterRuling: async (on, enrollmentId) => {
          calls.push([on === tx, enrollmentId]);
          return true;
        },
      },
      { enrollmentId: ENROLLMENT, was, outcome },
    );
    expect(calls).toEqual(asked ? [[true, ENROLLMENT]] : []);
  });

  // PR #188's second review, finding 1: the ruling dismissed the case the close had left the fee to.
  it.each([
    ['teacher_no_show', 'done', true],
    ['both_no_show', 'done', true],
    [null, 'done', true],
    ['teacher_no_show', 'student_no_show', false],
  ] as const)(
    'recorded %s and ruled %s, the ruling closing the system’s case: asked, %s',
    async (was, outcome, asked) => {
      const calls: unknown[] = [];
      await settleFeeAfterRuling(
        tx,
        {
          openFeeCaseAfterRuling: async (_on, enrollmentId, options) => {
            calls.push([enrollmentId, options]);
            return true;
          },
        },
        { enrollmentId: ENROLLMENT, was, outcome, closedCaseId: ENROLLMENT },
      );
      expect(calls).toEqual(asked ? [[ENROLLMENT, { onlyNoOffer: true }]] : []);
    },
  );

  // PR #187's third review, finding 1: an outage's review, whose outcome has no earlier one beside it.
  it.each([
    ['done', true],
    ['teacher_no_show', true],
    ['both_no_show', true],
    ['student_no_show', false],
  ] as const)('a review settled %s: asked once, %s', async (outcome, asked) => {
    const calls: unknown[] = [];
    await settleFeeAfterReview(
      tx,
      {
        openFeeCaseAfterRuling: async (on, enrollmentId, options) => {
          calls.push([on === tx, enrollmentId, options]);
          return true;
        },
      },
      { enrollmentId: ENROLLMENT, outcome },
    );
    expect(calls).toEqual(asked ? [[true, ENROLLMENT, { onlyFirst: true }]] : []);
  });

  it.each([
    ['done', 'student_no_show', true, true],
    ['teacher_no_show', 'student_no_show', true, true],
    ['done', 'student_no_show', false, false],
    ['student_no_show', 'student_no_show', true, false],
    ['student_no_show', 'done', true, false],
  ] as const)(
    'moved from %s to %s, the fee’s case open %s: said to stay, %s',
    async (was, outcome, open, said) => {
      expect(
        await feeCaseLeftOpen(
          tx,
          { feeCaseOpen: async () => open },
          { enrollmentId: ENROLLMENT, was, outcome },
        ),
      ).toBe(said);
      expect(await feeCaseLeftOpen(tx, {}, { enrollmentId: ENROLLMENT, was, outcome })).toBe(false);
    },
  );

  it.each([
    ['done', 'teacher_no_show', true],
    ['done', 'both_no_show', true],
    ['student_no_show', 'teacher_no_show', true],
    ['student_no_show', 'both_no_show', true],
    ['student_no_show', 'done', false],
    ['done', 'student_no_show', false],
    ['teacher_no_show', 'both_no_show', false],
    ['both_no_show', 'done', false],
    [null, 'both_no_show', false],
  ] as const)(
    '006:T084: a lesson recorded %s and ruled %s: its price asked, %s',
    async (...row) => {
      const [was, outcome, asked] = row;
      const calls: unknown[] = [];
      await settleFeeAfterRuling(
        tx,
        {
          openEndCaseAfterRuling: async (on, enrollmentId, options) => {
            calls.push([on === tx, enrollmentId, options]);
            return true;
          },
        },
        { enrollmentId: ENROLLMENT, was, outcome },
      );
      expect(calls).toEqual(asked ? [[true, ENROLLMENT, undefined]] : []);
    },
  );

  it.each([
    ['done', false],
    ['student_no_show', false],
    ['teacher_no_show', true],
    ['both_no_show', true],
  ] as const)('006:T084: a review settled %s: its price asked once, %s', async (outcome, asked) => {
    const calls: unknown[] = [];
    await settleFeeAfterReview(
      tx,
      {
        openEndCaseAfterRuling: async (_on, enrollmentId, options) => {
          calls.push([enrollmentId, options]);
          return true;
        },
      },
      { enrollmentId: ENROLLMENT, outcome },
    );
    expect(calls).toEqual(asked ? [[ENROLLMENT, { onlyFirst: true }]] : []);
  });

  it('006:T084: the assessment’s own case is asked for before it, so one ruling opens one', async () => {
    const calls: string[] = [];
    await settleFeeAfterRuling(
      tx,
      {
        openFeeCaseAfterRuling: async () => calls.push('fee') > 0,
        openEndCaseAfterRuling: async () => calls.push('end') > 0,
      },
      { enrollmentId: ENROLLMENT, was: 'student_no_show', outcome: 'both_no_show' },
    );
    expect(calls).toEqual(['fee', 'end']);
  });

  it.each([
    ['both_no_show', 'done', true, true],
    ['teacher_no_show', 'student_no_show', true, true],
    ['both_no_show', 'done', false, false],
    ['done', 'student_no_show', true, false],
    ['done', 'both_no_show', true, false],
  ] as const)(
    '006:T084: moved from %s to %s, the case for its price open %s: said to stay, %s',
    async (was, outcome, open, said) => {
      const moved = { enrollmentId: ENROLLMENT, was, outcome };
      expect(await endCaseLeftOpen(tx, { endCaseOpen: async () => open }, moved)).toBe(said);
      expect(await endCaseLeftOpen(tx, {}, moved)).toBe(false);
    },
  );

  it('nothing where booking is not bound', async () => {
    await expect(
      settleFeeAfterRuling(
        tx,
        {},
        { enrollmentId: ENROLLMENT, was: 'student_no_show', outcome: 'done' },
      ),
    ).resolves.toBeUndefined();
  });
});
