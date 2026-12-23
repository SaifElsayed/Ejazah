// 002:T247 (batch DC-A; SRS DEC-118 as amended 2026-12-19; the owner's round 2, 2 and his answers (1)
// and (2) of 2026-12-19): the assessment's postponement in one step, over the real tables. The
// request names the new time, one free occurrence of the teacher's make-up times inside the window
// (after the booked start, from now + `first_session_lead_hours` to the booked start +
// `assessment_reschedule_days`: review 3, L2-2), and the postponement and
// the make-up on that time are one request:
//   - the times the sheet offers (`sessions.assessmentPostponeOptions`): none when the teacher keeps
//     none; some, nearest first, each long enough for the session; only inside the window (a weekly
//     make-up time's next week is not offered);
//   - a pick inside the window: the assessment `postponed`, the make-up `scheduled` on the pick, its
//     remedy `booked`, the programme's postponement instant written, all in one request;
//   - a pick outside the window, or one another session of the teacher holds: `SLOT_NOT_OFFERED`,
//     nothing written (the assessment still `scheduled`, no postponement, the programme unmarked);
//   - two postponements at once on one time (two students of one teacher): one takes it, the other is
//     refused `SLOT_NOT_OFFERED` under the teacher's `users` row, which both take first; the teacher
//     keeps one session there.
// The race is staged by the database, not by timing: a holder takes the teacher's `users` row, both
// requests are seen waiting on a lock, then the holder commits. Settings are the seed's
// (`seeded-settings.ts`: CI migrates and never seeds). Every connection is the application role.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomBytes, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import {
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
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import type { LivePublisher } from '../../apps/api/src/platform/live/live-publisher.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import { createVideoPort } from '../../apps/api/src/platform/ports/video/index.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { addMinutes, addSeconds } from '../../packages/time/src/index.js';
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
const NO_PUSH = { record: async () => undefined };
const HOUR = 60 * 60;
const log = createLogger({ level: 'fatal' });
const noLive: LivePublisher = { afterCommit: () => undefined };

let db: Db;
let holder: Db;
let database: Database;
let services: SessionsServices;

beforeAll(async () => {
  [db, holder] = await Promise.all([connectAsApplication(), connectAsApplication()]);
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  const seeded = await seededSettings();
  const settings: SettingsReader = { read: async (key, schema) => schema.parse(seeded.get(key)) };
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
  await Promise.all([db?.end(), holder?.end()]);
  if (database !== undefined) await closeDatabase(database);
});

/** The Cairo date `days` from the database's clock now, `YYYY-MM-DD`. */
async function cairoDateIn(days: number): Promise<string> {
  const { rows } = await db.query<{ day: string }>(
    `SELECT to_char((now() AT TIME ZONE $1)::date + $2::int, 'YYYY-MM-DD') AS day`,
    [CAIRO, days],
  );
  const day = rows[0]?.day;
  if (day === undefined) throw new Error('no date read');
  return day;
}

/** The weekday (0 = Sunday) of the Cairo date `days` from the database's clock now. */
async function cairoWeekdayIn(days: number): Promise<number> {
  const { rows } = await db.query<{ dow: number }>(
    `SELECT extract(dow FROM (now() AT TIME ZONE $1)::date + $2::int)::int AS dow`,
    [CAIRO, days],
  );
  const dow = rows[0]?.dow;
  if (dow === undefined) throw new Error('no weekday read');
  return dow;
}

/** An approved male teacher, with the make-up times `times` names (20:00 Cairo, `days` ahead). */
async function teacherWith(times: readonly { readonly days: number; readonly minutes: number }[]) {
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
  const makeupTimeIds: string[] = [];
  for (const { days, minutes } of times) {
    makeupTimeIds.push(
      await insertRow(db, 'makeup_times', {
        teacher_user_id: offer.teacherId,
        day_of_week: await cairoWeekdayIn(days),
        start_time_local: '20:00:00',
        duration_minutes: minutes,
        timezone: CAIRO,
        updated_at: new Date(),
      }),
    );
  }
  return { offer, makeupTimeIds };
}

/**
 * A male student whose confirmed ijazah-track enrollment with the teacher awaits its offer, session 1
 * (the assessment, 60 minutes) `hours` ahead, on a weekly slot of its own (`dayOfWeek`).
 */
