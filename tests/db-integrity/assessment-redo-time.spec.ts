// 002:T247 (batch DC-B; SRS DEC-118 as amended; the owner's answers of 2026-12-19 and 2026-12-22): the
// assessment's «did not happen» claim carrying its new time, over the real tables and the sessions
// services as `main.ts` binds them:
//   - the times it may name (`sessions.assessmentNotHeld.options`): the teacher's free make-up times
//     from `move_request_earliest_lead_hours` (24) ahead, inside `assessment_reschedule_days` (7);
//   - THE HOLD: the time is held on the programme until the answer; to every other reader (another
//     claim, the assessment's postponement, a move request, a make-up's booking) it is taken, and a
//     time any of them holds is refused to the claim, `SLOT_NOT_OFFERED`, nothing written;
//   - THE CLOSE: `first_session_lead_hours` (12) before the time when that is earlier than the
//     claim's 48 hours; from it the answer is refused and the hold holds nothing, with no sweep;
//   - AGREED: the make-up booked on the time once, in the agreement's transaction; a time stopped or
//     taken meanwhile leaves the agreement standing, the make-up offered as without a time, and the
//     answer says so (`timeUnavailable`);
//   - refused, or the programme closed: the time is free again;
//   - a claim naming no time (an installed app's) is taken and agreed to as before.
//
// HOW A RACE IS STAGED: a holder transaction takes the teacher's `users` row `FOR UPDATE`; the first
// path is seen waiting on a lock, then the second; the holder commits, and PostgreSQL grants the row
// in the order the two asked for it. Settings are the seed's. Every connection is the application role.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomBytes, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import {
  createMakeupBooking,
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
import { addHours, addMinutes, addSeconds, localDateIn } from '../../packages/time/src/index.js';
import { seededSettings } from '../seed/seeded-settings.js';
import {
  connectAsApplication,
  type Db,
  enrollmentValues,
  insertRow,
  makeOffer,
  makeUser,
} from './harness';

const CAIRO = 'Africa/Cairo';
const log = createLogger({ level: 'fatal' });
const noLive: LivePublisher = { afterCommit: () => undefined };
/** `first_session_lead_hours`, as seeded: the answer closes this long before the time. */
const LEAD_HOURS = 12;

let db: Db;
let holder: Db;
let database: Database;
let settings: SettingsReader;
let services: SessionsServices;
let servicesAt: (at: Date) => SessionsServices;

beforeAll(async () => {
  [db, holder] = await Promise.all([connectAsApplication(), connectAsApplication()]);
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  const seeded = await seededSettings();
  settings = {
    read: async (key, schema) =>
      schema.parse(key === OFFER_LIMIT ? offerLimitHours : seeded.get(key)),
  };
  const servicesOn = (clock?: () => Promise<Date>) =>
    createSessionsServices({
      notifications: { record: async () => undefined },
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
      ...(clock === undefined ? {} : { clock }),
    });
  services = servicesOn();
  servicesAt = (at) => servicesOn(async () => at);
});

afterAll(async () => {
  await Promise.all([db?.end(), holder?.end()]);
  if (database !== undefined) await closeDatabase(database);
});

