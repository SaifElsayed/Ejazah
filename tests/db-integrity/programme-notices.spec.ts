// 005:T054 of specs/005-certification/tasks.md (SRS DEC-201; FR-619), over `programme-world.ts`: the
// pushes of a weekly-time request and of an opened renewal, by the notifications' one writer.
//   - a swap in the running month and the next month's add, swap and return, sent by either party, each
//     write one `time_request_received` row for the other party, its payload the enrollment's id alone,
//     queued once after the commit; the same key again, a refused send and a rollback write none;
//   - the student's own removal, and the answers, write none;
//   - a renewal opened by the sweep and by the teacher's late turn-on writes one `renewal_opened` row for
//     the student, naming the NEW enrollment; a second run, the same key again, one not opened and a
//     rollback write none.
// Each case is a teacher and a student of its own. The requests are sent through `createTimeRequests` as
// `booking-slots.service.ts` builds it, with the writer.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createRenewals,
  createTimeRequests,
  type TimeRequestServices,
  withOutcomeNotices,
} from '../../apps/api/src/modules/booking/index.js';
import type { Transaction } from '../../apps/api/src/platform/db/prisma.repository.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import { RequestLive, unboundBus } from '../../apps/api/src/platform/live/live-publisher.js';
import { acts, key, type One } from './programme-acts.js';
import { programmeWorld } from './programme-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
const SILENT = { info: () => undefined, warn: () => undefined };
const DAY_MINUTES = 24 * 60;
const KINDS = ['time_request_received', 'renewal_opened'] as const;

let world: Awaited<ReturnType<typeof programmeWorld>>;
let act: ReturnType<typeof acts>;

beforeAll(async () => {
  if (!requested) return;
  world = await programmeWorld();
  act = acts(world, () => '');
}, 60_000);
afterAll(async () => {
  if (requested) await world.close();
}, 60_000);

type Writer = typeof world.writer;
const BOOM = 'rolled back';
/** The writer, its transaction failing once the row is written. */
const failing = (): Pick<Writer, 'record'> => ({
  record: async (tx, notice) => {
    await world.writer.record(tx, notice);
    throw new Error(BOOM);
  },
});

const requestsBy = (notices: Pick<Writer, 'record'>): TimeRequestServices =>
  createTimeRequests({
    idempotency: new IdempotencyService<Transaction>({
      store: new IdempotencyRepository(world.database),
      settings: world.settings,
    }),
    transactions: transactionsOver(world.database),
    settings: world.settings,
    log: SILENT,
    notices,
  });

/** A call as the user surface makes it: its list sent once it resolved, dropped when it threw. */
async function asked<T>(
  call: (requests: TimeRequestServices, live: RequestLive) => Promise<T>,
  notices: Pick<Writer, 'record'> = world.writer,
): Promise<T> {
  const live = new RequestLive(unboundBus, SILENT);
  try {
    const answer = await call(requestsBy(notices), live);
    live.flush();
    return answer;
  } catch (error: unknown) {
    live.drop();
    throw error;
  }
}

/** The two kinds' rows of one person, oldest first; each is asserted queued exactly once. */
async function told(userId: string) {
  const rows = await world.database.notification.findMany({
    where: { userId, type: { in: [...KINDS] } },
    orderBy: { id: 'asc' },
    select: { id: true, type: true, payload: true },
  });
  for (const { id } of rows) expect(world.pushed.filter((one) => one === id)).toHaveLength(1);
  return rows.map(({ type, payload }) => ({ type, payload }));
}
const row = (type: (typeof KINDS)[number], enrollmentId: string) => ({
  type,
  payload: { enrollment_id: enrollmentId },
});

/** A paid month whose last lesson is four days away: its next month's section is open. */
async function sectionOpen(index: number): Promise<One> {
  const one = await act.active(index, 'recitation');
  await act.shiftLessons(one.id, 4 * DAY_MINUTES);
  return one;
}
/** A paid month whose last lesson has just ended: its renewal is due. */
async function monthOver(index: number): Promise<One> {
  const one = await act.active(index, 'recitation');
  await act.shiftLessons(one.id, -5);
  return one;
}

