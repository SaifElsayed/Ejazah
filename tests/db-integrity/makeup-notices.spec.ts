// 004:T111 of specs/004-sessions/tasks.md (SRS DEC-194) — the pushes of a make-up and of a changed time
// over the real tables, by the notifications' one writer (its queue the spec's own):
//   - the sweep's offer of an owed session writes one `makeup_proposed` row, for the student, in the
//     offer's transaction, queued after its commit; a second run writes none;
//   - the student's pick writes one `makeup_booked` row for each party, naming the make-up; the same
//     pick again is refused and writes none; one rolled back writes none and queues none;
//   - an administrator's cancellation writes one `session_time_changed` row for each party.
// Each world is a teacher and a student of its own, committed; every instant is relative to now.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import { createNotificationWriter } from '../../apps/api/src/modules/notifications/index.js';
import {
  createCompletion,
  createMakeupBooking,
  createMakeupOccurrences,
  createRemedyAdvance,
  createRemedyOffer,
  createSessionCancel,
  type MakeupNotices,
  remedyAdvanceStore,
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
import {
  onList,
  RequestLive,
  unboundBus,
} from '../../apps/api/src/platform/live/live-publisher.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { addDays, addHours, dateColumnOf, localDateIn } from '../../packages/time/src/index.js';
import {
  connectAsApplication,
  type Db,
  enrollmentValues,
  insertRow,
  makeOffer,
  makeUser,
} from './harness';

const CAIRO = 'Africa/Cairo';
const SEEDED: Record<string, unknown> = {
  dispute_window_hours: 72,
  first_session_lead_hours: 24,
  makeup_times_minimum: 2,
  makeup_time_horizon_days: 14,
  makeup_choice_window_days: 7,
  makeup_counter_answer_hours: 72,
  slot_release_buffer_weeks: 0,
  makeup_end_placement_enabled: false,
};
const settings: SettingsReader = { read: async (key, schema) => schema.parse(SEEDED[key]) };
const SILENT = createLogger({ level: 'fatal' });

let db: Db;
let database: Database;
let notices: MakeupNotices;
const queued: string[] = [];

beforeAll(async () => {
  db = await connectAsApplication();
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  notices = createNotificationWriter({
    database,
    queue: { enqueue: async (id) => void queued.push(id) },
    log: SILENT,
  });
});

afterAll(async () => {
  await db?.end();
  if (database !== undefined) await closeDatabase(database);
});

const enrollments = createEnrollmentSide({ settings });

/** A teacher with a make-up time at 20:00 on each day, and a session of a confirmed enrollment. */
async function world(status: 'teacher_no_show' | 'scheduled', startsInDays: number) {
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
  const startsAt = new Date(addDays(new Date(), startsInDays));
  const sessionId = await insertRow(db, 'sessions', {
    enrollment_id: enrollmentId,
    teacher_user_id: offer.teacherId,
    student_user_id: studentId,
    sequence_number: 1,
    scheduled_date_local: localDateIn(startsAt, CAIRO),
    scheduled_start_time_local: '09:00:00',
    timezone: CAIRO,
    scheduled_start_at: startsAt.toISOString(),
    scheduled_end_at: new Date(addHours(startsAt, 1)).toISOString(),
    status,
  });
  return { teacherId: offer.teacherId, studentId, enrollmentId, sessionId, times };
}
type World = Awaited<ReturnType<typeof world>>;

async function noticesOf({ teacherId, studentId }: World) {
  const { rows } = await db.query<{ id: string; user: string; type: string; payload: unknown }>(
    `SELECT id, user_id AS user, type, payload FROM notifications
      WHERE user_id = ANY($1::uuid[]) ORDER BY id`,
    [[teacherId, studentId]],
  );
  return rows;
}
const readOf = (rows: Awaited<ReturnType<typeof noticesOf>>) =>
  rows.map(({ user, type, payload }) => ({ user, type, payload }));

/** One run of the sweep over `w`'s session alone. */
function sweep(w: World) {
  return createRemedyAdvance({
    transactions: transactionsOver(database),
    offer: createRemedyOffer({ enrollments, settings, log: SILENT, notices }),
    windows: {
      endAnswerWindow: async () => 'not_due',
      bookAtChoiceEnd: async () => 'not_due',
    },
    completion: createCompletion({ enrollments, settings }),
    enrollments: {
      lockEnrollments: enrollments.lockEnrollments,
      enrollmentPage: (tx, filter, cursor, size) =>
        enrollments.enrollmentPage(
          tx,
          { ...filter, enrollmentIds: [w.enrollmentId] },
          cursor,
          size,
        ),
    },
    log: SILENT,
    pageSize: 2,
    store: {
      ...remedyAdvanceStore,
      dueForOffer: async (tx, after) =>
        (await remedyAdvanceStore.dueForOffer(tx, after, 10_000)).filter(
          ({ sessionId }) => sessionId === w.sessionId,
        ),
      frozenRemedies: async () => [],
      makeupTimesRemedies: async () => [],
      pendingCounters: async () => [],
      choiceWindowsEnded: async () => [],
    },
  }).run();
}

/** An offered world and the student's pick of the occurrence three days ahead. */
async function offered() {
  const w = await world('teacher_no_show', -4);
  expect((await sweep(w)).offered).toHaveLength(1);
  const { rows } = await db.query<{ id: string }>(
    'SELECT id FROM session_remedies WHERE session_id = $1::uuid',
    [w.sessionId],
  );
  const localDate = localDateIn(new Date(addDays(new Date(), 3)), CAIRO);
  const makeupTimeId = w.times[dateColumnOf(localDate).getUTCDay()] ?? '';
  const trace = { remedyId: rows[0]?.id ?? '', operation: 'sessions.remedy.book' } as const;
  const booking = createMakeupBooking({
    transactions: transactionsOver(database),
    enrollments,
    log: SILENT,
    occurrences: createMakeupOccurrences({ enrollments, settings }),
    notices,
  });
  const pick = (after: () => void = () => undefined) =>
    booking.run(trace, async (tx: Transaction) => {
      const booked = await booking.bookOnTime(tx, {
        ...trace,
        occurrence: { makeupTimeId, localDate },
      });
      after();
      return booked;
    });
  return { w, pick };
}

describe('the pushes of a make-up over the real tables (T111, DEC-194)', () => {
  it('the sweep’s offer tells the student once, queued after its commit; a second run none', async () => {
    const w = await world('teacher_no_show', -4);
    await sweep(w);
    await sweep(w);
    const rows = await noticesOf(w);
    expect(readOf(rows)).toEqual([
      {
        user: w.studentId,
        type: 'makeup_proposed',
        payload: { session_id: w.sessionId, enrollment_id: w.enrollmentId },
      },
    ]);
    expect(queued.filter((id) => id === rows[0]?.id)).toHaveLength(1);
  });

  it('the pick tells both, naming the make-up; the pick again none', async () => {
    const { w, pick } = await offered();
    await pick();
    await expect(pick()).rejects.toBeInstanceOf(DomainError);
    const { rows: makeups } = await db.query<{ id: string }>(
      'SELECT id FROM sessions WHERE makeup_for_session_id = $1::uuid',
      [w.sessionId],
    );
    expect(makeups).toHaveLength(1);
    const rows = (await noticesOf(w)).filter(({ type }) => type === 'makeup_booked');
    expect(readOf(rows)).toEqual(
      [w.studentId, w.teacherId].sort().map((user) => ({
        user,
        type: 'makeup_booked',
        payload: { session_id: makeups[0]?.id, enrollment_id: w.enrollmentId },
      })),
    );
    expect(rows.every(({ id }) => queued.includes(id))).toBe(true);
  });

  it('a pick rolled back tells nobody', async () => {
    const { w, pick } = await offered();
    const before = queued.length;
    await expect(
      pick(() => {
        throw new Error('probe: rolled back');
      }),
    ).rejects.toThrow('probe');
    expect((await noticesOf(w)).map(({ type }) => type)).toEqual(['makeup_proposed']);
    expect(queued).toHaveLength(before);
  });

  it('an administrator’s cancellation tells both session_time_changed', async () => {
    const w = await world('scheduled', 2);
    const live = new RequestLive(unboundBus, SILENT);
    await database.$transaction((tx) =>
      onList(tx, live, () =>
        createSessionCancel({ enrollments, log: SILENT, notices }).cancel(tx, w.teacherId, {
          sessionId: w.sessionId,
          reason: 'probe',
        }),
      ),
    );
    live.flush();
    const rows = await noticesOf(w);
    expect(readOf(rows)).toEqual(
      [w.studentId, w.teacherId].sort().map((user) => ({
        user,
        type: 'session_time_changed',
        payload: { session_id: w.sessionId, enrollment_id: w.enrollmentId },
      })),
    );
    expect(rows.every(({ id }) => queued.includes(id))).toBe(true);
  });
});