async function assessmentOf(
  offer: Awaited<ReturnType<typeof makeOffer>>,
  hours: number,
  dayOfWeek = 0,
) {
  const slotId =
    dayOfWeek === 0
      ? offer.slotId
      : await insertRow(db, 'availability_slots', {
          teacher_user_id: offer.teacherId,
          day_of_week: dayOfWeek,
          start_time_local: '09:00:00',
          duration_minutes: 60,
          timezone: CAIRO,
          is_active: true,
        });
  const studentId = await makeUser(db, { gender: 'male' });
  const enrollmentId = await insertRow(db, 'enrollments', {
    ...enrollmentValues(offer, studentId),
    slot_id: slotId,
    snapshot_track: 'ijazah_track',
    snapshot_session_count: 1,
    status: 'confirmed',
    confirmed_at: '2026-10-04T07:05:00Z',
  });
  await db.query(
    `INSERT INTO programmes (enrollment_id, state, track, teacher_share_percent,
                             assessment_teacher_percent, half_release_percent, updated_at)
     VALUES ($1, 'awaiting_offer', 'ijazah_track', 70, 70, 25, now())`,
    [enrollmentId],
  );
  const startsAt = new Date(addSeconds(new Date(), hours * HOUR));
  const assessment = await insertRow(db, 'sessions', {
    enrollment_id: enrollmentId,
    teacher_user_id: offer.teacherId,
    student_user_id: studentId,
    sequence_number: 1,
    scheduled_date_local: '2026-12-06',
    scheduled_start_time_local: '18:00:00',
    timezone: CAIRO,
    scheduled_start_at: startsAt.toISOString(),
    scheduled_end_at: new Date(addMinutes(startsAt, 60)).toISOString(),
    status: 'scheduled',
  });
  return { enrollmentId, studentId, assessment };
}

const optionsOf = (userId: string, enrollmentId: string) =>
  services.assessmentPostponeOptions({ userId }, { enrollmentId }, log);

const postpone = (
  userId: string,
  enrollmentId: string,
  pick?: { readonly makeupTimeId: string; readonly localDate: string },
) =>
  services.postpone(
    { userId },
    {
      enrollmentId,
      reason: 'سفر طارئ',
      ...(pick === undefined ? {} : pick),
      idempotencyKey: `probe-${randomUUID()}`,
    },
    log,
    noLive,
  );

/** What a refusal left: the assessment's status, the postponements and the programme's marks. */
async function stateOf(enrollmentId: string, sessionId: string) {
  const { rows } = await db.query<{
    status: string;
    postponements: string;
    sessions: string;
    marked: boolean;
  }>(
    `SELECT (SELECT status::text FROM sessions WHERE id = $2) AS status,
            (SELECT count(*)::text FROM session_postponements WHERE enrollment_id = $1) AS postponements,
            (SELECT count(*)::text FROM sessions WHERE enrollment_id = $1) AS sessions,
            (SELECT teacher_postponed_at IS NOT NULL OR student_postponed_at IS NOT NULL
               FROM programmes WHERE enrollment_id = $1) AS marked`,
    [enrollmentId, sessionId],
  );
  return rows[0];
}

const UNTOUCHED = { status: 'scheduled', postponements: '0', sessions: '1', marked: false };

/** The scheduled make-ups of `sessionId`, with their local date and start. */
async function makeupsOf(sessionId: string) {
  const { rows } = await db.query<{ id: string; day: string; start: string; status: string }>(
    `SELECT id, to_char(scheduled_date_local, 'YYYY-MM-DD') AS day,
            scheduled_start_time_local::text AS start, status::text AS status
       FROM sessions WHERE makeup_for_session_id = $1`,
    [sessionId],
  );
  return rows;
}