describe.skipIf(!requested)('005:T054 time_request_received', () => {
  it('a swap in the running month, by either party: the other is told once; a replay, a refusal and an answer tell nobody', async () => {
    const one = await act.active(0, 'recitation');
    const [tuesday, monday] = [await act.slot(one.on, 2), await act.slot(one.on, 1)];
    const input = {
      enrollmentId: one.id,
      replacedSlotId: one.on.slotId,
      proposedSlotId: tuesday,
      idempotencyKey: key(),
    };
    const { request } = await asked((requests, live) => requests.send(one.s.userId, input, live));
    expect(await told(one.on.who.userId)).toEqual([row('time_request_received', one.id)]);
    expect(await told(one.s.userId)).toEqual([]);

    // The same key again, then a second request while one is open.
    await asked((requests, live) => requests.send(one.s.userId, input, live));
    await expect(
      asked((requests, live) =>
        requests.send(one.on.who.userId, { ...input, idempotencyKey: key() }, live),
      ),
    ).rejects.toThrow();
    await asked((requests, live) =>
      requests.withdraw(one.s.userId, { requestId: request.id, idempotencyKey: key() }, live),
    );
    expect(await told(one.on.who.userId)).toHaveLength(1);
    expect(await told(one.s.userId)).toEqual([]);

    // The teacher's own: the student is told; his acceptance tells nobody.
    const sent = await asked((requests, live) =>
      requests.send(
        one.on.who.userId,
        { ...input, proposedSlotId: monday, idempotencyKey: key() },
        live,
      ),
    );
    await asked((requests, live) =>
      requests.accept(one.s.userId, { requestId: sent.request.id, idempotencyKey: key() }, live),
    );
    expect(await told(one.s.userId)).toEqual([row('time_request_received', one.id)]);
    expect(await told(one.on.who.userId)).toHaveLength(1);
  });

  it('the next month’s swap, its return and an add: the other party each time; the student’s own removal tells nobody', async () => {
    const one = await sectionOpen(1);
    const [tuesday, monday] = [await act.slot(one.on, 2), await act.slot(one.on, 1)];
    const enrollmentId = one.id;
    const [student, teacher] = [one.s.userId, one.on.who.userId];
    const accepted = async (by: string, requestId: string) =>
      asked((requests, live) => requests.accept(by, { requestId, idempotencyKey: key() }, live));

    const swap = await asked((requests, live) =>
      requests.sendNext(
        teacher,
        {
          enrollmentId,
          kind: 'next_swap',
          replacedSlotId: one.on.slotId,
          proposedSlotId: tuesday,
          idempotencyKey: key(),
        },
        live,
      ),
    );
    expect(await told(student)).toEqual([row('time_request_received', enrollmentId)]);
    expect(await told(teacher)).toEqual([]);
    await accepted(student, swap.request.id);

    // The student asks for the old time back: the teacher answers it.
    const back = await asked((requests, live) =>
      requests.sendNext(
        student,
        {
          enrollmentId,
          kind: 'next_return',
          returnsRequestId: swap.request.id,
          proposedSlotId: one.on.slotId,
          idempotencyKey: key(),
        },
        live,
      ),
    );
    expect(await told(teacher)).toEqual([row('time_request_received', enrollmentId)]);
    await accepted(teacher, back.request.id);

    const add = await asked((requests, live) =>
      requests.sendNext(
        student,
        { enrollmentId, kind: 'next_add', proposedSlotId: monday, idempotencyKey: key() },
        live,
      ),
    );
    expect(await told(teacher)).toHaveLength(2);
    await accepted(teacher, add.request.id);

    // Giving the added time up again needs no answer.
    const { times } = await requestsBy(world.writer).nextLeaving(student, {
      enrollmentId,
      leavingSlotIds: [monday],
      idempotencyKey: key(),
    });
    expect(times.map(({ slotId }) => slotId)).not.toContain(monday);
    expect(await told(teacher)).toHaveLength(2);
    expect(await told(student)).toHaveLength(1);
  });

  it('a request rolled back leaves no request, no row and no push', async () => {
    const one = await act.active(2, 'recitation');
    const tuesday = await act.slot(one.on, 2);
    const before = world.pushed.length;
    await expect(
      asked(
        (requests, live) =>
          requests.send(
            one.s.userId,
            {
              enrollmentId: one.id,
              replacedSlotId: one.on.slotId,
              proposedSlotId: tuesday,
              idempotencyKey: key(),
            },
            live,
          ),
        failing(),
      ),
    ).rejects.toThrow(BOOM);
    expect(await told(one.on.who.userId)).toEqual([]);
    expect(world.pushed).toHaveLength(before);
    expect(
      await world.database.enrollmentTimeRequest.count({ where: { enrollmentId: one.id } }),
    ).toBe(0);
  });
});

