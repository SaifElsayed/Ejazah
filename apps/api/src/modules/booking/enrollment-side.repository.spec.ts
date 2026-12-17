// T008 of specs/004-sessions/tasks.md — the queries behind `EnrollmentSide`, over a recorded
// client: what each statement asks, and how its rows are answered. The coverage step leaves the
// db-integrity specs out (PR #127's CI), so each branch is run here; the same over the real tables
// is `tests/db-integrity/enrollment-side.spec.ts`'s.
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { recordEnrollmentEvents } from './enrollment-events.repository.js';
import {
  activeHoldsAmong,
  enrollmentEventsOf,
  enrollmentsPage,
  enrollmentTermsById,
  moveEnrollment,
  restoreEnrollment,
} from './enrollment-side.repository.js';
import { slotUses } from './slot-occupancy.repository.js';

const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const AT = new Date('2026-11-08T09:00:00Z');

type Client = Transaction;

function recorded(answers: {
  findUnique?: unknown;
  updateMany?: number;
  findMany?: unknown[];
  /** 006:T039: the enrollment's `enrollment_slots` rows, read by c1's reader (not recorded). */
  weeklyTimes?: unknown[];
}) {
  const calls: { method: string; args: unknown }[] = [];
  const record = (method: string, answer: unknown) => async (args: unknown) => {
    calls.push({ method, args });
    return answer;
  };
  const client = {
    enrollmentSlot: { findMany: async () => answers.weeklyTimes ?? [] },
    // 006:T041 (rule d): the database's clock, read when a replaced row carries a hold.
    $queryRaw: async () => [{ at: new Date('2026-12-03T00:00:00Z') }],
    enrollment: {
      findUnique: record('enrollment.findUnique', answers.findUnique ?? null),
      updateMany: record('enrollment.updateMany', { count: answers.updateMany ?? 0 }),
      findMany: record('enrollment.findMany', answers.findMany ?? []),
    },
    enrollmentEvent: {
      findMany: record('enrollmentEvent.findMany', answers.findMany ?? []),
      createMany: record('enrollmentEvent.createMany', { count: 0 }),
    },
  } as unknown as Client;
  return { client, calls };
}

