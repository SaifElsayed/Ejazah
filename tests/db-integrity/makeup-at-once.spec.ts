// 003:T130 and 003:T131 of specs/003-booking (SRS DEC-111, FR-MAKEUP-1 and FR-MAKEUP-3 as amended;
// B-MK's conflict check §2.3 and §2.4; contracts/kernel.md, the rows «a make-up booked at once on a
// make-up time» and «dispute raised» as amended) — the races of a make-up booked at once and of a
// teacher's dispute withdrawing it, over the real tables, the services as `main.ts` builds them.
//
// HOW A RACE IS STAGED, as `makeup-times.spec.ts` stages it: transaction A takes its locks and writes
// and stays open; transaction B starts and is seen waiting on a lock by a watcher reading
// `pg_stat_activity` (the order is the database's, not timing's); then A commits and B ends, deciding
// on what A committed because it reads everything again under its locks:
//   - two students on one occurrence: B is refused `SLOT_NOT_OFFERED` (taken), one make-up written;
//   - a booking against the time's delete, both orders: the delete after it is refused `CONFLICT`
//     `makeup_time_booked`, the booking after it `SLOT_NOT_OFFERED`;
//   - one student's make-ups with two teachers on one instant: the second is refused
//     `SLOT_NOT_OFFERED` (the student busy), never two sessions of hers at once;
//   - a teacher's dispute against the booking it withdraws: the raise waits on the booking's locks,
//     then withdraws the make-up just booked, its remedy `held`;
//   - a teacher's dispute against his joining of the make-up's room (the make-up's start, 8c): the
//     raise waits on the event's key-share of his account, then is refused `NOT_DISPUTABLE`.
// Every instant is relative to the database's clock now: the make-up times are 20:00 in Cairo on
// every day of the week, the occurrence booked the one three days ahead (past the 24-hour lead,
// inside the 14-day horizon). Each probe a teacher of its own; every connection the application role.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createCatalogUse,
  createEnrollmentSide,
} from '../../apps/api/src/modules/booking/index.js';
import { createCatalogServices } from '../../apps/api/src/modules/catalog/index.js';
import {
  createMakeupBooking,
  createMakeupOccurrences,
  createSessionsServices,
  makeupFallbacksOf,
  makeupTimeBookingsOf,
  sessionsStore,
} from '../../apps/api/src/modules/sessions/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import {
  addDays,
  addHours,
  dateColumnOf,
  localDateIn,
  resolveLocalDateTime,
} from '../../packages/time/src/index.js';
import {
  connectAsApplication,
  type Db,
  enrollmentValues,
  insertRow,
  makeOffer,
  makeUser,
} from './harness';

const CAIRO = 'Africa/Cairo';
const OPTIONS = { maxWait: 5_000, timeout: 20_000 };
const SEEDED: Record<string, unknown> = {
  dispute_window_hours: 72,
  idempotency_key_ttl_hours: 24,
  first_session_lead_hours: 24,
  makeup_times_minimum: 2,
  makeup_time_horizon_days: 14,
  makeup_choice_window_days: 7,
  makeup_counter_answer_hours: 72,
  slot_release_buffer_weeks: 0,
  // Round 2: `sessions.get` reads the room's early opening (seeded 15).
  early_join_lead_minutes: 15,
  // 004:T109: `sessions.get` says who is counted alone, by the attendance settings.
  join_window_minutes: 10,
  attendance_wait_minutes: 5,
  minimum_connection_seconds: 60,
  attendance_threshold_pct: 70,
};
const settings: SettingsReader = { read: async (key, schema) => schema.parse(SEEDED[key]) };
const SILENT = createLogger({ level: 'fatal' });
const NO_PUSH = { record: async () => undefined };

let db: Db;
let other: Db;
let watcher: Db;
let database: Database;

beforeAll(async () => {
  [db, other, watcher] = await Promise.all([
    connectAsApplication(),
    connectAsApplication(),
    connectAsApplication(),
  ]);
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 6,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await Promise.all([db?.end(), other?.end(), watcher?.end()]);
  if (database !== undefined) await closeDatabase(database);
});

