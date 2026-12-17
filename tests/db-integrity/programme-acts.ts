// Batch A1 of specs/006-programme: the acts the programme's specs share over `programme-world.ts`,
// through the real procedures.
import { randomUUID } from 'node:crypto';

import {
  addMinutes,
  dateColumnOf,
  type LocalTime,
  localDateIn,
  timeColumnOf,
} from '../../packages/time/src/index.js';
import type { ProgrammeWorld, Person } from './programme-world.js';

export const EG = 'EG;play';
export const key = () => `programme-${randomUUID()}`;
export type ProgrammeTeacher = Awaited<ReturnType<ProgrammeWorld['teacher']>>;
export interface One {
  readonly s: Person;
  readonly on: ProgrammeTeacher;
  readonly id: string;
}
type Track = 'ijazah_track' | 'recitation';

export function acts(world: ProgrammeWorld, adminId: () => string) {
  const inAdmin = (work: (tx: never) => Promise<unknown>) => () =>
    world.database.$transaction((tx) => work(tx as never));

  /** Another weekly time of the teacher's. */
  async function slot(
    on: ProgrammeTeacher,
    dayOfWeek: number,
    at: LocalTime = '09:00:00',
    minutes = 60,
  ) {
    const { id } = await world.database.availabilitySlot.create({
      data: {
        teacherUserId: on.who.userId,
        dayOfWeek,
        startTimeLocal: timeColumnOf(at),
        durationMinutes: minutes,
        timezone: 'Africa/Cairo',
        isActive: true,
      },
      select: { id: true },
    });
    return id;
  }

  /** A student made before the teacher, or after, so both id orders are met. */
  async function pair(index: number, track: Track = 'ijazah_track') {
    const early = index % 4 < 2 ? await world.student() : undefined;
    const on = await world.teacher('male', track);
    return { on, s: early ?? (await world.student()) };
  }

  async function offered(index: number, track: Track = 'ijazah_track'): Promise<One> {
    const { on, s } = await pair(index, track);
    const id = await world.assessed(s, on, 'EG');
    if (track === 'ijazah_track') await world.offer(on, id);
    else {
      await world.as(on.who).programme.offer({
        enrollmentId: id,
        assessmentNotes: 'يحفظ جزء عم',
        durationMinutes: 45,
        sessionCount: 4,
        idempotencyKey: key(),
      });
    }
    return { on, s, id };
  }

  const pay = (one: One, plan: 'in_full' | 'monthly') => () =>
    world.as(one.s, EG).programme.pay({
      enrollmentId: one.id,
      plan,
      saveCard: false,
      idempotencyKey: key(),
    });

  /** The act «the gateway says the open order is paid, then the confirm job runs». */
  async function paidAct(enrollmentId: string) {
    const order = await world.database.payment.findFirstOrThrow({
      where: { enrollmentId, status: 'created' },
      select: { gatewayOrderId: true },
    });
    let queued: readonly string[] = [];
    const reported = async () => {
      queued = await world.reported(order.gatewayOrderId!, 'paid');
    };
    const confirmed = async () => {
      for (const paymentId of queued) await world.confirm(paymentId);
    };
    return Object.assign(
      async () => {
        await reported();
        await confirmed();
      },
      { steps: [reported, confirmed] as const },
    );
  }

  /** The programme with its first month, or its whole rest, paid and generated. */
  async function active(
    index: number,
    track: Track = 'ijazah_track',
    plan: 'in_full' | 'monthly' = track === 'recitation' ? 'in_full' : 'monthly',
  ): Promise<One> {
    const one = await offered(index, track);
    await pay(one, plan)();
    await (
      await paidAct(one.id)
    )();
    return one;
  }

  let shifted = 0;
  /** The programme's lessons (not the assessment) moved so the last ends `lastEndsIn` from now. */
  async function shiftLessons(id: string, lastEndsInMinutes: number) {
    const lessons = await world.database.session.findMany({
      where: { enrollmentId: id, sequenceNumber: { gt: 1 } },
      orderBy: { sequenceNumber: 'desc' },
      select: { id: true },
    });
    shifted += 1;
    const assessed = new Date(addMinutes(new Date('2026-01-01T08:00:00Z'), -shifted * 7 * 24 * 60));
    await world.database.session.updateMany({
      where: { enrollmentId: id, sequenceNumber: 1 },
      data: {
        scheduledStartAt: assessed,
        scheduledEndAt: new Date(addMinutes(assessed, 30)),
        scheduledDateLocal: dateColumnOf(localDateIn(assessed, 'Africa/Cairo')),
      },
    });
    // The lessons come back in time, so the earliest is moved first and none crosses another.
    const ends = lessons.map(({ id: lessonId }, back) => ({
      lessonId,
      end: new Date(addMinutes(new Date(), lastEndsInMinutes - back * 7 * 24 * 60)),
    }));
    for (const { lessonId, end } of ends.toReversed()) {
      await world.database.session.update({
        where: { id: lessonId },
        data: {
          scheduledStartAt: new Date(addMinutes(end, -45)),
          scheduledEndAt: end,
          scheduledDateLocal: dateColumnOf(localDateIn(end, 'Africa/Cairo')),
          ...(end.getTime() < Date.now() ? { status: 'done' as const } : {}),
        },
      });
    }
  }

  const end = (
    id: string,
    at: 'hold' | 'release' = 'hold',
    cause: 'admin_ended' | 'teacher_ended' | 'student_complaint_ended' = 'admin_ended',
  ) =>
    inAdmin((tx) =>
      world.admin.enrollmentEnd.endEnrollment(tx, adminId(), {
        enrollmentId: id,
        partyReason: 'probe',
        slot: at,
        cause,
        idempotencyKey: key(),
      }),
    );

  const hold =
    (who: Person, on: ProgrammeTeacher, slotId: string, country = EG) =>
    () =>
      world.as(who, country).checkout.hold({
        packageId: on.packageId,
        slotId,
        idempotencyKey: key(),
      });

  return {
    inAdmin,
    slot,
    pair,
    offered,
    pay,
    paidAct,
    active,
    shiftLessons,
    end,
    hold,
    suspendTeacher: (on: ProgrammeTeacher) =>
      inAdmin((tx) => world.admin.standing.suspend(tx, adminId(), on.who.userId)),
    banTeacher: (on: ProgrammeTeacher) =>
      inAdmin((tx) => world.admin.standing.ban(tx, adminId(), on.who.userId)),
    suspendStudent: (s: Person) =>
      inAdmin((tx) => world.admin.standing.suspendStudent(tx, adminId(), s.userId)),
    banStudent: (s: Person) =>
      inAdmin((tx) => world.admin.standing.banStudent(tx, adminId(), s.userId)),
    /** The month over nine days ago, the next one unpaid: the programme paused eight days ago. */
    paused: async (one: One) => {
      await shiftLessons(one.id, -9 * 24 * 60);
      await world.database.programme.update({
        where: { enrollmentId: one.id },
        data: { state: 'paused', pausedAt: new Date(addMinutes(new Date(), -8 * 24 * 60)) },
      });
    },
    /** The teacher's stop, asked; the administrator's approval as an act. */
    stopApproval: async (one: One) => {
      const { requestId } = await world.as(one.on.who).programme.request({
        enrollmentId: one.id,
        kind: 'stop',
        reason: 'probe',
        idempotencyKey: key(),
      });
      return inAdmin((tx) =>
        world.decisions.decide(tx, adminId(), {
          requestId,
          decision: 'approve',
          idempotencyKey: key(),
        }),
      );
    },
  };
}
