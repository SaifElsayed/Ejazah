// T047: a device's session (research R-101, FR-135, FR-108).
//
// THE ACCESS TOKEN is `v1.<session id>.<expiry>.<HMAC-SHA256>`, the key derived from ENCRYPTION_KEY
// under `ijazah:access-token:v1`, the expiry an instant in canonical UTC (`session_access_ttl_minutes`
// after issue or refresh). It is a pointer, never a claim set: `resolveUserSession` checks the
// signature and the expiry, then reads the row and the account's standing in one query on every
// request (data-model §6), so a revocation or a suspension shows at once. R1 T205 as amended (the
// owner's Q1 (a) of 2026-12-13): a new Terms version locks nothing, so the resolver reads neither
// `terms_version` nor an acceptance (`account.me` says what is to accept).
// R1 T206 (SRS DEC-136; FR-AUTH-14 as amended): the same read gives the pending deletion's instant;
// while it is set the session carries `pendingDeletion` with the instant the sweep may erase the
// account from (`account_deletion_grace_days` after it, read only then), and the kinds admit the
// same list, which holds «إلغاء الحذف».
//
// THE REFRESH TOKEN is 32 random bytes in base64url, stored only as its SHA-256 lookup hash, with
// an absolute lifetime of `session_refresh_ttl_days` from issue that rotation never extends. Each
// refresh rotates it, keeps the retired hash on the row for the grace window, and keeps it for good
// among the session's retired hashes (T094). The last retired token presented within
// `session_refresh_grace_seconds` of the rotation is answered once more, with another rotation
// that retires the token it had been given in the meantime (a device that lost the first answer is
// not signed out). Any other retired token, whichever rotation retired it, revokes the session
// (`reuse_detected`): so a stolen token rotated twice to evict the device's is caught the moment the
// device presents its own (review of B9, observation 9; owner's decision 2026-10-20, the safe
// option, at the price of a device that lost two answers in a row signing in again). A token that
// is no session's, or names a revoked or expired one, is refused with UNAUTHENTICATED and nothing
// else, so a refusal never says why (FR-135).
//
// Sign-out revokes the device's row; `revokeAll` revokes every live row of the person, but the one
// a password reset just issued, for deletion, ban, suspension, a reset and an administrator action.
//
// T284 (SRS DEC-188; FR-135 as amended; the owner, 2026-12-23): ONE DEVICE AT A TIME, while the
// panel's switch `one_device_enabled` is on (off at first, for Google Play's reviewers, who share one
// test account). A sign-in then locks the account (`lockAccount`, so of two at one instant the later
// ends the earlier's), revokes every other live session (`signed_in_elsewhere`) and removes the
// account's push tokens, in the transaction that writes its own; the device signing in registers its
// token again from its home. The device left is refused from its next call on, and its refresh token,
// it alone, is told why: `details` `session` `signed_in_elsewhere`. Its live channel is closed after
// the commit, so it reads that at once; where the caller holds the transaction (a Google identity
// linked at the sign-in, a password reset) the channel ends with its access token, as before. Turning
// the switch on signs nobody out: the rule starts at each account's next sign-in.
//
// T285 (SRS DEC-190): a sign-in over a device whose app is open asks it first
// (`sign-in-requests.service.ts`), and is issued here once it may go in (`issueAfterAsking`).
import { createHmac, timingSafeEqual } from 'node:crypto';

import { sessionEnd } from '@ijazah/contracts';
import { addDays, addMinutes, addSeconds } from '@ijazah/time';
import { z } from 'zod';

import { ACCESS_TOKEN_LABEL, deriveSubkey } from '../../platform/crypto/encryption.js';
import { hashLookupToken } from '../../platform/crypto/hashing.js';
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import { transactionsOver } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { generateSecretToken } from '../../platform/guards/identifiers.js';
import type { LiveBus } from '../../platform/live/live-bus.js';
import { programmeEnabled } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { AccountsRepository, type AccountStanding } from './identity.repository.js';
import type { WarningLog } from './one-time-codes.js';
import { DELETION_GRACE_SETTING, erasesAtOf } from './pending-deletion.repository.js';
import { removePushTokensOf } from './push-tokens.repository.js';
import { lockAccount } from './standing.repository.js';
import { type SessionRevokedReason, UserSessionsRepository } from './user-sessions.repository.js';

