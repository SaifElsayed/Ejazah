// 006:T079 of specs/006-programme (SRS DEC-183; the second review of PR #187, its first follow-up): only a
// ruling that takes the student's absence back asks booking for the assessment's fee, on its transaction.
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { settleFeeAfterRuling } from './fee-after-ruling.js';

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
