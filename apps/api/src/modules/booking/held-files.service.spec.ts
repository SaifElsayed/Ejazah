// 004:T103 (1) — whose files an open matter holds, read a page of enrollments at a time, so one person
// with thousands of them is never one read of them all. Over the real tables:
// `tests/db-integrity/held-files.spec.ts`.
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { heldFileOwnersAmong } from './held-files.service.js';

interface EnrollmentQuery {
  readonly where: {
    readonly id?: { readonly gt: string };
    readonly OR: readonly Readonly<Record<string, { readonly in: readonly string[] }>>[];
  };
  readonly take?: number;
}

const idOf = (index: number) => `e${String(index).padStart(5, '0')}`;

/** `count` enrollments of one teacher, the ones in `open` with an open matter. */
function worldOf(count: number, open: readonly string[]) {
  const rows = Array.from({ length: count }, (_, index) => ({
    id: idOf(index),
    studentUserId: `student-${String(index)}`,
    teacherUserId: 'teacher',
  }));
  const pages: number[] = [];
  const asked: number[] = [];
  const tx = {
    enrollment: {
      findMany: async ({ where, take }: EnrollmentQuery) => {
        const people = new Set(where.OR.flatMap((party) => Object.values(party)[0]?.in ?? []));
        const page = rows
          .filter(({ id }) => where.id === undefined || id > where.id.gt)
          .filter((row) => people.has(row.studentUserId) || people.has(row.teacherUserId))
          .slice(0, take);
        pages.push(page.length);
        return page;
      },
    },
    dispute: {
      findMany: async ({
        where,
      }: {
        readonly where: { readonly enrollmentId: { readonly in: readonly string[] } };
      }) => {
        const ids = where.enrollmentId.in;
        asked.push(ids.length);
        return open.filter((id) => ids.includes(id)).map((enrollmentId) => ({ enrollmentId }));
      },
    },
  } as unknown as Transaction;
  return { tx, pages, asked };
}

const held = async (tx: Transaction, userIds: readonly string[]) =>
  [...(await heldFileOwnersAmong(tx, userIds))].sort();

describe('heldFileOwnersAmong, a page at a time (004:T103)', () => {
  it('finds the one open matter on the last of 1,200 enrollments, 500 read at a time', async () => {
    const { tx, pages, asked } = worldOf(1_200, [idOf(1_199)]);
    expect(await held(tx, ['teacher'])).toEqual(['teacher']);
    expect(pages).toEqual([500, 500, 200]);
    expect(asked).toEqual([500, 500, 200]);
  });

  it('stops once everyone asked is held', async () => {
    const { tx, pages } = worldOf(1_200, [idOf(3)]);
    expect(await held(tx, ['teacher', 'student-3'])).toEqual(['student-3', 'teacher']);
    expect(pages).toEqual([500]);
  });

  it('goes on while one of them is not', async () => {
    const { tx, pages } = worldOf(1_000, [idOf(3)]);
    expect(await held(tx, ['teacher', 'student-999'])).toEqual(['teacher']);
    expect(pages).toEqual([500, 500, 0]);
  });

  it('reads nothing for nobody', async () => {
    const { tx, pages } = worldOf(3, []);
    expect(await held(tx, [])).toEqual([]);
    expect(pages).toEqual([]);
  });
});
