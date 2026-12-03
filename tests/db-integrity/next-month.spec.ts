// 006:T042 of specs/006-programme/tasks.md (B-MW lane e2; SRS DEC-124, DEC-125; FR-778 to FR-781;
// owner-decisions §C2 15 to 17, §C3 24, §C 25; kernel.md's T042 row): the next month at a recitation
// renewal over the real tables, as the application role, through the services `main.ts` and
// `worker.ts` bind.
//
// - The opening builds the renewal from the next month's times: an add accepted during the month
//   (Saturday and Tuesday, then Thursday) opens it on three times, written as its `enrollment_slots`
//   rows, its count 8 → 12 at the 60 minutes' price now (12 × 300 = 3,600 EGP); the ended
//   enrollment's open request is closed `refused` with one `closed_at_renewal` line.
// - A recitation cap lowered to 2 at the opening keeps Saturday and Tuesday (week order from
//   Saturday) and cuts Thursday, one `times_cut_at_renewal` line, the count unchanged (8).
// - §C 25: a weekly time the teacher deactivated during the month still renews.
// - An accepted next-month time is held for the enrollment against every other one (booking's
//   occupancy) until the renewal holds it.
// - The race: two enrollments of the teacher asking for the same time at once leave one open
//   request; the other is refused `SLOT_TAKEN` with the time, one `slot_taken` line.
// - The renewal switch turned off: the sweep closes the open request `refused`
//   (`closed_renewal_off`), and an answer meanwhile is refused `next_month_not_open`.
//
// Committed worlds of their own, each with new accounts, so no case reads another's rows (the
// T041 suite's way). The requests' clock is injected (Thursday 25 February 2027, 10:00 in Cairo),
// inside the section of a month whose last session is Tuesday 2 March 18:00; the renewal's opening
// reads the database's clock.
//
// Observed red: the held case before `slot-occupancy.repository.ts` read accepted next-month
// requests; the rest under the named mutants of the lane's run notes, each restored and
// `cmp`-checked.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  bookingSlotsStore,
  createCatalogUse,
  createEnrollmentSide,
  createRenewals,
  createTimeRequests,
  type TimeRequestServices,
  type TimeRequestSweep,
} from '../../apps/api/src/modules/booking/index';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader';
import {
  dateColumnOf,
  type DayOfWeek,
  resolveOccurrences,
  timeColumnOf,
} from '../../packages/time/src/index.js';
import { CAIRO, confirmationWorld } from './confirmation-world';

let database: Database;
let requests: TimeRequestServices & TimeRequestSweep;
const lines: Record<string, unknown>[] = [];

// Thursday 25 February 2027, 10:00 in Cairo.
const NOW = new Date('2027-02-25T08:00:00.000Z');

const VALUES: Record<string, unknown> = {
  time_change_swap_enabled: 1,
  time_change_add_enabled: 1,
  multiple_weekly_times_enabled: 1,
  next_month_section_days: 7,
  next_month_cutoff_hours: 48,
  weekly_times_cap_recitation: 7,
  first_session_lead_hours: 12,
  time_request_answer_hours: 48,
  time_swap_start_hours: 24,
  time_request_count: 2,
  time_request_wait_days: 7,
  time_request_grace_minutes: 10,
  slot_release_buffer_weeks: 0,
  enrollment_restore_window_days: 14,
  ban_restore_window_days: 14,
  idempotency_key_ttl_hours: 24,
  renewal_pay_days: 5,
  renewal_late_open_days: 7,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 70,
};
const settingsWith = (over: Record<string, unknown> = {}): SettingsReader => ({
  read: async (key, schema) => {
    const values = { ...VALUES, ...over };
    if (!(key in values)) throw new Error(`next-month spec: no value for ${key}`);
    return schema.parse(values[key]);
  },
});

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 8,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  const settings = settingsWith();
  requests = createTimeRequests({
    idempotency: new IdempotencyService<Transaction>({
      store: new IdempotencyRepository(database),
      settings,
    }),
    transactions: { run: <T>(work: (tx: Transaction) => Promise<T>) => database.$transaction(work) },
    settings,
    log: { info: (fields: Readonly<Record<string, unknown>>) => void lines.push({ ...fields }) },
    clock: async () => NOW,
  });
});

afterAll(async () => {
  await closeDatabase(database);
});

const { person } = confirmationWorld(() => database);
const noSignal = { afterCommit: () => undefined };
const KEY = () => `next-month-${randomUUID()}`;

const timeOf = (hhmm: string) => timeColumnOf(`${hhmm}:00`);