const enrollments = createEnrollmentSide({ settings });
const occurrences = createMakeupOccurrences({ enrollments, settings });
/** The booking on `tx`, as `sessions.remedy.book` runs it. */
const bookOn = (tx: Transaction, remedyId: string, makeupTimeId: string, localDate: string) =>
  createMakeupBooking({
    transactions: { run: (work) => work(tx) },
    enrollments,
    log: SILENT,
    occurrences,
  }).bookOnTime(tx, {
    remedyId,
    occurrence: { makeupTimeId, localDate },
    operation: 'sessions.remedy.book',
  });

/** The catalog services with every transaction they open being `tx` (or their own). */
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
    use: createCatalogUse({ settings }),
    idempotency: { run: (_request, effect) => on.$transaction(effect) },
    settings,
    makeupTimeBookings: { nextBookedOf: makeupTimeBookingsOf },
  });
}

/** The sessions services as `main.ts` binds them (the raise). */
function sessionsServices() {
  return createSessionsServices({
    notifications: NO_PUSH,
    transactions: transactionsOver(database),
    settings,
    video: {} as never,
    enrollmentSide: enrollments,
    store: sessionsStore,
    idempotency: new IdempotencyService<Transaction>({
      store: new IdempotencyRepository(database),
      settings,
    }),
  });
}

async function pidOf(tx: Transaction): Promise<number> {
  const [row] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
  return row?.pid ?? 0;
}