/** A make-up time of the teacher's: the whole Cairo hour about `hours` from now, 60 minutes long. */
async function makeupTime(teacherId: string, hours: number): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO makeup_times (id, teacher_user_id, day_of_week, start_time_local,
                               duration_minutes, timezone, updated_at)
     SELECT gen_random_uuid(), $1, extract(dow FROM t.at)::int, t.at::time, 60, $3, now()
       FROM (SELECT date_trunc('hour', now() AT TIME ZONE $3) + make_interval(hours => $2::int
               -- never the day's last hour, whose session would end past midnight
               + CASE WHEN extract(hour FROM (now() AT TIME ZONE $3)
                                   + make_interval(hours => $2::int)) = 23 THEN 1 ELSE 0 END) AS at) t
     RETURNING id::text AS id`,
    [teacherId, hours, CAIRO],
  );
  return rows[0]!.id;
}

/** An approved male teacher with a make-up time about each of `hours` from now. */
async function teacherWith(...hours: readonly number[]) {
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
  const times: string[] = [];
  for (const ahead of hours) times.push(await makeupTime(offer.teacherId, ahead));
  return { offer, times };
}

type Offer = Awaited<ReturnType<typeof makeOffer>>;

/** A male student's confirmed enrollment with the teacher and its session 1, an hour long. */
async function enrolled(
  offer: Offer,
  session: { readonly startsAt: Date; readonly status: string; readonly programme: boolean },
) {
  const studentId = await makeUser(db, { gender: 'male' });
  const enrollmentId = await insertRow(db, 'enrollments', {
    ...enrollmentValues(offer, studentId),
    ...(session.programme ? { snapshot_track: 'ijazah_track', snapshot_session_count: 1 } : {}),
    status: 'confirmed',
    confirmed_at: '2026-10-04T07:05:00Z',
  });
  if (session.programme) {
    await db.query(
      `INSERT INTO programmes (enrollment_id, state, track, teacher_share_percent,
                               assessment_teacher_percent, half_release_percent, updated_at)
       VALUES ($1, 'awaiting_offer', 'ijazah_track', 70, 70, 25, now())`,
      [enrollmentId],
    );
  }
  const sessionId = await insertRow(db, 'sessions', {
    enrollment_id: enrollmentId,
    teacher_user_id: offer.teacherId,
    student_user_id: studentId,
    sequence_number: 1,
    scheduled_date_local: localDateIn(session.startsAt, CAIRO),
    scheduled_start_time_local: '09:00:00',
    timezone: CAIRO,
    scheduled_start_at: session.startsAt.toISOString(),
    scheduled_end_at: new Date(addMinutes(session.startsAt, 60)).toISOString(),
    status: session.status,
  });
  return { enrollmentId, studentId, sessionId, teacherId: offer.teacherId };
}

type Party = Awaited<ReturnType<typeof enrolled>>;

/** An assessment held `hoursAgo` hours before (each on an hour of its own for the teacher). */
const heldAssessment = (offer: Offer, hoursAgo = 2, status = 'done') =>
  enrolled(offer, {
    startsAt: new Date(addHours(new Date(), -hoursAgo)),
    status,
    programme: true,
  });

const key = () => `probe-${randomUUID()}`;

interface Pick {
  readonly makeupTimeId: string;
  readonly localDate: string;
}
const named = ({ makeupTimeId, localDate }: Pick): Pick => ({ makeupTimeId, localDate });

const timesOf = async (userId: string, sessionId: string) =>
  (await services.assessmentNotHeld.options({ userId }, { sessionId }, log)).times;

/** The first time a claim on the party's session may name. */
async function pickFor(party: Party) {
  const [first] = await timesOf(party.studentId, party.sessionId);
  if (first === undefined) throw new Error('no free make-up time for the claim');
  return first;
}

const claim = (userId: string, sessionId: string, time?: Pick, idempotencyKey = key()) =>
  services.assessmentNotHeld.claim(
    { userId },
    {
      sessionId,
      reason: 'انقطع الاتصال',
      ...(time === undefined ? {} : named(time)),
      idempotencyKey,
    },
    log,
    noLive,
  );

const answer = (
  userId: string,
  sessionId: string,
  given: 'agreed' | 'refused' = 'agreed',
  over = services,
  idempotencyKey = key(),
) =>
  over.assessmentNotHeld.answer(
    { userId },
    { sessionId, answer: given, idempotencyKey },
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
    return cause === undefined ? error.code : cause;
  }
}

/** The programme's claim and its held time, as stored. */
async function claimRowOf(enrollmentId: string) {
  const { rows } = await db.query<Record<string, string | null>>(
    `SELECT not_held_by::text AS by, not_held_answer::text AS answer,
            not_held_requested_makeup_time_id::text AS time,
            to_char(not_held_requested_date_local, 'YYYY-MM-DD') AS day,
            to_char(not_held_requested_start_time_local, 'HH24:MI') AS start,
            not_held_requested_timezone AS zone
       FROM programmes WHERE enrollment_id = $1`,
    [enrollmentId],
  );
  return rows[0];
}

/** The make-ups of `sessionId`, each start and status, and its remedy's. */
async function redoneOf(sessionId: string) {
  const makeups = await db.query<{ starts: Date; status: string }>(
    `SELECT scheduled_start_at AS starts, status::text AS status
       FROM sessions WHERE makeup_for_session_id = $1`,
    [sessionId],
  );
  const remedies = await db.query<{ status: string }>(
    'SELECT status::text AS status FROM session_remedies WHERE session_id = $1',
    [sessionId],
  );
  return {
    makeups: makeups.rows.map(({ starts, status }) => [starts.toISOString(), status]),
    remedies: remedies.rows.map(({ status }) => status),
  };
}

/** Resolves once at least `count` backends of this database wait on a lock; fails after ~6 s. */
async function seenWaiting(count: number): Promise<void> {
  for (let look = 0; look < 300; look += 1) {
    const { rows } = await db.query<{ waiting: string }>(
      `SELECT count(*)::text AS waiting FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (Number(rows[0]?.waiting ?? '0') >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`fewer than ${String(count)} backends waited on a lock`);
}

