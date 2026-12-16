// 006:T039 of specs/006-programme (B-MW lane c1; SRS DEC-121; FR-766 to FR-768; ADR 0028 D1, D2,
// D6; kernel.md's 006:T039 row) — a booking of several weekly times under concurrency, over the real
// tables as the application role, each world committed and removed afterwards through an OWNER
// connection:
//
//   - OVERLAPPING SETS AT ONCE. Two students of one teacher, one asking {Sunday, Tuesday}, the other
//     {Tuesday, Sunday, Thursday}, each pausing after its slots' lock until both have taken one (or
//     300 ms): exactly one group placed, the other refused SLOT_TAKEN naming a shared time, nothing of
//     it kept, no deadlock. Red first against M-w1 «no accounts' lock; each slot locked in its own
//     call, in the order asked» (a deadlock, 40P01).
//   - A DOUBLE TAP. One student asking the same two times twice at once: one group, the other
//     PREVIOUS_CHECKOUT, two active holds and one lead. Red first against M-w2 «the student's own
//     hold not refused» (SLOT_TAKEN).
//   - TWO TIMES ON ONE DAY AT ONCE. Two transactions writing a time on the same day of one enrollment:
//     the database keeps one (`enrollment_slots_one_per_day_key`, rule 95), the other refused by the index.
//     A pin of the migration's index: no code of this lane decides it.
//   - A SLOT'S EDIT AGAINST A HOLD OF SEVERAL TIMES. The hold first (held open): the teacher's move of
//     one of its times waits on the teacher's account, then reads it in use (SLOT_IN_USE). The edit
//     first (held open): the hold waits on the teacher's account, then reads the time inactive
//     (NOT_FOUND), nothing kept. Red first against M-w3 «no accounts' lock, no slots' lock».
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  confirmationPartiesOf,
  createCatalogUse,
  type HoldsStore,
  holdsStore,
  type HoldTerms,
  lockForConfirmation,
  placeHold,
  refuseEnrollment,
} from '../../apps/api/src/modules/booking/index.js';
import { createCatalogServices } from '../../apps/api/src/modules/catalog/index.js';
import { orderStandingsOf } from '../../apps/api/src/modules/payments/index.js';
import { makeupTimeBookingsOf } from '../../apps/api/src/modules/sessions/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import { piasters } from '../../packages/money/src/index.js';
import { bindStandInEgpView } from './pricing.fixtures.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindStandInEgpView();

const NO_PUSH = { record: async () => undefined };
const CAIRO = 'Africa/Cairo';
const DEADLOCK = '40P01';
const REPEATS = 5;
/** How long a placement waits at the barrier for the other before it goes on alone. */
const BARRIER_MS = 300;
const SILENT = createLogger({ level: 'fatal' });

let database: Database;
const users: string[] = [];
const subjects: string[] = [];

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 8,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await closeDatabase(database);
  if (users.length === 0) return;
  const owner = new pg.Client({
    connectionString: specDatabaseUrl('DATABASE_URL_OWNER'),
    connectionTimeoutMillis: 5_000,
  });
  await owner.connect();
  try {
    await owner.query('BEGIN');
    const enrollments =
      'SELECT id FROM "enrollments" WHERE teacher_user_id = ANY($1) OR student_user_id = ANY($1)';
    await owner.query(`DELETE FROM "enrollment_slots" WHERE enrollment_id IN (${enrollments})`, [
      users,
    ]);
    await owner.query(`DELETE FROM "enrollment_events" WHERE enrollment_id IN (${enrollments})`, [
      users,
    ]);
    await owner.query(
      'DELETE FROM "slot_holds" WHERE student_user_id = ANY($1) OR slot_id IN (SELECT id FROM "availability_slots" WHERE teacher_user_id = ANY($1))',
      [users],
    );
    await owner.query(
      'DELETE FROM "enrollments" WHERE teacher_user_id = ANY($1) OR student_user_id = ANY($1)',
      [users],
    );
    await owner.query('DELETE FROM "availability_slots" WHERE teacher_user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "packages" WHERE teacher_user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "teacher_profiles" WHERE user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "subjects" WHERE id = ANY($1)', [subjects]);
    await owner.query('DELETE FROM "users" WHERE id = ANY($1)', [users]);
    await owner.query('COMMIT');
  } finally {
    await owner.end();
  }
});

async function person(): Promise<string> {
  const { id } = await database.user.create({
    data: {
      email: `weekly-holds-${randomUUID()}@example.invalid`,
      gender: 'female',
      dateOfBirth: new Date('1990-01-01T00:00:00Z'),
      displayName: 'Probe person',
      preferredLanguage: 'ar',
      timezone: CAIRO,
      accountStatus: 'active',
    },
    select: { id: true },
  });
  users.push(id);
  return id;
}

