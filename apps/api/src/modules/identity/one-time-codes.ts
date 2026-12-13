// T047: one-time codes by email (research R-104), shared by the email account (sign-up, reset) and
// by onboarding (an identity without a verified email, FR-122).
//
// SENDING. A six-digit code is drawn by `node:crypto`, hashed with the peppered Argon2id of Phase 0
// and written with its expiry (`otp_code_ttl_minutes`); a new code replaces the unconsumed ones of
// its destination and purpose. The mail carrying it is dispatched after the row's transaction has
// committed, outside it and without being awaited by the request: a detached promise whose failure
// is logged, never answered, so a slow or failing provider neither delays nor fails the request and
// its timing says nothing. The log line names neither the address nor the code (R-SEC-2).
//
// THE DECOY. A branch that sends nothing (an unknown address asking for a reset) hashes a fresh
// code all the same, so every branch does the same Argon2id work (the oracle PR #74's review found).
//
// VERIFYING. Wrong, expired, spent and over-the-cap codes are one refusal, CODE_INVALID, with one
// message. Each attempt is counted before the hash is compared, and only below `otp_max_attempts`,
// so the cap holds under concurrent guesses; the code is consumed by the one call that matches.
// Every verification compares one Argon2id hash, a decoy where no usable code exists (none sent,
// lapsed, spent, over the cap), so a wrong code takes the same work whether the address has an
// account or not, and the save step of a reset is no oracle either (review of B9, M1).
//
// THE FAILED CODES' CAP (R1a, 002:T173; SRS §3.14, DEC-100). Every CODE_INVALID, whatever made the
// code fail, counts once under `rate_limit_failed_one_time_code`, its subject the purpose and the
// normalised address, in the limiter's fixed window that the first failure opens. Before a code is
// written, the count is read, never added to: at the setting's limit the request does the decoy's
// work and writes and mails nothing, so its answer is every address's (R-104). A right code resets
// nothing. The failure that fills the cap writes the window's one record, the purpose and the
// subject's digest only, so the refusals it starts write none.
//
// THE WAIT BETWEEN CODES (R1, 002:T194; SRS §3.14 «Wait between one-time codes», FR-AUTH-1,
// FR-AUTH-6, NFR-SEC-10). `request` refuses a new code before `otp_resend_wait_seconds` has passed
// since the last code of the address and purpose, measured from its `created_at` on the issuing
// clock: RATE_LIMITED with `retryAfterSeconds` (T062's detail), nothing written or mailed, one
// warning by the code's id and the reason. An accepted request answers the wait, so the phone counts
// it down. An address with no account asks through `requestUnmailed`: the same waits, row and
// hash, no mail, so nothing tells it apart (R-104). Two requests at the same instant may both pass;
// the per-address limits the router counts atomically bound that. `send` and `decoy` stay as they
// were for the web deletion until T206 moves it to these two (the follow-up under T194).
//
// THE WAIT AFTER THE ATTEMPTS, AND THE CAP'S END (R1, 002:T203; SRS DEC-135, FR-AUTH-1, FR-AUTH-6,
// NFR-SEC-10 as amended). `otp_max_attempts` wrong attempts void a code; the attempt that reaches
// it dates the lockout (`updated_at`), and no new code is issued for `otp_lockout_minutes` after it.
// Once T173's cap is reached, `request` no longer answers as if it sent: it is refused, with the
// window's end. One wait is answered, the longest of the resend wait, the lockout and the cap, as
// `retryAfterSeconds`: on RATE_LIMITED for a request, and on CODE_INVALID for an attempt while the
// lockout or the cap holds; an attempt with attempts left carries none, so a wrong and an expired
// code read alike. The voiding attempt and every refused request write one warning, the code's id
// and the reason. `send` keeps T173's silent cap for the web deletion (the follow-up under T194).
import { generateOneTimeCode } from '../../platform/guards/identifiers.js';
import { OtpHasher, type Verification } from '../../platform/crypto/hashing.js';
import type { Database } from '../../platform/db/prisma.repository.js';
import { transactionsOver } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type {
  RateLimiter,
  RateLimitKey,
  RateLimitSubject,
} from '../../platform/guards/rate-limit.guard.js';
import type { EmailPort } from '../../platform/ports/email/email.port.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { addMinutes, addSeconds } from '@ijazah/time';
import { secondsUntil } from '@ijazah/time/calendar';
import { z } from 'zod';

