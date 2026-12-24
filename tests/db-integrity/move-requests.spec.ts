// 004:T090 of specs/004-sessions (SRS DEC-132; FR-CANCEL-1 to FR-CANCEL-4 as amended; spec.md FR-456,
// FR-458, FR-515; ERD §5 `cancellation_requests`, changelog row 108) — the move request over the
// real tables, the sessions services as `main.ts` binds them:
//
//   - AN ACCEPTANCE BOOKS ITS MAKE-UP in its one transaction: the session `cancelled_by_agreement`,
//     the request `accepted` with its new time, a make-up session on that occurrence
//     (`makeup_for_session_id`, `makeup_time_id`, the session's month), its remedy `booked` on the
//     make-up times; the student's request (its time held from the sending) and the teacher's (the
//     student names it on accepting, written then). A held time no longer free at the acceptance is
//     refused `SLOT_NOT_OFFERED` with nothing written;
//   - TWO REQUESTS RACING FOR ONE OCCURRENCE of one teacher: the second waits on the teacher's
//     `users` row, reads the first's held time under it and is refused `SLOT_NOT_OFFERED`;
//   - A REQUEST RACING A MAKE-UP'S BOOKING of the same occurrence, both orders: the one after is
//     refused `SLOT_NOT_OFFERED`, never two holders of one time;
//   - THE WEEK: a party's second request on the enrollment in the week is refused `CONFLICT`
//     `weekly_limit` with nothing written, the first counted though it was declined; the other party
//     still asks; (004:T114, SRS DEC-197) one that lapsed with no answer is not counted, written
//     `expired` or not yet;
//   - THE TIME TO ANSWER (T114): a request 18 hours before its session is sent, one 17 hours before
//     refused, `moveOptions` saying `too_late`;
//   - 004:T090 (R3; the owner's B1 (a1) of 2026-12-14): AN ADMINISTRATOR'S WITHDRAWAL frees the
//     held time for another request at once, and a second withdrawal is refused with nothing
//     written; HIS RETURN TO THE COUNT lets the sender send another request in the same week; the
//     columns of both (migration `20261214150000_move_request_admin`) take all three or none, the
//     withdrawal only with its status, the return never on a pending request;
//   - THE REQUESTED TIME'S SCHEMA: the four columns all set or all absent, the time a real make-up
//     time (its foreign key), the reason optional.
//
// HOW A RACE IS STAGED: a holder transaction takes the teacher's `users` row `FOR UPDATE`; the first
// path is started and seen waiting on a lock, then the second; the holder commits, and PostgreSQL
// grants the row in the order the two asked for it (`session-postponement-races.spec.ts`). Every
// request and booking takes the teacher's row first (`row-lock.ts`), so it decides. The rows are
// committed, each probe with a world of its own; every connection is the application role.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomBytes, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import {
  createMakeupBooking,
  createMoveRequestsAdmin,
  createMakeupOccurrences,
  createSessionsServices,
  type SessionsServices,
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
import type { LivePublisher } from '../../apps/api/src/platform/live/live-publisher.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import { createVideoPort } from '../../apps/api/src/platform/ports/video/index.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import {
  addDays,
  addHours,
  addMinutes,
  addSeconds,
  localDateIn,
} from '../../packages/time/src/index.js';
import {
  attempt,
  connectAsApplication,
  type Db,
  enrollmentValues,
  inRollback,
  insertRow,
  makeAdmin,
  makeOffer,
  makeSession,
  makeUser,
  SQLSTATE,
} from './harness';
import { freeMoveTimes, giveMakeupTimes, MOVE_REQUEST_SEEDED, type MoveOption } from './move-times';

const NO_PUSH = { record: async () => undefined };
const CAIRO = 'Africa/Cairo';
const HOUR = 60 * 60;
const DAY = 24 * HOUR;

