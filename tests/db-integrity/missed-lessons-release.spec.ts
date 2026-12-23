// 003:T154 (SRS DEC-187; the owner, 2026-12-23), over the real tables and the real reads of every module:
// a recitation month of 4 lessons whose last were missed by the student with the teacher present. The
// teacher's end is the whole share, though the student has not paid the next month: the dues say so
// before the release as the release then writes it.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createPayouts,
  createShareReleaseSweep,
  payoutsStoreOver,
} from '../../apps/api/src/modules/payments/index.js';
import type { Transaction } from '../../apps/api/src/platform/db/prisma.repository.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { acts, type One } from './programme-acts.js';
import { type ProgrammeWorld, programmeWorld } from './programme-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
/** Past the window of 72 hours, inside the renewal's days. */
const ENDED_MINUTES_AGO = 80 * 60;
/** The month's whole share. */
const WHOLE = 35_000;

describe.skipIf(!requested)(
  '003:T154: the lessons the student missed at the end of a month',
  () => {
    let world: ProgrammeWorld;
    let act: ReturnType<typeof acts>;
    beforeAll(async () => {
      world = await programmeWorld();
      act = acts(world, () => '');
    });
    afterAll(() => world.close());

    const store = payoutsStoreOver({ decrypt: () => '' });

    /** A month ended 80 hours ago, its last `missed` lessons missed, its renewal open and not paid. */
    async function missedLast(index: number, missed: number) {
      const one = await act.active(index, 'recitation');
      await act.shiftLessons(one.id, -ENDED_MINUTES_AGO);
      const last = await world.database.session.findMany({
        where: { enrollmentId: one.id },
        orderBy: { scheduledEndAt: 'desc' },
        take: missed,
        select: { id: true },
      });
      await world.database.session.updateMany({
        where: { id: { in: last.map(({ id }) => id) } },
        data: { status: 'student_no_show' },
      });
      expect(await world.sweep.renewals.openAtEnd(one.id)).toBe('renewal_opened');
      await world.database.programme.update({
        where: { enrollmentId: one.id },
        data: { state: 'closed', closedAt: new Date() },
      });
      await world.database.enrollment.update({
        where: { id: one.id },
        data: { status: 'completed' },
      });
      return one;
    }

    /** The month's end release, as the administrator's page shows it. */
    async function shown({ id, on }: One) {
      const payouts = createPayouts({
        settings: world.settings,
        idempotency: {} as never,
        store,
        log: { info: () => undefined },
      });
      const { releases } = await world.database.$transaction((tx: Transaction) =>
        payouts.get(tx, '', on.who.userId),
      );
      return releases
        .filter((line) => line.enrollmentId === id && line.part === 'recitation_end')
        .map((line) => [line.state, line.amount_piasters]);
    }

    /** The sweep, over this month's orders alone. */
    const sweep = ({ id }: One) =>
      createShareReleaseSweep({
        transactions: transactionsOver(world.database),
        settings: { read: async (_key, schema) => schema.parse(72) },
        log: { info: () => undefined, warn: () => undefined, error: () => undefined },
        pageSize: 10,
        report: (error) => {
          throw error;
        },
        reads: store.reads,
        ordersAfter: async (tx, after) =>
          after === undefined ? ((await store.reads.shareOrdersOf(tx, [id])).get(id) ?? []) : [],
      }).run();

    it.each([
      ['the last one', 0, 1],
      ['the last two', 1, 2],
      ['every lesson, the assessment included', 2, 5],
    ])('%s missed, the next month not paid: the whole share', async (_, index, missed) => {
      const one = await missedLast(index, missed);
      expect(await shown(one)).toEqual([['due', WHOLE]]);
      await sweep(one);
      const written = await world.database.teacherShareRelease.findMany({
        where: { enrollmentId: one.id, milestone: 'recitation_end' },
        select: { amountPiasters: true },
      });
      expect(written.map(({ amountPiasters }) => Number(amountPiasters))).toEqual([WHOLE]);
      expect(await shown(one)).toEqual([['due', WHOLE]]);
    });
  },
);
