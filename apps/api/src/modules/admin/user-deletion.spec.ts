// 002:T230 (FR-ADMIN-22 as amended 2026-12-18; PR #179 r1 follow-up 5): `users.delete` asks a current
// code of the caller's own second factor, as `admins.disable` does (T149). No code, an expired code and a
// code already spent are refused and delete nothing; a fresh one deletes as before, and spends it. Over
// the real database, identity's deletion as `main.ts` hands it (its ports answering «none» for a
// student). It sits in the module: only the admin module may reach its services (R-API-4).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { MemorySingleUseMarks } from '../../platform/redis/single-use-marks.fixtures.js';
import { closeDatabase, type Transaction } from '../../platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../platform/db/spec-database.fixtures.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { IdempotencyRepository } from '../../platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { AccountConsequences, createIdentityServices } from '../identity/index.js';
import {
  type AdminWorld,
  buildAdmin,
  inTransaction,
  openSpecDatabase,
  SEEDED_ADMIN_SETTINGS,
  settingsOf,
  SPEC_ENCRYPTION_KEY,
  type SpecAdmin,
} from './__fixtures__/admin.js';
import { deletionForFreshCode } from './user-deletion.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

const SILENT = { warn: () => undefined, info: () => undefined, error: () => undefined };
const settings = settingsOf({
  ...SEEDED_ADMIN_SETTINGS,
  idempotency_key_ttl_hours: 24,
  account_deletion_grace_days: 30,
});
const unreachable = () => Promise.reject(new Error('spec: not reached'));

let world: AdminWorld;
let admin: SpecAdmin;
let remove: ReturnType<typeof deletionForFreshCode>;
beforeEach(async () => {
  world = buildAdmin(database);
  admin = await world.createAdministrator();
  const identity = createIdentityServices({
    database,
    settings,
    encryptionKey: SPEC_ENCRYPTION_KEY,
    cipher: world.cipher,
    marks: new MemorySingleUseMarks(() => new Date()),
    signIn: {
      verifyIdentityToken: unreachable,
      exchangeAuthorization: unreachable,
      revoke: unreachable,
    },
    email: { deliver: async () => undefined },
    storage: { temporaryLink: unreachable, remove: async () => undefined },
    log: SILENT,
    payment: { registerPayoutRecipient: unreachable },
    idempotency: new IdempotencyService<Transaction>({
      store: new IdempotencyRepository(database),
      settings,
    }),
    consequences: new AccountConsequences(),
    ongoingEnrollments: { count: async () => 0, live: async () => false },
    openIjazahRequests: { count: async () => 0 },
    openCases: { count: async () => 0 },
    report: () => undefined,
  });
  remove = deletionForFreshCode(world.admins, (tx, adminId, input) =>
    identity.deletion.deleteByAdministrator(tx, adminId, input),
  );
});

// The student's rows are identity's tables (R-API-6): written and read over a `pg` connection of the
// spec's own, as the admin fixtures' rows reach what no admin repository owns.
async function withRows<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: specDatabaseUrl('DATABASE_URL') });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** A student's account, as onboarding leaves it. */
function student(): Promise<string> {
  return withRows(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO users (email, gender, date_of_birth, display_name, preferred_language, timezone, account_status, updated_at)
       VALUES ($1, 'female', '1990-04-12', 'Spec Student', 'ar', 'Africa/Cairo', 'active', now()) RETURNING id`,
      [`t230-${randomUUID()}@example.com`],
    );
    const id = rows[0]?.id;
    if (id === undefined) throw new Error('spec: no student written');
    await client.query(
      `INSERT INTO user_roles (user_id, role, status, updated_at) VALUES ($1, 'student', 'active', now())`,
      [id],
    );
    return id;
  });
}

function deleted(userId: string): Promise<boolean> {
  return withRows(async (client) => {
    const { rows } = await client.query<{ gone: boolean }>(
      'SELECT deleted_at IS NOT NULL AS gone FROM users WHERE id = $1',
      [userId],
    );
    return rows[0]?.gone === true;
  });
}

const deleteFor = (userId: string, code: string | undefined) =>
  inTransaction(database, (tx) =>
    remove(tx, admin.adminId, {
      targetUserId: userId,
      reason: 'طلب صاحب الحساب الحذف عبر الدعم',
      idempotencyKey: randomUUID(),
      ...(code === undefined ? {} : { code }),
    }),
  );

async function refusalOf(work: Promise<unknown>): Promise<string> {
  const thrown: unknown = await work.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError))
    throw new Error(`expected a refusal, got ${String(thrown)}`);
  return thrown.code;
}

describe('users.delete for a fresh code (002:T230)', () => {
  it('no code: refused, nothing deleted', async () => {
    const userId = await student();
    expect(await refusalOf(deleteFor(userId, undefined))).toBe('CODE_INVALID');
    expect(await deleted(userId)).toBe(false);
  });

  it('an expired code: refused, nothing deleted', async () => {
    const userId = await student();
    const old = await world.currentCode(admin.adminId);
    world.clock.advance(10 * 60);
    expect(await refusalOf(deleteFor(userId, old))).toBe('CODE_INVALID');
    expect(await deleted(userId)).toBe(false);
  });

  it('a fresh code: deleted as before, and the code spent, so it deletes no one else', async () => {
    const first = await student();
    const second = await student();
    const code = await world.currentCode(admin.adminId);
    expect(await deleteFor(first, code)).toEqual({ replayed: false });
    expect(await deleted(first)).toBe(true);
    expect(await refusalOf(deleteFor(second, code))).toBe('CODE_INVALID');
    expect(await deleted(second)).toBe(false);
  });
});
