// 006:T084 of specs/006-programme (SRS DEC-203; PR #188's first review, follow-up 2): the case a ruling
// opens once the case of an enrollment's end was closed. Over the real tables:
// `tests/db-integrity/ruling-after-close.spec.ts`.
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { compensationCasesOf } from '../moderation/index.js';
import { endCaseOpen, openEndCaseAfterRuling } from './end-refund.service.js';

const tx = {} as Transaction;
const ENROLLMENT = '0193a6f0-0000-7000-8000-0000000000e1';
const CASE = '0193a6f0-0000-7000-8000-0000000000c1';
type Cases = Awaited<ReturnType<typeof compensationCasesOf>>;
const past = (reason: string, status = 'resolved') => ({ reason, status }) as Cases[number];

async function asked(options: { left: boolean; onlyFirst?: boolean; cases?: Cases }) {
  const opened: unknown[] = [];
  const lines: unknown[] = [];
  const answer = await openEndCaseAfterRuling(tx, ENROLLMENT, {
    log: { info: (fields) => lines.push(fields) },
    refundLeft: async (on, enrollmentId) =>
      options.left && on === tx && enrollmentId === ENROLLMENT,
    ...(options.onlyFirst === undefined ? {} : { onlyFirst: options.onlyFirst }),
    store: {
      casesOf: async () => options.cases ?? [],
      openCase: async (on, enrollmentId, reason) => {
        opened.push([on === tx, enrollmentId, reason]);
        return { caseId: CASE, opened: true };
      },
    },
  });
  return { answer, opened, lines };
}

const OPENED = {
  answer: true,
  opened: [[true, ENROLLMENT, 'ruling_after_close']],
  lines: [{ enrollmentId: ENROLLMENT, caseId: CASE, reason: 'ruling_after_close' }],
};
const NOTHING = { answer: false, opened: [], lines: [] };

describe('the case for a lesson ruled not taken after the end’s case was closed (006:T084)', () => {
  it('opens where the end is left owing, on the ruling’s transaction, with one line', async () => {
    expect(await asked({ left: true })).toEqual(OPENED);
    expect(await asked({ left: false })).toEqual(NOTHING);
  });

  it('after a ruling it opens again; after a review once ever, whatever was decided', async () => {
    const cases = [past('ruling_after_close', 'dismissed'), past('teacher_ended')];
    expect(await asked({ left: true, cases })).toEqual(OPENED);
    expect(await asked({ left: true, cases, onlyFirst: true })).toEqual(NOTHING);
    expect(await asked({ left: true, cases: cases.slice(1), onlyFirst: true })).toEqual(OPENED);
  });

  it('nothing where payments is not bound', async () => {
    expect(await openEndCaseAfterRuling(tx, ENROLLMENT, { log: { info: () => undefined } })).toBe(
      false,
    );
  });

  it.each([
    [[past('ruling_after_close', 'open')], true],
    [[past('ruling_after_close'), past('teacher_ended', 'open')], false],
    [[], false],
  ])('whether it is open now: %o, %s', async (cases, open) => {
    expect(await endCaseOpen(tx, ENROLLMENT, { casesOf: async () => cases })).toBe(open);
  });
});
