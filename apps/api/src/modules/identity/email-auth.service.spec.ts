// T045: the email account (FR-120, FR-129, research R-104, R-105). A sign-up request answers every
// well-formed address the same; an address already in use receives, instead of a code, one mail
// saying it has an account, and nothing tells it apart (R1 T207, SRS DEC-138, FR-AUTH-1 as
// amended). A code is six digits, hashed, capped at `otp_max_attempts`, spent on first success;
// a new request supersedes the old. A sign-in with an unknown or a provider address verifies
// against a decoy hash and answers SIGN_IN_FAILED, one message, the same work. A reset request
// answers every address with the same sentence and the same work, and its mail leaves after the
// commit without being awaited; a reset signs in and revokes every other session. The mails are
// the stand-in's, read back for their codes.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { createHmac } from 'node:crypto';

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { deriveSubkey } from '../../platform/crypto/encryption.js';
import { hashPassword, OtpHasher, verifyPassword } from '../../platform/crypto/hashing.js';
import { closeDatabase } from '../../platform/db/prisma.repository.js';
import type { EmailPort } from '../../platform/ports/email/email.port.js';
import {
  buildIdentity,
  codeMailedTo,
  createAccount,
  type Identity,
  openSpecDatabase,
  rowsOf,
  SPEC_ENCRYPTION_KEY,
  uniqueEmail,
  uniqueSubject,
} from './__fixtures__/identity.js';
import { EmailAuthService } from './email-auth.service.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

const PASSWORD = 'correct horse battery';

function spies() {
  const codes = new OtpHasher(SPEC_ENCRYPTION_KEY);
  return {
    passwords: { hash: vi.fn(hashPassword), verify: vi.fn(verifyPassword) },
    codeHasher: {
      hash: vi.fn((code: string) => codes.hash(code)),
      verify: vi.fn((code: string, stored: string) => codes.verify(code, stored)),
    },
  };
}

let identity: Identity;
let hashers: ReturnType<typeof spies>;
beforeEach(() => {
  hashers = spies();
  // R3 (002:T203 decision, 2026-12-13): the default wait is 2 minutes; these cases pin 15, the value
  // they were written for (900 s), so the wait never coincides with the 120 s resend wait.
  identity = buildIdentity(database, { ...hashers, settings: { otp_lockout_minutes: 15 } });
});

const emailAccount = () =>
  hashPassword(PASSWORD).then((passwordHash) => createAccount(database, { passwordHash }));

