// T043: the first sign-in (FR-124 to FR-127, research R-102, SC-103). A proven identity rides in a
// signed, stateless onboarding token, `v1.<payload>.<HMAC>` under `ijazah:onboarding-token:v1`, for
// `onboarding_token_ttl_minutes`. `complete` writes the person, the identity or the password hash,
// the one role and the terms acceptance and a session in one transaction, and only then; a failure
// mid-way leaves no row; the token's `jti` is claimed once in Redis; nothing of the person is stored
// before `complete` commits, so an abandoned flow leaves no row anywhere. Over the real database,
// the stand-ins and in-memory marks. R3 T189: a minor (under 18 today in the person's zone) is
// refused without the guardian's tick; with it, the tick's time is the Terms' acceptance's.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { createHmac } from 'node:crypto';

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ColumnCipher,
  columnKeyId,
  createColumnCipher,
  deriveSubkey,
} from '../../platform/crypto/encryption.js';
import { verifyPassword } from '../../platform/crypto/hashing.js';
import { closeDatabase } from '../../platform/db/prisma.repository.js';
import { isRefusalLogged } from '../../platform/errors/logged-refusal.js';
import {
  buildIdentity,
  codeMailedTo,
  createAccount,
  type Identity,
  openSpecDatabase,
  rowsNaming,
  ROTATED_ENCRYPTION_KEY,
  rowsOf,
  specIdentityToken,
  SPEC_ENCRYPTION_KEY,
  uniqueEmail,
  uniqueSubject,
} from './__fixtures__/identity.js';
import { OnboardingService } from './onboarding.service.js';
import type { SessionService } from './session.service.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

let identity: Identity;
beforeEach(() => {
  identity = buildIdentity(database);
});

const answers = {
  role: 'student',
  displayName: 'سارة عادل',
  gender: 'female',
  dateOfBirth: '1990-04-12',
  timezone: 'Africa/Cairo',
  termsVersion: '2026-10',
} as const;

async function providerToken(
  provider: 'google' | 'apple',
  {
    subject = uniqueSubject(),
    email = uniqueEmail() as string | null,
    emailVerified = true,
    authorizationCode,
  }: {
    subject?: string;
    email?: string | null;
    emailVerified?: boolean;
    authorizationCode?: string;
  } = {},
) {
  const { nonce } = await identity.signIn.providerNonce();
  const answer = await identity.signIn.signInWithProvider({
    provider,
    nonce,
    identityToken: specIdentityToken({ provider, subject, email, emailVerified, nonce }),
    ...(authorizationCode === undefined ? {} : { authorizationCode }),
  });
  if (answer.outcome !== 'onboarding') throw new Error('expected an onboarding token');
  return { onboardingToken: answer.onboardingToken, subject, email };
}

async function emailToken(address = uniqueEmail()) {
  await identity.emailAuth.requestSignUpCode(address);
  await vi.waitFor(() => expect(identity.mails().some((mail) => mail.to === address)).toBe(true));
  const { onboardingToken } = await identity.emailAuth.verifySignUpCode(
    address,
    codeMailedTo(identity.mails(), address),
  );
  return { onboardingToken, email: address };
}

describe('the onboarding token', () => {
  it('is a signed payload under its own key', async () => {
    const { onboardingToken } = await providerToken('google');
    const [version, payload, mac] = onboardingToken.split('.');
    expect(version).toBe('v1');
    const key = deriveSubkey(SPEC_ENCRYPTION_KEY, 'ijazah:onboarding-token:v1');
    expect(mac).toBe(createHmac('sha256', key).update(`v1.${payload}`).digest('base64url'));
  });

  it('is refused once it lapses, or once a byte of it changes', async () => {
    const lapsed = await providerToken('google');
    identity.clock.advance(15 * 60);
    await expect(
      identity.onboarding.complete({ ...answers, onboardingToken: lapsed.onboardingToken }),
    ).rejects.toMatchObject({ code: 'ONBOARDING_TOKEN_INVALID' });
    const fresh = await providerToken('google');
    const [version, payload, mac] = fresh.onboardingToken.split('.');
    const altered = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString()) as Record<
      string,
      unknown
    >;
    const forged = Buffer.from(JSON.stringify({ ...altered, jti: 'other' })).toString('base64url');
    for (const token of [`${version}.${forged}.${mac}`, 'v1.x.y', 'garbage']) {
      await expect(
        identity.onboarding.complete({ ...answers, onboardingToken: token }),
      ).rejects.toMatchObject({ code: 'ONBOARDING_TOKEN_INVALID' });
    }
  });
});

