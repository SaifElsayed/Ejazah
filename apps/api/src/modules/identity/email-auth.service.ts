// T047: the email account (FR-120, FR-128, FR-129, research R-104, R-105).
//
// SIGN-UP. Every well-formed address gets the same answer, whether it is in use or not. A password
// sent with the request is checked against the breached list first (T137): a weak one answers
// PASSWORD_WEAK and sends no code, for every address alike, and is kept nowhere;
// `onboarding.complete` checks it again. An address in use (R1 T207; SRS DEC-138, FR-AUTH-1 as
// amended) asks through `requestUnmailed`, so its waits, its row and its work are any address's
// (T194), and instead of the code it is mailed once, after the request and never awaited, that it
// already has an account; nothing is created. Its code step answers CODE_INVALID as any wrong code,
// since nobody holds the code, and a right code for an address that gained an account meanwhile
// answers the same, with no token and naming no method. Both are logged by the account's id. A
// verified code yields an onboarding token for the address. An address a banned
// person's deleted account left (T097, FR-155) is refused after the code, ACCOUNT_RESTRICTED with no
// detail and no token; the code request answers it as any other (R-104).
//
// SIGN-IN. The password is verified after the throttle the router applies (FR-135). An unknown
// address and a provider account verify against a decoy hash, so every branch does one Argon2id
// verification and answers SIGN_IN_FAILED with one message (R-107's timing rule). 002:T285 (SRS
// DEC-190): while one device at a time is on, a right password over an open device asks it first
// (`SignInRequestsService.admit`); a reset, which proves the mailbox and ends every session, does not.
//
// RESET. The request answers every address with the same answer and the same hashing work: a code
// for an email account, and for an unknown or a provider address a code nobody receives (T194, so
// its waits are an account's); the mail leaves after the commit, never awaited (`one-time-codes.ts`). The reset checks the new password first (length
// is the schema's, the breached list the service's: PASSWORD_WEAK), so a weak choice spends no
// code; then it consumes the code, sets the hash, revokes every other session (`password_reset`)
// and signs in, in one transaction (FR-129).
//
// THE RESET IN TWO STEPS (R1 T202; SRS FR-AUTH-6 as amended, DEC-135; the owner's «ب» of
// 2026-12-13). `verifyResetCode` spends a right code, with T203's answers for a wrong or an expired
// one, and answers a permit, the onboarding token's kind under its key and for its lifetime
// (`onboarding.service.ts`), bound to the reset and naming the address the code was sent for. It
// reads no account, so every address gets the same answer after the same work: an address with no
// password account holds a code nobody receives (T194), and its permit, were it ever earned, sets
// nothing. `setNewPassword` follows onboarding's claim: a permit already claimed is refused first,
// the new password is checked next (a breached one leaves the permit good), then the `jti` is
// claimed in Redis until the permit lapses and the reset's one transaction runs; a transaction that
// fails releases the claim, so the same permit can try again, and a claim that fails releases
// nothing. A permit that is not good, is claimed, or names no password account is CODE_INVALID, as
// the one-call reset answers a code with no account behind it. `resetPassword` stays for old builds.
import { isBreached } from '../../platform/crypto/breached-passwords/index.js';
import { hashPassword, type Verification, verifyPassword } from '../../platform/crypto/hashing.js';
import { transactionsOver } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { generateSecretToken } from '../../platform/guards/identifiers.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { EmailPort } from '../../platform/ports/email/email.port.js';
import type { SingleUseMarks } from '../../platform/redis/single-use-marks.js';
import { BannedIdentifiers } from './banned-identifiers.js';
import { AccountsRepository } from './identity.repository.js';
import { renderAccountExistsMail } from './mail/account-mail.js';
import type { OnboardingService } from './onboarding.service.js';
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
import type { SignInRequestsService } from './sign-in-requests.service.js';

/** How a password is hashed and compared: the Argon2id of `hashing.ts`. */
export interface PasswordHashing {
  hash(password: string): Promise<string>;
  verify(password: string, stored: string): Promise<Verification>;
}

export interface EmailAuthDependencies extends IdentityDependencies {
  readonly codes: Pick<OneTimeCodes, 'request' | 'requestUnmailed' | 'verify'>;
  readonly onboarding: Pick<OnboardingService, 'mint' | 'mintResetPermit' | 'readResetPermit'>;
  /** R1 T202: where a reset permit's `jti` is claimed, as onboarding claims its token's. */
  readonly marks: SingleUseMarks;
  readonly sessions: Pick<SessionService, 'issue' | 'landing' | 'revokeAll'>;
  /** T285: the open device, asked before a session is issued. */
  readonly signInRequests: Pick<SignInRequestsService, 'admit'>;
  readonly passwords?: PasswordHashing;
  /** R1 T207: the mail to an address in use that a sign-up was asked for. */
  readonly email: EmailPort;
  /** R1 T207: an address in use met at the sign-up, by the account's id; a mail's failure. */
  readonly log: WarningLog & Pick<Logger, 'info'>;
  /** R1 T207: the support address that mail names, when the process has one. */
  readonly supportEmail?: string | undefined;
}

type SignedIn = SessionTokens & { readonly landing: Landing };

const signInFailed = () => new DomainError('SIGN_IN_FAILED');
const codeInvalid = () => new DomainError('CODE_INVALID');

export class EmailAuthService {
  readonly #accounts: AccountsRepository;
  readonly #banned: BannedIdentifiers;
  readonly #transactions;
  readonly #dependencies: EmailAuthDependencies;
  readonly #passwords: PasswordHashing;
  /** The hash an unknown address is verified against, made once. */
  readonly #decoy: Promise<string>;

