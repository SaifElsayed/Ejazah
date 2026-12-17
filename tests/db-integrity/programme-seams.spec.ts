// Batch A1 of specs/006-programme: where two rules of the programme meet, through the real procedures
// over `programme-seams-world.ts` (the night review's N1, red there first).
//   T068 (SRS DEC-157): the offer is priced at the prices of the booking.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { acts, key, type One } from './programme-acts.js';
import { seedWorld } from './programme-seams-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
type Track = 'ijazah_track' | 'recitation';
let world: Awaited<ReturnType<typeof seedWorld>>;
let admin = '';
let act: ReturnType<typeof acts>;

/** What the gateway was last asked for. */
const asked = () => world.orders.at(-1);
const bookedOf = (id: string) =>
  world.database.enrollment.findUniqueOrThrow({
    where: { id },
    select: {
      bookedPrice30UsdCents: true,
      bookedPrice45UsdCents: true,
      bookedPrice60UsdCents: true,
    },
  });

beforeAll(async () => {
  if (!requested) return;
  world = await seedWorld();
  admin = await world.administrator();
  act = acts(world as never, () => admin);
}, 60_000);
afterAll(async () => {
  if (requested) await world.close();
}, 60_000);

describe.skipIf(!requested)('006:T068: the offer is priced at the booking’s prices', () => {
  /** The teacher's prices doubled, through his own procedure. */
  const raise = (one: Pick<One, 'on'>) =>
    world.as(one.on.who).teacher.packages.update({
      packageId: one.on.packageId,
      usdPrices: { m30_usd_cents: 900, m45_usd_cents: 1000, m60_usd_cents: 1100 } as never,
    } as never);
  const offer = (on: One['on'], enrollmentId: string, sessionCount: number) =>
    world.as(on.who).programme.offer({
      enrollmentId,
      assessmentNotes: 'يحفظ جزء عم',
      durationMinutes: 45,
      sessionCount,
      idempotencyKey: key(),
    });
  /** What the teacher's form shows of a 45-minute session, in piasters. */
  const shown = async (on: One['on'], enrollmentId: string) =>
    (await world.as(on.who).programme.get({ enrollmentId })).offerTerms?.expectedShares
      ?.session45_piasters;

  it.each([
    // 40 × 125 EGP less the 75 fee; 4 × 125 less the fee.
    ['ijazah_track', 40, 492_500],
    ['recitation', 4, 42_500],
  ] as const)(
    '%s: $5 at the booking, $10 before the offer of %i: %i piasters',
    async (track, count, due) => {
      const on = await world.teacher('male', track as Track);
      const s = await world.student();
      const id = await world.assessed(s, on, 'EG');
      const before = await shown(on, id);
      await raise({ on });
      // The teacher's form shows the price the offer will use.
      expect(before).toBeGreaterThan(0);
      expect(await shown(on, id)).toBe(before);
      await offer(on, id, count);
      await act.pay({ s, on, id }, 'in_full')();
      expect(asked()).toEqual([due, 'EGP']);
    },
  );

  it('keeps the three dollars on the enrollment; one booked before them is priced as before', async () => {
    const on = await world.teacher('male', 'recitation');
    const s = await world.student();
    const id = await world.assessed(s, on, 'EG');
    expect(await bookedOf(id)).toEqual({
      bookedPrice30UsdCents: 400n,
      bookedPrice45UsdCents: 500n,
      bookedPrice60UsdCents: 600n,
    });
    await world.database.enrollment.update({
      where: { id },
      data: {
        bookedPrice30UsdCents: null,
        bookedPrice45UsdCents: null,
        bookedPrice60UsdCents: null,
      },
    });
    await raise({ on });
    await offer(on, id, 4);
    await act.pay({ s, on, id }, 'in_full')();
    expect(asked()).toEqual([92_500, 'EGP']);
  });

  it('leaves a renewal on the package as it is, with no price of its own', async () => {
    const one = await act.active(0, 'recitation');
    await raise(one);
    await act.shiftLessons(one.id, -5);
    expect(await world.sweep.renewals.openAtEnd(one.id)).toBe('renewal_opened');
    const renewal = await world.database.enrollment.findFirstOrThrow({
      where: { studentUserId: one.s.userId, id: { not: one.id } },
      select: { id: true, snapshotPricePiasters: true },
    });
    expect(await bookedOf(renewal.id)).toEqual({
      bookedPrice30UsdCents: null,
      bookedPrice45UsdCents: null,
      bookedPrice60UsdCents: null,
    });
    // 4 × 250 EGP.
    expect(Number(renewal.snapshotPricePiasters)).toBe(100_000);
  });
});
