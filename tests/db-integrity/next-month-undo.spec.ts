// Finding 3 (a1) of B-MW (lane h; T042 of specs/006-programme/tasks.md; owner-decisions §H 63 (1),
// the owner's «الخيار أ كويس» and «موافق» typed 2026-12-03 in B-MW's implementing session; the plan
// runs/b-mw/lane-e2/finding3-plan-a.md, specs 1 to 9, and the reviewer's ruling under it; ERD §15
// rule 105; kernel.md's T042 row as amended): the student's removal of a time that exists only next
// month undoes the accepted change, over the real tables, as the application role, through the
// services `main.ts` and `worker.ts` bind.
//
// 1. An accepted add marked leaving: the section no longer lists it, booking's occupancy frees it,
//    and another student books it in the same week.
// 2. An accepted swap's new time marked leaving: the new time freed, the old (current) time leaving
//    at the month's end; the request still `accepted`, undone with its cause (rules 98, 103, 105).
// 3. The set sent again without the time does not restore it.
// 4. Every next-month time leaving, the added one included, is refused `next_times_none_kept` and
//    writes nothing.
// 5. The renewal opens without the undone change, at the end and on a late turn-on; another
//    enrollment's renewal opens on the time an undone add had held.
// 6. The race: the undo against a booking of the time it frees. The booking waits on the locks the
//    undo holds (kernel.md) and takes the freed time once the undo commits.
// 7. The undo's line and the section both parties read carry the cause.
// 8. A replay of the same key writes nothing again; the undo is never written twice.
// 9. Once the renewal opened, the undo is refused (the ended enrollment is no longer a subscription).
// §H 67 (lane h, round 6): the return from an accepted swap, accepted, refused, the schema's rule
// 106 and rule 105 amended, the races against a booking of the new time and a deactivation of the
// old one, and the administrator's read (the describe at the end).
// Round 2 (the coordinator's item 1): the undo skip in occupancy's `paidRenewalTimes` (a later
// enrollment on an undone add's time is no paid renewal: the completed enrollment keeps its time; red
// under M6) and in `renewalSlotIdsOf` (an open renewal on it does not lock the switch; red under M7).
//
// Committed worlds of their own, each with new accounts (next-month.spec.ts's way). The requests'
// clock is injected (Thursday 25 February 2027, 10:00 in Cairo), inside the section of a month whose
// last session is Tuesday 2 March 18:00; the opening and the holds read the database's clock.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  bookingSlotsStore,
  createEnrollmentSide,
  createProgrammeServices,
  createRenewals,
  createTimeRequestAdmin,
  createTimeRequests,
  holdsStore,
  placeHold,
  type TimeRequestServices,
} from '../../apps/api/src/modules/booking/index';
import { orderStandingsOf } from '../../apps/api/src/modules/payments/index';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service';
import type { Logger } from '../../apps/api/src/platform/logging/logger';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader';
import { piasters, programmeOfferAmounts } from '../../packages/money/src/index.js';
import {
  dateColumnOf,
  type DayOfWeek,
  localDateIn,
  resolveOccurrences,
  timeColumnOf,
  addSeconds,
} from '../../packages/time/src/index.js';
import { CAIRO, confirmationWorld } from './confirmation-world';
import { bindStandInEgpView } from './pricing.fixtures.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindStandInEgpView();

let database: Database;
let idempotency: IdempotencyService<Transaction>;
let requests: TimeRequestServices;
const lines: Record<string, unknown>[] = [];

// Thursday 25 February 2027, 10:00 in Cairo.
const NOW = new Date('2027-02-25T08:00:00.000Z');
// The month's last session ends Tuesday 2 March 2027, 19:00 in Cairo.
const MONTH_END = new Date('2027-03-02T17:00:00.000Z');
/** How long the race lets the booking reach the undo's locks before the undo goes on. */
const RACE_WINDOW_MS = 1_000;

const VALUES: Record<string, unknown> = {
  time_change_swap_enabled: 1,
  time_change_add_enabled: 1,
  time_change_remove_enabled: 1,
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
  // `programme.setRenewal`'s and `programme.get`'s own (the late turn-on, case 5).
  programme_enabled: 1,
  recitation_programme_enabled: 1,
  programme_renew_early_days: 3,
  programme_stop_request_days: 7,
  programme_pay_reminder_hours: 12,
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  assessment_not_held_answer_hours: 48,
};
const settings: SettingsReader = {
  read: async (key, schema) => {
    if (!(key in VALUES)) throw new Error(`next-month-undo spec: no value for ${key}`);
    return schema.parse(VALUES[key]);
  },
};
const log = { info: (fields: Record<string, unknown>) => void lines.push({ ...fields }) };

