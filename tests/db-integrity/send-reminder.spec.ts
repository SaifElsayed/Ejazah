// 005:T017 (FR-619, FR-622, FR-BOOK-8; research R-407; SRS DEC-74): the `send-reminder` sweep over
// the real tables, with the notifications module's writer:
//
//   - two runs keep one `session_reminders` row per (session, user, offset), each beside its own
//     `session_reminder` notification, and queue each push once;
//   - THE RACE: two runs at once, both reading before either writes, still leave one row and one
//     notification per key: the loser's row waits on the winner's key, writes nothing
//     (`ON CONFLICT DO NOTHING`), and its transaction is rolled back with its notification;
//   - a session moved by `reresolve-session-instants` is reminded from its new start (the sweep
//     reads the committed instants, R-407);
//   - a cancelled session is reminded never;
//   - the re-send's window over `notifications.created_at`: `[now − 30, now − 5)` minutes, edges
//     included and excluded as written, a pushed row never;
//   - THE PUSH THAT THE OTHER PARTY WAITS (005:T052; SRS DEC-192), over the recorded attendance events:
//     to whoever never entered while the other is in the room, once a session;
//   - THE LOCK ORDER (#148 Saif r1, Major 1; kernel.md's `send-reminder` row): a path holding the
//     student's account `FOR UPDATE` and then asking for the teacher's account, or for the session,
//     never deadlocks with a reminder, because each reminder's transaction key-shares both parties
//     first, in id order, before its inserts key-share the session (Saif's probe, both shapes).
//
// Each case runs at an instant of its own in 2061 to 2063 (winter, Cairo +02:00), so the sweep, which
// reads every scheduled session of the database ending in its window, meets only that case's rows.
// Parents and sessions are committed through the application role and removed after the suite by the
// OWNER role, as `reresolve-session-instants.spec.ts` does.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  reresolveSessionInstants,
  TZDATA_RERESOLVE_SCOPE,
} from '../../apps/api/src/jobs/reresolve-session-instants.js';
import {
  ATTENDANCE_WAIT_SETTING,
  JOIN_WINDOW_SETTING,
  REMINDER_OFFSETS_SETTING,
  reminderSteps,
  type ReminderSteps,
  REQUEUE_AFTER_SETTING,
  REQUEUE_MAX_AGE_SETTING,
  sendReminder,
  WAITING_PUSH_SETTING,
} from '../../apps/api/src/jobs/send-reminder.js';
import { createNotificationWriter } from '../../apps/api/src/modules/notifications/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures';
import { jobRunsOver } from '../../apps/api/src/platform/idempotency/job-runs.repository.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import {
  connectAsApplication,
  type Db,
  enrollmentValues,
  insertRow,
  makeOffer,
  makeUser,
} from './harness';

const CAIRO = 'Africa/Cairo';

let setup: Db;
/** The lock-order race's other path and its watcher (Major 1). */
let other: Db;
let watch: Db;
let otherPid: number;
let database: Database;
const users: string[] = [];
const subjects: string[] = [];
const versions: string[] = [];

