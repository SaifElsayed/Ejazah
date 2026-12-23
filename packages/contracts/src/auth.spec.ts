// T046: the `auth` schemas of contracts/app-surface.md ("`auth` — sign-in"). The schemas were written
// by T038 (B5) so the phone could code against them first; this spec holds them to the contract, so
// it passed on its first run (note under T046). No input names a user id or a timestamp (R-TIME-6:
// nothing client-supplied is an instant), and none carries an authority field (R-GENDER-4).
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import * as auth from './auth.js';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './password.js';

/** Every `…Input` object schema a module exports, by name. */
function inputsOf(module: Readonly<Record<string, unknown>>): [string, z.ZodObject][] {
  return Object.entries(module).filter(
    (entry): entry is [string, z.ZodObject] =>
      entry[0].endsWith('Input') && entry[1] instanceof z.ZodObject,
  );
}

/** A field name that would carry a user id or an instant from the client. */
const FORBIDDEN_FIELD = /^userId$|At$|^timestamp$|^expires/;

const SIX = '123456';
const EMAIL = 'sara@example.com';

describe('the auth inputs', () => {
  const inputs = inputsOf(auth);

  // R1 T202 (SRS FR-AUTH-6 as amended, DEC-135): the reset's two steps join the seven. 002:T285 (SRS
  // DEC-190): a waiting sign-in's key, and the open device's answer, make eleven.
  it('are the eleven of the contract', () => {
    expect(inputs.map(([name]) => name).sort()).toEqual(
      [
        'answerSignInRequestInput',
        'emailSignInInput',
        'refreshInput',
        'requestPasswordResetInput',
        'requestSignUpCodeInput',
        'resetPasswordInput',
        'setNewPasswordInput',
        'signInAttemptInput',
        'signInWithProviderInput',
        'verifyResetCodeInput',
        'verifySignUpCodeInput',
      ].sort(),
    );
  });

  it('name no user id, no timestamp, no gender and no role', () => {
    for (const [name, schema] of inputs) {
      for (const field of Object.keys(schema.shape)) {
        expect(field, `${name}.${field}`).not.toMatch(FORBIDDEN_FIELD);
        expect(['gender', 'role'], `${name}.${field}`).not.toContain(field);
      }
    }
  });

  it('take a provider sign-in with its server nonce, the Apple code optional', () => {
    const input = { provider: 'apple', identityToken: 't', nonce: 'n' };
    expect(auth.signInWithProviderInput.safeParse(input).success).toBe(true);
    expect(
      auth.signInWithProviderInput.safeParse({ ...input, authorizationCode: 'c' }).success,
    ).toBe(true);
    expect(auth.signInWithProviderInput.safeParse({ ...input, provider: 'facebook' }).success).toBe(
      false,
    );
    expect(auth.signInWithProviderInput.safeParse({ ...input, nonce: '' }).success).toBe(false);
  });

  it('take a code of six digits only', () => {
    expect(auth.verifySignUpCodeInput.safeParse({ email: EMAIL, code: SIX }).success).toBe(true);
    for (const code of ['12345', '1234567', '12345a', ' 12345']) {
      expect(auth.verifySignUpCodeInput.safeParse({ email: EMAIL, code }).success, code).toBe(
        false,
      );
    }
  });

  it('bound the password of a sign-in and of a reset by the one pair of bounds', () => {
    const short = 'a'.repeat(PASSWORD_MIN_LENGTH - 1);
    const long = 'a'.repeat(PASSWORD_MAX_LENGTH + 1);
    expect(auth.emailSignInInput.safeParse({ email: EMAIL, password: short }).success).toBe(false);
    expect(
      auth.resetPasswordInput.safeParse({ email: EMAIL, code: SIX, newPassword: long }).success,
    ).toBe(false);
    expect(
      auth.resetPasswordInput.safeParse({
        email: EMAIL,
        code: SIX,
        newPassword: 'a'.repeat(PASSWORD_MIN_LENGTH),
      }).success,
    ).toBe(true);
  });

  // R1 T202: the reset's code step takes the address and its six digits; the password step takes
  // the permit and the new password, by the one pair of bounds, and no address.
  it('take the reset in two steps: the code, then the permit and the new password', () => {
    expect(auth.verifyResetCodeInput.safeParse({ email: EMAIL, code: SIX }).success).toBe(true);
    expect(auth.verifyResetCodeInput.safeParse({ email: EMAIL, code: '12345' }).success).toBe(
      false,
    );
    const sound = 'a'.repeat(PASSWORD_MIN_LENGTH);
    expect(
      auth.setNewPasswordInput.safeParse({ resetToken: 't', newPassword: sound }).data,
    ).toEqual({ resetToken: 't', newPassword: sound });
    expect(
      auth.setNewPasswordInput.safeParse({ resetToken: 't', newPassword: sound.slice(1) }).success,
    ).toBe(false);
    expect(auth.setNewPasswordInput.safeParse({ resetToken: '', newPassword: sound }).success).toBe(
      false,
    );
  });

  it('refuse an address that is not one', () => {
    expect(auth.requestSignUpCodeInput.safeParse({ email: 'not-an-address' }).success).toBe(false);
  });

  // T137: the sign-up code request may carry the password, so a breached one is told at the first
  // step; its bounds are onboarding's, the one pair.
  it('take the sign-up password optionally, by the one pair of bounds', () => {
    const at = (password?: string) =>
      auth.requestSignUpCodeInput.safeParse(
        password === undefined ? { email: EMAIL } : { email: EMAIL, password },
      );
    expect(at().success).toBe(true);
    expect(at('a'.repeat(PASSWORD_MIN_LENGTH)).success).toBe(true);
    expect(at('a'.repeat(PASSWORD_MIN_LENGTH)).data).toEqual({
      email: EMAIL,
      password: 'a'.repeat(PASSWORD_MIN_LENGTH),
    });
    expect(at('a'.repeat(PASSWORD_MIN_LENGTH - 1)).success).toBe(false);
    expect(at('a'.repeat(PASSWORD_MAX_LENGTH + 1)).success).toBe(false);
  });
});

