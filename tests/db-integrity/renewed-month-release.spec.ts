// 003:T149 as amended (SRS DEC-162; the owner, 2026-12-23), from the renewal to the release, over the real
// tables and the real reads of every module: a recitation month of 4 lessons, the fourth missed. The
// student who renewed with the same teacher and paid takes nothing off the teacher's end; the one who
// did not, or whose renewal waits for its payment or was cancelled before it began, leaves the missed
// lesson with the platform, as before. The dues say so before the release as the release then writes
// it, and nothing paid after a release changes it.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createPayouts,
  createShareReleaseSweep,
  payoutsStoreOver,
} from '../../apps/api/src/modules/payments/index.js';
import type { Transaction } from '../../apps/api/src/platform/db/prisma.repository.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { acts, EG, key, type One } from './programme-acts.js';
import { type ProgrammeWorld, programmeWorld } from './programme-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
/** Past the window of 72 hours, inside the renewal's days. */
const ENDED_MINUTES_AGO = 80 * 60;
/** The month's whole share, and the missed fourth lesson's part of it. */
const WHOLE = 35_000;
const MISSED = 7_439;

describe.skipIf(!requested)('003:T149: the absences at the end of a month renewed', () => {
  let world: ProgrammeWorld;
  let act: ReturnType<typeof acts>;
  beforeAll(async () => {
    world = await programmeWorld();
    act = acts(world, () => '');
  });
  afterAll(() => world.close());

  const store = payoutsStoreOver({ decrypt: () => '' });

  /** A month ended 80 hours ago, its fourth lesson missed, and its renewal opened, to be paid. */
  async function missedLast(index: number) {
    const one = await act.active(index, 'recitation');
    await act.shiftLessons(one.id, -ENDED_MINUTES_AGO);
    const last = await world.database.session.findFirstOrThrow({
      where: { enrollmentId: one.id },
      orderBy: { scheduledEndAt: 'desc' },
      select: { id: true },
    });
    await world.database.session.update({
      where: { id: last.id },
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
    const renewal = await world.database.enrollment.findFirstOrThrow({
      where: { studentUserId: one.s.userId, id: { not: one.id } },
      select: { id: true },
    });
    return { one, renewal: { ...one, id: renewal.id } };
  }

  async function paid(renewal: One) {
    await act.pay(renewal, 'in_full')();
    await (
      await act.paidAct(renewal.id)
    )();
  }

  /** The end releases of the month, as the administrator's page shows them. */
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
      .map((line) => [line.state, line.amount_piasters, line.absences_piasters ?? 0]);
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

  const written = async ({ id }: One) =>
    (
      await world.database.teacherShareRelease.findMany({
        where: { enrollmentId: id, milestone: 'recitation_end' },
        select: { amountPiasters: true },
      })
    ).map(({ amountPiasters }) => Number(amountPiasters));

  it('the renewal waiting for its payment: the missed lesson is taken off, and said', async () => {
    const { one } = await missedLast(0);
    expect(await shown(one)).toEqual([['due', WHOLE - MISSED, MISSED]]);
    await sweep(one);
    expect(await written(one)).toEqual([WHOLE - MISSED]);
  });

  it('the renewal paid before the release: the whole share, shown and then written', async () => {
    const { one, renewal } = await missedLast(1);
    await paid(renewal);
    expect(await shown(one)).toEqual([['due', WHOLE, 0]]);
    await sweep(one);
    expect(await written(one)).toEqual([WHOLE]);
    expect(await shown(one)).toEqual([['due', WHOLE, 0]]);
  });

  it('the renewal paid after the release: what was released stays, with its reason', async () => {
    const { one, renewal } = await missedLast(2);
    await sweep(one);
    await paid(renewal);
    await sweep(one);
    expect(await written(one)).toEqual([WHOLE - MISSED]);
    expect(await shown(one)).toEqual([['due', WHOLE - MISSED, MISSED]]);
  });

  it('the renewal paid, then cancelled before its first lesson: not a month he went on to', async () => {
    const { one, renewal } = await missedLast(3);
    await paid(renewal);
    await world.database.programme.update({
      where: { enrollmentId: renewal.id },
      data: { state: 'closed', closedAt: new Date() },
    });
    await world.database.enrollment.update({
      where: { id: renewal.id },
      data: { status: 'cancelled', cancellationReason: 'admin' },
    });
    await sweep(one);
    expect(await written(one)).toEqual([WHOLE - MISSED]);
  });

  it('a month paid with another teacher does not count', async () => {
    const { one } = await missedLast(0);
    const other = await world.teacher('male', 'recitation');
    // Another day: the renewal keeps the student's Thursday.
    const slotId = await act.slot(other, 1);
    const id = await world.assessed(one.s, { ...other, slotId }, 'EG');
    await world.as(other.who).programme.offer({
      enrollmentId: id,
      assessmentNotes: 'يحفظ جزء عم',
      durationMinutes: 45,
      sessionCount: 4,
      idempotencyKey: key(),
    });
    await world.as(one.s, EG).programme.pay({
      enrollmentId: id,
      plan: 'in_full',
      saveCard: false,
      idempotencyKey: key(),
    });
    await world.settle(id);
    await sweep(one);
    expect(await written(one)).toEqual([WHOLE - MISSED]);
  });
});
