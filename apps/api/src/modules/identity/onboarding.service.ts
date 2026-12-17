// T047: the first sign-in (FR-124 to FR-127, research R-102).
//
// THE TOKEN. A proven identity rides to the device in `v1.<payload>.<HMAC-SHA256>`, the key derived
// from ENCRYPTION_KEY under `ijazah:onboarding-token:v1`, the payload base64url JSON: a random
// `jti`, the expiry (`onboarding_token_ttl_minutes`), and the identity: a provider and its subject
// with the email it reported and whether it is verified, or a verified email. For Apple the
// provider's refresh token rides inside as a column-cipher blob bound to the `jti` (ciphertext the
// device cannot read), written to `auth_identities` by the completing transaction. Nothing of the
// person is stored on the server until the account is.
//
// COMPLETE. A token whose `jti` is already claimed is refused before anything else, so a used token
// says so rather than what its answers would meet. The answers are checked next (the current terms
// version, an IANA zone the time package
// knows, a password exactly for an email identity and not breached, an email and its code exactly
// when the identity has no verified one, an address no account holds, and neither the address nor
// the provider identity one a banned person's deleted account left: T097, FR-155,
// ACCOUNT_RESTRICTED with no detail, so a token minted before that deletion is refused too), so a
// refusal there leaves the token good for another try. Then the `jti` is claimed in Redis until the token's expiry, and
// the person, the identity or the password hash, the one role, the terms acceptance and the session
// are written in one transaction. A transaction that fails releases the claim, so the person can try
// again with the same token; one that commits keeps it, so a second presentation is refused.
//
// R3 T189 (FR-AUTH-4 as amended by DEC-109; ERD changelog row 81): among the answers, a person
// under 18 today in the zone they gave (`isMinorOn`) needs `guardianAgreed`, else VALIDATION_FAILED
// on that path, logged once by the request's log with its reason only; the tick's time is written on
// the Terms' acceptance (`guardian_agreed_at`, equal to `accepted_at`), NULL for an adult.
//
// R1 T204 (SRS DEC-135; FR-AUTH-4, DEC-04, RISK-01 as amended): thirteen and over. A date of birth
// after `latestBirthDateOn` (`@ijazah/time`, the picker's last date, 13 years back) today in the
// zone given is refused VALIDATION_FAILED on `dateOfBirth`, before the guardian's tick is read,
// and logged once with its reason only. No setting: the store's age band.
//
// R1 T202 (SRS FR-AUTH-6 as amended, DEC-135; the owner's «ب» of 2026-12-13): the reset's permit
// is a token of this kind, under this key and for this lifetime, whose payload adds `purpose`,
// `password_reset`, and carries the address the right code was sent for as an email identity.
// `complete` refuses a token that carries a purpose, and `readResetPermit` reads only one that
// carries the reset's, so neither passes as the other. Its `jti` is claimed by `email-auth`.
//
// R1 T207 (SRS DEC-138; FR-AUTH-1 as amended; the owner's Q2 and Q3 (a) of 2026-12-13): no answer
// names a sign-in method. The email step of an identity with no verified address asks, for an
// address in use, through `requestUnmailed`, so its answer, waits, row and work are any address's
// (T194), and the address is mailed once, after the request and never awaited, that it already has
// an account (`renderAccountExistsMail`, as the email sign-up mails it); nobody holds the code, so
// `complete` answers CODE_INVALID as for any wrong code. `complete` on an address an account holds
// (one that gained it after the code or the provider's sign-in) answers ONBOARDING_TOKEN_INVALID
// with no detail, the phone's «ابدأ من جديد». Each is logged by the account's id and its reason only.
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

import {
  addMinutes,
  assertTimeZone,
  isMinorOn,
  latestBirthDateOn,
  localDateIn,
  TimeError,
} from '@ijazah/time';
import { z } from 'zod';

