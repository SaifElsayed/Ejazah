// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-755; kernel.md's row «the assessment's
// postponement»; the coordinator's must-fix of 2026-12-01: the postponement's `assessments` side bound
// and proved over the real tables). A programme awaiting its offer has its assessment (session 1)
// postponed once per party, the 4-week interval not applying, the party's instant written on the
// programme (`student_postponed_at` / `teacher_postponed_at`) under the programme's lock:
//   - the teacher's postponement writes `teacher_postponed_at`;
//   - the teacher's second, on the make-up, is refused `assessment_postponed_once` (not the
//     interval), nothing written;
//   - the student may still postpone once;
//   - THE RACE (two postponements by one party at once, each with its own key): one; the second
//     waits on the locks the first holds and is refused `assessment_postponed_once`.
// The service's rows are committed, each case with a world of its own; every connection is the
// application role.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomBytes, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { addMinutes, addSeconds } from '../../packages/time/src/index.js';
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
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import type { LivePublisher } from '../../apps/api/src/platform/live/live-publisher.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import { createVideoPort } from '../../apps/api/src/platform/ports/video/index.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import {
  connectAsApplication,
  type Db,
  enrollmentValues,
  insertRow,
  makeOffer,
  makeUser,
} from './harness';

const NO_PUSH = { record: async () => undefined };

let db: Db;
let database: Database;
let services: SessionsServices;

/** The seeded values (`prisma/seed.ts`), read through a fixed reader. */
const SEEDED: Record<string, unknown> = {
  early_join_lead_minutes: 15,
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
  // B-FA lane x (rule d; Q-p2): `sessions.get`'s cancel instant reads the cancel's own days.
  assessment_no_time_cancel_days: 3,
  admin_list_page_size: 50,
  repeated_absence_flag_count: 5,
};
const settings: SettingsReader = { read: async (key, schema) => schema.parse(SEEDED[key]) };
const log = createLogger({ level: 'fatal' });
const noLive: LivePublisher = { afterCommit: () => undefined };

beforeAll(async () => {
  db = await connectAsApplication();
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
  await db?.end();
  if (database !== undefined) await closeDatabase(database);
});

const DAY = 24 * 60 * 60;

/**
 * An approved male teacher and a male student with a confirmed ijazah-track enrollment whose
 * programme awaits its offer, its session 1 (the assessment) two days from now.
 */
async function world(heldHoursAgo?: number) {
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
  const session = async (
    sequence: number,
    startsInSeconds: number,
    makeupFor?: string,
    status = 'scheduled',
  ) => {
    const startsAt = new Date(addSeconds(new Date(), startsInSeconds));
    return insertRow(db, 'sessions', {
      enrollment_id: enrollmentId,
      teacher_user_id: offer.teacherId,
      student_user_id: studentId,
      sequence_number: sequence,
      scheduled_date_local: '2026-12-03',
      scheduled_start_time_local: '09:00:00',
      timezone: 'Africa/Cairo',
      scheduled_start_at: startsAt.toISOString(),
      scheduled_end_at: new Date(addMinutes(startsAt, 30)).toISOString(),
      status,
      ...(makeupFor === undefined ? {} : { makeup_for_session_id: makeupFor }),
    });
  };
  // 006:T029: a held assessment, ended `heldHoursAgo` hours ago, for the «did not happen» cases.
  const assessment =
    heldHoursAgo === undefined
      ? await session(1, 2 * DAY)
      : await session(1, -heldHoursAgo * 60 * 60 - 30 * 60, undefined, 'done');
  return { enrollmentId, studentId, teacherId: offer.teacherId, assessment, session };
}

const postpone = (enrollmentId: string, userId: string, idempotencyKey = `probe-${randomUUID()}`) =>
  services.postpone({ userId }, { enrollmentId, reason: 'سفر طارئ', idempotencyKey }, log, noLive);

async function causeOf(call: Promise<unknown>): Promise<string | undefined> {
  try {
    await call;
  } catch (error) {
    if (error instanceof DomainError) {
      return error.details?.find(({ path }) => path === 'cause')?.code ?? error.code;
    }
    throw error;
  }
  return undefined;
}

async function postponedAt(enrollmentId: string) {
  const { rows } = await db.query<{ student: Date | null; teacher: Date | null }>(
    `SELECT student_postponed_at AS student, teacher_postponed_at AS teacher
       FROM programmes WHERE enrollment_id = $1`,
    [enrollmentId],
  );
  return rows[0];
}

