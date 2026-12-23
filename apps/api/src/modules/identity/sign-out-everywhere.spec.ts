// 002:T285 (SRS FR-ADMIN-23, DEC-190; the owner, 2026-12-24): an administrator signs a person out of every
// device, on the administrator kind's transaction, keyed there (`users.signOutEverywhere`): every live
// session ended `admin_action`, the push tokens removed, the live channel told once that commits, and
// nothing else of the account changed. `NOT_FOUND` for an unknown or deleted account. Whether one
// device at a time is on or off; and with it on, it lifts the hold a refusal left.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import { hashLookupToken, hashPassword } from '../../platform/crypto/hashing.js';
import { closeDatabase, type Transaction } from '../../platform/db/prisma.repository.js';
import { IdempotencyRepository } from '../../platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { LiveMessage } from '../../platform/live/live-bus.js';
import { bindToTransaction, RequestLive } from '../../platform/live/live-publisher.js';
import { buildIdentity, createAccount, openSpecDatabase, rowsOf } from './__fixtures__/identity.js';
import { createSignOutEverywhere } from './sign-out-everywhere.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

const ADMIN = '0199d0a0-0000-7000-8000-0000000ad285';
const PASSWORD = 'correct horse battery';
const reason = 'رفض جهاز آخر دخول صاحب الحساب';
const identity = buildIdentity(database, {
  settings: { idempotency_key_ttl_hours: 24, one_device_enabled: 1 },
});
const infos: unknown[] = [];
const signOut = createSignOutEverywhere({
  idempotency: new IdempotencyService<Transaction>({
    store: new IdempotencyRepository(database),
    settings: identity.settings,
    clock: identity.clock.now,
  }),
  log: { info: (fields: unknown) => void infos.push(fields) },
});

const key = () => `sign-out-everywhere-${randomUUID()}`;

/** The call as the administrator kind runs it: its list bound to the transaction, sent after it. */
async function call(targetUserId: string, idempotencyKey = key(), fails = false) {
  const sent: LiveMessage[] = [];
  const list = new RequestLive(
    { publish: (message) => void sent.push(message) },
    { warn: () => undefined },
  );
  const answer = await database.$transaction(async (tx) => {
    const unbind = bindToTransaction(tx, list);
    try {
      const done = await signOut.signOutByAdministrator(tx, ADMIN, {
        targetUserId,
        reason,
        idempotencyKey,
      });
      expect(sent).toEqual([]);
      if (fails) throw new Error('rolled back');
      return done;
    } finally {
      unbind();
    }
  });
  list.flush();
  return { answer, sent };
}

/** An account signed in on two devices, with a push token. */
async function account() {
  const { userId, email } = await createAccount(database, {
    passwordHash: await hashPassword(PASSWORD),
  });
  const several = buildIdentity(database);
  const devices = [await several.sessions.issue(userId), await several.sessions.issue(userId)];
  await rowsOf(database).createPushToken(userId, hashLookupToken(`push:${userId}`));
  return { userId, email, devices };
}

describe('an administrator signs a person out of every device', () => {
  it('ends every session, removes the push tokens and tells the open apps after the commit', async () => {
    const { userId, devices } = await account();
    const other = await account();
    const { answer, sent } = await call(userId);
    expect(answer).toEqual({ replayed: false });
    for (const { accessToken } of devices) {
      await expect(identity.sessions.resolveUserSession(accessToken)).resolves.toBeNull();
    }
    const reasons = (await rowsOf(database).sessions(userId)).map((row) => row.revokedReason);
    expect(reasons).toEqual(['admin_action', 'admin_action']);
    await expect(rowsOf(database).pushTokens(userId)).resolves.toEqual([]);
    expect(sent).toEqual([{ to: [userId], event: { type: 'account' } }]);
    expect(infos.at(-1)).toEqual({ adminId: ADMIN, userId, reason: 'signed_out_everywhere' });

    await expect(identity.sessions.liveOf(other.userId)).resolves.toHaveLength(2);
    await expect(rowsOf(database).pushTokens(other.userId)).resolves.toHaveLength(1);
  });

  it('a replay of its key ends nothing again and tells nobody', async () => {
    const { userId } = await account();
    const once = key();
    await call(userId, once);
    await identity.sessions.issue(userId);
    const { answer, sent } = await call(userId, once);
    expect(answer).toEqual({ replayed: true });
    expect(sent).toEqual([]);
    await expect(identity.sessions.liveOf(userId)).resolves.toHaveLength(1);
  });

  it('rolled back, it ended nothing', async () => {
    const { userId } = await account();
    await expect(call(userId, key(), true)).rejects.toThrow('rolled back');
    await expect(identity.sessions.liveOf(userId)).resolves.toHaveLength(2);
    await expect(rowsOf(database).pushTokens(userId)).resolves.toHaveLength(1);
  });

  it('answers NOT_FOUND for an unknown or deleted account, and an account signed in nowhere as any', async () => {
    await expect(call(randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const { userId } = await account();
    await call(userId);
    await expect(call(userId)).resolves.toMatchObject({ answer: { replayed: false } });
    await rowsOf(database).softDelete(userId);
    await expect(call(userId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('lifts the hold a refusal left: the owner signs in at once', async () => {
    const { userId, email } = await account();
    const [open] = await identity.sessions.liveOf(userId);
    if (open === undefined) throw new Error('not signed in');
    identity.open.add(open);
    const attempt = 'c'.repeat(64);
    const signIn = () => identity.emailAuth.signIn(email, PASSWORD, attempt);
    await expect(signIn()).rejects.toMatchObject({ code: 'SIGN_IN_WAITING' });
    const request = await identity.signInRequests.pending(userId, open);
    await identity.signInRequests.answer(
      { userId, sessionId: open },
      { requestId: request?.requestId ?? '', allow: false },
    );
    await expect(signIn()).rejects.toMatchObject({ code: 'SIGN_IN_DECLINED' });
    await call(userId);
    await expect(signIn()).resolves.toMatchObject({ landing: 'student_home' });
  });
});