/** The requests over the real tables, the clock injected; `onClock` runs at each reading. */
function requestsWith(onClock?: () => Promise<void>): TimeRequestServices {
  return createTimeRequests({
    idempotency,
    transactions: {
      run: <T>(work: (tx: Transaction) => Promise<T>) => database.$transaction(work),
    },
    settings,
    log,
    clock: async () => {
      await onClock?.();
      return NOW;
    },
  });
}

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 8,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  idempotency = new IdempotencyService<Transaction>({
    store: new IdempotencyRepository(database),
    settings,
  });
  requests = requestsWith();
});

afterAll(async () => {
  await closeDatabase(database);
});

const { person } = confirmationWorld(() => database);
const noSignal = { afterCommit: () => undefined };
const KEY = () => `next-month-undo-${randomUUID()}`;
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
      chosenTracks: ['recitation', 'ijazah_track'],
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
      price30UsdCents: 400n,
      price45UsdCents: 500n,
      price60UsdCents: 600n,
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
type Subscription = Awaited<ReturnType<typeof subscription>>;

/**
 * A recitation subscription in its month: confirmed, its programme active with the renewal switch
 * on (or off), on `times` (the first its `slot_id`), four sessions a time from the week of Saturday
 * 6 February 2027 (next-month.spec.ts's world).
 */
async function subscription(
  on: Teacher,
  times: readonly (keyof Teacher['slots'])[],
  renewalEnabled = true,
) {
  const studentId = await person('male');
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: on.teacherId,
      packageId: on.packageId,
      slotId: on.slots[times[0]!],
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
      renewalEnabled,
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

/** A next-month change the student sends and the teacher accepts: its request's id. */
async function accepted(
  world: Subscription,
  change: { kind: 'next_add' } | { kind: 'next_swap'; replacedSlotId: string },
  proposedSlotId: string,
) {
  const { request } = await requests.sendNext(
    world.studentId,
    { enrollmentId: world.enrollmentId, ...change, proposedSlotId, idempotencyKey: KEY() },
    noSignal,
  );
  await requests.accept(
    world.teacherId,
    { requestId: request.id, idempotencyKey: KEY() },
    noSignal,
  );
  return request.id;
}

/** The student's removal: the set of times leaving the next month. */
const leave = (world: Subscription, leavingSlotIds: string[], key = KEY(), over = requests) =>
  over.nextLeaving(world.studentId, {
    enrollmentId: world.enrollmentId,
    leavingSlotIds,
    idempotencyKey: key,
  });

/** The request's state and its undo, as stored. */
const requestRow = (requestId: string) =>
  database.enrollmentTimeRequest.findUniqueOrThrow({
    where: { id: requestId },
    select: { state: true, closeCause: true, undoneAt: true, undoCause: true },
  });

/** The enrollment's weekly times and their next-month removal. */
const leavesOf = (enrollmentId: string) =>
  database.enrollmentSlot.findMany({
    where: { enrollmentId },
    orderBy: { position: 'asc' },
    select: { slotId: true, leavesAt: true },
  });

/** Whether booking's occupancy holds `slotId` for others now (as the booking sheet reads it). */
async function heldForOthers(slotId: string) {
  const occupancy = await database.$transaction((tx) =>
    bookingSlotsStore.occupancyOf(tx as Transaction, [slotId], {
      bufferWeeks: async () => 0,
      windowDays: async () => 14,
    }),
  );
  return occupancy.has(slotId);
}

/** A fresh student's hold on the teacher's plain package at `slotId`: its id, or the refusal's code. */
async function holdOn(on: Teacher, slotId: string): Promise<string> {
  const studentId = await person('male');
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: on.teacherId,
      subjectId: on.subjectId,
      sessionCount: 4,
      sessionDurationMinutes: 60,
      pricePiasters: 120_000n,
      isActive: true,
    },
    select: { id: true },
  });
  return database.$transaction(async (tx) => {
    try {
      const placed = await placeHold(
        tx as Transaction,
        { userId: studentId, gender: 'male' as RequesterGender },
        { packageId, slotIds: [slotId] },
        {
          notices: { record: async () => undefined },
          terms: {
            now: new Date(),
            ttlMinutes: 10,
            graceMinutes: 5,
            leadHours: 24,
            bufferWeeks: async () => 0,
            windowDays: async () => 14,
          },
          orders: orderStandingsOf,
          store: holdsStore,
        },
      );
      return placed.holdId;
    } catch (error: unknown) {
      if (error instanceof DomainError) return error.code;
      throw error;
    }
  });
}