describe('the sign-up code', () => {
  it('answers a new address and an address in use alike, a code row written for each', async () => {
    const fresh = uniqueEmail();
    const taken = (await emailAccount()).email;
    await expect(identity.emailAuth.requestSignUpCode(fresh)).resolves.toEqual({
      retryAfterSeconds: 120,
    });
    await expect(identity.emailAuth.requestSignUpCode(taken)).resolves.toEqual({
      retryAfterSeconds: 120,
    });
    await vi.waitFor(() => expect(identity.mails()).toHaveLength(2));
    expect(codeMailedTo(identity.mails(), fresh)).toMatch(/^\d{6}$/);
    for (const address of [fresh, taken]) {
      expect(await rowsOf(database).codes(address)).toHaveLength(1);
    }
  });

  // R1 T207 (SRS DEC-138; FR-AUTH-1 as amended; ADR 0012 D3 as amended).
  it.each(['password', 'google', 'apple'] as const)(
    'mails an address in use (%s) once that it already has an account, with no code, and creates nothing',
    async (owner) => {
      const account =
        owner === 'password'
          ? await emailAccount()
          : await createAccount(database, {
              provider: { provider: owner, subject: uniqueSubject() },
            });
      await expect(identity.emailAuth.requestSignUpCode(account.email)).resolves.toEqual({
        retryAfterSeconds: 120,
      });
      await vi.waitFor(() => expect(identity.mails()).toHaveLength(1));
      const [mail] = identity.mails();
      expect(mail?.to).toBe(account.email);
      expect(mail?.subject).toContain('لديك حساب');
      expect(mail?.subject).toContain('You already have an account');
      const text = mail?.text ?? '';
      expect(text).not.toMatch(/\b\d{6}\b/);
      expect(text.indexOf('لديك حساب')).toBeGreaterThanOrEqual(0);
      expect(text.indexOf('لديك حساب')).toBeLessThan(text.indexOf('You already have an account'));
      expect(text).toContain('نسيت كلمة المرور؟');
      expect(text).toContain('support@ijazah.invalid');
      expect(text).not.toMatch(/تشفير|مشفر|encrypt/i);

      // The code step answers as for any wrong code, and nothing is created.
      await expect(
        identity.emailAuth.verifySignUpCode(account.email, '000000'),
      ).rejects.toMatchObject({ code: 'CODE_INVALID' });
      // A second request before the wait is refused as any address's, and mails nothing more.
      identity.clock.advance(30);
      await expect(identity.emailAuth.requestSignUpCode(account.email)).rejects.toMatchObject({
        code: 'RATE_LIMITED',
      });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(identity.mails()).toHaveLength(1);
      await expect(rowsOf(database).userByEmail(account.email)).resolves.toMatchObject({
        id: account.userId,
      });
    },
  );

  it('is stored as its hash only, with its lifetime', async () => {
    const address = uniqueEmail();
    await identity.emailAuth.requestSignUpCode(address);
    await vi.waitFor(() => expect(identity.mails()).toHaveLength(1));
    const code = codeMailedTo(identity.mails(), address);
    const rows = await rowsOf(database).codes(address);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.codeHash).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(rows)).not.toContain(code);
    expect(rows[0]?.purpose).toBe('signup');
    expect(rows[0]?.expiresAt.toISOString()).toBe('2026-10-20T08:10:00.000Z');
  });

  it('is written in both languages, Arabic first, with its lifetime', async () => {
    const address = uniqueEmail();
    await identity.emailAuth.requestSignUpCode(address);
    await vi.waitFor(() => expect(identity.mails()).toHaveLength(1));
    const [mail] = identity.mails();
    expect(mail?.subject).toContain('إجازة');
    expect(mail?.subject).toContain('Ijazah');
    const text = mail?.text ?? '';
    expect(text.indexOf('رمز التحقق')).toBeLessThan(text.indexOf('verification code'));
    expect(text).toContain('10');
  });

  // T137 (the owner's decision of 2026-11-01): the password travels with the request, so a breached
  // one is told at the step that holds its field, for a new address and one in use alike.
  it('refuses a breached password with PASSWORD_WEAK before any code, for every address', async () => {
    const fresh = uniqueEmail();
    const taken = (await emailAccount()).email;
    for (const address of [fresh, taken]) {
      await expect(
        identity.emailAuth.requestSignUpCode(address, 'password123'),
      ).rejects.toMatchObject({ code: 'PASSWORD_WEAK' });
      expect(await rowsOf(database).codes(address)).toEqual([]);
    }
    // The one code hash is the decoy the code store makes when it is built; none is made for a send.
    expect(hashers.codeHasher.hash).toHaveBeenCalledTimes(1);
    expect(identity.mails()).toEqual([]);
  });

  it('sends the code for a sound password, which it keeps nowhere', async () => {
    const address = uniqueEmail();
    await expect(
      identity.emailAuth.requestSignUpCode(address, 'a new long passphrase'),
    ).resolves.toEqual({ retryAfterSeconds: 120 });
    await vi.waitFor(() => expect(identity.mails()).toHaveLength(1));
    expect(codeMailedTo(identity.mails(), address)).toMatch(/^\d{6}$/);
    expect(JSON.stringify(await rowsOf(database).codes(address))).not.toContain(
      'a new long passphrase',
    );
    expect(hashers.passwords.hash).not.toHaveBeenCalledWith('a new long passphrase');
  });
});

describe('verifySignUpCode', () => {
  it('turns a right code into an onboarding token for the verified address', async () => {
    const address = uniqueEmail();
    await identity.emailAuth.requestSignUpCode(address);
    await vi.waitFor(() => expect(identity.mails()).toHaveLength(1));
    const answer = await identity.emailAuth.verifySignUpCode(
      address,
      codeMailedTo(identity.mails(), address),
    );
    expect(answer.onboardingToken).toMatch(/^v1\./);
  });

  // R1 T207: an address that gained an account after its code was mailed names no method either.
  it.each(['password', 'google', 'apple'] as const)(
    'answers a right code for an address that gained an account (%s) meanwhile as a wrong one, with no token',
    async (owner) => {
      const address = uniqueEmail();
      await identity.emailAuth.requestSignUpCode(address);
      await vi.waitFor(() => expect(identity.mails()).toHaveLength(1));
      if (owner === 'password') {
        await createAccount(database, {
          email: address,
          passwordHash: await hashPassword(PASSWORD),
        });
      } else {
        await createAccount(database, {
          email: address,
          provider: { provider: owner, subject: uniqueSubject() },
        });
      }
      const refusal = await identity.emailAuth
        .verifySignUpCode(address, codeMailedTo(identity.mails(), address))
        .catch((error: unknown) => error);
      expect(refusal).toMatchObject({ code: 'CODE_INVALID', message: 'The code is not valid.' });
      expect(JSON.stringify(refusal)).not.toMatch(/google|apple|"email"/);
    },
  );
});

