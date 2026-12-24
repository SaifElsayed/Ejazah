// 003:T129 (SRS DEC-111, FR-PROFILE-4 and FR-PROFILE-9 as amended; B-MK's conflict check §2.3, Q-1
// (a), Q-7 (a), Q-11 (a); contracts/kernel.md, the make-up time's row) — a teacher's make-up times
// over the real tables, the services as `main.ts` builds them, sessions' port bound as it binds it.
//
// THE RACES (kernel.md's row). Every make-up time's write and `teacher.slots.create` lock the
// teacher's account, then `lockKey('teacher-slots', teacherId)`, and read what they decide on again
// under them, so the second of two writes at once waits, then reads the first's row:
//   - two creates on one time: the second is refused `SLOT_OVERLAP`;
//   - a weekly time and a make-up time on one time, in both orders: the second is refused
//     `SLOT_OVERLAP`;
//   - two deletes at the minimum (three kept, `makeup_times_minimum` 2): the second is refused
//     `CONFLICT` `makeup_times_minimum`;
//   - 003:T156 (SRS DEC-195): a long make-up time's delete and a weekly time as long, in both orders:
//     the second is refused.
// HOW A RACE IS STAGED, as `teacher-slots.spec.ts` stages it: transaction A writes and stays open;
// transaction B starts its write and is seen waiting on a lock by a watcher reading
// `pg_stat_activity`, so the order is the database's, not timing's; then A commits and B ends.
//
// Beside them: a time a `scheduled` make-up names is refused deletion `CONFLICT` `makeup_time_booked`
// and listed with that make-up's local date; a make-up no longer scheduled blocks nothing; the
// delete is a soft deletion at the database's clock. The rows are committed, each probe a teacher of
// its own; every connection is the application role.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createCatalogUse } from '../../apps/api/src/modules/booking/index.js';
import { createCatalogServices } from '../../apps/api/src/modules/catalog/index.js';
import { makeupTimeBookingsOf } from '../../apps/api/src/modules/sessions/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import { connectAsApplication, type Db, insertRow, makeSession, makeUser } from './harness';

let db: Db;
let watcher: Db;
let database: Database;

beforeAll(async () => {
  [db, watcher] = await Promise.all([connectAsApplication(), connectAsApplication()]);
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await Promise.all([db?.end(), watcher?.end()]);
  await closeDatabase(database);
});

const SILENT = createLogger({ level: 'fatal' });

/** Booking's port as `main.ts` binds it (T026), the release buffer at its default of 0 weeks. */
const use = createCatalogUse({ settings: { read: async (_key, schema) => schema.parse(0) } });

/**
 * The catalog services as `main.ts` builds them, `makeup_times_minimum` at the seed's 2. With `tx`,
 * every transaction they open is `tx` (the keyed create's included), so a race sees its waits on
 * the transaction it watches.
 */
function catalogOn(tx?: Transaction) {
  const on: Database =
    tx === undefined
      ? database
      : (new Proxy(database, {
          get: (target, member) =>
            member === '$transaction'
              ? (work: (inner: Transaction) => Promise<unknown>) => work(tx)
              : Reflect.get(target, member),
        }) as Database);
  return createCatalogServices({
    database: on,
    use,
    idempotency: { run: (_request, effect) => on.$transaction(effect) },
    settings: {
      read: async (key, schema) =>
        key === 'makeup_times_minimum'
          ? schema.parse(2)
          : Promise.reject(new Error(`no setting ${key} in this probe`)),
    },
    makeupTimeBookings: { nextBookedOf: makeupTimeBookingsOf },
  });
}

let keys = 0;
const key = () => `probe-makeup-key-${String((keys += 1)).padStart(8, '0')}-${String(Date.now())}`;