/** Resolves once another backend of this database waits on a lock; fails after about four seconds. */
async function someWaiting(): Promise<void> {
  for (let look = 0; look < 200; look += 1) {
    const { rows } = await watcher.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE wait_event_type = 'Lock' AND datname = current_database() AND pid <> pg_backend_pid()`,
    );
    if ((rows[0]?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('no backend waited on a lock');
}

function signal(): { readonly give: () => void; readonly given: Promise<void> } {
  let give = (): void => undefined;
  const given = new Promise<void>((resolve) => {
    give = resolve;
  });
  return { give, given };
}

/** What a call threw: a domain error's code (and cause), else rethrown. */
async function outcomeOf(call: Promise<unknown>): Promise<unknown> {
  try {
    return { value: await call };
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    const cause = error.details?.find(({ path }) => path === 'cause')?.code;
    return cause === undefined ? { code: error.code } : { code: error.code, cause };
  }
}

/**
 * A runs `first` on its transaction and stays open; B runs `second` (its own transaction) and is seen
 * waiting; A commits; answers B's outcome.
 */
async function race(
  first: (tx: Transaction) => Promise<unknown>,
  second: () => Promise<unknown>,
  waiting: (pidOfA: number) => Promise<void> = () => someWaiting(),
): Promise<unknown> {
  const release = signal();
  const held = signal();
  let pidA = 0;
  const a = database.$transaction(async (tx) => {
    pidA = await pidOf(tx);
    await first(tx);
    held.give();
    await release.given;
  }, OPTIONS);
  await held.given;
  const b = outcomeOf(second());
  await waiting(pidA);
  release.give();
  await a;
  return b;
}

/** Now and the occurrence three days ahead: its local date and day, 20:00 in Cairo. */
async function dates() {
  const { rows } = await db.query<{ now: Date }>('SELECT clock_timestamp() AS now');
  const now = rows[0]?.now ?? new Date();
  const localDate = localDateIn(new Date(addDays(now, 3)), CAIRO);
  const startsAt = new Date(
    resolveLocalDateTime({ localDate, localTime: '20:00:00', timezone: CAIRO }).startsAt,
  );
  return { now, localDate, day: dateColumnOf(localDate).getUTCDay(), startsAt };
}

/** An approved, published teacher with a make-up time at 20:00 Cairo on each day of the week. */
async function teacherWithTimes() {
  const offer = await makeOffer(db);
  await insertRow(db, 'teacher_profiles', {
    user_id: offer.teacherId,
    bio: 'Probe',
    qualification_summary: 'Probe',
    verification_status: 'approved',
    application_status: 'approved',
    payout_verified_at: '2026-10-01T00:00:00Z',
  });
  const times: string[] = [];
  for (let day = 0; day < 7; day += 1) {
    times.push(
      await insertRow(db, 'makeup_times', {
        teacher_user_id: offer.teacherId,
        day_of_week: day,
        start_time_local: '20:00:00',
        duration_minutes: 60,
        timezone: CAIRO,
        updated_at: new Date(),
      }),
    );
  }
  return { offer, times };
}

/**
 * A confirmed enrollment of `studentId` (a new male student if absent) with the teacher, and a
 * Teacher-No-Show ended `endedHoursAgo` hours ago (an hour by default; one session of a party at a
 * time) owed a remedy on the make-up times.
 */
async function owed(
  offer: Awaited<ReturnType<typeof makeOffer>>,
  studentId?: string,
  endedHoursAgo = 1,
) {
  const student = studentId ?? (await makeUser(db, { gender: 'male' }));
  const enrollmentId = await insertRow(db, 'enrollments', {
    ...enrollmentValues(offer, student),
    status: 'confirmed',
    confirmed_at: '2026-10-04T07:05:00Z',
  });
  const endsAt = new Date(addHours(new Date(), -endedHoursAgo));
  const sessionId = await insertRow(db, 'sessions', {
    enrollment_id: enrollmentId,
    teacher_user_id: offer.teacherId,
    student_user_id: student,
    sequence_number: 1,
    scheduled_date_local: localDateIn(endsAt, CAIRO),
    scheduled_start_time_local: '09:00:00',
    timezone: CAIRO,
    scheduled_start_at: new Date(addHours(endsAt, -1)).toISOString(),
    scheduled_end_at: endsAt.toISOString(),
    status: 'teacher_no_show',
  });
  const remedyId = await insertRow(db, 'session_remedies', {
    session_id: sessionId,
    kind: 'makeup',
    status: 'proposed',
    offered_at: new Date(addHours(endsAt, 1)).toISOString(),
    choice_closes_at: new Date(addDays(endsAt, 7)).toISOString(),
    snapshot_answer_window_hours: 72,
    snapshot_first_session_lead_hours: 24,
    placement: 'makeup_times',
  });
  return { enrollmentId, sessionId, remedyId, studentId: student };
}

/** The make-ups of `sessionId` and the remedy's status, committed. */
async function committed(sessionId: string, remedyId: string) {
  const makeups = await db.query<{ status: string; makeup_time_id: string | null }>(
    `SELECT status::text AS status, makeup_time_id FROM sessions
      WHERE makeup_for_session_id = $1::uuid ORDER BY id`,
    [sessionId],
  );
  const remedy = await db.query<{ status: string }>(
    'SELECT status::text AS status FROM session_remedies WHERE id = $1::uuid',
    [remedyId],
  );
  return { makeups: makeups.rows, remedy: remedy.rows[0]?.status };
}

describe('a make-up booked at once on a make-up time, its races (003:T130)', () => {
  it('two students on one occurrence: the second waits on the teacher’s key, then is refused SLOT_NOT_OFFERED', async () => {
    const { offer, times } = await teacherWithTimes();
    const [one, two] = [await owed(offer), await owed(offer, undefined, 3)];
    const { localDate, day } = await dates();
    const time = times[day] ?? '';
    const second = await race(
      (tx) => bookOn(tx, one.remedyId, time, localDate),
      () => database.$transaction((tx) => bookOn(tx, two.remedyId, time, localDate), OPTIONS),
    );
    expect(second).toEqual({ code: 'SLOT_NOT_OFFERED' });
    expect(await committed(one.sessionId, one.remedyId)).toEqual({
      makeups: [{ status: 'scheduled', makeup_time_id: time }],
      remedy: 'booked',
    });
    expect(await committed(two.sessionId, two.remedyId)).toEqual({
      makeups: [],
      remedy: 'proposed',
    });
  });

  it('a delete after a booking of the time is refused CONFLICT makeup_time_booked', async () => {
    const { offer, times } = await teacherWithTimes();
    const one = await owed(offer);
    const { localDate, day } = await dates();
    const time = times[day] ?? '';
    const deleted = await race(
      (tx) => bookOn(tx, one.remedyId, time, localDate),
      () => catalogOn().makeupTimes.delete(offer.teacherId, { id: time }, SILENT),
    );
    expect(deleted).toEqual({ code: 'CONFLICT', cause: 'makeup_time_booked' });
  });

  it('a booking after the time’s delete is refused SLOT_NOT_OFFERED, nothing written', async () => {
    const { offer, times } = await teacherWithTimes();
    const one = await owed(offer);
    const { localDate, day } = await dates();
    const time = times[day] ?? '';
    const bookedAfter = await race(
      (tx) => catalogOn(tx).makeupTimes.delete(offer.teacherId, { id: time }, SILENT),
      () => database.$transaction((tx) => bookOn(tx, one.remedyId, time, localDate), OPTIONS),
    );
    expect(bookedAfter).toEqual({ code: 'SLOT_NOT_OFFERED' });
    expect(await committed(one.sessionId, one.remedyId)).toEqual({
      makeups: [],
      remedy: 'proposed',
    });
  });

  it('one student’s make-ups with two teachers on one instant: the second waits on her account, then is refused SLOT_NOT_OFFERED', async () => {
    const first = await teacherWithTimes();
    const secondTeacher = await teacherWithTimes();
    const withFirst = await owed(first.offer);
    const withSecond = await owed(secondTeacher.offer, withFirst.studentId, 3);
    const { localDate, day } = await dates();
    const refused = await race(
      (tx) => bookOn(tx, withFirst.remedyId, first.times[day] ?? '', localDate),
      () =>
        database.$transaction(
          (tx) => bookOn(tx, withSecond.remedyId, secondTeacher.times[day] ?? '', localDate),
          OPTIONS,
        ),
    );
    expect(refused).toEqual({ code: 'SLOT_NOT_OFFERED' });
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM sessions WHERE student_user_id = $1::uuid AND status = 'scheduled'`,
      [withFirst.studentId],
    );
    expect(rows[0]?.n).toBe(1);
  });
});