// R1 T202 (SRS FR-AUTH-6 as amended): the reset's permit is a token of this kind under this key,
// bound to the reset, so it never opens an account, even for an address nobody holds.
describe('a reset permit', () => {
  it('is refused by complete, and writes nothing', async () => {
    const email = uniqueEmail();
    const permit = await identity.onboarding.mintResetPermit(email);
    await expect(
      identity.onboarding.complete({
        ...answers,
        onboardingToken: permit,
        password: 'a new long passphrase',
      }),
    ).rejects.toMatchObject({ code: 'ONBOARDING_TOKEN_INVALID' });
    await expect(rowsNaming([email])).resolves.toEqual([]);
  });
});

describe('complete', () => {
  it('writes the account, its identity, its role and its terms, then a session, and lands it', async () => {
    const { onboardingToken, subject, email } = await providerToken('google');
    const answer = await identity.onboarding.complete({ ...answers, onboardingToken });
    expect(answer.landing).toBe('student_home');
    const session = await identity.sessions.resolveUserSession(answer.accessToken);
    expect(session).toMatchObject({ role: 'student', gender: 'female', accountStatus: 'active' });
    const userId = session?.userId ?? '';
    const user = await rowsOf(database).user(userId);
    expect(user).toMatchObject({
      email,
      passwordHash: null,
      displayName: 'سارة عادل',
      timezone: 'Africa/Cairo',
      preferredLanguage: 'ar',
    });
    expect(user?.dateOfBirth?.toISOString()).toBe('1990-04-12T00:00:00.000Z');
    const identities = await rowsOf(database).identities(userId);
    expect(
      identities.map(({ provider, providerSubject }) => ({ provider, providerSubject })),
    ).toEqual([{ provider: 'google', providerSubject: subject }]);
    await expect(rowsOf(database).roles(userId)).resolves.toEqual([
      { role: 'student', status: 'active' },
    ]);
    const terms = await rowsOf(database).terms(userId);
    expect(terms.map((row) => row.termsVersion)).toEqual(['2026-10']);
    expect(terms[0]?.acceptedAt.toISOString()).toBe('2026-10-20T08:00:00.000Z');
  });

  it('lands a teacher on the application', async () => {
    const { onboardingToken } = await providerToken('apple');
    await expect(
      identity.onboarding.complete({ ...answers, role: 'teacher', onboardingToken }),
    ).resolves.toMatchObject({ landing: 'teacher_application' });
  });

  it('writes Apple’s grant from the token’s blob, encrypted to the identity’s row', async () => {
    const { onboardingToken } = await providerToken('apple', { authorizationCode: 'code-1' });
    const answer = await identity.onboarding.complete({ ...answers, onboardingToken });
    const userId = (await identity.sessions.resolveUserSession(answer.accessToken))?.userId ?? '';
    const [row] = await rowsOf(database).identities(userId);
    const cipher = createColumnCipher({ ENCRYPTION_KEY: SPEC_ENCRYPTION_KEY });
    expect(
      cipher.decrypt(
        row?.providerRefreshTokenEncrypted ?? new Uint8Array(),
        'auth_identities.provider_refresh_token_encrypted',
        row?.id ?? '',
      ),
    ).toBe('fake-refresh.apple.code-1');
  });

  it('reads a grant blob written under the previous key once ENCRYPTION_KEY is rotated (T134)', async () => {
    identity = buildIdentity(database, { rotated: true });
    const { onboardingToken } = await providerToken('apple', { authorizationCode: 'code-2' });
    // The token's blob put under the previous key and the token signed again under the current
    // one: a real token minted before the rotation fails its signature first.
    const [, payload = ''] = onboardingToken.split('.');
    const carried = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
      jti: string;
      identity: Record<string, unknown>;
    };
    const blob = new ColumnCipher(SPEC_ENCRYPTION_KEY).encrypt(
      'fake-refresh.apple.code-2',
      'auth_identities.provider_refresh_token_encrypted',
      carried.jti,
    );
    const body = `v1.${Buffer.from(
      JSON.stringify({
        ...carried,
        identity: { ...carried.identity, grant: blob.toString('base64url') },
      }),
    ).toString('base64url')}`;
    const key = deriveSubkey(ROTATED_ENCRYPTION_KEY, 'ijazah:onboarding-token:v1');
    const resigned = `${body}.${createHmac('sha256', key).update(body).digest('base64url')}`;

    const answer = await identity.onboarding.complete({ ...answers, onboardingToken: resigned });
    const userId = (await identity.sessions.resolveUserSession(answer.accessToken))?.userId ?? '';
    const [row] = await rowsOf(database).identities(userId);
    const stored = row?.providerRefreshTokenEncrypted ?? new Uint8Array();
    expect(stored[0]).toBe(columnKeyId(ROTATED_ENCRYPTION_KEY));
    expect(
      identity.cipher.decrypt(
        stored,
        'auth_identities.provider_refresh_token_encrypted',
        row?.id ?? '',
      ),
    ).toBe('fake-refresh.apple.code-2');
  });

  it('hashes the password of an email identity, and requires one exactly there', async () => {
    const { onboardingToken, email } = await emailToken();
    await expect(
      identity.onboarding.complete({ ...answers, onboardingToken }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: [{ path: 'password' }] });
    await identity.onboarding.complete({
      ...answers,
      onboardingToken,
      password: 'a long passphrase',
    });
    const user = await rowsOf(database).userByEmail(email);
    expect((await verifyPassword('a long passphrase', user?.passwordHash ?? '')).valid).toBe(true);
    await expect(rowsOf(database).identities(user?.id ?? '')).resolves.toEqual([]);
    const provider = await providerToken('google');
    await expect(
      identity.onboarding.complete({
        ...answers,
        onboardingToken: provider.onboardingToken,
        password: 'a long passphrase',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: [{ path: 'password' }] });
  });

  it('refuses a breached password with PASSWORD_WEAK, the token still good', async () => {
    const { onboardingToken } = await emailToken();
    await expect(
      identity.onboarding.complete({ ...answers, onboardingToken, password: 'password123' }),
    ).rejects.toMatchObject({ code: 'PASSWORD_WEAK' });
    await expect(
      identity.onboarding.complete({ ...answers, onboardingToken, password: 'a long passphrase' }),
    ).resolves.toMatchObject({ landing: 'student_home' });
  });

  it('claims the token once: a second presentation is refused', async () => {
    const { onboardingToken } = await providerToken('google');
    await identity.onboarding.complete({ ...answers, onboardingToken });
    await expect(
      identity.onboarding.complete({ ...answers, onboardingToken }),
    ).rejects.toMatchObject({ code: 'ONBOARDING_TOKEN_INVALID' });
  });

  it('requires the current terms version', async () => {
    const { onboardingToken } = await providerToken('google');
    await expect(
      identity.onboarding.complete({ ...answers, onboardingToken, termsVersion: '2025-01' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: [{ path: 'termsVersion' }] });
  });

  it('requires an IANA zone the time package knows', async () => {
    const { onboardingToken } = await providerToken('google');
    for (const timezone of ['+02:00', 'UTC', 'Mars/Olympus']) {
      await expect(
        identity.onboarding.complete({ ...answers, onboardingToken, timezone }),
        timezone,
      ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: [{ path: 'timezone' }] });
    }
  });

  // R1 T207 (the owner's Q3 (a) of 2026-12-13; SRS DEC-138, FR-AUTH-1 as amended): an address that
  // came to belong to an account meanwhile is answered ONBOARDING_TOKEN_INVALID, naming no method,
  // whatever way that account signs in, and nothing is written.
  it.each(['password', 'google', 'apple'] as const)(
    'refuses the account when its address came to belong to another (%s) meanwhile, naming no method',
    async (owner) => {
      const { onboardingToken, email } = await providerToken('google');
      const account = await createAccount(database, {
        email: email ?? '',
        ...(owner === 'password'
          ? { passwordHash: 'a stored hash' }
          : { provider: { provider: owner, subject: uniqueSubject() } }),
      });
      const refusal = await identity.onboarding
        .complete({ ...answers, onboardingToken })
        .catch((error: unknown) => error);
      expect(refusal).toMatchObject({
        code: 'ONBOARDING_TOKEN_INVALID',
        message: 'Start the sign-in again.',
      });
      expect(JSON.stringify(refusal)).not.toMatch(/google|apple|"email"|details/);
      await expect(rowsOf(database).userByEmail(account.email)).resolves.toMatchObject({
        id: account.userId,
      });
    },
  );

  it('refuses an email identity whose address gained an account after its code, naming no method', async () => {
    const { onboardingToken, email } = await emailToken();
    await createAccount(database, { email });
    const refusal = await identity.onboarding
      .complete({ ...answers, onboardingToken, password: 'correct horse battery' })
      .catch((error: unknown) => error);
    expect(refusal).toMatchObject({ code: 'ONBOARDING_TOKEN_INVALID' });
    expect(JSON.stringify(refusal)).not.toMatch(/google|apple|"email"|details/);
  });
});

