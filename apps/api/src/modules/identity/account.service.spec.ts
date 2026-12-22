// T049 — the signed-in person's own account (FR-131, FR-132; app-surface.md "`account`").
//
// `me` answers the caller's own account and nothing of another person: the fields of
// contracts/app-surface.md, the photo as a signed link that lapses, a teacher's application and
// payout standing read from the identity module's own `teacher_profiles` row (no count over another
// module's table: the credentials badge reads `teacher.credentials.list`). The language and the
// display name are the person's to change; the time zone is the device's until the person chooses
// one by hand, and a chosen zone is kept: the device's report on a later launch leaves it
// (FR-AUTH-10; `users.timezone_overridden_at`, owner's decision 2026-10-20).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDatabase } from '../../platform/db/prisma.repository.js';
import {
  buildIdentity,
  createAccount,
  createTeacherProfile,
  type Identity,
  openSpecDatabase,
  rowsOf,
  uniqueSubject,
} from './__fixtures__/identity.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

let identity: Identity;
beforeEach(() => {
  identity = buildIdentity(database);
});

const rows = () => rowsOf(database);

describe('me', () => {
  it("answers a student's own account, field for field, and nothing a teacher has", async () => {
    const { userId, email } = await createAccount(database, { passwordHash: 'x', gender: 'male' });
    const me = await identity.account.me(userId);
    const user = await rows().user(userId);
    expect(me).toEqual({
      userId,
      role: 'student',
      displayName: 'Spec Person',
      email,
      gender: 'male',
      dateOfBirth: '1990-04-12',
      preferredLanguage: 'ar',
      timezone: 'Africa/Cairo',
      signInMethod: 'email',
      signInMethods: ['email'],
      memberSince: user?.createdAt.toISOString(),
      accountStatus: 'active',
      landing: 'student_home',
      // R1 T205: no acceptance in this account's rows, so the version in force is to accept, in
      // effect `terms_notice_days` (14) after it was raised (the fixture's 2026-10-18 06:00 UTC).
      pending: { termsToAccept: { version: '2026-10', effectiveOn: '2026-11-01T06:00:00Z' } },
    });
  });

  it('names the provider an account signs in with', async () => {
    for (const provider of ['google', 'apple'] as const) {
      const { userId } = await createAccount(database, {
        provider: { provider, subject: uniqueSubject() },
      });
      await expect(identity.account.me(userId)).resolves.toMatchObject({
        signInMethod: provider,
      });
    }
  });

  // R2 T210 (the owner's Q1 (أ) of 2026-12-13; Saif's PR #172 follow-up 8): every way the account
  // signs in, the password first when one is stored, then each linked provider once, in link order.
  describe('signInMethods (R2 T210)', () => {
    const google = () => ({ provider: 'google' as const, subject: uniqueSubject() });

    it('answers a password account with a linked Google as email, then google', async () => {
      const { userId } = await createAccount(database, { passwordHash: 'x', provider: google() });
      const me = await identity.account.me(userId);
      expect(me.signInMethods).toEqual(['email', 'google']);
      expect(me.signInMethod).toBe('email');
    });

    it('answers a Google-only account as google alone', async () => {
      const { userId } = await createAccount(database, { provider: google() });
      const me = await identity.account.me(userId);
      expect(me.signInMethods).toEqual(['google']);
      expect(me.signInMethod).toBe('google');
    });

    it('answers a password-only account as email alone', async () => {
      const { userId } = await createAccount(database, { passwordHash: 'x' });
      const me = await identity.account.me(userId);
      expect(me.signInMethods).toEqual(['email']);
      expect(me.signInMethod).toBe('email');
    });

    it('answers each caller its own methods only, a teacher as a student', async () => {
      const linked = await createAccount(database, { passwordHash: 'x', provider: google() });
      const googleOnly = await createAccount(database, { provider: google() });
      const teacher = await createAccount(database, {
        role: 'teacher',
        provider: { provider: 'apple', subject: uniqueSubject() },
      });
      const [first, second, third] = await Promise.all([
        identity.account.me(linked.userId),
        identity.account.me(googleOnly.userId),
        identity.account.me(teacher.userId),
      ]);
      expect(first.signInMethods).toEqual(['email', 'google']);
      expect(second.signInMethods).toEqual(['google']);
      expect(third.signInMethods).toEqual(['apple']);
    });

    it('names the providers in the order they were linked', async () => {
      const { userId } = await createAccount(database, {
        passwordHash: 'x',
        provider: { provider: 'apple', subject: uniqueSubject() },
      });
      await rows().linkIdentity(userId, 'google', uniqueSubject());
      expect((await identity.account.me(userId)).signInMethods).toEqual([
        'email',
        'apple',
        'google',
      ]);
    });

    it('names a provider linked twice once', async () => {
      const { userId } = await createAccount(database, { provider: google() });
      await rows().linkIdentity(userId, 'google', uniqueSubject());
      expect((await identity.account.me(userId)).signInMethods).toEqual(['google']);
    });
  });

  it('answers the photo as a signed link that lapses, never the storage key itself', async () => {
    const { userId } = await createAccount(database);
    await rows().setPhotoKey(userId, `photos/${userId}/a.jpg`);
    const me = await identity.account.me(userId);
    expect(me.photoUrl).toBe(`https://storage.invalid/photos/${userId}/a.jpg?expires=300`);
  });

  it('answers a teacher before the application exists as not started, payout unset', async () => {
    const { userId } = await createAccount(database, { role: 'teacher' });
    await expect(identity.account.me(userId)).resolves.toMatchObject({
      role: 'teacher',
      landing: 'teacher_application',
      teacher: {
        applicationStatus: 'not_started',
        verificationStatus: 'pending',
        payout: { configured: false, verified: false },
      },
    });
  });

  it("answers a teacher's application and payout standing from the profile", async () => {
    const { userId } = await createAccount(database, { role: 'teacher' });
    await createTeacherProfile(database, userId, {
      verificationStatus: 'approved',
      applicationStatus: 'approved',
      payoutConfiguredAt: new Date('2026-10-19T10:00:00Z'),
      payoutRejectedReason: 'The name does not match',
    });
    const me = await identity.account.me(userId);
    expect(me.teacher).toEqual({
      applicationStatus: 'approved',
      verificationStatus: 'approved',
      payout: { configured: true, verified: false, rejectedReason: 'The name does not match' },
    });
    expect(me.landing).toBe('teacher_home');
  });

  it('answers a rejection the gateway gave no reason for with no reason (B15, decision 2)', async () => {
    const { userId } = await createAccount(database, { role: 'teacher' });
    await createTeacherProfile(database, userId, {
      verificationStatus: 'approved',
      applicationStatus: 'approved',
      payoutConfiguredAt: new Date('2026-10-19T10:00:00Z'),
      payoutRejectedReason: '',
    });
    expect((await identity.account.me(userId)).teacher?.payout).toEqual({
      configured: true,
      verified: false,
    });
  });

  it('answers a restricted account, which still reads its own standing (FR-137)', async () => {
    const { userId } = await createAccount(database, { accountStatus: 'suspended' });
    await expect(identity.account.me(userId)).resolves.toMatchObject({
      accountStatus: 'suspended',
      landing: 'restricted',
    });
  });

  it('refuses an account that no longer exists', async () => {
    const { userId } = await createAccount(database);
    await rows().softDelete(userId);
    await expect(identity.account.me(userId)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});

// R1 T205 (SRS DEC-135, DEC-143; FR-AUTH-11, FR-AUTH-12 as amended): when `terms_version` is newer
// than what the person accepted, `me` carries the version to accept in `pending`, and accepting it
// records the version and the instant as onboarding does; then nothing is pending. The spec's
// clock is 2026-10-20 08:00 UTC; the version in force is the seed's 2026-10 unless a spec raises it.
describe('the updated Terms (R1 T205)', () => {
  const RAISED = { settings: { terms_version: '2026-12' } };
  // R1 T205 as amended: the raise's instant (the fixture's) plus `terms_notice_days` (14).
  const EFFECTIVE_ON = '2026-11-01T06:00:00Z';

  // R1 T205 as amended (SRS FR-AUTH-11, DEC-143; the reviewer's refinements (1)): the day the
  // version takes effect is the instant `terms_version` last changed plus `terms_notice_days`.
  it('answers when the version to accept takes effect: its change plus the notice days', async () => {
    identity = buildIdentity(database, {
      settings: { terms_version: '2026-12', terms_notice_days: 7 },
    });
    const { userId } = await createAccount(database);
    expect((await identity.account.me(userId)).pending).toEqual({
      termsToAccept: { version: '2026-12', effectiveOn: '2026-10-25T06:00:00Z' },
    });
  });

  async function accepted(userId: string, termsVersion: string) {
    await rows().acceptTerms(userId, termsVersion);
  }

  it('answers nothing pending once the version in force is accepted', async () => {
    const { userId } = await createAccount(database);
    await accepted(userId, '2026-10');
    await expect(identity.account.me(userId)).resolves.toMatchObject({ pending: {} });
  });

  it('answers the version to accept when only an older one was accepted', async () => {
    identity = buildIdentity(database, RAISED);
    const { userId } = await createAccount(database);
    await accepted(userId, '2026-10');
    expect((await identity.account.me(userId)).pending).toEqual({
      termsToAccept: { version: '2026-12', effectiveOn: EFFECTIVE_ON },
    });
  });

  it('answers it to a suspended account too, beside its standing', async () => {
    identity = buildIdentity(database, RAISED);
    const { userId } = await createAccount(database, { accountStatus: 'suspended' });
    await accepted(userId, '2026-10');
    await expect(identity.account.me(userId)).resolves.toMatchObject({
      landing: 'restricted',
      pending: { termsToAccept: { version: '2026-12', effectiveOn: EFFECTIVE_ON } },
    });
  });

  it('records the version and the instant on accepting, and then nothing is pending', async () => {
    identity = buildIdentity(database, RAISED);
    const { userId } = await createAccount(database);
    await accepted(userId, '2026-10');
    await identity.account.acceptTerms(userId, '2026-12');
    const terms = await rows().terms(userId);
    expect(terms.map((row) => [row.termsVersion, row.guardianAgreedAt]).sort()).toEqual([
      ['2026-10', null],
      ['2026-12', null],
    ]);
    expect(terms.find((row) => row.termsVersion === '2026-12')?.acceptedAt.toISOString()).toBe(
      '2026-10-20T08:00:00.000Z',
    );
    await expect(identity.account.me(userId)).resolves.toMatchObject({ pending: {} });
  });

  it('records one acceptance of a version however often it is sent', async () => {
    identity = buildIdentity(database, RAISED);
    const { userId } = await createAccount(database);
    await identity.account.acceptTerms(userId, '2026-12');
    await identity.account.acceptTerms(userId, '2026-12');
    const terms = await rows().terms(userId);
    expect(terms.map((row) => row.termsVersion)).toEqual(['2026-12']);
  });

  it('refuses a version that is not the one in force, by its field, writing nothing', async () => {
    identity = buildIdentity(database, RAISED);
    const { userId } = await createAccount(database);
    await expect(identity.account.acceptTerms(userId, '2026-10')).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'termsVersion', code: 'not_current' }],
    });
    await expect(rows().terms(userId)).resolves.toEqual([]);
  });
});