interface World {
  readonly teacherId: string;
  readonly packageId: string;
  readonly subjectId: string;
  /** Sunday, Tuesday and Thursday 09:00 Cairo, 60 minutes. */
  readonly sunday: string;
  readonly tuesday: string;
  readonly thursday: string;
}

/** An approved, payable teacher with an ijazah programme package and three weekly times. */
async function world(): Promise<World> {
  const teacherId = await person();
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
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  subjects.push(subjectId);
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      track: 'ijazah_track',
      isProgramme: true,
      price30UsdCents: 500n,
      price45UsdCents: 600n,
      price60UsdCents: 700n,
      isActive: true,
    },
    select: { id: true },
  });
  const slot = async (dayOfWeek: number) =>
    (
      await database.availabilitySlot.create({
        data: {
          teacherUserId: teacherId,
          dayOfWeek,
          startTimeLocal: new Date('1970-01-01T09:00:00Z'),
          durationMinutes: 60,
          timezone: CAIRO,
          isActive: true,
        },
        select: { id: true },
      })
    ).id;
  return {
    teacherId,
    packageId,
    subjectId,
    sunday: await slot(0),
    tuesday: await slot(2),
    thursday: await slot(4),
  };
}

/** The hold's terms at the database's clock, the programme open and the weekly times on (cap 7). */
async function termsNow(): Promise<HoldTerms> {
  const [row] = await database.$queryRaw<{ at: Date }[]>`SELECT clock_timestamp() AS at`;
  if (row === undefined) throw new Error('no clock');
  return {
    now: row.at,
    ttlMinutes: 10,
    graceMinutes: 5,
    leadHours: 24,
    bufferWeeks: async () => 0,
    windowDays: async () => 14,
    programme: async () => ({
      open: true,
      assessmentPrice_piasters: piasters(20_000),
      assessmentDurationMinutes: 30,
    }),
    weeklyTimes: async () => ({ enabled: true, cap: 7 }),
  };
}

/** A barrier two placements meet at after their slots' lock; it opens alone after BARRIER_MS. */
function barrier(): { readonly arrive: () => Promise<void> } {
  let arrived = 0;
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    arrive: async () => {
      arrived += 1;
      if (arrived >= 2) open();
      await Promise.race([opened, new Promise((resolve) => setTimeout(resolve, BARRIER_MS))]);
    },
  };
}

/** Booking's store, pausing at `meet` once after the first `availability_slots` lock. */
function meetingStore(meet: ReturnType<typeof barrier>): HoldsStore {
  let met = false;
  return {
    ...holdsStore,
    lockRows: async (tx, table, ids) => {
      await holdsStore.lockRows(tx, table, ids);
      if (table !== 'availability_slots' || met) return;
      met = true;
      await meet.arrive();
    },
  };
}

const studentOf = (id: string) => ({ userId: id, gender: 'female' as RequesterGender });

function place(
  student: string,
  on: World,
  slotIds: readonly string[],
  terms: HoldTerms,
  store: HoldsStore = holdsStore,
) {
  return database.$transaction(
    (tx: Transaction) =>
      placeHold(
        tx,
        studentOf(student),
        { packageId: on.packageId, slotIds },
        {
          terms,
          orders: orderStandingsOf,
          notices: NO_PUSH,
          store,
        },
      ),
    { timeout: 30_000 },
  );
}

function codeOf(outcome: PromiseSettledResult<unknown>): string {
  if (outcome.status === 'fulfilled') return 'placed';
  const { reason } = outcome as PromiseRejectedResult;
  if (reason instanceof DomainError) return reason.code;
  // A unique violation answers its constraint's name, a deadlock its SQLSTATE.
  const message = String(reason);
  if (message.includes('enrollment_slots_one_per_day_key')) return 'one_per_day';
  return message.includes(DEADLOCK) ? DEADLOCK : message;
}

async function activeHoldsOf(studentUserId: string) {
  return database.slotHold.findMany({
    where: { studentUserId, releasedAt: null },
    select: { id: true, groupId: true, slotId: true },
  });
}