import { isBreached } from '../../platform/crypto/breached-passwords/index.js';
import {
  type ColumnCipher,
  deriveSubkey,
  ONBOARDING_TOKEN_LABEL,
} from '../../platform/crypto/encryption.js';
import { hashPassword } from '../../platform/crypto/hashing.js';
import { isUniqueViolation } from '../../platform/db/db-errors.js';
import { transactionsOver } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import { generateSecretToken } from '../../platform/guards/identifiers.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { EmailPort } from '../../platform/ports/email/email.port.js';
import type { SingleUseMarks } from '../../platform/redis/single-use-marks.js';
import { TERMS_VERSION_SETTING } from '../../platform/settings/keys.js';
import { BannedIdentifiers } from './banned-identifiers.js';
import { AccountsRepository } from './identity.repository.js';
import { renderAccountExistsMail } from './mail/account-mail.js';
import {
  type CodeTurn,
  normalizeEmail,
  type OneTimeCodes,
  type WarningLog,
} from './one-time-codes.js';
import type {
  IdentityDependencies,
  Landing,
  SessionService,
  SessionTokens,
} from './session.service.js';

export const ONBOARDING_TTL_SETTING = 'onboarding_token_ttl_minutes';

const TOKEN_VERSION = 'v1';
const GRANT_COLUMN = 'auth_identities.provider_refresh_token_encrypted';

const identitySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('provider'),
    provider: z.enum(['google', 'apple']),
    subject: z.string().min(1),
    email: z.string().nullable(),
    emailVerified: z.boolean(),
    displayName: z.string().nullable(),
    grant: z.string().optional(),
  }),
  z.object({ kind: z.literal('email'), email: z.string().min(1) }),
]);

/** R1 T202: what a reset permit is for; an onboarding token carries no purpose. */
const PASSWORD_RESET = 'password_reset';

const payloadSchema = z.object({
  jti: z.string().min(1),
  expiresAt: z.iso.datetime(),
  purpose: z.literal(PASSWORD_RESET).optional(),
  identity: identitySchema,
});

type Payload = z.infer<typeof payloadSchema>;

/** The identity a token carries. */
export type OnboardingIdentity = z.infer<typeof identitySchema>;

/** A proven identity before it becomes a token: the grant still in clear. */
export type ProvenIdentity =
  | (Omit<Extract<OnboardingIdentity, { kind: 'provider' }>, 'grant'> & {
      readonly grant?: string;
    })
  | Extract<OnboardingIdentity, { kind: 'email' }>;

/** R1 T202: a reset permit as `email-auth` reads it: its `jti`, its expiry and the address. */
export interface ResetPermit {
  readonly jti: string;
  readonly expiresAt: Date;
  readonly email: string;
}

/** `onboarding.complete`'s input (packages/contracts, `onboardingCompleteInput`). */
export interface CompleteInput {
  readonly onboardingToken: string;
  readonly role: 'student' | 'teacher';
  readonly displayName: string;
  readonly gender: 'male' | 'female';
  readonly dateOfBirth: string;
  readonly timezone: string;
  readonly termsVersion: string;
  readonly password?: string | undefined;
  readonly email?: string | undefined;
  readonly emailCode?: string | undefined;
  /** R3 T189: a minor's parent or guardian agrees; required for a minor, ignored for an adult. */
  readonly guardianAgreed?: true | undefined;
}

export interface OnboardingDependencies extends IdentityDependencies {
  /** The process's column cipher, reading under the previous key too while a rotation runs (T134). */
  readonly cipher: Pick<ColumnCipher, 'encrypt' | 'decrypt'>;
  readonly marks: SingleUseMarks;
  readonly sessions: Pick<SessionService, 'issue'>;
  readonly codes: Pick<OneTimeCodes, 'request' | 'requestUnmailed' | 'verify'>;
  /** R1 T207: the mail to an address in use that the email step was asked for. */
  readonly email: EmailPort;
  /** R1 T207: an address in use met at the email step, by the account's id; a mail's failure. */
  readonly log: WarningLog & Pick<Logger, 'info'>;
  /** R1 T207: the support address that mail names, when the process has one. */
  readonly supportEmail?: string | undefined;
}

const invalidToken = () => new DomainError('ONBOARDING_TOKEN_INVALID');

