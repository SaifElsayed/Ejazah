// 003:T144 and 003:T145 (batch A1; FR-GENDER-2, FR-GENDER-7; SRS DEC-156), over
// `programme-seams-world.ts`, through the real procedures and the sweep's own step:
//   T144: after a correction of one gender no renewal opens, at the month's end or at the teacher's
//   late turn-on, and one opened before it is not paid; a pair of one gender is as it was.
//   T145: a hidden package renews for its students and takes no new one; the panel's subscription
//   says why a renewal has not opened.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import { acts, EG, key, type One } from './programme-acts.js';
import { seedWorld } from './programme-seams-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
let world: Awaited<ReturnType<typeof seedWorld>>;
let admin = '';
let act: ReturnType<typeof acts>;

/** The refusal's cause (`details`' `cause`), or `done`. */
const causeOf = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'done',
    // The caller answers tRPC's error, the domain's as its cause.
    ({ cause }: { cause?: DomainError }) =>
      cause?.details?.find(({ path }) => path === 'cause')?.code ?? cause?.code ?? 'unknown',
  );
/** The declared gender as an administrator's correction leaves it (005:T014). */
const declare = (userId: string, gender: 'male' | 'female') =>
  world.database.user.update({ where: { id: userId }, data: { gender } });
const setRenewal = (one: One, on: boolean) =>
  world
    .as(one.on.who)
    .programme.setRenewal({ enrollmentId: one.id, on, idempotencyKey: key() } as never);
const renewalsOf = (one: One) =>
  world.database.enrollment.findMany({
    where: { studentUserId: one.s.userId, packageId: one.on.packageId, id: { not: one.id } },
    select: { id: true },
  });
/** A paid recitation month whose last lesson ended five minutes ago. */
async function ended(): Promise<One> {
  const one = await act.active(0, 'recitation');
  await act.shiftLessons(one.id, -5);
  return one;
}
const open = (one: One) => world.sweep.renewals.openAtEnd(one.id);
const reason = async (one: One) =>
  (await world.database.$transaction((tx) => world.adminReads.get(tx, one.id))).renewalNotOpened;

beforeAll(async () => {
  if (!requested) return;
  world = await seedWorld();
  admin = await world.administrator();
  act = acts(world as never, () => admin);
}, 60_000);
afterAll(async () => {
  if (requested) await world.close();
}, 60_000);

describe.skipIf(!requested)('003:T144: the two genders at a renewal', () => {
  let one: One;
  beforeEach(async () => {
    one = await ended();
  }, 60_000);

  it('opens no renewal at the month’s end once one gender is corrected, and opens it when the two agree again', async () => {
    await declare(one.s.userId, 'female');
    expect(await open(one)).toBe('gender_mismatch');
    expect(await renewalsOf(one)).toEqual([]);
    await declare(one.s.userId, 'male');
    expect(await open(one)).toBe('renewal_opened');
  });

  it('opens none at the teacher’s late turn-on, who reads no party’s gender in the answer', async () => {
    await setRenewal(one, false);
    await declare(one.on.who.userId, 'female');
    const { renewalLateOpen } = await world.as(one.on.who).programme.get({ enrollmentId: one.id });
    expect(renewalLateOpen?.state).toBe('renewal_unavailable');
    expect(await causeOf(setRenewal(one, true))).toBe('renewal_unavailable');
    expect(await renewalsOf(one)).toEqual([]);
  });

  it('refuses the payment of one opened before the correction, and takes it when the two agree', async () => {
    expect(await open(one)).toBe('renewal_opened');
    const [renewal] = await renewalsOf(one);
    const pay = act.pay({ ...one, id: renewal!.id }, 'in_full');
    const before = world.orders.length;
    await declare(one.s.userId, 'female');
    expect(await causeOf(pay())).toBe('gender_mismatch');
    expect(world.orders).toHaveLength(before);
    await declare(one.s.userId, 'male');
    expect(await causeOf(pay())).toBe('done');
  });
});