/**
 * 006:T047 (rule d): the month passes: its sessions moved back as one, the last regular one ending a
 * minute ago by the database's clock, the instant its renewal opens from.
 */
async function monthPasses(enrollmentId: string): Promise<void> {
  const sessions = await database.session.findMany({
    where: { enrollmentId },
    orderBy: { scheduledStartAt: 'asc' },
    select: { id: true, scheduledStartAt: true, scheduledEndAt: true },
  });
  const last = sessions.at(-1);
  if (last === undefined) throw new Error('no session');
  // The whole seconds that leave the last session ended a minute ago on the database's clock.
  const [row] = await database.$queryRaw<{ seconds: number }[]>`
    SELECT (ceil(extract(epoch FROM ${last.scheduledEndAt}::timestamptz - clock_timestamp())) + 60)::int
      AS seconds`;
  if (row === undefined) throw new Error('no clock');
  for (const { id, scheduledStartAt, scheduledEndAt } of sessions) {
    const startsAt = new Date(addSeconds(scheduledStartAt, -row.seconds));
    await database.session.update({
      where: { id },
      data: {
        scheduledStartAt: startsAt,
        scheduledEndAt: new Date(addSeconds(scheduledEndAt, -row.seconds)),
        scheduledDateLocal: dateColumnOf(localDateIn(startsAt, CAIRO)),
      },
    });
  }
}

/** The completion as `main.ts` binds it, then the `advance-programmes` sweep's step. */
async function completeThenOpen(enrollmentId: string) {
  await monthPasses(enrollmentId);
  await database.$transaction((tx: Transaction) =>
    createEnrollmentSide({ settings }).complete(tx, enrollmentId),
  );
  return transactionsOver(database).run((tx) =>
    createRenewals({
      settings,
      log,
      payee: { unverifiedInLiveMode: async () => false },
    }).openAtEnd(tx, enrollmentId),
  );
}

/** The renewal of the ended enrollment: its first time, weekly times and count. */
async function renewalOf(ended: Subscription) {
  const row = await database.enrollment.findFirstOrThrow({
    where: {
      studentUserId: ended.studentId,
      id: { not: ended.enrollmentId },
      programme: { assessmentKind: 'none' },
    },
    select: { id: true, slotId: true, snapshotSessionCount: true },
  });
  const times = await database.enrollmentSlot.findMany({
    where: { enrollmentId: row.id },
    orderBy: { position: 'asc' },
    select: { slotId: true },
  });
  return { ...row, times: times.map(({ slotId }) => slotId) };
}

/** `programme.setRenewal` as the teacher (the late turn-on, `createProgrammeServices`). */
const setRenewal = (world: Subscription, on: boolean) =>
  createProgrammeServices({
    idempotency,
    settings,
    amounts: programmeOfferAmounts,
    log: log as unknown as Logger,
    reads: {
      transactions: transactionsOver(database),
      payments: {
        payee: { unverifiedInLiveMode: async () => false },
        monthOrders: async () => Promise.reject(new Error('no month to pay here')),
        cardOf: async () => null,
        // B-MW lane h (Q-h2; rule d): no assessment order is seeded; the fee is not under test.
        assessmentPaidOf: async () => piasters(0),
      },
    },
  }).setRenewal(
    world.teacherId,
    { enrollmentId: world.enrollmentId, on, idempotencyKey: KEY() },
    log as unknown as Logger,
  );

