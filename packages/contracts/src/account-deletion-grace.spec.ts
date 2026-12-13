// R1 T206 (SRS DEC-136; FR-AUTH-14, FR-AUTH-15 as amended): the deletion's grace on the phone's
// contract. `account.me`'s `pending` carries the pending deletion beside the Terms', with the instant
// the sweep may erase the account from; nothing else of it (no request instant, no reason).
import { describe, expect, it } from 'vitest';

import { meOutput } from './account.js';
import { idempotentProcedures } from './idempotent-procedures.js';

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

describe('account.me’s pending deletion (R1 T206)', () => {
  it('carries the instant the account may be erased from', () => {
    const parsed = meOutput.parse({
      ...me,
      pending: { deletion: { erasesAt: '2027-01-12T08:00:00.000Z' } },
    });
    expect(parsed.pending).toEqual({ deletion: { erasesAt: '2027-01-12T08:00:00.000Z' } });
  });

  it('carries it beside the Terms to accept', () => {
    const pending = {
      termsToAccept: { version: '2026-12' },
      deletion: { erasesAt: '2027-01-12T08:00:00.000Z' },
    };
    expect(meOutput.parse({ ...me, pending }).pending).toEqual(pending);
  });

  it('refuses an instant that is not one, and keeps nothing beside it', () => {
    expect(meOutput.safeParse({ ...me, pending: { deletion: { erasesAt: 'soon' } } }).success).toBe(
      false,
    );
    const parsed = meOutput.parse({
      ...me,
      pending: { deletion: { erasesAt: '2027-01-12T08:00:00.000Z', requestedAt: 'x' } },
    });
    expect(parsed.pending).toEqual({ deletion: { erasesAt: '2027-01-12T08:00:00.000Z' } });
  });
});

describe('the administrator’s cancel is keyed (R1 T206)', () => {
  it('names users.cancelDeletion among the keyed procedures', () => {
    expect(idempotentProcedures).toContain('users.cancelDeletion');
  });
});
