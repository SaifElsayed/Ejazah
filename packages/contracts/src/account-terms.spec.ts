// R1 T205 (SRS DEC-135, DEC-143; FR-AUTH-11, FR-AUTH-12 as amended): accepting the updated Terms.
// `account.me` carries what the person must do before anything else, `pending`, beside the
// standing: the Terms' version in force while it is not accepted. Each state is its own optional
// field, so T206's pending deletion is added beside it without changing its type. The acceptance
// names the version the person read, and nothing else: no instant (R-TIME-6), no user id.
import { describe, expect, it } from 'vitest';

import { acceptTermsInput, meOutput } from './account.js';

const me = {
  userId: '0199d0a0-0000-7000-8000-000000000001',
  role: 'student',
  displayName: 'سارة',
  email: 'sara@example.com',
  gender: 'female',
  dateOfBirth: '1990-04-12',
  preferredLanguage: 'ar',
  timezone: 'Africa/Cairo',
  signInMethod: 'email',
  memberSince: '2026-10-20T08:00:00.000Z',
  accountStatus: 'active',
  landing: 'student_home',
} as const;

describe('account.me’s pending states (R1 T205)', () => {
  it('carries the Terms’ version to accept', () => {
    const parsed = meOutput.parse({ ...me, pending: { termsToAccept: { version: '2026-12' } } });
    expect(parsed.pending).toEqual({ termsToAccept: { version: '2026-12' } });
  });

  // R1 T205 as amended (SRS FR-AUTH-11, DEC-143): the version to accept carries when it takes effect,
  // an instant the phone shows in the person's zone; an older server's answer without it still reads.
  it('carries when the version to accept takes effect, an instant', () => {
    const pending = {
      termsToAccept: { version: '2026-12', effectiveOn: '2026-12-27T09:30:00.000Z' },
    };
    expect(meOutput.parse({ ...me, pending }).pending).toEqual(pending);
  });

  it('refuses an effective day that is not an instant', () => {
    const pending = { termsToAccept: { version: '2026-12', effectiveOn: '2026-12-27' } };
    expect(meOutput.safeParse({ ...me, pending }).success).toBe(false);
  });

  it('reads nothing pending as an empty object, and an answer without it as before', () => {
    expect(meOutput.parse({ ...me, pending: {} }).pending).toEqual({});
    expect(meOutput.parse(me)).toEqual(me);
  });
});

describe('account.acceptTerms’ input (R1 T205)', () => {
  it('takes the version the person read', () => {
    expect(acceptTermsInput.parse({ termsVersion: '2026-12' })).toEqual({
      termsVersion: '2026-12',
    });
  });

  it('refuses no version and an empty one, and names nothing beside it', () => {
    expect(acceptTermsInput.safeParse({}).success).toBe(false);
    expect(acceptTermsInput.safeParse({ termsVersion: '' }).success).toBe(false);
    expect(Object.keys(acceptTermsInput.shape)).toEqual(['termsVersion']);
  });
});