import { type CodeMailPurpose, renderCodeMail } from './mail/code-mail.js';
import { type CodeRow, OtpCodesRepository } from './otp-codes.repository.js';

export const OTP_TTL_SETTING = 'otp_code_ttl_minutes';
export const OTP_MAX_ATTEMPTS_SETTING = 'otp_max_attempts';
/** T194 (SRS §3.14 «Wait between one-time codes»): seconds between two codes of an address and purpose. */
export const OTP_RESEND_WAIT_SETTING = 'otp_resend_wait_seconds';
/** T203 (SRS §3.14 «Wait after a code's attempts run out»): minutes with no new code after them. */
export const OTP_LOCKOUT_SETTING = 'otp_lockout_minutes';
/** T173 (SRS §3.14, DEC-100): failed codes per e-mail address and purpose before issuing stops. */
export const FAILED_CODE_RATE_LIMIT = 'rate_limit_failed_one_time_code' satisfies RateLimitKey;

/** Where failed codes are counted and the cap read (T173): the process's limiter. */
export type FailedCodeCap = Pick<RateLimiter, 'countEvent' | 'isCapped' | 'capState'>;

/**
 * The cap of a composition no limiter was bound to (T173): every use fails closed, so such a
 * composition issues no code and answers no failed one, rather than issuing codes uncapped.
 */
export const UNBOUND_FAILED_CODE_CAP: FailedCodeCap = {
  countEvent: () => Promise.reject(new Error('No limiter is bound for the failed one-time codes.')),
  isCapped: () => Promise.reject(new Error('No limiter is bound for the failed one-time codes.')),
  capState: () => Promise.reject(new Error('No limiter is bound for the failed one-time codes.')),
};

const positiveWhole = z.int().positive();

/** How a code is hashed and compared: the peppered Argon2id of `hashing.ts`. */
export interface CodeHasher {
  hash(code: string): Promise<string>;
  verify(code: string, stored: string): Promise<Verification>;
}

/** Where a detached mail's failure is told. */
export interface WarningLog {
  warn(entry: object, message?: string): void;
}

export interface OneTimeCodesDependencies {
  readonly database: Database;
  readonly settings: SettingsReader;
  readonly encryptionKey: string;
  readonly email: EmailPort;
  readonly log: WarningLog;
  /** T173: counts each failed code, and is read before each code is issued. */
  readonly failedCodes: FailedCodeCap;
  readonly now?: () => Date;
  readonly hasher?: CodeHasher;
}

/** What a code request answers (T194): the whole seconds before the next code may be asked. */
export interface CodeTurn {
  readonly retryAfterSeconds: number;
}

/** A request past its waits: its answer, and the code when one was written. */
type Issued =
  | { readonly turn: CodeTurn; readonly code?: undefined }
  | { readonly turn: CodeTurn; readonly code: string; readonly minutes: number };

