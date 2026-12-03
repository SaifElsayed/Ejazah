// 006:T039 of specs/006-programme (ADR 0028 D1, D6; SRS DEC-121; specs/004-sessions/contracts/kernel.md,
// the rows of the release, the restore and the make-up booking): an enrollment of two weekly times
// (`enrollment_slots`, a Sunday 09:00 and a Tuesday 18:00, both the teacher's, in Cairo) is held, on
// the paths that read the enrollment's slot, by every one of its times in one `lockRows` call.
//
// Each probe: transaction A takes the SECOND time's `availability_slots` row FOR UPDATE and stays
// open; the path runs in transaction B and is seen waiting on a lock by a watcher reading
// `pg_stat_activity`; A commits and B ends. On the code before 006:T039 each path locked only
// `enrollments.slot_id` (the first time), so B never waited («never waited on a lock», the red).
//
// - `enrollments.releaseSlot` (T070's core): waits, then answers its refusal (`slot_not_held`, the
//   enrollment is not closed);
// - `sessions.endEnrollment` releasing the slot (§H 44): waits, then refuses (no longer confirmed);
// - `sessions.restore`'s core (`restoreClosed`): waits, then refuses (the enrollment is not closed);
// - a make-up's booking (`bookOn`, which `sessions.remedy.accept`, `answerCounter` and the sweep
//   book through): waits, then books the proposal;
// - the confirm job (`lockForConfirmation`, the owner's approval of the outside files, §H 44): a
//   pending enrollment of a Thursday and a Sunday time, its order paid, waits on the Sunday time
//   (any backend seen blocked by A, the job opening its own transaction), then confirms.
//
// Committed rows, each probe a world of its own.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { confirmEnrollment } from '../../apps/api/src/jobs/confirm-enrollment';

import {
  createEnrollmentSide,
  createHeldSlotRelease,
} from '../../apps/api/src/modules/booking/index.js';
import { refundedOf } from '../../apps/api/src/modules/payments/index.js';
import {
  createEnrollmentEnd,
  createMakeupBooking,
  createRemedyOffer,
  createRestore,
} from '../../apps/api/src/modules/sessions/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import {
  connectAsApplication,
  type Db,
  enrollmentValues,
  insertRow,
  makeAdmin,
  makeOffer,
  makeUser,
} from './harness';
import { confirmationWorld, NOW, settings as worldSettings } from './confirmation-world';

const OPTIONS = { maxWait: 5_000, timeout: 20_000 };
const SILENT = { info: () => undefined, warn: () => undefined };

const SETTINGS: Record<string, number> = {
  slot_release_buffer_weeks: 0,
  enrollment_restore_window_days: 7,
  ban_restore_window_days: 14,
  idempotency_key_ttl_hours: 24,
  makeup_choice_window_days: 7,
  makeup_counter_answer_hours: 72,
  first_session_lead_hours: 24,
  makeup_times_minimum: 2,
  makeup_time_horizon_days: 14,
};
const settings: SettingsReader = {
  read: async (key, schema) => {
    if (!(key in SETTINGS)) throw new Error(`unexpected setting ${key}`);
    return schema.parse(SETTINGS[key]);
  },
};
const enrollments = createEnrollmentSide({ settings });

let db: Db;
let watcher: Db;
let database: Database;
let admin: string;

beforeAll(async () => {
  [db, watcher] = await Promise.all([connectAsApplication(), connectAsApplication()]);
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  admin = await makeAdmin(db);
});

afterAll(async () => {
  await Promise.all([db?.end(), watcher?.end()]);
  if (database !== undefined) await closeDatabase(database);
});

/**
 * A committed confirmed enrollment on the offer's Sunday 09:00 (`enrollments.slot_id`, position 1)
 * and a Tuesday 18:00 of the same teacher (position 2).
 */
async function twoTimes() {
  const offer = await makeOffer(db);
  const studentId = await makeUser(db);
  const id = await insertRow(db, 'enrollments', {
    ...enrollmentValues(offer, studentId),
    status: 'confirmed',
    confirmed_at: new Date('2026-10-04T07:01:00Z'),
  });
  const tuesday = await insertRow(db, 'availability_slots', {
    teacher_user_id: offer.teacherId,
    day_of_week: 2,
    start_time_local: '18:00:00',
    duration_minutes: 60,
    timezone: 'Africa/Cairo',
    is_active: true,
  });
  await insertRow(db, 'enrollment_slots', {
    enrollment_id: id,
    slot_id: offer.slotId,
    day_of_week: 0,
    position: 1,
  });
  await insertRow(db, 'enrollment_slots', {
    enrollment_id: id,
    slot_id: tuesday,
    day_of_week: 2,
    position: 2,
  });
  return { id, studentId, teacherId: offer.teacherId, sunday: offer.slotId, tuesday };
}