/** The seeded values (`prisma/seed.ts`), read through a fixed reader. */
const SEEDED: Record<string, unknown> = {
  early_join_lead_minutes: 15,
  // 004:T109: `sessions.get` says who is counted alone, by the attendance settings.
  join_window_minutes: 10,
  attendance_wait_minutes: 5,
  minimum_connection_seconds: 60,
  attendance_threshold_pct: 70,
  video_empty_timeout_seconds: 300,
  video_departure_timeout_seconds: 20,
  idempotency_key_ttl_hours: 24,
  first_session_lead_hours: 24,
  makeup_times_minimum: 2,
  makeup_time_horizon_days: 14,
  dispute_window_hours: 72,
  makeup_choice_window_days: 7,
  makeup_counter_answer_hours: 72,
  slot_release_buffer_weeks: 0,
  ...MOVE_REQUEST_SEEDED,
};
const settings: SettingsReader = { read: async (key, schema) => schema.parse(SEEDED[key]) };
const log = createLogger({ level: 'fatal' });
const noLive: LivePublisher = { afterCommit: () => undefined };

let db: Db;
let holder: Db;
let watcher: Db;
let database: Database;
let services: SessionsServices;

beforeAll(async () => {
  [db, holder, watcher] = await Promise.all([
    connectAsApplication(),
    connectAsApplication(),
    connectAsApplication(),
  ]);
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 6,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  services = createSessionsServices({
    notifications: NO_PUSH,
    transactions: transactionsOver(database),
    settings,
    video: createVideoPort({
      VIDEO_PROVIDER: 'fake',
      ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    }),
    enrollmentSide: createEnrollmentSide({ settings }),
    store: sessionsStore,
    idempotency: new IdempotencyService<Transaction>({
      store: new IdempotencyRepository(database),
      settings,
    }),
  });
});

afterAll(async () => {
  await Promise.all([db?.end(), holder?.end(), watcher?.end()]);
  if (database !== undefined) await closeDatabase(database);
});

/** An approved male teacher with his make-up-only times at 20:00 in Cairo every day. */
async function teacher() {
  const offer = await makeOffer(db);
  await insertRow(db, 'user_roles', {
    user_id: offer.teacherId,
    role: 'teacher',
    status: 'active',
  });
  await insertRow(db, 'teacher_profiles', {
    user_id: offer.teacherId,
    bio: 'Probe',
    qualification_summary: 'Probe',
    verification_status: 'approved',
    approved_at: '2026-10-01T00:00:00Z',
    application_status: 'approved',
    application_submitted_at: '2026-09-30T00:00:00Z',
    payout_verified_at: '2026-10-01T00:00:00Z',
  });
  await giveMakeupTimes(db, offer.teacherId);
  return offer;
}

type Offer = Awaited<ReturnType<typeof makeOffer>>;

/**
 * A new male student's confirmed enrollment with the teacher and one scheduled session of an hour
 * starting `startsInSeconds` from now.
 */
async function enrolled(offer: Offer, startsInSeconds = 2 * DAY) {
  const studentId = await makeUser(db, { gender: 'male' });
  const enrollmentId = await insertRow(db, 'enrollments', {
    ...enrollmentValues(offer, studentId),
    status: 'confirmed',
    confirmed_at: '2026-10-04T07:05:00Z',
  });
  const startsAt = new Date(addSeconds(new Date(), startsInSeconds));
  const sessionId = await insertRow(db, 'sessions', {
    enrollment_id: enrollmentId,
    teacher_user_id: offer.teacherId,
    student_user_id: studentId,
    sequence_number: 1,
    scheduled_date_local: localDateIn(startsAt, CAIRO),
    scheduled_start_time_local: '09:00:00',
    timezone: CAIRO,
    scheduled_start_at: startsAt.toISOString(),
    scheduled_end_at: new Date(addMinutes(startsAt, 60)).toISOString(),
    status: 'scheduled',
  });
  return { sessionId, enrollmentId, studentId, teacherId: offer.teacherId, startsAt };
}

type Party = Awaited<ReturnType<typeof enrolled>>;