export const ACCESS_TTL_SETTING = 'session_access_ttl_minutes';
export const REFRESH_TTL_SETTING = 'session_refresh_ttl_days';
export const REFRESH_GRACE_SETTING = 'session_refresh_grace_seconds';
/** T284 (SRS §3.14, DEC-188): 0 or 1, off by default; one of the panel's top switches. */
export const ONE_DEVICE_SETTING = 'one_device_enabled';

const positiveWhole = z.int().positive();
const ACCESS_VERSION = 'v1';

/** What the identity services share. */
export interface IdentityDependencies {
  readonly database: Database;
  readonly settings: SettingsReader;
  readonly encryptionKey: string;
  readonly now?: () => Date;
}

/** T284: what the sessions add: the live bus, and where a hint that could not be sent is logged. */
export interface SessionDependencies extends IdentityDependencies {
  readonly live?: Pick<LiveBus, 'publish'> | undefined;
  readonly log?: WarningLog | undefined;
}

/** T284: whether one account is held to one device at a time; no lock, as every settings read. */
export async function oneDeviceOn(settings: SettingsReader): Promise<boolean> {
  return (await settings.read(ONE_DEVICE_SETTING, programmeEnabled)) === 1;
}

/** Where the app lands after a sign-in (FR-130, FR-137; `landing` in packages/contracts). */
export type Landing = 'student_home' | 'teacher_application' | 'teacher_home' | 'restricted';

/** What `revokeAll` may be told: a session to keep, a transaction to write in. */
export interface RevokeAllOptions {
  readonly except?: string | undefined;
  readonly tx?: Transaction | undefined;
}

/** A session's two tokens. */
export interface SessionTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
}

/** What a request's session resolves to (data-model §6; `UserSession` in surfaces/context.ts). */
export interface ResolvedUserSession {
  readonly userId: string;
  readonly sessionId: string;
  readonly role: 'student' | 'teacher';
  readonly gender: 'male' | 'female';
  readonly preferredLanguage: 'ar' | 'en';
  readonly accountStatus: 'active' | 'suspended' | 'verification_required' | 'banned';
  /** A teacher's standing once the application exists (R-106); absent before. */
  readonly teacher?: {
    readonly verificationStatus:
      'pending' | 'approved' | 'rejected' | 'suspended' | 'banned' | 'revoked';
    readonly payoutVerified: boolean;
    readonly applicationStatus: 'in_review' | 'needs_document' | 'rejected' | 'banned' | 'approved';
  };
  /** R1 T206: a confirmed deletion waiting for its erasure, from this instant on; absent otherwise. */
  readonly pendingDeletion?: { readonly erasesAt: string };
  /**
   * When the bearer access token expires, as it carries it (T063 of specs/004-sessions, additive):
   * a live stream opened with it ends then (FR-429; research R-324, item 8).
   */
  readonly accessExpiresAt: Date;
}

/**
 * Where an account lands (FR-130, FR-137): a suspended or banned account on the restricted screen;
 * a student home; a teacher home once approved, on the application otherwise.
 */
export function landingFor(
  standing: Pick<AccountStanding, 'role' | 'accountStatus' | 'teacher'>,
): Landing {
  if (standing.accountStatus === 'suspended' || standing.accountStatus === 'banned') {
    return 'restricted';
  }
  if (standing.role === 'student') return 'student_home';
  return standing.teacher?.verificationStatus === 'approved'
    ? 'teacher_home'
    : 'teacher_application';
}

function refused(): DomainError {
  return new DomainError('UNAUTHENTICATED');
}

/** T284: the one refusal that says why, to the device the account was signed in away from. */
function refusedElsewhere(): DomainError {
  return new DomainError('UNAUTHENTICATED', undefined, {
    details: [{ path: 'session', code: sessionEnd.enum.signed_in_elsewhere }],
  });
}

export class SessionService {
  readonly #sessions: UserSessionsRepository;
  readonly #accounts: AccountsRepository;
  readonly #transactions;
  readonly #settings: SettingsReader;
  readonly #key: Buffer;
  readonly #now: () => Date;
  readonly #live: SessionDependencies['live'];
  readonly #log: SessionDependencies['log'];

  constructor(dependencies: SessionDependencies) {
    this.#sessions = new UserSessionsRepository(dependencies.database);
    this.#accounts = new AccountsRepository(dependencies.database);
    this.#transactions = transactionsOver(dependencies.database);
    this.#settings = dependencies.settings;
    this.#key = deriveSubkey(dependencies.encryptionKey, ACCESS_TOKEN_LABEL);
    this.#now = dependencies.now ?? (() => new Date());
    this.#live = dependencies.live;
    this.#log = dependencies.log;
  }