describe('a one-time code', () => {
  async function requested() {
    const address = uniqueEmail();
    await identity.emailAuth.requestSignUpCode(address);
    await vi.waitFor(() => expect(identity.mails().some((mail) => mail.to === address)).toBe(true));
    return { address, code: codeMailedTo(identity.mails(), address) };
  }

  it('is spent on its first success', async () => {
    const { address, code } = await requested();
    await identity.emailAuth.verifySignUpCode(address, code);
    await expect(identity.emailAuth.verifySignUpCode(address, code)).rejects.toMatchObject({
      code: 'CODE_INVALID',
    });
  });

  it('is spent after `otp_max_attempts` wrong tries, right or not afterwards', async () => {
    const { address, code } = await requested();
    const wrong = code === '000000' ? '111111' : '000000';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(identity.emailAuth.verifySignUpCode(address, wrong)).rejects.toMatchObject({
        code: 'CODE_INVALID',
      });
    }
    await expect(identity.emailAuth.verifySignUpCode(address, code)).rejects.toMatchObject({
      code: 'CODE_INVALID',
    });
  });

  it('lapses after `otp_code_ttl_minutes`', async () => {
    const { address, code } = await requested();
    identity.clock.advance(10 * 60);
    await expect(identity.emailAuth.verifySignUpCode(address, code)).rejects.toMatchObject({
      code: 'CODE_INVALID',
    });
  });

  it('is superseded by a new request: only the newest code verifies', async () => {
    const { address, code: first } = await requested();
    // T194: a new code only once the wait has passed.
    identity.clock.advance(120);
    await identity.emailAuth.requestSignUpCode(address);
    await vi.waitFor(() =>
      expect(identity.mails().filter((mail) => mail.to === address)).toHaveLength(2),
    );
    const second = codeMailedTo(identity.mails(), address);
    if (first !== second) {
      await expect(identity.emailAuth.verifySignUpCode(address, first)).rejects.toMatchObject({
        code: 'CODE_INVALID',
      });
    }
    await expect(identity.emailAuth.verifySignUpCode(address, second)).resolves.toMatchObject({
      onboardingToken: expect.any(String),
    });
  });
});

describe('auth.email.signIn', () => {
  it('signs in with the right password, landing by the standing', async () => {
    const account = await emailAccount();
    const answer = await identity.emailAuth.signIn(account.email, PASSWORD);
    expect(answer.landing).toBe('student_home');
    await expect(identity.sessions.resolveUserSession(answer.accessToken)).resolves.toMatchObject({
      userId: account.userId,
    });
  });

  it('answers SIGN_IN_FAILED, one message and the same work, for a wrong password, an unknown address and a provider account', async () => {
    const account = await emailAccount();
    const provider = await createAccount(database, {
      provider: { provider: 'google', subject: uniqueSubject() },
    });
    // R1 T207: an Apple account's address answers alike, naming no method.
    const apple = await createAccount(database, {
      provider: { provider: 'apple', subject: uniqueSubject() },
    });
    const refusals = [];
    for (const [address, password] of [
      [account.email, 'wrong password here'],
      [uniqueEmail(), PASSWORD],
      [provider.email, PASSWORD],
      [apple.email, PASSWORD],
    ] as const) {
      hashers.passwords.verify.mockClear();
      refusals.push(
        await identity.emailAuth.signIn(address, password).catch((error: unknown) => error),
      );
      expect(hashers.passwords.verify, address).toHaveBeenCalledTimes(1);
    }
    for (const refusal of refusals) {
      expect(refusal).toMatchObject({
        code: 'SIGN_IN_FAILED',
        message: 'The email or password is not correct.',
      });
      expect((refusal as { details?: unknown }).details).toBeUndefined();
    }
  });

  it('compares the address without its case', async () => {
    const account = await emailAccount();
    await expect(
      identity.emailAuth.signIn(account.email.toUpperCase(), PASSWORD),
    ).resolves.toMatchObject({ landing: 'student_home' });
  });
});

