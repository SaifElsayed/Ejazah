// T040 — the expiry sweeps over the real tables, with the steps `worker.ts` binds (R-215, FR-363,
// FR-364, FR-PAYG-6, FR-PAYG-19; ARCHITECTURE §8.1; PR #109's review, M2 and round 2 N1).
//
//   - a paid event committed through the webhook with its enqueue dropped, then the sweep: the order
//     is handed to `confirm-enrollment`, which confirms the enrollment; the same with the student's
//     new checkout, or another student's hold on the slot, in between: confirmed or cancelled with
//     one compensation case, never a paid enrollment left cancelled without one;
//   - an expired hold's enrollment cancelled `payment_failed` when its last order failed and
//     `payment_expired` otherwise, with one `enrollment_events` row each, its created order marked
//     `expired`; one with a `paid` order left awaiting payment, with no row;
//   - not handed off: a paid order recorded within the timeout, and one a case of its enrollment
//     covers (T082: recorded before the case was opened, while it is open, or before it was
//     resolved or dismissed); one recorded after every case was closed is handed on once, the job
//     opening one `duplicate_payment` case that covers it from then on;
//   - T083, T146: a paid `package` order is read whatever its enrollment's status, but never the one
//     that confirmed it; a second one paid on a `confirmed`, `completed` or `terminated_no_show`
//     enrollment is handed on until its `duplicate_payment` case is open (FR-375);
//   - `expire-holds` releases the expired holds that carry no enrollment, and nothing else;
//   - both sweeps run twice as once.
//
// The sweeps are global: they act on every row of the database, so the spec reads only its own
// worlds' rows, and runs `confirm-enrollment` only for its own orders. The files of this project run
// one at a time (`vitest.config.ts`), so no other file's world is mid-test meanwhile.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { confirmEnrollment } from '../../apps/api/src/jobs/confirm-enrollment';
import { runOnceAndTwice } from '../../apps/api/src/jobs/double-run';
import { expireHolds } from '../../apps/api/src/jobs/expire-holds';
import {
  expirePendingPayments,
  pendingPaymentStepsOf,
} from '../../apps/api/src/jobs/expire-pending-payments';
import { releaseExpiredHolds, releaseHolds } from '../../apps/api/src/modules/booking/index';
import { openCompensationCase } from '../../apps/api/src/modules/moderation/index';
import { createNotificationWriter } from '../../apps/api/src/modules/notifications/index';
import { orderStandingsOf } from '../../apps/api/src/modules/payments/index';
import {
  closeDatabase,
  type Database,
  openDatabase,
} from '../../apps/api/src/platform/db/prisma.repository';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures';
import { CAIRO, confirmationWorld, FOUR_THURSDAYS, NOW, THURSDAY_0900 } from './confirmation-world';
import {
  expirySettings,
  farFuture,
  listenWebhook,
  plainOrder,
  plantOrder,
  sweepInstant,
  type Webhook,
} from './expiry-world';

// 005:T016 (rule d): the payment and cancellation pushes' port, which records nothing here.
const NO_PUSH = { record: async () => undefined };

/** 005:T016: the one writer, as `worker.ts` binds it, for the double run's one push. */
let writer: ReturnType<typeof createNotificationWriter>;

let database: Database;
let webhook: Webhook;
/** Every order the sweep handed to `confirm-enrollment`, in order. */
const handedOff: string[] = [];

beforeAll(async () => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  writer = createNotificationWriter({
    database,
    queue: { enqueue: async () => undefined },
    log: { info: () => undefined, warn: () => undefined },
  });
  // The webhook's enqueue dropped: the paid event is committed and nothing is queued.
  webhook = await listenWebhook(database, { enqueue: async () => undefined });
}, 60_000);

afterAll(async () => {
  await webhook?.close();
  if (database !== undefined) await closeDatabase(database);
});

const { person, world, order, enrollmentOf, holdsOf, sessionsOf, eventsOf, casesOf } =
  confirmationWorld(() => database);

const confirmations = {
  enqueue: async (paymentId: string) => {
    handedOff.push(paymentId);
  },
};

