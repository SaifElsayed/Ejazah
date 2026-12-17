// 006:T048's follow-ups (1) and (2) (batch A1): a programme month paid and refused its sessions, over
// the real tables. Until its case is settled the student's read names the month; from the case the
// administrator generates it once the time is free, once, the case closed with it on one transaction;
// and the month after it falls due again. The weekly time is taken here by another session of the
// teacher's at the month's first hour, which the database's own exclusion refuses.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createUngeneratedMonths } from '../../apps/api/src/jobs/confirm-enrollment.js';
import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import { createCaseClosing, createCaseQueue } from '../../apps/api/src/modules/sessions/index.js';
import { openCompensationCase } from '../../apps/api/src/modules/moderation/index.js';
import type { Transaction } from '../../apps/api/src/platform/db/prisma.repository.js';
import { addMinutes, addWeeks } from '../../packages/time/src/index.js';
import { type Person, type PricingWorld, pricingWorld } from './pricing-world.js';

let world: PricingWorld;
let adminId: string;
beforeAll(async () => {
  world = await pricingWorld();
  ({ id: adminId } = await world.database.adminUser.create({
    data: {
      email: `probe-${randomUUID()}@example.invalid`,
      passwordHash: 'probe-hash',
      mfaSecretEncrypted: Buffer.from('probe'),
      displayName: 'Probe administrator',
      isActive: true,
    },
    select: { id: true },
  }));
});
afterAll(() => world.close());

const EGYPT = 'EG;play';
const key = () => `month-${randomUUID()}`;

/** The administrator's services over the confirm job's step, as `main.ts` composes them. */
function desk() {
  const { settings } = world;
  const log = { info: () => undefined, warn: () => undefined };
  const enrollments = createEnrollmentSide({ settings });
  const months = createUngeneratedMonths({
    settings,
    notices: { record: async () => undefined },
    log,
  });
  const queue = createCaseQueue({ enrollments, settings, log, months });
  const closing = createCaseClosing({
    log,
    months,
    suspension: { clear: async () => undefined, confirmFault: async () => undefined } as never,
  });
  const run = <T>(act: (tx: Transaction) => Promise<T>) =>
    world.database.$transaction((tx) => act(tx as Transaction), { timeout: 30_000 });
  return {
    caseOf: (caseId: string) => run((tx) => queue.get(tx, adminId, { caseId })),
    generate: (caseId: string) =>
      run((tx) =>
        closing.resolve(tx, adminId, { caseId, note: 'The time is free', generateMonths: true }),
      ),
    resolve: (caseId: string) =>
      run((tx) => closing.resolve(tx, adminId, { caseId, note: 'Settled by hand' })),
  };
}

const sessionsOf = (enrollmentId: string) =>
  world.database.session.findMany({
    where: { enrollmentId },
    orderBy: { sequenceNumber: 'asc' },
    select: { id: true, programmeMonth: true, scheduledStartAt: true, scheduledEndAt: true },
  });
const monthTwoOf = async (enrollmentId: string) =>
  (await sessionsOf(enrollmentId)).filter(({ programmeMonth }) => programmeMonth === 2);
const casesOf = (enrollmentId: string) =>
  world.database.dispute.findMany({
    where: { enrollmentId, kind: 'compensation_case' },
    orderBy: { id: 'asc' },
    select: { id: true, reason: true, status: true },
  });
const read = (who: Person, enrollmentId: string) =>
  world.as(who, EGYPT).programme.get({ enrollmentId });

/** A programme paid by months, month 1 generated. */
async function runningProgramme() {
  const student = await world.student();
  const teacher = await world.teacher();
  const enrollmentId = await world.assessed(student, teacher, 'EG');
  await world.offer(teacher, enrollmentId);
  await world
    .as(student, EGYPT)
    .programme.pay({ enrollmentId, plan: 'monthly', saveCard: false, idempotencyKey: key() });
  await world.settle(enrollmentId);
  return { student, teacher, enrollmentId };
}

async function payMonth(student: Person, enrollmentId: string) {
  await world
    .as(student, EGYPT)
    .programme.renew({ enrollmentId, saveCard: false, idempotencyKey: key() });
  await world.settle(enrollmentId);
}

/** Month 2 paid while another lesson of the teacher's holds its first hour: its refusal's case. */
async function refusedMonth() {
  const one = await runningProgramme();
  const last = (await sessionsOf(one.enrollmentId)).at(-1)!;
  const other = await world.assessed(await world.student(), await world.teacher(), 'EG');
  const [taken] = await sessionsOf(other);
  const at = (from: Date, minutes: number) =>
    new Date(addMinutes(new Date(addWeeks(from, 1)), minutes));
  await world.database.session.update({
    where: { id: taken!.id },
    data: {
      teacherUserId: one.teacher.who.userId,
      status: 'scheduled',
      scheduledDateLocal: at(last.scheduledStartAt, 0),
      // An hour each side: the clocks may change between the two weeks.
      scheduledStartAt: at(last.scheduledStartAt, -70),
      scheduledEndAt: at(last.scheduledStartAt, 130),
    },
  });
  await payMonth(one.student, one.enrollmentId);
  const [opened] = await casesOf(one.enrollmentId);
  return {
    ...one,
    caseId: opened!.id,
    opened,
    free: () =>
      world.database.session.update({
        where: { id: taken!.id },
        data: { status: 'cancelled_by_admin' },
      }),
  };
}

