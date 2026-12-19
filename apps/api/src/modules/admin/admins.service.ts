// T066 (FR-173, FR-174, research R-107, R-110): the admins page's actions. Each runs in the
// administrator caller kind's transaction (`tx`), which writes the audit record the router describes
// (T067), so nothing here is kept unless the action is.
//
// - `add` writes the administrator with no password and a secret bound to the row, records who
//   invited and when, and queues `deliver-admin-invite` with the id alone: a handler never awaits a
//   provider (kernel.md), and the job mints the link at send time. T152: it is queued once the
//   transaction has committed (`publisherOn(tx)`'s `afterCommitDo`), not awaited, so Redis being
//   down holds neither the transaction nor the answer; one that cannot be queued is a warn line.
//   An address another administrator holds is `CONFLICT` on the email field.
// - `disable` ends the sign-in and every open session; the row, and the name on every audited action,
//   stay. `resetMfa` clears the enrolment, rotates the secret, deletes the recovery codes and ends
//   every session, so the next sign-in repeats the setup (FR-173). Neither may be turned on oneself
//   (`FORBIDDEN`): a last administrator could lock everyone out.
// - `reinvite` (003:T148, SRS DEC-159) is for a lost password and an expired invitation alike: the password
//   cleared, every session ended, a new invitation dated, which ends every earlier link, and its mail
//   queued after the commit as `add`'s is. The second factor and its codes stay.
// - `disable` and `reinvite` run under the kernel's lock on every administrator who can sign in
//   (`lockSigningAdministrators`; kernel.md, the 003:T148 row), taken once the fresh code is judged and before
//   the first write. The caller must still be one of them, and is never the target, so at least one always
//   remains.
// - `regenerateRecoveryCodes` replaces the caller's own set and shows the new codes once.
// - T149: each of these asks a current code of the caller's own second factor (T096's,
//   `#freshCode`), so a session alone, stolen or left open, neither makes an administrator nor
//   unmakes one. `code` is optional in `add`, `disable` and `resetMfa`'s contract (R-API-9: a
//   published input gains no required field) and its absence is refused as a wrong one is.
// - `me` is the sidebar's administrator, and `list` the admins page's tab (T067): by name, a page
//   of `admin_list_page_size`, the search over the name and the address as typed.
import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type { AuditWriter } from '../../platform/audit/audit-writer.js';
import type { ColumnCipher } from '../../platform/crypto/encryption.js';
import { OtpHasher } from '../../platform/crypto/hashing.js';
import { generateTotpSecret, verifyTotp } from '../../platform/crypto/totp.js';
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import { lockSigningAdministrators } from '../../platform/db/row-lock.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { reportError } from '../../platform/errors/reporting.js';
import { publisherOn } from '../../platform/live/live-publisher.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  drawRecoveryCodes,
  normalizeAdminEmail,
  RECOVERY_CODE_COUNT_SETTING,
} from './admin-auth.service.js';
import { AdminFailures } from './admin-failures.js';
import { AdminRecoveryCodesRepository } from './admin-recovery-codes.repository.js';
import type { AdminSessionService } from './admin-session.service.js';
import {
  type AdministratorListRow,
  AdminUsersRepository,
  MFA_SECRET_COLUMN,
} from './admin-users.repository.js';
import { LIST_PAGE_SIZE_SETTING } from './audit-query.service.js';

const positiveWhole = z.int().positive();

/** Where `add` queues the invite: `deliver-admin-invite` with the id alone (R-110). */
export interface AdminInviteQueue {
  queue(adminId: string): Promise<void>;
}

export interface AdminsDependencies {
  readonly database: Database;
  readonly settings: SettingsReader;
  readonly encryptionKey: string;
  /** The process's column cipher, reading under the previous key too while a rotation runs (T134). */
  readonly cipher: Pick<ColumnCipher, 'encrypt' | 'decrypt'>;
  readonly sessions: Pick<AdminSessionService, 'revokeAll'>;
  readonly inviteQueue: AdminInviteQueue;
  /** Where a lockout that a wrong code reached is audited (T149). */
  readonly auditWriter: AuditWriter;
  /**
   * The line of an invite that could not be queued (T152) and of a fresh code refused (T149): the
   * administrator's id and a reason.
   */
  readonly log: Pick<Logger, 'warn'>;
  /** Error tracking; `reportError` unless a spec sets one. */
  readonly report?: (error: unknown) => void;
  readonly now?: () => Date;
}

type Tx = Transaction;