describe('a teacher’s dispute against the make-up, its races (003:T131)', () => {
  it('against the booking: the raise waits on its locks, then withdraws the make-up just booked, the remedy held', async () => {
    const { offer, times } = await teacherWithTimes();
    const one = await owed(offer);
    const { localDate, day } = await dates();
    const raised = await race(
      (tx) => bookOn(tx, one.remedyId, times[day] ?? '', localDate),
      () =>
        sessionsServices().raiseDispute(
          { userId: offer.teacherId },
          {
            sessionId: one.sessionId,
            reason: 'حضرتُ ولم يحضر الطالب',
            idempotencyKey: `probe-${randomUUID()}`,
          },
          SILENT,
        ),
    );
    expect(raised).toMatchObject({ value: { status: 'open' } });
    expect(await committed(one.sessionId, one.remedyId)).toEqual({
      makeups: [{ status: 'makeup_withdrawn', makeup_time_id: times[day] }],
      remedy: 'held',
    });
    const { rows } = await db.query<{ kind: string }>(
      `SELECT kind::text AS kind FROM session_events
        WHERE session_id IN (SELECT id FROM sessions WHERE makeup_for_session_id = $1::uuid)`,
      [one.sessionId],
    );
    expect(rows.map(({ kind }) => kind)).toEqual(['makeup_withdrawn']);
  });

  it('against his joining of the make-up’s room: the raise waits on the event, then is refused NOT_DISPUTABLE makeup_attended', async () => {
    const { offer, times } = await teacherWithTimes();
    const one = await owed(offer);
    const { localDate, day } = await dates();
    await database.$transaction(
      (tx) => bookOn(tx, one.remedyId, times[day] ?? '', localDate),
      OPTIONS,
    );
    const { rows } = await db.query<{ id: string }>(
      'SELECT id FROM sessions WHERE makeup_for_session_id = $1::uuid',
      [one.sessionId],
    );
    const makeupId = rows[0]?.id ?? '';
    // A: the provider's `joined` event, its insert key-sharing the teacher's account, left open.
    await other.query('BEGIN');
    await other.query(
      `INSERT INTO session_participant_events
         (session_id, user_id, event_type, connection_ref, occurred_at, provider_event_id)
       VALUES ($1::uuid, $2::uuid, 'joined', $3, clock_timestamp(), $4)`,
      [makeupId, offer.teacherId, `conn-${randomUUID()}`, `evt-${randomUUID()}`],
    );
    const raise = outcomeOf(
      sessionsServices().raiseDispute(
        { userId: offer.teacherId },
        {
          sessionId: one.sessionId,
          reason: 'حضرتُ ولم يحضر الطالب',
          idempotencyKey: `probe-${randomUUID()}`,
        },
        SILENT,
      ),
    );
    await someWaiting();
    await other.query('COMMIT');
    expect(await raise).toEqual({ code: 'NOT_DISPUTABLE', cause: 'makeup_attended' });
    expect(await committed(one.sessionId, one.remedyId)).toEqual({
      makeups: [{ status: 'scheduled', makeup_time_id: times[day] }],
      remedy: 'booked',
    });
  });

  // Round 2, item 7 (a), 2026-11-29: `sessions.get` offers what the raise admits (8c), read over the
  // real `session_participant_events` (`attendedMakeupsOf`).
  it('sessions.get offers the teacher no raise once he joined the make-up’s room, the student still one', async () => {
    const { offer, times } = await teacherWithTimes();
    const one = await owed(offer);
    const { localDate, day } = await dates();
    await database.$transaction(
      (tx) => bookOn(tx, one.remedyId, times[day] ?? '', localDate),
      OPTIONS,
    );
    const { rows } = await db.query<{ id: string }>(
      'SELECT id FROM sessions WHERE makeup_for_session_id = $1::uuid',
      [one.sessionId],
    );
    const offered = async (userId: string) =>
      (await sessionsServices().get({ userId }, { sessionId: one.sessionId }, SILENT))
        .canRaiseDispute;
    expect(await offered(offer.teacherId)).toBe(true);
    await db.query(
      `INSERT INTO session_participant_events
         (session_id, user_id, event_type, connection_ref, occurred_at, provider_event_id)
       VALUES ($1::uuid, $2::uuid, 'joined', $3, clock_timestamp(), $4)`,
      [rows[0]?.id ?? '', offer.teacherId, `conn-${randomUUID()}`, `evt-${randomUUID()}`],
    );
    expect(await offered(offer.teacherId)).toBe(false);
    expect(await offered(one.studentId)).toBe(true);
  });
});