describe('the password reset request', () => {
  it('answers every address the same, with the same work, and mails a code only to an email account', async () => {
    const account = await emailAccount();
    const provider = await createAccount(database, {
      provider: { provider: 'apple', subject: uniqueSubject() },
    });
    for (const address of [account.email, uniqueEmail(), provider.email]) {
      hashers.codeHasher.hash.mockClear();
      await expect(identity.emailAuth.requestPasswordReset(address)).resolves.toEqual({
        retryAfterSeconds: 120,
      });
      expect(hashers.codeHasher.hash, address).toHaveBeenCalledTimes(1);
      // T194: every address holds one code, so its waits are an account's; only an account's is mailed.
      await expect(rowsOf(database).codes(address), address).resolves.toHaveLength(1);
    }
    await vi.waitFor(() => expect(identity.mails()).toHaveLength(1));
    expect(identity.mails()[0]?.to).toBe(account.email);
  });

  it('does not wait for the mail, and a mail that fails fails nothing', async () => {
    const hanging: EmailPort = { deliver: () => new Promise<void>(() => undefined) };
    const slow = buildIdentity(database, { email: hanging });
    const account = await emailAccount();
    await expect(slow.emailAuth.requestPasswordReset(account.email)).resolves.toEqual({
      retryAfterSeconds: 120,
    });
    const failing: EmailPort = { deliver: () => Promise.reject(new Error('provider down')) };
    const broken = buildIdentity(database, { email: failing });
    // T194: another account, since the first one's next code waits.
    const other = await emailAccount();
    await expect(broken.emailAuth.requestPasswordReset(other.email)).resolves.toEqual({
      retryAfterSeconds: 120,
    });
    await vi.waitFor(() => expect(broken.warnings).toHaveLength(1));
    expect(JSON.stringify(broken.warnings)).not.toContain(other.email);
  });
});

describe('auth.email.resetPassword', () => {
  async function resetCode(address: string) {
    await identity.emailAuth.requestPasswordReset(address);
    await vi.waitFor(() => expect(identity.mails().some((mail) => mail.to === address)).toBe(true));
    return codeMailedTo(identity.mails(), address);
  }

  it('does the same code work for every address, so a wrong code says nothing of the account (review of B9, M1)', async () => {
    const account = await emailAccount();
    const provider = await createAccount(database, {
      provider: { provider: 'google', subject: uniqueSubject() },
    });
    const code = await resetCode(account.email);
    const wrong = code === '000000' ? '111111' : '000000';
    // T194: the account's next request only once the wait has passed.
    identity.clock.advance(120);
    // A wrong code for an email account, an unknown address, a provider address, and an email
    // account past its attempt cap: one code verification each, then one refusal.
    for (const address of [account.email, uniqueEmail(), provider.email]) {
      await identity.emailAuth.requestPasswordReset(address);
      hashers.codeHasher.verify.mockClear();
      await expect(
        identity.emailAuth.resetPassword(address, wrong, 'a new long passphrase'),
      ).rejects.toMatchObject({ code: 'CODE_INVALID' });
      expect(hashers.codeHasher.verify, address).toHaveBeenCalledTimes(1);
    }
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await identity.emailAuth
        .resetPassword(account.email, wrong, 'a new long passphrase')
        .catch(() => undefined);
    }
    hashers.codeHasher.verify.mockClear();
    await expect(
      identity.emailAuth.resetPassword(account.email, wrong, 'a new long passphrase'),
    ).rejects.toMatchObject({ code: 'CODE_INVALID' });
    expect(hashers.codeHasher.verify).toHaveBeenCalledTimes(1);
  });

  it('sets the new password, signs in, and revokes every other session', async () => {
    const account = await emailAccount();
    const other = await identity.sessions.issue(account.userId);
    const code = await resetCode(account.email);
    const answer = await identity.emailAuth.resetPassword(
      account.email,
      code,
      'a new long passphrase',
    );
    await expect(identity.sessions.resolveUserSession(answer.accessToken)).resolves.toMatchObject({
      userId: account.userId,
    });
    await expect(identity.sessions.resolveUserSession(other.accessToken)).resolves.toBeNull();
    const reasons = (await rowsOf(database).sessions(account.userId)).map(
      (row) => row.revokedReason,
    );
    expect(reasons.filter((reason) => reason !== null)).toEqual(['password_reset']);
    await expect(identity.emailAuth.signIn(account.email, PASSWORD)).rejects.toMatchObject({
      code: 'SIGN_IN_FAILED',
    });
    await expect(
      identity.emailAuth.signIn(account.email, 'a new long passphrase'),
    ).resolves.toMatchObject({ landing: 'student_home' });
  });

  it('refuses a breached password with PASSWORD_WEAK, the code left unspent', async () => {
    const account = await emailAccount();
    const code = await resetCode(account.email);
    await expect(
      identity.emailAuth.resetPassword(account.email, code, 'password123'),
    ).rejects.toMatchObject({ code: 'PASSWORD_WEAK' });
    await expect(
      identity.emailAuth.resetPassword(account.email, code, 'a new long passphrase'),
    ).resolves.toMatchObject({ landing: 'student_home' });
  });

  it('refuses a wrong code, and changes nothing', async () => {
    const account = await emailAccount();
    const code = await resetCode(account.email);
    const wrong = code === '000000' ? '111111' : '000000';
    await expect(
      identity.emailAuth.resetPassword(account.email, wrong, 'a new long passphrase'),
    ).rejects.toMatchObject({ code: 'CODE_INVALID' });
    await expect(identity.emailAuth.signIn(account.email, PASSWORD)).resolves.toMatchObject({
      landing: 'student_home',
    });
  });
});

