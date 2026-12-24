// R3 T094 of specs/004-sessions — the chat's block over the real tables (SRS DEC-137, FR-SESS-22,
// FR-ADMIN-4 as amended; FR-518; ADR 0015 as amended): the chat services with the module's store and
// booking's `createEnrollmentSide`, as `main.ts` binds them.
//
//   - a party's block writes one `chat_blocks` row naming both parties and touches nothing else:
//     the enrollment's row and its sessions unchanged;
//   - while it stands, the blocked party's text and the blocker's own are refused `FORBIDDEN`, nothing
//     written; the lift reopens the chat, and every block and lift stays on record;
//   - a send waiting on the locks a block takes (both accounts, then the enrollment), held by a
//     transaction that blocks the chat, reads the block that transaction committed and is refused,
//     nothing written (the re-read under the lock);
//   - a block does not stop the join: a party of a blocked chat gets the session's token;
//   - a block does not stop the evaluation: an ended session of a blocked chat is settled as an
//     unblocked twin's is;
//   - the administrator's lift names him, once; a lifted block answers as it is.
//
// The rows are committed, each probe writing parents of its own, since the services open their own
// transactions. Every connection is the application role.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomBytes } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { evaluateSessions } from '../../apps/api/src/jobs/evaluate-sessions.js';
import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import {
  type ChatServices,
  createChatBlockAdministration,
  createChatServices,
} from '../../apps/api/src/modules/chat/index.js';
import {
  createCompletion,
  createSessionsServices,
  type EvaluationStore,
  evaluationStore,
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
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import { createVideoPort } from '../../apps/api/src/platform/ports/video/index.js';
import type { LivePublisher } from '../../apps/api/src/platform/live/live-publisher.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { addMinutes } from '../../packages/time/src/index.js';
import {
  connectAsApplication,
  type Db,
  enrollmentValues,
  insertRow,
  makeAdmin,
  makeOffer,
  makeUser,
} from './harness';

const SETTINGS: Readonly<Record<string, unknown>> = {
  chat_page_size: 50,
  chat_block_enabled: 1,
  admin_list_page_size: 50,
  early_join_lead_minutes: 15,
  video_empty_timeout_seconds: 300,
  video_departure_timeout_seconds: 20,
  enrollment_restore_window_days: 7,
  dispute_window_hours: 72,
  // 004:T113 (rule d): completion and a revision read it after a ruling.
  ruling_revision_hours: 24,
  session_evaluation_delay_minutes: 2,
  attendance_threshold_pct: 70,
  join_window_minutes: 10,
  minimum_connection_seconds: 60,
  attendance_wait_minutes: 5,
  room_close_grace_minutes: 1,
  room_close_retry_minutes: 10,
  slot_release_buffer_weeks: 0,
  first_session_lead_hours: 24,
};
const settings: SettingsReader = {
  read: async (key, schema) => {
    if (!(key in SETTINGS)) throw new Error(`unexpected setting ${key}`);
    return schema.parse(SETTINGS[key]);
  },
};
const log = createLogger({ level: 'fatal' });
const quiet: LivePublisher = { afterCommit: () => undefined };
const VIDEO = {
  VIDEO_PROVIDER: 'fake',
  ENCRYPTION_KEY: randomBytes(32).toString('base64'),
} as const;
const NO_PUSH = { record: async () => undefined };
const UNKEYED = {
  run: () => Promise.reject(new Error('nothing is keyed here')),
  runOn: () => Promise.reject(new Error('nothing is keyed here')),
};

let db: Db;
let watcher: Db;
let database: Database;
let chat: ChatServices;
/** This file's sessions: the only ones its evaluation run sees. */
const own = new Set<string>();

beforeAll(async () => {
  [db, watcher] = await Promise.all([connectAsApplication(), connectAsApplication()]);
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  const transactions = transactionsOver(database);
  chat = createChatServices({
    transactions,
    // The send's key is not this spec's subject: its effect runs in its own transaction.
    idempotency: {
      run: <T>(_keyed: unknown, effect: (tx: Transaction) => Promise<T>) =>
        transactions.run(effect),
    },
    settings,
    enrollments: createEnrollmentSide({ settings }),
    storage: { temporaryLink: async () => 'https://files.invalid/x' },
  });
});

afterAll(async () => {
  await Promise.all([db?.end(), watcher?.end()]);
  if (database !== undefined) await closeDatabase(database);
});

interface ChatWorld {
  readonly enrollmentId: string;
  readonly sessionId: string;
  readonly studentId: string;
  readonly teacherId: string;
}

/**
 * A male student and an approved, visible male teacher with a confirmed enrollment and one session
 * of an hour starting `startsInMinutes` from now (negative: over).
 */
async function chatWorld(startsInMinutes: number): Promise<ChatWorld> {
  const offer = await makeOffer(db);
  await insertRow(db, 'teacher_profiles', {
    user_id: offer.teacherId,
    bio: 'Probe',
    qualification_summary: 'Probe',
    verification_status: 'approved',
    application_status: 'approved',
    payout_verified_at: '2026-10-01T00:00:00Z',
  });
  const studentId = await makeUser(db, { gender: 'male', display_name: 'طالب الفحص' });
  const enrollmentId = await insertRow(db, 'enrollments', {
    ...enrollmentValues(offer, studentId),
    status: 'confirmed',
    confirmed_at: '2026-10-04T07:05:00Z',
  });
  const startsAt = new Date(addMinutes(new Date(), startsInMinutes));
  const iso = startsAt.toISOString();
  const sessionId = await insertRow(db, 'sessions', {
    enrollment_id: enrollmentId,
    teacher_user_id: offer.teacherId,
    student_user_id: studentId,
    sequence_number: 1,
    scheduled_date_local: iso.slice(0, 10),
    scheduled_start_time_local: iso.slice(11, 19),
    timezone: 'Africa/Abidjan',
    scheduled_start_at: startsAt.toISOString(),
    scheduled_end_at: new Date(addMinutes(startsAt, 60)).toISOString(),
    status: 'scheduled',
  });
  own.add(sessionId);
  return { enrollmentId, sessionId, studentId, teacherId: offer.teacherId };
}

async function refusalOf(call: Promise<unknown>): Promise<DomainError> {
  try {
    await call;
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error('answered where it must be refused');
}

const send = (world: ChatWorld, userId: string) =>
  chat.send(
    { userId },
    { enrollmentId: world.enrollmentId, body: 'السلام عليكم', idempotencyKey: `k-${userId}` },
    log,
    quiet,
  );

async function messageCount(world: ChatWorld): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM chat_messages WHERE enrollment_id = $1',
    [world.enrollmentId],
  );
  return rows[0]?.n ?? -1;
}

