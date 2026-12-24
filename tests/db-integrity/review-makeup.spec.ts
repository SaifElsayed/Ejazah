// T096 of specs/004-sessions/tasks.md (V4; FR-MAKEUP-1; contracts/kernel.md, «evaluation, a review or
// dispute resolution» as amended on 2026-12-17) — a lesson whose make-up is booked already, then moved
// to the review by a provider outage, over the real tables as the application role: an absence of the
// teacher's, its make-up booked at once on a make-up time, the outage recorded, the review settling it:
// an outcome that owes nothing withdraws the make-up, one still owing keeps it, and while the lesson
// waits for the review nothing is booked for it.
//
// Each probe's parents are committed, each with a teacher of its own; the booking, the record and the
// settlement run in one transaction this file rolls back. Every instant is relative to the database's
// clock: the lesson ended a day ago, the make-up falls three days ahead (past the 24-hour lead).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import {
  createCompletion,
  createMakeupBooking,
  createMakeupOccurrences,
  createOutageServices,
  createRemedyOffer,
  createSessionReview,
} from '../../apps/api/src/modules/sessions/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import {
  bindToTransaction,
  RequestLive,
  unboundBus,
} from '../../apps/api/src/platform/live/live-publisher.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import {
  addDays,
  addHours,
  addMinutes,
  dateColumnOf,
  localDateIn,
} from '../../packages/time/src/index.js';
import {
  connectAsApplication,
  type Db,
  enrollmentValues,
  insertRow,
  makeAdmin,
  makeOffer,
  makeUser,
} from './harness';

const CAIRO = 'Africa/Cairo';
/** A zone with no clock change, UTC all year, so a wall clock reads as its instant. */
const UTC_ZONE = 'Africa/Abidjan';
const SEEDED: Record<string, unknown> = {
  dispute_window_hours: 72,
  // 004:T113 (rule d): completion and a revision read it after a ruling.
  ruling_revision_hours: 24,
  first_session_lead_hours: 24,
  makeup_times_minimum: 2,
  makeup_time_horizon_days: 14,
  slot_release_buffer_weeks: 0,
  // T113: what the fresh offer after a ruling reads.
  makeup_choice_window_days: 3,
  makeup_counter_answer_hours: 72,
  makeup_end_placement_enabled: 0,
  makeup_past_horizon_days: 14,
  slot_hold_ttl_minutes: 10,
  slot_hold_grace_minutes: 5,
};
const settings: SettingsReader = { read: async (key, schema) => schema.parse(SEEDED[key]) };
const SILENT = createLogger({ level: 'fatal' });

let db: Db;
let database: Database;

beforeAll(async () => {
  db = await connectAsApplication();
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 2,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await db?.end();
  if (database !== undefined) await closeDatabase(database);
});

const enrollments = createEnrollmentSide({ settings });
const completion = createCompletion({ enrollments, settings });
const occurrences = createMakeupOccurrences({ enrollments, settings });
const outages = createOutageServices({
  enrollments,
  completion,
  settings,
  log: SILENT,
  adminNames: async () => new Map(),
});
const review = createSessionReview({
  enrollments,
  completion,
  telemetry: {
    of: async () => {
      throw new Error('the resolution reads no telemetry');
    },
  },
  settings,
  log: SILENT,
});

const ROLLED_BACK = Symbol('rolled back');

async function rolledBack(probe: (tx: Transaction) => Promise<void>): Promise<void> {
  try {
    await database.$transaction(
      async (tx) => {
        bindToTransaction(tx, new RequestLive(unboundBus, { warn: () => undefined }));
        await probe(tx);
        throw ROLLED_BACK;
      },
      { timeout: 30_000 },
    );
  } catch (thrown) {
    if (thrown !== ROLLED_BACK) throw thrown;
  }
}

/**
 * A confirmed enrollment whose teacher was absent from a lesson that ended a day ago, the remedy
 * proposed on his make-up times: 20:00 in Cairo on each day of the week.
 */
