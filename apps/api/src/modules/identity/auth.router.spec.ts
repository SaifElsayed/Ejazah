// T048 — the `auth` namespace as the user surface serves it (app-surface.md "`auth` — sign-in" and
// "Rate-limit subjects"; FR-120 to FR-123, FR-129, FR-135).
//
// The router is thin: the input schema, the declared rate limit, one service call, the output
// schema. These cases prove the wiring through the caller kinds' middleware, as over HTTP: each
// procedure's kind and limit in its meta, what each one counts (the budget first, then the subject
// the contract names), and that a call reaches its service and answers in the published shape. What
// the services decide is proven by their own specs (B9); `auth.signOut`, the one signed-in
// procedure here, proves its kind's refusal for the authorization gate (T028, R-MOBILE-13).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { hashLookupToken, hashPassword } from '../../platform/crypto/hashing.js';
import { closeDatabase } from '../../platform/db/prisma.repository.js';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  buildIdentity,
  codeMailedTo,
  createAccount,
  type Identity,
  openSpecDatabase,
  rowsOf,
  specIdentityToken,
  uniqueEmail,
  uniqueSubject,
} from './__fixtures__/identity.js';
import { metaOf, SPEC_CLIENT, surfaceOf } from './__fixtures__/surface.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

let identity: Identity;
let surface: ReturnType<typeof surfaceOf>;
beforeEach(() => {
  identity = buildIdentity(database);
  surface = surfaceOf(identity);
});

const PASSWORD = 'correct horse battery';

describe('the namespace', () => {
  it('declares every public procedure with the limit the contract names, and signOut as a user procedure', () => {
    const publicWith = (rateLimit: string, addressRateLimit?: string) => ({
      surface: 'app',
      caller: 'public',
      rateLimit,
      ...(addressRateLimit === undefined ? {} : { addressRateLimit }),
    });
    // T172 (DEC-103): the paths that count a budget also name their key per client address.
    const signInAddress = 'rate_limit_address_authentication';
    const codeAddress = 'rate_limit_address_one_time_code';
    expect(metaOf('auth.providerNonce')).toEqual(
      publicWith('rate_limit_provider_nonce', signInAddress),
    );
    expect(metaOf('auth.signInWithProvider')).toEqual(
      publicWith('rate_limit_authentication', signInAddress),
    );
    expect(metaOf('auth.email.requestSignUpCode')).toEqual(
      publicWith('rate_limit_one_time_code', codeAddress),
    );
    // T252 (DEC-167): a code step counts the client address as a sign-in does, and no budget: one a
    // stranger could spend would stop everyone's codes.
    expect(metaOf('auth.email.verifySignUpCode')).toEqual(
      publicWith('rate_limit_one_time_code', signInAddress),
    );
    expect(metaOf('auth.email.signIn')).toEqual(
      publicWith('rate_limit_authentication', signInAddress),
    );
    expect(metaOf('auth.email.requestPasswordReset')).toEqual(
      publicWith('rate_limit_one_time_code', codeAddress),
    );
    expect(metaOf('auth.email.resetPassword')).toEqual(
      publicWith('rate_limit_authentication', signInAddress),
    );
    // R1 T202: the code step counts as the sign-up's, the password step as the reset's.
    expect(metaOf('auth.email.verifyResetCode')).toEqual(
      publicWith('rate_limit_one_time_code', signInAddress),
    );
    expect(metaOf('auth.email.setNewPassword')).toEqual(
      publicWith('rate_limit_authentication', signInAddress),
    );
    expect(metaOf('auth.refresh')).toEqual(publicWith('rate_limit_token_refresh'));
    expect(metaOf('auth.signOut')).toEqual({ surface: 'app', caller: 'user' });
    // 002:T285: the waiting phone's two, by its own key as a refresh token; the open device's two.
    expect(metaOf('auth.signInRequest.wait')).toEqual(publicWith('rate_limit_token_refresh'));
    expect(metaOf('auth.signInRequest.cancel')).toEqual(publicWith('rate_limit_token_refresh'));
    expect(metaOf('auth.signInRequest.pending')).toEqual({ surface: 'app', caller: 'user' });
    expect(metaOf('auth.signInRequest.answer')).toEqual({ surface: 'app', caller: 'user' });
  });
});

describe('auth.providerNonce', () => {
  it('counts the client address (T172), its own budget (T133), then the client address again under its own limit, and mints a nonce', async () => {
    const answer = await surface.anonymous().auth.providerNonce({});
    expect(answer).toEqual({ nonce: expect.any(String), expiresAt: '2026-10-20T08:10:00Z' });
    expect(surface.counts()).toEqual([
      ['rate_limit_address_authentication', SPEC_CLIENT],
      ['rate_limit_provider_nonce_budget', '*'],
      ['rate_limit_provider_nonce', SPEC_CLIENT],
    ]);
  });
});