  /**
   * A new session for `userId`, written inside `tx` when one is given; the account's others end first
   * while `one_device_enabled` is on (T284).
   */
  async issue(userId: string, tx?: Transaction): Promise<SessionTokens> {
    const session = await this.#newSession(userId);
    const written =
      tx === undefined ? await this.#transactions.run(session.write) : await session.write(tx);
    if (tx === undefined && written.left > 0) this.#endLiveStreams(userId);
    return this.#tokensOf(written.sessionId, session.refreshToken);
  }

  /**
   * T285: the session a sign-in waited for, once the open device allowed it or did not answer.
   * Under the account's lock it is written only if nothing came in between: the account is still
   * there, no session began beside `liveThen`, those live when it asked, and none of them was ended
   * but by its own sign-out. Null otherwise, with nothing written.
   */
  async issueAfterAsking(
    userId: string,
    liveThen: readonly string[],
  ): Promise<SessionTokens | null> {
    const session = await this.#newSession(userId);
    const written = await this.#transactions.run(async (tx) => {
      await lockAccount(tx, userId);
      if ((await this.#accounts.readStanding(userId, tx)) === null) return null;
      if (!(await this.#sessions.nothingElseSince(tx, userId, liveThen, session.now))) return null;
      return session.write(tx);
    });
    if (written === null) return null;
    if (written.left > 0) this.#endLiveStreams(userId);
    return this.#tokensOf(written.sessionId, session.refreshToken);
  }

  /** T285: the ids of `userId`'s live sessions. */
  liveOf(userId: string): Promise<readonly string[]> {
    return this.#sessions.liveOf(userId, this.#now());
  }

  /** A session still to be written: `write` answers its id and how many others it ended (T284). */
  async #newSession(userId: string): Promise<{
    readonly now: Date;
    readonly refreshToken: string;
    readonly write: (
      tx: Transaction,
    ) => Promise<{ readonly sessionId: string; readonly left: number }>;
  }> {
    const days = await this.#settings.read(REFRESH_TTL_SETTING, positiveWhole);
    const oneDevice = await oneDeviceOn(this.#settings);
    const now = this.#now();
    const refreshToken = generateSecretToken();
    const row = {
      userId,
      refreshTokenHash: hashLookupToken(refreshToken),
      issuedAt: now,
      expiresAt: new Date(addDays(now, days)),
    };
    return {
      now,
      refreshToken,
      write: async (tx) => {
        const left = oneDevice ? await this.#leaveOthers(tx, userId, now) : 0;
        return { sessionId: await this.#sessions.insert(tx, row), left };
      },
    };
  }

  async #tokensOf(sessionId: string, refreshToken: string): Promise<SessionTokens> {
    return { accessToken: await this.#accessToken(sessionId), refreshToken };
  }

  /** T284: ends every live session of `userId` and removes its push tokens; how many ended. */
  async #leaveOthers(tx: Transaction, userId: string, at: Date): Promise<number> {
    await lockAccount(tx, userId);
    const left = await this.#sessions.revokeAll(tx, userId, 'signed_in_elsewhere', { at });
    await removePushTokensOf(tx, userId);
    return left;
  }

  /**
   * T284: the devices left are told by `account` on their live channel, after the commit; the session
   * just written has opened none yet. A publish that fails loses a hint only, never retried.
   */
  #endLiveStreams(userId: string): void {
    try {
      this.#live?.publish({ to: [userId], event: { type: 'account' } });
    } catch (error: unknown) {
      this.#log?.warn(
        { eventType: 'account', errorName: error instanceof Error ? error.name : 'unknown' },
        'A live event could not be published; it is not retried',
      );
    }
  }

  /** Where `userId` lands now, read inside `tx` when one is given. */
  async landing(userId: string, tx?: Pick<Transaction, 'user'>): Promise<Landing> {
    const standing = await this.#accounts.readStanding(userId, tx);
    if (standing === null) throw new Error('A session was issued for a person with no role.');
    return landingFor(standing);
  }

