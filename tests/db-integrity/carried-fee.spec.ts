// 006:T080 of specs/006-programme (the owner, 2026-12-23: «لو مدفعش ده انا مقلتش عليه ان الخصم يتشال»; SRS
// DEC-186; FR-748, FR-761 as amended; ERD §15 rule 130): THE ASSESSMENT'S FEE STAYS THE STUDENT'S, through
// the real procedures over `programme-seams-world.ts`. He pays an assessment, does not go on, books the
// same teacher again with no assessment, and its fee is taken off that package, as it was off the first.
//
// From Egypt: $5 a session and a fee of $3 at 50 EGP, half off: 125 EGP a session, 75 the fee. An offer of
// 40 sessions is 5,000, 4,925 to pay, and one of 4 is 500, 425 to pay: the first time or after a lapse.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { releasesAmong } from '../../apps/api/src/modules/payments/index.js';
import { addHours, addMinutes } from '../../packages/time/src/index.js';
import { acts, EG, key, type One } from './programme-acts.js';
import { seedWorld } from './programme-seams-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
type Track = 'ijazah_track' | 'recitation';
let world: Awaited<ReturnType<typeof seedWorld>>;
let admin = '';
let act: ReturnType<typeof acts>;

beforeAll(async () => {
  if (!requested) return;
  world = await seedWorld();
  admin = await world.administrator();
  act = acts(world as never, () => admin);
}, 60_000);
afterAll(async () => {
  if (requested) await world.close();
}, 60_000);

const offer = (one: One, sessionCount = 40) =>
  world.as(one.on.who).programme.offer({
    enrollmentId: one.id,
    assessmentNotes: 'يحفظ جزء عم',
    durationMinutes: 45,
    sessionCount,
    idempotencyKey: key(),
  });
/** What the gateway was last asked for. */
const asked = () => world.orders.at(-1);
const readBy = async (one: One, who: 'student' | 'teacher') =>
  (who === 'student' ? world.as(one.s, EG) : world.as(one.on.who)).programme.get({
    enrollmentId: one.id,
  });
const feeFrom = async (id: string) =>
  (
    await world.database.programme.findUniqueOrThrow({
      where: { enrollmentId: id },
      select: { feeFromEnrollmentId: true },
    })
  ).feeFromEnrollmentId;

/** The 72 hours over with no payment, and the sweep's step. */
async function lapse({ id }: One): Promise<void> {
  await world.database.programme.update({
    where: { enrollmentId: id },
    data: { payByAt: new Date(addMinutes(new Date(), -1)) },
  });
  expect(await world.sweep.windows.step(id)).toBe('lapsed');
}
/** A paid assessment, its offer not paid in time. */
async function lapsed(track: Track = 'recitation'): Promise<One> {
  const on = await world.teacher('male', track);
  const s = await world.student();
  const one = { on, s, id: await world.assessed(s, on, 'EG') };
  await offer(one, 4);
  await lapse(one);
  return one;
}
/** The student books the teacher again, with no assessment. */
const again = async (one: One): Promise<One> => ({
  ...one,
  id: await world.bookAgain(one.s, one.on),
});
const profileFee = async ({ s, on }: One) => {
  const { packages } = await world.as(s, EG).discovery.teacher({ teacherId: on.who.userId });
  const shown = packages.find(({ packageId }) => packageId === on.packageId);
  return shown !== undefined && 'carriedFee' in shown ? shown.carriedFee : undefined;
};
/** The first's assessment's fee given back to him, whole. */
async function feeRefunded({ id }: One): Promise<void> {
  const { id: paymentId } = await world.database.payment.findFirstOrThrow({
    where: { enrollmentId: id, kind: 'assessment' },
    select: { id: true },
  });
  await world.refunded(paymentId, 7_500);
}