describe('finding 3 (a1): an accepted next-month change undone (specs 1 to 4)', () => {
  it('1. an add: out of the section, freed by booking’s occupancy, and another student books it', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    const requestId = await accepted(world, { kind: 'next_add' }, on.slots.thu);
    expect(await heldForOthers(on.slots.thu)).toBe(true);
    const section = await leave(world, [on.slots.thu]);
    expect(section.times.map(({ slotId }) => slotId)).toEqual([on.slots.tue, on.slots.sat]);
    expect(section).toMatchObject({ leaving: [], next: { sessionCount: 8 } });
    expect(await requestRow(requestId)).toEqual({
      state: 'accepted',
      closeCause: 'accepted',
      undoneAt: NOW,
      undoCause: 'removed_by_student',
    });
    expect(await leavesOf(world.enrollmentId)).toEqual([
      { slotId: on.slots.tue, leavesAt: null },
      { slotId: on.slots.sat, leavesAt: null },
    ]);
    expect(await heldForOthers(on.slots.thu)).toBe(false);
    expect(await holdOn(on, on.slots.thu)).not.toBe('SLOT_TAKEN');
  });

  it('2. a swap’s new time: freed, the old current time leaving at the month’s end', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    const requestId = await accepted(
      world,
      { kind: 'next_swap', replacedSlotId: on.slots.tue },
      on.slots.thu,
    );
    const section = await leave(world, [on.slots.thu]);
    expect(section).toMatchObject({ leaving: [on.slots.tue], next: { sessionCount: 4 } });
    expect(section.times.map(({ slotId }) => slotId)).toEqual([on.slots.sat]);
    expect(await requestRow(requestId)).toMatchObject({ state: 'accepted', undoneAt: NOW });
    expect(await leavesOf(world.enrollmentId)).toEqual([
      { slotId: on.slots.tue, leavesAt: MONTH_END },
      { slotId: on.slots.sat, leavesAt: null },
    ]);
    expect(await heldForOthers(on.slots.thu)).toBe(false);
  });

  it('3. the set sent again without the time does not restore the change', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    const requestId = await accepted(world, { kind: 'next_add' }, on.slots.thu);
    await leave(world, [on.slots.thu]);
    const section = await leave(world, []);
    expect(section.times.map(({ slotId }) => slotId)).toEqual([on.slots.tue, on.slots.sat]);
    expect(await requestRow(requestId)).toMatchObject({ undoneAt: NOW });
    expect(await heldForOthers(on.slots.thu)).toBe(false);
  });

  // PR #167 r1 Major 1 (Saif): the removal undone again (an empty set) after a swap's undo.
  it('3b. a swap undone: the set sent again empty keeps the old time leaving, out of the next month', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    const requestId = await accepted(
      world,
      { kind: 'next_swap', replacedSlotId: on.slots.tue },
      on.slots.thu,
    );
    await leave(world, [on.slots.thu]);
    const section = await leave(world, []);
    expect(section).toMatchObject({ leaving: [on.slots.tue] });
    expect(section.times.map(({ slotId }) => slotId)).toEqual([on.slots.sat]);
    expect(await leavesOf(world.enrollmentId)).toEqual([
      { slotId: on.slots.tue, leavesAt: MONTH_END },
      { slotId: on.slots.sat, leavesAt: null },
    ]);
    expect(await requestRow(requestId)).toMatchObject({
      undoneAt: NOW,
      undoCause: 'removed_by_student',
    });
    expect(await causeOf(leave(world, [on.slots.sat]))).toBe('CONFLICT:next_times_none_kept');
  });

  it('4. every next-month time leaving, the added one included: next_times_none_kept, nothing written', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue']);
    const requestId = await accepted(
      world,
      { kind: 'next_swap', replacedSlotId: on.slots.tue },
      on.slots.thu,
    );
    expect(await causeOf(leave(world, [on.slots.thu]))).toBe('CONFLICT:next_times_none_kept');
    expect(await requestRow(requestId)).toMatchObject({ undoneAt: null, undoCause: null });
    expect(await leavesOf(world.enrollmentId)).toEqual([{ slotId: on.slots.tue, leavesAt: null }]);
    expect(await heldForOthers(on.slots.thu)).toBe(true);
  });
});

describe('finding 3 (a1): the renewal opens without the undone change (spec 5)', () => {
  it('at the end: on the current times, 8 sessions, the undone add’s time not carried', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    await accepted(world, { kind: 'next_add' }, on.slots.thu);
    await leave(world, [on.slots.thu]);
    await expect(completeThenOpen(world.enrollmentId)).resolves.toBe('renewal_opened');
    expect(await renewalOf(world)).toMatchObject({
      slotId: on.slots.tue,
      snapshotSessionCount: 8,
      times: [on.slots.tue, on.slots.sat],
    });
  });

  it('on a late turn-on: the same times, the undone add’s time not carried', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    await accepted(world, { kind: 'next_add' }, on.slots.thu);
    await leave(world, [on.slots.thu]);
    await database.programme.update({
      where: { enrollmentId: world.enrollmentId },
      data: { renewalEnabled: false },
    });
    await monthPasses(world.enrollmentId);
    await database.$transaction((tx: Transaction) =>
      createEnrollmentSide({ settings }).complete(tx, world.enrollmentId),
    );
    await expect(setRenewal(world, true)).resolves.toMatchObject({
      lateOpen: { outcome: 'opened' },
    });
    expect(await renewalOf(world)).toMatchObject({
      snapshotSessionCount: 8,
      times: [on.slots.tue, on.slots.sat],
    });
  });

  it('another enrollment’s renewal opens on the time an undone add had held', async () => {
    const on = await teacher();
    const first = await subscription(on, ['tue', 'sat']);
    await accepted(first, { kind: 'next_add' }, on.slots.thu);
    await leave(first, [on.slots.thu]);
    const second = await subscription(on, ['mon']);
    await accepted(second, { kind: 'next_add' }, on.slots.thu);
    await expect(completeThenOpen(second.enrollmentId)).resolves.toBe('renewal_opened');
    expect(await renewalOf(second)).toMatchObject({ times: [on.slots.mon, on.slots.thu] });
  });
});

