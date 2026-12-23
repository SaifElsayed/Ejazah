// 002:T285 (SRS DEC-190; FR-135 as amended; the owner, 2026-12-23 and 24): the open device is asked, over
// the real sessions and both ways to sign in: that each asks only once its password or identity is
// proven, that the entry ends the first device as T284 has it, and what the entry re-checks under the
// account's lock (a reset, a ban, another entry, a sign-out, a deletion in between). The rules
// themselves are `sign-in-requests.service.spec.ts`'.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomBytes } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { hashLookupToken, hashPassword } from '../../platform/crypto/hashing.js';
import { closeDatabase } from '../../platform/db/prisma.repository.js';
import {
  buildIdentity,
  codeMailedTo,
  createAccount,
  type Identity,
  openSpecDatabase,
  rowsOf,
  specIdentityToken,
  uniqueSubject,
} from './__fixtures__/identity.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

const PASSWORD = 'correct horse battery';
const attemptKey = () => randomBytes(32).toString('hex');

let passwordHash: string;
beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
});

let identity: Identity;
beforeEach(() => {
  identity = buildIdentity(database, { settings: { one_device_enabled: 1 } });
});

/** A password account signed in on a first device whose app is open. */
async function opened() {
  const account = await createAccount(database, { passwordHash });
  const first = await identity.emailAuth.signIn(account.email, PASSWORD);
  const caller = await identity.sessions.resolveUserSession(first.accessToken);
  if (caller === null) throw new Error('the first device is not signed in');
  identity.open.add(caller.sessionId);
  await rowsOf(database).createPushToken(account.userId, hashLookupToken(`push:${account.userId}`));
  identity.clock.advance(1);
  return { ...account, first, caller };
}

type Opened = Awaited<ReturnType<typeof opened>>;

/** A second device's right password over it: asked, and its key. */
async function waiting({ email }: Pick<Opened, 'email'>, attempt = attemptKey()) {
  await expect(identity.emailAuth.signIn(email, PASSWORD, attempt)).rejects.toMatchObject({
    code: 'SIGN_IN_WAITING',
  });
  return attempt;
}

async function answered({ caller }: Pick<Opened, 'caller'>, allow: boolean) {
  const request = await identity.signInRequests.pending(caller.userId, caller.sessionId);
  if (request === null) throw new Error('nothing is asked');
  await expect(
    identity.signInRequests.answer(caller, { requestId: request.requestId, allow }),
  ).resolves.toEqual({ counted: true });
}

const stillIn = async ({ first }: Pick<Opened, 'first'>) =>
  (await identity.sessions.resolveUserSession(first.accessToken)) !== null;

const over = { outcome: 'refused', reason: 'ended' };

async function google(email: string, subject = uniqueSubject()) {
  const { nonce } = await identity.signIn.providerNonce();
  return {
    subject,
    request: {
      provider: 'google' as const,
      nonce,
      identityToken: specIdentityToken({
        provider: 'google',
        subject,
        email,
        emailVerified: true,
        nonce,
      }),
    },
  };
}

describe('a right password over an open device', () => {
  it('waits, the first device staying as it was; allowed, it enters and the first leaves', async () => {
    const account = await opened();
    const attempt = await waiting(account);
    expect(await stillIn(account)).toBe(true);
    await expect(rowsOf(database).pushTokens(account.userId)).resolves.toHaveLength(1);
    await answered(account, true);
    // The yes ends nothing by itself: the second device's own look does.
    expect(await stillIn(account)).toBe(true);
    identity.published.length = 0;
    const entered = await identity.signInRequests.wait(attempt);
    expect(entered).toMatchObject({ outcome: 'session', landing: 'student_home' });
    expect(await stillIn(account)).toBe(false);
    await expect(rowsOf(database).pushTokens(account.userId)).resolves.toEqual([]);
    expect(identity.published).toEqual([{ to: [account.userId], event: { type: 'account' } }]);
    await expect(identity.sessions.refresh(account.first.refreshToken)).rejects.toMatchObject({
      details: [{ path: 'session', code: 'signed_in_elsewhere' }],
    });
    const lines = JSON.stringify([identity.infos, identity.warnings, identity.published]);
    expect(lines).not.toContain(attempt);
    expect(lines).not.toContain(account.email);
  });

  it('refused, the first stays and the account is held; a wrong password still learns nothing', async () => {
    const account = await opened();
    const wrong = identity.emailAuth.signIn(account.email, 'not the password', attemptKey());
    await expect(wrong).rejects.toMatchObject({ code: 'SIGN_IN_FAILED' });
    const attempt = await waiting(account);
    await answered(account, false);
    await expect(identity.signInRequests.wait(attempt)).resolves.toEqual({
      outcome: 'refused',
      reason: 'declined',
      retryAfterSeconds: 120,
    });
    await expect(
      identity.emailAuth.signIn(account.email, PASSWORD, attemptKey()),
    ).rejects.toMatchObject({
      code: 'SIGN_IN_DECLINED',
      details: [{ path: 'retryAfterSeconds', code: '120' }],
    });
    await expect(
      identity.emailAuth.signIn(account.email, 'not the password', attemptKey()),
    ).rejects.toMatchObject({ code: 'SIGN_IN_FAILED' });
    expect(await stillIn(account)).toBe(true);
  });

  it('unanswered to the end, the first stays; its app closed, the second enters', async () => {
    const account = await opened();
    const attempt = await waiting(account);
    identity.clock.advance(60);
    await expect(identity.signInRequests.wait(attempt)).resolves.toEqual({
      outcome: 'refused',
      reason: 'unanswered',
    });
    expect(await stillIn(account)).toBe(true);
    identity.open.clear();
    await expect(
      identity.emailAuth.signIn(account.email, PASSWORD, attemptKey()),
    ).resolves.toMatchObject({ landing: 'student_home' });
  });

  it('with no app open it enters at once, as before', async () => {
    const account = await opened();
    identity.open.clear();
    await expect(
      identity.emailAuth.signIn(account.email, PASSWORD, attemptKey()),
    ).resolves.toMatchObject({ landing: 'student_home' });
    expect(await stillIn(account)).toBe(false);
  });

  it('with two devices signed in, one of them open, the entry ends both', async () => {
    const account = await opened();
    // The switch was off when the second one signed in.
    const before = buildIdentity(database);
    const tablet = await before.sessions.issue(account.userId);
    const attempt = await waiting(account);
    await answered(account, true);
    await expect(identity.signInRequests.wait(attempt)).resolves.toMatchObject({
      outcome: 'session',
    });
    expect(await stillIn(account)).toBe(false);
    await expect(identity.sessions.resolveUserSession(tablet.accessToken)).resolves.toBeNull();
  });
});