const weekly = (dayOfWeek: number, hhmm: string, fromLocalDate: string, count: number) =>
  resolveOccurrences(
    {
      dayOfWeek: dayOfWeek as DayOfWeek,
      startTimeLocal: `${hhmm}:00`,
      durationMinutes: 60,
      timezone: CAIRO,
    },
    { fromLocalDate, count },
  );

/** A male teacher with a recitation package (60 minutes at 300 EGP) and his regular times. */
async function teacher() {
  const teacherId = await person('male');
  await database.teacherProfile.create({
    data: {
      userId: teacherId,
      bio: 'Probe',
      qualificationSummary: 'Probe',
      verificationStatus: 'approved',
      applicationStatus: 'approved',
      payoutVerifiedAt: new Date('2026-10-01T00:00:00Z'),
    },
  });
  const { id: subjectId } = await database.subject.create({
    data: { nameAr: 'تسميع', nameEn: 'Recitation', isActive: true },
    select: { id: true },
  });
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      track: 'recitation',
      isProgramme: true,
      price30Piasters: 20_000n,
      price45Piasters: 25_000n,
      price60Piasters: 30_000n,
      isActive: true,
    },
    select: { id: true },
  });
  const slotOf = async (dayOfWeek: number) =>
    (
      await database.availabilitySlot.create({
        data: {
          teacherUserId: teacherId,
          dayOfWeek,
          startTimeLocal: timeOf('18:00'),
          durationMinutes: 60,
          timezone: CAIRO,
          isActive: true,
        },
        select: { id: true },
      })
    ).id;
  const slots = {
    sat: await slotOf(6),
    mon: await slotOf(1),
    tue: await slotOf(2),
    thu: await slotOf(4),
  };
  return { teacherId, subjectId, packageId, slots };
}

type Teacher = Awaited<ReturnType<typeof teacher>>;

/**
 * A recitation subscription in its month: confirmed, its programme active with the renewal switch
 * on, the paid assessment's snapshot of 9 (N = 8), on `times` (the first its `slot_id`), with the
 * month's sessions on them, four a time from the week of Saturday 6 February 2027.
 */
async function subscription(on: Teacher, times: readonly (keyof Teacher['slots'])[]) {
  const studentId = await person('male');
  const first = on.slots[times[0]!];
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: on.teacherId,
      packageId: on.packageId,
      slotId: first,
      snapshotPricePiasters: 240_000n,
      snapshotSessionCount: 9,
      snapshotDurationMinutes: 60,
      snapshotSubjectId: on.subjectId,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: 'recitation',
      status: 'confirmed',
      confirmedAt: new Date('2027-01-20T07:01:00Z'),
      purchasedAt: new Date('2027-01-20T07:00:00Z'),
      quotedFirstSessionLocalDate: dateColumnOf('2027-02-06'),
    },
    select: { id: true },
  });
  const days = { sat: 6, mon: 1, tue: 2, thu: 4 } as const;
  const firstDates = { sat: '2027-02-06', mon: '2027-02-08', tue: '2027-02-09', thu: '2027-02-11' };
  await database.enrollmentSlot.createMany({
    data: times.map((time, index) => ({
      enrollmentId,
      slotId: on.slots[time],
      dayOfWeek: days[time],
      position: index + 1,
    })),
  });
  await database.programme.create({
    data: {
      enrollmentId,
      state: 'active',
      track: 'recitation',
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: null,
      offeredAt: new Date('2027-01-18T07:00:00Z'),
      payByAt: new Date('2027-01-20T07:00:00Z'),
      paymentPlan: 'in_full',
      renewalEnabled: true,
    },
  });
  const month = times
    .flatMap((time) => weekly(days[time], '18:00', firstDates[time], 4))
    .toSorted((one, other) => one.startsAt.localeCompare(other.startsAt));
  for (const [index, occurrence] of month.entries()) {
    await database.session.create({
      data: {
        enrollmentId,
        teacherUserId: on.teacherId,
        studentUserId: studentId,
        sequenceNumber: index + 2,
        programmeMonth: 1,
        scheduledDateLocal: dateColumnOf(occurrence.requestedLocalDate),
        scheduledStartTimeLocal: timeOf('18:00'),
        timezone: CAIRO,
        scheduledStartAt: new Date(occurrence.startsAt),
        scheduledEndAt: new Date(occurrence.endsAt),
        status: 'scheduled',
      },
    });
  }
  return { enrollmentId, studentId, teacherId: on.teacherId };
}

/** The refusal's code and its first detail, or `answered`. */
async function causeOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
    return 'answered';
  } catch (error: unknown) {
    const { code, details } = error as { code?: string; details?: readonly { code: string }[] };
    return `${code ?? String(error)}:${details?.[0]?.code ?? ''}`;
  }
}