describe('enrollmentTermsById (T008)', () => {
  it('answers the snapshot, the slot and the status under the port names', async () => {
    const { client, calls } = recorded({
      findUnique: {
        id: id(1),
        status: 'confirmed',
        slotId: id(2),
        snapshotTrack: 'ijazah_track',
        snapshotSlotTimezone: 'Africa/Cairo',
        snapshotDurationMinutes: 45,
        snapshotSessionCount: 12,
        // 006:T010: no `programmes` row.
        programme: null,
      },
    });
    expect(await enrollmentTermsById(client, id(1))).toEqual({
      id: id(1),
      status: 'confirmed',
      slotId: id(2),
      slotIds: [id(2)],
      track: 'ijazah_track',
      timezone: 'Africa/Cairo',
      durationMinutes: 45,
      sessionCount: 12,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toMatchObject({ where: { id: id(1) } });
  });

  it('answers null for no enrollment', async () => {
    expect(await enrollmentTermsById(recorded({}).client, id(1))).toBeNull();
  });

  // 006:T039 of specs/006-programme (ADR 0028 D1; SRS DEC-121): every current weekly time, through
  // booking's one reader (`enrollmentTimes`), so restore, release and make-up act on all of them.
  it("answers every current weekly time in the student's order, a replaced one left out (006:T039)", async () => {
    const time = (slot: number, position: number, replacedAt: Date | null = null) => ({
      id: id(10 + slot),
      enrollmentId: id(1),
      slotId: id(slot),
      dayOfWeek: position,
      position,
      replacedAt,
      heldUntilAt: null,
    });
    const { client } = recorded({
      findUnique: {
        id: id(1),
        status: 'confirmed',
        slotId: id(2),
        snapshotTrack: 'recitation',
        snapshotSlotTimezone: 'Africa/Cairo',
        snapshotDurationMinutes: 45,
        snapshotSessionCount: 12,
        programme: null,
      },
      weeklyTimes: [time(2, 1), time(5, 2, AT), time(3, 3)],
    });
    expect((await enrollmentTermsById(client, id(1)))?.slotIds).toEqual([id(2), id(3)]);
  });

  it('reads an enrollment with no weekly-time row as its one slot (006:T039)', async () => {
    const { client } = recorded({
      findUnique: {
        id: id(1),
        status: 'confirmed',
        slotId: id(2),
        snapshotTrack: 'recitation',
        snapshotSlotTimezone: 'Africa/Cairo',
        snapshotDurationMinutes: 45,
        snapshotSessionCount: 12,
        programme: null,
      },
    });
    expect((await enrollmentTermsById(client, id(1)))?.slotIds).toEqual([id(2)]);
  });

  // 006:T041 (Q-e1-2; owner-decisions §H 59 group 3, §H 61): a time a swap replaced, held while a
  // session still stands on it, answered apart so a remedy's date on it is read (`weeklyTimeOn`).
  it('answers the replaced times still held as heldSlotIds, a lapsed one left out (006:T041)', async () => {
    const LATER = new Date('2999-01-01T00:00:00Z');
    const row = (
      slot: number,
      dayOfWeek: number,
      replacedAt: Date | null,
      heldUntilAt: Date | null,
    ) => ({
      id: id(10 + slot),
      enrollmentId: id(1),
      slotId: id(slot),
      dayOfWeek,
      position: 1,
      replacedAt,
      heldUntilAt,
      leavesAt: null,
    });
    const { client } = recorded({
      findUnique: {
        id: id(1),
        status: 'confirmed',
        slotId: id(4),
        snapshotTrack: 'ijazah_track',
        snapshotSlotTimezone: 'Africa/Cairo',
        snapshotDurationMinutes: 60,
        snapshotSessionCount: 9,
        programme: null,
      },
      weeklyTimes: [row(2, 2, AT, LATER), row(3, 3, AT, AT), row(4, 4, null, null)],
    });
    const terms = await enrollmentTermsById(client, id(1));
    expect(terms?.slotIds).toEqual([id(4)]);
    expect(terms?.heldSlotIds).toEqual([id(2)]);
  });

  it('names no heldSlotIds when nothing replaced is held (006:T041)', async () => {
    const { client } = recorded({
      findUnique: {
        id: id(1),
        status: 'confirmed',
        slotId: id(2),
        snapshotTrack: 'recitation',
        snapshotSlotTimezone: 'Africa/Cairo',
        snapshotDurationMinutes: 45,
        snapshotSessionCount: 12,
        programme: null,
      },
    });
    expect(await enrollmentTermsById(client, id(1))).not.toHaveProperty('heldSlotIds');
  });

  // 006:T010 of specs/006-programme (R-501 V-1; B-P2's conflict check, Q-8 (a)): the completion
  // gate reads the programme through the terms, in the same one read.
  it("answers the programme's state, month count, months paid and plan in the same read (006:T010)", async () => {
    const { client, calls } = recorded({
      findUnique: {
        id: id(1),
        status: 'confirmed',
        slotId: id(2),
        snapshotTrack: 'ijazah_track',
        snapshotSlotTimezone: 'Africa/Cairo',
        snapshotDurationMinutes: 45,
        snapshotSessionCount: 41,
        studentUserId: id(3),
        teacherUserId: id(4),
        programme: { state: 'active', monthCount: 10, monthsPaid: 3, paymentPlan: 'monthly' },
      },
    });
    expect(await enrollmentTermsById(client, id(1))).toEqual({
      id: id(1),
      status: 'confirmed',
      slotId: id(2),
      slotIds: [id(2)],
      track: 'ijazah_track',
      timezone: 'Africa/Cairo',
      durationMinutes: 45,
      sessionCount: 41,
      studentUserId: id(3),
      teacherUserId: id(4),
      programme: { state: 'active', monthCount: 10, monthsPaid: 3, paymentPlan: 'monthly' },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toMatchObject({
      select: {
        programme: {
          select: { state: true, monthCount: true, monthsPaid: true, paymentPlan: true },
        },
      },
    });
  });

  it('leaves the programme out of the terms of an enrollment that is none (006:T010)', async () => {
    const { client } = recorded({
      findUnique: {
        id: id(1),
        status: 'confirmed',
        slotId: id(2),
        snapshotTrack: 'recitation',
        snapshotSlotTimezone: 'Africa/Cairo',
        snapshotDurationMinutes: 45,
        snapshotSessionCount: 12,
        studentUserId: id(3),
        teacherUserId: id(4),
        programme: null,
      },
    });
    expect(await enrollmentTermsById(client, id(1))).not.toHaveProperty('programme');
  });
});

describe('moveEnrollment (T008)', () => {
  it('updates a confirmed enrollment only, never writing confirmed_at, and answers whether it moved', async () => {
    const { client, calls } = recorded({ updateMany: 1 });
    expect(
      await moveEnrollment(client, id(1), { status: 'cancelled', cancellationReason: 'admin' }),
    ).toBe(true);
    expect(calls).toEqual([
      {
        method: 'enrollment.updateMany',
        args: {
          where: { id: id(1), status: 'confirmed' },
          data: { status: 'cancelled', cancellationReason: 'admin' },
        },
      },
    ]);
  });

  it('writes a direct end’s reason with the move when the target carries one (T082)', async () => {
    const { client, calls } = recorded({ updateMany: 1 });
    await moveEnrollment(client, id(1), {
      status: 'cancelled',
      cancellationReason: 'admin',
      adminEndReason: 'تعذر استمرار الاشتراك',
    });
    expect(calls).toEqual([
      {
        method: 'enrollment.updateMany',
        args: {
          where: { id: id(1), status: 'confirmed' },
          data: {
            status: 'cancelled',
            cancellationReason: 'admin',
            adminEndReason: 'تعذر استمرار الاشتراك',
          },
        },
      },
    ]);
  });

  it('answers false when the row was not confirmed', async () => {
    const { client } = recorded({ updateMany: 0 });
    expect(
      await moveEnrollment(client, id(1), { status: 'completed', cancellationReason: null }),
    ).toBe(false);
  });

  it('cannot be given confirmed as its target: restoreEnrollment alone writes it (R-HONEST-1)', async () => {
    const { client } = recorded({ updateMany: 0 });
    // @ts-expect-error -- T008: MoveTarget leaves confirmed out, so the gate's unread value cannot confirm.
    await moveEnrollment(client, id(1), { status: 'confirmed', cancellationReason: null });
  });
});

describe('restoreEnrollment (T008, FR-455, R-322, ADR 0023)', () => {
  // T073 (R-322's step 1 widened; T070's follow-up 2): a teacher's ban or revocation closing
  // (`cancelled` `teacher_suspended`) is restored too, and the restore clears `slot_released_at`, so
  // a later closing holds its slot again.
  it('returns a once-confirmed terminated, admin-cancelled or teacher-ended enrollment to confirmed, clearing its release, never writing confirmed_at', async () => {
    const { client, calls } = recorded({ updateMany: 1 });
    expect(await restoreEnrollment(client, id(1))).toBe(true);
    expect(calls).toEqual([
      {
        method: 'enrollment.updateMany',
        args: {
          where: {
            id: id(1),
            confirmedAt: { not: null },
            OR: [
              { status: 'terminated_no_show' },
              { status: 'cancelled', cancellationReason: { in: ['admin', 'teacher_suspended'] } },
            ],
          },
          data: {
            status: 'confirmed',
            cancellationReason: null,
            slotReleasedAt: null,
            // T082: a direct end's reason cleared with the reason (rule 51).
            adminEndReason: null,
          },
        },
      },
    ]);
  });

  it('answers false when the row was in no source state or was never confirmed', async () => {
    expect(await restoreEnrollment(recorded({ updateMany: 0 }).client, id(1))).toBe(false);
  });
});

describe('enrollmentEventsOf (T008, R-323 GAP-1, FR-497)', () => {
  it('reads oldest first with no payment, and leaves a reason out where there is none', async () => {
    const { client, calls } = recorded({
      findMany: [
        { kind: 'confirmed', cancellationReason: null, occurredAt: AT },
        { kind: 'cancelled', cancellationReason: 'admin', occurredAt: AT },
      ],
    });
    const events = await enrollmentEventsOf(client, id(1));
    expect(events).toStrictEqual([
      { kind: 'confirmed', occurredAt: AT },
      { kind: 'cancelled', cancellationReason: 'admin', occurredAt: AT },
    ]);
    // 006:T042 (§H 59 (3)): a renewal's cut times are no outcome, left out.
    expect(calls[0]?.args).toEqual({
      where: { enrollmentId: id(1), kind: { not: 'times_cut_at_renewal' } },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      select: { kind: true, cancellationReason: true, occurredAt: true },
    });
  });
});

describe('enrollmentsPage (T008, U3)', () => {
  const row = {
    id: id(5),
    studentUserId: id(6),
    teacherUserId: id(7),
    status: 'completed',
    snapshotTrack: 'recitation',
    snapshotSessionCount: 4,
    cancellationReason: null,
    slotReleasedAt: null,
    // 004:T098: no `programmes` row.
    programme: null,
  };

  it('with no filter and no cursor: every enrollment, newest first, up to take', async () => {
    const { client, calls } = recorded({ findMany: [row] });
    expect(await enrollmentsPage(client, {}, undefined, 3)).toEqual([
      {
        enrollmentId: id(5),
        studentUserId: id(6),
        teacherUserId: id(7),
        status: 'completed',
        track: 'recitation',
        sessionCount: 4,
        cancellationReason: null,
        slotReleasedAt: null,
        programme: false,
      },
    ]);
    expect(calls[0]?.args).toMatchObject({ where: { AND: [] }, orderBy: { id: 'desc' }, take: 3 });
    expect((calls[0]?.args as { where: { confirmedAt?: unknown } }).where.confirmedAt).toEqual({});
  });

  // T074 FU4 (PR #139's review, round 1, follow-up 4; the note under T074, Q-O3 (a)): the page answers
  // the last cancellation's reason and the slot's release, and `everConfirmed` narrows it to the
  // enrollments a payment once confirmed (`confirmed_at` set), never an abandoned checkout.
  it('answers the last cancellation’s reason and the release, and narrows to the enrollments once confirmed (T074 FU4)', async () => {
    const released = new Date('2026-11-12T08:00:00Z');
    const { client, calls } = recorded({
      findMany: [
        { ...row, status: 'cancelled', cancellationReason: 'admin', slotReleasedAt: released },
      ],
    });
    expect(
      await enrollmentsPage(client, { status: 'cancelled', everConfirmed: true }, undefined, 3),
    ).toEqual([
      expect.objectContaining({
        status: 'cancelled',
        cancellationReason: 'admin',
        slotReleasedAt: released,
      }),
    ]);
    expect(calls[0]?.args).toMatchObject({
      where: { status: 'cancelled', confirmedAt: { not: null } },
      select: { cancellationReason: true, slotReleasedAt: true },
    });
  });

  it('every condition given at once, and the ids before the cursor', async () => {
    const { client, calls } = recorded({ findMany: [] });
    await enrollmentsPage(
      client,
      {
        status: 'confirmed',
        studentUserIds: [id(6)],
        teacherUserIds: [id(7)],
        enrollmentIds: [id(5), id(4)],
      },
      id(9),
      26,
    );
    expect(calls[0]?.args).toMatchObject({
      where: {
        AND: [{ id: { in: [id(5), id(4)] } }, { id: { lt: id(9) } }],
        status: 'confirmed',
        studentUserId: { in: [id(6)] },
        teacherUserId: { in: [id(7)] },
      },
      take: 26,
    });
  });
});

describe("recordEnrollmentEvents' Phase 3 kinds (T008)", () => {
  it('writes completed, terminated_no_show and restored with neither an order nor a reason', async () => {
    // 005:T016 (rule d): the confirmation's push needs the port and reads its student after the rows.
    const { client, calls } = recorded({ findMany: [{ id: id(5), studentUserId: id(56) }] });
    await recordEnrollmentEvents(
      client as unknown as Transaction,
      [
        { kind: 'completed', enrollmentId: id(1), occurredAt: AT },
        { kind: 'terminated_no_show', enrollmentId: id(2), occurredAt: AT },
        { kind: 'restored', enrollmentId: id(3), occurredAt: AT },
        { kind: 'cancelled', enrollmentId: id(4), cancellationReason: 'admin', occurredAt: AT },
        { kind: 'confirmed', enrollmentId: id(5), paymentId: id(55), occurredAt: AT },
      ],
      { record: async () => undefined },
    );
    expect(calls.filter(({ method }) => method === 'enrollmentEvent.createMany')).toHaveLength(1);
    expect(calls[0]?.args).toStrictEqual({
      data: [
        { enrollmentId: id(1), kind: 'completed', occurredAt: AT },
        { enrollmentId: id(2), kind: 'terminated_no_show', occurredAt: AT },
        { enrollmentId: id(3), kind: 'restored', occurredAt: AT },
        { enrollmentId: id(4), kind: 'cancelled', cancellationReason: 'admin', occurredAt: AT },
        { enrollmentId: id(5), kind: 'confirmed', paymentId: id(55), occurredAt: AT },
      ],
    });
  });
});

describe('activeHoldsAmong (T008, F5)', () => {
  function holdsClient() {
    const calls: unknown[] = [];
    const client = {
      slotHold: {
        findMany: async (args: unknown) => {
          calls.push(args);
          return [{ slotId: id(11), sessionCount: 4, expiresAt: AT }];
        },
      },
    } as unknown as Pick<Transaction, 'slotHold'>;
    return { client, calls };
  }

  it("reads the students' own and the slots' active holds, even past their expiry", async () => {
    const { client, calls } = holdsClient();
    expect(
      await activeHoldsAmong(client, { studentUserIds: [id(1)], slotIds: [id(11), id(12)] }),
    ).toEqual([{ slotId: id(11), sessionCount: 4, expiresAt: AT }]);
    expect(calls).toEqual([
      {
        where: {
          releasedAt: null,
          OR: [{ studentUserId: { in: [id(1)] } }, { slotId: { in: [id(11), id(12)] } }],
        },
        orderBy: { id: 'asc' },
        select: { slotId: true, sessionCount: true, expiresAt: true },
      },
    ]);
  });

  it('leaves out an empty side, and asks nothing when both are empty', async () => {
    const { client, calls } = holdsClient();
    await activeHoldsAmong(client, { studentUserIds: [id(1)], slotIds: [] });
    expect(calls[0]).toMatchObject({
      where: { releasedAt: null, OR: [{ studentUserId: { in: [id(1)] } }] },
    });
    expect(await activeHoldsAmong(client, { studentUserIds: [], slotIds: [] })).toEqual([]);
    expect(calls).toHaveLength(1);
  });
});

describe("slotUses leaving out the asking enrollment (T008, R-205; the owner's decision of 2026-11-07)", () => {
  it("reads the slot's other enrollments only, and every one without an exception", async () => {
    const calls: unknown[] = [];
    // 006:T039 (rule d): the weekly times read beside each, on the enrollment's relation.
    const timeCalls: unknown[] = [];
    // 006:T041 (rule d): the open requests' proposed times read beside them, the asker's own left out.
    const requestCalls: unknown[] = [];
    const client = {
      slotHold: { findMany: async () => [] },
      // 006:T048 (rule d): the weekly times a longer lesson reaches from; none here.
      availabilitySlot: { findMany: async () => [] },
      enrollmentTimeRequest: {
        findMany: async (args: unknown) => {
          requestCalls.push(args);
          return [];
        },
      },
      enrollmentSlot: {
        findMany: async (args: unknown) => {
          timeCalls.push(args);
          return [];
        },
      },
      enrollment: {
        findMany: async (args: unknown) => {
          calls.push(args);
          return [];
        },
      },
    } as unknown as Transaction;
    // T070 (rule d): the windows handed in, and a second read of each call, the held closings on the
    // free slot, which leaves the asking enrollment out too.
    const windowDays = async () => 14;
    await slotUses(client, [id(2)], windowDays, id(1));
    await slotUses(client, [id(2)], windowDays);
    for (const asked of [calls[0], calls[1]]) {
      expect(asked).toMatchObject({ where: { slotId: { in: [id(2)] }, id: { not: id(1) } } });
    }
    for (const asked of [calls[2], calls[3]]) {
      expect(asked).toMatchObject({ where: { slotId: { in: [id(2)] } } });
      expect((asked as { where: object }).where).not.toHaveProperty('id');
    }
    expect(calls).toHaveLength(4);
    for (const asked of [timeCalls[0], timeCalls[1]]) {
      expect(asked).toMatchObject({ where: { enrollment: { id: { not: id(1) } } } });
    }
    for (const asked of [timeCalls[2], timeCalls[3]]) {
      expect((asked as { where: { enrollment: object } }).where.enrollment).not.toHaveProperty(
        'id',
      );
    }
    expect(timeCalls).toHaveLength(4);
    // 006:T042 (rule d): each call then reads the accepted next-month requests' times, the asker's
    // own enrollment left out as its weekly times are.
    const [openAsked, acceptedAsked, openAll, acceptedAll] = requestCalls;
    // 006:T048 (rule d): with its enrollment, whose lesson may reach further.
    const select = { proposedSlotId: true, enrollmentId: true };
    // 006:T047 (rule d): never the request of a released month.
    const enrollment = { slotReleasedAt: null, deletedAt: null };
    expect([openAsked, openAll]).toEqual([
      {
        where: {
          proposedSlotId: { in: [id(2)] },
          state: 'open',
          enrollment,
          enrollmentId: { not: id(1) },
        },
        select,
      },
      {
        where: { proposedSlotId: { in: [id(2)] }, state: 'open', enrollment },
        select,
      },
    ]);
    expect(acceptedAsked).toMatchObject({
      where: {
        state: 'accepted',
        kind: { in: ['next_add', 'next_swap'] },
        enrollment: { id: { not: id(1) } },
      },
    });
    expect((acceptedAll as { where: { enrollment: object } }).where.enrollment).not.toHaveProperty(
      'id',
    );
    expect(requestCalls).toHaveLength(4);
  });
});
