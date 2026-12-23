// T029 of specs/005-certification (FR-NOTIF-2, FR-632; SRS DEC-142): the notification centre over the
// real `notifications` table, with the module's own store and the application role, as `main.ts`
// binds it.
//
//   - a user reads only his own rows, newest first, 20 a page: rows of one instant, and rows a
//     microsecond apart, are neither lost nor repeated, and rows that arrive between two pages move
//     nothing; a cursor that is another account's row reads nothing;
//   - the count falls when a row is read, and a second reading keeps the first instant;
//   - «تعليم الكل كمقروء» zeroes the count and leaves the other account's rows untouched;
//   - another account's row answers the mark as an id that does not exist, nothing written;
//   - that the other party waits in a session (005:T052) is neither listed, counted nor marked;
//   - the switch off refuses the four calls while the one writer still records;
//   - the expression `main.ts` binds as the surface's `notifications`, run as it is written there, answers
//     the four calls through the whole user surface, none of them INTERNAL.
//
// The rows are committed, under accounts of this spec's own, since the service opens its own
// transactions.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

import ts from 'typescript';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import * as booking from '../../apps/api/src/modules/booking/index.js';
import * as identity from '../../apps/api/src/modules/identity/index.js';
import * as notifications from '../../apps/api/src/modules/notifications/index.js';
import type { RateLimiter } from '../../apps/api/src/platform/guards/rate-limit.guard.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import {
  bindToTransaction,
  RequestLive,
  unboundBus,
} from '../../apps/api/src/platform/live/live-publisher.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import { appRouter } from '../../apps/api/src/surfaces/app.router.js';
import { type AppServices, createAppContext } from '../../apps/api/src/surfaces/context.js';
import { createAppCallerFactory } from '../../apps/api/src/surfaces/procedures.js';
import { addMinutes } from '../../packages/time/src/index.js';
import { connectAsApplication, type Db, insertRow, makeUser } from './harness';

const { createNotificationCentre, createNotificationWriter } = notifications;
const log = createLogger({ level: 'fatal' });
/** Midday, far enough in the past that nothing the spec writes is ahead of the clock. */
const BASE = '2026-12-01T10:00:00';

let db: Db;
let database: Database;
let centre: notifications.NotificationCentre;
let switchedOn = 1;
let userId: string;
let otherId: string;

beforeAll(async () => {
  db = await connectAsApplication();
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  centre = createNotificationCentre({
    database,
    settings: {
      read: async (key, schema) => {
        if (key !== 'notification_centre_enabled') throw new Error(`unexpected setting ${key}`);
        return schema.parse(switchedOn);
      },
    },
    timezoneOf: identity.accountTimezone,
    // 002:T248: the names and times are notification-details.spec.ts'.
    detailsOf: async () => new Map(),
  });
});

afterAll(async () => {
  await db?.end();
  if (database !== undefined) await closeDatabase(database);
});

beforeEach(async () => {
  switchedOn = 1;
  userId = await makeUser(db, { gender: 'male' });
  otherId = await makeUser(db, { gender: 'female' });
});

/** One stored row of `owner`'s at `createdAt` (a Postgres timestamptz literal). */
function stored(
  owner: string,
  createdAt: string,
  readAt: string | null = null,
  type = 'session_reminder',
): Promise<string> {
  return insertRow(db, 'notifications', {
    user_id: owner,
    type,
    title_key: `notifications.push.${type}.title`,
    body_key: `notifications.push.${type}.body`,
    payload: JSON.stringify({ session_id: randomUUID() }),
    created_at: createdAt,
    read_at: readAt,
  });
}

/** `count` rows of `owner`'s, all at one instant, in the order the list must answer them. */
async function sameInstant(owner: string, count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let index = 0; index < count; index += 1) ids.push(await stored(owner, `${BASE}Z`));
  return ids.toSorted().toReversed();
}

async function readAtsOf(owner: string): Promise<(string | null)[]> {
  const { rows } = await db.query<{ read_at: string | null }>(
    'SELECT read_at::text FROM notifications WHERE user_id = $1 ORDER BY id',
    [owner],
  );
  return rows.map((row) => row.read_at);
}

const listed = async (owner: string, cursor?: string) => {
  const page = await centre.list({ userId: owner }, cursor === undefined ? {} : { cursor }, log);
  return { ids: page.items.map((item) => item.notificationId), next: page.nextCursor };
};