describe.skipIf(!requested)('003:T145: a hidden package renews', () => {
  const hide = (on: One['on']) =>
    world.as(on.who).teacher.packages.update({ packageId: on.packageId, isActive: false } as never);

  it('for its two students, who pay; a third cannot book it', async () => {
    const one = await ended();
    const slotId = await act.slot(one.on, 0);
    const s = await world.student();
    const on = { ...one.on, slotId };
    const id = await world.assessed(s, on as never, 'EG');
    await world.as(on.who).programme.offer({
      enrollmentId: id,
      assessmentNotes: 'يحفظ جزء عم',
      durationMinutes: 45,
      sessionCount: 4,
      idempotencyKey: key(),
    });
    const two: One = { s, on: on as never, id };
    await act.pay(two, 'in_full')();
    await (
      await act.paidAct(id)
    )();
    await act.shiftLessons(id, -90);
    await hide(one.on);
    for (const each of [one, two]) {
      expect(await open(each)).toBe('renewal_opened');
      const [renewal] = await renewalsOf(each);
      expect(await causeOf(act.pay({ ...each, id: renewal!.id }, 'in_full')())).toBe('done');
    }
    const free = await act.slot(one.on, 2);
    expect(await causeOf(act.hold(await world.student(), one.on, free, EG)())).not.toBe('done');
  });
});

describe.skipIf(!requested)('003:T145 (L6-10): why a renewal has not opened, on the panel', () => {
  it('nothing before the month’s end, nor once one opened', async () => {
    const one = await act.active(0, 'recitation');
    expect(await reason(one)).toBeNull();
    await act.shiftLessons(one.id, -5);
    expect(await reason(one)).toBeNull();
    await open(one);
    expect(await reason(one)).toBeNull();
  });

  it('the switch off, the two genders, an account not active, the days passed', async () => {
    const one = await ended();
    await setRenewal(one, false);
    expect(await reason(one)).toBe('switch_off');
    await world.database.programme.update({
      where: { enrollmentId: one.id },
      data: { renewalEnabled: true },
    });
    await declare(one.s.userId, 'female');
    expect(await reason(one)).toBe('gender_mismatch');
    await declare(one.s.userId, 'male');
    await act.suspendStudent(one.s)();
    expect(await reason(one)).toBe('party_suspended');
    await world.database.user.update({
      where: { id: one.s.userId },
      data: { accountStatus: 'active' },
    });
    await act.shiftLessons(one.id, -9 * 24 * 60);
    expect(await reason(one)).toBe('late_open_passed');
  });
});

// 005:T044 (N5; R-GENDER-1).
describe.skipIf(!requested)('005:T044: the ended lists after a correction of one gender', () => {
  type Named = Record<'displayName' | 'displayNameOrNull' | 'deleted', unknown>;

  it.each(['student', 'teacher'] as const)(
    'the %s’s: the four answers give no name of the other side, the rest kept',
    async (changed) => {
      const on = await world.teacher('male', 'recitation');
      const s = await world.student();
      const id = await world.assessed(s, on, 'EG');
      const names: Record<string, string> = { [s.userId]: 'هاني', [on.who.userId]: 'سالم' };
      for (const [userId, displayName] of Object.entries(names)) {
        await world.database.user.update({ where: { id: userId }, data: { displayName } });
      }
      await act.end(id, 'release')();
      const student = world.as(s).enrollments;
      const teacher = world.as(on.who).teacher.students;
      const read = async () => {
        const mine = (await student.list({ tab: 'ended' })).items.find(
          ({ enrollmentId }) => enrollmentId === id,
        );
        const his = (await teacher.list({ tab: 'ended' })).items.find(
          ({ enrollmentId }) => enrollmentId === id,
        );
        return {
          mine,
          my: await student.get({ enrollmentId: id }),
          his,
          one: await teacher.get({ enrollmentId: id }),
        };
      };
      const parties = ({ mine, my, his, one }: Awaited<ReturnType<typeof read>>) =>
        [mine?.teacher, my.teacher, his?.student, one.student].map((party) => {
          const { displayName, displayNameOrNull, deleted } = party as Named;
          return [displayName, displayNameOrNull, deleted];
        });
      const found = async () => (await teacher.list({ tab: 'ended', query: 'هاني' })).items.length;

      const before = await read();
      expect(parties(before)).toEqual(
        ['سالم', 'سالم', 'هاني', 'هاني'].map((name) => [name, name, false]),
      );
      expect(await found()).toBe(1);

      await declare(changed === 'student' ? s.userId : on.who.userId, 'female');
      const after = await read();
      expect(parties(after)).toEqual(Array.from({ length: 4 }, () => ['', null, false]));
      expect(JSON.stringify(after)).not.toMatch(/هاني|سالم/);
      expect(after.my.summary).toEqual(before.my.summary);
      expect(after.my.last).toEqual(before.my.last);
      expect(await found()).toBe(0);
    },
  );
});