// R1a (002:T173; SRS §3.14, DEC-100; research R-104): failed codes capped per address and purpose.
describe('the code requests once the address’s failed codes are capped (T173)', () => {
  const cappedAt = (limit: number) =>
    buildIdentity(database, {
      settings: { rate_limit_failed_one_time_code: { limit, window_seconds: 86_400 } },
    });

  // T203 (SRS DEC-135): no longer silent: refused with the window's end, the same for every address.
  it('a sign-up request is refused with the window’s end, and mails nothing, once the address failed the setting’s count', async () => {
    const capped = cappedAt(2);
    const address = uniqueEmail();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(capped.emailAuth.verifySignUpCode(address, '000000')).rejects.toMatchObject({
        code: 'CODE_INVALID',
      });
    }
    await expect(capped.emailAuth.requestSignUpCode(address)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      details: [{ path: 'retryAfterSeconds', code: '86400' }],
    });
    expect(capped.mails().filter((mail) => mail.to === address)).toEqual([]);
    await expect(rowsOf(database).codes(address)).resolves.toEqual([]);
  });

  it('a reset request is refused with the window’s end, and mails nothing, once the account’s reset codes failed the setting’s count', async () => {
    const capped = cappedAt(2);
    const account = await emailAccount();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(
        capped.emailAuth.resetPassword(account.email, '000000', 'a new long passphrase'),
      ).rejects.toMatchObject({ code: 'CODE_INVALID' });
    }
    await expect(capped.emailAuth.requestPasswordReset(account.email)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      details: [{ path: 'retryAfterSeconds', code: '86400' }],
    });
    expect(capped.mails().filter((mail) => mail.to === account.email)).toEqual([]);
    // The sign-up purpose of the same address is not capped.
    await expect(capped.emailAuth.requestSignUpCode(account.email)).resolves.toEqual({
      retryAfterSeconds: 120,
    });
    expect(capped.mails().filter((mail) => mail.to === account.email)).toHaveLength(1);
  });
});

// T194 (SRS §3.14, FR-AUTH-1, FR-AUTH-6; research R-104): a second code request before the wait is
// refused with the seconds left, the same for a new address, an address in use, an unknown one and
// a provider's.
describe('a second code request before the wait (T194)', () => {
  const refusedIn = (seconds: number) => ({
    code: 'RATE_LIMITED',
    // L6-6: the cause is said to every address alike, so it tells nothing of an account.
    details: [
      { path: 'retryAfterSeconds', code: String(seconds) },
      { path: 'cause', code: 'resend_wait' },
    ],
  });

  it('refuses a sign-up code for a new address, an address in use and a provider’s alike', async () => {
    const provider = await createAccount(database, {
      provider: { provider: 'google', subject: uniqueSubject() },
    });
    const addresses = [uniqueEmail(), (await emailAccount()).email, provider.email];
    for (const address of addresses) await identity.emailAuth.requestSignUpCode(address);
    identity.clock.advance(30);
    for (const address of addresses) {
      await expect(identity.emailAuth.requestSignUpCode(address), address).rejects.toMatchObject(
        refusedIn(90),
      );
    }
  });

  it('refuses a reset code for an account, an unknown address and a provider address alike', async () => {
    const account = await emailAccount();
    const provider = await createAccount(database, {
      provider: { provider: 'google', subject: uniqueSubject() },
    });
    const addresses = [account.email, uniqueEmail(), provider.email];
    for (const address of addresses) await identity.emailAuth.requestPasswordReset(address);
    identity.clock.advance(10);
    for (const address of addresses) {
      await expect(identity.emailAuth.requestPasswordReset(address), address).rejects.toMatchObject(
        refusedIn(110),
      );
    }
    identity.clock.advance(110);
    for (const address of addresses) {
      await expect(identity.emailAuth.requestPasswordReset(address), address).resolves.toEqual({
        retryAfterSeconds: 120,
      });
    }
  });
});