async function blocksOf(world: ChatWorld) {
  const { rows } = await db.query<{
    blocker_user_id: string;
    blocked_user_id: string;
    lifted: boolean;
    lifted_by_admin_id: string | null;
  }>(
    `SELECT blocker_user_id, blocked_user_id, lifted_at IS NOT NULL AS lifted, lifted_by_admin_id
       FROM chat_blocks WHERE enrollment_id = $1 ORDER BY id`,
    [world.enrollmentId],
  );
  return rows;
}

/** The enrollment's row and its session's, as a block must leave them. */
async function untouched(world: ChatWorld) {
  const { rows } = await db.query(
    `SELECT e.updated_at AS enrollment_updated, e.status::text AS enrollment_status,
            s.updated_at AS session_updated, s.status::text AS session_status, s.provider_room_id
       FROM enrollments e JOIN sessions s ON s.enrollment_id = e.id WHERE e.id = $1`,
    [world.enrollmentId],
  );
  return rows[0];
}

describe('the chat block over the real tables (R3 T094, FR-518)', () => {
  it('writes one block naming both parties and touches neither the enrollment nor its session', async () => {
    const world = await chatWorld(5);
    const before = await untouched(world);
    expect(
      await chat.block({ userId: world.studentId }, { enrollmentId: world.enrollmentId }, log),
    ).toEqual({ blockedByMe: true });
    expect(await blocksOf(world)).toEqual([
      {
        blocker_user_id: world.studentId,
        blocked_user_id: world.teacherId,
        lifted: false,
        lifted_by_admin_id: null,
      },
    ]);
    expect(await untouched(world)).toEqual(before);
  });

  it('refuses the blocked party and the blocker FORBIDDEN, nothing written; the lift reopens it, on record', async () => {
    const world = await chatWorld(5);
    await chat.block({ userId: world.studentId }, { enrollmentId: world.enrollmentId }, log);
    for (const sender of [world.teacherId, world.studentId]) {
      const refused = await refusalOf(send(world, sender));
      expect(refused.code).toBe('FORBIDDEN');
      expect(refused.details).toEqual([{ path: 'cause', code: 'chat_blocked' }]);
    }
    expect(await messageCount(world)).toBe(0);
    await chat.unblock({ userId: world.studentId }, { enrollmentId: world.enrollmentId }, log);
    expect((await send(world, world.teacherId)).mine).toBe(true);
    expect(await messageCount(world)).toBe(1);
    expect(await blocksOf(world)).toEqual([
      {
        blocker_user_id: world.studentId,
        blocked_user_id: world.teacherId,
        lifted: true,
        lifted_by_admin_id: null,
      },
    ]);
  });

  it('a send waiting on the locks of a transaction that blocks the chat reads its block and is refused', async () => {
    const world = await chatWorld(5);
    const { rows } = await watcher.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    const blockerPid = rows[0]?.pid ?? -1;
    await watcher.query('BEGIN');
    let sending: Promise<DomainError> | undefined;
    try {
      // As `chat.block` takes them: both accounts in id order, then the enrollment.
      await watcher.query('SELECT 1 FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [
        [world.studentId, world.teacherId],
      ]);
      await watcher.query('SELECT 1 FROM enrollments WHERE id = $1 FOR UPDATE', [
        world.enrollmentId,
      ]);
      await watcher.query(
        `INSERT INTO chat_blocks (enrollment_id, blocker_user_id, blocked_user_id, blocked_at)
         VALUES ($1, $2, $3, clock_timestamp())`,
        [world.enrollmentId, world.studentId, world.teacherId],
      );
      sending = refusalOf(send(world, world.teacherId));
      await waitingOn(blockerPid);
      await watcher.query('COMMIT');
    } catch (error) {
      await watcher.query('ROLLBACK');
      throw error;
    }
    const refused = await sending;
    expect(refused.code).toBe('FORBIDDEN');
    expect(await messageCount(world)).toBe(0);
  });

  it('does not stop the join: a party of a blocked chat gets the session’s token', async () => {
    const world = await chatWorld(5);
    await chat.block({ userId: world.teacherId }, { enrollmentId: world.enrollmentId }, log);
    const sessions = createSessionsServices({
      notifications: NO_PUSH,
      transactions: transactionsOver(database),
      settings,
      video: createVideoPort(VIDEO),
      enrollmentSide: createEnrollmentSide({ settings }),
      store: sessionsStore,
      idempotency: UNKEYED,
    });
    for (const userId of [world.studentId, world.teacherId]) {
      const joined = await sessions.join({ userId }, { sessionId: world.sessionId }, log);
      expect(joined.token.length).toBeGreaterThan(0);
    }
  });

  it('does not stop the evaluation: an ended session of a blocked chat is settled as its unblocked twin', async () => {
    const [blocked, twin] = [await chatWorld(-180), await chatWorld(-180)];
    await chat.block({ userId: blocked.studentId }, { enrollmentId: blocked.enrollmentId }, log);
    const ownStore: EvaluationStore = {
      ...evaluationStore,
      // The sweep is global: every due session of the database read, this file's kept.
      dueForEvaluation: async (tx, dueBy, after, limit) => {
        const mine = [];
        let cursor = after;
        for (;;) {
          const page = await evaluationStore.dueForEvaluation(tx, dueBy, cursor, 500);
          mine.push(...page.filter(({ id }) => own.has(id)));
          if (page.length < 500) break;
          cursor = page.at(-1)?.id;
        }
        return mine.slice(0, limit);
      },
      cancelledInJoinPeriod: async (tx, at, joinOpensBy) =>
        (await evaluationStore.cancelledInJoinPeriod(tx, at, joinOpensBy)).filter((id) =>
          own.has(id),
        ),
      dueRoomCloses: async (tx, endedBy, endedAfter, after, limit) => {
        const page = await evaluationStore.dueRoomCloses(tx, endedBy, endedAfter, after, limit);
        return { due: page.due.filter((id) => own.has(id)), next: page.next };
      },
    };
    const enrollments = createEnrollmentSide({ settings });
    await evaluateSessions({
      database,
      settings,
      enrollments,
      completion: createCompletion({ enrollments, settings }),
      video: createVideoPort(VIDEO),
      log,
      report: (error) => {
        throw error;
      },
      store: ownStore,
    }).handle({});
    const settled = async (world: ChatWorld) => {
      const { rows } = await db.query<{ status: string; evaluated: boolean }>(
        'SELECT status::text, evaluated_at IS NOT NULL AS evaluated FROM sessions WHERE id = $1',
        [world.sessionId],
      );
      return rows[0];
    };
    const [blockedSession, twinSession] = [await settled(blocked), await settled(twin)];
    expect(twinSession?.evaluated).toBe(true);
    expect(blockedSession).toEqual(twinSession);
  });

  it('the administrator’s lift names him, once; a lifted block answers as it is', async () => {
    const world = await chatWorld(5);
    const admin = await makeAdmin(db);
    await chat.block({ userId: world.teacherId }, { enrollmentId: world.enrollmentId }, log);
    const administration = createChatBlockAdministration({ settings });
    const transactions = transactionsOver(database);
    const page = await transactions.run((tx) =>
      administration.ofEnrollment(tx, { enrollmentId: world.enrollmentId }),
    );
    const blockId = page.blocks[0]?.blockId ?? '';
    const first = await transactions.run((tx) =>
      administration.lift(tx, admin, { blockId, reason: 'سبب الفحص' }, log),
    );
    expect(first).toMatchObject({ lifted: true, block: { liftedBy: 'admin' } });
    const again = await transactions.run((tx) =>
      administration.lift(tx, admin, { blockId, reason: 'سبب الفحص' }, log),
    );
    expect(again).toEqual({ lifted: false, block: first.block });
    expect(await blocksOf(world)).toEqual([
      {
        blocker_user_id: world.teacherId,
        blocked_user_id: world.studentId,
        lifted: true,
        lifted_by_admin_id: admin,
      },
    ]);
    expect((await send(world, world.studentId)).mine).toBe(true);
    const ofUser = await transactions.run((tx) =>
      administration.ofUser(tx, { targetUserId: world.studentId }),
    );
    expect(ofUser.blocks.map((row) => row.blockId)).toEqual([blockId]);
  });
});

/** Resolves once a backend's row lock waits on `blockerPid`; fails after about two seconds. */
async function waitingOn(blockerPid: number): Promise<void> {
  for (let look = 0; look < 100; look += 1) {
    const { rows } = await db.query<{ waiting: boolean }>(
      `SELECT count(*) > 0 AS waiting FROM pg_stat_activity
        WHERE wait_event_type = 'Lock' AND query LIKE '%FOR UPDATE%'
          AND $1 = ANY(pg_blocking_pids(pid))`,
      [blockerPid],
    );
    if (rows[0]?.waiting === true) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('the send never waited on the blocking transaction');
}