describe('finding 3 (a1): the race, the undo against a booking of the freed time (spec 6)', () => {
  it('the booking waits on the undo’s locks, then takes the time once the undo commits', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    await accepted(world, { kind: 'next_add' }, on.slots.thu);
    let reached!: () => void;
    let release!: () => void;
    const atClock = new Promise<void>((resolve) => (reached = resolve));
    const released = new Promise<void>((resolve) => (release = resolve));
    let first = true;
    const gated = requestsWith(async () => {
      if (!first) return;
      first = false;
      reached();
      await released;
    });
    const undo = leave(world, [on.slots.thu], KEY(), gated);
    // The undo holds its locks (both accounts, the slot, the programme, the enrollment).
    await atClock;
    const hold = holdOn(on, on.slots.thu);
    await new Promise((resolve) => setTimeout(resolve, RACE_WINDOW_MS));
    release();
    await expect(undo).resolves.toMatchObject({ leaving: [] });
    expect(await hold).not.toBe('SLOT_TAKEN');
    expect(
      await database.slotHold.count({ where: { slotId: on.slots.thu, releasedAt: null } }),
    ).toBe(1);
  });
});

describe('finding 3 (a1): the record (specs 7 to 9)', () => {
  it('7. one line of ids and the cause; both parties read the undone change in the section', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    const requestId = await accepted(world, { kind: 'next_add' }, on.slots.thu);
    await leave(world, [on.slots.thu]);
    expect(
      lines.filter((line) => line.requestId === requestId && line.reason === 'next_change_undone'),
    ).toEqual([
      {
        userId: world.studentId,
        enrollmentId: world.enrollmentId,
        requestId,
        kind: 'next_add',
        slotId: on.slots.thu,
        cause: 'removed_by_student',
        reason: 'next_change_undone',
      },
    ]);
    const undone = [
      {
        requestId,
        kind: 'next_add',
        replaced: null,
        proposed: { slotId: on.slots.thu, dayOfWeek: 4, startTimeLocal: '18:00' },
        undoneAt: NOW.toISOString(),
        cause: 'removed_by_student',
      },
    ];
    for (const party of [world.teacherId, world.studentId]) {
      expect(
        (await requests.nextMonth(party, { enrollmentId: world.enrollmentId })).undone,
      ).toEqual(undone);
    }
  });

  // B-MW lane h (owner-decisions §H 66 (3)): the administrator's read of the enrollment's requests
  // shows the undo with its instant and cause, over the real tables (`adminTimeRequestsOf`).
  it('7b. the administrator reads the undone change with its instant and cause', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    const requestId = await accepted(world, { kind: 'next_add' }, on.slots.thu);
    await leave(world, [on.slots.thu]);
    const admin = createTimeRequestAdmin({
      idempotency,
      transactions: {
        run: <T>(work: (tx: Transaction) => Promise<T>) => database.$transaction(work),
      },
      settings,
      log,
      clock: async () => NOW,
    });
    const read = await database.$transaction((tx) =>
      admin.timeRequests(tx as Transaction, randomUUID(), { enrollmentId: world.enrollmentId }),
    );
    expect(read.requests.find(({ id }) => id === requestId)).toMatchObject({
      state: 'accepted',
      closeCause: 'accepted',
      undoneAt: NOW.toISOString(),
      undoCause: 'removed_by_student',
    });
  });

  it('8. a replay of the same key writes nothing again; a new key finds the time gone', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    const requestId = await accepted(world, { kind: 'next_add' }, on.slots.thu);
    const key = KEY();
    const once = await leave(world, [on.slots.thu], key);
    await expect(leave(world, [on.slots.thu], key)).resolves.toEqual(once);
    expect(await causeOf(leave(world, [on.slots.thu]))).toBe('CONFLICT:time_not_held');
    expect(
      lines.filter((line) => line.requestId === requestId && line.reason === 'next_change_undone'),
    ).toHaveLength(1);
    expect(await requestRow(requestId)).toMatchObject({ undoneAt: NOW });
  });

  it('9. once the renewal opened, the undo is refused and nothing is written', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    const requestId = await accepted(world, { kind: 'next_add' }, on.slots.thu);
    await expect(completeThenOpen(world.enrollmentId)).resolves.toBe('renewal_opened');
    expect(await causeOf(leave(world, [on.slots.thu]))).toBe('CONFLICT:not_in_subscription');
    expect(await requestRow(requestId)).toMatchObject({ undoneAt: null });
    expect((await renewalOf(world)).times).toEqual([on.slots.tue, on.slots.sat, on.slots.thu]);
  });
});