/** T114: another scheduled session of `party`'s enrollment, starting `startsInSeconds` from now. */
async function makeSessionOf(party: Party, sequence: number, startsInSeconds: number) {
  const startsAt = new Date(addSeconds(new Date(), startsInSeconds));
  return insertRow(db, 'sessions', {
    enrollment_id: party.enrollmentId,
    teacher_user_id: party.teacherId,
    student_user_id: party.studentId,
    sequence_number: sequence,
    scheduled_date_local: localDateIn(startsAt, CAIRO),
    scheduled_start_time_local: '09:00:00',
    timezone: CAIRO,
    scheduled_start_at: startsAt.toISOString(),
    scheduled_end_at: new Date(addMinutes(startsAt, 60)).toISOString(),
    status: 'scheduled',
  });
}

/** T114: the sheet's read by `userId`. */
const optionsOf = (party: Party, userId: string) =>
  services.cancellation.moveOptions({ userId }, { sessionId: party.sessionId }, log);

const key = () => `probe-${randomUUID()}`;

const named = ({ makeupTimeId, localDate }: Pick<MoveOption, 'makeupTimeId' | 'localDate'>) => ({
  makeupTimeId,
  localDate,
});

/** The first free occurrence the student of `party` may move its session to. */
async function pickFor(party: Party): Promise<MoveOption> {
  const [first] = await freeMoveTimes(services, party.studentId, party.sessionId);
  if (first === undefined) throw new Error('no free make-up time to move the session to');
  return first;
}

/** A request by `userId`; the student's names `time`. */
const ask = (party: Party, userId: string, time?: MoveOption) =>
  services.cancellation.request(
    { userId },
    {
      sessionId: party.sessionId,
      ...(time === undefined ? {} : named(time)),
      idempotencyKey: key(),
    },
    log,
    noLive,
  );

/** An answer; the student accepting the teacher's request names `time`. */
const answer = (userId: string, requestId: string, accept: boolean, time?: MoveOption) =>
  services.cancellation.answer(
    { userId },
    { requestId, accept, ...(time === undefined ? {} : named(time)) },
    log,
    noLive,
  );

/** A call's refusal as its code and cause, or `answered`. */
async function outcomeOf(call: Promise<unknown>): Promise<unknown> {
  try {
    await call;
    return 'answered';
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    const cause = error.details?.find(({ path }) => path === 'cause')?.code;
    return cause === undefined ? { code: error.code } : { code: error.code, cause };
  }
}

/** Everything a move writes about `sessionId`, committed. */
async function writtenFor(sessionId: string) {
  const session = await db.query<{ status: string }>(
    'SELECT status::text AS status FROM sessions WHERE id = $1',
    [sessionId],
  );
  const requests = await db.query<{
    status: string;
    requested_makeup_time_id: string | null;
    requested_date_local: string | null;
    requested_start_time_local: string | null;
    requested_timezone: string | null;
  }>(
    `SELECT status::text AS status, requested_makeup_time_id::text,
            to_char(requested_date_local, 'YYYY-MM-DD') AS requested_date_local,
            requested_start_time_local::text, requested_timezone
       FROM cancellation_requests WHERE session_id = $1 ORDER BY id`,
    [sessionId],
  );
  const makeups = await db.query<{
    status: string;
    makeup_time_id: string | null;
    scheduled_start_at: Date;
    sequence_number: number;
    programme_month: number | null;
  }>(
    `SELECT status::text AS status, makeup_time_id::text, scheduled_start_at, sequence_number,
            programme_month
       FROM sessions WHERE makeup_for_session_id = $1 ORDER BY id`,
    [sessionId],
  );
  const remedies = await db.query<{ status: string; placement: string }>(
    'SELECT status::text AS status, placement::text AS placement FROM session_remedies WHERE session_id = $1',
    [sessionId],
  );
  const events = await db.query<{ kind: string }>(
    'SELECT kind::text AS kind FROM session_events WHERE session_id = $1 ORDER BY id',
    [sessionId],
  );
  return {
    session: session.rows[0]?.status,
    requests: requests.rows,
    makeups: makeups.rows,
    remedies: remedies.rows,
    events: events.rows.map(({ kind }) => kind),
  };
}

/** The requested columns as `writtenFor` reads them, for `time`. */
const requestedColumnsOf = (time: MoveOption) => ({
  requested_makeup_time_id: time.makeupTimeId,
  requested_date_local: time.localDate,
  requested_start_time_local: `${time.startTimeLocal}:00`,
  requested_timezone: time.timezone,
});

