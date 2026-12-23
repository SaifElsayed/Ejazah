// R1a (002:T173; SRS §3.14 «Failed one-time codes before issuing stops», DEC-100; research R-104):
// after the setting's count of failed codes for one e-mail address and purpose, no code is issued
// for that address and purpose until the limiter's fixed window, opened by the first failed code,
// ends. R1 T206 (the follow-up under T194): every request is now `request`'s, which T203 refuses at
// the cap with the window's end, an address with no account alike (`requestUnmailed`); `send` and its
// silent cap are gone with the web deletion's move. Here the resend wait is one second and the
// attempts are many, so only the cap refuses; `issued` steps the clock past the wait.
// Each failure counts once, whatever made it fail (a wrong code, a code past `otp_max_attempts`);
// issuing never counts, and a right code resets nothing. The cap's one record per window names the
// purpose and the subject's digest only. The limiter is the real one over a counter on the spec's
// clock; the codes are the real ones over the real database.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, describe, expect, it, vi } from 'vitest';

import { OtpHasher } from '../../platform/crypto/hashing.js';
import { closeDatabase } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import {
  buildIdentity,
  codeMailedTo,
  type Identity,
  openSpecDatabase,
  rowsOf,
  SEEDED_SETTINGS,
  settingsOf,
  SPEC_ENCRYPTION_KEY,
  SpecEmail,
  uniqueEmail,
} from './__fixtures__/identity.js';
import type { CodeMailPurpose } from './mail/code-mail.js';
import { OneTimeCodes, UNBOUND_FAILED_CODE_CAP } from './one-time-codes.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

const CAP = 'rate_limit_failed_one_time_code';
const PURPOSES: readonly CodeMailPurpose[] = ['signup', 'password_reset', 'account_deletion'];
/** Never a six-digit code, so it never verifies. */
const WRONG = 'not-a-code';
const DAY = 86_400;
/** R1 T206: only the cap refuses here: a one-second resend wait, and attempts that never run out. */
const WAITLESS = { otp_resend_wait_seconds: 1, otp_max_attempts: 1000 };

function capped(limit: number, windowSeconds = DAY) {
  return buildIdentity(database, {
    settings: { ...PINNED_LOCKOUT, [CAP]: { limit, window_seconds: windowSeconds } },
  });
}

/** R1 T206: `capped` where only the cap refuses (`WAITLESS`), for T173's cases. */
function cappedWaitless(limit: number, windowSeconds = DAY) {
  return buildIdentity(database, {
    settings: { ...WAITLESS, [CAP]: { limit, window_seconds: windowSeconds } },
  });
}

const mailsTo = (identity: Identity, address: string) =>
  identity.mails().filter((mail) => mail.to === address).length;

async function fail(
  identity: Identity,
  address: string,
  purpose: CodeMailPurpose,
  times: number,
): Promise<void> {
  for (let attempt = 0; attempt < times; attempt += 1) {
    await expect(identity.codes.verify(address, purpose, WRONG)).rejects.toMatchObject({
      code: 'CODE_INVALID',
    });
  }
}

/**
 * Whether a request for `address` and `purpose` mailed a code, the clock first stepped past the
 * one-second resend wait; a refusal is RATE_LIMITED and mails nothing (R1 T206: `request`'s).
 */
async function issued(
  identity: Identity,
  address: string,
  purpose: CodeMailPurpose = 'password_reset',
): Promise<boolean> {
  identity.clock.advance(1);
  const before = mailsTo(identity, address);
  try {
    await identity.codes.request(address, purpose);
  } catch (error: unknown) {
    if (!(error instanceof DomainError) || error.code !== 'RATE_LIMITED') throw error;
    expect(mailsTo(identity, address)).toBe(before);
    return false;
  }
  expect(mailsTo(identity, address)).toBe(before + 1);
  return true;
}