/** Resolves once backend `pid` waits on a lock; fails after about two seconds. */
async function seenWaiting(pid: number): Promise<void> {
  for (let look = 0; look < 100; look += 1) {
    const { rows } = await watcher.query<{ waiting: boolean }>(
      `SELECT wait_event_type = 'Lock' AS waiting FROM pg_stat_activity WHERE pid = $1`,
      [pid],
    );
    if (rows[0]?.waiting === true) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`backend ${String(pid)} never waited on a lock`);
}

const OPTIONS = { maxWait: 5_000, timeout: 15_000 };

/**
 * A runs `first` and stays open; B runs `second` and is seen waiting; A commits. Answers how B
 * ended: its value, or the code (and the cause, for a CONFLICT) of what it threw.
 */
async function race<T>(
  first: (tx: Transaction) => Promise<unknown>,
  second: (tx: Transaction) => Promise<T>,
): Promise<{ readonly value: T } | { readonly thrown: unknown }> {
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let ran = (): void => undefined;
  const firstRan = new Promise<void>((resolve) => {
    ran = resolve;
  });
  const a = database.$transaction(async (tx) => {
    await first(tx);
    ran();
    await released;
  }, OPTIONS);
  await Promise.race([firstRan, a]);
  let pidOfB = (_pid: number): void => undefined;
  const bStarted = new Promise<number>((resolve) => {
    pidOfB = resolve;
  });
  const b = database
    .$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      pidOfB(row?.pid ?? 0);
      return second(tx);
    }, OPTIONS)
    .then(
      (value) => ({ value }),
      (thrown: unknown) => {
        const { code, details } = thrown as {
          readonly code?: unknown;
          readonly details?: readonly { readonly code: string }[];
        };
        return {
          thrown:
            code === 'CONFLICT' ? `CONFLICT ${details?.[0]?.code ?? ''}` : (code ?? String(thrown)),
        };
      },
    );
  try {
    await seenWaiting(await bStarted);
  } finally {
    release();
    await a;
  }
  return b;
}

interface TimeColumns {
  day_of_week: number;
  start_time_local: string;
  deleted_at: Date | null;
}

async function timesOf(teacherId: string): Promise<TimeColumns[]> {
  const { rows } = await db.query<TimeColumns>(
    `SELECT day_of_week, start_time_local::text AS start_time_local, deleted_at
       FROM makeup_times WHERE teacher_user_id = $1 ORDER BY id`,
    [teacherId],
  );
  return rows;
}

async function slotCount(teacherId: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM availability_slots WHERE teacher_user_id = $1',
    [teacherId],
  );
  return rows[0]?.n ?? 0;
}

/** A kept Cairo make-up time of the teacher, written committed; its id. */
function keptTime(
  teacherId: string,
  dayOfWeek: number,
  startTimeLocal: string,
  durationMinutes = 60,
): Promise<string> {
  return insertRow(db, 'makeup_times', {
    teacher_user_id: teacherId,
    day_of_week: dayOfWeek,
    start_time_local: startTimeLocal,
    duration_minutes: durationMinutes,
    timezone: 'Africa/Cairo',
  });
}

const WEDNESDAY_EVENING = { dayOfWeek: 3, startTimeLocal: '20:00', durationMinutes: 60 } as const;
const WEDNESDAY_LATER = { dayOfWeek: 3, startTimeLocal: '20:30', durationMinutes: 30 } as const;

describe('two creates on one time leave one (kernel.md, the make-up time’s row)', () => {
  it('the second make-up time waits on the first, then reads it and is refused SLOT_OVERLAP', async () => {
    const teacherId = await makeUser(db);
    const ended = await race(
      (tx) =>
        catalogOn(tx).makeupTimes.create(
          teacherId,
          { ...WEDNESDAY_EVENING, idempotencyKey: key() },
          SILENT,
        ),
      (tx) =>
        catalogOn(tx).makeupTimes.create(
          teacherId,
          { ...WEDNESDAY_LATER, idempotencyKey: key() },
          SILENT,
        ),
    );
    expect(ended).toEqual({ thrown: 'SLOT_OVERLAP' });
    expect(await timesOf(teacherId)).toEqual([
      { day_of_week: 3, start_time_local: '20:00:00', deleted_at: null },
    ]);
  });
});