describe('overlapping sets of weekly times at once (kernel.md 006:T039; ADR 0028 D6)', () => {
  it('places one group and refuses the other SLOT_TAKEN on a shared time, keeping nothing of it, no deadlock', async () => {
    for (let round = 0; round < REPEATS; round += 1) {
      const on = await world();
      const [first, second] = [await person(), await person()];
      const terms = await termsNow();
      const meet = barrier();
      const outcomes = await Promise.allSettled([
        place(first, on, [on.sunday, on.tuesday], terms, meetingStore(meet)),
        place(second, on, [on.tuesday, on.sunday, on.thursday], terms, meetingStore(meet)),
      ]);
      const codes = outcomes.map(codeOf);
      expect(codes).not.toContain(DEADLOCK);
      expect(codes.toSorted()).toEqual(['SLOT_TAKEN', 'placed']);
      const refused = outcomes.find(({ status }) => status === 'rejected') as PromiseRejectedResult;
      const [taken] = (refused.reason as DomainError).details ?? [];
      expect([on.sunday, on.tuesday]).toContain(taken?.code);
      const winner = outcomes[0]?.status === 'fulfilled' ? first : second;
      const loser = winner === first ? second : first;
      expect(await activeHoldsOf(loser)).toEqual([]);
      const held = await activeHoldsOf(winner);
      expect(held).toHaveLength(winner === first ? 2 : 3);
      expect(new Set(held.map(({ groupId }) => groupId)).size).toBe(1);
    }
  });
});

describe('a double tap of several weekly times', () => {
  it('places one group and refuses the other PREVIOUS_CHECKOUT', async () => {
    for (let round = 0; round < REPEATS; round += 1) {
      const on = await world();
      const student = await person();
      const terms = await termsNow();
      const outcomes = await Promise.allSettled([
        place(student, on, [on.sunday, on.tuesday], terms),
        place(student, on, [on.sunday, on.tuesday], terms),
      ]);
      expect(outcomes.map(codeOf).toSorted()).toEqual(['PREVIOUS_CHECKOUT', 'placed']);
      const held = await activeHoldsOf(student);
      expect(held).toHaveLength(2);
      expect(held.filter(({ id, groupId }) => id === groupId)).toHaveLength(1);
    }
  });
});

describe('two times on one day of an enrollment at once (rule 95)', () => {
  it('keeps one and refuses the other by enrollment_slots_one_per_day_key', async () => {
    const on = await world();
    const student = await person();
    const { id: enrollmentId } = await database.enrollment.create({
      data: {
        studentUserId: student,
        teacherUserId: on.teacherId,
        packageId: on.packageId,
        slotId: on.sunday,
        snapshotPricePiasters: 20_000n,
        snapshotSessionCount: 1,
        snapshotDurationMinutes: 30,
        snapshotSubjectId: on.subjectId,
        snapshotSlotTimezone: CAIRO,
        status: 'pending_payment',
        purchasedAt: new Date('2026-10-04T07:00:00Z'),
        quotedFirstSessionLocalDate: new Date('2026-10-11T00:00:00Z'),
      },
      select: { id: true },
    });
    // Two Sunday rows: the world's Sunday and a second Sunday time.
    const { id: lateSunday } = await database.availabilitySlot.create({
      data: {
        teacherUserId: on.teacherId,
        dayOfWeek: 0,
        startTimeLocal: new Date('1970-01-01T18:00:00Z'),
        durationMinutes: 60,
        timezone: CAIRO,
        isActive: true,
      },
      select: { id: true },
    });
    const meet = barrier();
    const write = (slotId: string) =>
      database.$transaction(async (tx: Transaction) => {
        await tx.enrollmentSlot.create({
          data: { enrollmentId, slotId, dayOfWeek: 0, position: 1 },
        });
        await meet.arrive();
      });
    const outcomes = await Promise.allSettled([write(on.sunday), write(lateSunday)]);
    expect(outcomes.map(codeOf).toSorted()).toEqual(['one_per_day', 'placed']);
    expect(await database.enrollmentSlot.count({ where: { enrollmentId } })).toBe(1);
  });
});

// The confirm job's refusal of a group (ADR 0028 D2; the coordinator's hand-over from lane c2): the
// enrollment's active hold, read under `lockForConfirmation`'s locks, stands for its group, and the
// refusal releases every time of it. The conversion takes the group by the enrollment's id, which
// every time carries (Pay's `linkActiveGroup`, the re-hold), pinned by free-booking.spec.ts.
describe("the confirm job's refusal of a hold of several weekly times", () => {
  it('reads the group under the locks and releases every time of it slot_unavailable', async () => {
    const on = await world();
    const student = await person();
    const placed = await place(student, on, [on.tuesday, on.sunday], await termsNow());
    const { id: enrollmentId } = await database.enrollment.create({
      data: {
        studentUserId: student,
        teacherUserId: on.teacherId,
        packageId: on.packageId,
        slotId: on.sunday,
        snapshotPricePiasters: 20_000n,
        snapshotSessionCount: 1,
        snapshotDurationMinutes: 30,
        snapshotSubjectId: on.subjectId,
        snapshotSlotTimezone: CAIRO,
        status: 'pending_payment',
        purchasedAt: new Date('2026-10-04T07:00:00Z'),
        quotedFirstSessionLocalDate: new Date('2026-10-11T00:00:00Z'),
      },
      select: { id: true },
    });
    // Pay's link of the whole group, as `linkActiveGroup` writes it.
    await database.slotHold.updateMany({
      where: { groupId: placed.holdId },
      data: { enrollmentId },
    });
    const refused = await database.$transaction(
      async (tx: Transaction) => {
        const parties = await confirmationPartiesOf(tx, enrollmentId);
        if (parties === null) throw new Error('no parties');
        const locked = await lockForConfirmation(tx, parties, { orders: orderStandingsOf });
        const reason = await refuseEnrollment(tx, locked, 'slot_unavailable', {
          at: (await termsNow()).now,
          orders: orderStandingsOf,
          notices: NO_PUSH,
        });
        return { activeHoldId: locked.activeHoldId, reason };
      },
      { timeout: 30_000 },
    );
    expect(refused).toEqual({ activeHoldId: placed.holdId, reason: 'slot_unavailable' });
    expect(
      await database.slotHold.findMany({
        where: { groupId: placed.holdId },
        orderBy: { slotId: 'asc' },
        select: { slotId: true, releaseReason: true },
      }),
    ).toEqual(
      [on.tuesday, on.sunday]
        .toSorted()
        .map((slotId) => ({ slotId, releaseReason: 'slot_unavailable' })),
    );
    expect(await activeHoldsOf(student)).toEqual([]);
  });
});