describe('the auth outputs', () => {
  it('land on one of the four landings', () => {
    expect(auth.landing.options).toEqual([
      'student_home',
      'teacher_application',
      'teacher_home',
      'restricted',
    ]);
  });

  it('answer a provider sign-in with a session or an onboarding token and its prefill', () => {
    const session = { accessToken: 'a', refreshToken: 'r', landing: 'student_home' };
    expect(
      auth.signInWithProviderOutput.safeParse({ outcome: 'session', ...session }).success,
    ).toBe(true);
    expect(
      auth.signInWithProviderOutput.safeParse({
        outcome: 'onboarding',
        onboardingToken: 'o',
        prefill: { emailVerified: false },
      }).success,
    ).toBe(true);
    expect(
      auth.signInWithProviderOutput.safeParse({ outcome: 'onboarding', onboardingToken: 'o' })
        .success,
    ).toBe(false);
  });

  it('answer the reset code with a permit alone (R1 T202)', () => {
    expect(auth.verifyResetCodeOutput.safeParse({ resetToken: 'p' }).data).toEqual({
      resetToken: 'p',
    });
    expect(auth.verifyResetCodeOutput.safeParse({ resetToken: '' }).success).toBe(false);
  });

  it('answer the nonce with its expiry as an instant', () => {
    expect(
      auth.providerNonceOutput.safeParse({ nonce: 'n', expiresAt: '2026-10-20T08:10:00Z' }).success,
    ).toBe(true);
    expect(auth.providerNonceOutput.safeParse({ nonce: 'n', expiresAt: 'soon' }).success).toBe(
      false,
    );
  });
});

// T194 (SRS FR-AUTH-1, FR-AUTH-6, §3.14): a code request answers the wait before the next one.
describe('the code request output (T194)', () => {
  it('carries the whole seconds before the next code', () => {
    expect(auth.oneTimeCodeRequestOutput.parse({ retryAfterSeconds: 120 })).toEqual({
      retryAfterSeconds: 120,
    });
  });

  it('refuses no wait, a wait below one second and a fraction', () => {
    for (const value of [{}, { retryAfterSeconds: 0 }, { retryAfterSeconds: 1.5 }]) {
      expect(auth.oneTimeCodeRequestOutput.safeParse(value).success, JSON.stringify(value)).toBe(
        false,
      );
    }
  });
});

// 002:T285 (SRS DEC-190; FR-135 as amended): a sign-in that waits for the account's open device.
describe('a sign-in waiting for the open device (002:T285)', () => {
  const attempt = 'a'.repeat(64);

  it('carries the phone’s own key, 32 bytes in hexadecimal, which an older build leaves out', () => {
    const password = 'correct horse battery';
    expect(auth.emailSignInInput.parse({ email: EMAIL, password, attempt })).toMatchObject({
      attempt,
    });
    expect(auth.emailSignInInput.parse({ email: EMAIL, password })).not.toHaveProperty('attempt');
    const provider = { provider: 'google', identityToken: 't', nonce: 'n' };
    expect(auth.signInWithProviderInput.parse({ ...provider, attempt })).toMatchObject({ attempt });
    for (const broken of ['', 'a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'g'.repeat(64)]) {
      expect(auth.signInAttemptInput.safeParse({ attempt: broken }).success).toBe(false);
      expect(auth.signInWithProviderInput.safeParse({ ...provider, attempt: broken }).success).toBe(
        false,
      );
    }
  });

  it('answers that it waits, its session, or why there is none', () => {
    for (const answer of [
      { outcome: 'waiting', secondsLeft: 45 },
      { outcome: 'session', accessToken: 'a', refreshToken: 'r', landing: 'teacher_home' },
      { outcome: 'refused', reason: 'declined' },
      { outcome: 'refused', reason: 'declined', retryAfterSeconds: 120 },
      { outcome: 'refused', reason: 'unanswered' },
      { outcome: 'refused', reason: 'in_lesson' },
      { outcome: 'refused', reason: 'ended' },
    ]) {
      expect(auth.signInWaitOutput.parse(answer)).toEqual(answer);
    }
    expect(auth.signInWaitOutput.safeParse({ outcome: 'refused', reason: 'other' }).success).toBe(
      false,
    );
  });

  it('asks the open device with the time left, and nothing of the other phone', () => {
    const request = {
      requestId: '0199d0a0-0000-7000-8000-0000000285b1',
      secondsLeft: 45,
    };
    expect(auth.pendingSignInRequestOutput.parse({ request: { ...request, attempt } })).toEqual({
      request,
    });
    expect(auth.pendingSignInRequestOutput.parse({ request: null })).toEqual({ request: null });
    expect(
      auth.answerSignInRequestInput.parse({ requestId: request.requestId, allow: false }),
    ).toEqual({ requestId: request.requestId, allow: false });
    expect(auth.answerSignInRequestInput.safeParse({ requestId: request.requestId }).success).toBe(
      false,
    );
  });
});