/**
 * Round 2 (the coordinator's item 1): a later enrollment of the same student and package, confirmed,
 * on `time` alone; its programme `active` (a paid renewal, as occupancy reads one) or `offered` with
 * no assessment and its window open (an open renewal, as `openRenewalOf` reads one).
 */
async function laterEnrollmentOn(
  on: Teacher,
  world: Subscription,
  time: keyof Teacher['slots'],
  programme: 'active' | 'offered',
) {
  const days = { sat: 6, mon: 1, tue: 2, thu: 4 } as const;
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: world.studentId,
      teacherUserId: on.teacherId,
      packageId: on.packageId,
      slotId: on.slots[time],
      snapshotPricePiasters: 120_000n,
      snapshotSessionCount: 4,
      snapshotDurationMinutes: 60,
      snapshotSubjectId: on.subjectId,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: 'recitation',
      status: 'confirmed',
      confirmedAt: new Date('2027-02-25T07:00:00Z'),
      purchasedAt: new Date('2027-02-25T07:00:00Z'),
      quotedFirstSessionLocalDate: dateColumnOf('2027-03-04'),
    },
    select: { id: true },
  });
  await database.enrollmentSlot.create({
    data: { enrollmentId, slotId: on.slots[time], dayOfWeek: days[time], position: 1 },
  });
  await database.programme.create({
    data: {
      enrollmentId,
      state: programme,
      track: 'recitation',
      assessmentKind: 'none',
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: null,
      offeredAt: new Date('2027-02-25T07:00:00Z'),
      payByAt: new Date('2027-03-07T07:00:00Z'),
      paymentPlan: 'in_full',
      renewalEnabled: true,
    },
  });
  return enrollmentId;
}

describe('finding 3 (a1), round 2: the undone change is no time the ended enrollment renews on', () => {
  // `slot-occupancy.repository.ts`' `paidRenewalTimes`: a completed enrollment's time is left out only
  // where its paid renewal does not hold it; a later enrollment on an undone add's time alone is no
  // renewal of it, so the completed enrollment still holds its own time until its release (M6).
  it('occupancy: a completed enrollment keeps its time; a later enrollment on its undone add is no paid renewal', async () => {
    const on = await teacher();
    const world = await subscription(on, ['sat']);
    await accepted(world, { kind: 'next_add' }, on.slots.mon);
    await leave(world, [on.slots.mon]);
    await database.$transaction((tx: Transaction) =>
      createEnrollmentSide({ settings }).complete(tx, world.enrollmentId),
    );
    await laterEnrollmentOn(on, world, 'mon', 'active');
    expect(await heldForOthers(on.slots.sat)).toBe(true);
    expect(await holdOn(on, on.slots.sat)).toBe('SLOT_TAKEN');
  });

  // `renewals.repository.ts`' `renewalSlotIdsOf`, read by `openRenewalOf`: an open renewal on an
  // undone add's time alone is no renewal of this enrollment, so its switch is not locked (M7).
  it('the renewal switch: an open renewal on the undone add’s time alone does not lock it', async () => {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    await accepted(world, { kind: 'next_add' }, on.slots.thu);
    await leave(world, [on.slots.thu]);
    await laterEnrollmentOn(on, world, 'thu', 'offered');
    expect(await causeOf(setRenewal(world, false))).toBe('answered');
    expect(
      await database.programme.findUniqueOrThrow({
        where: { enrollmentId: world.enrollmentId },
        select: { renewalEnabled: true },
      }),
    ).toEqual({ renewalEnabled: false });
  });
});