/** The teacher's sessions starting at `startsAt`, any status but cancelled ones. */
async function teacherSessionsAt(teacherId: string, startsAt: string): Promise<number> {
  const { rows } = await db.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM sessions
      WHERE teacher_user_id = $1 AND scheduled_start_at = $2 AND status = 'scheduled'`,
    [teacherId, startsAt],
  );
  return Number(rows[0]?.count);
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
  throw new Error(`fewer than ${count} backends waited on a lock`);
}

const settle = <T>(work: Promise<T>) =>
  work.then(
    (value) => ({ status: 'fulfilled', value }) as const,
    (reason: unknown) => ({ status: 'rejected', reason }) as const,
  );

describe('the times the assessment postponement sheet offers (002:T247)', () => {
  it('none: no make-up time, or one shorter than the session, offers no time, to either party', async () => {
    for (const times of [[], [{ days: 3, minutes: 30 }]]) {
      const { offer } = await teacherWith(times);
      const w = await assessmentOf(offer, 32);
      for (const userId of [w.studentId, offer.teacherId]) {
        expect(await optionsOf(userId, w.enrollmentId)).toEqual({
          times: [],
          windowDays: 7,
          noticeHours: 12,
        });
      }
    }
  });

  it('some: each free one long enough for the session, nearest first, the same to both parties', async () => {
    const { offer, makeupTimeIds } = await teacherWith([
      { days: 4, minutes: 60 },
      { days: 2, minutes: 60 },
      { days: 3, minutes: 30 },
    ]);
    const w = await assessmentOf(offer, 32);
    const [day2, day4] = [await cairoDateIn(2), await cairoDateIn(4)];
    const student = await optionsOf(w.studentId, w.enrollmentId);
    expect(
      student.times.map(({ makeupTimeId, localDate, startTimeLocal }) => ({
        makeupTimeId,
        localDate,
        startTimeLocal,
      })),
    ).toEqual([
      { makeupTimeId: makeupTimeIds[1], localDate: day2, startTimeLocal: '20:00' },
      { makeupTimeId: makeupTimeIds[0], localDate: day4, startTimeLocal: '20:00' },
    ]);
    expect(await optionsOf(offer.teacherId, w.enrollmentId)).toEqual(student);
  });

  it('only inside the window: a weekly make-up time offers its one occurrence within the 7 days', async () => {
    const { offer } = await teacherWith([{ days: 3, minutes: 60 }]);
    const w = await assessmentOf(offer, 32);
    const { times } = await optionsOf(w.studentId, w.enrollmentId);
    expect(times.map(({ localDate }) => localDate)).toEqual([await cairoDateIn(3)]);
  });
});

describe('the assessment postponed in one step (002:T247)', () => {
  it('a pick inside the window: postponed, the make-up booked on it, one request', async () => {
    const { offer, makeupTimeIds } = await teacherWith([{ days: 3, minutes: 60 }]);
    const w = await assessmentOf(offer, 32);
    const localDate = await cairoDateIn(3);
    const done = await postpone(offer.teacherId, w.enrollmentId, {
      makeupTimeId: makeupTimeIds[0]!,
      localDate,
    });
    const makeups = await makeupsOf(w.assessment);
    expect(makeups).toEqual([
      { id: done.makeup?.makeupSessionId, day: localDate, start: '20:00:00', status: 'scheduled' },
    ]);
    expect(await stateOf(w.enrollmentId, w.assessment)).toEqual({
      status: 'postponed',
      postponements: '1',
      sessions: '2',
      marked: true,
    });
    const { rows } = await db.query<{ status: string; placement: string }>(
      `SELECT status::text AS status, placement::text AS placement
         FROM session_remedies WHERE session_id = $1`,
      [w.assessment],
    );
    expect(rows).toEqual([{ status: 'booked', placement: 'makeup_times' }]);
  });

  it('a pick outside the window (the same time a week later) is refused, nothing written', async () => {
    const { offer, makeupTimeIds } = await teacherWith([{ days: 3, minutes: 60 }]);
    const w = await assessmentOf(offer, 32);
    await expect(
      postpone(w.studentId, w.enrollmentId, {
        makeupTimeId: makeupTimeIds[0]!,
        localDate: await cairoDateIn(10),
      }),
    ).rejects.toMatchObject({ code: 'SLOT_NOT_OFFERED' });
    expect(await stateOf(w.enrollmentId, w.assessment)).toEqual(UNTOUCHED);
  });

  // Review 3, L2-2 (the owner, 2026-12-23). The assessment stands 100 hours ahead: day 2's time is
  // free and past the 12 hours' notice, and before it.
  it('a time before the booked start is never offered, and its pick refused, to either party', async () => {
    const { offer, makeupTimeIds } = await teacherWith([
      { days: 2, minutes: 60 },
      { days: 6, minutes: 60 },
    ]);
    const w = await assessmentOf(offer, 100);
    for (const userId of [offer.teacherId, w.studentId]) {
      const { times } = await optionsOf(userId, w.enrollmentId);
      const [day6, day9] = [await cairoDateIn(6), await cairoDateIn(9)];
      expect(times.map(({ localDate }) => localDate)).toEqual([day6, day9]);
      await expect(
        postpone(userId, w.enrollmentId, {
          makeupTimeId: makeupTimeIds[0]!,
          localDate: await cairoDateIn(2),
        }),
      ).rejects.toMatchObject({ code: 'SLOT_NOT_OFFERED' });
    }
    expect(await stateOf(w.enrollmentId, w.assessment)).toEqual(UNTOUCHED);
    // The 7 days count from the booked start: day 9 is past now + 7 and is booked.
    const localDate = await cairoDateIn(9);
    const done = await postpone(offer.teacherId, w.enrollmentId, {
      makeupTimeId: makeupTimeIds[0]!,
      localDate,
    });
    expect(await makeupsOf(w.assessment)).toEqual([
      { id: done.makeup?.makeupSessionId, day: localDate, start: '20:00:00', status: 'scheduled' },
    ]);
  });

  it('a pick another session of the teacher holds is refused, nothing written', async () => {
    const { offer, makeupTimeIds } = await teacherWith([{ days: 3, minutes: 60 }]);
    const w = await assessmentOf(offer, 32);
    const other = await assessmentOf(offer, 40, 1);
    const [time] = (await optionsOf(w.studentId, w.enrollmentId)).times;
    if (time === undefined) throw new Error('the make-up time is not offered');
    // Another student's session of the teacher on that very occurrence.
    await insertRow(db, 'sessions', {
      enrollment_id: other.enrollmentId,
      teacher_user_id: offer.teacherId,
      student_user_id: other.studentId,
      sequence_number: 2,
      scheduled_date_local: time.localDate,
      scheduled_start_time_local: '20:00:00',
      timezone: CAIRO,
      scheduled_start_at: time.startsAt,
      scheduled_end_at: new Date(addMinutes(new Date(time.startsAt), 60)).toISOString(),
      status: 'scheduled',
    });
    expect((await optionsOf(w.studentId, w.enrollmentId)).times).toEqual([]);
    await expect(
      postpone(w.studentId, w.enrollmentId, {
        makeupTimeId: makeupTimeIds[0]!,
        localDate: time.localDate,
      }),
    ).rejects.toMatchObject({ code: 'SLOT_NOT_OFFERED' });
    expect(await stateOf(w.enrollmentId, w.assessment)).toEqual(UNTOUCHED);
  });

  it('two postponements at once on one time: one takes it, the other is refused', async () => {
    const { offer, makeupTimeIds } = await teacherWith([{ days: 3, minutes: 60 }]);
    const one = await assessmentOf(offer, 32);
    const two = await assessmentOf(offer, 34, 1);
    const [time] = (await optionsOf(one.studentId, one.enrollmentId)).times;
    if (time === undefined) throw new Error('the make-up time is not offered');
    const pick = { makeupTimeId: makeupTimeIds[0]!, localDate: time.localDate };

    await holder.query('BEGIN');
    await holder.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [offer.teacherId]);
    const first = settle(postpone(one.studentId, one.enrollmentId, pick));
    await seenWaiting(1);
    const second = settle(postpone(two.studentId, two.enrollmentId, pick));
    await seenWaiting(2);
    await holder.query('COMMIT');
    const results = await Promise.all([first, second]);

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    const [refused] = results.filter(({ status }) => status === 'rejected');
    expect(refused).toMatchObject({ reason: { code: 'SLOT_NOT_OFFERED' } });
    expect(await teacherSessionsAt(offer.teacherId, time.startsAt)).toBe(1);
    const states = [
      await stateOf(one.enrollmentId, one.assessment),
      await stateOf(two.enrollmentId, two.assessment),
    ];
    expect(states).toContainEqual(UNTOUCHED);
    expect(states).toContainEqual({
      status: 'postponed',
      postponements: '1',
      sessions: '2',
      marked: true,
    });
  });

  it('one of the two fields without the other is refused, nothing written', async () => {
    const { offer, makeupTimeIds } = await teacherWith([{ days: 3, minutes: 60 }]);
    const w = await assessmentOf(offer, 32);
    await expect(
      services.postpone(
        { userId: w.studentId },
        {
          enrollmentId: w.enrollmentId,
          reason: 'سفر',
          makeupTimeId: makeupTimeIds[0]!,
          idempotencyKey: `probe-${randomUUID()}`,
        },
        log,
        noLive,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await stateOf(w.enrollmentId, w.assessment)).toEqual(UNTOUCHED);
  });
});