// R3 T189 (SRS FR-AUTH-4 as amended by DEC-109; ERD changelog row 81): a minor signs up with a
// parent's or guardian's agreement. The spec's clock is 2026-10-20 08:00 UTC, 11:00 in Cairo, so a
// person born on 2008-10-21 is 17 there and one born on 2008-10-20 is 18 that day.
describe('one provider identity, two onboardings (002:T218)', () => {
  it('refuses the second as a token no longer good, once logged, and writes nothing of it', async () => {
    const first = await providerToken('google');
    const second = await providerToken('google', { subject: first.subject });
    await identity.onboarding.complete({ ...answers, onboardingToken: first.onboardingToken });

    const lines: object[] = [];
    const refusal = await identity.onboarding
      .complete({ ...answers, role: 'teacher', onboardingToken: second.onboardingToken }, 'ar', {
        info: (line: object) => void lines.push(line),
      } as never)
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(refusal).toMatchObject({ code: 'ONBOARDING_TOKEN_INVALID' });
    expect(isRefusalLogged(refusal)).toBe(true);
    expect(lines).toEqual([{ reason: 'identity_in_use' }]);
    await expect(rowsOf(database).userByEmail(second.email ?? '')).resolves.toBeNull();
  });
});

describe('a minor’s guardian agreement (T189)', () => {
  const MINOR = '2008-10-21';
  const EIGHTEEN_TODAY = '2008-10-20';

  function infoLog() {
    const lines: { entry: unknown; message: string }[] = [];
    return {
      lines,
      log: {
        info: ((entry: object, message: string) => {
          lines.push({ entry, message });
        }) as never,
      },
    };
  }

  it('refuses a minor without it, logs one line with its reason only, and keeps the token good', async () => {
    const { onboardingToken, subject, email } = await providerToken('google');
    const { lines, log } = infoLog();
    const refusal = await identity.onboarding
      .complete({ ...answers, dateOfBirth: MINOR, onboardingToken }, 'ar', log)
      .catch((error: unknown) => error);
    expect(refusal).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'guardianAgreed', code: 'required' }],
    });
    expect(isRefusalLogged(refusal)).toBe(true);
    expect(lines).toEqual([
      { entry: { reason: 'guardian_agreement_missing' }, message: expect.any(String) },
    ]);
    await expect(rowsNaming([subject, email ?? ''])).resolves.toEqual([]);
    await expect(
      identity.onboarding.complete({
        ...answers,
        dateOfBirth: MINOR,
        onboardingToken,
        guardianAgreed: true,
      }),
    ).resolves.toMatchObject({ landing: 'student_home' });
  });

  it('writes the tick’s time on the Terms’ acceptance, the acceptance’s own instant', async () => {
    const { onboardingToken } = await providerToken('google');
    const answer = await identity.onboarding.complete({
      ...answers,
      dateOfBirth: MINOR,
      onboardingToken,
      guardianAgreed: true,
    });
    const userId = (await identity.sessions.resolveUserSession(answer.accessToken))?.userId ?? '';
    const terms = await rowsOf(database).terms(userId);
    expect(terms).toHaveLength(1);
    expect(terms[0]?.guardianAgreedAt?.toISOString()).toBe('2026-10-20T08:00:00.000Z');
    expect(terms[0]?.guardianAgreedAt).toEqual(terms[0]?.acceptedAt);
  });

  it('takes an adult on the eighteenth birthday without it, and writes NULL', async () => {
    const { onboardingToken } = await providerToken('google');
    const answer = await identity.onboarding.complete({
      ...answers,
      dateOfBirth: EIGHTEEN_TODAY,
      onboardingToken,
    });
    const userId = (await identity.sessions.resolveUserSession(answer.accessToken))?.userId ?? '';
    const terms = await rowsOf(database).terms(userId);
    expect(terms.map((row) => row.guardianAgreedAt)).toEqual([null]);
  });

  it('ignores an adult’s tick: NULL is written', async () => {
    const { onboardingToken } = await providerToken('google');
    const answer = await identity.onboarding.complete({
      ...answers,
      onboardingToken,
      guardianAgreed: true,
    });
    const userId = (await identity.sessions.resolveUserSession(answer.accessToken))?.userId ?? '';
    const terms = await rowsOf(database).terms(userId);
    expect(terms.map((row) => row.guardianAgreedAt)).toEqual([null]);
  });

  it('reads today in the person’s zone: in Honolulu it is still 19 October', async () => {
    const { onboardingToken } = await providerToken('google');
    await expect(
      identity.onboarding.complete({
        ...answers,
        dateOfBirth: EIGHTEEN_TODAY,
        timezone: 'Pacific/Honolulu',
        onboardingToken,
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'guardianAgreed', code: 'required' }],
    });
  });
});