beforeAll(async () => {
  specDatabaseUrl('DATABASE_URL_OWNER');
  [setup, other, watch] = await Promise.all([
    connectAsApplication(),
    connectAsApplication(),
    connectAsApplication(),
  ]);
  const { rows } = await other.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
  otherPid = rows[0]?.pid ?? 0;
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await Promise.all([
    setup?.end(),
    other?.end(),
    watch?.end(),
    database === undefined ? undefined : closeDatabase(database),
  ]);
  const owner = new pg.Client({
    connectionString: specDatabaseUrl('DATABASE_URL_OWNER'),
    connectionTimeoutMillis: 5_000,
  });
  await owner.connect();
  try {
    await owner.query('BEGIN');
    await owner.query('DELETE FROM "idempotency_keys" WHERE scope = $1 AND key = ANY($2)', [
      TZDATA_RERESOLVE_SCOPE,
      versions,
    ]);
    await owner.query('DELETE FROM "session_reminders" WHERE user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "notifications" WHERE user_id = ANY($1)', [users]);
    await owner.query(
      `DELETE FROM "session_participant_events" WHERE session_id IN (
         SELECT id FROM "sessions" WHERE teacher_user_id = ANY($1) OR student_user_id = ANY($1))`,
      [users],
    );
    await owner.query(
      `DELETE FROM "session_events" WHERE enrollment_id IN (
         SELECT id FROM "enrollments" WHERE teacher_user_id = ANY($1) OR student_user_id = ANY($1))`,
      [users],
    );
    await owner.query(
      'DELETE FROM "sessions" WHERE teacher_user_id = ANY($1) OR student_user_id = ANY($1)',
      [users],
    );
    await owner.query(
      'DELETE FROM "enrollments" WHERE teacher_user_id = ANY($1) OR student_user_id = ANY($1)',
      [users],
    );
    await owner.query('DELETE FROM "availability_slots" WHERE teacher_user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "packages" WHERE teacher_user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "subjects" WHERE id = ANY($1)', [subjects]);
    await owner.query('DELETE FROM "users" WHERE id = ANY($1)', [users]);
    await owner.query('COMMIT');
  } finally {
    await owner.end();
  }
});

interface Enrollment {
  readonly id: string;
  readonly teacherId: string;
  readonly studentId: string;
}

/** An enrollment of a new teacher and a new student (60-minute sessions), committed. */
async function committedEnrollment(): Promise<Enrollment> {
  const offer = await makeOffer(setup);
  users.push(offer.teacherId);
  subjects.push(offer.subjectId);
  const studentId = await makeUser(setup);
  users.push(studentId);
  const id = await insertRow(setup, 'enrollments', enrollmentValues(offer, studentId));
  return { id, teacherId: offer.teacherId, studentId };
}

/** As `committedEnrollment`, the student made first, so the student's id sorts before the teacher's. */
async function studentFirstEnrollment(): Promise<Enrollment> {
  const studentId = await makeUser(setup);
  users.push(studentId);
  const offer = await makeOffer(setup);
  users.push(offer.teacherId);
  subjects.push(offer.subjectId);
  const id = await insertRow(setup, 'enrollments', enrollmentValues(offer, studentId));
  return { id, teacherId: offer.teacherId, studentId };
}

/** A committed session of `enrollment` on `day` at `startLocal` in Cairo, cached as given. */
async function committedSession(
  enrollment: Enrollment,
  values: {
    readonly day: string;
    readonly startLocal: string;
    readonly startsAt: string;
    readonly endsAt: string;
    readonly status?: string;
  },
): Promise<string> {
  return insertRow(setup, 'sessions', {
    enrollment_id: enrollment.id,
    teacher_user_id: enrollment.teacherId,
    student_user_id: enrollment.studentId,
    sequence_number: 1,
    scheduled_date_local: values.day,
    scheduled_start_time_local: values.startLocal,
    timezone: CAIRO,
    scheduled_start_at: values.startsAt,
    scheduled_end_at: values.endsAt,
    status: values.status ?? 'scheduled',
  });
}

const settings: SettingsReader = {
  async read(key, schema) {
    const values: Record<string, unknown> = {
      [REMINDER_OFFSETS_SETTING]: [1440, 15],
      [REQUEUE_AFTER_SETTING]: 5,
      [REQUEUE_MAX_AGE_SETTING]: 30,
      [WAITING_PUSH_SETTING]: 2,
      [JOIN_WINDOW_SETTING]: 10,
      [ATTENDANCE_WAIT_SETTING]: 5,
      idempotency_key_ttl_hours: 24,
    };
    if (!(key in values)) throw new Error(`unexpected setting ${key}`);
    return schema.parse(values[key]);
  },
};