/** An address as it is stored and compared: trimmed, lower case. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export class OneTimeCodes {
  readonly #codes: OtpCodesRepository;
  readonly #transactions;
  readonly #settings: SettingsReader;
  readonly #email: EmailPort;
  readonly #log: WarningLog;
  readonly #now: () => Date;
  readonly #hasher: CodeHasher;
  readonly #failedCodes: FailedCodeCap;
  /** The hash a verification without a usable code compares against, made once. */
  readonly #decoyHash: Promise<string>;

  constructor(dependencies: OneTimeCodesDependencies) {
    this.#codes = new OtpCodesRepository(dependencies.database);
    this.#transactions = transactionsOver(dependencies.database);
    this.#settings = dependencies.settings;
    this.#email = dependencies.email;
    this.#log = dependencies.log;
    this.#now = dependencies.now ?? (() => new Date());
    this.#hasher = dependencies.hasher ?? new OtpHasher(dependencies.encryptionKey);
    this.#failedCodes = dependencies.failedCodes;
    this.#decoyHash = this.#hasher.hash(generateOneTimeCode());
    // Handled here so a failure is never unhandled; `verify` awaits it and meets the failure there.
    this.#decoyHash.catch(() => undefined);
  }

  /** Writes a fresh code for `destination` and mails it once the row has committed. */
  async send(destination: string, purpose: CodeMailPurpose): Promise<void> {
    if (await this.#failedCodes.isCapped(FAILED_CODE_RATE_LIMIT, capSubject(destination, purpose))) {
      // T173: capped, the decoy's work and nothing written or mailed; the caller answers as ever.
      await this.decoy();
      return;
    }
    const minutes = await this.#settings.read(OTP_TTL_SETTING, positiveWhole);
    const code = generateOneTimeCode();
    const codeHash = await this.#hasher.hash(code);
    const createdAt = this.#now();
    const expiresAt = new Date(addMinutes(createdAt, minutes));
    await this.#transactions.run((tx) =>
      this.#codes.replace(tx, { destination, purpose, codeHash, expiresAt, createdAt }),
    );
    this.#mail(destination, purpose, code, minutes);
  }

  /**
   * T194: writes a fresh code for `destination` and mails it once the row has committed, unless
   * the last code of the address and purpose is younger than `otp_resend_wait_seconds`: then
   * RATE_LIMITED with the seconds left, nothing written or mailed. Answers the wait before the next.
   */
  async request(destination: string, purpose: CodeMailPurpose): Promise<CodeTurn> {
    const issued = await this.#issue(destination, purpose);
    if (issued.code !== undefined) this.#mail(destination, purpose, issued.code, issued.minutes);
    return issued.turn;
  }

  /**
   * T194: `request` for an address with no account (R-104): the same waits, the same row and the
   * same hashing work, and no mail, so every answer is an account's.
   */
  async requestUnmailed(destination: string, purpose: CodeMailPurpose): Promise<CodeTurn> {
    return (await this.#issue(destination, purpose)).turn;
  }

  /** The waits checked, then the code written; the code is the caller's to mail or not. */
  async #issue(destination: string, purpose: CodeMailPurpose): Promise<Issued> {
    const wait = await this.#settings.read(OTP_RESEND_WAIT_SETTING, positiveWhole);
    const now = this.#now();
    const last = await this.#codes.findLatest(destination, purpose);
    const resend = last === null ? 0 : secondsUntil(addSeconds(last.createdAt, wait), now);
    const lockout = last === null ? 0 : await this.#lockoutLeft(last, now);
    const cap = await this.#failedCodes.capState(
      FAILED_CODE_RATE_LIMIT,
      capSubject(destination, purpose),
    );
    const longest = longestWait([
      ['resend_wait', resend],
      ['lockout', lockout],
      ...(cap.capped ? [['daily_cap', cap.retryAfterSeconds] as const] : []),
    ]);
    if (longest !== null) throw this.#refused(purpose, last?.id, longest);
    const turn = { retryAfterSeconds: wait };
    const minutes = await this.#settings.read(OTP_TTL_SETTING, positiveWhole);
    const code = generateOneTimeCode();
    const codeHash = await this.#hasher.hash(code);
    const expiresAt = new Date(addMinutes(now, minutes));
    await this.#transactions.run((tx) =>
      this.#codes.replace(tx, { destination, purpose, codeHash, expiresAt, createdAt: now }),
    );
    return { turn, code, minutes };
  }

  /** A refused request, logged here with the code's id and the reason only (NFR-SEC-10). */
  #refused(purpose: CodeMailPurpose, codeId: string | undefined, wait: Wait): DomainError {
    this.#log.warn({ purpose, codeId, reason: wait.reason }, 'A one-time code request was refused');
    return markRefusalLogged(new DomainError('RATE_LIMITED', undefined, waitDetails(wait.seconds)));
  }

  /**
   * T203: the seconds left of the lockout after `row`'s attempts ran out, from its last attempt
   * (`updated_at`) for `otp_lockout_minutes`; 0 while it has attempts left or once it was used.
   */
  async #lockoutLeft(row: CodeRow, now: Date): Promise<number> {
    const max = await this.#settings.read(OTP_MAX_ATTEMPTS_SETTING, positiveWhole);
    if (row.consumedAt !== null || row.attemptCount < max) return 0;
    const minutes = await this.#settings.read(OTP_LOCKOUT_SETTING, positiveWhole);
    return secondsUntil(addMinutes(row.updatedAt, minutes), now);
  }

  /**
   * T203: CODE_INVALID, carrying the seconds before a new code may be asked while the code's
   * lockout or the daily cap holds (the longer), and none while the code has attempts left. The
   * attempt that ran the code's attempts out writes the one record of it, by the code's id.
   */
  async #invalidCode(destination: string, purpose: CodeMailPurpose, counted: boolean) {
    const now = this.#now();
    const row = await this.#codes.findLatest(destination, purpose);
    const lockout = row === null ? 0 : await this.#lockoutLeft(row, now);
    if (counted && lockout > 0) {
      this.#log.warn(
        { purpose, codeId: row?.id, reason: 'attempts_exhausted' },
        'A one-time code was voided by its attempts',
      );
    }
    const cap = await this.#failedCodes.capState(
      FAILED_CODE_RATE_LIMIT,
      capSubject(destination, purpose),
    );
    const longest = longestWait([
      ['lockout', lockout],
      ...(cap.capped ? [['daily_cap', cap.retryAfterSeconds] as const] : []),
    ]);
    return new DomainError('CODE_INVALID', undefined, waitDetails(longest?.seconds));
  }

  /** The code's mail, after the commit and never awaited: a failure is logged, never answered. */
  #mail(destination: string, purpose: CodeMailPurpose, code: string, minutes: number): void {
    const mail = renderCodeMail(purpose, code, minutes);
    void this.#email.deliver({ to: destination, ...mail }).catch((error: unknown) => {
      this.#log.warn(
        { err: error instanceof Error ? error.name : 'unknown', purpose },
        'A one-time code mail could not be delivered',
      );
    });
  }

  /** The same hashing work as `send`, for a branch that sends nothing. */
  async decoy(): Promise<void> {
    await this.#hasher.hash(generateOneTimeCode());
  }

  /** Consumes the live code of `destination` and `purpose` when `code` is it; CODE_INVALID if not. */
  async verify(destination: string, purpose: CodeMailPurpose, code: string): Promise<void> {
    const max = await this.#settings.read(OTP_MAX_ATTEMPTS_SETTING, positiveWhole);
    const now = this.#now();
    const row = await this.#codes.findLatest(destination, purpose);
    const live = row !== null && row.consumedAt === null && now < row.expiresAt ? row : null;
    const counted =
      live !== null && (await this.#codes.countAttempt(live.id, max, now)) ? live : null;
    // One Argon2id comparison on every path: the code's own hash, or the decoy's.
    const { valid } = await this.#hasher.verify(code, counted?.codeHash ?? (await this.#decoyHash));
    if (counted === null || !valid || !(await this.#codes.consume(counted.id, now))) {
      await this.#countFailure(destination, purpose);
      throw await this.#invalidCode(destination, purpose, counted !== null);
    }
  }

  /** T173: one failed code counted; the failure that fills the cap writes the window's record. */
  async #countFailure(destination: string, purpose: CodeMailPurpose): Promise<void> {
    const subjectDigest = await this.#failedCodes.countEvent(
      FAILED_CODE_RATE_LIMIT,
      capSubject(destination, purpose),
    );
    if (subjectDigest !== undefined) {
      this.#log.warn(
        { purpose, subjectDigest },
        'One-time codes capped for an address and purpose until the window ends',
      );
    }
  }
}