/** One run of `expire-pending-payments` at `at`. */
function sweep(at: Date = sweepInstant()): Promise<void> {
  return expirePendingPayments({
    log: { error: () => undefined },
    notices: writer,
    database,
    settings: expirySettings,
    confirmations,
    clock: () => at,
  }).handle({});
}

/** One run of `expire-holds` at `at`. */
function sweepHolds(at: Date = sweepInstant()): Promise<void> {
  return expireHolds({ database, notices: NO_PUSH, clock: () => at }).handle({});
}

/** One run of `confirm-enrollment` for the order. */
function confirmOnce(paymentId: string): Promise<void> {
  return confirmEnrollment({
    database,
    settings: expirySettings,
    notices: NO_PUSH,
    clock: () => NOW,
  }).handle({ paymentId });
}

/** The sweep, then `confirm-enrollment` for the order when the sweep handed it on. */
async function sweepThenConfirm(paymentId: string): Promise<void> {
  handedOff.length = 0;
  await sweep();
  expect(handedOff).toContain(paymentId);
  await confirmEnrollment({
    database,
    settings: expirySettings,
    notices: NO_PUSH,
    clock: () => NOW,
  }).handle({
    paymentId,
  });
}

/** A paid event delivered over the webhook, committed, its enqueue dropped. */
async function paidThroughWebhook(gatewayOrderId: string): Promise<void> {
  expect(await webhook.stand.deliver(webhook.stand.paid(gatewayOrderId))).toBe(200);
}

/** A `slot_unavailable` case opened by moderation on the enrollment, committed. Its id. */
async function openCase(enrollmentId: string): Promise<string> {
  const { caseId } = await database.$transaction((tx) =>
    openCompensationCase(tx, enrollmentId, 'slot_unavailable'),
  );
  return caseId;
}

/**
 * Closes the case as an administrator's decision would (Phase 3 writes `resolved_at` with the
 * status, the note under T082), with its note and its administrator, as ERD §15 rule 46 requires
 * since Phase 3's T001. `earlier` moves its opening and its closing a few minutes back, so
 * an order paid after it is later by more than the millisecond the rule compares at.
 */
async function closeCase(
  caseId: string,
  status: 'resolved' | 'dismissed',
  earlier = false,
): Promise<void> {
  const { id: adminId } = await database.adminUser.create({
    data: {
      email: `probe-${randomUUID()}@example.invalid`,
      passwordHash: 'probe-hash',
      mfaSecretEncrypted: Buffer.from('probe'),
      displayName: 'Probe administrator',
      isActive: true,
    },
    select: { id: true },
  });
  // The database's clock, as the paid event's and the case's own instants.
  await database.$executeRaw`
    UPDATE disputes
       SET status = ${status}::dispute_status,
           resolution = CASE WHEN ${status} = 'resolved'
                             THEN 'compensation_ordered'::dispute_resolution END,
           resolution_notes = 'Probe decision',
           resolved_by_admin_id = ${adminId}::uuid,
           created_at = CASE WHEN ${earlier} THEN now() - interval '3 minutes' ELSE created_at END,
           resolved_at = CASE WHEN ${earlier} THEN now() - interval '2 minutes' ELSE now() END,
           updated_at = now()
     WHERE id = ${caseId}::uuid`;
}
async function honoured(enrollmentId: string): Promise<'confirmed' | 'cancelled with one case'> {
  const { status } = await enrollmentOf(enrollmentId);
  const cases = await casesOf(enrollmentId);
  if (status === 'confirmed' && cases.length === 0) return 'confirmed';
  expect(status).toBe('cancelled');
  expect(cases).toHaveLength(1);
  return 'cancelled with one case';
}

