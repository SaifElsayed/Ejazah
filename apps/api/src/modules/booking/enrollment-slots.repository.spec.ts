// 006:T039 (B-MW lane c1; ADR 0028 D1): `enrollmentTimes`, an enrollment's current weekly times in
// the order the student sees them, and the replaced ones still held against the database's clock.
// Over a recorded client.
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { type EnrollmentTime, enrollmentTimes } from './enrollment-slots.repository.js';

const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const NOW = new Date('2026-12-02T09:00:00.000Z');
const ENROLLMENT = id(100);

function row(n: number, position: number, extra: Partial<EnrollmentTime> = {}): EnrollmentTime {
  return {
    id: id(n),
    enrollmentId: ENROLLMENT,
    slotId: id(200 + n),
    dayOfWeek: position - 1,
    position,
    replacedAt: null,
    heldUntilAt: null,
    leavesAt: null,
    ...extra,
  };
}

interface FindMany {
  readonly where: { readonly enrollmentId: string };
  readonly orderBy?: readonly Record<string, 'asc' | 'desc'>[];
}

/** A client over `rows` (any enrollment's); it honours `orderBy` and records the clock reads. */
function world(rows: readonly EnrollmentTime[]) {
  let clockReads = 0;
  const asked: FindMany[] = [];
  const tx = {
    enrollmentSlot: {
      findMany: async (args: FindMany) => {
        asked.push(args);
        const mine = rows.filter((one) => one.enrollmentId === args.where.enrollmentId);
        const order = args.orderBy ?? [];
        return [...mine].sort((one, other) => {
          for (const key of order) {
            const [field, way] = Object.entries(key)[0] as [keyof EnrollmentTime, 'asc' | 'desc'];
            const a = String(one[field]);
            const b = String(other[field]);
            if (a !== b) return (a < b ? -1 : 1) * (way === 'asc' ? 1 : -1);
          }
          return 0;
        });
      },
    },
    $queryRaw: async () => {
      clockReads += 1;
      return [{ at: NOW }];
    },
  } as unknown as Transaction;
  return { tx, asked, clockReads: () => clockReads };
}

describe('enrollmentTimes (006:T039, ADR 0028 D1)', () => {
  it("answers the enrollment's current times in position order", async () => {
    const { tx } = world([row(3, 3), row(1, 1), row(2, 2)]);
    const times = await enrollmentTimes(tx, ENROLLMENT);
    expect(times.current.map(({ position }) => position)).toEqual([1, 2, 3]);
    expect(times.held).toEqual([]);
  });

  it("reads that enrollment's rows only", async () => {
    const other = { ...row(9, 1), enrollmentId: id(101) };
    const { tx, asked } = world([row(1, 1), other]);
    const times = await enrollmentTimes(tx, ENROLLMENT);
    expect(times.current.map(({ id: one }) => one)).toEqual([id(1)]);
    expect(asked.map(({ where }) => where.enrollmentId)).toEqual([ENROLLMENT]);
  });

  it('answers a replaced time still held as held, never current', async () => {
    const replaced = row(2, 2, {
      replacedAt: new Date('2026-11-30T09:00:00.000Z'),
      heldUntilAt: new Date('2026-12-02T09:00:00.001Z'),
    });
    const { tx } = world([row(1, 1), replaced]);
    const times = await enrollmentTimes(tx, ENROLLMENT);
    expect(times.current.map(({ id: one }) => one)).toEqual([id(1)]);
    expect(times.held.map(({ id: one }) => one)).toEqual([id(2)]);
  });

  it('leaves out a replaced time whose hold ended at the clock or before', async () => {
    const at = row(2, 2, { replacedAt: new Date('2026-11-01'), heldUntilAt: NOW });
    const before = row(3, 3, {
      replacedAt: new Date('2026-11-01'),
      heldUntilAt: new Date('2026-12-02T08:59:59.999Z'),
    });
    const { tx } = world([row(1, 1), at, before]);
    const times = await enrollmentTimes(tx, ENROLLMENT);
    expect(times.current.map(({ id: one }) => one)).toEqual([id(1)]);
    expect(times.held).toEqual([]);
  });

  it('leaves out a replaced time with no hold', async () => {
    const replaced = row(2, 2, { replacedAt: new Date('2026-11-01') });
    const { tx } = world([row(1, 1), replaced]);
    const times = await enrollmentTimes(tx, ENROLLMENT);
    expect(times.current.map(({ id: one }) => one)).toEqual([id(1)]);
    expect(times.held).toEqual([]);
  });

  it('reads no clock when no replaced time holds', async () => {
    const { tx, clockReads } = world([row(1, 1), row(2, 2)]);
    await enrollmentTimes(tx, ENROLLMENT);
    expect(clockReads()).toBe(0);
  });
});
