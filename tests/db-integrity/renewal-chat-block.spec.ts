// 004:T099 (batch A1; the owner's decision 21; FR-518), over `programme-seams-world.ts`: the blocks
// standing on a month's chat when its renewal opens stand on the renewed month's, at the sweep's
// opening and at the teacher's late turn-on; a lift there opens it.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import { createChatServices } from '../../apps/api/src/modules/chat/index.js';
import type { Transaction } from '../../apps/api/src/platform/db/prisma.repository.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import { acts, key, type One } from './programme-acts.js';
import { seedWorld } from './programme-seams-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
const log = createLogger({ level: 'silent' } as never);
let world: Awaited<ReturnType<typeof seedWorld>>;
let act: ReturnType<typeof acts>;
let chat: ReturnType<typeof createChatServices>;

beforeAll(async () => {
  if (!requested) return;
  world = await seedWorld();
  const admin = await world.administrator();
  act = acts(world as never, () => admin);
  const transactions = transactionsOver(world.database);
  chat = createChatServices({
    transactions,
    idempotency: {
      run: <T>(_keyed: unknown, effect: (tx: Transaction) => Promise<T>) =>
        transactions.run(effect),
    },
    settings: world.settings,
    enrollments: createEnrollmentSide({ settings: world.settings }),
    storage: { temporaryLink: async () => 'https://files.invalid/x' },
  });
}, 60_000);
afterAll(async () => {
  if (requested) await world.close();
}, 60_000);

const asStudent = (one: One) => ({ userId: one.s.userId, role: 'student' }) as never;
const asTeacher = (one: One) => ({ userId: one.on.who.userId, role: 'teacher' }) as never;
/** A chat's standing blocks: who placed each, on whom, and when. */
const standing = (enrollmentId: string) =>
  world.database.chatBlock.findMany({
    where: { enrollmentId, liftedAt: null },
    orderBy: { blockerUserId: 'asc' },
    select: { blockerUserId: true, blockedUserId: true, blockedAt: true },
  });
const renewalOf = async (one: One) =>
  (
    await world.database.enrollment.findFirstOrThrow({
      where: { studentUserId: one.s.userId, id: { not: one.id } },
      select: { id: true },
    })
  ).id;
const open = (one: One) => world.sweep.renewals.openAtEnd(one.id);

describe.skipIf(!requested)('004:T099: a chat block at a renewal', () => {
  it('both parties’ blocks stand on the renewed month, each its blocker’s; a lift there opens it', async () => {
    const one = await act.active(0, 'recitation');
    await chat.block(asStudent(one), { enrollmentId: one.id }, log);
    await chat.block(asTeacher(one), { enrollmentId: one.id }, log);
    await act.shiftLessons(one.id, -5);
    const before = await standing(one.id);
    expect(before).toHaveLength(2);
    expect(await open(one)).toBe('renewal_opened');
    const next = { ...one, id: await renewalOf(one) };
    expect(await standing(next.id)).toEqual(before);

    await act.pay(next, 'in_full')();
    await (
      await act.paidAct(next.id)
    )();
    await chat.unblock(asStudent(next), { enrollmentId: next.id }, log);
    await chat.unblock(asTeacher(next), { enrollmentId: next.id }, log);
    expect(await standing(next.id)).toEqual([]);
    // The month before keeps its own.
    expect(await standing(one.id)).toEqual(before);
  });

  it('one lifted before the renewal is not carried, and no block makes none', async () => {
    const one = await act.active(1, 'recitation');
    await chat.block(asStudent(one), { enrollmentId: one.id }, log);
    await chat.unblock(asStudent(one), { enrollmentId: one.id }, log);
    await act.shiftLessons(one.id, -5);
    expect(await open(one)).toBe('renewal_opened');
    expect(await standing(await renewalOf(one))).toEqual([]);
  });

  it('is carried at the teacher’s late turn-on too', async () => {
    const one = await act.active(2, 'recitation');
    await chat.block(asStudent(one), { enrollmentId: one.id }, log);
    await act.shiftLessons(one.id, -5);
    const set = (on: boolean) =>
      world
        .as(one.on.who)
        .programme.setRenewal({ enrollmentId: one.id, on, idempotencyKey: key() } as never);
    await set(false);
    await set(true);
    expect(await standing(await renewalOf(one))).toEqual(await standing(one.id));
    expect(await standing(one.id)).toHaveLength(1);
  });
});