// PR #164 r1 Minor 2 (a) (the owner's «تمام موافق», 2026-11-29): a proposal remedy's `accept` racing
// the teacher's dispute raise on its session. The accept first: the raise waits on its locks, then
// withdraws the make-up just booked, the remedy `held`. The raise first: the accept waits on its
// locks, then reads the session `disputed` under them and is refused `REMEDY_NOT_OPEN`, nothing
// written. Never a make-up booked during the dispute.
describe('a proposal’s accept against the teacher’s dispute raise (PR #164 r1 Minor 2)', () => {
  /** The sessions services with every transaction they open being `tx`. */
  function sessionsServicesOn(tx: Transaction) {
    const on = new Proxy(database, {
      get: (target, member) =>
        member === '$transaction'
          ? (work: (inner: Transaction) => Promise<unknown>) => work(tx)
          : Reflect.get(target, member),
    }) as Database;
    return createSessionsServices({
      notifications: NO_PUSH,
      transactions: transactionsOver(on),
      settings,
      video: {} as never,
      enrollmentSide: enrollments,
      store: sessionsStore,
      idempotency: new IdempotencyService<Transaction>({
        store: new IdempotencyRepository(on),
        settings,
      }),
    });
  }

  /** A Teacher-No-Show owed a proposal remedy on the enrollment's slot, three days ahead. */
  async function owedProposal() {
    const { offer } = await teacherWithTimes();
    const one = await owed(offer);
    const { localDate } = await dates();
    await db.query(
      `UPDATE session_remedies SET placement = 'proposal', proposed_date = $2::date
        WHERE id = $1::uuid`,
      [one.remedyId, localDate],
    );
    return { offer, one };
  }

  const raiseOn = (sessionId: string) => ({
    sessionId,
    reason: 'حضرتُ ولم يحضر الطالب',
    idempotencyKey: `probe-${randomUUID()}`,
  });

  it('the accept first: the raise waits on its locks, then withdraws the make-up just booked, the remedy held', async () => {
    const { offer, one } = await owedProposal();
    const raised = await race(
      (tx) =>
        sessionsServicesOn(tx).remedy.accept(
          { userId: one.studentId },
          { sessionId: one.sessionId },
          SILENT,
        ),
      () =>
        sessionsServices().raiseDispute(
          { userId: offer.teacherId },
          raiseOn(one.sessionId),
          SILENT,
        ),
    );
    expect(raised).toMatchObject({ value: { status: 'open' } });
    expect(await committed(one.sessionId, one.remedyId)).toEqual({
      makeups: [{ status: 'makeup_withdrawn', makeup_time_id: null }],
      remedy: 'held',
    });
  });

  it('the raise first: the accept waits on its locks, then is refused REMEDY_NOT_OPEN, nothing written', async () => {
    const { offer, one } = await owedProposal();
    const accepted = await race(
      (tx) =>
        sessionsServicesOn(tx).raiseDispute(
          { userId: offer.teacherId },
          raiseOn(one.sessionId),
          SILENT,
        ),
      () =>
        sessionsServices().remedy.accept(
          { userId: one.studentId },
          { sessionId: one.sessionId },
          SILENT,
        ),
    );
    expect(accepted).toEqual({ code: 'REMEDY_NOT_OPEN' });
    expect(await committed(one.sessionId, one.remedyId)).toEqual({
      makeups: [],
      remedy: 'proposed',
    });
  });
});