// T203 (SRS DEC-135; FR-AUTH-6 as amended): three wrong reset codes void the code and start the
// wait (pinned at 15 minutes here; the default is 2), answered with its seconds; an address with no account and a provider's address
// get the same answers as an account's.
describe('three wrong reset codes (T203)', () => {
  it('answer the third with the wait, and refuse a new code until it ends, for every address alike', async () => {
    const account = await emailAccount();
    const provider = await createAccount(database, {
      provider: { provider: 'google', subject: uniqueSubject() },
    });
    const addresses = [account.email, uniqueEmail(), provider.email];
    for (const address of addresses) {
      await identity.emailAuth.requestPasswordReset(address);
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await expect(
          identity.emailAuth.resetPassword(address, '000000', 'a new long passphrase'),
        ).rejects.toMatchObject({ code: 'CODE_INVALID', details: undefined });
      }
      await expect(
        identity.emailAuth.resetPassword(address, '000000', 'a new long passphrase'),
        address,
      ).rejects.toMatchObject({
        code: 'CODE_INVALID',
        details: [{ path: 'retryAfterSeconds', code: '900' }],
      });
    }
    identity.clock.advance(120);
    for (const address of addresses) {
      await expect(identity.emailAuth.requestPasswordReset(address), address).rejects.toMatchObject(
        {
          code: 'RATE_LIMITED',
          details: [{ path: 'retryAfterSeconds', code: '780' }],
        },
      );
    }
  });
});