describe('a paid event whose enqueue was dropped, then the sweep (M2, round 2 N1)', () => {
  it('is handed to confirm-enrollment, which confirms the enrollment', async () => {
    const on = await world();
    const { gatewayOrderId, paymentId } = await plantOrder(webhook, order, on.enrollmentId);
    await paidThroughWebhook(gatewayOrderId);
    expect((await enrollmentOf(on.enrollmentId)).status).toBe('pending_payment');

    await sweepThenConfirm(paymentId);

    expect(await honoured(on.enrollmentId)).toBe('confirmed');
    expect(await sessionsOf(on.enrollmentId)).toEqual(FOUR_THURSDAYS);
    expect(
      (await eventsOf(on.enrollmentId)).map(({ kind, paymentId: named }) => [kind, named]),
    ).toEqual([['confirmed', paymentId]]);
  }, 60_000);

  it('with the student’s new checkout in between: one compensation case, the new checkout undisturbed', async () => {
    const on = await world();
    const { gatewayOrderId, paymentId } = await plantOrder(webhook, order, on.enrollmentId);
    await paidThroughWebhook(gatewayOrderId);
    // FR-BOOK-12: the new checkout releases the old hold and holds another slot.
    const { id: elsewhere } = await database.availabilitySlot.create({
      data: {
        teacherUserId: on.teacherId,
        dayOfWeek: 6,
        startTimeLocal: THURSDAY_0900,
        durationMinutes: 60,
        timezone: CAIRO,
        isActive: true,
      },
      select: { id: true },
    });
    const newHold = await database.$transaction(async (tx) => {
      await releaseHolds(tx, [on.holdId], 'checkout_abandoned', {
        at: NOW,
        orders: orderStandingsOf,
      });
      const { id } = await tx.slotHold.create({
        data: {
          slotId: elsewhere,
          packageId: on.packageId,
          sessionCount: 4,
          studentUserId: on.studentId,
          expiresAt: farFuture(),
        },
        select: { id: true },
      });
      return id;
    });
    // The paid order keeps its enrollment awaiting payment (FR-363 as amended).
    expect((await enrollmentOf(on.enrollmentId)).status).toBe('pending_payment');

    await sweepThenConfirm(paymentId);

    expect(await honoured(on.enrollmentId)).toBe('cancelled with one case');
    expect(await enrollmentOf(on.enrollmentId)).toMatchObject({
      cancellationReason: 'slot_unavailable',
    });
    const kept = await database.slotHold.findUniqueOrThrow({ where: { id: newHold } });
    expect(kept.releasedAt).toBeNull();
  }, 60_000);

  it('with another student’s hold on the slot in between: one compensation case', async () => {
    const on = await world({ enrollment: { status: 'pending_payment', hold: 'expired' } });
    const { gatewayOrderId, paymentId } = await plantOrder(webhook, order, on.enrollmentId);
    await paidThroughWebhook(gatewayOrderId);
    // FR-351: another student's placement releases the expired hold on the slot, then holds it.
    const other = await person('female');
    await database.$transaction(async (tx) => {
      await releaseExpiredHolds(
        tx,
        { slotId: on.slotId },
        { at: NOW, orders: orderStandingsOf, notices: NO_PUSH },
      );
      await tx.slotHold.create({
        data: {
          slotId: on.slotId,
          packageId: on.packageId,
          sessionCount: 4,
          studentUserId: other,
          expiresAt: farFuture(),
        },
      });
    });
    expect((await enrollmentOf(on.enrollmentId)).status).toBe('pending_payment');

    await sweepThenConfirm(paymentId);

    expect(await honoured(on.enrollmentId)).toBe('cancelled with one case');
    expect((await casesOf(on.enrollmentId)).map(({ reason }) => reason)).toEqual([
      'slot_unavailable',
    ]);
  }, 60_000);

  it('cancelled by the student’s new checkout before it was paid: confirmed by the late branch', async () => {
    const on = await world();
    const { gatewayOrderId, paymentId } = await plantOrder(webhook, order, on.enrollmentId);
    await database.$transaction((tx) =>
      releaseHolds(tx, [on.holdId], 'checkout_abandoned', { at: NOW, orders: orderStandingsOf }),
    );
    expect(await enrollmentOf(on.enrollmentId)).toMatchObject({
      status: 'cancelled',
      cancellationReason: 'checkout_abandoned',
    });
    await paidThroughWebhook(gatewayOrderId);

    await sweepThenConfirm(paymentId);

    expect(await honoured(on.enrollmentId)).toBe('confirmed');
    expect(await sessionsOf(on.enrollmentId)).toEqual(FOUR_THURSDAYS);
  }, 60_000);
});