/** The sweep over the real tables at `now`, its queue and its log lines kept. */
function sweepAt(now: string, steps: ReminderSteps = reminderSteps) {
  const queued: string[] = [];
  const logs: Record<string, unknown>[] = [];
  const queue = {
    enqueue: async (notificationId: string) => {
      queued.push(notificationId);
    },
  };
  const log = {
    info: (fields: Readonly<Record<string, unknown>>) => {
      logs.push({ ...fields });
    },
    warn: (fields: Readonly<Record<string, unknown>>) => {
      logs.push({ ...fields });
    },
  };
  const writer = createNotificationWriter({ database, queue, log });
  const job = sendReminder({
    database,
    settings,
    writer,
    queue,
    log,
    steps,
    clock: () => new Date(now),
  });
  return {
    queued,
    logs,
    run: async () => {
      await job.handle({});
      // The writer's after-commit enqueue is not awaited by the transaction's caller.
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

interface ReminderRow {
  readonly user: 'teacher' | 'student';
  readonly offset: number;
  readonly notificationOfSameUser: boolean;
  readonly payload: unknown;
}

/** The reminder rows of `sessionId`, each with its notification, sorted. */
async function remindersOf(sessionId: string, enrollment: Enrollment): Promise<ReminderRow[]> {
  const { rows } = await setup.query<{
    user_id: string;
    offset_minutes: number;
    notification_user_id: string | null;
    payload: unknown;
  }>(
    `SELECT r.user_id, r.offset_minutes, n.user_id AS notification_user_id, n.payload
       FROM "session_reminders" r LEFT JOIN "notifications" n ON n.id = r.notification_id
      WHERE r.session_id = $1`,
    [sessionId],
  );
  return rows
    .map((row) => ({
      user: row.user_id === enrollment.teacherId ? ('teacher' as const) : ('student' as const),
      offset: row.offset_minutes,
      notificationOfSameUser: row.notification_user_id === row.user_id,
      payload: row.payload,
    }))
    .sort((one, other) =>
      `${one.user}${String(one.offset)}` < `${other.user}${String(other.offset)}` ? -1 : 1,
    );
}

/** How many `session_reminder` notifications the enrollment's two parties hold. */
async function reminderNotificationsOf(enrollment: Enrollment): Promise<number> {
  const { rows } = await setup.query<{ count: string }>(
    `SELECT count(*) FROM "notifications"
      WHERE user_id = ANY($1) AND type = 'session_reminder'`,
    [[enrollment.teacherId, enrollment.studentId]],
  );
  return Number(rows[0]?.count);
}

/** Every key of a session due at both offsets, each beside its own notification. */
function bothOffsets(sessionId: string, enrollmentId: string): ReminderRow[] {
  const payload = { session_id: sessionId, enrollment_id: enrollmentId };
  return [
    { user: 'student', offset: 1440, notificationOfSameUser: true, payload },
    { user: 'student', offset: 15, notificationOfSameUser: true, payload },
    { user: 'teacher', offset: 1440, notificationOfSameUser: true, payload },
    { user: 'teacher', offset: 15, notificationOfSameUser: true, payload },
  ];
}

describe('send-reminder over the real tables (005:T017, R-407)', () => {
  it('keeps one row per (session, user, offset) across two runs, each push queued once', async () => {
    const enrollment = await committedEnrollment();
    // Local 10:10 in Cairo (+02:00), ten minutes after the run: due at 1440 and at 15.
    const sessionId = await committedSession(enrollment, {
      day: '2061-01-16',
      startLocal: '10:10:00',
      startsAt: '2061-01-16T08:10:00Z',
      endsAt: '2061-01-16T09:10:00Z',
    });
    const first = sweepAt('2061-01-16T08:00:00Z');
    const second = sweepAt('2061-01-16T08:00:30Z');

    await first.run();
    await second.run();

    expect(await remindersOf(sessionId, enrollment)).toEqual(bothOffsets(sessionId, enrollment.id));
    expect(await reminderNotificationsOf(enrollment)).toBe(4);
    expect(first.queued).toHaveLength(4);
    expect(second.queued).toEqual([]);
  });

  it('leaves one row and one notification per key when two runs race (the race)', async () => {
    const enrollment = await committedEnrollment();
    const sessionId = await committedSession(enrollment, {
      day: '2061-02-16',
      startLocal: '10:10:00',
      startsAt: '2061-02-16T08:10:00Z',
      endsAt: '2061-02-16T09:10:00Z',
    });
    // Both runs read the reminders before either writes one.
    let arrived = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const racing: ReminderSteps = {
      ...reminderSteps,
      remindersOf: async (tx, sessionIds) => {
        const rows = await reminderSteps.remindersOf(tx, sessionIds);
        arrived += 1;
        if (arrived === 2) release();
        await gate;
        return rows;
      },
    };
    const one = sweepAt('2061-02-16T08:00:00Z', racing);
    const other = sweepAt('2061-02-16T08:00:00Z', racing);

    await Promise.all([one.run(), other.run()]);

    expect(await remindersOf(sessionId, enrollment)).toEqual(bothOffsets(sessionId, enrollment.id));
    expect(await reminderNotificationsOf(enrollment)).toBe(4);
    expect(one.queued.length + other.queued.length).toBe(4);
    expect(
      [...one.logs, ...other.logs].filter((fields) => fields.reason === 'already_reminded'),
    ).toHaveLength(2);
  });

  it('reminds a session moved by reresolve-session-instants from its new start', async () => {
    const enrollment = await committedEnrollment();
    // Local 10:00 in Cairo is 08:00Z; cached an hour early, as a data change would leave it.
    const sessionId = await committedSession(enrollment, {
      day: '2061-03-16',
      startLocal: '10:00:00',
      startsAt: '2061-03-16T07:00:00Z',
      endsAt: '2061-03-16T08:00:00Z',
    });
    // Newer than any version a spec left: the job stops on an older one (T092).
    const version = `spec-t${Date.now()}-${randomUUID()}`;
    versions.push(version);
    await reresolveSessionInstants({
      database,
      runs: jobRunsOver(database),
      settings,
      tzVersion: () => version,
      log: { warn: () => undefined },
      report: () => undefined,
    }).handle({});

    // 15 minutes before the stale start, and an hour before the new one less 15.
    await sweepAt('2061-03-16T06:50:00Z').run();
    expect((await remindersOf(sessionId, enrollment)).map(({ offset }) => offset)).toEqual([
      1440, 1440,
    ]);

    await sweepAt('2061-03-16T07:45:00Z').run();
    expect(await remindersOf(sessionId, enrollment)).toEqual(bothOffsets(sessionId, enrollment.id));
  });

  it('never reminds a cancelled session', async () => {
    const enrollment = await committedEnrollment();
    const sessionId = await committedSession(enrollment, {
      day: '2061-01-26',
      startLocal: '10:10:00',
      startsAt: '2061-01-26T08:10:00Z',
      endsAt: '2061-01-26T09:10:00Z',
      status: 'cancelled_by_agreement',
    });
    const sweep = sweepAt('2061-01-26T08:00:00Z');

    await sweep.run();

    expect(await remindersOf(sessionId, enrollment)).toEqual([]);
    expect(await reminderNotificationsOf(enrollment)).toBe(0);
  });
});

type Outcome = { readonly ok: true } | { readonly ok: false; readonly code: unknown };

const settle = (run: Promise<unknown>): Promise<Outcome> =>
  run.then(
    () => ({ ok: true }) as const,
    (error: unknown) => {
      const refusal = error as { code?: unknown; cause?: { code?: unknown } } | null;
      return { ok: false, code: refusal?.code ?? refusal?.cause?.code ?? 'unknown' } as const;
    },
  );

/** Whether some backend waits on a lock `pid` holds. */
async function blocking(pid: number): Promise<boolean> {
  const { rows } = await watch.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))',
    [pid],
  );
  return (rows[0]?.n ?? 0) > 0;
}