describe('failed one-time codes are capped per e-mail address and purpose (T173)', () => {
  it('issues no code once the seeded 10 failures are counted, and until then issues every one', async () => {
    expect(SEEDED_SETTINGS[CAP]).toEqual({ limit: 10, window_seconds: DAY });
    const identity = buildIdentity(database, { settings: WAITLESS });
    const address = uniqueEmail();
    expect(await issued(identity, address)).toBe(true);
    await fail(identity, address, 'password_reset', 9);
    expect(await issued(identity, address)).toBe(true);
    await fail(identity, address, 'password_reset', 1);
    const rowsBefore = await rowsOf(database).codes(address);
    expect(await issued(identity, address)).toBe(false);
    expect(await issued(identity, address)).toBe(false);
    // Nothing written either: the last code issued is still the newest row.
    await expect(rowsOf(database).codes(address)).resolves.toEqual(rowsBefore);
  });

  it('reads the count from the setting, never from a constant', async () => {
    const identity = cappedWaitless(3);
    const address = uniqueEmail();
    await fail(identity, address, 'password_reset', 2);
    expect(await issued(identity, address)).toBe(true);
    await fail(identity, address, 'password_reset', 1);
    expect(await issued(identity, address)).toBe(false);
  });

  it('caps each of the three purposes', async () => {
    const identity = cappedWaitless(2);
    for (const purpose of PURPOSES) {
      const address = uniqueEmail();
      await fail(identity, address, purpose, 2);
      expect(await issued(identity, address, purpose), purpose).toBe(false);
    }
  });

  it('leaves another purpose of the address, and another address, their code', async () => {
    const identity = cappedWaitless(2);
    const address = uniqueEmail();
    const other = uniqueEmail();
    await fail(identity, address, 'password_reset', 2);
    expect(await issued(identity, address, 'password_reset')).toBe(false);
    expect(await issued(identity, address, 'signup')).toBe(true);
    expect(await issued(identity, address, 'account_deletion')).toBe(true);
    expect(await issued(identity, other, 'password_reset')).toBe(true);
  });

  it('counts the address as stored: its case and its spaces make no other subject', async () => {
    const identity = cappedWaitless(2);
    const address = uniqueEmail();
    await fail(identity, ` ${address.toUpperCase()} `, 'signup', 1);
    await fail(identity, address, 'signup', 1);
    expect(await issued(identity, address, 'signup')).toBe(false);
  });

  // R1 T206: «a capped address answered as any other, the decoy's one hash» was `send`'s, gone
  // with it; a capped address with an account and one without are answered alike by T203's
  // «answers an address with no code and no account the same», below.

  it('never counts an issued code: twelve requests without a failure are all mailed', async () => {
    const identity = buildIdentity(database, { settings: WAITLESS });
    const address = uniqueEmail();
    for (let request = 0; request < 12; request += 1) {
      expect(await issued(identity, address), `request ${String(request + 1)}`).toBe(true);
    }
  });

  it('counts each failure once, a code past `otp_max_attempts` included', async () => {
    // R1 T206: the seeded attempts and lockout here, so a code runs out (T203).
    const identity = buildIdentity(database, {
      settings: { otp_resend_wait_seconds: 1, [CAP]: { limit: 7, window_seconds: DAY } },
    });
    const address = uniqueEmail();
    await identity.codes.request(address, 'signup');
    const code = codeMailedTo(identity.mails(), address);
    // Three wrong tries spend the code (`otp_max_attempts`); two more and the right one are refused.
    await fail(identity, address, 'signup', 5);
    await expect(identity.codes.verify(address, 'signup', code)).rejects.toMatchObject({
      code: 'CODE_INVALID',
    });
    // Past the lockout the spent code started (T203), so only the cap may refuse.
    identity.clock.advance(15 * 60);
    expect(await issued(identity, address, 'signup')).toBe(true);
    await fail(identity, address, 'signup', 1);
    expect(await issued(identity, address, 'signup')).toBe(false);
  });

  it('is not reset by a right code', async () => {
    const identity = cappedWaitless(3);
    const address = uniqueEmail();
    await fail(identity, address, 'signup', 2);
    expect(await issued(identity, address, 'signup')).toBe(true);
    await identity.codes.verify(address, 'signup', codeMailedTo(identity.mails(), address));
    await fail(identity, address, 'signup', 1);
    expect(await issued(identity, address, 'signup')).toBe(false);
  });

  it('lasts the fixed window the first failed code opened, then issues again', async () => {
    const identity = cappedWaitless(2, DAY);
    const address = uniqueEmail();
    await fail(identity, address, 'password_reset', 1);
    identity.clock.advance(DAY / 2);
    await fail(identity, address, 'password_reset', 1);
    expect(await issued(identity, address)).toBe(false);
    // Each `issued` steps one second: the next asks one second before the window's end, the last at it.
    identity.clock.advance(DAY / 2 - 3);
    expect(await issued(identity, address)).toBe(false);
    expect(await issued(identity, address)).toBe(true);
  });

  it('logs once per window, by the purpose and the subject’s digest only', async () => {
    const identity = cappedWaitless(2, DAY);
    const address = uniqueEmail();
    // R1 T206: no request here, since `request` logs each refusal of its own (T203).
    await fail(identity, address, 'account_deletion', 4);
    expect(identity.warnings).toHaveLength(1);
    const [entry] = identity.warnings as Array<Record<string, unknown>>;
    expect(Object.keys(entry ?? {}).sort()).toEqual(['purpose', 'subjectDigest']);
    expect(entry).toMatchObject({
      purpose: 'account_deletion',
      subjectDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(JSON.stringify(identity.warnings)).not.toContain(address);
    expect(JSON.stringify(identity.warnings)).not.toContain(WRONG);
    identity.clock.advance(DAY);
    await fail(identity, address, 'account_deletion', 2);
    expect(identity.warnings).toHaveLength(2);
    expect(identity.warnings[1]).toEqual(entry);
  });

  it('fails closed with no limiter bound: no code issued, and a failed code is no CODE_INVALID', async () => {
    const email = new SpecEmail();
    const unbound = new OneTimeCodes({
      database,
      settings: settingsOf(SEEDED_SETTINGS),
      encryptionKey: SPEC_ENCRYPTION_KEY,
      email,
      log: { warn: () => undefined },
      failedCodes: UNBOUND_FAILED_CODE_CAP,
    });
    const address = uniqueEmail();
    await expect(unbound.request(address, 'signup')).rejects.toThrow(/No limiter is bound/);
    await expect(unbound.verify(address, 'signup', WRONG)).rejects.toThrow(/No limiter is bound/);
    expect(email.mails).toEqual([]);
    await expect(rowsOf(database).codes(address)).resolves.toEqual([]);
  });
});

// T194 (SRS §3.14 «Wait between one-time codes», FR-AUTH-1, FR-AUTH-6, NFR-SEC-10; the owner's
// decision of 2026-12-03): no new code for an address and purpose before `otp_resend_wait_seconds`
// has passed since the last one. A request answers the wait; a request before it is refused
// RATE_LIMITED with the whole seconds left, writing and mailing nothing. An address with no account
// asks through `requestUnmailed`: a code is written that nobody receives, so its wait is an
// account's, and its answers too (R-104).
const WAIT = 'otp_resend_wait_seconds';

const refusedIn = (seconds: number) => ({
  code: 'RATE_LIMITED',
  details: [{ path: 'retryAfterSeconds', code: String(seconds) }],
});
/** L6-6: the wait between two codes, the one refusal that names its cause. */
const waitIn = (seconds: number) => ({
  code: 'RATE_LIMITED',
  details: [
    { path: 'retryAfterSeconds', code: String(seconds) },
    { path: 'cause', code: 'resend_wait' },
  ],
});

describe('a new code waits the setting’s seconds after the last one (T194)', () => {
  it('answers the seeded 120 s, and reads it from the setting', async () => {
    expect(SEEDED_SETTINGS[WAIT]).toBe(120);
    const seeded = buildIdentity(database);
    await expect(seeded.codes.request(uniqueEmail(), 'signup')).resolves.toEqual({
      retryAfterSeconds: 120,
    });
    const set = buildIdentity(database, { settings: { [WAIT]: 45 } });
    await expect(set.codes.request(uniqueEmail(), 'signup')).resolves.toEqual({
      retryAfterSeconds: 45,
    });
  });

  it('refuses a request before the wait with the seconds left, writing and mailing nothing', async () => {
    const identity = buildIdentity(database);
    const address = uniqueEmail();
    await identity.codes.request(address, 'signup');
    const rows = await rowsOf(database).codes(address);
    identity.clock.advance(30);
    await expect(identity.codes.request(address, 'signup')).rejects.toMatchObject(waitIn(90));
    identity.clock.advance(89);
    await expect(identity.codes.request(address, 'signup')).rejects.toMatchObject(waitIn(1));
    await expect(rowsOf(database).codes(address)).resolves.toEqual(rows);
    expect(mailsTo(identity, address)).toBe(1);
  });

  it('issues the next code once the wait has passed, and the new code replaces the last', async () => {
    const identity = buildIdentity(database);
    const address = uniqueEmail();
    await identity.codes.request(address, 'password_reset');
    const [first] = await rowsOf(database).codes(address);
    identity.clock.advance(120);
    await expect(identity.codes.request(address, 'password_reset')).resolves.toEqual({
      retryAfterSeconds: 120,
    });
    expect(mailsTo(identity, address)).toBe(2);
    const rows = await rowsOf(database).codes(address);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).not.toBe(first?.id);
  });

  it('waits per address and purpose', async () => {
    const identity = buildIdentity(database);
    const address = uniqueEmail();
    await identity.codes.request(address, 'signup');
    await expect(identity.codes.request(address, 'password_reset')).resolves.toEqual({
      retryAfterSeconds: 120,
    });
    await expect(identity.codes.request(uniqueEmail(), 'signup')).resolves.toEqual({
      retryAfterSeconds: 120,
    });
  });

  it('gives an address with no account the same answers: a code is written, none mailed', async () => {
    const identity = buildIdentity(database);
    const address = uniqueEmail();
    await expect(identity.codes.requestUnmailed(address, 'password_reset')).resolves.toEqual({
      retryAfterSeconds: 120,
    });
    expect(mailsTo(identity, address)).toBe(0);
    await expect(rowsOf(database).codes(address)).resolves.toHaveLength(1);
    identity.clock.advance(20);
    await expect(identity.codes.requestUnmailed(address, 'password_reset')).rejects.toMatchObject(
      waitIn(100),
    );
    await expect(identity.codes.request(address, 'password_reset')).rejects.toMatchObject(
      waitIn(100),
    );
  });

  it('does one code hash on every request, mailed or not', async () => {
    const real = new OtpHasher(SPEC_ENCRYPTION_KEY);
    const codeHasher = {
      hash: vi.fn((code: string) => real.hash(code)),
      verify: vi.fn((code: string, stored: string) => real.verify(code, stored)),
    };
    const identity = buildIdentity(database, { codeHasher });
    codeHasher.hash.mockClear();
    await identity.codes.request(uniqueEmail(), 'password_reset');
    await identity.codes.requestUnmailed(uniqueEmail(), 'password_reset');
    expect(codeHasher.hash).toHaveBeenCalledTimes(2);
  });

  it('logs each refusal with the code’s id and a reason only', async () => {
    const identity = buildIdentity(database);
    const address = uniqueEmail();
    await identity.codes.request(address, 'signup');
    const [row] = await rowsOf(database).codes(address);
    await expect(identity.codes.request(address, 'signup')).rejects.toMatchObject(waitIn(120));
    expect(identity.warnings).toEqual([
      expect.objectContaining({ purpose: 'signup', codeId: row?.id, reason: 'resend_wait' }),
    ]);
    const [entry] = identity.warnings as Array<Record<string, unknown>>;
    expect(Object.keys(entry ?? {}).sort()).toEqual(['codeId', 'purpose', 'reason']);
    expect(JSON.stringify(identity.warnings)).not.toContain(address);
  });
});

// T203 (SRS DEC-135; FR-AUTH-1, FR-AUTH-6, NFR-SEC-10 as amended; the owner's answers of
// 2026-12-12, Q4 (a)): `otp_max_attempts` (3) wrong attempts void a code, and no new code is issued
// for `otp_lockout_minutes` (2) after the last one. The attempt that voids it, every attempt after
// it and every request until the wait ends carry the seconds left as `retryAfterSeconds`: on
// CODE_INVALID for an attempt, on RATE_LIMITED for a request. T173's daily cap, once reached, is
// answered the same way with its window's end. Wrong and expired codes read alike; an address with
// no account gets the same answers.
const LOCKOUT = 'otp_lockout_minutes';
// R3 (002:T203 decision, 2026-12-13): the default is 2 minutes (the first case); the cases below pin
// 15, the value they were written for, so a 2-minute wait never coincides with the 120 s resend wait.
const LOCKOUT_SECONDS = 15 * 60;
const PINNED_LOCKOUT = { [LOCKOUT]: LOCKOUT_SECONDS / 60 };

const invalidIn = (seconds: number) => ({
  code: 'CODE_INVALID',
  details: [{ path: 'retryAfterSeconds', code: String(seconds) }],
});

/** What `attempt`'s refusal says: its code, message and details. */
async function refusalOf(attempt: Promise<unknown>) {
  const error = (await attempt.then(
    () => undefined,
    (thrown: unknown) => thrown,
  )) as { code?: unknown; message?: unknown; details?: unknown } | undefined;
  expect(error).toBeDefined();
  return { code: error?.code, message: error?.message, details: error?.details };
}

async function requested(identity: Identity, purpose: CodeMailPurpose = 'signup') {
  const address = uniqueEmail();
  await identity.codes.request(address, purpose);
  return { address, code: codeMailedTo(identity.mails(), address) };
}

describe('three wrong attempts void a code, and no new one comes for the lockout (T203)', () => {
  it('seeds 3 attempts and 2 minutes', () => {
    expect(SEEDED_SETTINGS['otp_max_attempts']).toBe(3);
    expect(SEEDED_SETTINGS[LOCKOUT]).toBe(2);
  });

  it('answers the first wrong attempts with no wait, the third with the lockout, and every one after it', async () => {
    const identity = buildIdentity(database, { settings: PINNED_LOCKOUT });
    const { address, code } = await requested(identity);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const refusal = await refusalOf(identity.codes.verify(address, 'signup', WRONG));
      expect(refusal).toMatchObject({ code: 'CODE_INVALID', details: undefined });
    }
    await expect(identity.codes.verify(address, 'signup', WRONG)).rejects.toMatchObject(
      invalidIn(LOCKOUT_SECONDS),
    );
    identity.clock.advance(60);
    await expect(identity.codes.verify(address, 'signup', code)).rejects.toMatchObject(
      invalidIn(LOCKOUT_SECONDS - 60),
    );
  });

  it('refuses a new code until the lockout ends, with the seconds left, then issues one', async () => {
    const identity = buildIdentity(database, { settings: PINNED_LOCKOUT });
    const { address } = await requested(identity);
    await fail(identity, address, 'signup', 3);
    identity.clock.advance(120);
    await expect(identity.codes.request(address, 'signup')).rejects.toMatchObject(
      refusedIn(LOCKOUT_SECONDS - 120),
    );
    identity.clock.advance(LOCKOUT_SECONDS - 121);
    await expect(identity.codes.request(address, 'signup')).rejects.toMatchObject(refusedIn(1));
    identity.clock.advance(1);
    await expect(identity.codes.request(address, 'signup')).resolves.toEqual({
      retryAfterSeconds: 120,
    });
  });

  it('reads the attempts and the lockout from the settings', async () => {
    const identity = buildIdentity(database, {
      settings: { otp_max_attempts: 2, [LOCKOUT]: 5 },
    });
    const { address } = await requested(identity);
    await fail(identity, address, 'signup', 1);
    await expect(identity.codes.verify(address, 'signup', WRONG)).rejects.toMatchObject(
      invalidIn(300),
    );
    identity.clock.advance(200);
    await expect(identity.codes.request(address, 'signup')).rejects.toMatchObject(refusedIn(100));
  });

  it('gives an address with no account the same answers', async () => {
    const identity = buildIdentity(database, { settings: PINNED_LOCKOUT });
    const address = uniqueEmail();
    await identity.codes.requestUnmailed(address, 'password_reset');
    await fail(identity, address, 'password_reset', 2);
    await expect(identity.codes.verify(address, 'password_reset', WRONG)).rejects.toMatchObject(
      invalidIn(LOCKOUT_SECONDS),
    );
    identity.clock.advance(120);
    await expect(identity.codes.requestUnmailed(address, 'password_reset')).rejects.toMatchObject(
      refusedIn(LOCKOUT_SECONDS - 120),
    );
  });

  it('answers a wrong code and an expired code alike', async () => {
    const identity = buildIdentity(database, { settings: PINNED_LOCKOUT });
    const wrong = await requested(identity);
    const expired = await requested(identity);
    const wrongAnswer = await refusalOf(identity.codes.verify(wrong.address, 'signup', WRONG));
    identity.clock.advance(10 * 60);
    const expiredAnswer = await refusalOf(
      identity.codes.verify(expired.address, 'signup', expired.code),
    );
    expect(expiredAnswer).toEqual(wrongAnswer);
    expect(wrongAnswer).toMatchObject({ code: 'CODE_INVALID', details: undefined });
  });

  it('logs the voiding and each refused request by the code’s id and a reason only', async () => {
    const identity = buildIdentity(database, { settings: PINNED_LOCKOUT });
    const { address } = await requested(identity);
    const [row] = await rowsOf(database).codes(address);
    await fail(identity, address, 'signup', 3);
    identity.clock.advance(120);
    await identity.codes.request(address, 'signup').catch(() => undefined);
    expect(identity.warnings).toEqual([
      { purpose: 'signup', codeId: row?.id, reason: 'attempts_exhausted' },
      { purpose: 'signup', codeId: row?.id, reason: 'lockout' },
    ]);
    expect(JSON.stringify(identity.warnings)).not.toContain(address);
  });
});

