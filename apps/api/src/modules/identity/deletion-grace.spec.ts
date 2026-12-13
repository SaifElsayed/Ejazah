// R1 T206 (SRS DEC-136; FR-AUTH-14, FR-AUTH-15, DEC-55 as amended; ADR 0015 as amended): a confirmed
// deletion closes the account at once and T080's erasure runs when the grace ends.
//
// - THE CLOSURE: under the account's lock, after T080's and 005:T031's refusals, the pending
//   deletion's instant written on the database's clock, every session revoked (`account_deleted`),
//   the push tokens removed; nothing erased, no consequence, no mail. The old tokens are refused, and
//   a new sign-in carries the pending deletion, its erasure instant the request's plus
//   `account_deletion_grace_days`.
// - «إلغاء الحذف» (`cancelOwn`) clears the instant under the account's lock; nothing is pending then.
// - THE ERASURE (`eraseDue`, the sweep's per account) ⚠️ automatic and final: under the account's
//   lock, the instant read again and judged on the database's clock; not before the grace ends, T080's
//   erasure once it has; refused, and left pending, by an ongoing enrollment; the email free only then.
// - AN ADMINISTRATOR'S CANCEL (`cancelByAdministrator`): on the kind's transaction, keyed
//   `users.cancelDeletion`; refused `CONFLICT` `not_pending` when nothing is pending.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { addDays } from '@ijazah/time';
import pg from 'pg';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { hashPassword } from '../../platform/crypto/hashing.js';
import { closeDatabase, type Transaction } from '../../platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../platform/db/spec-database.fixtures.js';
import { bindToTransaction, RequestLive } from '../../platform/live/live-publisher.js';

import { buildDeletion, type Deletion } from './__fixtures__/deletion.js';
import { createAccount, openSpecDatabase, rowsOf } from './__fixtures__/identity.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

let spec: Deletion;
beforeEach(() => {
  spec = buildDeletion(database);
});

const rows = () => rowsOf(database);
const PASSWORD = 'a long spec passphrase 206';
const GRACE_SECONDS = 30 * 24 * 60 * 60;
const key = () => randomUUID();

async function emailAccount(role: 'student' | 'teacher' = 'student') {
  const { userId, email } = await createAccount(database, {
    role,
    passwordHash: await hashPassword(PASSWORD),
  });
  const tokens = await spec.identity.sessions.issue(userId);
  return { userId, email, ...tokens };
}

function closeAccount(userId: string) {
  return spec.deletion.deleteAccount(userId, {
    confirmation: 'حذف',
    reauth: { kind: 'password', password: PASSWORD },
    idempotencyKey: key(),
  });
}

/** The database's clock now. */
async function databaseNow(): Promise<Date> {
  const [row] = await database.$queryRaw<{ at: Date }[]>`SELECT clock_timestamp() AS at`;
  if (row === undefined) throw new Error('no clock');
  return row.at;
}

