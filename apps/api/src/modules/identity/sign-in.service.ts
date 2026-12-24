// T047: provider sign-in (FR-120 to FR-123, research R-102, R-103).
//
// THE NONCE. `providerNonce` mints 32 random bytes and marks them single-use in Redis until
// `provider_nonce_ttl_minutes` from now. `signInWithProvider` takes the mark before the token is
// read, so a nonce the server never minted, one that lapsed, and one already presented are refused
// alike, and a captured token with its nonce replays nothing: the mark is gone even when the token
// is then refused.
//
// THE TOKEN is verified by the sign-in port (signature, issuer, audience, expiry and the nonce,
// R-103). Its email is read only when the provider marks it verified (FR-121). A refusal of the
// nonce or the token is UNAUTHENTICATED, one answer.
//
// THE OUTCOME. An identity already linked to a live account signs in: a session and its landing. A
// new identity whose verified email belongs to an account is R1 T207's (below). Any other new
// identity gets an onboarding token with the
// prefill; for Apple the authorization code is exchanged at once and the refresh token rides inside
// the token, encrypted (TN3194, ADR 0015 D3). Nothing is written before onboarding completes. A new
// identity whose subject, or whose verified email, a banned person's deleted account left (T097,
// FR-155) is refused after the token and before Apple's exchange: ACCOUNT_RESTRICTED, no detail, no
// token.
//
// AN ADDRESS IN USE (R1 T207; SRS DEC-138, FR-AUTH-13 as amended; ADR 0012 D3 as amended). No answer
// names how an address signs in. A Google identity whose verified email belongs to a password account
// is linked to it and signs in: one transaction locks the account's row, reads it again under the
// lock (live, the same address, a password still set; 003:T005's rules), adds the identity with
// `ON CONFLICT DO NOTHING` on `(provider, provider_subject)`, and issues the session. The row this
// link wrote is mailed to the account after the commit, never awaited (F1, the owner's «أ: يتبعت
// إيميل» of 2026-12-13), and logged by its ids. Two sign-ins of one new identity link it once, the
// second finding the row and signing in unmailed; an account deleted while the link waited is not
// linked. Apple never links, and an address of a provider account or of an account the lock found
// changed answers the wrong password's SIGN_IN_FAILED, logged by the account's id. An unverified
// address is never read (above), so it links nothing and goes to onboarding as any new identity.
// 002:T254 (SRS DEC-168): only a mailbox Google runs is linked, Gmail and Workspace; an address
// elsewhere it verified once, whose holder may have changed, answers SIGN_IN_FAILED like the others,
// and its account signs in by its password. An identity already linked goes on signing in.
//
// 002:T285 (SRS DEC-190): while one device at a time is on, a proven identity's sign-in is issued only
// once the account's open device allowed it (`SignInRequestsService.admit`), asked before the link's
// transaction too: a sign-in that waits links nothing.
import { addMinutes } from '@ijazah/time';
import { z } from 'zod';

import { transactionsOver } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { generateSecretToken } from '../../platform/guards/identifiers.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { EmailPort, Mail } from '../../platform/ports/email/email.port.js';
import {
  IdentityTokenError,
  type ProviderIdentity,
  type SignInPort,
} from '../../platform/ports/sign-in/sign-in.port.js';
import type { SingleUseMarks } from '../../platform/redis/single-use-marks.js';
import { BannedIdentifiers } from './banned-identifiers.js';
import { type AccountByEmail, AccountsRepository } from './identity.repository.js';
import { renderGoogleLinkedMail } from './mail/account-mail.js';
import type { OnboardingService } from './onboarding.service.js';
import { normalizeEmail, type WarningLog } from './one-time-codes.js';
import type { IdentityDependencies, Landing, SessionService } from './session.service.js';
import type { SignInRequestsService } from './sign-in-requests.service.js';
import { lockAccount } from './standing.repository.js';

export const PROVIDER_NONCE_TTL_SETTING = 'provider_nonce_ttl_minutes';