/** Both paths queued on the teacher's `users` row in this order, then let go (this file's head). */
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

/** 006:T079: hours after the assessment's end in which the offer may be sent; 0, the seed's, is open. */
const OFFER_LIMIT = 'programme_offer_limit_hours';
let offerLimitHours = 0;

/** 24 hours after the assessment's end: when the awaited offer closes under a limit of 24 (FR-743). */
async function offerWindowEndOf(sessionId: string): Promise<string | undefined> {
  const { rows } = await db.query<{ ends: Date }>(
    'SELECT scheduled_end_at AS ends FROM sessions WHERE id = $1',
    [sessionId],
  );
  const ends = rows[0]?.ends;
  return ends === undefined ? undefined : new Date(addHours(ends, 24)).toISOString();
}

/** The answer's close for a claim on a time starting at `startsAt`, when the time closes it. */
const closeOf = (startsAt: string) => new Date(addHours(new Date(startsAt), -LEAD_HOURS));

describe('the new times a claim may name (002:T247)', () => {
  it('each free one from 24 hours ahead inside the 7 days, nearest first, the same to both', async () => {
    const { offer, times } = await teacherWith(100, 20, 30);
    const party = await heldAssessment(offer);
    const student = await timesOf(party.studentId, party.sessionId);
    // The one 20 hours ahead is too near this week, and past the 7 days the next.
    expect(student.map(({ makeupTimeId }) => makeupTimeId)).toEqual([times[2], times[0]]);
    expect(await timesOf(offer.teacherId, party.sessionId)).toEqual(student);
  });

  it('none when no claim would be admitted now, or the teacher keeps none', async () => {
    const bare = await heldAssessment((await teacherWith()).offer);
    expect(await timesOf(bare.studentId, bare.sessionId)).toEqual([]);
    const { offer } = await teacherWith(30);
    const claimed = await heldAssessment(offer);
    await claim(claimed.studentId, claimed.sessionId);
    expect(await timesOf(claimed.studentId, claimed.sessionId)).toEqual([]);
  });
});

