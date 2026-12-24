// 006:T080 of specs/006-programme (SRS DEC-186; FR-748, FR-761 as amended): which earlier assessment's fee
// a package booked again carries, over stand-ins; the real queries and the whole path are
// `tests/db-integrity/carried-fee.spec.ts`.
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { FeePair } from './carried-fee.repository.js';
import { carriedFeeOf } from './carried-fee.service.js';

const tx = {} as Transaction;
const PAIR: FeePair = { studentUserId: 's', teacherUserId: 't', track: 'recitation' };

function world(unused: readonly string[], kept: readonly string[]) {
  const asked: string[] = [];
  const read = (
    feeKept = async (_tx: Transaction, id: string) => {
      asked.push(id);
      return kept.includes(id);
    },
  ) =>
    carriedFeeOf(tx, PAIR, feeKept, async (_tx, pair) => {
      expect(pair).toEqual(PAIR);
      return unused;
    });
  return { asked, read };
}

describe('carriedFeeOf (006:T080)', () => {
  it('is the last closed one whose fee was kept, and asks of no other after it', async () => {
    const { read, asked } = world(['last', 'before'], ['last', 'before']);
    expect(await read()).toBe('last');
    expect(asked).toEqual(['last']);
  });

  it('passes over a fee refunded', async () => {
    const { read, asked } = world(['refunded', 'kept'], ['kept']);
    expect(await read()).toBe('kept');
    expect(asked).toEqual(['refunded', 'kept']);
  });

  it('is none with nothing unused, with none kept, or where payments’ read is not bound', async () => {
    expect(await world([], []).read()).toBeNull();
    expect(await world(['refunded'], []).read()).toBeNull();
    expect(
      await carriedFeeOf(tx, PAIR, undefined, () => Promise.reject(new Error('never read'))),
    ).toBeNull();
  });
});