/** The slots service as `main.ts` builds it, its transactions all `tx`. */
function slotsOn(tx: Transaction) {
  const on = new Proxy(database, {
    get: (target, member) =>
      member === '$transaction'
        ? (work: (inner: Transaction) => Promise<unknown>) => work(tx)
        : Reflect.get(target, member),
  }) as Database;
  return createCatalogServices({
    database: on,
    use: createCatalogUse({ settings: { read: async (_key, schema) => schema.parse(0) } }),
    idempotency: { run: (_request, effect) => on.$transaction(effect) },
    settings: {
      read: async (key, schema) =>
        key === 'makeup_times_minimum'
          ? schema.parse(2)
          : Promise.reject(new Error('no setting in this probe')),
    },
    makeupTimeBookings: { nextBookedOf: makeupTimeBookingsOf },
  }).slots;
}

/** Runs `first` on a transaction held open after it, then `second`, then lets `first` commit. */
async function heldFirst(
  first: (tx: Transaction) => Promise<unknown>,
  second: () => Promise<unknown>,
): Promise<{
  readonly first: PromiseSettledResult<unknown>;
  readonly second: PromiseSettledResult<unknown>;
  readonly waited: boolean;
}> {
  let ran: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    ran = resolve;
  });
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const held = database.$transaction(
    async (tx: Transaction) => {
      try {
        await first(tx);
      } finally {
        ran();
        await gate;
      }
    },
    { timeout: 30_000 },
  );
  await done;
  let finished = false;
  const after = second().finally(() => {
    finished = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  const waited = !finished;
  release();
  const [firstOutcome, secondOutcome] = await Promise.allSettled([held, after]);
  return { first: firstOutcome, second: secondOutcome, waited };
}

describe('a slot’s edit against a hold of several weekly times (kernel.md 006:T039)', () => {
  it('the hold first: the move waits, then reads the time in use SLOT_IN_USE', async () => {
    const on = await world();
    const student = await person();
    const terms = await termsNow();
    const raced = await heldFirst(
      (tx) =>
        placeHold(
          tx,
          studentOf(student),
          { packageId: on.packageId, slotIds: [on.sunday, on.tuesday] },
          { terms, orders: orderStandingsOf, notices: NO_PUSH },
        ),
      () =>
        database.$transaction((tx: Transaction) =>
          slotsOn(tx).update(on.teacherId, { slotId: on.tuesday, dayOfWeek: 3 }, SILENT),
        ),
    );
    expect(raced.waited).toBe(true);
    expect(codeOf(raced.first)).toBe('placed');
    expect(codeOf(raced.second)).toBe('SLOT_IN_USE');
    expect(
      (await database.availabilitySlot.findUniqueOrThrow({ where: { id: on.tuesday } })).dayOfWeek,
    ).toBe(2);
    expect(await activeHoldsOf(student)).toHaveLength(2);
  });

  it('the edit first: the hold waits, then reads the time inactive NOT_FOUND, nothing kept', async () => {
    const on = await world();
    const student = await person();
    const terms = await termsNow();
    const raced = await heldFirst(
      (tx) => slotsOn(tx).update(on.teacherId, { slotId: on.tuesday, isActive: false }, SILENT),
      () => place(student, on, [on.sunday, on.tuesday], terms),
    );
    expect(raced.waited).toBe(true);
    expect(codeOf(raced.first)).toBe('placed');
    expect(codeOf(raced.second)).toBe('NOT_FOUND');
    expect(await activeHoldsOf(student)).toEqual([]);
  });
});