  /**
   * Rotates the refresh token (research R-101); UNAUTHENTICATED for anything it refuses, and why only
   * to the current token of a session a sign-in on another device ended (T284).
   */
  async refresh(refreshToken: string): Promise<SessionTokens> {
    const now = this.#now();
    const presented = hashLookupToken(refreshToken);
    const current = await this.#sessions.findByRefreshHash(presented);
    if (current !== null) return this.#rotate(current.id, presented, now);
    const last = await this.#sessions.findByPreviousHash(presented);
    if (last !== null && last.revokedAt === null && now < last.expiresAt) {
      const grace = await this.#settings.read(REFRESH_GRACE_SETTING, positiveWhole);
      if (last.refreshedAt !== null && now < new Date(addSeconds(last.refreshedAt, grace))) {
        // Answered once: the token handed out meanwhile is retired in its place, so this one is no
        // longer the last retired, and a further presentation of it revokes the session.
        return this.#rotate(last.id, last.refreshTokenHash, now);
      }
    }
    const reused = await this.#sessions.findSessionByRetiredHash(presented);
    if (reused !== null) await this.#sessions.revoke(reused, 'reuse_detected', now);
    throw refused();
  }

  async #rotate(id: string, from: string, now: Date): Promise<SessionTokens> {
    const refreshToken = generateSecretToken();
    const to = hashLookupToken(refreshToken);
    const rotated = await this.#transactions.run((tx) =>
      this.#sessions.rotate(tx, id, from, { to, at: now }),
    );
    if (!rotated) {
      const ended = await this.#sessions.revokedReasonOf(id);
      throw ended === 'signed_in_elsewhere' ? refusedElsewhere() : refused();
    }
    return { accessToken: await this.#accessToken(id), refreshToken };
  }

  /** Revokes one device's session (`sign_out`). */
  async signOut(sessionId: string): Promise<void> {
    await this.#sessions.revoke(sessionId, 'sign_out', this.#now());
  }

  /** Revokes every live session of `userId` but `except`, inside `tx` when given; how many. */
  revokeAll(
    userId: string,
    reason: SessionRevokedReason,
    options: RevokeAllOptions = {},
  ): Promise<number> {
    return this.#sessions.revokeAll(options.tx, userId, reason, {
      at: this.#now(),
      except: options.except,
    });
  }

  /** The session a bearer points at, or null; never a throw for a token it does not accept. */
  async resolveUserSession(bearer: string): Promise<ResolvedUserSession | null> {
    const [version, sessionId, expiry, mac, ...rest] = bearer.split('.');
    if (
      version !== ACCESS_VERSION ||
      sessionId === undefined ||
      expiry === undefined ||
      mac === undefined ||
      rest.length > 0 ||
      !this.#signed(`${version}.${sessionId}.${expiry}`, mac)
    ) {
      return null;
    }
    const now = this.#now();
    const expiresAt = new Date(expiry);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt <= now) return null;
    const row = await this.#sessions.readLive(sessionId, now);
    if (row === null || row.role === null) return null;
    const teacher =
      row.role === 'teacher' && row.teacher !== null && row.teacher.applicationStatus !== null
        ? {
            verificationStatus: row.teacher.verificationStatus,
            payoutVerified: row.teacher.payoutVerifiedAt !== null,
            applicationStatus: row.teacher.applicationStatus,
          }
        : undefined;
    return {
      userId: row.userId,
      sessionId: row.id,
      role: row.role,
      gender: row.gender,
      preferredLanguage: row.preferredLanguage,
      accountStatus: row.accountStatus,
      ...(teacher === undefined ? {} : { teacher }),
      ...(row.deletionRequestedAt === null
        ? {}
        : { pendingDeletion: await this.#pendingDeletion(row.deletionRequestedAt) }),
      accessExpiresAt: expiresAt,
    };
  }

  /** R1 T206: the pending deletion as the session carries it. */
  async #pendingDeletion(requestedAt: Date): Promise<{ readonly erasesAt: string }> {
    const days = await this.#settings.read(DELETION_GRACE_SETTING, positiveWhole);
    return { erasesAt: erasesAtOf(requestedAt, days) };
  }

  async #accessToken(sessionId: string): Promise<string> {
    const minutes = await this.#settings.read(ACCESS_TTL_SETTING, positiveWhole);
    const body = `${ACCESS_VERSION}.${sessionId}.${addMinutes(this.#now(), minutes)}`;
    return `${body}.${this.#mac(body)}`;
  }

  #mac(body: string): string {
    return createHmac('sha256', this.#key).update(body).digest('base64url');
  }

  #signed(body: string, mac: string): boolean {
    const expected = Buffer.from(this.#mac(body));
    const given = Buffer.from(mac);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }
}
