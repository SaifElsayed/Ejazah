// 006:T082, T083 (SRS DEC-199), through the real procedures over `programme-seams-world.ts`: the teacher
// does not go on before the rest is paid, by a ban, a lost approval, a direct end for his stop, or an end
// that covered his suspension: the case shows the assessment's fee whole, no release of it is owed, and
// the student's page says the administration is reviewing it, until it has decided. And a student who
// waits for an offer with nothing paid cancels, where one who paid the fee reports the late offer.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  assessmentFeeReviewOf,
  createPaymentsMonitorService,
  createShareReleaseSweep,
  releasesAmong,
} from '../../apps/api/src/modules/payments/index.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { addHours } from '../../packages/time/src/index.js';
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

/** A paid assessment of 75 EGP, held. */
async function assessed(track: Track = 'recitation'): Promise<One> {
  const on = await world.teacher('male', track);
  const s = await world.student();
  return { on, s, id: await world.assessed(s, on, 'EG') };
}
const caseOf = ({ id }: One, reason: string) =>
  world.database.dispute.findFirstOrThrow({
    where: { enrollmentId: id, reason },
    select: { id: true, status: true },
  });
const amountOf = async (one: One, reason: string) => {
  const { id } = await caseOf(one, reason);
  const monitor = createPaymentsMonitorService({ settings: world.settings });
  return (await world.database.$transaction((tx) => monitor.caseAmount(tx, id))).amount;
};
/** The administration decides every case of the enrollment. */
const decide = ({ id }: One) =>
  world.database.dispute.updateMany({
    where: { enrollmentId: id, status: 'open' },
    data: {
      status: 'resolved',
      resolution: 'compensation_ordered',
      resolutionNotes: 'رُدت الرسوم',
      resolvedByAdminId: admin,
      resolvedAt: new Date(),
    },
  });
/** The teacher's releases the sweep writes a year on, every window over and every case decided. */
async function released(one: One): Promise<readonly string[]> {
  await decide(one);
  const [found] = await world.database.$transaction((tx) => releasesAmong(tx, [one.id]));
  await createShareReleaseSweep({
    transactions: transactionsOver(world.database),
    settings: world.settings,
    log: { info: () => undefined, warn: () => undefined, error: () => undefined },
    pageSize: 10,
    clock: async () => new Date(addHours(new Date(), 24 * 365)),
    ordersAfter: async (_tx, after) =>
      after === undefined && found !== undefined
        ? [{ ...found.facts.order, enrollmentId: one.id }]
        : [],
  }).run();
  const rows = await world.database.teacherShareRelease.findMany({
    where: { enrollmentId: one.id },
    select: { milestone: true },
  });
  return rows.map(({ milestone }) => milestone);
}
/** Four sessions of 45 minutes, a month. */
const offer = ({ on, id }: One) =>
  world.as(on.who).programme.offer({
    enrollmentId: id,
    assessmentNotes: 'يحفظ جزء عم',
    durationMinutes: 45,
    sessionCount: 4,
    idempotencyKey: key(),
  });
const pageOf = ({ s, id }: One) => world.as(s, EG).programme.get({ enrollmentId: id });
const endings: Record<string, (one: One) => Promise<unknown>> = {
  'the teacher banned': (one) => act.banTeacher(one.on)(),
  'the approval lost': (one) =>
    act.inAdmin((tx) =>
      world.admin.standing.revokeApproval(tx, admin, one.on.who.userId, 'a spec'),
    )(),
  'the administrator’s end for the teacher’s stop': (one) =>
    act.end(one.id, 'release', 'teacher_ended')(),
};
const FEE = {
  cause: 'recitation_dropout',
  assessmentOnly: true,
  refund_piasters: 7_500,
  release_piasters: 0,
  refunded_piasters: 0,
};

describe.skipIf(!requested)(
  '006:T082: the assessment’s fee where the teacher does not go on',
  () => {
    it.each(Object.keys(endings))(
      '%s: the fee whole, 0 to him, and he may be excused nothing',
      async (name) => {
        const one = await assessed();
        await endings[name]!(one);
        const amount = await amountOf(one, 'teacher_ended');
        expect(amount).toMatchObject(FEE);
        expect(amount).not.toHaveProperty('excusableCap_piasters');
        expect(await pageOf(one)).toMatchObject({ state: 'closed', feeReview: 'open' });
        expect(
          await world.as(one.on.who).programme.get({ enrollmentId: one.id }),
        ).not.toHaveProperty('feeReview');
        expect(await released(one)).toEqual([]);
      },
    );

    it('an offer sent and not paid yet is the same', async () => {
      const one = await assessed();
      await offer(one);
      await act.banTeacher(one.on)();
      expect(await amountOf(one, 'teacher_ended')).toMatchObject(FEE);
      expect(await released(one)).toEqual([]);
    });

    it('an end that covered his suspension is the same', async () => {
      const one = await assessed();
      await act.suspendTeacher(one.on)();
      await act.end(one.id, 'release', 'admin_ended')();
      expect(await amountOf(one, 'admin_ended')).toMatchObject(FEE);
      expect(await pageOf(one)).toMatchObject({ feeReview: 'open' });
      expect(await released(one)).toEqual([]);
    });

    it('decided, the page says the review is over', async () => {
      const one = await assessed();
      await endings['the approval lost']!(one);
      await decide(one);
      expect(await pageOf(one)).toMatchObject({ feeReview: 'settled' });
    });

    it('the student missed it: nothing back, nothing to him, and no word of a review', async () => {
      const one = await assessed();
      await world.database.session.updateMany({
        where: { enrollmentId: one.id },
        data: { status: 'student_no_show' },
      });
      await act.banTeacher(one.on)();
      const amount = await amountOf(one, 'teacher_ended');
      expect(amount).toMatchObject({ refund_piasters: 0, release_piasters: 0 });
      expect(amount).not.toHaveProperty('assessmentOnly');
      expect(await pageOf(one)).not.toHaveProperty('feeReview');
      expect(await released(one)).toEqual([]);
    });

    it('the student’s own stop keeps the fee, and is no review of it', async () => {
      const one = await assessed();
      await act.end(one.id, 'release', 'admin_ended')();
      expect(await pageOf(one)).not.toHaveProperty('feeReview');
      // DEC-104: the assessment held is his, once the case is decided.
      expect(await released(one)).toEqual(['direct_end']);
    });

    it('booked again with the earlier fee carried: the case shows no amount (DEC-186)', async () => {
      const first = await assessed();
      await offer(first);
      await world
        .as(first.s, EG)
        .programme.cancel({ enrollmentId: first.id, idempotencyKey: key() });
      const one = { ...first, id: await world.bookAgain(first.s, first.on) };
      await act.banTeacher(one.on)();
      expect(await amountOf(one, 'teacher_ended')).toBeUndefined();
      expect(await pageOf(one)).not.toHaveProperty('feeReview');
      expect(
        await world.database.$transaction((tx) => assessmentFeeReviewOf(tx, first.id)),
      ).toBeNull();
    });
  },
);
