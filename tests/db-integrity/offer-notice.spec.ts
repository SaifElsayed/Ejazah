// 005:T047 (batch A1, decision 29; FR-NOTIF-1), over `programme-world.ts` through the real procedure:
// the teacher's offer commits with one `programme_offer_received` row for the student, its payload
// the enrollment's id alone, its push queued after the commit; a replay and a refused offer tell
// nobody.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { acts, key } from './programme-acts.js';
import { programmeWorld } from './programme-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
let world: Awaited<ReturnType<typeof programmeWorld>>;

const noticesOf = (userId: string) =>
  world.database.notification.findMany({
    where: { userId },
    select: { id: true, type: true, payload: true },
  });

beforeAll(async () => {
  if (requested) world = await programmeWorld();
}, 60_000);
afterAll(async () => {
  if (requested) await world.close();
}, 60_000);

describe.skipIf(!requested)('005:T047: the teacher’s offer arrived', () => {
  it('tells the student once, after the commit; a replay and a refused offer tell nobody', async () => {
    const { on, s } = await acts(world, () => '').pair(0, 'recitation');
    const id = await world.assessed(s, on, 'EG');
    const input = {
      enrollmentId: id,
      assessmentNotes: 'يحفظ جزء عم',
      durationMinutes: 45 as const,
      sessionCount: 4,
      idempotencyKey: key(),
    };
    await expect(
      world.as(on.who).programme.offer({ ...input, sessionCount: 3, idempotencyKey: key() }),
    ).rejects.toThrow();
    expect(await noticesOf(s.userId)).toEqual([]);

    await world.as(on.who).programme.offer(input);
    await world.as(on.who).programme.offer(input);
    const told = await noticesOf(s.userId);
    expect(told.map(({ type, payload }) => ({ type, payload }))).toEqual([
      { type: 'programme_offer_received', payload: { enrollment_id: id } },
    ]);
    expect(world.pushed.filter((one) => one === told[0]?.id)).toHaveLength(1);
    expect(await noticesOf(on.who.userId)).toEqual([]);
  });
});