// R1 T204 (SRS DEC-135; FR-AUTH-4, DEC-04, RISK-01 as amended): thirteen and over. The picker's
// last date is today minus 13 years, so the server takes exactly that date and refuses the day
// after it, with the ordinary invalid-input answer, before the guardian's tick is looked at. The
// spec's clock is 2026-10-20 08:00 UTC, 11:00 in Cairo.
describe('thirteen and over (R1 T204)', () => {
  const THIRTEEN_TODAY = '2013-10-20';
  const TWELVE = '2013-10-21';

  function infoLog() {
    const lines: { entry: unknown; message: string }[] = [];
    return {
      lines,
      log: {
        info: ((entry: object, message: string) => {
          lines.push({ entry, message });
        }) as never,
      },
    };
  }

  it('takes the date of exactly thirteen years, with the guardian’s tick', async () => {
    const { onboardingToken } = await providerToken('google');
    await expect(
      identity.onboarding.complete({
        ...answers,
        dateOfBirth: THIRTEEN_TODAY,
        onboardingToken,
        guardianAgreed: true,
      }),
    ).resolves.toMatchObject({ landing: 'student_home' });
  });

  it('refuses the day after it, logs one line with its reason only, and writes nothing', async () => {
    const { onboardingToken, subject, email } = await providerToken('google');
    const { lines, log } = infoLog();
    const refusal = await identity.onboarding
      .complete(
        { ...answers, dateOfBirth: TWELVE, onboardingToken, guardianAgreed: true },
        'ar',
        log,
      )
      .catch((error: unknown) => error);
    expect(refusal).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'dateOfBirth', code: 'under_minimum_age' }],
    });
    expect(isRefusalLogged(refusal)).toBe(true);
    expect(lines).toEqual([
      { entry: { reason: 'under_minimum_age' }, message: expect.any(String) },
    ]);
    await expect(rowsNaming([subject, email ?? ''])).resolves.toEqual([]);
  });

  it('answers the age, not the missing tick, for a person under thirteen', async () => {
    const { onboardingToken } = await providerToken('google');
    await expect(
      identity.onboarding.complete({ ...answers, dateOfBirth: TWELVE, onboardingToken }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'dateOfBirth', code: 'under_minimum_age' }],
    });
  });

  it('reads today in the person’s zone: in Honolulu it is still 19 October', async () => {
    const { onboardingToken } = await providerToken('google');
    await expect(
      identity.onboarding.complete({
        ...answers,
        dateOfBirth: THIRTEEN_TODAY,
        timezone: 'Pacific/Honolulu',
        onboardingToken,
        guardianAgreed: true,
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'dateOfBirth', code: 'under_minimum_age' }],
    });
  });
});