  constructor(dependencies: EmailAuthDependencies) {
    this.#dependencies = dependencies;
    this.#accounts = new AccountsRepository(dependencies.database);
    this.#banned = new BannedIdentifiers(dependencies);
    this.#transactions = transactionsOver(dependencies.database);
    this.#passwords = dependencies.passwords ?? { hash: hashPassword, verify: verifyPassword };
    this.#decoy = this.#passwords.hash(generateSecretToken());
  }

  /** Sends a sign-up code to any well-formed address; the same answer for every one (T194: the wait). */
  async requestSignUpCode(email: string, password?: string): Promise<CodeTurn> {
    if (password !== undefined && isBreached(password)) throw new DomainError('PASSWORD_WEAK');
    const address = normalizeEmail(email);
    const { codes } = this.#dependencies;
    const owner = await this.#accounts.findByEmail(address);
    if (owner === null) return codes.request(address, 'signup');
    // R1 T207: the same waits and work, and the account's mail instead of a code.
    const turn = await codes.requestUnmailed(address, 'signup');
    this.#addressInUse(owner.userId);
    this.#mailAccountExists(address);
    return turn;
  }

  /** An onboarding token for a verified address; an address in use answers as a wrong code. */
  async verifySignUpCode(
    email: string,
    code: string,
  ): Promise<{ readonly onboardingToken: string }> {
    const address = normalizeEmail(email);
    await this.#dependencies.codes.verify(address, 'signup', code);
    await this.#banned.refuse({ email: address });
    const owner = await this.#accounts.findByEmail(address);
    if (owner !== null) {
      this.#addressInUse(owner.userId);
      throw codeInvalid();
    }
    return {
      onboardingToken: await this.#dependencies.onboarding.mint({ kind: 'email', email: address }),
    };
  }

  /**
   * Signs in an email account; SIGN_IN_FAILED, after the same work, for anything else. `attempt` is
   * the phone's own key for this sign-in, while the open device is asked (T285).
   */
  async signIn(email: string, password: string, attempt?: string): Promise<SignedIn> {
    const owner = await this.#accounts.findByEmail(normalizeEmail(email));
    const stored = owner?.passwordHash ?? (await this.#decoy);
    const { valid } = await this.#passwords.verify(password, stored);
    if (!valid || owner === null || owner.passwordHash === null) throw signInFailed();
    await this.#dependencies.signInRequests.admit(owner.userId, attempt);
    const tokens = await this.#dependencies.sessions.issue(owner.userId);
    return { ...tokens, landing: await this.#dependencies.sessions.landing(owner.userId) };
  }

  /**
   * Mails a reset code to an email account; the same answer, work and waits for every address
   * (T194): any other address gets a code nobody receives.
   */
  async requestPasswordReset(email: string): Promise<CodeTurn> {
    const address = normalizeEmail(email);
    const owner = await this.#accounts.findByEmail(address);
    const { codes } = this.#dependencies;
    return owner === null || owner.passwordHash === null
      ? codes.requestUnmailed(address, 'password_reset')
      : codes.request(address, 'password_reset');
  }

  /** Sets a new password, signs in and revokes every other session (FR-129). */
  async resetPassword(email: string, code: string, newPassword: string): Promise<SignedIn> {
    if (isBreached(newPassword)) throw new DomainError('PASSWORD_WEAK');
    const address = normalizeEmail(email);
    await this.#dependencies.codes.verify(address, 'password_reset', code);
    const owner = await this.#accounts.findByEmail(address);
    if (owner === null || owner.passwordHash === null) throw codeInvalid();
    return this.#replacePassword(owner.userId, await this.#passwords.hash(newPassword));
  }

  /**
   * R1 T202: spends a right reset code and answers the permit for the password step; the same
   * answer, after the same work, for every address.
   */
  async verifyResetCode(email: string, code: string): Promise<{ readonly resetToken: string }> {
    const address = normalizeEmail(email);
    await this.#dependencies.codes.verify(address, 'password_reset', code);
    return { resetToken: await this.#dependencies.onboarding.mintResetPermit(address) };
  }

  /** R1 T202: sets a new password with a reset permit, once; then as `resetPassword` (FR-129). */
  async setNewPassword(resetToken: string, newPassword: string): Promise<SignedIn> {
    const { onboarding, marks } = this.#dependencies;
    const permit = onboarding.readResetPermit(resetToken);
    if (permit === null || (await marks.has('onboarding', permit.jti))) throw codeInvalid();
    if (isBreached(newPassword)) throw new DomainError('PASSWORD_WEAK');
    const owner = await this.#accounts.findByEmail(permit.email);
    if (owner === null || owner.passwordHash === null) throw codeInvalid();
    const passwordHash = await this.#passwords.hash(newPassword);
    if (!(await marks.place('onboarding', permit.jti, permit.expiresAt))) throw codeInvalid();
    try {
      return await this.#replacePassword(owner.userId, passwordHash);
    } catch (error: unknown) {
      await marks.take('onboarding', permit.jti);
      throw error;
    }
  }

  /** R1 T207: an address in use met at the sign-up, logged by the account's id only. */
  #addressInUse(userId: string): void {
    this.#dependencies.log.info(
      { userId, reason: 'signup_address_in_use' },
      'A sign-up on an address in use went on without a code',
    );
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

  /** The reset's one transaction: the hash set, every other session revoked, a new one issued. */
  #replacePassword(userId: string, passwordHash: string): Promise<SignedIn> {
    const { sessions } = this.#dependencies;
    return this.#transactions.run(async (tx) => {
      await this.#accounts.setPasswordHash(tx, userId, passwordHash);
      await sessions.revokeAll(userId, 'password_reset', { tx });
      const tokens = await sessions.issue(userId, tx);
      return { ...tokens, landing: await sessions.landing(userId, tx) };
    });
  }
}