// §H 67 (B-MW lane h; runs/b-mw/lane-h/return-request-plan.md, spec 8; owner-decisions §H 68; ERD §15
// rule 106; kernel.md's T042 row as amended): the student's return from an accepted next-month swap,
// over the real tables. Tuesday swapped for Thursday next month (accepted), then returned.
describe('§H 67: the return request over the real tables (spec 8, races 6 and 7)', () => {
  /** Tuesday swapped for Thursday next month, accepted: the world and the swap's id. */
  async function swapped() {
    const on = await teacher();
    const world = await subscription(on, ['tue', 'sat']);
    const swapId = await accepted(
      world,
      { kind: 'next_swap', replacedSlotId: on.slots.tue },
      on.slots.thu,
    );
    return { on, world, swapId };
  }
  /** The student's return from `swapId`: its request's id. */
  async function sendReturn(world: Subscription, swapId: string, oldSlotId: string) {
    const { request } = await requests.sendNext(
      world.studentId,
      {
        enrollmentId: world.enrollmentId,
        kind: 'next_return',
        returnsRequestId: swapId,
        proposedSlotId: oldSlotId,
        idempotencyKey: KEY(),
      },
      noSignal,
    );
    return request.id;
  }
  const returnRow = (requestId: string) =>
    database.enrollmentTimeRequest.findUniqueOrThrow({
      where: { id: requestId },
      select: { kind: true, state: true, returnsRequestId: true, replacedEnrollmentSlotId: true },
    });

  it('the accept undoes the swap (returned_by_request): Tuesday renews, Thursday is freed, once', async () => {
    const { on, world, swapId } = await swapped();
    const returnId = await sendReturn(world, swapId, on.slots.tue);
    expect(await returnRow(returnId)).toEqual({
      kind: 'next_return',
      state: 'open',
      returnsRequestId: swapId,
      replacedEnrollmentSlotId: null,
    });
    expect(await heldForOthers(on.slots.thu)).toBe(true);
    const key = KEY();
    const once = await requests.accept(
      world.teacherId,
      { requestId: returnId, idempotencyKey: key },
      noSignal,
    );
    await expect(
      requests.accept(world.teacherId, { requestId: returnId, idempotencyKey: key }, noSignal),
    ).resolves.toEqual(once);
    expect(
      await causeOf(
        requests.accept(world.teacherId, { requestId: returnId, idempotencyKey: KEY() }, noSignal),
      ),
    ).toBe('CONFLICT:time_request_not_open');
    expect(await requestRow(swapId)).toMatchObject({
      state: 'accepted',
      undoneAt: NOW,
      undoCause: 'returned_by_request',
    });
    expect(await returnRow(returnId)).toMatchObject({ state: 'accepted' });
    expect(
      lines.filter((line) => line.requestId === swapId && line.reason === 'next_change_undone'),
    ).toHaveLength(1);
    const section = await requests.nextMonth(world.studentId, { enrollmentId: world.enrollmentId });
    expect(section.times.map(({ slotId }) => slotId)).toEqual([on.slots.tue, on.slots.sat]);
    expect(section.returnable).toEqual([]);
    expect(await leavesOf(world.enrollmentId)).toEqual([
      { slotId: on.slots.tue, leavesAt: null },
      { slotId: on.slots.sat, leavesAt: null },
    ]);
    expect(await heldForOthers(on.slots.thu)).toBe(false);
  });

  it('the refuse changes nothing: the swap stays accepted, Thursday stays held', async () => {
    const { on, world, swapId } = await swapped();
    const returnId = await sendReturn(world, swapId, on.slots.tue);
    await requests.refuse(
      world.teacherId,
      { requestId: returnId, idempotencyKey: KEY() },
      noSignal,
    );
    expect(await requestRow(swapId)).toMatchObject({ state: 'accepted', undoneAt: null });
    expect(await heldForOthers(on.slots.thu)).toBe(true);
  });

  it('the schema refuses a return with no swap, a swap naming one, and returned_by_request on an add (rule 106)', async () => {
    const { on, world, swapId } = await swapped();
    const base = {
      enrollmentId: world.enrollmentId,
      sentBy: 'student' as const,
      proposedSlotId: on.slots.tue,
      state: 'open' as const,
    };
    await expect(
      database.enrollmentTimeRequest.create({ data: { ...base, kind: 'next_return' } }),
    ).rejects.toThrow(/enrollment_time_requests_returns_check/);
    const [time] = await leavesOf(world.enrollmentId);
    const row = await database.enrollmentSlot.findFirstOrThrow({
      where: { enrollmentId: world.enrollmentId, slotId: time!.slotId },
      select: { id: true },
    });
    await expect(
      database.enrollmentTimeRequest.create({
        data: {
          ...base,
          kind: 'next_swap',
          replacedEnrollmentSlotId: row.id,
          returnsRequestId: swapId,
        },
      }),
    ).rejects.toThrow(/enrollment_time_requests_returns_check/);
    await expect(
      database.enrollmentTimeRequest.create({
        data: {
          ...base,
          kind: 'next_add',
          state: 'accepted',
          closedAt: NOW,
          undoneAt: NOW,
          undoCause: 'returned_by_request',
        },
      }),
    ).rejects.toThrow(/enrollment_time_requests_undone_check/);
  });

  it('race 7: a booking of Thursday waits on the accept’s locks, then takes the freed time', async () => {
    const { on, world, swapId } = await swapped();
    const returnId = await sendReturn(world, swapId, on.slots.tue);
    let reached!: () => void;
    let release!: () => void;
    const atClock = new Promise<void>((resolve) => (reached = resolve));
    const released = new Promise<void>((resolve) => (release = resolve));
    let first = true;
    const gated = requestsWith(async () => {
      if (!first) return;
      first = false;
      reached();
      await released;
    });
    const accept = gated.accept(
      world.teacherId,
      { requestId: returnId, idempotencyKey: KEY() },
      noSignal,
    );
    // The accept holds its locks (both accounts, both slots, the programme, the enrollment, the rows).
    await atClock;
    const hold = holdOn(on, on.slots.thu);
    await new Promise((resolve) => setTimeout(resolve, RACE_WINDOW_MS));
    release();
    await expect(accept).resolves.toMatchObject({ request: { state: 'accepted' } });
    expect(await hold).not.toBe('SLOT_TAKEN');
    expect(
      await database.slotHold.count({ where: { slotId: on.slots.thu, releasedAt: null } }),
    ).toBe(1);
  });

  it('race 6: the teacher’s deactivation of Tuesday waits on the accept; deactivated first, the accept writes nothing', async () => {
    const { on, world, swapId } = await swapped();
    const returnId = await sendReturn(world, swapId, on.slots.tue);
    let reached!: () => void;
    let release!: () => void;
    const atClock = new Promise<void>((resolve) => (reached = resolve));
    const released = new Promise<void>((resolve) => (release = resolve));
    let first = true;
    const gated = requestsWith(async () => {
      if (!first) return;
      first = false;
      reached();
      await released;
    });
    const accept = gated.accept(
      world.teacherId,
      { requestId: returnId, idempotencyKey: KEY() },
      noSignal,
    );
    await atClock;
    let deactivatedAt = 0;
    const deactivation = database.availabilitySlot
      .update({ where: { id: on.slots.tue }, data: { isActive: false }, select: { id: true } })
      .then(() => (deactivatedAt = Date.now()));
    await new Promise((resolve) => setTimeout(resolve, RACE_WINDOW_MS));
    const releasedAt = Date.now();
    release();
    await expect(accept).resolves.toMatchObject({ request: { state: 'accepted' } });
    await deactivation;
    expect(deactivatedAt).toBeGreaterThanOrEqual(releasedAt);
    const first2 = await swapped();
    const returnId2 = await sendReturn(first2.world, first2.swapId, first2.on.slots.tue);
    await database.availabilitySlot.update({
      where: { id: first2.on.slots.tue },
      data: { isActive: false },
    });
    expect(
      await causeOf(
        requests.accept(
          first2.world.teacherId,
          { requestId: returnId2, idempotencyKey: KEY() },
          noSignal,
        ),
      ),
    ).toBe('CONFLICT:swap_time_not_offered');
    expect(await requestRow(first2.swapId)).toMatchObject({ undoneAt: null });
    expect(await returnRow(returnId2)).toMatchObject({ state: 'open' });
  });

  it('the administrator reads the return and the swap it undid, with its cause', async () => {
    const { on, world, swapId } = await swapped();
    const returnId = await sendReturn(world, swapId, on.slots.tue);
    await requests.accept(
      world.teacherId,
      { requestId: returnId, idempotencyKey: KEY() },
      noSignal,
    );
    const admin = createTimeRequestAdmin({
      idempotency,
      transactions: {
        run: <T>(work: (tx: Transaction) => Promise<T>) => database.$transaction(work),
      },
      settings,
      log,
      clock: async () => NOW,
    });
    const read = await database.$transaction((tx) =>
      admin.timeRequests(tx as Transaction, randomUUID(), { enrollmentId: world.enrollmentId }),
    );
    expect(read.requests.find(({ id }) => id === returnId)).toMatchObject({
      kind: 'next_return',
      state: 'accepted',
      returnsRequestId: swapId,
      replaced: null,
    });
    expect(read.requests.find(({ id }) => id === swapId)).toMatchObject({
      undoneAt: NOW.toISOString(),
      undoCause: 'returned_by_request',
      returnsRequestId: null,
    });
  });
});