describe.skipIf(!requested)('006:T080: the fee of an assessment he did not go on from', () => {
  it.each([
    ['recitation', 4, 50_000, 42_500],
    ['ijazah_track', 40, 500_000, 492_500],
  ] as const)(
    '%s: the offer lapsed, booked again for %i sessions of %i piasters: %i to pay, as in time',
    async (track, count, total, due) => {
      const first = await lapsed(track);
      expect(await profileFee(first)).toEqual({ currency: 'EGP', amount_minor: 7_500 });
      const one = await again(first);
      expect(await feeFrom(one.id)).toBe(first.id);
      await offer(one, count);
      // The student reads the whole price and his 75 taken off it; the teacher never reads the fee.
      expect(await readBy(one, 'student')).toMatchObject({
        assessmentPaid_piasters: 7_500,
        offer: { total_piasters: total },
      });
      expect((await readBy(one, 'teacher')).assessmentPaid_piasters).toBe(0);
      await act.pay(one, 'in_full')();
      expect(asked()).toEqual([due, 'EGP']);
      // Taken: the profile promises it no more.
      expect(await profileFee(first)).toBeUndefined();
    },
  );

  it('the teacher’s share is 70 % of the 5,000 over the two enrollments: 52.50 and 3,447.50', async () => {
    const first = await lapsed('ijazah_track');
    const one = await again(first);
    await offer(one);
    await act.pay(one, 'in_full')();
    await (
      await act.paidAct(one.id)
    )();
    const planned = await world.database.$transaction((tx) =>
      releasesAmong(tx, [first.id, one.id]),
    );
    const orders = new Map(
      planned.map(({ facts }) => [facts.enrollment.enrollmentId, facts.orders] as const),
    );
    expect(
      orders.get(first.id)?.map((order) => [order.paid_piasters, order.share_piasters]),
    ).toEqual([[7_500, 5_250]]);
    expect(orders.get(one.id)?.map((order) => [order.paid_piasters, order.share_piasters])).toEqual(
      [[492_500, 344_750]],
    );
    // His own page: what this package brings him, the assessment's share released on the first.
    const { offer: shown } = await readBy(one, 'teacher');
    expect(shown?.total_piasters).toBe(344_750);
  });

  it('says where the fee goes on each page: his own while it waits, the administration’s both ways', async () => {
    const adminOf = (id: string) =>
      world.database.$transaction((tx) => world.adminReads.get(tx, id));
    const first = await lapsed();
    // «It comes off your next package», once lapsed and before, on an offer he may still decline.
    expect(await readBy(first, 'student')).toMatchObject({
      feeCarries: true,
      offerLapsed: { bookAgainOpen: true },
    });
    const one = await again(first);
    expect((await readBy(first, 'student')).feeCarries).toBe(false);
    await offer(one, 4);
    expect((await readBy(one, 'student')).feeCarries).toBe(true);
    expect(await readBy(one, 'teacher')).not.toHaveProperty('feeCarries');
    expect(await adminOf(one.id)).toMatchObject({ feeFromEnrollmentId: first.id });
    expect(await adminOf(first.id)).toMatchObject({ feeTakenByEnrollmentId: one.id });
    await lapse(one);
    expect(await adminOf(first.id)).not.toHaveProperty('feeTakenByEnrollmentId');
    expect((await readBy(first, 'student')).feeCarries).toBe(true);
  });

  it('by month: each of the 10 is 492.50 and its instalment fee, the month of one who paid in time', async () => {
    const one = await again(await lapsed('ijazah_track'));
    await offer(one);
    await act.pay(one, 'monthly')();
    expect(asked()).toEqual([50_152, 'EGP']);
    // The same student's first package, paid in time.
    const inTime = await act.offered(1);
    await act.pay(inTime, 'monthly')();
    expect(asked()).toEqual([50_152, 'EGP']);
  });

  it('declined by the student, then booked again: taken off too', async () => {
    const on = await world.teacher('male', 'recitation');
    const s = await world.student();
    const first = { on, s, id: await world.assessed(s, on, 'EG') };
    await offer(first, 4);
    await world.as(s, EG).programme.cancel({ enrollmentId: first.id, idempotencyKey: key() });
    const one = await again(first);
    await offer(one, 4);
    await act.pay(one, 'in_full')();
    expect(asked()).toEqual([42_500, 'EGP']);
  });

  it('once: after a package paid with it, the next is whole', async () => {
    const first = await lapsed();
    const one = await again(first);
    await offer(one, 4);
    await act.pay(one, 'in_full')();
    await (
      await act.paidAct(one.id)
    )();
    await act.end(one.id, 'release')();
    const next = await again({ ...first });
    expect(await feeFrom(next.id)).toBeNull();
    await offer(next, 4);
    await act.pay(next, 'in_full')();
    expect(asked()).toEqual([50_000, 'EGP']);
  });

  it('kept through a second lapse: the package that closed unpaid leaves it to the next', async () => {
    const first = await lapsed();
    const second = await again(first);
    await offer(second, 4);
    await lapse(second);
    expect(await profileFee(first)).toEqual({ currency: 'EGP', amount_minor: 7_500 });
    const third = await again(first);
    expect(await feeFrom(third.id)).toBe(first.id);
    await offer(third, 4);
    await act.pay(third, 'in_full')();
    expect(asked()).toEqual([42_500, 'EGP']);
  });

  it('two packages never take one fee: the index refuses the second', async () => {
    const first = await lapsed();
    const one = await again(first);
    const other = await again({
      ...first,
      on: { ...first.on, slotId: await act.slot(first.on, 1) },
    });
    expect([await feeFrom(one.id), await feeFrom(other.id)]).toEqual([first.id, null]);
    await expect(
      world.database.programme.update({
        where: { enrollmentId: other.id },
        data: { feeFromEnrollmentId: first.id },
      }),
    ).rejects.toThrow();
    // Never its own fee, and never on a programme with an assessment of its own.
    await expect(
      world.database.programme.update({
        where: { enrollmentId: first.id },
        data: { feeFromEnrollmentId: one.id },
      }),
    ).rejects.toThrow();
  });

  it('booked before the first lapsed, it is found as the offer is sent', async () => {
    const on = await world.teacher('male', 'recitation');
    const s = await world.student();
    const first = { on, s, id: await world.assessed(s, on, 'EG') };
    await offer(first, 4);
    const second = { ...on, slotId: await act.slot(on, 1) };
    const one = { on: second, s, id: await world.bookAgain(s, second) };
    expect(await feeFrom(one.id)).toBeNull();
    await lapse(first);
    // PR #187's third review, finding 4: found before the offer, and still never the teacher's to read.
    expect((await readBy(one, 'student')).assessmentPaid_piasters).toBe(7_500);
    expect((await readBy(one, 'teacher')).assessmentPaid_piasters).toBe(0);
    await offer(one, 4);
    expect(await feeFrom(one.id)).toBe(first.id);
    await act.pay(one, 'in_full')();
    expect(asked()).toEqual([42_500, 'EGP']);
  });

  it('another teacher’s package carries nothing', async () => {
    const { s } = await lapsed();
    const on = await world.teacher('male', 'recitation');
    expect(await profileFee({ s, on, id: '' })).toBeUndefined();
    const id = await world.assessed(s, on, 'EG');
    await offer({ on, s, id }, 4);
    await act.pay({ on, s, id }, 'in_full')();
    // Its own assessment's fee alone.
    expect(asked()).toEqual([42_500, 'EGP']);
  });

  it('a fee refunded is no more the student’s to take off', async () => {
    const first = await lapsed();
    await feeRefunded(first);
    expect(await profileFee(first)).toBeUndefined();
    const one = await again(first);
    expect(await feeFrom(one.id)).toBeNull();
    await offer(one, 4);
    await act.pay(one, 'in_full')();
    expect(asked()).toEqual([50_000, 'EGP']);
  });

  // The second review of PR #187, 2: the teacher's form and the panel read what the offer will take off.
  it('the form’s share and both of the panel’s pages say it only while it stands, and «taken off» once offered', async () => {
    const pageOf = (id: string) =>
      world.database.$transaction((tx) => world.adminReads.get(tx, id));
    const share = async (one: One) => (await readBy(one, 'teacher')).offerTerms?.expectedShares;
    const first = await lapsed();
    const one = await again(first);
    expect(await share(one)).toMatchObject({ assessmentPaid_piasters: 5_250 });
    expect(await pageOf(one.id)).toMatchObject({ feeFromEnrollmentId: first.id, offer: null });
    expect(await pageOf(first.id)).not.toHaveProperty('feeTakenByEnrollmentId');
    await feeRefunded(first);
    expect(await share(one)).toMatchObject({ assessmentPaid_piasters: 0 });
    expect(await pageOf(one.id)).not.toHaveProperty('feeFromEnrollmentId');
    expect(await pageOf(first.id)).not.toHaveProperty('feeTakenByEnrollmentId');
    // What the form showed is what the offer answers: four of 45 minutes, nothing taken off.
    const { session45_piasters = 0 } = (await share(one)) ?? {};
    expect((await offer(one, 4)).expectedShare_piasters).toBe(4 * session45_piasters);
    expect(await pageOf(one.id)).not.toHaveProperty('feeFromEnrollmentId');
  });

  // The review of PR #187, 2.
  it('refunded after the booking and before the offer, it comes off that offer no more', async () => {
    const first = await lapsed();
    const one = await again(first);
    expect((await readBy(one, 'student')).assessmentPaid_piasters).toBe(7_500);
    await feeRefunded(first);
    expect((await readBy(one, 'student')).assessmentPaid_piasters).toBe(0);
    await offer(one, 4);
    expect(await feeFrom(one.id)).toBeNull();
    expect((await readBy(one, 'student')).assessmentPaid_piasters).toBe(0);
    await act.pay(one, 'in_full')();
    expect(asked()).toEqual([50_000, 'EGP']);
  });

  it('refunded so, another fee he left with the teacher takes its place', async () => {
    const first = await lapsed();
    const second = { ...first, id: await world.assessed(first.s, first.on, 'EG') };
    await offer(second, 4);
    await lapse(second);
    const one = await again(first);
    expect(await feeFrom(one.id)).toBe(second.id);
    await feeRefunded(second);
    await offer(one, 4);
    expect(await feeFrom(one.id)).toBe(first.id);
    await act.pay(one, 'in_full')();
    expect(asked()).toEqual([42_500, 'EGP']);
  });

  /**
   * The queue's own row of the enrollment. The shared database holds every earlier run's items, and the
   * queue goes by the items' ids, which are in the order of time: read from the enrollment's own on.
   */
  async function queuedItem(id: string) {
    const page = await world.database.$transaction((tx) =>
      world.adminReads.queue(tx, { filter: 'no_offer', cursor: id }),
    );
    return page.items.find(({ enrollmentId }) => enrollmentId === id)?.request;
  }

  // The review of PR #187, 1; SRS DEC-183 and DEC-186 (the owner, 2026-12-24): the package closes, and
  // the earlier fee stays with the assessment it paid for, whose lesson was given.
  it.each([['with the earlier fee carried', true] as const, ['with none', false] as const])(
    'no offer came for the package booked again, %s: the administration closes it, and no case opens',
    async (_name, carried) => {
      const first = await lapsed();
      if (!carried) await feeRefunded(first);
      const one = await again(first);
      expect(await feeFrom(one.id)).toBe(carried ? first.id : null);
      await world.database.enrollment.update({
        where: { id: one.id },
        data: { confirmedAt: new Date(addHours(new Date(), -26)) },
      });
      await world
        .as(one.s, EG)
        .programme.reportLateOffer({ enrollmentId: one.id, idempotencyKey: key() });
      const { requests, feeFromEnrollmentId } = await world.database.$transaction((tx) =>
        world.adminReads.get(tx, one.id),
      );
      const [item] = requests;
      expect(item).toMatchObject({ kind: 'no_offer', status: 'open', offerStillOpen: true });
      expect(item).not.toHaveProperty('assessmentHeld');
      expect(item).not.toHaveProperty('feeOnClose');
      expect(feeFromEnrollmentId).toBe(carried ? first.id : undefined);
      const queued = await queuedItem(one.id);
      expect(queued).toMatchObject({ requestId: item!.requestId, kind: 'no_offer' });
      expect(queued).not.toHaveProperty('assessmentHeld');
      const { answer } = await world.database.$transaction((tx) =>
        world.decisions.decide(tx, admin, {
          requestId: item!.requestId,
          decision: 'approve',
          reason: 'لم يرد المعلم على الدعم',
          idempotencyKey: key(),
        }),
      );
      expect(answer.status).toBe('approved');
      expect(
        await world.database.enrollment.findUniqueOrThrow({
          where: { id: one.id },
          select: { status: true, cancellationReason: true },
        }),
      ).toEqual({ status: 'cancelled', cancellationReason: 'assessment_refused' });
      expect(
        await world.database.dispute.count({ where: { enrollmentId: { in: [first.id, one.id] } } }),
      ).toBe(0);
      expect(await profileFee(first)).toBeUndefined();
    },
  );

  it('an administrator’s end is his to settle: nothing is carried by itself', async () => {
    const on = await world.teacher('male', 'recitation');
    const s = await world.student();
    const first = { on, s, id: await world.assessed(s, on, 'EG') };
    await act.end(first.id, 'release', 'admin_ended')();
    expect(await feeFrom((await again(first)).id)).toBeNull();
  });
});