describe('a confirmed deletion closes the account at once (R1 T206)', () => {
  it('writes the pending instant on the database’s clock, revokes every session and removes the push tokens', async () => {
    const caller = await emailAccount();
    await spec.identity.sessions.issue(caller.userId);
    await rows().createPushToken(caller.userId, `spec-push-${randomUUID()}`);
    const before = await databaseNow();
    await closeAccount(caller.userId);
    const after = await databaseNow();

    const requestedAt = await rows().deletionRequestedAt(caller.userId);
    expect(requestedAt).toBeInstanceOf(Date);
    expect(requestedAt?.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(requestedAt?.getTime()).toBeLessThanOrEqual(after.getTime());
    const sessions = await rows().sessions(caller.userId);
    expect(sessions).toHaveLength(2);
    for (const session of sessions) {
      expect(session.revokedReason).toBe('account_deleted');
      expect(session.revokedAt).not.toBeNull();
    }
    expect(await rows().pushTokens(caller.userId)).toEqual([]);
    expect(spec.infos).toEqual([{ userId: caller.userId, reason: 'deletion_requested' }]);
  });

  it('erases nothing yet: the row live with its email, no consequence, no mail', async () => {
    const caller = await emailAccount('teacher');
    await closeAccount(caller.userId);
    await spec.settle();

    expect(await rows().deletedUser(caller.userId)).toMatchObject({
      deletedAt: null,
      email: caller.email,
    });
    expect(spec.terminations).toEqual([]);
    expect(spec.identity.mails().filter(({ to }) => to === caller.email)).toEqual([]);
    expect(spec.signInPort.calls.map(({ operation }) => operation)).not.toContain('revoke');
  });

  it('refuses the old tokens; a new sign-in succeeds and carries the pending deletion', async () => {
    const caller = await emailAccount();
    await closeAccount(caller.userId);
    await expect(spec.identity.sessions.refresh(caller.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect(await spec.identity.sessions.resolveUserSession(caller.accessToken)).toBeNull();

    const signedIn = await spec.identity.emailAuth.signIn(caller.email, PASSWORD);
    const requestedAt = await rows().deletionRequestedAt(caller.userId);
    if (!(requestedAt instanceof Date)) throw new Error('no pending deletion');
    // The instant in whole seconds, as the time package writes it.
    const erasesAt = addDays(requestedAt, 30);
    const session = await spec.identity.sessions.resolveUserSession(signedIn.accessToken);
    expect(session?.pendingDeletion).toEqual({ erasesAt });
    expect((await spec.identity.account.me(caller.userId)).pending.deletion).toEqual({ erasesAt });
  });

  it('a second confirmation while pending keeps the first instant', async () => {
    const caller = await emailAccount();
    await closeAccount(caller.userId);
    await rows().ageDeletion(caller.userId, 60);
    const first = await rows().deletionRequestedAt(caller.userId);
    await closeAccount(caller.userId);
    expect(await rows().deletionRequestedAt(caller.userId)).toEqual(first);
  });
});

describe('«إلغاء الحذف» restores the account (R1 T206)', () => {
  it('clears the instant; nothing is pending on the next call', async () => {
    const caller = await emailAccount();
    await closeAccount(caller.userId);
    const signedIn = await spec.identity.emailAuth.signIn(caller.email, PASSWORD);

    await spec.deletion.cancelOwn(caller.userId);

    expect(await rows().deletionRequestedAt(caller.userId)).toBeNull();
    const session = await spec.identity.sessions.resolveUserSession(signedIn.accessToken);
    expect(session?.userId).toBe(caller.userId);
    expect(session).not.toHaveProperty('pendingDeletion');
    expect((await spec.identity.account.me(caller.userId)).pending).not.toHaveProperty('deletion');
    expect(spec.infos).toContainEqual({ userId: caller.userId, reason: 'deletion_cancelled' });
  });

  it('changes nothing for an account with no pending deletion', async () => {
    const caller = await emailAccount();
    await spec.deletion.cancelOwn(caller.userId);
    expect(await rows().deletionRequestedAt(caller.userId)).toBeNull();
    expect(spec.infos).toEqual([]);
  });
});

describe('the erasure at the end of the grace (R1 T206) ⚠️ automatic and final', () => {
  it('erases nothing one minute before the grace ends', async () => {
    const caller = await emailAccount();
    await closeAccount(caller.userId);
    await rows().ageDeletion(caller.userId, GRACE_SECONDS - 60);

    await expect(spec.deletion.eraseDue(caller.userId)).resolves.toBe(false);
    await spec.settle();
    expect(await rows().deletedUser(caller.userId)).toMatchObject({
      deletedAt: null,
      email: caller.email,
    });
    expect(spec.terminations).toEqual([]);
  });

  it('runs T080’s erasure once the grace has ended: erased, consequences called, confirmation mailed', async () => {
    const caller = await emailAccount('teacher');
    await closeAccount(caller.userId);
    await rows().ageDeletion(caller.userId, GRACE_SECONDS);

    await expect(spec.deletion.eraseDue(caller.userId)).resolves.toBe(true);
    await spec.settle();
    expect(await rows().deletedUser(caller.userId)).toMatchObject({
      email: null,
      displayName: null,
      passwordHash: null,
    });
    expect(spec.terminations).toEqual([{ userId: caller.userId, cause: 'account_deleted' }]);
    const mails = spec.identity.mails().filter(({ to }) => to === caller.email);
    expect(mails.at(-1)?.text).toContain('Your Ijazah account has been deleted');
  });

  it('frees the email only then', async () => {
    const caller = await emailAccount();
    await closeAccount(caller.userId);
    await expect(createAccount(database, { email: caller.email })).rejects.toThrow();

    await rows().ageDeletion(caller.userId, GRACE_SECONDS);
    await spec.deletion.eraseDue(caller.userId);

    const fresh = await createAccount(database, { email: caller.email });
    expect(fresh.userId).not.toBe(caller.userId);
  });

  it('erases nothing for an account whose deletion was cancelled, or never asked', async () => {
    const cancelled = await emailAccount();
    await closeAccount(cancelled.userId);
    await rows().ageDeletion(cancelled.userId, GRACE_SECONDS);
    await spec.deletion.cancelOwn(cancelled.userId);
    const live = await emailAccount();

    await expect(spec.deletion.eraseDue(cancelled.userId)).resolves.toBe(false);
    await expect(spec.deletion.eraseDue(live.userId)).resolves.toBe(false);
    expect(spec.terminations).toEqual([]);
  });

  it('reads the instant again under the account’s lock: a cancel committed while it waited wins', async () => {
    const caller = await emailAccount();
    await closeAccount(caller.userId);
    await rows().ageDeletion(caller.userId, GRACE_SECONDS);
    const other = new pg.Client({ connectionString: specDatabaseUrl('DATABASE_URL') });
    await other.connect();
    try {
      await other.query('BEGIN');
      await other.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [caller.userId]);
      const erasing = spec.deletion.eraseDue(caller.userId);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await other.query('UPDATE users SET deletion_requested_at = NULL WHERE id = $1', [
        caller.userId,
      ]);
      await other.query('COMMIT');
      await expect(erasing).resolves.toBe(false);
    } finally {
      await other.end();
    }
    expect(await rows().deletedUser(caller.userId)).toMatchObject({ deletedAt: null });
    expect(spec.terminations).toEqual([]);
  });

  it('is refused, and leaves the account pending, while an enrollment is ongoing at the end', async () => {
    const caller = await emailAccount();
    await closeAccount(caller.userId);
    await rows().ageDeletion(caller.userId, GRACE_SECONDS);
    spec.ongoing.people.add(caller.userId);

    await expect(spec.deletion.eraseDue(caller.userId)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: [
        { path: 'cause', code: 'active_enrollments' },
        { path: 'count', code: '1' },
      ],
    });
    expect(await rows().deletedUser(caller.userId)).toMatchObject({ deletedAt: null });
    expect(await rows().deletionRequestedAt(caller.userId)).not.toBeNull();
    expect(spec.infos.at(-1)).toEqual({ userId: caller.userId, reason: 'active_enrollments' });
  });
});

describe('the refusal while an enrollment is ongoing is unchanged (R1 T206)', () => {
  it('closes nothing: no instant, sessions live', async () => {
    const caller = await emailAccount();
    spec.ongoing.people.add(caller.userId);
    await expect(closeAccount(caller.userId)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: [
        { path: 'cause', code: 'active_enrollments' },
        { path: 'count', code: '1' },
      ],
    });
    expect(await rows().deletionRequestedAt(caller.userId)).toBeNull();
    const sessions = await rows().sessions(caller.userId);
    expect(sessions.every(({ revokedAt }) => revokedAt === null)).toBe(true);
  });
});

