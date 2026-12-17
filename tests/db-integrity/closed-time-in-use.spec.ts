// 006:T048's follow-up (3) (batch A1, as the owner widened it on 2026-12-17), over
// `programme-seams-world.ts`: a weekly time the teacher closed while a monthly programme still holds
// it, no lesson of it generated ahead. Another weekly time (created, moved or turned on) and a make-up
// time over its minutes are refused until the student leaves it.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import { acts, key } from './programme-acts.js';
import { seedWorld } from './programme-seams-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
let world: Awaited<ReturnType<typeof seedWorld>>;
let act: ReturnType<typeof acts>;

beforeAll(async () => {
  if (!requested) return;
  world = await seedWorld();
  const admin = await world.administrator();
  act = acts(world as never, () => admin);
}, 60_000);
afterAll(async () => {
  if (requested) await world.close();
}, 60_000);

/** `done`, or the refusal's code and cause. */
const answerOf = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'done',
    ({ cause }: { cause?: DomainError }) =>
      [cause?.code, cause?.details?.find(({ path }) => path === 'cause')?.code].join(':'),
  );
const IN_USE = 'SLOT_OVERLAP:overlaps_time_in_use';

describe.skipIf(!requested)('006:T048 (3): a closed weekly time still held for a student', () => {
  it('refuses any other time over its minutes, and admits it once the student leaves', async () => {
    const one = await act.active(0, 'ijazah_track', 'monthly');
    await act.shiftLessons(one.id, -5);
    const ahead = await world.database.session.count({
      where: { enrollmentId: one.id, status: 'scheduled' },
    });
    expect(ahead).toBe(0);
    const { slots, makeupTimes } = world.as(one.on.who).teacher;
    const held = await world.database.availabilitySlot.findUniqueOrThrow({
      where: { id: one.on.slotId },
      select: { dayOfWeek: true },
    });
    const over = {
      dayOfWeek: held.dayOfWeek,
      startTimeLocal: '09:30',
      durationMinutes: 30,
    } as const;
    const beside = await act.slot(one.on, (held.dayOfWeek + 1) % 7, '09:30:00', 30);
    const off = await act.slot(one.on, held.dayOfWeek, '09:15:00', 30);
    await slots.update({ slotId: off, isActive: false });
    await slots.update({ slotId: one.on.slotId, isActive: false });

    expect(await answerOf(slots.create({ ...over, idempotencyKey: key() }))).toBe(IN_USE);
    expect(
      await answerOf(slots.update({ slotId: beside, dayOfWeek: over.dayOfWeek } as never)),
    ).toBe(IN_USE);
    expect(await answerOf(slots.update({ slotId: off, isActive: true }))).toBe(IN_USE);
    expect(await answerOf(makeupTimes.create({ ...over, idempotencyKey: key() }))).toBe(IN_USE);
    // A time beside its minutes is nobody's.
    expect(
      await answerOf(
        slots.create({ ...over, startTimeLocal: '10:00', idempotencyKey: key() } as never),
      ),
    ).toBe('done');

    await act.end(one.id, 'release')();
    expect(await answerOf(makeupTimes.create({ ...over, idempotencyKey: key() }))).toBe('done');
  });
});