describe.skipIf(!requested)('005:T054: the request through the user surface', () => {
  it('the student’s swap by the real procedure tells the teacher once; a replay tells nobody', async () => {
    const one = await act.active(3, 'recitation');
    const input = {
      enrollmentId: one.id,
      replacedSlotId: one.on.slotId,
      proposedSlotId: await act.slot(one.on, 2),
      idempotencyKey: key(),
    };
    await world.as(one.s).programme.timeRequests.send(input);
    await world.as(one.s).programme.timeRequests.send(input);
    expect(await told(one.on.who.userId)).toEqual([row('time_request_received', one.id)]);
    expect(await told(one.s.userId)).toEqual([]);
  });
});

describe.skipIf(!requested)('005:T054 renewal_opened', () => {
  const renewalOf = async (one: One) =>
    (
      await world.database.enrollment.findFirstOrThrow({
        where: { studentUserId: one.s.userId, id: { not: one.id } },
        select: { id: true },
      })
    ).id;
  const sweep = (one: One) => world.sweep.renewals.openAtEnd(one.id);
  const turn = (one: One, on: boolean, idempotencyKey = key()) =>
    world
      .as(one.on.who)
      .programme.setRenewal({ enrollmentId: one.id, on, idempotencyKey } as never);

  it('the sweep’s: the student once, naming the new enrollment; a second run tells nobody', async () => {
    const one = await monthOver(0);
    expect(await sweep(one)).toBe('renewal_opened');
    expect(await told(one.s.userId)).toEqual([row('renewal_opened', await renewalOf(one))]);
    expect(await sweep(one)).toBe('already_renewed');
    expect(await told(one.s.userId)).toHaveLength(1);
    expect(await told(one.on.who.userId)).toEqual([]);
  });

  it('one not opened tells nobody; the late turn-on tells the student once, the same key again nobody', async () => {
    const one = await monthOver(1);
    await turn(one, false);
    expect(await sweep(one)).toBe('switch_off');
    expect(await told(one.s.userId)).toEqual([]);

    const once = key();
    await turn(one, true, once);
    await turn(one, true, once);
    expect(await told(one.s.userId)).toEqual([row('renewal_opened', await renewalOf(one))]);
    expect(await told(one.on.who.userId)).toEqual([]);
  });

  it('a renewal rolled back leaves no enrollment, no row and no push', async () => {
    const one = await monthOver(2);
    const before = world.pushed.length;
    const renewals = createRenewals({
      settings: world.settings,
      payee: { unverifiedInLiveMode: async () => false },
      notices: failing(),
    });
    await expect(
      withOutcomeNotices(
        (work) => transactionsOver(world.database).run(work),
        (tx) => renewals.openAtEnd(tx, one.id),
      ),
    ).rejects.toThrow(BOOM);
    expect(await told(one.s.userId)).toEqual([]);
    expect(world.pushed).toHaveLength(before);
    expect(await world.database.enrollment.count({ where: { studentUserId: one.s.userId } })).toBe(
      1,
    );
  });
});