describe('the notification centre over the real table (005:T029)', () => {
  it('lists only the caller’s rows, newest first, in both directions', async () => {
    const old = await stored(userId, `${BASE}Z`);
    const hers = await stored(otherId, '2026-12-02T10:00:00Z');
    const recent = await stored(userId, '2026-12-03T10:00:00Z');

    expect(await listed(userId)).toEqual({ ids: [recent, old], next: undefined });
    expect(await listed(otherId)).toEqual({ ids: [hers], next: undefined });
  });

  it('orders by the instant, not by the order of writing', async () => {
    const recent = await stored(userId, '2026-12-03T10:00:00Z');
    const old = await stored(userId, `${BASE}Z`);
    expect((await listed(userId)).ids).toEqual([recent, old]);
  });

  it('pages 45 rows of one instant with none lost or repeated', async () => {
    const all = await sameInstant(userId, 45);
    const first = await listed(userId);
    const second = await listed(userId, first.next);
    const third = await listed(userId, second.next);
    expect([first.ids.length, second.ids.length, third.ids.length]).toEqual([20, 20, 5]);
    expect([...first.ids, ...second.ids, ...third.ids]).toEqual(all);
    expect(third.next).toBeUndefined();
  });

  it('keeps apart rows a microsecond from one another at a page’s edge', async () => {
    const ids: string[] = [];
    for (let index = 0; index < 25; index += 1) {
      ids.push(await stored(userId, `${BASE}.${String(100_000 + 24 - index)}Z`));
    }
    const first = await listed(userId);
    const second = await listed(userId, first.next);
    expect([...first.ids, ...second.ids]).toEqual(ids);
  });

  it('rows that arrive between two pages move nothing', async () => {
    const all = await sameInstant(userId, 25);
    const first = await listed(userId);
    const arrived = await stored(userId, '2026-12-04T10:00:00Z');
    const second = await listed(userId, first.next);
    expect([...first.ids, ...second.ids]).toEqual(all);
    expect((await listed(userId)).ids[0]).toBe(arrived);
  });

  it('a cursor that is another account’s row, or no row, reads nothing', async () => {
    const mine = await stored(userId, `${BASE}Z`);
    const hers = await stored(otherId, '2026-12-02T10:00:00Z');
    expect((await listed(userId)).ids).toEqual([mine]);
    expect((await listed(userId, hers)).ids).toEqual([]);
    expect((await listed(userId, randomUUID())).ids).toEqual([]);
  });

  it('the count falls when a row is read, and a second reading keeps the first instant', async () => {
    const one = await stored(userId, `${BASE}Z`);
    await stored(userId, '2026-12-02T10:00:00Z');
    await stored(otherId, '2026-12-02T10:00:00Z');
    await expect(centre.unreadCount({ userId }, log)).resolves.toEqual({ unread: 2 });

    const first = await centre.markRead({ userId }, { notificationId: one }, log);
    await expect(centre.unreadCount({ userId }, log)).resolves.toEqual({ unread: 1 });
    const again = await centre.markRead({ userId }, { notificationId: one }, log);

    expect(again).toEqual(first);
    const now = new Date();
    expect(Date.parse(first.readAt)).toBeGreaterThan(Date.parse(addMinutes(now, -1)));
    expect(Date.parse(first.readAt)).toBeLessThan(Date.parse(addMinutes(now, 1)));
    const page = await centre.list({ userId }, {}, log);
    expect(page.items.map((item) => item.read)).toEqual([false, true]);
  });

  it('two readings at once mark it once, at one instant', async () => {
    const one = await stored(userId, `${BASE}Z`);
    const [a, b] = await Promise.all([
      centre.markRead({ userId }, { notificationId: one }, log),
      centre.markRead({ userId }, { notificationId: one }, log),
    ]);
    expect(a).toEqual(b);
    expect(Date.parse(a.readAt)).not.toBeNaN();
  });

  it('another account’s row answers as an id that does not exist, nothing written', async () => {
    const hers = await stored(otherId, `${BASE}Z`);
    const refused = await centre
      .markRead({ userId }, { notificationId: hers }, log)
      .catch((error: unknown) => error);
    // Already read by her, so its instant would be there to answer.
    const readByHer = await stored(otherId, `${BASE}Z`, '2026-12-01T11:00:00Z');
    const refusedRead = await centre
      .markRead({ userId }, { notificationId: readByHer }, log)
      .catch((error: unknown) => error);
    const unknown = await centre
      .markRead({ userId }, { notificationId: randomUUID() }, log)
      .catch((error: unknown) => error);

    expect(refused).toMatchObject({ code: 'NOT_FOUND' });
    expect(refused).toEqual(unknown);
    expect(refusedRead).toEqual(unknown);
    expect(await readAtsOf(otherId)).toEqual([null, '2026-12-01 11:00:00+00']);
  });

  it('marking all zeroes the caller’s count, keeps earlier instants and spares the other’s rows', async () => {
    await stored(userId, `${BASE}Z`, '2026-12-01T11:00:00Z');
    await stored(userId, `${BASE}Z`);
    await stored(userId, `${BASE}Z`);
    await stored(otherId, `${BASE}Z`);
    const [before] = await readAtsOf(userId);

    await expect(centre.markAllRead({ userId }, log)).resolves.toEqual({ marked: 2 });

    await expect(centre.unreadCount({ userId }, log)).resolves.toEqual({ unread: 0 });
    await expect(centre.unreadCount({ userId: otherId }, log)).resolves.toEqual({ unread: 1 });
    expect((await readAtsOf(userId))[0]).toBe(before);
    expect(await readAtsOf(otherId)).toEqual([null]);
    await expect(centre.markAllRead({ userId }, log)).resolves.toEqual({ marked: 0 });
  });

  // 005:T052 (SRS DEC-192): on the phone only.
  it('neither lists, counts nor marks that the other party waits in a session', async () => {
    const waiting = await stored(userId, '2026-12-03T10:00:00Z', null, 'session_teacher_waiting');
    await stored(userId, '2026-12-03T11:00:00Z', null, 'session_student_waiting');
    const reminder = await stored(userId, `${BASE}Z`);

    expect(await listed(userId)).toEqual({ ids: [reminder], next: undefined });
    expect(await listed(userId, waiting)).toEqual({ ids: [], next: undefined });
    await expect(centre.unreadCount({ userId }, log)).resolves.toEqual({ unread: 1 });
    await expect(centre.markAllRead({ userId }, log)).resolves.toEqual({ marked: 1 });
  });

  it('off refuses the four calls, writes nothing, and the writer still records', async () => {
    const one = await stored(userId, `${BASE}Z`);
    switchedOn = 0;
    for (const call of [
      () => centre.list({ userId }, {}, log),
      () => centre.unreadCount({ userId }, log),
      () => centre.markRead({ userId }, { notificationId: one }, log),
      () => centre.markAllRead({ userId }, log),
    ]) {
      await expect(call()).rejects.toMatchObject({ code: 'CONFLICT' });
    }
    expect(await readAtsOf(userId)).toEqual([null]);

    const writer = createNotificationWriter({
      database,
      queue: { enqueue: async () => undefined },
      log,
    });
    const live = new RequestLive(unboundBus, log);
    await database.$transaction(async (tx) => {
      const release = bindToTransaction(tx, live);
      await writer.record(tx, {
        userId,
        type: 'session_reminder',
        payload: { sessionId: randomUUID() },
      });
      release();
    });
    expect(await readAtsOf(userId)).toEqual([null, null]);
  });
});