describe('expire-pending-payments releases expired holds (FR-363, FR-364, FR-PAYG-6)', () => {
  it('cancels payment_failed when the last order failed, with one cancelled row', async () => {
    const on = await world();
    await plainOrder(database, on.enrollmentId, 'created');
    await plainOrder(database, on.enrollmentId, 'failed');
    const at = sweepInstant();
    await sweep(at);
    expect(await enrollmentOf(on.enrollmentId)).toEqual({
      status: 'cancelled',
      cancellationReason: 'payment_failed',
      confirmedAt: null,
    });
    expect(await holdsOf(on.enrollmentId)).toEqual([{ id: on.holdId, releasedAt: at }]);
    expect(await eventsOf(on.enrollmentId)).toEqual([
      { kind: 'cancelled', cancellationReason: 'payment_failed', paymentId: null, occurredAt: at },
    ]);
  });

  it('cancels payment_expired otherwise, with one cancelled row, and marks the created order expired', async () => {
    const on = await world();
    const failed = await plainOrder(database, on.enrollmentId, 'failed');
    const created = await plainOrder(database, on.enrollmentId, 'created');
    const at = sweepInstant();
    await sweep(at);
    expect(await enrollmentOf(on.enrollmentId)).toMatchObject({
      status: 'cancelled',
      cancellationReason: 'payment_expired',
    });
    expect(await eventsOf(on.enrollmentId)).toEqual([
      { kind: 'cancelled', cancellationReason: 'payment_expired', paymentId: null, occurredAt: at },
    ]);
    const orders = await database.payment.findMany({
      where: { enrollmentId: on.enrollmentId },
      orderBy: { id: 'asc' },
      select: { id: true, status: true, checkoutUrlEncrypted: true },
    });
    expect(orders).toEqual([
      { id: failed, status: 'failed', checkoutUrlEncrypted: null },
      { id: created, status: 'expired', checkoutUrlEncrypted: null },
    ]);
  });

  it('cancels payment_expired an enrollment with no order', async () => {
    const on = await world();
    await sweep();
    expect(await enrollmentOf(on.enrollmentId)).toMatchObject({
      status: 'cancelled',
      cancellationReason: 'payment_expired',
    });
    expect(await eventsOf(on.enrollmentId)).toHaveLength(1);
  });

  it('keeps an enrollment with a paid order awaiting payment, with no row, and hands its order on', async () => {
    const on = await world();
    const paid = await order(on.enrollmentId);
    const at = sweepInstant();
    handedOff.length = 0;
    await sweep(at);
    expect((await enrollmentOf(on.enrollmentId)).status).toBe('pending_payment');
    expect(await holdsOf(on.enrollmentId)).toEqual([{ id: on.holdId, releasedAt: at }]);
    expect(await eventsOf(on.enrollmentId)).toEqual([]);
    expect(handedOff).toContain(paid);
  });

  it('leaves a hold that has not expired, and its order', async () => {
    const on = await world();
    await database.slotHold.update({ where: { id: on.holdId }, data: { expiresAt: farFuture() } });
    const created = await plainOrder(database, on.enrollmentId, 'created', farFuture());
    await sweep();
    expect((await enrollmentOf(on.enrollmentId)).status).toBe('pending_payment');
    expect(await holdsOf(on.enrollmentId)).toEqual([{ id: on.holdId, releasedAt: null }]);
    const { status } = await database.payment.findUniqueOrThrow({ where: { id: created } });
    expect(status).toBe('created');
  });
});

