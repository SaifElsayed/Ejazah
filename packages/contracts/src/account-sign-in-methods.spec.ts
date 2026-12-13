// R2 T210 (the owner's Q1 (أ) of 2026-12-13; Saif's PR #172 follow-up 8): `account.me` names every
// way the account signs in, `signInMethods`: the password (`email`) when one is stored, then each
// linked provider once, in link order. Additive: optional, so an older server's answer without it
// still reads, and `signInMethod` stays as it was for older builds and the deletion's re-check.
import { describe, expect, it } from 'vitest';

import { meOutput } from './account.js';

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

describe('account.me’s sign-in methods (R2 T210)', () => {
  it('carries every method, in the order sent', () => {
    const parsed = meOutput.parse({ ...me, signInMethods: ['email', 'google'] });
    expect(parsed.signInMethods).toEqual(['email', 'google']);
    expect(parsed.signInMethod).toBe('email');
  });

  it('refuses a method the contract does not name', () => {
    expect(meOutput.safeParse({ ...me, signInMethods: ['email', 'phone'] }).success).toBe(false);
  });

  it('reads an older server’s answer without the list as before', () => {
    expect(meOutput.parse(me)).toEqual(me);
  });
});