/** Polls until `check` holds; fails after a few seconds. */
async function until(check: () => Promise<boolean>, what: string): Promise<void> {
  for (let look = 0; look < 300; look += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`never seen: ${what}`);
}

/**
 * The other path holds the student's account `FOR UPDATE`; the sweep runs and is seen waiting on
 * it; the other path then takes `next` (`FOR UPDATE`) and commits, or is rolled back if refused.
 */
async function raceHoldingStudent(
  student: string,
  next: string,
  nextId: string,
  now: string,
): Promise<{ readonly reminder: Outcome; readonly other: Outcome }> {
  await other.query('BEGIN');
  await other.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [student]);
  const reminder = settle(sweepAt(now).run());
  let otherRun: Promise<Outcome>;
  try {
    await until(() => blocking(otherPid), 'the reminder waiting on the other path');
  } finally {
    otherRun = settle(
      (async () => {
        try {
          await other.query(`SELECT 1 FROM ${next} WHERE id = $1 FOR UPDATE`, [nextId]);
          await other.query('COMMIT');
        } catch (error: unknown) {
          await other.query('ROLLBACK').catch(() => undefined);
          throw error;
        }
      })(),
    );
  }
  return { reminder: await reminder, other: await otherRun };
}

describe('send-reminder against a path holding the student first (#148 Saif r1, Major 1)', () => {
  it('a two-account lock in id order (the student, then the teacher): both commit, the reminders written', async () => {
    const enrollment = await studentFirstEnrollment();
    expect(enrollment.studentId < enrollment.teacherId).toBe(true);
    const sessionId = await committedSession(enrollment, {
      day: '2063-01-16',
      startLocal: '10:10:00',
      startsAt: '2063-01-16T08:10:00Z',
      endsAt: '2063-01-16T09:10:00Z',
    });

    const settled = await raceHoldingStudent(
      enrollment.studentId,
      'users',
      enrollment.teacherId,
      '2063-01-16T08:00:00Z',
    );

    expect(settled).toEqual({ reminder: { ok: true }, other: { ok: true } });
    expect(await remindersOf(sessionId, enrollment)).toEqual(bothOffsets(sessionId, enrollment.id));
  });

  it('the student’s account, then the session (a ban’s or a deletion’s order): both commit, the reminders written', async () => {
    const enrollment = await studentFirstEnrollment();
    const sessionId = await committedSession(enrollment, {
      day: '2063-02-16',
      startLocal: '10:10:00',
      startsAt: '2063-02-16T08:10:00Z',
      endsAt: '2063-02-16T09:10:00Z',
    });

    const settled = await raceHoldingStudent(
      enrollment.studentId,
      'sessions',
      sessionId,
      '2063-02-16T08:00:00Z',
    );

    expect(settled).toEqual({ reminder: { ok: true }, other: { ok: true } });
    expect(await remindersOf(sessionId, enrollment)).toEqual(bothOffsets(sessionId, enrollment.id));
  });
});