describe('updateProfile', () => {
  it('changes the display name, and nothing when none is given', async () => {
    const { userId } = await createAccount(database);
    await identity.account.updateProfile(userId, { displayName: 'Amina' });
    expect((await rows().user(userId))?.displayName).toBe('Amina');
    await identity.account.updateProfile(userId, {});
    expect((await rows().user(userId))?.displayName).toBe('Amina');
  });
});

describe('removePhoto (T263)', () => {
  it('takes the photo off the account and removes its file, and nothing the second time', async () => {
    const { userId } = await createAccount(database);
    const other = await createAccount(database);
    await rows().setPhotoKey(userId, 'photos/a/1.jpg');
    await rows().setPhotoKey(other.userId, 'photos/b/1.jpg');
    await identity.account.removePhoto(userId);
    await identity.account.removePhoto(userId);
    expect((await identity.account.me(userId)).photoUrl).toBeUndefined();
    expect(identity.storage.removed).toEqual(['photos/a/1.jpg']);
    expect((await rows().user(other.userId))?.photoKey).toBe('photos/b/1.jpg');
  });

  it('takes it off the account when storage refuses to remove the file', async () => {
    const { userId } = await createAccount(database);
    await rows().setPhotoKey(userId, 'photos/a/2.jpg');
    identity.storage.fails = true;
    await expect(identity.account.removePhoto(userId)).resolves.toBeUndefined();
    expect((await rows().user(userId))?.photoKey).toBeNull();
  });
});