describe('the claim holds its new time until the answer (002:T247)', () => {
  it('stored on the programme, the answer closing 12 hours before it, shown to both', async () => {
    const { offer } = await teacherWith(30);
    const party = await heldAssessment(offer);
    const time = await pickFor(party);
    const { answerBy } = await claim(party.studentId, party.sessionId, time);
    expect(answerBy).toBe(closeOf(time.startsAt).toISOString());
    expect(await claimRowOf(party.enrollmentId)).toEqual({
      by: 'student',
      answer: null,
      time: time.makeupTimeId,
      day: time.localDate,
      start: time.startTimeLocal,
      zone: CAIRO,
    });
    for (const userId of [party.studentId, party.teacherId]) {
      const { notHeldClaim } = await services.get({ userId }, { sessionId: party.sessionId }, log);
      expect(notHeldClaim).toMatchObject({
        answerBy,
        requested: {
          localDate: time.localDate,
          startTimeLocal: time.startTimeLocal,
          startsAt: time.startsAt,
        },
      });
    }
  });

  it('48 hours after the claim when the time is further and no offer is awaited', async () => {
    const { offer } = await teacherWith(100);
    // The student's absence: the claim holds the outcome, so no offer window runs.
    const party = await heldAssessment(offer, 2, 'student_no_show');
    const done = await claim(party.studentId, party.sessionId, await pickFor(party));
    expect(done.answerBy).toBe(new Date(addHours(new Date(done.claimedAt), 48)).toISOString());
  });

  // Review 3, L2-3 (the owner, 2026-12-23), where a limit is set (006:T079, SRS DEC-183): 24 hours after
  // a held assessment's end, here the nearest.
  it('the end of the offer’s time when a limit is set and comes first', async () => {
    const { offer } = await teacherWith(100);
    const party = await heldAssessment(offer);
    const time = await pickFor(party);
    offerLimitHours = 24;
    try {
      const { answerBy } = await claim(party.studentId, party.sessionId, time);
      expect(answerBy).toBe(await offerWindowEndOf(party.sessionId));
    } finally {
      offerLimitHours = 0;
    }
  });

  it('its own 48 hours after a held assessment while the offer’s time is open (006:T079)', async () => {
    const { offer } = await teacherWith(100);
    const party = await heldAssessment(offer);
    const done = await claim(party.studentId, party.sessionId, await pickFor(party));
    expect(done.answerBy).toBe(new Date(addHours(new Date(done.claimedAt), 48)).toISOString());
  });

  it('a time not offered (another week’s, or one field alone) is refused, nothing written', async () => {
    const { offer, times } = await teacherWith(30);
    const party = await heldAssessment(offer);
    const makeupTimeId = times[0]!;
    const localDate = localDateIn(new Date(addHours(new Date(), 24 * 15)), CAIRO);
    expect(
      await outcomeOf(claim(party.studentId, party.sessionId, { makeupTimeId, localDate })),
    ).toBe('SLOT_NOT_OFFERED');
    expect(
      await outcomeOf(
        services.assessmentNotHeld.claim(
          { userId: party.studentId },
          { sessionId: party.sessionId, reason: 'سبب', makeupTimeId, idempotencyKey: key() },
          log,
          noLive,
        ),
      ),
    ).toBe('VALIDATION_FAILED');
    expect(await claimRowOf(party.enrollmentId)).toMatchObject({ by: null, time: null });
  });

  it('two claims at once on one time: the first holds it, the second is refused', async () => {
    const { offer } = await teacherWith(30);
    const [one, two] = [await heldAssessment(offer, 2), await heldAssessment(offer, 4)];
    const time = await pickFor(one);
    expect(
      await raceOnTeacher(
        offer.teacherId,
        () => claim(one.studentId, one.sessionId, time),
        () => claim(two.studentId, two.sessionId, time),
      ),
    ).toEqual(['answered', 'SLOT_NOT_OFFERED']);
    expect(await claimRowOf(two.enrollmentId)).toMatchObject({ by: null, time: null });
    expect(await timesOf(two.studentId, two.sessionId)).toEqual([]);
  });

  it('a claim and a move request on one time: whichever is first holds it', async () => {
    const ahead = { status: 'scheduled', programme: false };
    const move = (party: Party, time: Pick) =>
      services.cancellation.request(
        { userId: party.studentId },
        { sessionId: party.sessionId, ...named(time), idempotencyKey: key() },
        log,
        noLive,
      );
    for (const claimFirst of [true, false]) {
      const { offer } = await teacherWith(30);
      const party = await heldAssessment(offer);
      const mover = await enrolled(offer, {
        ...ahead,
        startsAt: new Date(addHours(new Date(), 60)),
      });
      const time = await pickFor(party);
      const claims = () => claim(party.studentId, party.sessionId, time);
      const moves = () => move(mover, time);
      expect(
        await raceOnTeacher(
          offer.teacherId,
          claimFirst ? claims : moves,
          claimFirst ? moves : claims,
        ),
      ).toEqual(['answered', 'SLOT_NOT_OFFERED']);
    }
  });

  it('a claim and a make-up’s booking on one time: whichever is first holds it', async () => {
    const enrollments = createEnrollmentSide({ settings });
    const book = (remedyId: string, time: Pick) =>
      database.$transaction((tx) =>
        createMakeupBooking({
          transactions: { run: (work) => work(tx) },
          enrollments,
          log,
          occurrences: createMakeupOccurrences({ enrollments, settings }),
        }).bookOnTime(tx, {
          remedyId,
          occurrence: named(time),
          operation: 'sessions.remedy.book',
        }),
      );
    for (const claimFirst of [true, false]) {
      const { offer } = await teacherWith(30, 80);
      const party = await heldAssessment(offer);
      const owed = await enrolled(offer, {
        startsAt: new Date(addHours(new Date(), -4)),
        status: 'teacher_no_show',
        programme: false,
      });
      const remedyId = await insertRow(db, 'session_remedies', {
        session_id: owed.sessionId,
        kind: 'makeup',
        status: 'proposed',
        offered_at: new Date(),
        choice_closes_at: new Date(addHours(new Date(), 24 * 7)),
        snapshot_answer_window_hours: 72,
        snapshot_first_session_lead_hours: LEAD_HOURS,
        placement: 'makeup_times',
      });
      const time = await pickFor(party);
      const claims = () => claim(party.studentId, party.sessionId, time);
      const books = () => book(remedyId, time);
      expect(
        await raceOnTeacher(
          offer.teacherId,
          claimFirst ? claims : books,
          claimFirst ? books : claims,
        ),
      ).toEqual(['answered', 'SLOT_NOT_OFFERED']);
    }
  });

  it('holds until its close, then nothing: the answer refused and the time offered again', async () => {
    const { offer } = await teacherWith(100);
    // Absent, so the outcome waits on the claim and an agreement is admitted past the offer's 24 h.
    const party = await heldAssessment(offer, 2, 'student_no_show');
    // Another assessment, postponed to a time after its own (review 3, L2-2): 75 hours ahead.
    const other = await enrolled(offer, {
      startsAt: new Date(addHours(new Date(), 75)),
      status: 'scheduled',
      programme: true,
    });
    const time = await pickFor(party);
    const { answerBy } = await claim(party.studentId, party.sessionId, time);
    const offeredAt = async (at: Date) =>
      (
        await servicesAt(at).assessmentPostponeOptions(
          { userId: other.studentId },
          { enrollmentId: other.enrollmentId },
          log,
        )
      ).times.map(({ startsAt }) => startsAt);
    // 48 hours after the claim, the time being further.
    const close = new Date(answerBy);
    const before = new Date(addSeconds(close, -1));
    expect(await offeredAt(before)).not.toContain(time.startsAt);
    expect(await offeredAt(close)).toContain(time.startsAt);
    expect(
      await outcomeOf(answer(offer.teacherId, party.sessionId, 'agreed', servicesAt(close))),
    ).toBe('not_held_window_passed');
    expect(
      await outcomeOf(answer(offer.teacherId, party.sessionId, 'agreed', servicesAt(before))),
    ).toBe('answered');
  });

  it('released by a refusal, and by the programme’s close', async () => {
    const { offer } = await teacherWith(30);
    const [one, two, three] = [
      await heldAssessment(offer, 2),
      await heldAssessment(offer, 4),
      await heldAssessment(offer, 6),
    ];
    const time = await pickFor(one);
    await claim(one.studentId, one.sessionId, time);
    expect(await timesOf(two.studentId, two.sessionId)).toEqual([]);
    await answer(offer.teacherId, one.sessionId, 'refused');
    expect(await timesOf(two.studentId, two.sessionId)).toEqual([time]);
    expect(await redoneOf(one.sessionId)).toEqual({ makeups: [], remedies: [] });

    await claim(two.studentId, two.sessionId, time);
    expect(await timesOf(three.studentId, three.sessionId)).toEqual([]);
    await db.query(
      `UPDATE programmes SET state = 'closed', closed_at = now() WHERE enrollment_id = $1`,
      [two.enrollmentId],
    );
    expect(await timesOf(three.studentId, three.sessionId)).toEqual([time]);
  });
});