// 005:T052 (SRS DEC-192; the owner, 2026-12-24): «الشيخ في انتظارك», over the events the video provider's
// webhook writes.
describe('send-reminder: the push that the other party waits, over the recorded events (005:T052)', () => {
  /** A session that began at 08:00Z, its events as `[kind, who, minute after the start]`. */
  async function begunSession(
    events: readonly (readonly ['joined' | 'left' | 'room_ended', 'teacher' | 'student', number])[],
  ) {
    const enrollment = await committedEnrollment();
    const sessionId = await committedSession(enrollment, {
      day: '2062-04-03',
      startLocal: '10:00:00',
      startsAt: '2062-04-03T08:00:00Z',
      endsAt: '2062-04-03T09:00:00Z',
    });
    for (const [kind, who, minute] of events) {
      const ended = kind === 'room_ended';
      await insertRow(setup, 'session_participant_events', {
        session_id: sessionId,
        user_id: ended ? null : who === 'teacher' ? enrollment.teacherId : enrollment.studentId,
        event_type: kind,
        connection_ref: ended ? null : `${who}-1`,
        occurred_at: `2062-04-03T08:0${String(minute)}:00Z`,
        provider_event_id: `spec_t052_${randomUUID()}`,
      });
    }
    return { enrollment, sessionId };
  }
  const toldOf = async ({ teacherId, studentId }: Enrollment) => {
    const { rows } = await setup.query<{ user_id: string; type: string }>(
      `SELECT user_id, type::text AS type FROM "notifications"
        WHERE user_id = ANY($1) AND type::text LIKE 'session_%_waiting'`,
      [[teacherId, studentId]],
    );
    return rows.map(({ user_id, type }) => [user_id === teacherId ? 'teacher' : 'student', type]);
  };

  it.each([
    ['the teacher', 'teacher', 'student', 'session_teacher_waiting'],
    ['the student', 'student', 'teacher', 'session_student_waiting'],
  ] as const)(
    '%s inside: the other is told, once over three runs',
    async (_n, inside, other, type) => {
      const { enrollment, sessionId } = await begunSession([['joined', inside, 0]]);

      const early = sweepAt('2062-04-03T08:01:59Z');
      await early.run();
      expect(await toldOf(enrollment)).toEqual([]);

      for (const minute of ['02', '03', '09']) await sweepAt(`2062-04-03T08:${minute}:00Z`).run();
      expect(await toldOf(enrollment)).toEqual([[other, type]]);
      expect(
        (await remindersOf(sessionId, enrollment)).filter(({ offset }) => offset === 0),
      ).toEqual([
        {
          user: other,
          offset: 0,
          notificationOfSameUser: true,
          payload: { session_id: sessionId, enrollment_id: enrollment.id },
        },
      ]);
    },
  );

  it.each([
    [
      'both are inside',
      [
        ['joined', 'teacher', 0],
        ['joined', 'student', 1],
      ],
    ],
    [
      'the one who entered left',
      [
        ['joined', 'teacher', 0],
        ['left', 'teacher', 1],
      ],
    ],
    [
      'the other entered and left',
      [
        ['joined', 'teacher', 0],
        ['joined', 'student', 0],
        ['left', 'student', 1],
      ],
    ],
    [
      'the room ended',
      [
        ['joined', 'teacher', 0],
        ['room_ended', 'teacher', 1],
      ],
    ],
    ['nobody entered', []],
  ] as const)('tells nobody when %s', async (_case, events) => {
    const { enrollment } = await begunSession(events);
    await sweepAt('2062-04-03T08:03:00Z').run();
    expect(await toldOf(enrollment)).toEqual([]);
  });

  it('tells until minute 15, the last entry that can hold the session, and nobody from it (004:T110)', async () => {
    const { enrollment } = await begunSession([['joined', 'teacher', 9]]);
    await sweepAt('2062-04-03T08:15:00Z').run();
    expect(await toldOf(enrollment)).toEqual([]);
    await sweepAt('2062-04-03T08:14:59Z').run();
    expect(await toldOf(enrollment)).toEqual([['student', 'session_teacher_waiting']]);
  });
});