export interface SignInDependencies extends IdentityDependencies {
  readonly marks: SingleUseMarks;
  readonly signIn: SignInPort;
  readonly onboarding: Pick<OnboardingService, 'mint'>;
  readonly sessions: Pick<SessionService, 'issue' | 'landing'>;
  /** T285: the open device, asked before a session is issued. */
  readonly signInRequests: Pick<SignInRequestsService, 'admit'>;
  /** R1 T207: the link's mail (F1). */
  readonly email: EmailPort;
  /** R1 T207: the link and the refusal of an address in use, by ids; a mail's failure. */
  readonly log: WarningLog & Pick<Logger, 'info'>;
  /** R1 T207: the support address the link's mail names, when the process has one. */
  readonly supportEmail?: string | undefined;
}

type SessionOutcome = Extract<ProviderSignInOutcome, { readonly outcome: 'session' }>;

/** `auth.signInWithProvider`'s input (packages/contracts, `signInWithProviderInput`). */
export interface ProviderSignIn {
  readonly provider: 'google' | 'apple';
  readonly identityToken: string;
  readonly nonce: string;
  readonly authorizationCode?: string | undefined;
  /** T285: the phone's own key for this sign-in, while the open device is asked. */
  readonly attempt?: string | undefined;
}

/** `auth.signInWithProvider`'s answer. */
export type ProviderSignInOutcome =
  | {
      readonly outcome: 'session';
      readonly accessToken: string;
      readonly refreshToken: string;
      readonly landing: Landing;
    }
  | {
      readonly outcome: 'onboarding';
      readonly onboardingToken: string;
      readonly prefill: {
        readonly displayName?: string;
        readonly email?: string;
        readonly emailVerified: boolean;
      };
    };

const refused = (cause?: unknown) =>
  new DomainError('UNAUTHENTICATED', undefined, cause === undefined ? {} : { cause });

/** R1 T207: an address in use answers as a wrong password does, naming no method. */
const signInFailed = () => new DomainError('SIGN_IN_FAILED');

export class SignInService {
  readonly #accounts: AccountsRepository;
  readonly #banned: BannedIdentifiers;
  readonly #dependencies: SignInDependencies;
  readonly #now: () => Date;
  readonly #transactions;

  constructor(dependencies: SignInDependencies) {
    this.#dependencies = dependencies;
    this.#accounts = new AccountsRepository(dependencies.database);
    this.#transactions = transactionsOver(dependencies.database);
    this.#banned = new BannedIdentifiers(dependencies);
    this.#now = dependencies.now ?? (() => new Date());
  }

  /** A fresh nonce for the next provider sign-in, single-use until it lapses. */
  async providerNonce(): Promise<{ readonly nonce: string; readonly expiresAt: string }> {
    const minutes = await this.#dependencies.settings.read(
      PROVIDER_NONCE_TTL_SETTING,
      z.int().positive(),
    );
    const nonce = generateSecretToken();
    const expiresAt = addMinutes(this.#now(), minutes);
    await this.#dependencies.marks.place('provider-nonce', nonce, new Date(expiresAt));
    return { nonce, expiresAt };
  }