describe('the agreement books the new time (002:T247)', () => {
  it('once, in its own transaction; two agreements at once leave one make-up', async () => {
    const { offer } = await teacherWith(30);
    const party = await heldAssessment(offer);
    const time = await pickFor(party);
    await claim(party.studentId, party.sessionId, time);
    const agree = () => answer(offer.teacherId, party.sessionId);
    expect(await raceOnTeacher(offer.teacherId, agree, agree)).toEqual([
      'answered',
      'not_held_once',
    ]);
    expect(await redoneOf(party.sessionId)).toEqual({
      makeups: [[time.startsAt, 'scheduled']],
      remedies: ['booked'],
    });
  });

  it('a retry of the claim or of the agreement with its key answers the first, written once', async () => {
    const { offer } = await teacherWith(30);
    const party = await heldAssessment(offer);
    const time = await pickFor(party);
    const [claimKey, answerKey] = [key(), key()];
    const claimed = await claim(party.studentId, party.sessionId, time, claimKey);
    expect(await claim(party.studentId, party.sessionId, time, claimKey)).toEqual(claimed);
    const agreed = await answer(offer.teacherId, party.sessionId, 'agreed', services, answerKey);
    expect(agreed.makeup?.startsAt).toBe(time.startsAt);
    expect(await answer(offer.teacherId, party.sessionId, 'agreed', services, answerKey)).toEqual(
      agreed,
    );
    expect((await redoneOf(party.sessionId)).makeups).toEqual([[time.startsAt, 'scheduled']]);
  });

  it('the time stopped or taken meanwhile: agreed, no make-up on it, the time chosen after', async () => {
    for (const lost of ['stopped', 'taken'] as const) {
      const { offer } = await teacherWith(30, 80);
      const party = await heldAssessment(offer);
      const time = await pickFor(party);
      await claim(party.studentId, party.sessionId, time);
      if (lost === 'stopped') {
        await db.query('UPDATE makeup_times SET deleted_at = now() WHERE id = $1', [
          time.makeupTimeId,
        ]);
      } else {
        await enrolled(offer, {
          startsAt: new Date(time.startsAt),
          status: 'scheduled',
          programme: false,
        });
      }
      const agreed = await answer(offer.teacherId, party.sessionId);
      expect(agreed).toMatchObject({ answer: 'agreed', timeUnavailable: true });
      expect(agreed.makeup).toBeUndefined();
      expect(await redoneOf(party.sessionId)).toEqual({ makeups: [], remedies: ['proposed'] });
    }
  });

  it('a claim naming no time is agreed to as before: the make-up offered, nothing said of a time', async () => {
    const { offer } = await teacherWith(30, 80);
    const party = await heldAssessment(offer);
    const { answerBy, claimedAt } = await claim(party.teacherId, party.sessionId);
    expect(answerBy).toBe(new Date(addHours(new Date(claimedAt), 48)).toISOString());
    const agreed = await answer(party.studentId, party.sessionId);
    expect(Object.keys(agreed).sort()).toEqual(['answer', 'answeredAt', 'sessionId']);
    expect(await redoneOf(party.sessionId)).toEqual({ makeups: [], remedies: ['proposed'] });
  });
});