describe('send-reminder: the re-send over notifications.created_at (005:T017, SRS DEC-74)', () => {
  it('queues again the unpushed rows created in [now − 30, now − 5) minutes, and no other', async () => {
    const userId = await makeUser(setup);
    users.push(userId);
    const row = (createdAt: string, pushedAt: string | null = null): Promise<string> =>
      insertRow(setup, 'notifications', {
        user_id: userId,
        type: 'payment_failed',
        title_key: 'notifications.push.payment_failed.title',
        body_key: 'notifications.push.payment_failed.body',
        payload: JSON.stringify({}),
        created_at: createdAt,
        updated_at: createdAt,
        pushed_at: pushedAt,
      });
    const justInside = await row('2062-03-01T07:54:59.999Z');
    const oldest = await row('2062-03-01T07:30:00Z');
    const atTheWait = await row('2062-03-01T07:55:00Z');
    const tooYoung = await row('2062-03-01T07:55:01Z');
    const tooOld = await row('2062-03-01T07:29:59.999Z');
    const twoDaysOld = await row('2062-02-27T08:00:00Z');
    const pushed = await row('2062-03-01T07:50:00Z', '2062-03-01T07:51:00Z');
    const sweep = sweepAt('2062-03-01T08:00:00Z');

    await sweep.run();

    const mine = new Set([justInside, oldest, atTheWait, tooYoung, tooOld, twoDaysOld, pushed]);
    expect(sweep.queued.filter((id) => mine.has(id)).sort()).toEqual([justInside, oldest].sort());
  });
});