// 003:T134 (the owner's Q-p-3 (a) of 2026-11-29): the teacher record's fallbacks, sessions' read: his
// sessions' remedies placed on the proposal with a reason, offered since the lookback's start, newest
// first, bounded; another teacher's, an older one and one on the make-up times left out.
describe('the teacher record’s fallbacks over the real tables (003:T134)', () => {
  it('answers his fallbacks since the start, newest first, at most the limit', async () => {
    const { offer } = await teacherWithTimes();
    const other = await teacherWithTimes();
    const since = new Date(addDays(new Date(), -30));
    const fellBack = async (
      remedyId: string,
      reason: string | null,
      offeredAt: Date,
      placement = 'proposal',
    ) =>
      db.query(
        `UPDATE session_remedies SET placement = $2::remedy_placement,
           fallback_reason = $3::remedy_fallback_reason, offered_at = $4::timestamptz,
           choice_closes_at = $4::timestamptz + interval '7 days', proposed_date = '2040-01-01'
         WHERE id = $1::uuid`,
        [remedyId, placement, reason, offeredAt.toISOString()],
      );
    const newer = await owed(offer, undefined, 1);
    const older = await owed(offer, undefined, 3);
    const outside = await owed(offer, undefined, 5);
    const onTimes = await owed(offer, undefined, 7);
    const theirs = await owed(other.offer);
    await fellBack(newer.remedyId, 'no_free_occurrence', new Date(addDays(new Date(), -1)));
    await fellBack(older.remedyId, 'too_few_times', new Date(addDays(new Date(), -2)));
    await fellBack(outside.remedyId, 'too_few_times', new Date(addDays(new Date(), -31)));
    await fellBack(onTimes.remedyId, null, new Date(addDays(new Date(), -1)), 'makeup_times');
    await fellBack(theirs.remedyId, 'too_few_times', new Date(addDays(new Date(), -1)));
    const all = await database.$transaction((tx) =>
      makeupFallbacksOf(tx, offer.teacherId, since, 10),
    );
    expect(
      all.items.map(({ remedyId, reason, enrollmentId }) => [remedyId, reason, enrollmentId]),
    ).toEqual([
      [newer.remedyId, 'no_free_occurrence', newer.enrollmentId],
      [older.remedyId, 'too_few_times', older.enrollmentId],
    ]);
    expect(all.total).toBe(2);
    const one = await database.$transaction((tx) =>
      makeupFallbacksOf(tx, offer.teacherId, since, 1),
    );
    expect(one.items.map(({ remedyId }) => remedyId)).toEqual([newer.remedyId]);
    // Round 2: the total counts every one in the lookback, never capped by the page.
    expect(one.total).toBe(2);
  });
});
