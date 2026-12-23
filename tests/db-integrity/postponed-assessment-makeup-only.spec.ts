// PR #165 r1, Saif's Major 2 (006:T029 of specs/006-programme; the owner's Q-s3 (b): «مواعيد التعويض
// بس»; SRS DEC-118's note, FR-755's note): a postponed assessment's new time comes from the teacher's
// make-up times only, within `assessment_reschedule_days` (7); it never falls back to the enrollment's
// free weekly time. Saif's worked example over the real tables, its instants relative to the
// database's clock (his: weekly time Sunday 18:00 Cairo, session 1 Sun 6 Dec 2026, the teacher
// postponing Sat 5 Dec 10:00, about 32 hours before, and keeping one make-up time):
//   - one kept make-up time with nothing free inside the 7 days (it is shorter than the session):
//     the postponement offers nothing, no `session_remedies` row and no `remedy_offered` event
//     (before the fix, a proposal on the weekly time 15 days later);
//   - after 3 Cairo days with no time booked (`assessment_no_time_cancel_days`, the programme's
//     `teacher_postponed_at` moved back by the spec), the student's `programme.noSuitableTime` is
//     accepted, not refused `new_time_booked`: the programme closes;
//   - one kept make-up time, free inside the window: the remedy is on the make-up times, the
//     minimum (`makeup_times_minimum`, 2) not applying to a postponed assessment (Q2, the owner's
//     «س١ أ» of 2026-12-02);
//   - two kept, one of them free inside the window (the other shorter than the session): the remedy
//     is on the make-up times.
// Written before the fix, run red first on the cut's code. Every connection is the application role.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createEnrollmentSide,
  createProgrammeServices,
} from '../../apps/api/src/modules/booking/index.js';
import { programmeOfferAmountsOf } from '../../apps/api/src/modules/payments/index.js';
import { createRemedyOffer } from '../../apps/api/src/modules/sessions/index.js';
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
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { addMinutes, addSeconds } from '../../packages/time/src/index.js';
import {
  connectAsApplication,
  type Db,
  enrollmentValues,
  insertRow,
  makeOffer,
  makeUser,
} from './harness';

const CAIRO = 'Africa/Cairo';

const HOUR = 60 * 60;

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
  postponement_notice_hours: 12,
  postponement_interval_weeks: 4,
  assessment_reschedule_days: 7,
  assessment_not_held_claim_hours: 48,
  assessment_not_held_answer_hours: 48,
  assessment_no_time_cancel_days: 3,
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  programme_pay_rest_hours: 72,
  admin_list_page_size: 50,
  repeated_absence_flag_count: 5,
};
const settings: SettingsReader = { read: async (key, schema) => schema.parse(SEEDED[key]) };

const noLive: LivePublisher = { afterCommit: () => undefined };

let db: Db;
let database: Database;

beforeAll(async () => {
  db = await connectAsApplication();
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await db?.end();
  if (database !== undefined) await closeDatabase(database);
});

const programmes = () =>
  createProgrammeServices({
    idempotency: new IdempotencyService<Transaction>({
      store: new IdempotencyRepository(database),
      settings,
    }),
    settings,
    amounts: programmeOfferAmountsOf,
    log: { info: () => undefined },
  });

/** The weekday (0 = Sunday) of the Cairo date `days` from the database's clock now. */
async function cairoWeekdayIn(days: number): Promise<number> {
  const { rows } = await db.query<{ dow: number }>(
    `SELECT extract(dow FROM (now() AT TIME ZONE $1) + make_interval(days => $2))::int AS dow`,
    [CAIRO, days],
  );
  const dow = rows[0]?.dow;
  if (dow === undefined) throw new Error('no weekday read');
  return dow;
}

/**
 * An approved male teacher and a male student whose confirmed ijazah-track enrollment's programme
 * awaits its offer, session 1 (the assessment, 60 minutes) about 32 hours ahead; the teacher keeps
 * the make-up times `times` names, each at 20:00 Cairo on the weekday `days` ahead.
 */