export class AdminsService {
  readonly #administrators: AdminUsersRepository;
  readonly #recoveryCodes: AdminRecoveryCodesRepository;
  readonly #settings: SettingsReader;
  readonly #sessions: AdminsDependencies['sessions'];
  readonly #inviteQueue: AdminInviteQueue;
  readonly #failures: AdminFailures;
  readonly #log: Pick<Logger, 'warn'>;
  readonly #report: (error: unknown) => void;
  readonly #cipher: Pick<ColumnCipher, 'encrypt' | 'decrypt'>;
  readonly #recoveryHasher: OtpHasher;
  readonly #now: () => Date;
  readonly #database: Database;

  constructor(dependencies: AdminsDependencies) {
    this.#database = dependencies.database;
    this.#administrators = new AdminUsersRepository(dependencies.database);
    this.#recoveryCodes = new AdminRecoveryCodesRepository(dependencies.database);
    this.#settings = dependencies.settings;
    this.#sessions = dependencies.sessions;
    this.#inviteQueue = dependencies.inviteQueue;
    this.#failures = new AdminFailures(dependencies);
    this.#log = dependencies.log;
    this.#report = dependencies.report ?? reportError;
    this.#cipher = dependencies.cipher;
    this.#recoveryHasher = new OtpHasher(dependencies.encryptionKey);
    this.#now = dependencies.now ?? (() => new Date());
  }