/** An add the student sends and the teacher accepts. */
async function acceptedAdd(world: { enrollmentId: string; studentId: string; teacherId: string }, slotId: string) {
  const { request } = await requests.sendNext(
    world.studentId,
    { enrollmentId: world.enrollmentId, kind: 'next_add', proposedSlotId: slotId, idempotencyKey: KEY() },
    noSignal,
  );
  await requests.accept(world.teacherId, { requestId: request.id, idempotencyKey: KEY() }, noSignal);
  return request.id;
}

/** The completion as `main.ts` binds it, then the `advance-programmes` sweep's step. */
async function completeThenOpen(enrollmentId: string, over: Record<string, unknown> = {}) {
  const settings = settingsWith(over);
  await database.$transaction((tx: Transaction) =>
    createEnrollmentSide({ settings }).complete(tx, enrollmentId),
  );
  return transactionsOver(database).run((tx) =>
    createRenewals({
      settings,
      log: { info: (fields) => void lines.push({ ...fields }) },
      payee: { unverifiedInLiveMode: async () => false },
    }).openAtEnd(tx, enrollmentId),
  );
}

/** The renewal of the ended enrollment: its first time, weekly times, count and price. */
async function renewalOf(ended: { enrollmentId: string; studentId: string }) {
  const row = await database.enrollment.findFirstOrThrow({
    where: {
      studentUserId: ended.studentId,
      id: { not: ended.enrollmentId },
      programme: { assessmentKind: 'none', state: 'offered' },
    },
    select: { id: true, slotId: true, snapshotSessionCount: true, snapshotPricePiasters: true },
  });
  const times = await database.enrollmentSlot.findMany({
    where: { enrollmentId: row.id },
    orderBy: { position: 'asc' },
    select: { slotId: true, position: true },
  });
  return { ...row, times };
}

/** Whether another enrollment finds `slotId` taken now (booking's occupancy, as the sheet reads it). */
async function takenForOthers(slotId: string) {
  const occupancy = await database.$transaction((tx) =>
    bookingSlotsStore.occupancyOf(tx as Transaction, [slotId], {
      bufferWeeks: async () => 0,
      windowDays: async () => 14,
    }),
  );
  return occupancy.get(slotId)?.kind === 'taken';
}

const linesOf = (key: string, id: string) =>
  lines.filter((line) => line[key] === id).map(({ reason }) => reason);

describe('the renewal opens with the next month’s times (006:T042, FR-779 to FR-781)', () => {
  it('an accepted add: three times written, 8 → 12 at 300 EGP, the open request closed refused', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    await acceptedAdd(world, on.slots.thu);
    const { request: open } = await requests.sendNext(
      world.teacherId,
      { enrollmentId: world.enrollmentId, kind: 'next_add', proposedSlotId: on.slots.mon, idempotencyKey: KEY() },
      noSignal,
    );
    await expect(completeThenOpen(world.enrollmentId)).resolves.toBe('renewal_opened');
    const renewal = await renewalOf(world);
    expect(renewal).toMatchObject({
      slotId: on.slots.tue,
      snapshotSessionCount: 12,
      snapshotPricePiasters: 360_000n,
      times: [
        { slotId: on.slots.tue, position: 1 },
        { slotId: on.slots.sat, position: 2 },
        { slotId: on.slots.thu, position: 3 },
      ],
    });
    const closed = await database.enrollmentTimeRequest.findUniqueOrThrow({
      where: { id: open.id },
      select: { state: true },
    });
    expect(closed.state).toBe('refused');
    expect(linesOf('requestId', open.id)).toContain('closed_at_renewal');
    expect(await takenForOthers(on.slots.thu)).toBe(true);
  });

  it('a cap lowered to 2: Saturday and Tuesday kept in week order from Saturday, Thursday cut, the count 8', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    await acceptedAdd(world, on.slots.thu);
    await expect(
      completeThenOpen(world.enrollmentId, { weekly_times_cap_recitation: 2 }),
    ).resolves.toBe('renewal_opened');
    const renewal = await renewalOf(world);
    expect(renewal).toMatchObject({
      slotId: on.slots.tue,
      snapshotSessionCount: 8,
      snapshotPricePiasters: 240_000n,
      times: [
        { slotId: on.slots.tue, position: 1 },
        { slotId: on.slots.sat, position: 2 },
      ],
    });
    expect(
      lines.find(
        (line) => line.endedEnrollmentId === world.enrollmentId && line.reason === 'times_cut_at_renewal',
      ),
    ).toMatchObject({ cutSlotIds: [on.slots.thu], cap: 2 });
  });

  it('§C 25: opens on a weekly time the teacher deactivated during the month', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue']);
    await database.availabilitySlot.update({ where: { id: on.slots.tue }, data: { isActive: false } });
    await expect(completeThenOpen(world.enrollmentId)).resolves.toBe('renewal_opened');
    expect(await renewalOf(world)).toMatchObject({ slotId: on.slots.tue, snapshotSessionCount: 8, times: [] });
  });
});