/** Resolves once backend `pid` waits on a lock; fails after about four seconds. */
async function seenWaiting(pid: number): Promise<void> {
  for (let look = 0; look < 200; look += 1) {
    const { rows } = await watcher.query<{ waiting: boolean }>(
      `SELECT wait_event_type = 'Lock' AS waiting FROM pg_stat_activity WHERE pid = $1`,
      [pid],
    );
    if (rows[0]?.waiting === true) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`backend ${String(pid)} never waited on a lock`);
}

/**
 * A holds `slotId`'s row FOR UPDATE and stays open; B runs `path` and is seen waiting; A commits.
 * Answers how B ended: its value, or what it threw.
 */
async function behindTheSlot<T>(
  slotId: string,
  path: (tx: Transaction) => Promise<T>,
): Promise<{ readonly value: T } | { readonly thrown: unknown }> {
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = (): void => undefined;
  const heldNow = new Promise<void>((resolve) => {
    held = resolve;
  });
  const a = database.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM availability_slots WHERE id = ${slotId}::uuid FOR UPDATE`;
    held();
    await released;
  }, OPTIONS);
  await Promise.race([heldNow, a]);
  let pidOfB = (_pid: number): void => undefined;
  const bStarted = new Promise<number>((resolve) => {
    pidOfB = resolve;
  });
  const b = database
    .$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      pidOfB(row?.pid ?? 0);
      return path(tx);
    }, OPTIONS)
    .then(
      (value) => ({ value }),
      (thrown: unknown) => ({ thrown }),
    );
  try {
    await seenWaiting(await bStarted);
  } finally {
    release();
    await a;
  }
  return b;
}

function causeOf(ended: { readonly value: unknown } | { readonly thrown: unknown }): unknown {
  if (!('thrown' in ended) || !(ended.thrown instanceof DomainError)) {
    throw new Error(`expected a refusal, got ${JSON.stringify(ended)}`);
  }
  return ended.thrown.details?.find(({ path }) => path === 'cause')?.code ?? ended.thrown.code;
}

describe('an enrollment of two weekly times is locked by every time (006:T039; ADR 0028 D6)', () => {
  it('enrollments.releaseSlot waits on the second time, then answers its refusal', async () => {
    const enrollment = await twoTimes();
    const release = createHeldSlotRelease({
      idempotency: new IdempotencyService({ store: new IdempotencyRepository(database), settings }),
      settings,
      log: SILENT,
    });
    const ended = await behindTheSlot(enrollment.tuesday, (tx) =>
      release.releaseSlot(tx, admin, {
        enrollmentId: enrollment.id,
        reason: 'تحرير الموعد',
        idempotencyKey: `release-${enrollment.id}`,
      }),
    );
    expect(causeOf(ended)).toBe('slot_not_held');
  });

  // The owner's approval of the outside files (§H 44): a direct end that releases the slot.
  it('sessions.endEnrollment with the slot released waits on the second time, then refuses', async () => {
    const enrollment = await twoTimes();
    await db.query(
      "UPDATE enrollments SET status = 'cancelled', cancellation_reason = 'admin' WHERE id = $1::uuid",
      [enrollment.id],
    );
    const ender = createEnrollmentEnd({
      enrollments,
      idempotency: new IdempotencyService({ store: new IdempotencyRepository(database), settings }),
      log: SILENT,
    });
    const ended = await behindTheSlot(enrollment.tuesday, (tx) =>
      ender.endEnrollment(tx, admin, {
        enrollmentId: enrollment.id,
        partyReason: 'تعذر استمرار الاشتراك',
        slot: 'release',
        cause: 'admin_ended',
        idempotencyKey: `end-${enrollment.id}`,
      }),
    );
    expect('thrown' in ended && ended.thrown instanceof DomainError).toBe(true);
  });

  it('the restore’s core waits on the second time, then refuses', async () => {
    const enrollment = await twoTimes();
    const restore = createRestore({
      enrollments,
      idempotency: new IdempotencyService({ store: new IdempotencyRepository(database), settings }),
      offers: createRemedyOffer({
        enrollments,
        settings,
        clock: async () => new Date('2026-11-10T08:00:00Z'),
        log: SILENT,
      }),
      settings,
      log: SILENT,
      clock: async () => new Date('2026-11-10T08:00:00Z'),
      payments: { refundedOf },
    });
    const ended = await behindTheSlot(enrollment.tuesday, (tx) =>
      restore.restoreClosed(tx, admin, enrollment.id, new Date('2026-11-10T08:00:00Z')),
    );
    expect('thrown' in ended && ended.thrown instanceof DomainError).toBe(true);
  });

  it('a make-up’s booking waits on the second time, then books the Sunday proposal', async () => {
    const enrollment = await twoTimes();
    const sessionId = await insertRow(db, 'sessions', {
      enrollment_id: enrollment.id,
      teacher_user_id: enrollment.teacherId,
      student_user_id: enrollment.studentId,
      sequence_number: 1,
      scheduled_date_local: '2026-10-11',
      scheduled_start_time_local: '09:00:00',
      timezone: 'Africa/Cairo',
      scheduled_start_at: '2026-10-11T06:00:00Z',
      scheduled_end_at: '2026-10-11T07:00:00Z',
      status: 'teacher_no_show',
    });
    const remedyId = await insertRow(db, 'session_remedies', {
      session_id: sessionId,
      kind: 'makeup',
      status: 'proposed',
      offered_at: '2026-11-01T08:00:00Z',
      choice_closes_at: '2026-11-08T08:00:00Z',
      snapshot_answer_window_hours: 72,
      snapshot_first_session_lead_hours: 24,
      proposed_date: '2026-12-06',
    });
    const booking = createMakeupBooking({
      transactions: { run: (work) => database.$transaction(work, OPTIONS) },
      enrollments,
      log: SILENT,
    });
    const ended = await behindTheSlot(enrollment.tuesday, (tx) =>
      booking.bookOn(tx, { remedyId, booking: 'proposal', operation: 'sessions.remedy.accept' }),
    );
    expect('value' in ended).toBe(true);
    const { rows } = await db.query<{ starts: string }>(
      `SELECT to_char(scheduled_start_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') AS starts
         FROM sessions WHERE makeup_for_session_id = $1::uuid`,
      [sessionId],
    );
    expect(rows).toEqual([{ starts: '2026-12-06T07:00' }]);
  });
});

describe('the confirm job locks every weekly time (006:T039; the owner’s §H 44)', () => {
  const { world, order } = confirmationWorld(() => database);

  it('waits on the second time, then confirms the enrollment', async () => {
    const made = await world();
    const sunday = await database.availabilitySlot.create({
      data: {
        teacherUserId: made.teacherId,
        dayOfWeek: 0,
        startTimeLocal: new Date('1970-01-01T18:00:00Z'),
        durationMinutes: 60,
        timezone: 'Africa/Cairo',
        isActive: true,
      },
      select: { id: true },
    });
    await database.enrollmentSlot.createMany({
      data: [
        { enrollmentId: made.enrollmentId, slotId: made.slotId, dayOfWeek: 4, position: 1 },
        { enrollmentId: made.enrollmentId, slotId: sunday.id, dayOfWeek: 0, position: 2 },
      ],
    });
    const paymentId = await order(made.enrollmentId);
    let release = (): void => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let heldBy = (_pid: number): void => undefined;
    const held = new Promise<number>((resolve) => {
      heldBy = resolve;
    });
    const a = database.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM availability_slots WHERE id = ${sunday.id}::uuid FOR UPDATE`;
      const [row] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      heldBy(row?.pid ?? 0);
      await released;
    }, OPTIONS);
    const pidOfA = await Promise.race([held, a.then(() => 0)]);
    const job = confirmEnrollment({
      database,
      settings: worldSettings,
      notices: { record: async () => undefined },
      clock: () => NOW,
    })
      .handle({ paymentId })
      .then(
        () => ({ done: true }),
        (thrown: unknown) => ({ thrown }),
      );
    try {
      await seenBlockedBy(pidOfA);
    } finally {
      release();
      await a;
    }
    expect(await job).toEqual({ done: true });
    const { rows } = await db.query<{ status: string }>(
      'SELECT status::text FROM enrollments WHERE id = $1::uuid',
      [made.enrollmentId],
    );
    expect(rows).toEqual([{ status: 'confirmed' }]);
  });
});

/** Resolves once some backend waits on a lock `pid` holds; fails after about four seconds. */
async function seenBlockedBy(pid: number): Promise<void> {
  for (let look = 0; look < 200; look += 1) {
    const { rows } = await watcher.query<{ blocked: boolean }>(
      'SELECT count(*) > 0 AS blocked FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))',
      [pid],
    );
    if (rows[0]?.blocked === true) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`no backend ever waited on ${String(pid)}`);
}
