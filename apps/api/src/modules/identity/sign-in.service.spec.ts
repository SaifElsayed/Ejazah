// T042: provider sign-in (FR-120 to FR-123, research R-102, R-103). The device asks for a nonce the
// server minted (`auth.providerNonce`), single-use in Redis for `provider_nonce_ttl_minutes`; a
// sign-in consumes it before the token is verified, so a captured token and nonce replay nothing.
// An unverified email is treated as absent. A new identity yields an onboarding token with the
// prefill; an existing one a session and its landing. An address that already has an account is
// R1 T207's (the last block). Over the real database, the sign-in stand-in and in-memory marks.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeDatabase } from '../../platform/db/prisma.repository.js';
import { hashPassword } from '../../platform/crypto/hashing.js';
import { lockRows } from '../../platform/db/row-lock.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import {
  IdentityTokenError,
  type IdentityTokenProblem,
} from '../../platform/ports/sign-in/sign-in.port.js';
import {
  buildIdentity,
  createAccount,
  ELSEWHERE_DOMAIN,
  type Identity,
  openSpecDatabase,
  rowsNaming,
  rowsOf,
  specIdentityToken,
  uniqueEmail,
  uniqueSubject,
} from './__fixtures__/identity.js';
import { softDeleteOn } from './__fixtures__/rows.repository.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

let identity: Identity;
beforeEach(() => {
  identity = buildIdentity(database);
});

async function token(
  provider: 'google' | 'apple',
  {
    subject = uniqueSubject(),
    email = uniqueEmail() as string | null,
    emailVerified = true,
  }: { subject?: string; email?: string | null; emailVerified?: boolean } = {},
) {
  const { nonce } = await identity.signIn.providerNonce();
  return {
    subject,
    email,
    nonce,
    request: {
      provider,
      nonce,
      identityToken: specIdentityToken({ provider, subject, email, emailVerified, nonce }),
    },
  };
}

describe('auth.providerNonce', () => {
  it('mints a fresh nonce that lapses after `provider_nonce_ttl_minutes`', async () => {
    const first = await identity.signIn.providerNonce();
    const second = await identity.signIn.providerNonce();
    expect(first.nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second.nonce).not.toBe(first.nonce);
    expect(first.expiresAt).toBe('2026-10-20T08:10:00Z');
  });
});