describe('a weekly time and a make-up time on one time leave one (Q-1 (a))', () => {
  it('a weekly slot waits on a make-up time’s create, then is refused SLOT_OVERLAP', async () => {
    const teacherId = await makeUser(db);
    await keptTime(teacherId, 5, '05:00:00', 60);
    await keptTime(teacherId, 5, '06:00:00', 60);
    const ended = await race(
      (tx) =>
        catalogOn(tx).makeupTimes.create(
          teacherId,
          { ...WEDNESDAY_EVENING, idempotencyKey: key() },
          SILENT,
        ),
      (tx) =>
        catalogOn(tx).slots.create(
          teacherId,
          { ...WEDNESDAY_LATER, idempotencyKey: key() },
          SILENT,
        ),
    );
    expect(ended).toEqual({ thrown: 'SLOT_OVERLAP' });
    expect(await slotCount(teacherId)).toBe(0);
    expect(await timesOf(teacherId)).toHaveLength(3);
  });

  it('a make-up time waits on a weekly slot’s create, then is refused SLOT_OVERLAP', async () => {
    const teacherId = await makeUser(db);
    await keptTime(teacherId, 5, '05:00:00', 60);
    await keptTime(teacherId, 5, '06:00:00', 60);
    const ended = await race(
      (tx) =>
        catalogOn(tx).slots.create(
          teacherId,
          { ...WEDNESDAY_EVENING, idempotencyKey: key() },
          SILENT,
        ),
      (tx) =>
        catalogOn(tx).makeupTimes.create(
          teacherId,
          { ...WEDNESDAY_LATER, idempotencyKey: key() },
          SILENT,
        ),
    );
    expect(ended).toEqual({ thrown: 'SLOT_OVERLAP' });
    expect(await slotCount(teacherId)).toBe(1);
    expect(await timesOf(teacherId)).toHaveLength(2);
  });

  it('refuses a weekly slot while fewer than the minimum are kept, CONFLICT makeup_times_required', async () => {
    const teacherId = await makeUser(db);
    await keptTime(teacherId, 5, '05:00:00', 30);
    await expect(
      catalogOn().slots.create(teacherId, { ...WEDNESDAY_EVENING, idempotencyKey: key() }, SILENT),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: [{ path: 'cause', code: 'makeup_times_required' }],
    });
    expect(await slotCount(teacherId)).toBe(0);
  });
});

describe('two deletes at the minimum leave the minimum (makeup_times_minimum 2)', () => {
  it('the second delete waits on the first, then counts two and is refused CONFLICT makeup_times_minimum', async () => {
    const teacherId = await makeUser(db);
    const monday = await keptTime(teacherId, 1, '16:00:00');
    const wednesday = await keptTime(teacherId, 3, '20:00:00');
    await keptTime(teacherId, 6, '16:00:00');
    const ended = await race(
      (tx) => catalogOn(tx).makeupTimes.delete(teacherId, { id: monday }, SILENT),
      (tx) => catalogOn(tx).makeupTimes.delete(teacherId, { id: wednesday }, SILENT),
    );
    expect(ended).toEqual({ thrown: 'CONFLICT makeup_times_minimum' });
    expect((await timesOf(teacherId)).map(({ deleted_at }) => deleted_at !== null)).toEqual([
      true,
      false,
      false,
    ]);
  });
});