describe('auth.signInWithProvider', () => {
  it('counts the client address (T172), the budget, then the nonce, and answers a new identity with its onboarding token', async () => {
    const { nonce } = await identity.signIn.providerNonce();
    const email = uniqueEmail();
    const answer = await surface.anonymous().auth.signInWithProvider({
      provider: 'google',
      identityToken: specIdentityToken({
        provider: 'google',
        subject: uniqueSubject(),
        email,
        emailVerified: true,
        nonce,
      }),
      nonce,
    });
    expect(answer).toEqual({
      outcome: 'onboarding',
      onboardingToken: expect.any(String),
      prefill: { email, emailVerified: true },
    });
    expect(surface.counts()).toEqual([
      ['rate_limit_address_authentication', SPEC_CLIENT],
      ['rate_limit_authentication_budget', '*'],
      ['rate_limit_authentication', nonce],
    ]);
  });

  it('answers a known identity with a session and its landing', async () => {
    const subject = uniqueSubject();
    await createAccount(database, { provider: { provider: 'apple', subject } });
    const { nonce } = await identity.signIn.providerNonce();
    const answer = await surface.anonymous().auth.signInWithProvider({
      provider: 'apple',
      identityToken: specIdentityToken({
        provider: 'apple',
        subject,
        email: null,
        emailVerified: false,
        nonce,
      }),
      nonce,
    });
    expect(answer).toEqual({
      outcome: 'session',
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      landing: 'student_home',
    });
  });

  it('refuses an input outside the schema before anything is counted', async () => {
    await expect(
      surface.anonymous().auth.signInWithProvider({
        provider: 'facebook' as 'google',
        identityToken: 'x',
        nonce: 'y',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(surface.counts()).toEqual([]);
  });
});

describe('auth.email', () => {
  it('requestSignUpCode counts the client address (T172), the code budget, then the e-mail in lower case, and mails a code', async () => {
    const address = uniqueEmail();
    await expect(
      surface.anonymous().auth.email.requestSignUpCode({ email: address.toUpperCase() }),
    ).resolves.toEqual({ retryAfterSeconds: 120 });
    expect(surface.counts()).toEqual([
      ['rate_limit_address_one_time_code', SPEC_CLIENT],
      ['rate_limit_one_time_code_budget', '*'],
      ['rate_limit_one_time_code', address],
    ]);
    expect(codeMailedTo(identity.mails(), address)).toMatch(/^\d{6}$/);
  });

  it('requestSignUpCode hands the password to the service: a breached one is PASSWORD_WEAK, no code (T137)', async () => {
    const address = uniqueEmail();
    await expect(
      surface.anonymous().auth.email.requestSignUpCode({ email: address, password: 'password123' }),
    ).rejects.toMatchObject({ cause: { code: 'PASSWORD_WEAK' } });
    expect(surface.counts()).toEqual([
      ['rate_limit_address_one_time_code', SPEC_CLIENT],
      ['rate_limit_one_time_code_budget', '*'],
      ['rate_limit_one_time_code', address],
    ]);
    expect(identity.mails()).toEqual([]);
  });

  it('verifySignUpCode counts the client address (T252), then the e-mail, and answers the onboarding token', async () => {
    const address = uniqueEmail();
    await identity.emailAuth.requestSignUpCode(address);
    const code = codeMailedTo(identity.mails(), address);
    const answer = await surface.anonymous().auth.email.verifySignUpCode({ email: address, code });
    expect(answer).toEqual({ onboardingToken: expect.any(String) });
    expect(surface.counts()).toEqual([
      ['rate_limit_address_authentication', SPEC_CLIENT],
      ['rate_limit_one_time_code', address],
    ]);
  });

  it('signIn counts the client address (T172), the budget, then the e-mail, and signs a password account in', async () => {
    const address = uniqueEmail();
    await createAccount(database, { email: address, passwordHash: await hashPassword(PASSWORD) });
    const answer = await surface.anonymous().auth.email.signIn({
      email: address.toUpperCase(),
      password: PASSWORD,
    });
    expect(answer).toEqual({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      landing: 'student_home',
    });
    expect(surface.counts()).toEqual([
      ['rate_limit_address_authentication', SPEC_CLIENT],
      ['rate_limit_authentication_budget', '*'],
      ['rate_limit_authentication', address],
    ]);
  });

  it('signIn answers SIGN_IN_FAILED for an address nobody holds', async () => {
    await expect(
      surface.anonymous().auth.email.signIn({ email: uniqueEmail(), password: PASSWORD }),
    ).rejects.toMatchObject({ cause: { code: 'SIGN_IN_FAILED' } });
  });

  it('requestPasswordReset counts the client address (T172), the code budget, then the e-mail, with one answer for all', async () => {
    const address = uniqueEmail();
    await expect(
      surface.anonymous().auth.email.requestPasswordReset({ email: address }),
    ).resolves.toEqual({ retryAfterSeconds: 120 });
    expect(surface.counts()).toEqual([
      ['rate_limit_address_one_time_code', SPEC_CLIENT],
      ['rate_limit_one_time_code_budget', '*'],
      ['rate_limit_one_time_code', address],
    ]);
  });

  it('resetPassword counts the client address (T172), the budget, then the e-mail, and signs in with the new password', async () => {
    const address = uniqueEmail();
    await createAccount(database, { email: address, passwordHash: await hashPassword(PASSWORD) });
    await identity.emailAuth.requestPasswordReset(address);
    const code = codeMailedTo(identity.mails(), address);
    const answer = await surface.anonymous().auth.email.resetPassword({
      email: address,
      code,
      newPassword: 'another long phrase',
    });
    expect(answer).toEqual({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      landing: 'student_home',
    });
    expect(surface.counts()).toEqual([
      ['rate_limit_address_authentication', SPEC_CLIENT],
      ['rate_limit_authentication_budget', '*'],
      ['rate_limit_authentication', address],
    ]);
  });
});

// R1 T202 (SRS FR-AUTH-6 as amended): the reset in two steps; `resetPassword` above stays for old
// builds. The password step's input names no address, so it counts the permit's hash, as
// `auth.refresh` counts its token's.
describe('auth.email, the reset in two steps (R1 T202)', () => {
  it('verifyResetCode counts the client address (T252), then the e-mail, and answers the permit', async () => {
    const address = uniqueEmail();
    await createAccount(database, { email: address, passwordHash: await hashPassword(PASSWORD) });
    await identity.emailAuth.requestPasswordReset(address);
    const code = codeMailedTo(identity.mails(), address);
    const answer = await surface.anonymous().auth.email.verifyResetCode({ email: address, code });
    expect(answer).toEqual({ resetToken: expect.stringMatching(/^v1\./) });
    expect(surface.counts()).toEqual([
      ['rate_limit_address_authentication', SPEC_CLIENT],
      ['rate_limit_one_time_code', address],
    ]);
  });

  it('setNewPassword counts the client address, the budget, then the permit’s hash, and signs in with the new password', async () => {
    const address = uniqueEmail();
    await createAccount(database, { email: address, passwordHash: await hashPassword(PASSWORD) });
    await identity.emailAuth.requestPasswordReset(address);
    const { resetToken } = await identity.emailAuth.verifyResetCode(
      address,
      codeMailedTo(identity.mails(), address),
    );
    const answer = await surface.anonymous().auth.email.setNewPassword({
      resetToken,
      newPassword: 'another long phrase',
    });
    expect(answer).toEqual({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      landing: 'student_home',
    });
    expect(surface.counts()).toEqual([
      ['rate_limit_address_authentication', SPEC_CLIENT],
      ['rate_limit_authentication_budget', '*'],
      ['rate_limit_authentication', hashLookupToken(resetToken)],
    ]);
    await expect(
      surface.anonymous().auth.email.setNewPassword({
        resetToken,
        newPassword: 'another long phrase',
      }),
    ).rejects.toMatchObject({ cause: { code: 'CODE_INVALID' } });
  });
});

describe('auth.refresh', () => {
  it('counts the hash of the refresh token, never the client address, and rotates the pair', async () => {
    const { userId } = await createAccount(database);
    const { refreshToken } = await identity.sessions.issue(userId);
    const answer = await surface.anonymous().auth.refresh({ refreshToken });
    expect(answer).toEqual({ accessToken: expect.any(String), refreshToken: expect.any(String) });
    expect(answer.refreshToken).not.toBe(refreshToken);
    expect(surface.counts()).toEqual([['rate_limit_token_refresh', hashLookupToken(refreshToken)]]);
  });

  it('answers UNAUTHENTICATED for a token it does not know', async () => {
    await expect(
      surface.anonymous().auth.refresh({ refreshToken: 'not-a-token' }),
    ).rejects.toMatchObject({ cause: { code: 'UNAUTHENTICATED' } });
  });
});

describe('auth.signOut', () => {
  it('refuses an anonymous caller with UNAUTHENTICATED', async () => {
    await expect(surface.anonymous().auth.signOut({})).rejects.toMatchObject({
      cause: { code: 'UNAUTHENTICATED' },
    });
  });

  it("revokes the caller's own session, a restricted account's too (FR-137)", async () => {
    const { userId } = await createAccount(database, { accountStatus: 'suspended' });
    const { accessToken } = await identity.sessions.issue(userId);
    identity.clock.advance(1);
    const other = await identity.sessions.issue(userId);
    const caller = await surface.bearing(accessToken);
    await expect(caller.auth.signOut({})).resolves.toBeUndefined();
    await expect(identity.sessions.resolveUserSession(accessToken)).resolves.toBeNull();
    await expect(identity.sessions.resolveUserSession(other.accessToken)).resolves.not.toBeNull();
    const [first] = await rowsOf(database).sessions(userId);
    expect(first?.revokedReason).toBe('sign_out');
  });
});

// 002:T285 (SRS DEC-190; FR-135 as amended): the sign-in that waits for the open device, and that device's
// question and answer. What each decides is `sign-in-requests.service.spec.ts` and `.flow.spec.ts`.
describe('auth.signInRequest', () => {
  const ATTEMPT = 'd'.repeat(64);

  /** A password account open on a first device, and a second's right password over it. */
  async function waiting() {
    identity = buildIdentity(database, { settings: { one_device_enabled: 1 } });
    surface = surfaceOf(identity);
    const passwordHash = await hashPassword(PASSWORD);
    const { userId, email } = await createAccount(database, { passwordHash });
    const { accessToken } = await identity.sessions.issue(userId);
    const session = await identity.sessions.resolveUserSession(accessToken);
    identity.open.add(session?.sessionId ?? '');
    await expect(
      surface.anonymous().auth.email.signIn({ email, password: PASSWORD, attempt: ATTEMPT }),
    ).rejects.toMatchObject({ cause: { code: 'SIGN_IN_WAITING' } });
    return surface.bearing(accessToken);
  }

  it('wait and cancel count the hash of the key alone, never the client address', async () => {
    await waiting();
    const before = surface.counts().length;
    await expect(
      surface.anonymous().auth.signInRequest.wait({ attempt: ATTEMPT }),
    ).resolves.toEqual({
      outcome: 'waiting',
      secondsLeft: 60,
    });
    await expect(
      surface.anonymous().auth.signInRequest.cancel({ attempt: ATTEMPT }),
    ).resolves.toBeUndefined();
    await expect(
      surface.anonymous().auth.signInRequest.wait({ attempt: ATTEMPT }),
    ).resolves.toEqual({
      outcome: 'refused',
      reason: 'ended',
    });
    const counted = ['rate_limit_token_refresh', hashLookupToken(ATTEMPT)];
    expect(surface.counts().slice(before)).toEqual([counted, counted, counted]);
  });

  it('a key not of its shape is refused before anything is read', async () => {
    for (const attempt of ['', 'short', 'g'.repeat(64)]) {
      await expect(surface.anonymous().auth.signInRequest.wait({ attempt })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
    }
  });

  it('the open device reads the question, allows it, and the second is signed in', async () => {
    const first = await waiting();
    const { request } = await first.auth.signInRequest.pending({});
    expect(request).toEqual({ requestId: expect.any(String), secondsLeft: 60, inLesson: false });
    await expect(
      first.auth.signInRequest.answer({ requestId: request?.requestId ?? '', allow: true }),
    ).resolves.toEqual({ counted: true });
    await expect(first.auth.signInRequest.pending({})).resolves.toEqual({ request: null });
    await expect(
      surface.anonymous().auth.signInRequest.wait({ attempt: ATTEMPT }),
    ).resolves.toEqual({
      outcome: 'session',
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      landing: 'student_home',
    });
  });

  it.each([
    [
      'auth.signInRequest.pending',
      () => surface.anonymous().auth.signInRequest.pending({}) as Promise<unknown>,
    ],
    [
      'auth.signInRequest.answer',
      () =>
        surface.anonymous().auth.signInRequest.answer({
          requestId: '0199d0a0-0000-7000-8000-0000000285b1',
          allow: true,
        }) as Promise<unknown>,
    ],
  ] as const)('%s refuses an anonymous caller with UNAUTHENTICATED', async (_path, call) => {
    await expect(call()).rejects.toMatchObject({ cause: { code: 'UNAUTHENTICATED' } });
  });
});
