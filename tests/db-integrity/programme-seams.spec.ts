// Batch A1 of specs/006-programme: where two rules of the programme meet, through the real procedures
// over `programme-seams-world.ts` (the night review's N1, red there first).
//   T068 (SRS DEC-157): the offer is priced at the prices of the booking.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { addMinutes } from '../../packages/time/src/index.js';
import { acts, EG, key, type One } from './programme-acts.js';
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

describe.skipIf(!requested)('006:T069: a free assessment others ended before it was held', () => {
  const revoke = (one: One) =>
    act.inAdmin((tx) =>
      world.admin.standing.revokeApproval(tx, admin, one.on.who.userId, 'a spec'),
    )();
  const free = async (): Promise<One> => {
    await world.freeOffer('ijazah_track', admin);
    const on = await world.teacher('male', 'ijazah_track');
    const s = await world.student();
    return { s, on, id: await world.bookFree(s, on) };
  };
  const returnOf = (one: One) =>
    world.database.programme.findUniqueOrThrow({
      where: { enrollmentId: one.id },
      select: { state: true, freeReturnedAt: true, freeReturnReason: true },
    });
  /** The student's free assessment, with another teacher. */
  const bookedAgain = async (s: One['s']) => {
    const on = await world.teacher('male', 'ijazah_track');
    return world.bookFree(s, { ...on, slotId: await act.slot(on, 1, '15:00:00') }).then(
      () => 'booked',
      () => 'refused',
    );
  };
  const session = (one: One, data: { status: 'done' | 'student_no_show' }) =>
    world.database.session.updateMany({ where: { enrollmentId: one.id }, data });

  const others: Record<string, (one: One) => Promise<unknown>> = {
    'the teacher banned': (one) => act.banTeacher(one.on)(),
    'the approval revoked': revoke,
    'the administrator’s direct end for the teacher’s stop': (one) =>
      act.end(one.id, 'release', 'teacher_ended')(),
  };
  it.each(Object.keys(others))('%s: given back, and booked with another teacher', async (name) => {
    const one = await free();
    await others[name]!(one);
    expect(await returnOf(one)).toEqual({
      state: 'closed',
      freeReturnedAt: expect.any(Date),
      freeReturnReason: 'admin_cancelled',
    });
    expect(await bookedAgain(one.s)).toBe('booked');
  });

  it.each(['done', 'student_no_show'] as const)(
    'not given back once its session is %s, the teacher banned',
    async (status) => {
      const one = await free();
      await session(one, { status });
      await act.banTeacher(one.on)();
      expect(await returnOf(one)).toMatchObject({ state: 'closed', freeReturnedAt: null });
      expect(await bookedAgain(one.s)).toBe('refused');
    },
  );

  const own: Record<string, (one: One) => Promise<unknown>> = {
    'the student banned': (one) => act.banStudent(one.s)(),
    'the direct end for the student’s stop': (one) => act.end(one.id, 'release', 'admin_ended')(),
    'the close on a complaint against the student': (one) =>
      act.end(one.id, 'release', 'student_complaint_ended')(),
  };
  it.each(Object.keys(own))('%s: not given back', async (name) => {
    const one = await free();
    await own[name]!(one);
    expect(await returnOf(one)).toMatchObject({ state: 'closed', freeReturnedAt: null });
  });
});

describe.skipIf(!requested)('006:T070: «book again» after a close at the teacher’s wish', () => {
  /** A programme whose 24 hours passed with no offer, its item decided. */
  const closedAtHisWish = async () => {
    const on = await world.teacher('male', 'ijazah_track');
    const s = await world.student();
    const id = await world.assessed(s, on, 'EG');
    await act.shiftLessons(id, -2);
    await world.sweep.windows.step(id);
    const item = await world.database.programmeRequest.findFirstOrThrow({
      where: { enrollmentId: id, kind: 'no_offer' },
      select: { id: true },
    });
    await act.inAdmin((tx) =>
      world.decisions.decide(tx, admin, {
        requestId: item.id,
        decision: 'approve',
        reason: 'the teacher will not go on with this student',
        idempotencyKey: key(),
      } as never),
    )();
    return { s, on, id };
  };
  const again = ({ s, on }: Pick<One, 's' | 'on'>) =>
    world.bookAgain(s, on).then(
      () => 'booked',
      (error: unknown) => JSON.stringify(error),
    );

  it('refuses it assessment_needed on either track; an assessment held since opens it', async () => {
    const one = await closedAtHisWish();
    expect(await again(one)).toContain('assessment_needed');
    // The paid assessment stays open to him.
    const next = await world.assessed(
      one.s,
      { ...one.on, slotId: await act.slot(one.on, 1, '15:00:00') },
      'EG',
    );
    const closed = await world.database.programme.findUniqueOrThrow({
      where: { enrollmentId: one.id },
      select: { closedAt: true },
    });
    // Held since the close, whatever the world's own clock left it at.
    const endsAt = new Date(addMinutes(closed.closedAt!, 1));
    await world.database.session.updateMany({
      where: { enrollmentId: next, sequenceNumber: 1 },
      data: { scheduledStartAt: new Date(addMinutes(endsAt, -30)), scheduledEndAt: endsAt },
    });
    const other = { ...one.on, slotId: await act.slot(one.on, 2, '15:00:00') };
    expect(await again({ s: one.s, on: other })).toBe('booked');
  });

  it('leaves it open after any other close', async () => {
    const on = await world.teacher('male', 'ijazah_track');
    const s = await world.student();
    const id = await world.assessed(s, on, 'EG');
    await act.end(id, 'release', 'admin_ended')();
    expect(await again({ s, on })).toBe('booked');
  });
});

describe.skipIf(!requested)('006:T073: the fee as the teacher reads it', () => {
  it('is 0 in every state of a quoted assessment, and the student’s own stays his', async () => {
    const { on, s } = await act.pair(0);
    const fees = async (enrollmentId: string) =>
      Promise.all(
        [world.as(on.who), world.as(s, EG)].map(
          async (party) => (await party.programme.get({ enrollmentId })).assessmentPaid_piasters,
        ),
      );
    const { holdId, quoted } = await world.held(s, on, EG);
    const { enrollmentId } = await world
      .as(s, EG)
      .checkout.pay({ holdId, quoted, idempotencyKey: key() });
    await world.settle(enrollmentId);
    const [before, paid] = await fees(enrollmentId);
    expect(paid).toBeGreaterThan(0);
    expect(before).toBe(0);
    await world.deliver(enrollmentId);
    expect(await fees(enrollmentId)).toEqual([0, paid]);
    // Closed with no offer sent: no expected share is read beside it.
    await act.end(enrollmentId)();
    expect(await fees(enrollmentId)).toEqual([0, paid]);
  });
});