  async signInWithProvider(input: ProviderSignIn): Promise<ProviderSignInOutcome> {
    if (!(await this.#takeNonce(input.nonce))) throw refused();
    const proven = await this.#verify(input);

    const userId = await this.#accounts.findUserIdByIdentity(proven.provider, proven.subject);
    if (userId !== null) {
      await this.#dependencies.signInRequests.admit(userId, input.attempt);
      const tokens = await this.#dependencies.sessions.issue(userId);
      return {
        outcome: 'session',
        ...tokens,
        landing: await this.#dependencies.sessions.landing(userId),
      };
    }

    const email =
      proven.emailVerified && proven.email !== null ? normalizeEmail(proven.email) : null;
    await this.#banned.refuse({
      email,
      identity: { provider: proven.provider, subject: proven.subject },
    });
    if (email !== null) {
      const owner = await this.#accounts.findByEmail(email);
      if (owner !== null) return this.#signInOver(owner, proven, email, input.attempt);
    }
    const grant =
      proven.provider === 'apple' && input.authorizationCode !== undefined
        ? (
            await this.#dependencies.signIn.exchangeAuthorization({
              provider: 'apple',
              code: input.authorizationCode,
            })
          ).refreshToken
        : undefined;
    const onboardingToken = await this.#dependencies.onboarding.mint({
      kind: 'provider',
      provider: proven.provider,
      subject: proven.subject,
      email,
      emailVerified: email !== null,
      displayName: proven.displayName,
      ...(grant === undefined ? {} : { grant }),
    });
    return {
      outcome: 'onboarding',
      onboardingToken,
      prefill: {
        emailVerified: email !== null,
        ...(email === null ? {} : { email }),
        ...(proven.displayName === null ? {} : { displayName: proven.displayName }),
      },
    };
  }

  /** R1 T207: a Google identity linked to the password account of its address; else refused. */
  async #signInOver(
    owner: AccountByEmail,
    proven: ProviderIdentity,
    email: string,
    attempt: string | undefined,
  ): Promise<SessionOutcome> {
    const { log, sessions, signInRequests } = this.#dependencies;
    if (proven.provider !== 'google' || !proven.emailAuthoritative || owner.passwordHash === null) {
      throw this.#addressInUse(owner.userId);
    }
    await signInRequests.admit(owner.userId, attempt);
    const linked = await this.#transactions.run(async (tx) => {
      await lockAccount(tx, owner.userId);
      const target = await this.#accounts.readLinkTarget(tx, owner.userId);
      if (target?.email == null || target.passwordHash === null) return null;
      if (normalizeEmail(target.email) !== email) return null;
      const identity = await this.#accounts.addIdentity(tx, {
        userId: owner.userId,
        provider: 'google',
        subject: proven.subject,
      });
      if (identity.userId !== owner.userId) return null;
      const tokens = await sessions.issue(owner.userId, tx);
      const landing = await sessions.landing(owner.userId, tx);
      return { identity, session: { outcome: 'session', ...tokens, landing } as const };
    });
    if (linked === null) throw this.#addressInUse(owner.userId);
    if (linked.identity.added) {
      log.info(
        { userId: owner.userId, identityId: linked.identity.id, reason: 'google_linked' },
        'A Google identity was linked to a password account',
      );
      this.#mail({ to: email, ...renderGoogleLinkedMail(this.#dependencies.supportEmail) });
    }
    return linked.session;
  }

  /** R1 T207: the refusal of an address in use, logged by the account's id only. */
  #addressInUse(userId: string): DomainError {
    this.#dependencies.log.info(
      { userId, reason: 'address_in_use' },
      'A provider sign-in on an address in use was refused',
    );
    return signInFailed();
  }

  /** The link's mail, after the commit and never awaited: a failure is logged, never answered. */
  #mail(mail: Mail): void {
    void this.#dependencies.email.deliver(mail).catch((error: unknown) => {
      this.#dependencies.log.warn(
        { err: error instanceof Error ? error.name : 'unknown', kind: 'google_linked' },
        'An account mail could not be delivered',
      );
    });
  }

  async #takeNonce(nonce: string): Promise<boolean> {
    try {
      return await this.#dependencies.marks.take('provider-nonce', nonce);
    } catch (error: unknown) {
      // A nonce of a shape no mark can have (empty, or carrying the key separator) was never minted.
      if (error instanceof TypeError) return false;
      throw error;
    }
  }

  async #verify(input: ProviderSignIn): Promise<ProviderIdentity> {
    try {
      return await this.#dependencies.signIn.verifyIdentityToken({
        provider: input.provider,
        token: input.identityToken,
        nonce: input.nonce,
      });
    } catch (error: unknown) {
      if (error instanceof IdentityTokenError) throw refused(error);
      throw error;
    }
  }
}