describe('setLanguage', () => {
  it('stores the language on the account (FR-131)', async () => {
    const { userId } = await createAccount(database);
    await identity.account.setLanguage(userId, 'en');
    expect((await rows().user(userId))?.preferredLanguage).toBe('en');
  });
});

describe('the time zone (FR-AUTH-10)', () => {
  it("follows the device's report while the person has not chosen one", async () => {
    const { userId } = await createAccount(database);
    await identity.account.reportDeviceTimezone(userId, 'Asia/Riyadh');
    const user = await rows().user(userId);
    expect(user?.timezone).toBe('Asia/Riyadh');
    expect(user?.timezoneOverriddenAt).toBeNull();
  });

  it('keeps a zone chosen by hand: a later device report leaves it', async () => {
    const { userId } = await createAccount(database);
    await identity.account.setTimezone(userId, 'Europe/London');
    let user = await rows().user(userId);
    expect(user?.timezone).toBe('Europe/London');
    expect(user?.timezoneOverriddenAt).toEqual(identity.clock.now());
    await identity.account.reportDeviceTimezone(userId, 'Asia/Riyadh');
    user = await rows().user(userId);
    expect(user?.timezone).toBe('Europe/London');
  });

  it('refuses a zone the time package does not know, by its field', async () => {
    const { userId } = await createAccount(database);
    for (const zone of ['Mars/Olympus', '+03:00', 'UTC']) {
      await expect(identity.account.setTimezone(userId, zone)).rejects.toMatchObject({
        code: 'VALIDATION_FAILED',
        details: [{ path: 'timezone', code: 'unknown' }],
      });
      await expect(identity.account.reportDeviceTimezone(userId, zone)).rejects.toMatchObject({
        code: 'VALIDATION_FAILED',
      });
    }
    expect((await rows().user(userId))?.timezone).toBe('Africa/Cairo');
  });
});