describe('expire-pending-payments hands on only what awaits confirmation', () => {
  it('not a paid order recorded within the timeout', async () => {
    const on = await world();
    const paid = await order(on.enrollmentId);
    handedOff.length = 0;
    await sweep(new Date());
    expect(handedOff).not.toContain(paid);
  });

  it('not a paid order whose enrollment has a compensation case', async () => {
    const on = await world({ enrollment: { status: 'cancelled', reason: 'payment_expired' } });
    const paid = await order(on.enrollmentId);
    await database.$transaction((tx) =>
      openCompensationCase(tx, on.enrollmentId, 'slot_unavailable'),
    );
    handedOff.length = 0;
    await sweep();
    expect(handedOff).not.toContain(paid);
  });

  it('not a paid order recorded while its enrollment’s case is open (T082)', async () => {
    const on = await world({ enrollment: { status: 'cancelled', reason: 'payment_expired' } });
    await openCase(on.enrollmentId);
    const paid = await order(on.enrollmentId);
    handedOff.length = 0;
    await sweep();
    expect(handedOff).not.toContain(paid);
  });

  it.each(['resolved', 'dismissed'] as const)(
    'not a paid order recorded before its enrollment’s case was %s (T082)',
    async (status) => {
      const on = await world({ enrollment: { status: 'cancelled', reason: 'payment_expired' } });
      const caseId = await openCase(on.enrollmentId);
      const paid = await order(on.enrollmentId);
      await closeCase(caseId, status);
      handedOff.length = 0;
      await sweep();
      expect(handedOff).not.toContain(paid);
    },
  );

  it('a paid order recorded after its enrollment’s case was closed, its enqueue lost: handed on once, one duplicate_payment case (T082)', async () => {
    const on = await world({ enrollment: { status: 'cancelled', reason: 'payment_expired' } });
    await closeCase(await openCase(on.enrollmentId), 'resolved', true);
    const paid = await order(on.enrollmentId);
    await sweepThenConfirm(paid);
    expect(await enrollmentOf(on.enrollmentId)).toMatchObject({
      status: 'cancelled',
      cancellationReason: 'payment_expired',
    });
    expect((await casesOf(on.enrollmentId)).map(({ reason, status }) => [reason, status])).toEqual([
      ['slot_unavailable', 'resolved'],
      ['duplicate_payment', 'open'],
    ]);
    // The case the job opened covers the order: the next run hands it on no more.
    handedOff.length = 0;
    await sweep();
    expect(handedOff).not.toContain(paid);
  });

  it('not a paid order whose enrollment is confirmed', async () => {
    const on = await world();
    const paid = await order(on.enrollmentId);
    await confirmEnrollment({
      database,
      settings: expirySettings,
      notices: NO_PUSH,
      clock: () => NOW,
    }).handle({
      paymentId: paid,
    });
    handedOff.length = 0;
    await sweep();
    expect(handedOff).not.toContain(paid);
  });
});

