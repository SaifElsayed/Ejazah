// R1 T207 (SRS DEC-138; ADR 0012 D3 as amended; the owner's Q4 of 2026-12-13): an administrator
// removes a linked sign-in from a person's record, on the administrator kind's transaction, keyed
// there (`users.removeSignInIdentity`). The account's lock first (003:T005's order: the account, then
// what it holds), then the account and the identity read under it, then the delete. Refused
// `CONFLICT` `identityId`/`only_sign_in_method` when it is the account's only way to sign in (no
// password and one identity); `NOT_FOUND` for an unknown or deleted account or an identity not its
// own. Every live session of the account is revoked `admin_action` with the removal. The outcome,
// the provider and the instant it was linked, is the router's audit's; one info line of ids each.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import { hashPassword } from '../../platform/crypto/hashing.js';
import { closeDatabase, type Transaction } from '../../platform/db/prisma.repository.js';
import { IdempotencyRepository } from '../../platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { buildIdentity, createAccount, openSpecDatabase, rowsOf } from './__fixtures__/identity.js';
import { createSignInIdentityRemoval } from './sign-in-identity-removal.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

const ADMIN = '0199d0a0-0000-7000-8000-0000000ad207';
const reason = 'طلب صاحب الحساب إزالة الدخول بجوجل عبر الدعم';
const identity = buildIdentity(database, { settings: { idempotency_key_ttl_hours: 24 } });
const kernel = new IdempotencyService<Transaction>({
  store: new IdempotencyRepository(database),
  settings: identity.settings,
  clock: identity.clock.now,
});
const infos: unknown[] = [];
const removal = createSignInIdentityRemoval({
  idempotency: kernel,
  log: { info: (fields: unknown) => void infos.push(fields) },
});

const key = () => `remove-identity-${randomUUID()}`;
const remove = (input: { targetUserId: string; identityId: string; idempotencyKey?: string }) =>
  database.$transaction((tx) =>
    removal.removeByAdministrator(tx, ADMIN, {
      reason,
      idempotencyKey: key(),
      ...input,
    }),
  );

/** An account with a password or none, its linked identities, and one live session. */
async function account({
  password,
  providers,
}: {
  readonly password: boolean;
  readonly providers: readonly ('google' | 'apple')[];
}) {
  const { userId } = await createAccount(database, {
    passwordHash: password ? await hashPassword('Spec-Pass-2026') : null,
  });
  const identities: { id: string; provider: string; createdAt: Date }[] = [];
  for (const provider of providers) {
    identities.push(
      await database.authIdentity.create({
        data: { userId, provider, providerSubject: `spec-${randomUUID()}` },
        select: { id: true, provider: true, createdAt: true },
      }),
    );
  }
  await identity.sessions.issue(userId);
  return { userId, identities };
}

const liveSessions = async (userId: string) =>
  (await rowsOf(database).sessions(userId)).filter(({ revokedAt }) => revokedAt === null);

describe('an administrator removes a linked sign-in (R1 T207)', () => {
  it('removes a password account’s Google sign-in, answers its provider and link instant, and revokes every session', async () => {
    const { userId, identities } = await account({ password: true, providers: ['google'] });
    const [google] = identities;
    if (google === undefined) throw new Error('no identity');
    const answer = await remove({ targetUserId: userId, identityId: google.id });
    expect(answer).toEqual({
      replayed: false,
      removed: { provider: 'google', linkedAt: google.createdAt.toISOString() },
    });
    expect(await database.authIdentity.findUnique({ where: { id: google.id } })).toBeNull();
    expect(await liveSessions(userId)).toEqual([]);
    const [session] = await rowsOf(database).sessions(userId);
    expect(session?.revokedReason).toBe('admin_action');
    expect(infos.at(-1)).toEqual({
      adminId: ADMIN,
      userId,
      identityId: google.id,
      reason: 'sign_in_identity_removed',
    });
  });

  it('removes one of two sign-ins of an account with no password', async () => {
    const { userId, identities } = await account({
      password: false,
      providers: ['google', 'apple'],
    });
    const [google, apple] = identities;
    if (google === undefined || apple === undefined) throw new Error('no identity');
    await remove({ targetUserId: userId, identityId: apple.id });
    const left = await database.authIdentity.findMany({ where: { userId }, select: { id: true } });
    expect(left).toEqual([{ id: google.id }]);
  });

  it('refuses the account’s only sign-in method, CONFLICT, removing and revoking nothing', async () => {
    const { userId, identities } = await account({ password: false, providers: ['google'] });
    const [only] = identities;
    if (only === undefined) throw new Error('no identity');
    await expect(remove({ targetUserId: userId, identityId: only.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: [{ path: 'identityId', code: 'only_sign_in_method' }],
    });
    expect(await database.authIdentity.findUnique({ where: { id: only.id } })).not.toBeNull();
    expect(await liveSessions(userId)).toHaveLength(1);
    expect(infos.at(-1)).toEqual({
      adminId: ADMIN,
      userId,
      identityId: only.id,
      reason: 'only_sign_in_method',
    });
  });

  it('answers NOT_FOUND for an identity that is not the account’s, removing nothing', async () => {
    const first = await account({ password: true, providers: ['google'] });
    const other = await account({ password: true, providers: ['google'] });
    const [theirs] = other.identities;
    if (theirs === undefined) throw new Error('no identity');
    await expect(
      remove({ targetUserId: first.userId, identityId: theirs.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await database.authIdentity.findUnique({ where: { id: theirs.id } })).not.toBeNull();
    expect(await liveSessions(first.userId)).toHaveLength(1);
  });

  it('answers NOT_FOUND for a deleted account', async () => {
    const { userId, identities } = await account({ password: true, providers: ['google'] });
    const [google] = identities;
    if (google === undefined) throw new Error('no identity');
    await rowsOf(database).softDelete(userId);
    await expect(remove({ targetUserId: userId, identityId: google.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await database.authIdentity.findUnique({ where: { id: google.id } })).not.toBeNull();
  });

  it('answers a replay of the key replayed, with the first run’s outcome, and removes nothing more', async () => {
    const { userId, identities } = await account({ password: true, providers: ['google'] });
    const [google] = identities;
    if (google === undefined) throw new Error('no identity');
    const input = { targetUserId: userId, identityId: google.id, idempotencyKey: key() };
    const first = await remove(input);
    await identity.sessions.issue(userId);
    const second = await remove(input);
    expect(second).toEqual({ replayed: true, removed: first.removed });
    expect(await liveSessions(userId)).toHaveLength(1);
  });

  it('keys the call users.removeSignInIdentity for the administrator', async () => {
    const keyed: unknown[] = [];
    const recording = createSignInIdentityRemoval({
      idempotency: {
        runOn: async (tx, request, effect) => {
          keyed.push(request);
          return kernel.runOn(tx, request, effect);
        },
      },
      log: { info: () => undefined },
    });
    const { userId, identities } = await account({ password: true, providers: ['google'] });
    const [google] = identities;
    if (google === undefined) throw new Error('no identity');
    const idempotencyKey = key();
    await database.$transaction((tx) =>
      recording.removeByAdministrator(tx, ADMIN, {
        targetUserId: userId,
        identityId: google.id,
        reason,
        idempotencyKey,
      }),
    );
    expect(keyed).toEqual([
      {
        scope: 'users.removeSignInIdentity',
        key: idempotencyKey,
        actorId: ADMIN,
        input: { targetUserId: userId, identityId: google.id, reason },
      },
    ]);
  });
});