describe('the assessment’s postponement over the real tables (006:T029, FR-755)', () => {
  it('writes the teacher’s postponement on the programme', async () => {
    const w = await world();
    await postpone(w.enrollmentId, w.teacherId);
    const marked = await postponedAt(w.enrollmentId);
    expect(marked?.teacher).toBeInstanceOf(Date);
    expect(marked?.student).toBeNull();
  });

  it('refuses the teacher’s second, on the make-up, assessment_postponed_once; the student’s once is admitted', async () => {
    const w = await world();
    await postpone(w.enrollmentId, w.teacherId);
    await w.session(2, 3 * DAY, w.assessment);
    const before = await postponedAt(w.enrollmentId);
    expect(await causeOf(postpone(w.enrollmentId, w.teacherId))).toBe('assessment_postponed_once');
    expect(await postponedAt(w.enrollmentId)).toEqual(before);
    await postpone(w.enrollmentId, w.studentId);
    expect((await postponedAt(w.enrollmentId))?.student).toBeInstanceOf(Date);
  });

  it('two postponements by one party at once leave one; the other is assessment_postponed_once', async () => {
    const w = await world();
    await w.session(2, 3 * DAY, w.assessment);
    const outcomes = await Promise.allSettled([
      postpone(w.enrollmentId, w.teacherId),
      postpone(w.enrollmentId, w.teacherId),
    ]);
    const answered = outcomes.filter(({ status }) => status === 'fulfilled');
    expect(answered).toHaveLength(1);
    const refused = outcomes.find(
      (outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected',
    );
    const error = refused?.reason as DomainError;
    expect(error.details?.find(({ path }) => path === 'cause')?.code).toBe(
      'assessment_postponed_once',
    );
  });
});

// 006:T029 (SRS DEC-118; FR-756; kernel.md's row «الجلسة لم تتم»): the claim over the real tables, and
// THE RACE of a claim against a dispute's raising: both take the session's row, so either the claim
// commits first (and the dispute then opens beside it) or the dispute does and the claim is refused
// `not_held_dispute_open`; never a claim written over an open dispute. Written before the side was
// bound, run red under M-s6 (the claim reads no dispute).
describe('«الجلسة لم تتم» over the real tables (006:T029, FR-756)', () => {
  const claim = (sessionId: string, userId: string) =>
    services.assessmentNotHeld.claim(
      { userId },
      { sessionId, reason: 'المعلم لم يدخل', idempotencyKey: `probe-${randomUUID()}` },
      log,
      noLive,
    );
  const raise = (sessionId: string, userId: string) =>
    services.raiseDispute(
      { userId },
      { sessionId, reason: 'لم تتم الجلسة', idempotencyKey: `probe-${randomUUID()}` },
      log,
      noLive,
    );
  const claimOf = async (enrollmentId: string) =>
    (
      await db.query<{ by: string | null; answer: string | null }>(
        'SELECT not_held_by::text AS by, not_held_answer::text AS answer FROM programmes WHERE enrollment_id = $1',
        [enrollmentId],
      )
    ).rows[0];

  it('refuses a claim while the session’s dispute is open, writing nothing', async () => {
    const w = await world(2);
    await raise(w.assessment, w.studentId);
    expect(await causeOf(claim(w.assessment, w.studentId))).toBe('not_held_dispute_open');
    expect(await claimOf(w.enrollmentId)).toEqual({ by: null, answer: null });
  });

  it('writes the claim, and the teacher’s agreement cancels the session by agreement and offers its make-up', async () => {
    const w = await world(2);
    await claim(w.assessment, w.studentId);
    expect(await claimOf(w.enrollmentId)).toEqual({ by: 'student', answer: null });
    await services.assessmentNotHeld.answer(
      { userId: w.teacherId },
      { sessionId: w.assessment, answer: 'agreed', idempotencyKey: `probe-${randomUUID()}` },
      log,
      noLive,
    );
    expect(await claimOf(w.enrollmentId)).toEqual({ by: 'student', answer: 'agreed' });
    const { rows } = await db.query<{ status: string; remedies: string }>(
      `SELECT s.status::text AS status, count(r.id)::text AS remedies
         FROM sessions s LEFT JOIN session_remedies r ON r.session_id = s.id
        WHERE s.id = $1 GROUP BY s.status`,
      [w.assessment],
    );
    expect(rows).toEqual([{ status: 'cancelled_by_agreement', remedies: '1' }]);
    const got = await services.get({ userId: w.studentId }, { sessionId: w.assessment }, log);
    expect(got.notHeldAgreed?.by).toBe('student');
  });

  it('a claim against a dispute’s raising at once: never a claim over an open dispute', async () => {
    const w = await world(2);
    const [claimed, raised] = await Promise.allSettled([
      claim(w.assessment, w.studentId),
      raise(w.assessment, w.studentId),
    ]);
    expect(raised.status).toBe('fulfilled');
    if (claimed.status === 'rejected') {
      const error = claimed.reason as DomainError;
      expect(error.details?.find(({ path }) => path === 'cause')?.code).toBe(
        'not_held_dispute_open',
      );
      expect(await claimOf(w.enrollmentId)).toEqual({ by: null, answer: null });
    } else {
      expect(await claimOf(w.enrollmentId)).toEqual({ by: 'student', answer: null });
    }
  });
});