/** R1 T207: the reason an address in use is logged by, at the email step and at `complete`. */
const ADDRESS_IN_USE = 'onboarding_address_in_use';

/** 002:T218: the reason a second onboarding of one provider identity is logged by. */
const IDENTITY_IN_USE = 'identity_in_use';

const invalidField = (path: string, code: string) =>
  new DomainError('VALIDATION_FAILED', undefined, { details: [{ path, code }] });

export class OnboardingService {
  readonly #accounts: AccountsRepository;
  readonly #banned: BannedIdentifiers;
  readonly #transactions;
  readonly #dependencies: OnboardingDependencies;
  readonly #key: Buffer;
  readonly #cipher: Pick<ColumnCipher, 'encrypt' | 'decrypt'>;
  readonly #now: () => Date;

  constructor(dependencies: OnboardingDependencies) {
    this.#dependencies = dependencies;
    this.#accounts = new AccountsRepository(dependencies.database);
    this.#banned = new BannedIdentifiers(dependencies);
    this.#transactions = transactionsOver(dependencies.database);
    this.#key = deriveSubkey(dependencies.encryptionKey, ONBOARDING_TOKEN_LABEL);
    // The process's cipher, as every encrypted value is read (T134). The token's HMAC is under the
    // current key alone, so a token minted before a rotation still fails its signature first, and
    // costs the person one more sign-in (R-102; review of B9, finding 1).
    this.#cipher = dependencies.cipher;
    this.#now = dependencies.now ?? (() => new Date());
  }

  /** The token a proven identity rides in until `complete`. */
  async mint(identity: ProvenIdentity): Promise<string> {
    const jti = generateSecretToken();
    const carried: OnboardingIdentity =
      identity.kind === 'provider' && identity.grant !== undefined
        ? {
            ...identity,
            grant: this.#cipher.encrypt(identity.grant, GRANT_COLUMN, jti).toString('base64url'),
          }
        : identity;
    return this.#sign({ jti, expiresAt: await this.#expiry(), identity: carried });
  }