async function world(times: readonly { readonly days: number; readonly minutes: number }[]) {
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
  const studentId = await makeUser(db, { gender: 'male' });
  const enrollmentId = await insertRow(db, 'enrollments', {
    ...enrollmentValues(offer, studentId),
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
  const startsAt = new Date(addSeconds(new Date(), 32 * HOUR));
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
  for (const { days, minutes } of times) {
    await insertRow(db, 'makeup_times', {
      teacher_user_id: offer.teacherId,
      day_of_week: await cairoWeekdayIn(days),
      start_time_local: '20:00:00',
      duration_minutes: minutes,
      timezone: CAIRO,
      updated_at: new Date(),
    });
  }
  return { enrollmentId, studentId, teacherId: offer.teacherId, assessment };
}

/**
 * The teacher's postponement as one before 002:T247 left it: the assessment `postponed` with no new
 * time, its make-up then offered. The service refuses it now (`time_required`, 002:T247's F2), and
 * rows of before keep their rules, which these cases read.
 */
async function teacherPostpones(w: {
  enrollmentId: string;
  teacherId: string;
  assessment: string;
}): Promise<void> {
  const postponementId = await insertRow(db, 'session_postponements', {
    enrollment_id: w.enrollmentId,
    requested_by_user_id: w.teacherId,
    reason: 'سفر طارئ',
  });
  await db.query(`UPDATE sessions SET status = 'postponed', postponement_id = $2 WHERE id = $1`, [
    w.assessment,
    postponementId,
  ]);
  await db.query(`UPDATE programmes SET teacher_postponed_at = now() WHERE enrollment_id = $1`, [
    w.enrollmentId,
  ]);
  const offers = createRemedyOffer({ enrollments: createEnrollmentSide({ settings }), settings });
  await transactionsOver(database).run((tx) => offers.offer(tx, w.assessment));
}

async function remediesOf(sessionId: string) {
  const { rows } = await db.query<{ placement: string; reason: string | null }>(
    `SELECT placement::text AS placement, fallback_reason::text AS reason
       FROM session_remedies WHERE session_id = $1`,
    [sessionId],
  );
  return rows;
}

async function offeredEventsOf(sessionId: string): Promise<number> {
  const { rows } = await db.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM session_events
      WHERE session_id = $1 AND kind = 'remedy_offered'`,
    [sessionId],
  );
  return Number(rows[0]?.count);
}

describe('a postponed assessment offers only the make-up times (PR #165 r1 Major 2)', () => {
  it('one kept make-up time, none free inside the 7 days: the offer writes no remedy; after 3 Cairo days the no-time cancel is accepted', async () => {
    const w = await world([{ days: 3, minutes: 30 }]);
    await teacherPostpones(w);
    expect(await remediesOf(w.assessment)).toEqual([]);
    expect(await offeredEventsOf(w.assessment)).toBe(0);

    // Three Cairo days on (the spec moves the postponement's instant back), no time booked.
    await db.query(
      `UPDATE programmes SET teacher_postponed_at = teacher_postponed_at - interval '4 days'
        WHERE enrollment_id = $1`,
      [w.enrollmentId],
    );
    await expect(
      programmes().noSuitableTime(
        w.studentId,
        { enrollmentId: w.enrollmentId, idempotencyKey: `probe-${randomUUID()}` },
        noLive,
      ),
    ).resolves.toBeDefined();
    const { rows } = await db.query<{ state: string }>(
      `SELECT state::text AS state FROM programmes WHERE enrollment_id = $1`,
      [w.enrollmentId],
    );
    expect(rows).toEqual([{ state: 'closed' }]);
  });

  it('one kept make-up time, free inside the 7 days: the remedy is on the make-up times (Q2, no minimum)', async () => {
    const w = await world([{ days: 3, minutes: 60 }]);
    await teacherPostpones(w);
    expect(await remediesOf(w.assessment)).toEqual([{ placement: 'makeup_times', reason: null }]);
    expect(await offeredEventsOf(w.assessment)).toBe(1);
  });

  it('two kept, one free inside the window (the other shorter than the session): the remedy is on the make-up times', async () => {
    const w = await world([
      { days: 3, minutes: 60 },
      { days: 4, minutes: 30 },
    ]);
    await teacherPostpones(w);
    expect(await remediesOf(w.assessment)).toEqual([{ placement: 'makeup_times', reason: null }]);
    expect(await offeredEventsOf(w.assessment)).toBe(1);
  });
});