describe('an identity without a verified email (FR-122)', () => {
  it('requires an email and its code before the account is written', async () => {
    const { onboardingToken } = await providerToken('apple', { email: null, emailVerified: false });
    await expect(
      identity.onboarding.complete({ ...answers, onboardingToken }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: [{ path: 'email' }] });
    const address = uniqueEmail();
    await expect(identity.onboarding.requestEmailCode(onboardingToken, address)).resolves.toEqual({
      retryAfterSeconds: 120,
    });
    await vi.waitFor(() => expect(identity.mails().some((mail) => mail.to === address)).toBe(true));
    const code = codeMailedTo(identity.mails(), address);
    const wrong = code === '000000' ? '111111' : '000000';
    await expect(
      identity.onboarding.complete({
        ...answers,
        onboardingToken,
        email: address,
        emailCode: wrong,
      }),
    ).rejects.toMatchObject({ code: 'CODE_INVALID' });
    const answer = await identity.onboarding.complete({
      ...answers,
      onboardingToken,
      email: address,
      emailCode: code,
    });
    const userId = (await identity.sessions.resolveUserSession(answer.accessToken))?.userId;
    await expect(rowsOf(database).user(userId ?? '')).resolves.toMatchObject({
      email: address,
    });
  });

  // R1 T207 (the owner's Q2 of 2026-12-13; SRS DEC-138, FR-AUTH-1 as amended): an address in use
  // asks through `requestUnmailed`, as the email sign-up does, so its answer, waits and work are any
  // address's, and the address is mailed once that it already has an account, with no code.
  it.each(['password', 'google', 'apple'] as const)(
    'mails an address in use (%s) once that it already has an account, with no code, and creates nothing',
    async (owner) => {
      const { onboardingToken } = await providerToken('apple', {
        email: null,
        emailVerified: false,
      });
      const account = await createAccount(database, {
        ...(owner === 'password'
          ? { passwordHash: 'a stored hash' }
          : { provider: { provider: owner, subject: uniqueSubject() } }),
      });
      await expect(
        identity.onboarding.requestEmailCode(onboardingToken, account.email),
      ).resolves.toEqual({ retryAfterSeconds: 120 });
      await vi.waitFor(() =>
        expect(identity.mails().filter((mail) => mail.to === account.email)).toHaveLength(1),
      );
      const [mail] = identity.mails().filter((sent) => sent.to === account.email);
      expect(mail?.subject).toContain('لديك حساب');
      expect(mail?.subject).toContain('You already have an account');
      const text = mail?.text ?? '';
      expect(text).not.toMatch(/\b\d{6}\b/);
      expect(text).toContain('نسيت كلمة المرور؟');
      expect(text).toContain('support@ijazah.invalid');
      expect(identity.infos).toContainEqual({
        userId: account.userId,
        reason: 'onboarding_address_in_use',
      });

      // Nobody holds a code: any code answers as a wrong one, and nothing is created.
      await expect(
        identity.onboarding.complete({
          ...answers,
          onboardingToken,
          email: account.email,
          emailCode: '000000',
        }),
      ).rejects.toMatchObject({ code: 'CODE_INVALID' });
      // A second request before the wait is refused as any address's, and mails nothing more.
      identity.clock.advance(30);
      await expect(
        identity.onboarding.requestEmailCode(onboardingToken, account.email),
      ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(identity.mails().filter((sent) => sent.to === account.email)).toHaveLength(1);
      await expect(rowsOf(database).userByEmail(account.email)).resolves.toMatchObject({
        id: account.userId,
      });
    },
  );

  it('refuses an email and a code for an identity whose address is already verified', async () => {
    const { onboardingToken } = await providerToken('google');
    await expect(
      identity.onboarding.requestEmailCode(onboardingToken, uniqueEmail()),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: [{ path: 'onboardingToken' }] });
    await expect(
      identity.onboarding.complete({
        ...answers,
        onboardingToken,
        email: uniqueEmail(),
        emailCode: '123456',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: [{ path: 'email' }] });
  });
});

describe('nothing before the account', () => {
  it('leaves no row anywhere when the flow is abandoned after the sign-in', async () => {
    const { subject, email } = await providerToken('google');
    await expect(rowsNaming([subject, email ?? ''])).resolves.toEqual([]);
  });

  it('leaves no row anywhere when the writing fails mid-way, and the token can try again', async () => {
    const { onboardingToken, subject, email } = await providerToken('google');
    const failingSessions = {
      issue: () => Promise.reject(new Error('the session could not be written')),
    } as unknown as SessionService;
    const failing = new OnboardingService({
      database,
      settings: identity.settings,
      encryptionKey: SPEC_ENCRYPTION_KEY,
      cipher: identity.cipher,
      now: identity.clock.now,
      marks: identity.marks,
      sessions: failingSessions,
      codes: identity.codes,
      email: identity.email,
      log: { warn: () => undefined, info: () => undefined },
    });
    await expect(failing.complete({ ...answers, onboardingToken })).rejects.toThrow(
      'the session could not be written',
    );
    await expect(rowsNaming([subject, email ?? ''])).resolves.toEqual([]);
    await expect(
      identity.onboarding.complete({ ...answers, onboardingToken }),
    ).resolves.toMatchObject({ landing: 'student_home' });
  });
});

// R1a (002:T173; SRS §3.14, DEC-100): the onboarding's code is a sign-up code, capped with it.
describe('an identity without a verified email, once the address’s sign-up codes are capped (T173)', () => {
  // T203 (SRS DEC-135): no longer silent: refused with the window's end, as for every address.
  it('refuses the code request with the window’s end, and mails nothing', async () => {
    identity = buildIdentity(database, {
      settings: { rate_limit_failed_one_time_code: { limit: 2, window_seconds: 86_400 } },
    });
    const { onboardingToken } = await providerToken('apple', { email: null, emailVerified: false });
    const address = uniqueEmail();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(
        identity.onboarding.complete({
          ...answers,
          onboardingToken,
          email: address,
          emailCode: '000000',
        }),
      ).rejects.toMatchObject({ code: 'CODE_INVALID' });
    }
    await expect(
      identity.onboarding.requestEmailCode(onboardingToken, address),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      details: [{ path: 'retryAfterSeconds', code: '86400' }],
    });
    expect(identity.mails().filter((mail) => mail.to === address)).toEqual([]);
  });
});

// T194 (SRS §3.14, FR-AUTH-1): the onboarding's code waits as the sign-up's does, on one purpose.
describe('the onboarding code before the wait (T194)', () => {
  it('is refused with the seconds left, and so is a sign-up code for the same address', async () => {
    const { onboardingToken } = await providerToken('apple', { email: null, emailVerified: false });
    const address = uniqueEmail();
    await identity.onboarding.requestEmailCode(onboardingToken, address);
    identity.clock.advance(5);
    const refused = {
      code: 'RATE_LIMITED',
      details: [
        { path: 'retryAfterSeconds', code: '115' },
        { path: 'cause', code: 'resend_wait' },
      ],
    };
    await expect(
      identity.onboarding.requestEmailCode(onboardingToken, address),
    ).rejects.toMatchObject(refused);
    await expect(identity.emailAuth.requestSignUpCode(address)).rejects.toMatchObject(refused);
  });
});