/** Resolves once at least `count` backends of this database wait on a lock; fails after ~6 s. */
async function seenWaiting(count: number): Promise<void> {
  for (let look = 0; look < 300; look += 1) {
    const { rows } = await watcher.query<{ waiting: string }>(
      `SELECT count(*)::text AS waiting FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (Number(rows[0]?.waiting ?? '0') >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`fewer than ${String(count)} backends waited on a lock`);
}

/**
 * `first` started and seen waiting on the teacher's `users` row the holder keeps, then `second`;
 * the holder released; both outcomes.
 */
async function raceOnTeacher(
  teacherId: string,
  first: () => Promise<unknown>,
  second: () => Promise<unknown>,
): Promise<[unknown, unknown]> {
  await holder.query('BEGIN');
  try {
    await holder.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [teacherId]);
    const one = outcomeOf(first());
    await seenWaiting(1);
    const two = outcomeOf(second());
    await seenWaiting(2);
    await holder.query('COMMIT');
    return [await one, await two];
  } catch (error) {
    await holder.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

describe('an accepted move books its make-up in its one transaction (FR-CANCEL-4 as amended)', () => {
  it('the student’s request: the session cancelled, the request accepted, the make-up on its held time, the remedy booked', async () => {
    const offer = await teacher();
    const party = await enrolled(offer);
    const time = await pickFor(party);
    const { requestId } = await ask(party, party.studentId, time);

    expect(await answer(party.teacherId, requestId, true)).toEqual({
      requestId,
      status: 'accepted',
      sessionStatus: 'cancelled_by_agreement',
    });
    expect(await writtenFor(party.sessionId)).toEqual({
      session: 'cancelled_by_agreement',
      requests: [{ status: 'accepted', ...requestedColumnsOf(time) }],
      makeups: [
        {
          status: 'scheduled',
          makeup_time_id: time.makeupTimeId,
          scheduled_start_at: new Date(time.startsAt),
          sequence_number: 2,
          // A moved session keeps its month: none on an enrollment of a package.
          programme_month: null,
        },
      ],
      remedies: [{ status: 'booked', placement: 'makeup_times' }],
      events: ['cancellation_requested', 'makeup_booked', 'cancellation_accepted'],
    });
  });

  it('the teacher’s request: the student names the time on accepting, and it is written with the acceptance', async () => {
    const offer = await teacher();
    const party = await enrolled(offer);
    const { requestId } = await ask(party, party.teacherId);
    const time = await pickFor(party);

    expect(await answer(party.studentId, requestId, true, time)).toMatchObject({
      status: 'accepted',
      sessionStatus: 'cancelled_by_agreement',
    });
    const written = await writtenFor(party.sessionId);
    expect(written.requests).toEqual([{ status: 'accepted', ...requestedColumnsOf(time) }]);
    expect(
      written.makeups.map(({ makeup_time_id, scheduled_start_at }) => [
        makeup_time_id,
        scheduled_start_at,
      ]),
    ).toEqual([[time.makeupTimeId, new Date(time.startsAt)]]);
    expect(written.remedies).toEqual([{ status: 'booked', placement: 'makeup_times' }]);
  });

  it('a held time taken by a session since: the acceptance refused SLOT_NOT_OFFERED, nothing written', async () => {
    const offer = await teacher();
    const party = await enrolled(offer);
    const time = await pickFor(party);
    const { requestId } = await ask(party, party.studentId, time);
    // Another of the teacher's students holds a session on that very time now.
    const other = await makeUser(db, { gender: 'male' });
    const otherEnrollment = await insertRow(db, 'enrollments', {
      ...enrollmentValues(offer, other),
      status: 'confirmed',
      confirmed_at: '2026-10-04T07:05:00Z',
    });
    const startsAt = new Date(time.startsAt);
    await insertRow(db, 'sessions', {
      enrollment_id: otherEnrollment,
      teacher_user_id: offer.teacherId,
      student_user_id: other,
      sequence_number: 1,
      scheduled_date_local: time.localDate,
      scheduled_start_time_local: '20:00:00',
      timezone: CAIRO,
      scheduled_start_at: startsAt.toISOString(),
      scheduled_end_at: new Date(addMinutes(startsAt, 60)).toISOString(),
      status: 'scheduled',
    });
    const before = await writtenFor(party.sessionId);

    expect(await outcomeOf(answer(party.teacherId, requestId, true))).toEqual({
      code: 'SLOT_NOT_OFFERED',
    });
    expect(await writtenFor(party.sessionId)).toEqual(before);
    expect(before).toMatchObject({
      session: 'scheduled',
      requests: [{ status: 'pending' }],
      makeups: [],
      remedies: [],
      events: ['cancellation_requested'],
    });
  });
});

describe('two requests racing for one occurrence of one teacher (FR-515)', () => {
  it('the second waits on the teacher’s row, reads the first’s held time and is refused SLOT_NOT_OFFERED', async () => {
    const offer = await teacher();
    const one = await enrolled(offer, 2 * DAY);
    const two = await enrolled(offer, 2 * DAY + 3 * HOUR);
    const [ones, twos] = await Promise.all([
      freeMoveTimes(services, one.studentId, one.sessionId),
      freeMoveTimes(services, two.studentId, two.sessionId),
    ]);
    const time = ones.find(({ makeupTimeId, localDate }) =>
      twos.some((other) => other.makeupTimeId === makeupTimeId && other.localDate === localDate),
    );
    if (time === undefined) throw new Error('no occurrence free for both');

    const [first, second] = await raceOnTeacher(
      offer.teacherId,
      () => ask(one, one.studentId, time),
      () => ask(two, two.studentId, time),
    );
    expect([first, second]).toEqual(['answered', { code: 'SLOT_NOT_OFFERED' }]);
    expect((await writtenFor(one.sessionId)).requests).toEqual([
      { status: 'pending', ...requestedColumnsOf(time) },
    ]);
    expect((await writtenFor(two.sessionId)).requests).toEqual([]);
  });
});

describe('a request racing a make-up’s booking of the same occurrence (DEC-111, FR-515)', () => {
  const enrollments = createEnrollmentSide({ settings });
  const occurrences = createMakeupOccurrences({ enrollments, settings });
  /** `sessions.remedy.book` on the make-up times, on a transaction of its own. */
  const book = (remedyId: string, time: MoveOption) =>
    database.$transaction((tx) =>
      createMakeupBooking({
        transactions: { run: (work) => work(tx) },
        enrollments,
        log,
        occurrences,
      }).bookOnTime(tx, {
        remedyId,
        occurrence: named(time),
        operation: 'sessions.remedy.book',
      }),
    );

  /** Another student of the teacher owed a make-up on the make-up times (a Teacher-No-Show). */
  async function owed(offer: Offer) {
    const studentId = await makeUser(db, { gender: 'male' });
    const enrollmentId = await insertRow(db, 'enrollments', {
      ...enrollmentValues(offer, studentId),
      status: 'confirmed',
      confirmed_at: '2026-10-04T07:05:00Z',
    });
    const endsAt = new Date(addHours(new Date(), -1));
    const sessionId = await insertRow(db, 'sessions', {
      enrollment_id: enrollmentId,
      teacher_user_id: offer.teacherId,
      student_user_id: studentId,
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
      offered_at: endsAt.toISOString(),
      choice_closes_at: new Date(addDays(endsAt, 7)).toISOString(),
      snapshot_answer_window_hours: 72,
      snapshot_first_session_lead_hours: 24,
      placement: 'makeup_times',
    });
    return { sessionId, remedyId };
  }

  it('the booking first: the request waits and is refused SLOT_NOT_OFFERED, nothing written', async () => {
    const offer = await teacher();
    const party = await enrolled(offer);
    const booking = await owed(offer);
    const time = await pickFor(party);
    const [booked, asked] = await raceOnTeacher(
      offer.teacherId,
      () => book(booking.remedyId, time),
      () => ask(party, party.studentId, time),
    );
    expect([booked, asked]).toEqual(['answered', { code: 'SLOT_NOT_OFFERED' }]);
    expect((await writtenFor(party.sessionId)).requests).toEqual([]);
    expect((await writtenFor(booking.sessionId)).makeups).toEqual([
      expect.objectContaining({ makeup_time_id: time.makeupTimeId }),
    ]);
  });

  it('the request first: the booking waits and is refused SLOT_NOT_OFFERED, the time held', async () => {
    const offer = await teacher();
    const party = await enrolled(offer);
    const booking = await owed(offer);
    const time = await pickFor(party);
    const [asked, booked] = await raceOnTeacher(
      offer.teacherId,
      () => ask(party, party.studentId, time),
      () => book(booking.remedyId, time),
    );
    expect([asked, booked]).toEqual(['answered', { code: 'SLOT_NOT_OFFERED' }]);
    expect((await writtenFor(party.sessionId)).requests).toEqual([
      { status: 'pending', ...requestedColumnsOf(time) },
    ]);
    expect((await writtenFor(booking.sessionId)).makeups).toEqual([]);
  });
});

describe('the week: one request per party per enrollment, counted whatever became of it (R4 (a))', () => {
  it('the student’s second request after a decline refused weekly_limit, nothing written; the teacher still asks', async () => {
    const offer = await teacher();
    const party = await enrolled(offer);
    const picked = await pickFor(party);
    const first = await ask(party, party.studentId, picked);
    await answer(party.teacherId, first.requestId, false);
    const before = await writtenFor(party.sessionId);

    expect(await outcomeOf(ask(party, party.studentId, picked))).toEqual({
      code: 'CONFLICT',
      cause: 'weekly_limit',
    });
    expect(await writtenFor(party.sessionId)).toEqual(before);
    expect((await ask(party, party.teacherId)).status).toBe('pending');
  });

  // 004:T114 (SRS DEC-197).
  it('a request that lapsed with no answer is not counted, pending past its lapse or expired; a declined one says when', async () => {
    const offer = await teacher();
    const party = await enrolled(offer);
    const lapsed = await makeSessionOf(party, 2, HOUR);
    for (const status of ['pending', 'expired']) {
      await insertRow(db, 'cancellation_requests', {
        session_id: lapsed,
        requested_by_user_id: party.studentId,
        status,
      });
    }
    const sent = await ask(party, party.studentId, await pickFor(party));
    expect(sent.status).toBe('pending');
    await answer(party.teacherId, sent.requestId, false);

    const read = await optionsOf(party, party.studentId);
    expect(read).toMatchObject({ available: false, options: [], unavailable: 'weekly_limit' });
    const { rows } = await db.query<{ next: Date }>(
      "SELECT date_trunc('second', created_at) + interval '7 days' AS next FROM cancellation_requests WHERE id = $1",
      [sent.requestId],
    );
    expect(read.nextRequestAt).toBe(rows[0]?.next.toISOString());
  });
});

describe('the time to answer: the notice and 6 hours before the session (T114, DEC-197)', () => {
  it('17 hours before, too late, nothing written; an hour more than 18, sent', async () => {
    const offer = await teacher();
    const late = await enrolled(offer, 17 * HOUR);
    expect(await optionsOf(late, late.teacherId)).toMatchObject({
      available: false,
      unavailable: 'too_late',
    });
    expect(await outcomeOf(ask(late, late.teacherId))).toEqual({ code: 'CANCELLATION_EXPIRED' });
    expect((await writtenFor(late.sessionId)).requests).toEqual([]);

    const inTime = await enrolled(await teacher(), 19 * HOUR);
    expect((await optionsOf(inTime, inTime.teacherId)).available).toBe(true);
    expect((await ask(inTime, inTime.teacherId)).status).toBe('pending');
  });
});

describe('the requested time’s schema (ERD §5, changelog row 108)', () => {
  /** A request row on `sessionId` with `extra` beside its required columns. */
  const insertRequest = (
    probe: Db,
    sessionId: string,
    by: string,
    extra: Record<string, unknown>,
  ) => {
    const columns = [
      'session_id',
      'requested_by_user_id',
      'status',
      'updated_at',
      ...Object.keys(extra),
    ];
    const values = [sessionId, by, 'pending', new Date(), ...Object.values(extra)];
    return attempt(
      probe,
      `INSERT INTO cancellation_requests (${columns.join(', ')})
       VALUES (${values.map((_, index) => `$${String(index + 1)}`).join(', ')})`,
      values,
    );
  };

  it('takes all four or none, refuses one alone, names a real make-up time, and takes no reason', async () => {
    await inRollback(db, async (probe) => {
      const session = await makeSession(probe);
      const [timeId] = await giveMakeupTimes(probe, session.teacherId);
      const all = {
        requested_makeup_time_id: timeId,
        requested_date_local: '2026-12-20',
        requested_start_time_local: '20:00:00',
        requested_timezone: CAIRO,
      };
      expect(
        await insertRequest(probe, session.sessionId, session.studentId, {
          requested_makeup_time_id: timeId,
        }),
      ).toBe(SQLSTATE.checkViolation);
      expect(
        await insertRequest(probe, session.sessionId, session.studentId, {
          ...all,
          requested_timezone: null,
        }),
      ).toBe(SQLSTATE.checkViolation);
      expect(
        await insertRequest(probe, session.sessionId, session.studentId, {
          ...all,
          requested_makeup_time_id: randomUUID(),
        }),
      ).toBe('23503');
      expect(await insertRequest(probe, session.sessionId, session.studentId, all)).toBeNull();
    });
    await inRollback(db, async (probe) => {
      const session = await makeSession(probe);
      // No reason and no time: a teacher's request.
      expect(await insertRequest(probe, session.sessionId, session.teacherId, {})).toBeNull();
    });
  });
});

// 004:T090 (R3; the owner's B1 (a1) of 2026-12-14): the administrator's withdrawal and return.
describe('an administrator’s withdrawal and return to the count (B1 (a1))', () => {
  const admin = () =>
    createMoveRequestsAdmin({
      enrollments: createEnrollmentSide({ settings }),
      idempotency: new IdempotencyService<Transaction>({
        store: new IdempotencyRepository(database),
        settings,
      }),
      log,
    });
  const withdraw = (adminId: string, requestId: string, idempotencyKey = key()) =>
    database.$transaction((tx: Transaction) =>
      admin().withdraw(tx, adminId, { requestId, reason: 'طلب مكرر', idempotencyKey }, noLive),
    );
  const giveBack = (adminId: string, requestId: string) =>
    database.$transaction((tx: Transaction) =>
      admin().returnToCount(
        tx,
        adminId,
        { requestId, reason: 'خطأ من النظام', idempotencyKey: key() },
        noLive,
      ),
    );
  const adminColumnsOf = async (requestId: string) =>
    (
      await db.query<{
        status: string;
        withdrawn: boolean;
        withdrawn_by: string | null;
        withdraw_reason: string | null;
        returned: boolean;
        returned_by: string | null;
        return_reason: string | null;
      }>(
        `SELECT status::text AS status, withdrawn_at IS NOT NULL AS withdrawn,
                withdrawn_by_admin_id::text AS withdrawn_by, withdraw_reason,
                returned_at IS NOT NULL AS returned, returned_by_admin_id::text AS returned_by,
                return_reason
           FROM cancellation_requests WHERE id = $1`,
        [requestId],
      )
    ).rows[0];

  it('a withdrawal frees the held time at once for another student’s request; a second is refused, nothing written', async () => {
    const offer = await teacher();
    const one = await enrolled(offer);
    const two = await enrolled(offer, 2 * DAY + 3 * HOUR);
    const time = await pickFor(one);
    const first = await ask(one, one.studentId, time);
    expect(await outcomeOf(ask(two, two.studentId, time))).toEqual({ code: 'SLOT_NOT_OFFERED' });
    const adminId = await makeAdmin(db);

    expect((await withdraw(adminId, first.requestId)).answer.status).toBe('withdrawn');
    expect(await adminColumnsOf(first.requestId)).toEqual({
      status: 'withdrawn',
      withdrawn: true,
      withdrawn_by: adminId,
      withdraw_reason: 'طلب مكرر',
      returned: false,
      returned_by: null,
      return_reason: null,
    });
    expect((await ask(two, two.studentId, time)).status).toBe('pending');

    const before = await adminColumnsOf(first.requestId);
    expect(await outcomeOf(withdraw(adminId, first.requestId))).toEqual({
      code: 'CONFLICT',
      cause: 'move_request_not_pending',
    });
    expect(await adminColumnsOf(first.requestId)).toEqual(before);
  });

  it('a replayed key answers the first withdrawal again, writing nothing more', async () => {
    const offer = await teacher();
    const party = await enrolled(offer);
    const sent = await ask(party, party.studentId, await pickFor(party));
    const adminId = await makeAdmin(db);
    const same = key();
    expect((await withdraw(adminId, sent.requestId, same)).replayed).toBe(false);
    expect((await withdraw(adminId, sent.requestId, same)).replayed).toBe(true);
  });

  it('a return lets the sender ask again in the same week; a pending one and a second return are refused', async () => {
    const offer = await teacher();
    const party = await enrolled(offer);
    const picked = await pickFor(party);
    const first = await ask(party, party.studentId, picked);
    const adminId = await makeAdmin(db);
    expect(await outcomeOf(giveBack(adminId, first.requestId))).toEqual({
      code: 'CONFLICT',
      cause: 'move_request_pending',
    });
    await answer(party.teacherId, first.requestId, false);
    expect(await outcomeOf(ask(party, party.studentId, picked))).toEqual({
      code: 'CONFLICT',
      cause: 'weekly_limit',
    });

    expect((await giveBack(adminId, first.requestId)).answer).toEqual({
      requestId: first.requestId,
      enrollmentId: party.enrollmentId,
      status: 'declined',
      returned: true,
    });
    expect(await adminColumnsOf(first.requestId)).toMatchObject({
      status: 'declined',
      returned: true,
      returned_by: adminId,
      return_reason: 'خطأ من النظام',
    });
    expect(await outcomeOf(giveBack(adminId, first.requestId))).toEqual({
      code: 'CONFLICT',
      cause: 'move_request_returned',
    });
    expect((await ask(party, party.studentId, await pickFor(party))).status).toBe('pending');
  });

  it('the columns: three or none each, the withdrawal only with its status, the return never on a pending one', async () => {
    await inRollback(db, async (probe) => {
      const session = await makeSession(probe);
      const adminId = await makeAdmin(probe);
      const at = new Date();
      const row = (extra: Record<string, unknown>) => {
        const values = {
          session_id: session.sessionId,
          requested_by_user_id: session.teacherId,
          status: 'expired',
          updated_at: at,
          ...extra,
        };
        const columns = Object.keys(values);
        return attempt(
          probe,
          `INSERT INTO cancellation_requests (${columns.join(', ')})
           VALUES (${columns.map((_, index) => `$${String(index + 1)}`).join(', ')})`,
          Object.values(values),
        );
      };
      const withdrawn = {
        withdrawn_at: at,
        withdrawn_by_admin_id: adminId,
        withdraw_reason: 'سبب',
      };
      const returned = { returned_at: at, returned_by_admin_id: adminId, return_reason: 'سبب' };
      expect(await row({ status: 'withdrawn' })).toBe(SQLSTATE.checkViolation);
      expect(await row(withdrawn)).toBe(SQLSTATE.checkViolation);
      expect(await row({ ...withdrawn, status: 'withdrawn', withdraw_reason: null })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(await row({ ...withdrawn, status: 'withdrawn', withdraw_reason: '' })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(await row({ ...returned, status: 'pending' })).toBe(SQLSTATE.checkViolation);
      expect(await row({ ...returned, return_reason: null })).toBe(SQLSTATE.checkViolation);
      expect(await row({ ...returned, returned_by_admin_id: randomUUID() })).toBe('23503');
      expect(await row({ ...withdrawn, ...returned, status: 'withdrawn' })).toBeNull();
      expect(await row(returned)).toBeNull();
    });
  });
});