describe('a Google identity over an open device', () => {
  it('of a Google account waits, and enters once allowed', async () => {
    const subject = uniqueSubject();
    const account = await createAccount(database, { provider: { provider: 'google', subject } });
    const signedIn = await identity.signIn.signInWithProvider(
      (await google(account.email, subject)).request,
    );
    if (signedIn.outcome !== 'session') throw new Error('expected a session');
    const caller = await identity.sessions.resolveUserSession(signedIn.accessToken);
    if (caller === null) throw new Error('not signed in');
    identity.open.add(caller.sessionId);
    const attempt = attemptKey();
    const { request } = await google(account.email, subject);
    await expect(identity.signIn.signInWithProvider({ ...request, attempt })).rejects.toMatchObject(
      { code: 'SIGN_IN_WAITING' },
    );
    await answered({ caller }, true);
    await expect(identity.signInRequests.wait(attempt)).resolves.toMatchObject({
      outcome: 'session',
    });
  });

  it('of a password account waits before the link, which the next Google sign-in makes', async () => {
    const account = await opened();
    const attempt = attemptKey();
    const first = await google(account.email);
    await expect(
      identity.signIn.signInWithProvider({ ...first.request, attempt }),
    ).rejects.toMatchObject({ code: 'SIGN_IN_WAITING' });
    await expect(rowsOf(database).identities(account.userId)).resolves.toEqual([]);
    expect(identity.mails()).toEqual([]);
    await answered(account, true);
    await expect(identity.signInRequests.wait(attempt)).resolves.toMatchObject({
      outcome: 'session',
    });
    const next = await google(account.email, first.subject);
    await expect(identity.signIn.signInWithProvider(next.request)).resolves.toMatchObject({
      outcome: 'session',
    });
    await expect(rowsOf(database).identities(account.userId)).resolves.toHaveLength(1);
  });
});

describe('what the entry re-checks', () => {
  it('a password reset meanwhile asks nobody, ends every device, and the one waiting is not let in', async () => {
    const account = await opened();
    const attempt = await waiting(account);
    await answered(account, true);
    await identity.emailAuth.requestPasswordReset(account.email);
    const { resetToken } = await identity.emailAuth.verifyResetCode(
      account.email,
      codeMailedTo(identity.mails(), account.email),
    );
    const reset = await identity.emailAuth.setNewPassword(resetToken, 'a new horse battery');
    expect(await stillIn(account)).toBe(false);
    await expect(identity.signInRequests.wait(attempt)).resolves.toEqual(over);
    await expect(identity.sessions.resolveUserSession(reset.accessToken)).resolves.not.toBeNull();
  });

  it.each(['admin_action', 'account_banned', 'signed_in_elsewhere'] as const)(
    'the first device ended by %s meanwhile: over, and nobody is let in',
    async (reason) => {
      const account = await opened();
      const attempt = await waiting(account);
      await identity.sessions.revokeAll(account.userId, reason);
      await expect(identity.signInRequests.wait(attempt)).resolves.toEqual(over);
      const live = await identity.sessions.liveOf(account.userId);
      expect(live).toEqual([]);
    },
  );

  it('the first device signed out meanwhile: the second enters without waiting the rest', async () => {
    const account = await opened();
    const attempt = await waiting(account);
    await identity.sessions.signOut(account.caller.sessionId);
    await expect(identity.signInRequests.wait(attempt)).resolves.toMatchObject({
      outcome: 'session',
    });
  });

  it('the account deleted meanwhile: over', async () => {
    const account = await opened();
    const attempt = await waiting(account);
    await answered(account, true);
    await rowsOf(database).softDelete(account.userId);
    await expect(identity.signInRequests.wait(attempt)).resolves.toEqual(over);
  });

  it('of two devices waiting, the later one alone can enter, and of its looks at once one does', async () => {
    const account = await opened();
    const earlier = await waiting(account);
    const later = await waiting(account);
    await answered(account, true);
    const looks = await Promise.all(
      [earlier, later, later, later].map((attempt) => identity.signInRequests.wait(attempt)),
    );
    expect(looks[0]).toEqual(over);
    expect(looks.filter(({ outcome }) => outcome === 'session')).toHaveLength(1);
    await expect(identity.sessions.liveOf(account.userId)).resolves.toHaveLength(1);
  });
});