  /** R1 T202: the reset's permit for `email`, whose right code was just spent. */
  async mintResetPermit(email: string): Promise<string> {
    return this.#sign({
      jti: generateSecretToken(),
      expiresAt: await this.#expiry(),
      purpose: PASSWORD_RESET,
      identity: { kind: 'email', email },
    });
  }

  /** R1 T202: a reset permit's contents, or null for any other token or one that is not good. */
  readResetPermit(token: string): ResetPermit | null {
    const opened = this.#open(token);
    if (opened?.purpose !== PASSWORD_RESET || opened.identity.kind !== 'email') return null;
    return { jti: opened.jti, expiresAt: opened.expiresAt, email: opened.identity.email };
  }

  /**
   * Sends a code to `email` for an identity whose provider gave no verified email (FR-122); the
   * same answer for every address (R1 T207: an address in use is mailed that it has an account).
   */
  async requestEmailCode(onboardingToken: string, email: string): Promise<CodeTurn> {
    const { identity } = this.#read(onboardingToken);
    if (verifiedEmailOf(identity) !== null) throw invalidField('onboardingToken', 'email_verified');
    const address = normalizeEmail(email);
    const { codes } = this.#dependencies;
    const owner = await this.#accounts.findByEmail(address);
    if (owner === null) return codes.request(address, 'signup');
    const turn = await codes.requestUnmailed(address, 'signup');
    this.#dependencies.log.info(
      { userId: owner.userId, reason: ADDRESS_IN_USE },
      'An onboarding email step on an address in use went on without a code',
    );
    this.#mailAccountExists(address);
    return turn;
  }

  /** Writes the account and its first session in one transaction (FR-125). */
  async complete(
    input: CompleteInput,
    preferredLanguage: 'ar' | 'en' = 'ar',
    log?: Pick<Logger, 'info'>,
  ): Promise<SessionTokens & { readonly landing: Landing }> {
    const { jti, expiresAt, identity } = this.#read(input.onboardingToken);
    if (await this.#dependencies.marks.has('onboarding', jti)) throw invalidToken();
    const terms = await this.#dependencies.settings.read(TERMS_VERSION_SETTING, z.string().min(1));
    if (input.termsVersion !== terms) throw invalidField('termsVersion', 'not_current');
    try {
      assertTimeZone('timezone', input.timezone);
    } catch (error: unknown) {
      if (error instanceof TimeError) throw invalidField('timezone', 'unknown');
      throw error;
    }
    const acceptedAt = this.#now();
    const today = localDateIn(acceptedAt, input.timezone);
    this.#refuseUnderMinimumAge(input.dateOfBirth, today, log);
    const guardianAgreedAt = this.#guardianAgreedAt(input, today, acceptedAt, log);
    const passwordHash = await this.#passwordHash(identity, input.password);
    const email = await this.#email(identity, input);
    await this.#banned.refuse({
      email,
      ...(identity.kind === 'provider'
        ? { identity: { provider: identity.provider, subject: identity.subject } }
        : {}),
    });
    const owner = await this.#accounts.findByEmail(email);
    if (owner !== null) {
      log?.info({ userId: owner.userId, reason: ADDRESS_IN_USE }, 'An onboarding was refused');
      throw markRefusalLogged(invalidToken());
    }
    const grant =
      identity.kind === 'provider' && identity.grant !== undefined
        ? this.#cipher.decrypt(Buffer.from(identity.grant, 'base64url'), GRANT_COLUMN, jti)
        : null;

    if (!(await this.#dependencies.marks.place('onboarding', jti, expiresAt))) {
      throw invalidToken();
    }
    try {
      return await this.#transactions.run(async (tx) => {
        // 002:T154: v4 and not the table's own v7, deliberately. The id must exist before the row,
        // which the grant's encryption is bound to, and nothing reads an identity's age in it.
        const identityId = randomUUID();
        const userId = await this.#accounts.create(tx, {
          email,
          passwordHash,
          displayName: input.displayName,
          gender: input.gender,
          dateOfBirth: input.dateOfBirth,
          timezone: input.timezone,
          preferredLanguage,
          role: input.role,
          termsVersion: input.termsVersion,
          acceptedAt,
          guardianAgreedAt,
          ...(identity.kind === 'provider'
            ? {
                identity: {
                  id: identityId,
                  provider: identity.provider,
                  subject: identity.subject,
                  grantEncrypted:
                    grant === null ? null : this.#cipher.encrypt(grant, GRANT_COLUMN, identityId),
                },
              }
            : {}),
        });
        const tokens = await this.#dependencies.sessions.issue(userId, tx);
        return {
          ...tokens,
          landing: input.role === 'student' ? 'student_home' : 'teacher_application',
        } as const;
      });
    } catch (error: unknown) {
      await this.#dependencies.marks.take('onboarding', jti);
      // 002:T218: the identity gained its account after this token was issued; the phone's sign-in
      // opens it, as it does for an address in use.
      if (isUniqueViolation(error, 'auth_identities_provider_provider_subject_key')) {
        log?.info({ reason: IDENTITY_IN_USE }, 'An onboarding was refused');
        throw markRefusalLogged(invalidToken());
      }
      throw error;
    }
  }

  /** R1 T207: the account's mail, never awaited: a failure is logged, never answered. */
  #mailAccountExists(address: string): void {
    const { email, log, supportEmail } = this.#dependencies;
    const mail = { to: address, ...renderAccountExistsMail(supportEmail) };
    void email.deliver(mail).catch((error: unknown) => {
      log.warn(
        { err: error instanceof Error ? error.name : 'unknown', kind: 'account_exists' },
        'An account mail could not be delivered',
      );
    });
  }

  /**
   * R3 T189 (FR-AUTH-4 as amended by DEC-109): a person under 18 today in their own zone signs up
   * with the guardian's tick, whose time is the Terms' acceptance's; an adult's is NULL, a tick sent
   * or not. A minor without it is refused, logged once with its reason only.
   */
  #guardianAgreedAt(
    input: CompleteInput,
    today: string,
    acceptedAt: Date,
    log: Pick<Logger, 'info'> | undefined,
  ): Date | null {
    if (!isMinorOn(input.dateOfBirth, today)) return null;
    if (input.guardianAgreed === true) return acceptedAt;
    log?.info({ reason: 'guardian_agreement_missing' }, 'An onboarding was refused');
    throw markRefusalLogged(invalidField('guardianAgreed', 'required'));
  }

  /** R1 T204: a date of birth after today's last admitted one is refused, logged once. */
  #refuseUnderMinimumAge(
    dateOfBirth: string,
    today: string,
    log: Pick<Logger, 'info'> | undefined,
  ): void {
    if (dateOfBirth <= latestBirthDateOn(today)) return;
    log?.info({ reason: 'under_minimum_age' }, 'An onboarding was refused');
    throw markRefusalLogged(invalidField('dateOfBirth', 'under_minimum_age'));
  }

  async #passwordHash(identity: OnboardingIdentity, password: string | undefined) {
    if (identity.kind !== 'email') {
      if (password !== undefined) throw invalidField('password', 'not_allowed');
      return null;
    }
    if (password === undefined) throw invalidField('password', 'required');
    if (isBreached(password)) throw new DomainError('PASSWORD_WEAK');
    return hashPassword(password);
  }

  async #email(identity: OnboardingIdentity, input: CompleteInput): Promise<string> {
    const verified = verifiedEmailOf(identity);
    if (verified !== null) {
      if (input.email !== undefined || input.emailCode !== undefined) {
        throw invalidField('email', 'not_allowed');
      }
      return verified;
    }
    if (input.email === undefined || input.emailCode === undefined) {
      throw invalidField('email', 'required');
    }
    const email = normalizeEmail(input.email);
    await this.#dependencies.codes.verify(email, 'signup', input.emailCode);
    return email;
  }

  /** An onboarding token's contents; ONBOARDING_TOKEN_INVALID for anything else (R1 T202: a permit). */
  #read(token: string): {
    readonly jti: string;
    readonly expiresAt: Date;
    readonly identity: OnboardingIdentity;
  } {
    const opened = this.#open(token);
    if (opened === null || opened.purpose !== undefined) throw invalidToken();
    return { jti: opened.jti, expiresAt: opened.expiresAt, identity: opened.identity };
  }

  /** When a token minted now lapses: `onboarding_token_ttl_minutes` from now. */
  async #expiry(): Promise<string> {
    const minutes = await this.#dependencies.settings.read(
      ONBOARDING_TTL_SETTING,
      z.int().positive(),
    );
    return addMinutes(this.#now(), minutes);
  }

  #sign(contents: Payload): string {
    const payload = Buffer.from(JSON.stringify(contents)).toString('base64url');
    const body = `${TOKEN_VERSION}.${payload}`;
    return `${body}.${this.#mac(body)}`;
  }

  /** A token's payload when it is signed under this key, well formed and not lapsed; else null. */
  #open(token: string): (Omit<Payload, 'expiresAt'> & { readonly expiresAt: Date }) | null {
    const [version, payload, mac, ...rest] = token.split('.');
    if (
      version !== TOKEN_VERSION ||
      payload === undefined ||
      mac === undefined ||
      rest.length > 0
    ) {
      return null;
    }
    const expected = Buffer.from(this.#mac(`${version}.${payload}`));
    const given = Buffer.from(mac);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    let parsed: Payload;
    try {
      parsed = payloadSchema.parse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
    } catch {
      return null;
    }
    const expiresAt = new Date(parsed.expiresAt);
    if (expiresAt <= this.#now()) return null;
    return { ...parsed, expiresAt };
  }

  #mac(body: string): string {
    return createHmac('sha256', this.#key).update(body).digest('base64url');
  }
}

/** The verified email an identity carries, or null (FR-121: an unverified one is absent). */
function verifiedEmailOf(identity: OnboardingIdentity): string | null {
  if (identity.kind === 'email') return identity.email;
  return identity.emailVerified && identity.email !== null ? identity.email : null;
}