describe('the daily cap of failed codes shows when its window ends (T203)', () => {
  it('answers the failure that reaches the cap with the window’s end, and refuses a request until then', async () => {
    const identity = capped(4, DAY);
    const { address } = await requested(identity);
    await fail(identity, address, 'signup', 3);
    identity.clock.advance(LOCKOUT_SECONDS);
    await identity.codes.request(address, 'signup');
    await expect(identity.codes.verify(address, 'signup', WRONG)).rejects.toMatchObject(
      invalidIn(DAY - LOCKOUT_SECONDS),
    );
    identity.clock.advance(120);
    await expect(identity.codes.request(address, 'signup')).rejects.toMatchObject(
      refusedIn(DAY - LOCKOUT_SECONDS - 120),
    );
    expect(identity.warnings).toContainEqual(
      expect.objectContaining({ purpose: 'signup', reason: 'daily_cap' }),
    );
  });

  it('answers an address with no code and no account the same', async () => {
    const identity = capped(2, DAY);
    const address = uniqueEmail();
    await fail(identity, address, 'password_reset', 1);
    await expect(identity.codes.verify(address, 'password_reset', WRONG)).rejects.toMatchObject(
      invalidIn(DAY),
    );
    for (const asked of [identity.codes.request, identity.codes.requestUnmailed]) {
      await expect(asked.call(identity.codes, address, 'password_reset')).rejects.toMatchObject(
        refusedIn(DAY),
      );
    }
  });

  it('answers the longer wait when the lockout outlasts the cap’s window', async () => {
    const identity = capped(3, 300);
    const { address } = await requested(identity);
    await fail(identity, address, 'signup', 2);
    await expect(identity.codes.verify(address, 'signup', WRONG)).rejects.toMatchObject(
      invalidIn(LOCKOUT_SECONDS),
    );
    identity.clock.advance(120);
    await expect(identity.codes.request(address, 'signup')).rejects.toMatchObject(
      refusedIn(LOCKOUT_SECONDS - 120),
    );
  });
});