// T083 (the owner's decision of 2026-12-08, (a)): the hand-off's read, seen at the step itself, so an
// order not read is told apart from one read and then not handed on.
describe('expire-pending-payments reads only the paid orders that may still be confirmed (T083, T146)', () => {
  /** The paid orders one run reads, a page of `pageSize` at a time, and how many pages it took. */
  async function readBySweep(pageSize?: number): Promise<{ ids: string[]; pages: number }> {
    const steps = pendingPaymentStepsOf(writer);
    const ids: string[] = [];
    let pages = 0;
    await expirePendingPayments({
      log: { error: () => undefined },
      notices: writer,
      database,
      settings: expirySettings,
      confirmations,
      clock: sweepInstant,
      ...(pageSize === undefined ? {} : { pageSize }),
      steps: {
        ...steps,
        paidOrders: async (...args) => {
          const page = await steps.paidOrders(...args);
          ids.push(...page.map(({ paymentId }) => paymentId));
          pages += 1;
          return page;
        },
      },
    }).handle({});
    return { ids, pages };
  }

  it.each(['confirmed', 'completed', 'terminated_no_show'] as const)(
    'not the paid order that confirmed an enrollment now %s',
    async (status) => {
      const on = await world();
      const paid = await order(on.enrollmentId);
      await confirmOnce(paid);
      await database.enrollment.update({ where: { id: on.enrollmentId }, data: { status } });
      expect((await readBySweep()).ids).not.toContain(paid);
    },
  );

  // T146: an order confirmed is never handed on again, its enrollment ended by a party's since.
  it('not the paid order that confirmed an enrollment cancelled since', async () => {
    const on = await world();
    const paid = await order(on.enrollmentId);
    await confirmOnce(paid);
    await database.enrollment.update({
      where: { id: on.enrollmentId },
      data: { status: 'cancelled', cancellationReason: 'teacher_suspended' },
    });
    expect((await readBySweep()).ids).not.toContain(paid);
  });

  // T146 (night review M3, E5; FR-375): paid twice, the second paid event's enqueue lost.
  it.each(['confirmed', 'completed', 'terminated_no_show'] as const)(
    'a second paid order whose enrollment is %s: handed on until its one duplicate_payment case is open',
    async (status) => {
      const on = await world();
      const first = await plantOrder(webhook, order, on.enrollmentId);
      await paidThroughWebhook(first.gatewayOrderId);
      await confirmOnce(first.paymentId);
      if (status !== 'confirmed') {
        await database.session.updateMany({
          where: { enrollmentId: on.enrollmentId },
          data: { status: 'done' },
        });
        await database.enrollment.update({ where: { id: on.enrollmentId }, data: { status } });
      }
      const second = await plantOrder(webhook, order, on.enrollmentId);
      await paidThroughWebhook(second.gatewayOrderId);

      await sweepThenConfirm(second.paymentId);

      expect(handedOff).not.toContain(first.paymentId);
      expect((await casesOf(on.enrollmentId)).map(({ reason }) => reason)).toEqual([
        'duplicate_payment',
      ]);
      expect((await enrollmentOf(on.enrollmentId)).status).toBe(status);
      handedOff.length = 0;
      await sweep();
      expect(handedOff).not.toContain(second.paymentId);
    },
    60_000,
  );

  it.each([
    ['pending_payment', { status: 'pending_payment', hold: 'released' }],
    ['cancelled', { status: 'cancelled', reason: 'payment_expired' }],
  ] as const)('a paid order whose enrollment is %s, read and handed on', async (_, enrollment) => {
    const on = await world({ enrollment });
    const paid = await order(on.enrollmentId);
    handedOff.length = 0;
    expect((await readBySweep()).ids).toContain(paid);
    expect(handedOff).toContain(paid);
  });

  it('every such order across the pages, each once, in id order', async () => {
    const due: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const on = await world({ enrollment: { status: 'cancelled', reason: 'payment_expired' } });
      due.push(await order(on.enrollmentId));
    }
    const { ids, pages } = await readBySweep(100);
    expect(ids).toEqual([...new Set(ids)].sort());
    expect(ids).toEqual(expect.arrayContaining(due));
    expect(pages).toBe(Math.floor(ids.length / 100) + 1);
  });
});

describe('expire-holds (FR-364, ADR 0010 D7)', () => {
  /** A hold that carries no enrollment: a student in checkout who never pressed Pay. */
  async function checkoutHold(
    { teacherId, packageId }: { readonly teacherId: string; readonly packageId: string },
    expiresAt: Date,
  ): Promise<string> {
    const { id: slotId } = await database.availabilitySlot.create({
      data: {
        teacherUserId: teacherId,
        dayOfWeek: 2,
        startTimeLocal: THURSDAY_0900,
        durationMinutes: 60,
        timezone: CAIRO,
        isActive: true,
      },
      select: { id: true },
    });
    const { id } = await database.slotHold.create({
      data: {
        slotId,
        packageId,
        sessionCount: 4,
        studentUserId: await person('female'),
        expiresAt,
      },
      select: { id: true },
    });
    return id;
  }

  const releasedAt = async (id: string) =>
    (await database.slotHold.findUniqueOrThrow({ where: { id } })).releasedAt;

  it('releases the expired holds that carry no enrollment, and leaves the running ones and the linked ones', async () => {
    const on = await world();
    const expired = await checkoutHold(on, NOW);
    const running = await checkoutHold(on, farFuture());
    const at = sweepInstant();
    await sweepHolds(at);
    expect(await releasedAt(expired)).toEqual(at);
    expect(await releasedAt(running)).toBeNull();
    expect(await holdsOf(on.enrollmentId)).toEqual([{ id: on.holdId, releasedAt: null }]);
    expect((await enrollmentOf(on.enrollmentId)).status).toBe('pending_payment');
  });

  it('runs twice as once (R-API-14)', async () => {
    const at = sweepInstant();
    const { once, twice } = await runOnceAndTwice({
      world: async () => {
        const on = await world();
        return {
          expired: await checkoutHold(on, NOW),
          running: await checkoutHold(on, farFuture()),
        };
      },
      run: () => sweepHolds(at),
      observe: async ({ expired, running }) => ({
        expired: (await releasedAt(expired)) !== null,
        running: await releasedAt(running),
      }),
    });
    expect(once).toEqual({ expired: true, running: null });
    expect(twice).toEqual(once);
  });
});