describe('the nonce', () => {
  it('is consumed once: the same token and nonce are refused the second time', async () => {
    const { request } = await token('google');
    await expect(identity.signIn.signInWithProvider(request)).resolves.toMatchObject({
      outcome: 'onboarding',
    });
    await expect(identity.signIn.signInWithProvider(request)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  it('is refused when the server never minted it, or after it lapsed', async () => {
    const subject = uniqueSubject();
    const nonce = 'n'.repeat(43);
    await expect(
      identity.signIn.signInWithProvider({
        provider: 'google',
        nonce,
        identityToken: specIdentityToken({
          provider: 'google',
          subject,
          email: null,
          emailVerified: false,
          nonce,
        }),
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    const lapsed = await token('google');
    identity.clock.advance(10 * 60);
    await expect(identity.signIn.signInWithProvider(lapsed.request)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  it('is spent even when the token is then refused, and the port never saw the refused nonce twice', async () => {
    const { request } = await token('google');
    const otherNonce = await identity.signIn.providerNonce();
    // A token carrying another nonce than the one presented: the stand-in refuses it.
    const mismatched = {
      ...request,
      identityToken: request.identityToken.replace(request.nonce, otherNonce.nonce),
    };
    await expect(identity.signIn.signInWithProvider(mismatched)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    await expect(identity.signIn.signInWithProvider(request)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect(identity.signInPort.calls).toHaveLength(1);
  });

  // 002:T148 (B50, the note under T148 (2); the note under T042): the live adapter refuses a token
  // for any of the port's six reasons. Each answers the one UNAUTHENTICATED, the same shape as an
  // unknown nonce and naming no reason, and the nonce is spent all the same. The port's error is
  // thrown here as the live adapter throws it: a module may name no adapter (R-API-4).
  it.each<IdentityTokenProblem>(['shape', 'signature', 'issuer', 'audience', 'expiry', 'nonce'])(
    'answers a port refusal for %s with the one UNAUTHENTICATED, and spends the nonce (002:T148)',
    async (reason) => {
      const unknown = await identity.signIn
        .signInWithProvider({ provider: 'google', nonce: 'n'.repeat(43), identityToken: 'x' })
        .catch((error: unknown) => error);
      const { request } = await token('google');
      const verify = vi
        .spyOn(identity.signInPort, 'verifyIdentityToken')
        .mockRejectedValueOnce(new IdentityTokenError(reason));

      const refusal = await identity.signIn
        .signInWithProvider(request)
        .catch((error: unknown) => error);

      expect(refusal).toBeInstanceOf(DomainError);
      expect(unknown).toBeInstanceOf(DomainError);
      const shape = (error: DomainError) => ({
        code: error.code,
        message: error.message,
        details: error.details,
      });
      expect(shape(refusal as DomainError)).toEqual(shape(unknown as DomainError));
      expect((refusal as DomainError).message).not.toContain(reason);
      await expect(identity.signIn.signInWithProvider(request)).rejects.toMatchObject({
        code: 'UNAUTHENTICATED',
      });
      expect(verify).toHaveBeenCalledTimes(1);
    },
  );
});

describe('a new identity', () => {
  it('yields an onboarding token with the verified email and nothing written', async () => {
    const { request, subject, email } = await token('google');
    const answer = await identity.signIn.signInWithProvider(request);
    expect(answer).toEqual({
      outcome: 'onboarding',
      onboardingToken: expect.stringMatching(/^v1\./),
      prefill: { email, emailVerified: true },
    });
    await expect(rowsNaming([subject, email ?? ''])).resolves.toEqual([]);
  });

  it('treats an unverified email as absent: no prefill, no conflict', async () => {
    const taken = await createAccount(database, {
      provider: { provider: 'apple', subject: uniqueSubject() },
    });
    const { request } = await token('google', { email: taken.email, emailVerified: false });
    await expect(identity.signIn.signInWithProvider(request)).resolves.toEqual({
      outcome: 'onboarding',
      onboardingToken: expect.any(String),
      prefill: { emailVerified: false },
    });
  });

  it('exchanges Apple’s authorization code at once and carries the grant unreadable in the token', async () => {
    const { request } = await token('apple');
    const answer = await identity.signIn.signInWithProvider({
      ...request,
      authorizationCode: 'apple-code',
    });
    const exchanges = identity.signInPort.calls.filter(
      (call) => call.operation === 'exchangeAuthorization',
    );
    expect(exchanges).toHaveLength(1);
    expect(exchanges[0]?.args[0]).toEqual({ provider: 'apple', code: 'apple-code' });
    const onboardingToken = answer.outcome === 'onboarding' ? answer.onboardingToken : '';
    const payload = Buffer.from(onboardingToken.split('.')[1] ?? '', 'base64url').toString();
    expect(payload).not.toContain('fake-refresh');
    expect(payload).not.toContain('apple-code');
  });
});

describe('an existing identity', () => {
  it('yields a session and its landing, with no exchange', async () => {
    const subject = uniqueSubject();
    const account = await createAccount(database, {
      role: 'teacher',
      provider: { provider: 'apple', subject },
    });
    const { request } = await token('apple', { subject, email: account.email });
    const answer = await identity.signIn.signInWithProvider({ ...request, authorizationCode: 'c' });
    expect(answer).toMatchObject({ outcome: 'session', landing: 'teacher_application' });
    if (answer.outcome !== 'session') throw new Error('expected a session');
    await expect(identity.sessions.resolveUserSession(answer.accessToken)).resolves.toMatchObject({
      userId: account.userId,
    });
    expect(
      identity.signInPort.calls.filter((call) => call.operation === 'exchangeAuthorization'),
    ).toEqual([]);
  });

  it('lands a suspended account on the restricted screen', async () => {
    const subject = uniqueSubject();
    await createAccount(database, {
      accountStatus: 'suspended',
      provider: { provider: 'google', subject },
    });
    const { request } = await token('google', { subject });
    await expect(identity.signIn.signInWithProvider(request)).resolves.toMatchObject({
      outcome: 'session',
      landing: 'restricted',
    });
  });
});

// R1 T207 (SRS DEC-138; FR-AUTH-13 as amended; ADR 0012 D3 as amended): no answer names how an
// address signs in. A Google sign-in whose verified address belongs to a password account adds the
// Google identity to it, signs in, and mails the account once (F1, the owner's «أ: يتبعت إيميل» of
// 2026-12-13); an unverified address is read as absent, so nothing links and nothing is mailed;
// Apple never links; any other address in use answers the wrong password's SIGN_IN_FAILED.
describe('an address that has an account (R1 T207)', () => {
  const passwordAccount = async () =>
    createAccount(database, { passwordHash: await hashPassword('correct horse battery') });

  /** The refusal of a wrong password, the one every conflict answers alike. */
  const wrongPassword = async () => {
    const refusal = (await identity.emailAuth
      .signIn(uniqueEmail(), 'correct horse battery')
      .catch((error: unknown) => error)) as DomainError;
    return { code: refusal.code, message: refusal.message, details: refusal.details };
  };

  const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

  it('links a verified Google token to a password account, signs in, and mails the account once', async () => {
    const account = await passwordAccount();
    const { request, subject } = await token('google', { email: account.email });

    const answer = await identity.signIn.signInWithProvider(request);

    expect(answer).toMatchObject({ outcome: 'session', landing: 'student_home' });
    if (answer.outcome !== 'session') throw new Error('expected a session');
    await expect(identity.sessions.resolveUserSession(answer.accessToken)).resolves.toMatchObject({
      userId: account.userId,
    });
    const identities = await rowsOf(database).identities(account.userId);
    expect(identities.map((row) => [row.provider, row.providerSubject])).toEqual([
      ['google', subject],
    ]);
    await vi.waitFor(() => expect(identity.mails()).toHaveLength(1));
    const [mail] = identity.mails();
    expect(mail?.to).toBe(account.email);
    expect(mail?.subject).toContain('Google');
    const text = mail?.text ?? '';
    expect(text.indexOf('أُضيف الدخول بحساب Google')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('أُضيف الدخول بحساب Google')).toBeLessThan(
      text.indexOf('Google sign-in was added'),
    );
    expect(text).toContain('support@ijazah.invalid');
    expect(text).not.toMatch(/تشفير|مشفر|encrypt/i);

    // From then on Google signs in by its identity, and nothing more is linked or mailed.
    const again = await token('google', { subject, email: account.email });
    await expect(identity.signIn.signInWithProvider(again.request)).resolves.toMatchObject({
      outcome: 'session',
    });
    await settled();
    expect(identity.mails()).toHaveLength(1);
    await expect(rowsOf(database).identities(account.userId)).resolves.toHaveLength(1);
  });

  it('does not link an unverified Google token, and mails nothing: the ordinary answer', async () => {
    const account = await passwordAccount();
    const { request, subject } = await token('google', {
      email: account.email,
      emailVerified: false,
    });
    await expect(identity.signIn.signInWithProvider(request)).resolves.toEqual({
      outcome: 'onboarding',
      onboardingToken: expect.any(String),
      prefill: { emailVerified: false },
    });
    await settled();
    expect(identity.mails()).toEqual([]);
    await expect(rowsOf(database).identities(account.userId)).resolves.toEqual([]);
    await expect(rowsNaming([subject])).resolves.toEqual([]);
    await expect(rowsOf(database).sessionCount(account.userId)).resolves.toBe(0);
  });

  // T254 (SRS DEC-168; the security audit of 2026-12-22): Google verified the address once, and its
  // holder today may be someone else, so the password account is not opened by it.
  it('does not link a verified address Google does not run: SIGN_IN_FAILED, nothing linked or mailed', async () => {
    const email = `spec-${uniqueSubject()}@${ELSEWHERE_DOMAIN}`;
    const account = await createAccount(database, {
      email,
      passwordHash: await hashPassword('correct horse battery'),
    });
    const { request, subject } = await token('google', { email });
    const refusal = (await identity.signIn
      .signInWithProvider(request)
      .catch((error: unknown) => error)) as DomainError;
    const { code, message, details } = refusal;
    expect({ code, message, details }).toEqual(await wrongPassword());
    await expect(rowsNaming([subject])).resolves.toEqual([]);
    await expect(rowsOf(database).sessionCount(account.userId)).resolves.toBe(0);
    await settled();
    expect(identity.mails()).toEqual([]);
  });

  it('still signs up a new person by Google on such an address, its email prefilled', async () => {
    const email = `spec-${uniqueSubject()}@${ELSEWHERE_DOMAIN}`;
    const { request } = await token('google', { email });
    await expect(identity.signIn.signInWithProvider(request)).resolves.toMatchObject({
      outcome: 'onboarding',
      prefill: { email, emailVerified: true },
    });
  });

  it('still signs in an account made by Google on such an address', async () => {
    const subject = uniqueSubject();
    const email = `spec-${uniqueSubject()}@${ELSEWHERE_DOMAIN}`;
    await createAccount(database, { email, provider: { provider: 'google', subject } });
    const { request } = await token('google', { subject, email });
    await expect(identity.signIn.signInWithProvider(request)).resolves.toMatchObject({
      outcome: 'session',
    });
  });

  it.each([
    ['apple', 'password' as const],
    ['apple', { provider: 'google' as const }],
    ['apple', { provider: 'apple' as const }],
    ['google', { provider: 'google' as const }],
    ['google', { provider: 'apple' as const }],
  ] as const)(
    'a %s sign-in over an account of %o answers the wrong password’s SIGN_IN_FAILED, naming no method; nothing linked, signed in or mailed',
    async (provider, owner) => {
      const account =
        owner === 'password'
          ? await passwordAccount()
          : await createAccount(database, {
              provider: { provider: owner.provider, subject: uniqueSubject() },
            });
      const { request, subject } = await token(provider, { email: account.email });

      const refusal = await identity.signIn
        .signInWithProvider(request)
        .catch((error: unknown) => error as DomainError);

      expect(refusal).toBeInstanceOf(DomainError);
      expect({
        code: refusal instanceof DomainError ? refusal.code : undefined,
        message: refusal instanceof DomainError ? refusal.message : undefined,
        details: refusal instanceof DomainError ? refusal.details : undefined,
      }).toEqual(await wrongPassword());
      await expect(rowsNaming([subject])).resolves.toEqual([]);
      await expect(rowsOf(database).sessionCount(account.userId)).resolves.toBe(0);
      await settled();
      expect(identity.mails()).toEqual([]);
    },
  );

  it('compares the address without its case', async () => {
    const account = await passwordAccount();
    const { request } = await token('google', { email: account.email.toUpperCase() });
    await expect(identity.signIn.signInWithProvider(request)).resolves.toMatchObject({
      outcome: 'session',
    });
    await expect(rowsOf(database).identities(account.userId)).resolves.toHaveLength(1);
  });

  it('links one new Google identity once when two sign-ins race: both signed in, one row, one mail', async () => {
    const account = await passwordAccount();
    const subject = uniqueSubject();
    const first = await token('google', { subject, email: account.email });
    const second = await token('google', { subject, email: account.email });

    const answers = await Promise.all([
      identity.signIn.signInWithProvider(first.request),
      identity.signIn.signInWithProvider(second.request),
    ]);

    expect(answers.map((answer) => answer.outcome)).toEqual(['session', 'session']);
    await expect(rowsOf(database).identities(account.userId)).resolves.toHaveLength(1);
    await vi.waitFor(() => expect(identity.mails()).toHaveLength(1));
    await settled();
    expect(identity.mails()).toHaveLength(1);
  });

  it('locks the account, then reads it again: an account deleted while the link waited is not linked (003:T005)', async () => {
    const account = await passwordAccount();
    const { request, subject } = await token('google', { email: account.email });

    let link: Promise<unknown> = Promise.resolve();
    await database.$transaction(async (tx) => {
      await lockRows(tx, 'users', [account.userId]);
      link = identity.signIn.signInWithProvider(request).catch((error: unknown) => error);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await softDeleteOn(tx, account.userId);
    });

    const refusal = await link;
    expect(refusal).toBeInstanceOf(DomainError);
    const { code, message, details } = refusal as DomainError;
    expect({ code, message, details }).toEqual(await wrongPassword());
    await expect(rowsNaming([subject])).resolves.toEqual([]);
    await settled();
    expect(identity.mails()).toEqual([]);
  });
});