async function absent() {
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
  const studentId = await makeUser(db, { gender: 'male' });
  const enrollmentId = await insertRow(db, 'enrollments', {
    ...enrollmentValues(offer, studentId),
    status: 'confirmed',
    confirmed_at: '2026-10-04T07:05:00Z',
  });
  const { rows } = await db.query<{ ends: Date }>(
    `SELECT date_trunc('minute', clock_timestamp()) - interval '24 hours' AS ends`,
  );
  const endsAt = rows[0]?.ends ?? new Date();
  const startsAt = new Date(addHours(endsAt, -1));
  const sessionId = await insertRow(db, 'sessions', {
    enrollment_id: enrollmentId,
    teacher_user_id: offer.teacherId,
    student_user_id: studentId,
    sequence_number: 1,
    scheduled_date_local: localDateIn(startsAt, CAIRO),
    scheduled_start_time_local: '09:00:00',
    timezone: CAIRO,
    scheduled_start_at: startsAt.toISOString(),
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
  return { enrollmentId, sessionId, remedyId, times, startsAt };
}

type Absent = Awaited<ReturnType<typeof absent>>;

/** The make-up booked at once, three days ahead; its id. */
async function book(tx: Transaction, { remedyId, times }: Absent): Promise<string> {
  const localDate = localDateIn(new Date(addDays(new Date(), 3)), CAIRO);
  const booked = await createMakeupBooking({
    transactions: { run: (work) => work(tx) },
    enrollments,
    log: SILENT,
    occurrences,
  }).bookOnTime(tx, {
    remedyId,
    occurrence: {
      makeupTimeId: times[dateColumnOf(localDate).getUTCDay()] ?? '',
      localDate,
    },
    operation: 'sessions.remedy.book',
  });
  if (booked.outcome !== 'booked') throw new Error(`no make-up booked: ${booked.outcome}`);
  return booked.booked.makeupSessionId;
}

/** A one-minute outage over the lesson's first minute, recorded now. */
async function recordOutage(tx: Transaction, adminId: string, { startsAt }: Absent): Promise<void> {
  const wall = (at: Date) => ({
    localDate: at.toISOString().slice(0, 10),
    localTime: at.toISOString().slice(11, 16),
  });
  await outages.record(tx, adminId, {
    start: wall(startsAt),
    end: wall(new Date(addMinutes(startsAt, 1))),
    timezone: UTC_ZONE,
    reason: 'انقطاع لدى مزود الفيديو',
  });
}

const statusOf = async (tx: Transaction, id: string) =>
  (await tx.session.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;
const remedyOf = async (tx: Transaction, id: string) =>
  (await tx.sessionRemedy.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;

describe('a lesson settled from the review settles its make-up (T096, V4)', () => {
  it.each([
    ['«تمت»', 'done', 'makeup_withdrawn', 'lapsed'],
    ['«غياب الطالب»', 'student_no_show', 'makeup_withdrawn', 'lapsed'],
    ['«غياب المعلم»', 'teacher_no_show', 'scheduled', 'booked'],
  ] as const)(
    'settled %s (%s) after its make-up was booked: the make-up %s, the remedy %s',
    async (_name, outcome, makeup, remedy) => {
      const adminId = await makeAdmin(db);
      const one = await absent();
      await rolledBack(async (tx) => {
        const makeupId = await book(tx, one);
        await recordOutage(tx, adminId, one);
        // The outage itself touches no make-up: only its settlement does.
        expect(await statusOf(tx, one.sessionId)).toBe('provider_outage');
        expect(await statusOf(tx, makeupId)).toBe('scheduled');
        await review.resolve(tx, adminId, {
          sessionId: one.sessionId,
          outcome,
          reason: 'r',
        });
        expect(await statusOf(tx, one.sessionId)).toBe(outcome);
        expect(await statusOf(tx, makeupId)).toBe(makeup);
        expect(await remedyOf(tx, one.remedyId)).toBe(remedy);
      });
    },
  );

  it('while the lesson waits for the review no make-up is booked for it; settled «غياب المعلم», it is offered afresh, then booked (T113)', async () => {
    const adminId = await makeAdmin(db);
    const one = await absent();
    await rolledBack(async (tx) => {
      await recordOutage(tx, adminId, one);
      await expect(book(tx, one)).rejects.toMatchObject({ code: 'REMEDY_NOT_OPEN' });
      expect(await remedyOf(tx, one.remedyId)).toBe('proposed');
      await review.resolve(tx, adminId, {
        sessionId: one.sessionId,
        outcome: 'teacher_no_show',
        reason: 'r',
      });
      // 004:T113 (SRS DEC-196): held until the next run's fresh offer, a whole choice window.
      expect(await remedyOf(tx, one.remedyId)).toBe('held');
      const offers = createRemedyOffer({ enrollments, settings, occurrences, log: SILENT });
      await offers.offer(tx, one.sessionId);
      expect(await remedyOf(tx, one.remedyId)).toBe('proposed');
      expect(await statusOf(tx, await book(tx, one))).toBe('scheduled');
    });
  });
});
