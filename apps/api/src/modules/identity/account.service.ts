// T049: the signed-in person's own account (FR-131, FR-132, FR-137; app-surface.md "`account`").
//
// `me` answers the caller's own account and nothing of another person: the fields
// contracts/app-surface.md names, the photo as a signed link that lapses after
// `document_link_ttl_seconds` (never the storage key), and for a teacher the application and payout
// standing of the identity module's own `teacher_profiles` row. Before the application exists the
// teacher reads as `not_started`, verification `pending`, payout unset. No count over another
// module's table is taken: the credentials badge reads `teacher.credentials.list` (T049's text).
//
// The time zone is the device's until the person chooses one by hand (FR-AUTH-10): `setTimezone`
// stamps `timezone_overridden_at`, and `reportDeviceTimezone`, called on every launch, writes only
// while that is null. Both check the zone against the time package first, as onboarding does.
//
// R1 T205 (SRS DEC-135, DEC-143; FR-AUTH-11, FR-AUTH-12 as amended): `me` answers `pending`, what
// stops the person before anything else: the Terms' version in force (`terms_version`) while no
// acceptance of it exists, a restricted account's too. `acceptTerms` takes the version the person
// read, refuses one that is not in force (`termsVersion`, `not_current`, as onboarding does), and
// records the version and the instant once; a second acceptance of the same version writes nothing.
// R1 T205 as amended (the owner's Q1 (a) of 2026-12-13; SRS FR-AUTH-11, DEC-143): nothing is locked;
// `termsToAccept` carries `effectiveOn`, the instant the version takes effect (`terms-notice.ts`), and
// «أوافق» is `acceptTerms`.
// R1 T206 (SRS DEC-136): `pending` also carries a confirmed deletion waiting for its erasure, with
// the instant the sweep may erase the account from (`account_deletion_grace_days` after the request,
// read only then).
// R2 T210 (the owner's Q1 (أ) of 2026-12-13; Saif's PR #172 follow-up 8): `me` also answers
// `signInMethods`, every way the caller's own account signs in, in link order; `signInMethod` is
// unchanged, for older builds and the deletion's re-check.
import { assertTimeZone, calendarDateOf, TimeError } from '@ijazah/time';
import { z } from 'zod';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { StoragePort } from '../../platform/ports/storage/storage.port.js';
import { DOCUMENT_LINK_TTL_SETTING, TERMS_VERSION_SETTING } from '../../platform/settings/keys.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { Database } from '../../platform/db/prisma.repository.js';
import type { SignInMethod } from './identity.repository.js';
import { DELETION_GRACE_SETTING, erasesAtOf } from './pending-deletion.repository.js';
import { landingFor } from './session.service.js';
import { termsEffectiveOn } from './terms-notice.js';
import { type OwnAccountRow, recordTermsAcceptance, UsersRepository } from './users.repository.js';

export interface AccountDependencies {
  readonly database: Pick<Database, 'user' | 'termsAcceptance'>;
  readonly settings: SettingsReader;
  readonly storage: Pick<StoragePort, 'remove' | 'temporaryLink'>;
  readonly log: Pick<Logger, 'warn'>;
  readonly now?: () => Date;
}

/** `account.me`'s answer (packages/contracts, `meOutput`). */
export interface OwnAccount {
  readonly userId: string;
  readonly role: 'student' | 'teacher';
  readonly displayName: string;
  readonly email: string | null;
  readonly gender: 'male' | 'female';
  readonly dateOfBirth: string;
  readonly preferredLanguage: 'ar' | 'en';
  readonly timezone: string;
  readonly signInMethod: SignInMethod;
  readonly signInMethods: SignInMethod[];
  readonly memberSince: string;
  readonly accountStatus: 'active' | 'suspended' | 'verification_required' | 'banned';
  readonly landing: 'student_home' | 'teacher_application' | 'teacher_home' | 'restricted';
  readonly photoUrl?: string;
  /** R1 T205, T206: what stops the person first; `{}` when nothing does. */
  readonly pending: {
    readonly termsToAccept?: { readonly version: string; readonly effectiveOn: string };
    readonly deletion?: { readonly erasesAt: string };
  };
  readonly teacher?: {
    readonly applicationStatus:
      'not_started' | 'in_review' | 'needs_document' | 'rejected' | 'banned' | 'approved';
    readonly verificationStatus:
      'pending' | 'approved' | 'rejected' | 'suspended' | 'banned' | 'revoked';
    readonly payout: {
      readonly configured: boolean;
      readonly verified: boolean;
      readonly rejectedReason?: string;
    };
  };
}

const unknownZone = () =>
  new DomainError('VALIDATION_FAILED', undefined, {
    details: [{ path: 'timezone', code: 'unknown' }],
  });

function checkedZone(timezone: string): string {
  try {
    return assertTimeZone('timezone', timezone);
  } catch (error: unknown) {
    if (error instanceof TimeError) throw unknownZone();
    throw error;
  }
}

/** How an account signs in: its password, or the provider of its identity (FR-123). */
function signInMethodOf(row: OwnAccountRow): SignInMethod {
  return row.passwordHash === null ? (row.providers[0] ?? 'email') : 'email';
}

/**
 * R2 T210 (the owner's Q1 (أ)): every way the account signs in: the password (`email`) when a hash
 * is stored, then each linked provider once, in the order `readOwn` reads them (link order).
 */
function signInMethodsOf(row: OwnAccountRow): SignInMethod[] {
  return [
    ...new Set<SignInMethod>([
      ...(row.passwordHash === null ? [] : (['email'] as const)),
      ...row.providers,
    ]),
  ];
}