describe('expire-pending-payments runs twice as once (R-API-14)', () => {
  it('one cancellation, one row, the order expired once, the paid order handed on once', async () => {
    const at = sweepInstant();
    const { once, twice } = await runOnceAndTwice({
      world: async () => {
        const failing = await world();
        await plainOrder(database, failing.enrollmentId, 'created');
        const paying = await world();
        return { failing, paying, paid: await order(paying.enrollmentId) };
      },
      run: async () => {
        await sweep(at);
      },
      observe: async ({ failing, paying, paid }) => {
        const queued = new Set(handedOff.splice(0)).has(paid);
        return {
          failing: await enrollmentOf(failing.enrollmentId),
          failingEvents: (await eventsOf(failing.enrollmentId)).map(
            ({ kind, cancellationReason }) => [kind, cancellationReason],
          ),
          orders: (
            await database.payment.findMany({
              where: { enrollmentId: failing.enrollmentId },
              select: { status: true },
            })
          ).map(({ status }) => status),
          paying: await enrollmentOf(paying.enrollmentId),
          payingEvents: await eventsOf(paying.enrollmentId),
          queued,
          // 005:T016: one push, the expired payment's.
          pushes: (
            await database.notification.findMany({
              where: { userId: { in: [failing.studentId, paying.studentId] } },
              select: { type: true },
            })
          ).map(({ type }) => type),
        };
      },
    });
    expect(once).toMatchObject({
      failing: { status: 'cancelled', cancellationReason: 'payment_expired' },
      failingEvents: [['cancelled', 'payment_expired']],
      orders: ['expired'],
      paying: { status: 'pending_payment' },
      payingEvents: [],
      queued: true,
      pushes: ['payment_expired'],
    });
    expect(twice).toEqual(once);
  });
});

// T064 of specs/004-sessions (FR-493; research R-326; the note under T064 on the covering rule's
// tests, after the note under T004, PR #127's review, round 1, Minor 1): a manual case, open or
// closed, covers no paid order, so the sweep hands an unconfirmed one on and the job confirms it.
describe('expire-pending-payments with a manual case (T064, R-326)', () => {
  it.each(
    (['admin_opened_for_student', 'admin_opened_for_teacher'] as const).flatMap((reason) =>
      (['open', 'closed'] as const).map((state) => [reason, state] as const),
    ),
  )(
    'with a %s case %s, hands the unconfirmed paid order on; confirmed, no duplicate_payment case',
    async (reason, state) => {
      const on = await world({ enrollment: { status: 'cancelled', reason: 'payment_expired' } });
      const { caseId } = await database.$transaction((tx) =>
        openCompensationCase(tx, on.enrollmentId, reason),
      );
      if (state === 'closed') await closeCase(caseId, 'dismissed', true);
      const paid = await order(on.enrollmentId);
      await sweepThenConfirm(paid);
      expect(await enrollmentOf(on.enrollmentId)).toMatchObject({
        status: 'confirmed',
        cancellationReason: null,
      });
      expect((await casesOf(on.enrollmentId)).map(({ reason: of }) => of)).toEqual([reason]);
    },
  );
});