describe('an accepted next-month time is held (006:T042, §C2 16)', () => {
  it('another enrollment finds it taken while the month runs', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    expect(await takenForOthers(on.slots.thu)).toBe(false);
    await acceptedAdd(world, on.slots.thu);
    expect(await takenForOthers(on.slots.thu)).toBe(true);
  });
});

describe('the race: two enrollments ask for one time at once (kernel.md’s T042 row)', () => {
  it('one request opens, the other is refused SLOT_TAKEN with the time', async () => {
    const on = await teacher();
    const first = await subscription(on, ['tue', 'sat']);
    const second = await subscription(on, ['mon']);
    const ask = (world: typeof first) =>
      causeOf(
        requests.sendNext(
          world.studentId,
          { enrollmentId: world.enrollmentId, kind: 'next_add', proposedSlotId: on.slots.thu, idempotencyKey: KEY() },
          noSignal,
        ),
      );
    const outcomes = await Promise.all([ask(first), ask(second)]);
    expect(outcomes.toSorted()).toEqual(['SLOT_TAKEN:' + on.slots.thu, 'answered']);
    expect(
      await database.enrollmentTimeRequest.count({
        where: { proposedSlotId: on.slots.thu, state: 'open' },
      }),
    ).toBe(1);
  });
});

describe('the renewal switch turned off (006:T042, §C3 24)', () => {
  it('the answer is refused next_month_not_open, and the sweep closes the request refused', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    const { request } = await requests.sendNext(
      world.studentId,
      { enrollmentId: world.enrollmentId, kind: 'next_add', proposedSlotId: on.slots.thu, idempotencyKey: KEY() },
      noSignal,
    );
    await database.programme.update({
      where: { enrollmentId: world.enrollmentId },
      data: { renewalEnabled: false },
    });
    expect(
      await causeOf(
        requests.accept(world.teacherId, { requestId: request.id, idempotencyKey: KEY() }, noSignal),
      ),
    ).toBe('CONFLICT:next_month_not_open');
    await expect(requests.step(request.id)).resolves.toBe('closed_renewal_off');
    const closed = await database.enrollmentTimeRequest.findUniqueOrThrow({
      where: { id: request.id },
      select: { state: true },
    });
    expect(closed.state).toBe('refused');
    expect(await takenForOthers(on.slots.thu)).toBe(false);
  });
});

// The reviewer's ruling on Q-e2-8: a renewal whose first time moved (its `slot_id` not the ended
// one's) is still found by each of its current times, so the switch's `renewal_lock` and the slot's
// `renewal_open` guards hold it.
describe('a renewal whose first time moved stays guarded (006:T042, Q-e2-8)', () => {
  it('the swap of the first time: the switch locked, each kept time held against a move, the old one not', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    const { request } = await requests.sendNext(
      world.studentId,
      {
        enrollmentId: world.enrollmentId,
        kind: 'next_swap',
        replacedSlotId: on.slots.tue,
        proposedSlotId: on.slots.thu,
        idempotencyKey: KEY(),
      },
      noSignal,
    );
    await requests.accept(world.teacherId, { requestId: request.id, idempotencyKey: KEY() }, noSignal);
    await expect(completeThenOpen(world.enrollmentId)).resolves.toBe('renewal_opened');
    const renewal = await renewalOf(world);
    expect(renewal.slotId).not.toBe(on.slots.tue);
    expect(renewal.times.map(({ slotId }) => slotId).toSorted()).toEqual(
      [on.slots.thu, on.slots.sat].toSorted(),
    );
    const settings = settingsWith();
    const view = await database.$transaction((tx) =>
      createRenewals({ settings }).switchOf(tx as Transaction, world.enrollmentId),
    );
    expect(view?.lockedUntil).not.toBeNull();
    const use = createCatalogUse({ settings });
    const guardOf = (slotId: string) =>
      database.$transaction((tx) => use.openRenewalOnSlot(tx as Transaction, slotId));
    for (const kept of [on.slots.thu, on.slots.sat]) {
      expect(await guardOf(kept)).toMatchObject({ studentUserId: world.studentId });
    }
    expect(await guardOf(on.slots.tue)).toBeNull();
  });
});