// R1 T202 (SRS FR-AUTH-6 as amended, DEC-135; the owner's «ب» of 2026-12-13): the reset in two
// steps. The code step spends a right code and answers a permit, the onboarding token's kind under
// its key and lifetime, bound to the reset and naming only the address that was sent, so every
// address gets the same answer. The password step uses the permit once, as the one-call reset does.
describe('the reset in two steps (R1 T202)', () => {
  const NEW_PASSWORD = 'a new long passphrase';

  async function mailedCode(address: string) {
    await identity.emailAuth.requestPasswordReset(address);
    await vi.waitFor(() => expect(identity.mails().some((mail) => mail.to === address)).toBe(true));
    return codeMailedTo(identity.mails(), address);
  }

  /** The code of an address nobody receives mail for, read where it was hashed. */
  async function unmailedCode(address: string) {
    hashers.codeHasher.hash.mockClear();
    await identity.emailAuth.requestPasswordReset(address);
    const [call] = hashers.codeHasher.hash.mock.calls;
    if (call === undefined) throw new Error('no code was drawn');
    return call[0];
  }

  /** A permit's payload, or null for anything that is not `v1.<payload>.<mac>`. */
  function payloadOf(token: string): Record<string, unknown> | null {
    const [version, payload, mac, ...rest] = token.split('.');
    if (version !== 'v1' || payload === undefined || mac === undefined || rest.length > 0) {
      return null;
    }
    try {
      return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<
        string,
        unknown
      >;
    } catch {
      return null;
    }
  }

  async function permitFor(address: string) {
    const { resetToken } = await identity.emailAuth.verifyResetCode(
      address,
      await mailedCode(address),
    );
    return resetToken;
  }

  it('refuses a wrong code at the code step, the same for every address, with no permit', async () => {
    const account = await emailAccount();
    const provider = await createAccount(database, {
      provider: { provider: 'google', subject: uniqueSubject() },
    });
    for (const address of [account.email, uniqueEmail(), provider.email]) {
      await identity.emailAuth.requestPasswordReset(address);
      await expect(
        identity.emailAuth.verifyResetCode(address, '000000'),
        address,
      ).rejects.toMatchObject({ code: 'CODE_INVALID', details: undefined });
    }
  });

  it('answers the third wrong code with the wait, and an expired code as a wrong one (T203)', async () => {
    const account = await emailAccount();
    const addresses = [account.email, uniqueEmail()];
    for (const address of addresses) {
      await identity.emailAuth.requestPasswordReset(address);
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await expect(identity.emailAuth.verifyResetCode(address, '000000')).rejects.toMatchObject({
          code: 'CODE_INVALID',
          details: undefined,
        });
      }
      await expect(
        identity.emailAuth.verifyResetCode(address, '000000'),
        address,
      ).rejects.toMatchObject({
        code: 'CODE_INVALID',
        details: [{ path: 'retryAfterSeconds', code: '900' }],
      });
    }
    const late = await emailAccount();
    const code = await mailedCode(late.email);
    identity.clock.advance(10 * 60);
    await expect(identity.emailAuth.verifyResetCode(late.email, code)).rejects.toMatchObject({
      code: 'CODE_INVALID',
      details: undefined,
    });
  });

  it('turns a right code into a permit under the onboarding key and lifetime, and spends the code', async () => {
    const account = await emailAccount();
    const code = await mailedCode(account.email);
    const { resetToken } = await identity.emailAuth.verifyResetCode(account.email, code);
    const [, payload, mac] = resetToken.split('.');
    const key = deriveSubkey(SPEC_ENCRYPTION_KEY, 'ijazah:onboarding-token:v1');
    expect(mac).toBe(createHmac('sha256', key).update(`v1.${payload}`).digest('base64url'));
    const read = payloadOf(resetToken);
    expect(read).toMatchObject({
      purpose: 'password_reset',
      identity: { kind: 'email', email: account.email },
    });
    expect(new Date(String(read?.expiresAt)).toISOString()).toBe('2026-10-20T08:15:00.000Z');
    await expect(identity.emailAuth.verifyResetCode(account.email, code)).rejects.toMatchObject({
      code: 'CODE_INVALID',
    });
  });

  it('answers every address alike: a permit naming only the address sent, after the same work', async () => {
    const account = await emailAccount();
    const provider = await createAccount(database, {
      provider: { provider: 'apple', subject: uniqueSubject() },
    });
    const unknown = uniqueEmail();
    const codes = new Map<string, string>([
      [account.email, await mailedCode(account.email)],
      [unknown, await unmailedCode(unknown)],
      [provider.email, await unmailedCode(provider.email)],
    ]);
    for (const [address, code] of codes) {
      hashers.codeHasher.verify.mockClear();
      const { resetToken } = await identity.emailAuth.verifyResetCode(address, code);
      const read = payloadOf(resetToken);
      expect(Object.keys(read ?? {}).sort(), address).toEqual([
        'expiresAt',
        'identity',
        'jti',
        'purpose',
      ]);
      expect(read, address).toMatchObject({
        purpose: 'password_reset',
        identity: { kind: 'email', email: address },
      });
      expect(hashers.codeHasher.verify, address).toHaveBeenCalledTimes(1);
    }
  });

  it('sets the new password with the permit, signs in, and revokes every other session', async () => {
    const account = await emailAccount();
    const other = await identity.sessions.issue(account.userId);
    const answer = await identity.emailAuth.setNewPassword(
      await permitFor(account.email),
      NEW_PASSWORD,
    );
    await expect(identity.sessions.resolveUserSession(answer.accessToken)).resolves.toMatchObject({
      userId: account.userId,
    });
    expect(answer.landing).toBe('student_home');
    await expect(identity.sessions.resolveUserSession(other.accessToken)).resolves.toBeNull();
    const reasons = (await rowsOf(database).sessions(account.userId)).map(
      (row) => row.revokedReason,
    );
    expect(reasons.filter((reason) => reason !== null)).toEqual(['password_reset']);
    await expect(identity.emailAuth.signIn(account.email, PASSWORD)).rejects.toMatchObject({
      code: 'SIGN_IN_FAILED',
    });
    await expect(identity.emailAuth.signIn(account.email, NEW_PASSWORD)).resolves.toMatchObject({
      landing: 'student_home',
    });
  });

  it('uses a permit once: a second password is refused, and the first stays', async () => {
    const account = await emailAccount();
    const permit = await permitFor(account.email);
    await identity.emailAuth.setNewPassword(permit, NEW_PASSWORD);
    await expect(
      identity.emailAuth.setNewPassword(permit, 'yet another long phrase'),
    ).rejects.toMatchObject({ code: 'CODE_INVALID' });
    await expect(identity.emailAuth.signIn(account.email, NEW_PASSWORD)).resolves.toMatchObject({
      landing: 'student_home',
    });
  });

  it('refuses a breached password with PASSWORD_WEAK, the permit still good', async () => {
    const account = await emailAccount();
    const permit = await permitFor(account.email);
    await expect(identity.emailAuth.setNewPassword(permit, 'password123')).rejects.toMatchObject({
      code: 'PASSWORD_WEAK',
    });
    await expect(identity.emailAuth.setNewPassword(permit, NEW_PASSWORD)).resolves.toMatchObject({
      landing: 'student_home',
    });
  });

  it('lapses with the sign-up permit’s lifetime, `onboarding_token_ttl_minutes`', async () => {
    const lapsing = await emailAccount();
    const lapsed = await permitFor(lapsing.email);
    identity.clock.advance(15 * 60);
    await expect(identity.emailAuth.setNewPassword(lapsed, NEW_PASSWORD)).rejects.toMatchObject({
      code: 'CODE_INVALID',
    });
    await expect(identity.emailAuth.signIn(lapsing.email, PASSWORD)).resolves.toMatchObject({
      landing: 'student_home',
    });
    const lasting = await emailAccount();
    const permit = await permitFor(lasting.email);
    identity.clock.advance(15 * 60 - 1);
    await expect(identity.emailAuth.setNewPassword(permit, NEW_PASSWORD)).resolves.toMatchObject({
      landing: 'student_home',
    });
  });

  it('refuses a sign-up permit for the same address, and an altered permit, changing nothing', async () => {
    const account = await emailAccount();
    const signUp = await identity.onboarding.mint({ kind: 'email', email: account.email });
    const [version, payload, mac] = (await permitFor(account.email)).split('.');
    const altered = Buffer.from(
      JSON.stringify({ ...payloadOf(`v1.${payload}.x`), jti: 'other' }),
    ).toString('base64url');
    for (const token of [signUp, `${version}.${altered}.${mac}`, 'garbage']) {
      await expect(identity.emailAuth.setNewPassword(token, NEW_PASSWORD)).rejects.toMatchObject({
        code: 'CODE_INVALID',
      });
    }
    await expect(identity.emailAuth.signIn(account.email, PASSWORD)).resolves.toMatchObject({
      landing: 'student_home',
    });
  });

  it('changes nothing with the permit of an address that has no password', async () => {
    const provider = await createAccount(database, {
      provider: { provider: 'google', subject: uniqueSubject() },
    });
    const unknown = uniqueEmail();
    for (const address of [unknown, provider.email]) {
      const { resetToken } = await identity.emailAuth.verifyResetCode(
        address,
        await unmailedCode(address),
      );
      await expect(
        identity.emailAuth.setNewPassword(resetToken, NEW_PASSWORD),
        address,
      ).rejects.toMatchObject({ code: 'CODE_INVALID' });
    }
    await expect(identity.emailAuth.signIn(provider.email, NEW_PASSWORD)).rejects.toMatchObject({
      code: 'SIGN_IN_FAILED',
    });
    expect(await rowsOf(database).sessions(provider.userId)).toEqual([]);
  });

  it('keeps the permit good when the writing fails, so it can try again', async () => {
    const account = await emailAccount();
    const permit = await permitFor(account.email);
    const failing = new EmailAuthService({
      database,
      settings: identity.settings,
      encryptionKey: SPEC_ENCRYPTION_KEY,
      now: identity.clock.now,
      codes: identity.codes,
      onboarding: identity.onboarding,
      marks: identity.marks,
      email: identity.email,
      log: { warn: () => undefined, info: () => undefined },
      signInRequests: identity.signInRequests,
      sessions: {
        issue: () => Promise.reject(new Error('the session could not be written')),
        landing: identity.sessions.landing.bind(identity.sessions),
        revokeAll: identity.sessions.revokeAll.bind(identity.sessions),
      },
    });
    await expect(failing.setNewPassword(permit, NEW_PASSWORD)).rejects.toThrow(
      'the session could not be written',
    );
    await expect(identity.emailAuth.signIn(account.email, PASSWORD)).resolves.toMatchObject({
      landing: 'student_home',
    });
    await expect(identity.emailAuth.setNewPassword(permit, NEW_PASSWORD)).resolves.toMatchObject({
      landing: 'student_home',
    });
  });
});