// PR #172 r1 (Saif's half A #2): two requests at the same instant read no code younger than the
// wait and both wrote one. The address's lock in `replace`'s transaction, with the latest code read
// again under it, lets exactly one through: the other is RATE_LIMITED with the seconds left, and
// mails nothing. Five addresses at once, so the race the lock closes is met every run.
describe('two code requests at the same instant pass the wait once (T194; PR #172 r1)', () => {
  it('answers one and refuses the other, one code written and one mail, per address', async () => {
    const identity = buildIdentity(database);
    const addresses = Array.from({ length: 5 }, () => uniqueEmail());
    const results = await Promise.all(
      addresses.map((address) =>
        Promise.allSettled([
          identity.codes.request(address, 'signup'),
          identity.codes.request(address, 'signup'),
        ]),
      ),
    );
    for (const [index, pair] of results.entries()) {
      const address = addresses[index] ?? '';
      expect(pair.filter((result) => result.status === 'fulfilled')).toEqual([
        { status: 'fulfilled', value: { retryAfterSeconds: 120 } },
      ]);
      const refused = pair.find((result) => result.status === 'rejected');
      expect(refused?.reason).toMatchObject(waitIn(120));
      expect(mailsTo(identity, address)).toBe(1);
      await expect(rowsOf(database).codes(address)).resolves.toHaveLength(1);
    }
  });
});
