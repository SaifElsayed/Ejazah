// B12a (T060, T061): the rows the admin services' specs write as a precondition or read as a result,
// and nothing a request ever runs. Only an admin repository may reach the admin tables (R-API-6), so
// the specs reach them through this one, as the services reach them through theirs.
import { randomUUID } from 'node:crypto';

import pg from 'pg';

import type { AuditSnapshot } from '../../../platform/audit/audit-writer.js';
import type { Database, Transaction } from '../../../platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../../platform/db/spec-database.fixtures.js';
import { targetLabel } from '../labels/target-label.js';

export interface SpecAdministrator {
  readonly email: string;
  readonly passwordHash?: string | null;
  /** The secret, already encrypted for the row; the fixture encrypts a known one by default. */
  readonly mfaSecretEncrypted: Uint8Array;
  readonly id?: string;
  readonly enrolled?: boolean;
  readonly isActive?: boolean;
  readonly failedSignInCount?: number;
  readonly lockedUntilAt?: Date | null;
  readonly invitedAt?: Date | null;
  readonly invitedByAdminId?: string | null;
  readonly passwordSetAt?: Date | null;
  readonly displayName?: string;
  readonly now: Date;
}

/** An audit entry a reading spec (T065) writes at the instant it chooses, its label the writer's. */
export interface SpecAuditEntry {
  readonly adminId: string;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly occurredAt: Date;
  readonly reason?: string;
  readonly before?: AuditSnapshot;
  readonly after?: AuditSnapshot;
}

export class SpecAdminRows {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  /** Writes an administrator straight to `admin_users`; its id. */
  async createAdministrator({
    email,
    passwordHash = null,
    mfaSecretEncrypted,
    id = randomUUID(),
    enrolled = true,
    isActive = true,
    failedSignInCount = 0,
    lockedUntilAt = null,
    invitedAt = null,
    invitedByAdminId = null,
    passwordSetAt,
    displayName = 'Spec Administrator',
    now,
  }: SpecAdministrator): Promise<string> {
    await this.#database.adminUser.create({
      data: {
        id,
        email,
        passwordHash,
        mfaSecretEncrypted: Uint8Array.from(mfaSecretEncrypted),
        displayName,
        isActive,
        disabledAt: isActive ? null : now,
        mfaEnrolledAt: enrolled ? now : null,
        failedSignInCount,
        lockedUntilAt,
        invitedAt,
        invitedByAdminId,
        passwordSetAt:
          passwordSetAt !== undefined ? passwordSetAt : passwordHash === null ? null : now,
      },
    });
    return id;
  }

  administrator(id: string) {
    return this.#database.adminUser.findUniqueOrThrow({ where: { id } });
  }

  sessions(adminId: string) {
    return this.#database.adminSession.findMany({
      where: { adminId },
      orderBy: { issuedAt: 'asc' },
    });
  }

  recoveryCodes(adminId: string) {
    return this.#database.adminRecoveryCode.findMany({
      where: { adminId },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Moves a session's clock fields, to put it past a limit without waiting. */
  async setSession(
    sessionId: string,
    data: { lastSeenAt?: Date; expiresAt?: Date; revokedAt?: Date | null },
  ): Promise<void> {
    await this.#database.adminSession.update({ where: { id: sessionId }, data });
  }

  /** Sets an administrator's columns directly, for a state no service call reaches. */
  async setAdministrator(
    id: string,
    data: {
      lockedUntilAt?: Date | null;
      failedSignInCount?: number;
      passwordHash?: string | null;
      passwordSetAt?: Date | null;
      invitedAt?: Date | null;
    },
  ): Promise<void> {
    await this.#database.adminUser.update({ where: { id }, data });
  }

  /**
   * 003:T148: an invitation as `scripts/ops/first-admin.ts` writes it, `now()` with its microseconds,
   * which the client's dates do not carry; over a `pg` connection of the spec's own, as below.
   */
  async invitedToTheMicrosecond(id: string, at: Date): Promise<void> {
    const client = new pg.Client({ connectionString: specDatabaseUrl('DATABASE_URL') });
    await client.connect();
    try {
      await client.query(
        `UPDATE admin_users SET invited_at = $2::timestamptz + interval '456 microseconds' WHERE id = $1`,
        [id, at],
      );
    } finally {
      await client.end();
    }
  }

  /**
   * Writes an audit entry inside `tx` at `occurredAt`, which the writer leaves to the database: a
   * reading spec places its entries where no other spec's rows are, then rolls them back.
   */
  async auditEntry(tx: Transaction, entry: SpecAuditEntry): Promise<string> {
    const { id } = await tx.auditLog.create({
      data: {
        adminId: entry.adminId,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        targetLabel: targetLabel(entry.targetType, entry.targetId),
        reason: entry.reason ?? null,
        occurredAt: entry.occurredAt,
        ...(entry.before === undefined ? {} : { before: entry.before }),
        ...(entry.after === undefined ? {} : { after: entry.after }),
      },
      select: { id: true },
    });
    return id;
  }

  /**
   * T149: holds the administrators' rows, starts the calls and lets the rows go once every call is
   * seen waiting on a lock, so the order the calls take the rows in decides, and not timing. The
   * wait is watched over a `pg` connection of the spec's own, as `deletion.service.spec.ts` opens its own: raw
   * SQL through the database client is the kernel's (R-API-6), and only the admin module may reach
   * its services, so the case cannot sit in `tests/db-integrity` (R-API-4).
   */
  async holdingAdministrators<T>(
    ids: readonly string[],
    start: () => readonly Promise<T>[],
  ): Promise<readonly Promise<T>[]> {
    const watcher = new pg.Client({ connectionString: specDatabaseUrl('DATABASE_URL') });
    await watcher.connect();
    try {
      const { calls } = await this.#database.$transaction(
        async (tx) => {
          await tx.adminUser.updateMany({
            where: { id: { in: [...ids] } },
            data: { failedSignInCount: 0 },
          });
          const calls = start();
          for (let waiting = 0; waiting < calls.length;) {
            const { rows } = await watcher.query<{ waiting: number }>(
              `SELECT count(*)::int AS waiting FROM pg_stat_activity
                WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%admin_users%'`,
            );
            waiting = rows[0]?.waiting ?? 0;
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          // Wrapped, so the transaction does not wait on calls that wait on it.
          return { calls };
        },
        { timeout: 10_000 },
      );
      return calls;
    } finally {
      await watcher.end();
    }
  }

  /** The audit entries of one target, newest first, as written. */
  auditEntriesOf(targetId: string) {
    return this.#database.auditLog.findMany({
      where: { targetId },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
    });
  }
}