/** The text of the `notifications` member of `main.ts`'s `services`, or undefined when it has none. */
function boundInMain(): string | undefined {
  const text = readFileSync(new URL('../../apps/api/src/main.ts', import.meta.url), 'utf8');
  const source = ts.createSourceFile('main.ts', text, ts.ScriptTarget.Latest, true);
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (name.getText(source) !== 'services' || initializer === undefined) continue;
      if (!ts.isObjectLiteralExpression(initializer)) continue;
      for (const member of initializer.properties) {
        if (ts.isPropertyAssignment(member) && member.name.getText(source) === 'notifications') {
          return member.initializer.getText(source);
        }
      }
    }
  }
  return undefined;
}

describe('the centre as main.ts binds it (005:T029)', () => {
  it('answers the four calls through the user surface, for either role', async () => {
    const bound = boundInMain();
    expect(bound).toBeDefined();
    const settings = { read: async () => 1 };
    const services = {
      settings,
      // The names the expression uses are main.ts's own: the three modules, the client and the settings.
      notifications: runInNewContext(`(${bound})`, {
        notifications,
        identity,
        booking,
        database,
        settings,
      }),
    } as unknown as AppServices;
    const callerOf = createAppCallerFactory(appRouter);
    for (const [owner, role] of [
      [userId, 'student'],
      [otherId, 'teacher'],
    ] as const) {
      const row = await stored(owner, `${BASE}Z`);
      const person = {
        userId: owner,
        sessionId: randomUUID(),
        gender: 'male' as const,
        preferredLanguage: 'ar' as const,
        accountStatus: 'active' as const,
      };
      const session =
        role === 'student'
          ? { ...person, role }
          : {
              ...person,
              role,
              teacher: {
                verificationStatus: 'approved' as const,
                payoutVerified: true,
                applicationStatus: 'approved' as const,
              },
            };
      const caller = callerOf(
        createAppContext({
          session,
          log,
          rateLimiter: { check: async () => undefined } as unknown as RateLimiter,
          clientAddress: '203.0.113.9',
          services,
        }),
      );
      const page = await caller.notifications.list({});
      expect(page.items.map((item) => item.notificationId)).toEqual([row]);
      expect(await caller.notifications.unreadCount({})).toEqual({ unread: 1 });
      const marked = await caller.notifications.markRead({ notificationId: row });
      expect(marked.notificationId).toBe(row);
      expect(await caller.notifications.markAllRead({})).toEqual({ marked: 0 });
    }
  });
});