/** The cap's subject (T173): the purpose and the address as it is stored, one counter each. */
function capSubject(destination: string, purpose: CodeMailPurpose): RateLimitSubject {
  return { kind: 'identifier', value: `${purpose}:${normalizeEmail(destination)}` };
}

/** Why a new code waits, and the seconds left; `undefined` when the cap's end cannot be read. */
interface Wait {
  readonly reason: 'resend_wait' | 'lockout' | 'daily_cap';
  readonly seconds: number | undefined;
}

/**
 * The longest of the waits that hold (T203), so the phone counts one: a wait of 0 holds nothing,
 * and a cap with no time holds without one, outlasted by any wait that has one.
 */
function longestWait(
  waits: readonly (readonly [Wait['reason'], number | undefined])[],
): Wait | null {
  let longest: Wait | null = null;
  for (const [reason, seconds] of waits) {
    if (seconds === 0) continue;
    if (longest === null || (seconds ?? 0) > (longest.seconds ?? 0)) longest = { reason, seconds };
  }
  return longest;
}

/** T062's detail, `retryAfterSeconds`, when there are seconds to say. */
function waitDetails(seconds: number | undefined) {
  return seconds === undefined
    ? {}
    : { details: [{ path: 'retryAfterSeconds', code: String(seconds) }] };
}