describe('a weekly time and the delete of a make-up time as long as it (003:T156)', () => {
  const SUNDAY_HOUR = {
    dayOfWeek: 0,
    startTimeLocal: '10:00',
    durationMinutes: 60,
  } as const;
  /** Two make-up times of an hour and one of 30 minutes; the first long one's id. */
  async function keptTimes() {
    const teacherId = await makeUser(db);
    const long = await keptTime(teacherId, 1, '16:00:00', 60);
    await keptTime(teacherId, 3, '20:00:00', 60);
    await keptTime(teacherId, 6, '16:00:00', 30);
    return { teacherId, long };
  }

  it('the delete waits on the weekly time’s create, then is refused CONFLICT makeup_times_for_weekly', async () => {
    const { teacherId, long } = await keptTimes();
    const ended = await race(
      (tx) =>
        catalogOn(tx).slots.create(teacherId, { ...SUNDAY_HOUR, idempotencyKey: key() }, SILENT),
      (tx) => catalogOn(tx).makeupTimes.delete(teacherId, { id: long }, SILENT),
    );
    expect(ended).toEqual({ thrown: 'CONFLICT makeup_times_for_weekly' });
    expect((await timesOf(teacherId)).every(({ deleted_at }) => deleted_at === null)).toBe(true);
  });

  it('the weekly time waits on the delete, then is refused CONFLICT makeup_times_required', async () => {
    const { teacherId, long } = await keptTimes();
    const ended = await race(
      (tx) => catalogOn(tx).makeupTimes.delete(teacherId, { id: long }, SILENT),
      (tx) =>
        catalogOn(tx).slots.create(teacherId, { ...SUNDAY_HOUR, idempotencyKey: key() }, SILENT),
    );
    expect(ended).toEqual({ thrown: 'CONFLICT makeup_times_required' });
    expect(await slotCount(teacherId)).toBe(0);
  });
});

describe('a time a scheduled make-up names stays (Q-11 (a))', () => {
  /** A make-up of a fresh session, on the teacher's make-up time `timeId`, in `status`. */
  async function makeupOn(status: 'scheduled' | 'done') {
    const original = await makeSession(db);
    const timeId = await keptTime(original.teacherId, 3, '20:00:00');
    await keptTime(original.teacherId, 1, '16:00:00');
    await keptTime(original.teacherId, 6, '16:00:00');
    await insertRow(db, 'sessions', {
      enrollment_id: original.enrollmentId,
      teacher_user_id: original.teacherId,
      student_user_id: original.studentId,
      sequence_number: 2,
      scheduled_date_local: '2026-10-07',
      scheduled_start_time_local: '20:00:00',
      timezone: 'Africa/Cairo',
      scheduled_start_at: '2026-10-07T17:00:00Z',
      scheduled_end_at: '2026-10-07T18:00:00Z',
      status,
      makeup_for_session_id: original.sessionId,
      makeup_time_id: timeId,
    });
    return { teacherId: original.teacherId, timeId };
  }

  it('refuses the delete CONFLICT makeup_time_booked and lists the make-up’s local date', async () => {
    const { teacherId, timeId } = await makeupOn('scheduled');
    await expect(
      catalogOn().makeupTimes.delete(teacherId, { id: timeId }, SILENT),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: [{ path: 'cause', code: 'makeup_time_booked' }],
    });
    const listed = await catalogOn().makeupTimes.list(teacherId, 'male' as RequesterGender);
    expect(listed.times.find(({ id }) => id === timeId)).toMatchObject({
      nextBooked: '2026-10-07',
    });
    expect(listed.minimum).toBe(2);
    expect((await timesOf(teacherId)).every(({ deleted_at }) => deleted_at === null)).toBe(true);
  });

  it('takes the delete once the make-up is no longer scheduled, a soft deletion at the database’s clock', async () => {
    const { teacherId, timeId } = await makeupOn('done');
    await expect(
      catalogOn().makeupTimes.delete(teacherId, { id: timeId }, SILENT),
    ).resolves.toEqual({});
    // Written at the database's clock: set, and not later than the clock reads after it.
    const { rows } = await db.query<{ written: boolean }>(
      'SELECT deleted_at IS NOT NULL AND deleted_at <= clock_timestamp() AS written FROM makeup_times WHERE id = $1',
      [timeId],
    );
    expect(rows).toEqual([{ written: true }]);
  });
});