describe('a paid month refused its sessions', () => {
  it('is named to the student alone, until its case is settled', async () => {
    const { student, teacher, enrollmentId, opened, caseId } = await refusedMonth();
    expect(opened).toMatchObject({ reason: 'slot_unavailable', status: 'open' });
    expect(await monthTwoOf(enrollmentId)).toEqual([]);
    expect(await read(student, enrollmentId)).toMatchObject({ paidMonthsWithoutSessions: [2] });
    expect(await read(teacher.who, enrollmentId)).not.toHaveProperty('paidMonthsWithoutSessions');
    await desk().resolve(caseId);
    expect(await read(student, enrollmentId)).not.toHaveProperty('paidMonthsWithoutSessions');
  });

  it('is not generated while the time is still taken: nothing changes and the case stays open', async () => {
    const { enrollmentId, caseId } = await refusedMonth();
    expect(await desk().caseOf(caseId)).toMatchObject({ monthsToGenerate: [2] });
    await expect(desk().generate(caseId)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: [{ path: 'cause', code: 'time_still_taken' }],
    });
    expect(await monthTwoOf(enrollmentId)).toEqual([]);
    expect(await casesOf(enrollmentId)).toMatchObject([{ status: 'open' }]);
  });

  it('is generated from its case once the time is free, once, and month 3 falls due', async () => {
    const { student, enrollmentId, caseId, free } = await refusedMonth();
    expect(await read(student, enrollmentId)).toMatchObject({ nextDueAt: null });
    await free();
    const answers = await Promise.allSettled([desk().generate(caseId), desk().generate(caseId)]);
    expect(answers.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(answers.find(({ status }) => status === 'fulfilled')).toMatchObject({
      value: { caseId, status: 'resolved', generatedMonths: [2] },
    });
    const numbered = await sessionsOf(enrollmentId);
    expect(numbered.map(({ programmeMonth }) => programmeMonth)).toEqual([
      null,
      1,
      1,
      1,
      1,
      2,
      2,
      2,
      2,
    ]);
    expect(await casesOf(enrollmentId)).toMatchObject([{ status: 'resolved' }]);
    const after = await read(student, enrollmentId);
    expect(after).not.toHaveProperty('paidMonthsWithoutSessions');
    expect(after.nextDueAt).not.toBeNull();
    expect(await desk().caseOf(caseId)).not.toHaveProperty('monthsToGenerate');
    // Month 3 paid is generated as any other.
    await payMonth(student, enrollmentId);
    expect(
      (await sessionsOf(enrollmentId)).filter(({ programmeMonth }) => programmeMonth === 3),
    ).toHaveLength(4);
  });

  it('whose whole payment was returned is not generated', async () => {
    const { enrollmentId, caseId, free } = await refusedMonth();
    await free();
    const { id, chargedMinor } = await world.database.payment.findFirstOrThrow({
      where: { enrollmentId, instalmentMonth: 2 },
      select: { id: true, chargedMinor: true },
    });
    await world.refunded(id, Number(chargedMinor));
    expect(await desk().caseOf(caseId)).not.toHaveProperty('monthsToGenerate');
    await expect(desk().generate(caseId)).rejects.toMatchObject({
      details: [{ path: 'cause', code: 'no_month_to_generate' }],
    });
    expect(await monthTwoOf(enrollmentId)).toEqual([]);
  });

  it('is not generated while a party is suspended', async () => {
    const { enrollmentId, caseId, free } = await refusedMonth();
    await free();
    await world.database.$transaction((tx) =>
      openCompensationCase(tx as Transaction, enrollmentId, 'teacher_suspended'),
    );
    await expect(desk().generate(caseId)).rejects.toMatchObject({
      details: [{ path: 'cause', code: 'party_suspended' }],
    });
    expect(await monthTwoOf(enrollmentId)).toEqual([]);
  });

  // 003:T144: an administrator's correction of one party's gender since the month was paid.
  it('is not generated for a pair whose genders differ', async () => {
    const { student, enrollmentId, caseId, free } = await refusedMonth();
    await free();
    const { gender } = await world.database.user.findUniqueOrThrow({
      where: { id: student.userId },
      select: { gender: true },
    });
    await world.database.user.update({
      where: { id: student.userId },
      data: { gender: gender === 'male' ? 'female' : 'male' },
    });
    await expect(desk().generate(caseId)).rejects.toMatchObject({
      details: [{ path: 'cause', code: 'gender_mismatch' }],
    });
    expect(await monthTwoOf(enrollmentId)).toEqual([]);
    expect(await casesOf(enrollmentId)).toMatchObject([{ status: 'open' }]);
  });

  it('a case of another reason offers nothing, and generates nothing', async () => {
    const { enrollmentId, free } = await refusedMonth();
    await free();
    const { caseId } = await world.database.$transaction((tx) =>
      openCompensationCase(tx as Transaction, enrollmentId, 'duplicate_payment'),
    );
    expect(await desk().caseOf(caseId)).not.toHaveProperty('monthsToGenerate');
    await expect(desk().generate(caseId)).rejects.toMatchObject({
      details: [{ path: 'cause', code: 'no_month_to_generate' }],
    });
    expect(await monthTwoOf(enrollmentId)).toEqual([]);
    expect(await casesOf(enrollmentId)).toMatchObject([{ status: 'open' }, { status: 'open' }]);
  });
});
