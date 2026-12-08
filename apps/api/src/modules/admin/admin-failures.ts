// T149 (the full review of 2026-10-24, W2; the owner's decisions of 2026-12-07): what a failed code or
// password of an administrator leaves: the count toward the lockout (R-107, unchanged), and the rows
// of the audit log. The row names the account itself, as its actor and its target, since nobody has
// proven to be anyone else; an address that names no administrator has no row (`audit_logs.admin_id`
// is NOT NULL) and is the sign-in's log line.
//
// - `admin.sign_in_failed`, the cause in `after`: a password or a code refused on the way in.
// - `admin.locked_out`, until when in `after`: the failure that reached `admin_lockout_attempts`,
//   on the way in or at a code the admins page asked (T096, T149).
//
// Both are written in the transaction that counts the failure, so neither is kept without the other.
import { addMinutes } from '@ijazah/time';
import { z } from 'zod';

import type { AuditWriter } from '../../platform/audit/audit-writer.js';
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import { transactionsOver } from '../../platform/db/transaction.repository.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { AdminUsersRepository } from './admin-users.repository.js';

export const LOCKOUT_ATTEMPTS_SETTING = 'admin_lockout_attempts';
export const LOCKOUT_MINUTES_SETTING = 'admin_lockout_minutes';

const positiveWhole = z.int().positive();

/** Why a sign-in of a known administrator was refused, as its row says it. */
export type SignInFailure =
  | 'disabled'
  | 'password_not_set'
  | 'locked'
  | 'wrong_password'
  | 'wrong_code'
  | 'wrong_recovery_code'
  | 'wrong_setup_code';

export interface AdminFailuresDependencies {
  readonly database: Database;
  readonly settings: SettingsReader;
  readonly auditWriter: AuditWriter;
  readonly now?: () => Date;
}

export class AdminFailures {
  readonly #transactions;
  readonly #administrators: AdminUsersRepository;
  readonly #settings: SettingsReader;
  readonly #auditWriter: AuditWriter;
  readonly #now: () => Date;

  constructor({ database, settings, auditWriter, now }: AdminFailuresDependencies) {
    this.#transactions = transactionsOver(database);
    this.#administrators = new AdminUsersRepository(database);
    this.#settings = settings;
    this.#auditWriter = auditWriter;
    this.#now = now ?? (() => new Date());
  }

  /** A refusal that counts nothing: the account disabled, locked, or with no password yet. */
  async record(adminId: string, cause: SignInFailure): Promise<void> {
    await this.#transactions.run((tx) => this.#signInFailed(tx, adminId, cause));
  }

  /**
   * Counts one failure toward the lockout, on a transaction of its own, so the refusal that follows
   * keeps it; `cause` when it was a sign-in's.
   */
  async count(adminId: string, cause?: SignInFailure): Promise<void> {
    const attempts = await this.#settings.read(LOCKOUT_ATTEMPTS_SETTING, positiveWhole);
    const minutes = await this.#settings.read(LOCKOUT_MINUTES_SETTING, positiveWhole);
    const lockUntil = new Date(addMinutes(this.#now(), minutes));
    await this.#transactions.run(async (tx) => {
      const locked = await this.#administrators.countFailure(tx, adminId, attempts, lockUntil);
      if (cause !== undefined) await this.#signInFailed(tx, adminId, cause);
      if (!locked) return;
      await this.#auditWriter.write(tx, {
        ...ownEntry(adminId, 'admin.locked_out'),
        after: { lockedUntilAt: lockUntil.toISOString() },
      });
    });
  }

  #signInFailed(tx: Transaction, adminId: string, cause: SignInFailure): Promise<void> {
    return this.#auditWriter.write(tx, {
      ...ownEntry(adminId, 'admin.sign_in_failed'),
      after: { cause },
    });
  }
}

/** An entry of the administrator's on their own account, before any session has proven them. */
export function ownEntry(adminId: string, action: string) {
  return { adminId, action, targetType: 'admin', targetId: adminId };
}