  /**
   * `admins.add`: the new administrator's id, for a fresh code (T149); the invite is queued. `scripts/dev/admin-invite.ts`
   * (T097) and `scripts/ops/first-admin.ts` (R2 T178) write the same row with SQL, so a change made
   * here is made in both.
   */
  async add(
    tx: Tx,
    actorId: string,
    {
      displayName,
      email,
      code,
    }: {
      readonly displayName: string;
      readonly email: string;
      readonly code?: string | undefined;
    },
  ): Promise<{ readonly adminId: string }> {
    const list = publisherOn(tx);
    if (list?.afterCommitDo === undefined) {
      this.#log.warn({ actorId, reason: 'no_after_commit_list' }, 'An administrator was not added');
      throw new Error(
        'An administrator is added on a transaction its caller bound an after-commit list to (T152), so the invite is queued only once the row has committed.',
      );
    }
    const spend = await this.#freshCode(tx, actorId, code);
    await spend();
    // 002:T154: v4 and not the table's own v7, deliberately. The id must exist before the row, which
    // the second factor's encryption is bound to, and nothing reads an administrator's age in it.
    const adminId = randomUUID();
    const inserted = await this.#administrators.insertInvited(tx, {
      id: adminId,
      email: normalizeAdminEmail(email),
      displayName,
      mfaSecretEncrypted: this.#freshSecret(adminId),
      invitedByAdminId: actorId,
      invitedAt: this.#now(),
    });
    if (!inserted) {
      throw new DomainError('CONFLICT', undefined, { details: [{ path: 'email', code: 'taken' }] });
    }
    list.afterCommitDo(() => {
      void this.#queueInvite(adminId);
    });
    return { adminId };
  }

  /**
   * `admins.disable`: no more sign-in, every session ended, for a fresh code (T149). Final: nothing
   * enables the account again, and its address stays taken.
   */
  async disable(tx: Tx, actorId: string, adminId: string, code?: string): Promise<void> {
    if (actorId === adminId) throw new DomainError('FORBIDDEN');
    await this.#withFreshCode(tx, actorId, adminId, code, this.#stillSigningIn, async () => {
      await this.#existing(tx, adminId);
      if (!(await this.#administrators.disable(tx, adminId, this.#now()))) {
        throw new DomainError('CONFLICT');
      }
      await this.#sessions.revokeAll(adminId, tx);
    });
  }

  /**
   * `admins.reinvite` (003:T148, SRS DEC-159): the password cleared, every session ended and a new invitation
   * queued, for a fresh code; whether there was a password, for the audit entry.
   */
  async reinvite(
    tx: Tx,
    actorId: string,
    adminId: string,
    code: string,
  ): Promise<{ readonly passwordSet: boolean }> {
    if (actorId === adminId) throw new DomainError('FORBIDDEN');
    const list = publisherOn(tx);
    if (list?.afterCommitDo === undefined) {
      this.#log.warn(
        { actorId, adminId, reason: 'no_after_commit_list' },
        'An administrator was not invited again',
      );
      throw new Error(
        'An administrator is invited again on a transaction its caller bound an after-commit list to (T152), so the invite is queued only once the change has committed.',
      );
    }
    let passwordSet = false;
    await this.#withFreshCode(tx, actorId, adminId, code, this.#stillSigningIn, async () => {
      passwordSet = (await this.#existing(tx, adminId)).passwordSetAt !== null;
      if (!(await this.#administrators.clearPasswordAndInvite(tx, adminId, this.#now()))) {
        throw new DomainError('CONFLICT');
      }
      await this.#sessions.revokeAll(adminId, tx);
    });
    list.afterCommitDo(() => {
      void this.#queueInvite(adminId);
    });
    return { passwordSet };
  }

  /**
   * `admins.resetMfa` (FR-173): enrolment cleared, secret rotated, codes deleted, sessions ended, for
   * a fresh code (T149).
   */
  async resetMfa(tx: Tx, actorId: string, adminId: string, code?: string): Promise<void> {
    if (actorId === adminId) throw new DomainError('FORBIDDEN');
    await this.#withFreshCode(tx, actorId, adminId, code, undefined, async () => {
      await this.#existing(tx, adminId);
      await this.#administrators.resetSecondFactor(tx, adminId, this.#freshSecret(adminId));
      await this.#recoveryCodes.removeAll(tx, adminId);
      await this.#sessions.revokeAll(adminId, tx);
    });
  }

  /**
   * `admins.recoveryCodes.regenerate`: the caller's new set, shown once, for a current code of their
   * second factor (T096): a session alone cannot mint codes that outlive it.
   */
  async regenerateRecoveryCodes(
    tx: Tx,
    adminId: string,
    code: string,
  ): Promise<{ readonly recoveryCodes: string[] }> {
    const spend = await this.#freshCode(tx, adminId, code);
    await spend();
    const count = await this.#settings.read(RECOVERY_CODE_COUNT_SETTING, positiveWhole);
    const { codes, hashes } = await drawRecoveryCodes(this.#recoveryHasher, count);
    await this.#recoveryCodes.replace(tx, adminId, hashes);
    return { recoveryCodes: codes };
  }

  /**
   * 002:T230: `#freshCode` for an action of another module on the caller's transaction
   * (`users.delete`); the answer spends the code, to be called once the action is done.
   */
  freshCode(tx: Tx, adminId: string, code: string | undefined): Promise<() => Promise<void>> {
    return this.#freshCode(tx, adminId, code);
  }

  /**
   * Checks `code` is a current one of the caller's own second factor (T096, T149), as the sign-in
   * checks it, a step never accepted twice; what it answers spends it on the action's transaction, so
   * a refused action spends none. A wrong one counts toward the lockout on its own write (the
   * procedure's transaction rolls back with the refusal), and a locked account is refused whatever
   * it sends, so a stolen session cannot keep guessing.
   */
  async #freshCode(
    tx: Tx,
    adminId: string,
    code: string | undefined,
  ): Promise<() => Promise<void>> {
    if (code === undefined) throw this.#codeRefused(adminId, 'code_missing');
    const admin = await this.#existing(tx, adminId);
    if (admin.mfaEnrolledAt === null) throw new DomainError('MFA_SETUP_REQUIRED');
    if (admin.lockedUntilAt !== null && admin.lockedUntilAt > this.#now()) {
      throw this.#codeRefused(adminId, 'locked');
    }
    // A lock that has run out is cleared with its count, as the sign-in clears it (R-107), so the
    // next failures can lock again (B14d-2 review, finding 1).
    if (admin.lockedUntilAt !== null) {
      await this.#administrators.clearExpiredLock(this.#database, admin.id, this.#now());
    }
    const secret = this.#cipher.decrypt(admin.mfaSecretEncrypted, MFA_SECRET_COLUMN, admin.id);
    const accepted = await verifyTotp(secret, code, this.#now(), admin.mfaLastAcceptedStep);
    if (accepted === null) {
      await this.#failures.count(admin.id);
      throw this.#codeRefused(adminId, 'wrong_code');
    }
    return async () => {
      const read = admin.mfaLastAcceptedStep;
      if (!(await this.#administrators.acceptStep(tx, admin.id, read, accepted.step))) {
        throw this.#codeRefused(adminId, 'code_spent');
      }
      // A right code forgets the failed ones, as a passed sign-in does (B14d-2 review, m1).
      await this.#administrators.clearFailures(tx, admin.id);
    };
  }

  /**
   * Acts on another administrator for a fresh code (T149). The caller's row and the other's are
   * written in id order, so two administrators acting on each other at once cannot deadlock. `lock`, when
   * the action has one, is taken once the code is judged and before the first write (003:T148).
   */
  async #withFreshCode(
    tx: Tx,
    actorId: string,
    adminId: string,
    code: string | undefined,
    lock: ((tx: Tx, actorId: string, adminId: string) => Promise<void>) | undefined,
    act: () => Promise<void>,
  ): Promise<void> {
    const spend = await this.#freshCode(tx, actorId, code);
    await lock?.(tx, actorId, adminId);
    const inOrder = actorId.toLowerCase() < adminId.toLowerCase() ? [spend, act] : [act, spend];
    for (const write of inOrder) await write();
  }

  /**
   * 003:T148 (DEC-159): locks every administrator who can sign in, and refuses a caller who is no longer one
   * of them: another disabled him, or cleared his password, while this call waited.
   */
  readonly #stillSigningIn = async (tx: Tx, actorId: string, adminId: string): Promise<void> => {
    if ((await lockSigningAdministrators(tx)).has(actorId.toLowerCase())) return;
    this.#log.warn(
      { adminId: actorId, targetId: adminId, reason: 'caller_not_active' },
      'An action on an administrator was refused',
    );
    throw new DomainError('CONFLICT', undefined, {
      details: [{ path: 'adminId', code: 'caller_not_active' }],
    });
  };

  /** The refusal of a fresh code, and its line: the administrator's id and why (T149). */
  #codeRefused(
    adminId: string,
    reason: 'code_missing' | 'locked' | 'wrong_code' | 'code_spent',
  ): DomainError {
    this.#log.warn({ adminId, reason }, 'An administrator’s fresh code was refused');
    return new DomainError('CODE_INVALID');
  }

  /** `auth.me`: the sidebar's administrator. */
  async me(
    tx: Tx,
    adminId: string,
  ): Promise<{ readonly adminId: string; readonly displayName: string; readonly email: string }> {
    const admin = await this.#existing(tx, adminId);
    return { adminId: admin.id, displayName: admin.displayName, email: admin.email };
  }

  /** `admins.list`: one page of the tab, by name, and how many there are. */
  async list(
    tx: Tx,
    readerId: string,
    query: {
      readonly tab: 'active' | 'disabled';
      readonly search?: string | undefined;
      readonly page: number;
    },
  ): Promise<{
    readonly rows: AdminsListRow[];
    readonly total: number;
    readonly pageSize: number;
  }> {
    const size = await this.#settings.read(LIST_PAGE_SIZE_SETTING, positiveWhole);
    const filter = { active: query.tab === 'active', search: query.search };
    const [rows, total] = await Promise.all([
      this.#administrators.page(tx, filter, (query.page - 1) * size, size),
      this.#administrators.count(tx, filter),
    ]);
    return { rows: rows.map((row) => listRowOf(row, readerId)), total, pageSize: size };
  }

  async #queueInvite(adminId: string): Promise<void> {
    try {
      await this.#inviteQueue.queue(adminId);
    } catch (error: unknown) {
      this.#log.warn(
        {
          adminId,
          reason: 'enqueue_failed',
          errorName: error instanceof Error ? error.name : 'unknown',
        },
        'An administrator’s invite could not be queued; it is not retried',
      );
      this.#report(error);
    }
  }

  async #existing(tx: Tx, adminId: string) {
    const admin = await this.#administrators.findById(adminId, tx);
    if (admin === null) throw new DomainError('NOT_FOUND');
    return admin;
  }

  /** A new TOTP secret, encrypted for the row it belongs to. */
  #freshSecret(adminId: string): Uint8Array {
    return this.#cipher.encrypt(generateTotpSecret(), MFA_SECRET_COLUMN, adminId);
  }
}

/** One row of the admins page as `admins.list` answers it. */
export interface AdminsListRow {
  readonly adminId: string;
  readonly displayName: string;
  readonly email: string;
  readonly self: boolean;
  readonly mfaEnrolled: boolean;
  readonly lastSignInAt?: string;
  readonly invitedAt?: string;
  readonly invitedByName?: string;
  readonly recoveryCodesLeft: number;
  readonly disabledAt?: string;
}

function listRowOf(row: AdministratorListRow, readerId: string): AdminsListRow {
  return {
    adminId: row.id,
    displayName: row.displayName,
    email: row.email,
    self: row.id === readerId,
    mfaEnrolled: row.mfaEnrolledAt !== null,
    ...(row.lastSignInAt === null ? {} : { lastSignInAt: row.lastSignInAt.toISOString() }),
    ...(row.invitedAt === null ? {} : { invitedAt: row.invitedAt.toISOString() }),
    ...(row.invitedBy === null ? {} : { invitedByName: row.invitedBy.displayName }),
    recoveryCodesLeft: row._count.recoveryCodes,
    ...(row.disabledAt === null ? {} : { disabledAt: row.disabledAt.toISOString() }),
  };
}