describe('an administrator cancels a pending deletion (R1 T206)', () => {
  const ADMIN = '0199d0a0-0000-7000-8000-0000000ad206';
  const reason = 'طلب صاحب الحساب إلغاء الحذف عبر الدعم';

  /** The administrator kind's transaction, its request's list bound to it. */
  async function asAdministrator<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
    const live = new RequestLive({ publish: () => undefined }, { warn: () => undefined });
    const answer = await database.$transaction(async (tx) => {
      const unbind = bindToTransaction(tx, live);
      try {
        return await work(tx);
      } finally {
        unbind();
      }
    });
    live.flush();
    return answer;
  }

  it('clears the instant, keyed users.cancelDeletion for the administrator, one info line', async () => {
    const caller = await emailAccount();
    await closeAccount(caller.userId);
    const idempotencyKey = key();
    const answer = await asAdministrator((tx) =>
      spec.deletion.cancelByAdministrator(tx, ADMIN, {
        targetUserId: caller.userId,
        reason,
        idempotencyKey,
      }),
    );

    expect(answer).toEqual({ replayed: false });
    expect(await rows().deletionRequestedAt(caller.userId)).toBeNull();
    expect(spec.keyed.at(-1)).toMatchObject({
      scope: 'users.cancelDeletion',
      key: idempotencyKey,
      actorId: ADMIN,
    });
    expect(spec.infos.at(-1)).toEqual({ adminId: ADMIN, userId: caller.userId });
  });

  it('answers a replay of the key replayed and writes nothing more', async () => {
    const caller = await emailAccount();
    await closeAccount(caller.userId);
    const input = { targetUserId: caller.userId, reason, idempotencyKey: key() };
    await asAdministrator((tx) => spec.deletion.cancelByAdministrator(tx, ADMIN, input));
    await expect(
      asAdministrator((tx) => spec.deletion.cancelByAdministrator(tx, ADMIN, input)),
    ).resolves.toEqual({ replayed: true });
  });

  it('refuses CONFLICT not_pending when nothing is pending, with one info line', async () => {
    const caller = await emailAccount();
    await expect(
      asAdministrator((tx) =>
        spec.deletion.cancelByAdministrator(tx, ADMIN, {
          targetUserId: caller.userId,
          reason,
          idempotencyKey: key(),
        }),
      ),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: [{ path: 'deletion', code: 'not_pending' }],
    });
    expect(spec.infos).toEqual([{ adminId: ADMIN, userId: caller.userId, reason: 'not_pending' }]);
  });
});