function teacherOf(row: OwnAccountRow): NonNullable<OwnAccount['teacher']> {
  const profile = row.profile;
  return {
    applicationStatus: profile?.applicationStatus ?? 'not_started',
    verificationStatus: profile?.verificationStatus ?? 'pending',
    payout: {
      configured: profile?.payoutConfiguredAt != null,
      verified: profile?.payoutVerifiedAt != null,
      // A rejection the gateway gave no reason for is kept as an empty reason (T077).
      ...(profile?.payoutRejectedReason == null || profile.payoutRejectedReason === ''
        ? {}
        : { rejectedReason: profile.payoutRejectedReason }),
    },
  };
}

export class AccountService {
  readonly #users: UsersRepository;
  readonly #dependencies: AccountDependencies;
  readonly #now: () => Date;

  constructor(dependencies: AccountDependencies) {
    this.#dependencies = dependencies;
    this.#users = new UsersRepository(dependencies.database);
    this.#now = dependencies.now ?? (() => new Date());
  }

  /** The caller's own account (FR-131); refused once the account no longer exists. */
  async me(userId: string): Promise<OwnAccount> {
    const terms = await this.#termsInForce();
    const row = await this.#users.readOwn(userId, terms);
    if (row === null || row.role === undefined || row.dateOfBirth === null) {
      throw new DomainError('UNAUTHENTICATED');
    }
    const photoUrl = await this.#photoUrl(row.photoKey);
    const teacher = row.role === 'teacher' ? teacherOf(row) : undefined;
    return {
      userId: row.id,
      role: row.role,
      displayName: row.displayName ?? '',
      email: row.email,
      gender: row.gender,
      dateOfBirth: calendarDateOf(row.dateOfBirth),
      preferredLanguage: row.preferredLanguage,
      timezone: row.timezone,
      signInMethod: signInMethodOf(row),
      signInMethods: signInMethodsOf(row),
      memberSince: row.createdAt.toISOString(),
      accountStatus: row.accountStatus,
      landing: landingFor({
        role: row.role,
        accountStatus: row.accountStatus,
        ...(teacher === undefined ? {} : { teacher }),
      }),
      ...(photoUrl === undefined ? {} : { photoUrl }),
      pending: {
        ...(row.acceptedTerms
          ? {}
          : {
              termsToAccept: {
                version: terms,
                effectiveOn: await termsEffectiveOn(this.#dependencies.settings),
              },
            }),
        ...(row.deletionRequestedAt === null
          ? {}
          : { deletion: { erasesAt: await this.#erasesAt(row.deletionRequestedAt) } }),
      },
      ...(teacher === undefined ? {} : { teacher }),
    };
  }

  /** R1 T205: records the acceptance of the version in force; refused for any other version. */
  async acceptTerms(userId: string, termsVersion: string): Promise<void> {
    if (termsVersion !== (await this.#termsInForce())) {
      throw new DomainError('VALIDATION_FAILED', undefined, {
        details: [{ path: 'termsVersion', code: 'not_current' }],
      });
    }
    await recordTermsAcceptance(this.#dependencies.database, {
      userId,
      termsVersion,
      acceptedAt: this.#now(),
    });
  }

  /** The display name; nothing changes when none is given. */
  async updateProfile(userId: string, input: { readonly displayName?: string | undefined }) {
    if (input.displayName === undefined) return;
    await this.#users.setDisplayName(userId, input.displayName);
  }

  /**
   * 002:T263 (SRS DEC-172): the caller's photo taken off the account, then its file removed, as a
   * replaced photo's is; nothing changes when none is set. A file storage does not remove is named by
   * its owner alone, never its key (R-SEC-2).
   */
  async removePhoto(userId: string): Promise<void> {
    const removed = await this.#users.replacePhotoKey(userId, null);
    if (removed === null) return;
    await this.#dependencies.storage.remove(removed).catch((error: unknown) => {
      this.#dependencies.log.warn(
        { userId, reason: error instanceof Error ? error.name : 'unknown' },
        'A removed photo could not be removed from storage',
      );
    });
  }

  /** The account's language, switched without sign-out (FR-131, FR-LOC-3). */
  async setLanguage(userId: string, language: 'ar' | 'en'): Promise<void> {
    await this.#users.setLanguage(userId, language);
  }

  /** The zone chosen by hand; kept from now on (FR-AUTH-10). */
  async setTimezone(userId: string, timezone: string): Promise<void> {
    await this.#users.overrideTimezone(userId, checkedZone(timezone), this.#now());
  }

  /** The device's zone, reported on launch; ignored once a zone was chosen by hand. */
  async reportDeviceTimezone(userId: string, timezone: string): Promise<void> {
    await this.#users.reportDeviceTimezone(userId, checkedZone(timezone));
  }

  /** R1 T206: when a pending deletion may be erased. */
  async #erasesAt(requestedAt: Date): Promise<string> {
    const days = await this.#dependencies.settings.read(DELETION_GRACE_SETTING, z.int().positive());
    return erasesAtOf(requestedAt, days);
  }

  #termsInForce(): Promise<string> {
    return this.#dependencies.settings.read(TERMS_VERSION_SETTING, z.string().min(1));
  }

  async #photoUrl(photoKey: string | null): Promise<string | undefined> {
    if (photoKey === null) return undefined;
    const seconds = await this.#dependencies.settings.read(
      DOCUMENT_LINK_TTL_SETTING,
      z.int().positive(),
    );
    return this.#dependencies.storage.temporaryLink(photoKey, seconds);
  }
}
