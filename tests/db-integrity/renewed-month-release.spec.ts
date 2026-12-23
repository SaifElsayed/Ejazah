// 003:T149 as amended (SRS DEC-162; the owner, 2026-12-23), from the renewal to the release, over the real
// tables and the real reads of every module: a recitation month of 4 lessons, the fourth missed. The
// student who went on with the same teacher on this track, on any of his packages, whenever he booked,
// and paid no later than 72 hours after the last lesson takes nothing off the teacher's end; the one who did not, who paid
// later, whose renewal waits for its payment, was cancelled before it began or was refunded whole, or
// who moved to the teacher's ijazah track (a subscription with an account of its own), leaves the
// missed lesson with the platform, as before. The dues say so before the release as the release then
// writes it, and nothing paid after a release changes it.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createPayouts,
  createShareReleaseSweep,
  payoutsStoreOver,
} from '../../apps/api/src/modules/payments/index.js';
import type { Transaction } from '../../apps/api/src/platform/db/prisma.repository.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { addHours } from '../../packages/time/src/index.js';
import { acts, EG, key, type One, type ProgrammeTeacher } from './programme-acts.js';
import { type ProgrammeWorld, programmeWorld } from './programme-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
/** Past the window of 72 hours, inside the renewal's days. */
const ENDED_MINUTES_AGO = 80 * 60;
/** Paid then, the renewal is 70 hours after the end: in time. Paid now, it is 80: late. */
const IN_TIME_HOURS_AGO = 10;
/** The month itself was written 40 days ago, well before its last lesson. */
const MONTH_WRITTEN_HOURS_AGO = 40 * 24;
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

  /** A month ended 80 hours ago, its last `missed` lessons missed, and its renewal opened, to be paid. */
  async function missedLast(index: number, missed = 1) {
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
    const renewal = await world.database.enrollment.findFirstOrThrow({
      where: { studentUserId: one.s.userId, id: { not: one.id } },
      select: { id: true },
    });
    return { one, renewal: { ...one, id: renewal.id } };
  }

  /**
   * The gateway's word that the enrollment's offer was paid, come `hoursAgo`. The confirm step's own
   * instant stays now, 80 hours after the end, as of a worker that was away (PR #186 r2 m1).
   */
  async function paidAgo(enrollmentId: string, hoursAgo: number) {
    const { id: paymentId } = await world.database.payment.findFirstOrThrow({
      where: { enrollmentId, kind: 'rest_in_full', status: 'paid' },
      select: { id: true },
    });
    const at = new Date(addHours(new Date(), -hoursAgo));
    await world.database.paymentEvent.create({
      data: {
        paymentId,
        eventType: 'paid',
        providerEventId: key(),
        payloadHash: key(),
        signatureVerifiedAt: at,
        receivedAt: at,
      },
    });
  }

  async function paid(renewal: One, hoursAgo = IN_TIME_HOURS_AGO) {
    await act.pay(renewal, 'in_full')();
    await (
      await act.paidAct(renewal.id)
    )();
    await paidAgo(renewal.id, hoursAgo);
  }

  /** When the month and a later subscription of the pair were written, hours ago. */
  async function writtenAgo(month: One, later: string, hoursAgo: number) {
    for (const [id, hours] of [
      [month.id, MONTH_WRITTEN_HOURS_AGO],
      [later, hoursAgo],
    ] as const) {
      await world.database.enrollment.update({
        where: { id },
        data: { createdAt: new Date(addHours(new Date(), -hours)) },
      });
    }
  }

  /** Another subscription of the student's, assessed and paid in time: its enrollment. */
  async function booked(s: One['s'], on: ProgrammeTeacher, sessionCount: number) {
    const id = await world.assessed(s, on, 'EG');
    await world.as(on.who).programme.offer({
      enrollmentId: id,
      assessmentNotes: 'يحفظ جزء عم',
      durationMinutes: 45,
      sessionCount,
      idempotencyKey: key(),
    });
    await world.as(s, EG).programme.pay({
      enrollmentId: id,
      plan: 'in_full',
      saveCard: false,
      idempotencyKey: key(),
    });
    await world.settle(id);
    await paidAgo(id, IN_TIME_HOURS_AGO);
    return id;
  }

  /** Another package of the teacher's, on `track`, booked on a time of its own. */
  async function another(on: ProgrammeTeacher, track: 'recitation' | 'ijazah_track') {
    const { subjectId } = await world.database.package.findUniqueOrThrow({
      where: { id: on.packageId },
      select: { subjectId: true },
    });
    const { id: packageId } = await world.database.package.create({
      data: {
        teacherUserId: on.who.userId,
        subjectId,
        track,
        isProgramme: true,
        price30UsdCents: 400n,
        price45UsdCents: 500n,
        price60UsdCents: 600n,
        isActive: true,
      },
      select: { id: true },
    });
    return { ...on, packageId, slotId: await act.slot(on, 1) };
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

  // PR #186 r1 m1.
  it('the renewal paid after the 72 hours, the release not yet written: the missed lesson is taken off', async () => {
    const { one, renewal } = await missedLast(2);
    await paid(renewal, 0);
    expect(await shown(one)).toEqual([['due', WHOLE - MISSED, MISSED]]);
    await sweep(one);
    expect(await written(one)).toEqual([WHOLE - MISSED]);
  });

  it('every lesson missed, so no release was written: a renewal paid late releases nothing of it', async () => {
    const { one, renewal } = await missedLast(3, 5);
    await sweep(one);
    await paid(renewal, 0);
    await sweep(one);
    expect(await written(one)).toEqual([]);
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

  // PR #186 r1 f1: the gateway refunded it whole, its subscription not ended.
  it('the renewal paid, then refunded whole: not a month he paid', async () => {
    const { one, renewal } = await missedLast(0);
    await paid(renewal);
    const order = await world.database.payment.findFirstOrThrow({
      where: { enrollmentId: renewal.id, kind: 'rest_in_full' },
      select: { id: true, chargedMinor: true },
    });
    await world.refunded(order.id, Number(order.chargedMinor));
    await sweep(one);
    expect(await written(one)).toEqual([WHOLE - MISSED]);
  });

  // PR #186 r1 M1; the owner, 2026-12-23: the same track, whatever the package.
  it('a month paid on another package of the same teacher: the whole share', async () => {
    const { one } = await missedLast(1);
    await booked(one.s, await another(one.on, 'recitation'), 4);
    expect(await shown(one)).toEqual([['due', WHOLE, 0]]);
    await sweep(one);
    expect(await written(one)).toEqual([WHOLE]);
  });

  // PR #186 r2 M1: booked while the month still ran.
  it('a month booked the day before the last lesson and paid in time after it: the whole share', async () => {
    const { one } = await missedLast(3);
    const later = await booked(one.s, await another(one.on, 'recitation'), 4);
    await writtenAgo(one, later, 104);
    expect(await shown(one)).toEqual([['due', WHOLE, 0]]);
    await sweep(one);
    expect(await written(one)).toEqual([WHOLE]);
  });

  it('another subscription of the pair, over before the month’s last lesson: not one he went on to', async () => {
    const { one } = await missedLast(0);
    const other = await booked(one.s, await another(one.on, 'recitation'), 4);
    await writtenAgo(one, other, 20 * 24);
    await world.database.programme.update({
      where: { enrollmentId: other },
      data: { state: 'closed', closedAt: new Date(addHours(new Date(), -90)) },
    });
    await sweep(one);
    expect(await written(one)).toEqual([WHOLE - MISSED]);
  });

  // PR #186 r2 m1.
  it('the renewal paid in time and not yet confirmed: the release waits, then pays the whole share', async () => {
    const { one, renewal } = await missedLast(1);
    await act.pay(renewal, 'in_full')();
    const {
      steps: [reported, confirmed],
    } = await act.paidAct(renewal.id);
    await reported();
    await paidAgo(renewal.id, IN_TIME_HOURS_AGO);
    await sweep(one);
    expect(await written(one)).toEqual([]);
    await confirmed();
    await sweep(one);
    expect(await written(one)).toEqual([WHOLE]);
  });

  it('the renewal paid late and not yet confirmed: nothing waits for it', async () => {
    const { one, renewal } = await missedLast(2);
    await act.pay(renewal, 'in_full')();
    const {
      steps: [reported],
    } = await act.paidAct(renewal.id);
    await reported();
    await sweep(one);
    expect(await written(one)).toEqual([WHOLE - MISSED]);
  });

  it('the same teacher’s ijazah track is another subscription and does not count', async () => {
    const { one } = await missedLast(2);
    await booked(one.s, await another(one.on, 'ijazah_track'), 40);
    await sweep(one);
    expect(await written(one)).toEqual([WHOLE - MISSED]);
  });

  it('a month paid with another teacher does not count', async () => {
    const { one } = await missedLast(0);
    const other = await world.teacher('male', 'recitation');
    // Another day: the renewal keeps the student's Thursday.
    await booked(one.s, { ...other, slotId: await act.slot(other, 1) }, 4);
    await sweep(one);
    expect(await written(one)).toEqual([WHOLE - MISSED]);
  });
});
