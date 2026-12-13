// T025: the identity module's `otp_codes` rows as the `purge-otp-codes` sweep reaches them
// (R-API-6: through the module that owns the table). T047 adds the queries a one-time code needs
// (research R-104): a new code replaces the live ones of its destination and purpose, an attempt is
// counted only below the cap, and a code is consumed once. Queries only; the caller decides.
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import { lockKey } from '../../platform/db/row-lock.js';

type Client = Pick<Database, 'otpCode'>;
type Writer = Pick<Transaction, 'otpCode'>;

/** What a code is for (ERD §2, `otp_purpose`). */
export type OtpPurpose = 'signup' | 'login' | 'password_reset' | 'account_deletion';

/** What verifying a code reads of its row. */
export interface CodeRow {
  readonly id: string;
  readonly codeHash: string;
  readonly expiresAt: Date;
  readonly consumedAt: Date | null;
  /** T194: when the code was issued, by the issuing clock. */
  readonly createdAt: Date;
  /** T203: the attempts counted, and when the last one was (its lockout starts there). */
  readonly attemptCount: number;
  readonly updatedAt: Date;
}

export class OtpCodesRepository {
  readonly #database: Client;

  constructor(database: Client) {
    this.#database = database;
  }

  /** Deletes the consumed codes and those expired before `expiredBefore`; how many went. */
  async removeConsumedOrExpiredBefore(expiredBefore: Date): Promise<number> {
    const { count } = await this.#database.otpCode.deleteMany({
      where: { OR: [{ consumedAt: { not: null } }, { expiresAt: { lt: expiredBefore } }] },
    });
    return count;
  }

  /** Writes a code, removing the unconsumed ones of its destination and purpose first. */
  async replace(
    tx: Writer,
    code: {
      readonly destination: string;
      readonly purpose: OtpPurpose;
      readonly codeHash: string;
      readonly expiresAt: Date;
      /** T194: the issuing clock's instant, the one the resend wait is measured from. */
      readonly createdAt: Date;
    },
  ): Promise<void> {
    await tx.otpCode.deleteMany({
      where: { destination: code.destination, purpose: code.purpose, consumedAt: null },
    });
    await tx.otpCode.create({ data: code, select: { id: true } });
  }

  /**
   * T194 (PR #172 r1): takes the advisory lock of the destination and purpose (`'otp-code'`) until
   * `tx` ends, then reads the newest code under it, so a second request waits for the first's write.
   */
  async latestLocked(
    tx: Transaction,
    destination: string,
    purpose: OtpPurpose,
  ): Promise<Pick<CodeRow, 'id' | 'createdAt'> | null> {
    await lockKey(tx, 'otp-code', `${destination}:${purpose}`);
    return tx.otpCode.findFirst({
      where: { destination, purpose },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true },
    });
  }

  /** The newest code of a destination and purpose. */
  findLatest(destination: string, purpose: OtpPurpose): Promise<CodeRow | null> {
    return this.#database.otpCode.findFirst({
      where: { destination, purpose },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        codeHash: true,
        expiresAt: true,
        consumedAt: true,
        createdAt: true,
        attemptCount: true,
        updatedAt: true,
      },
    });
  }

  /**
   * Counts one attempt, only while the row is unconsumed and below `max`; true when counted. T203:
   * `updated_at` takes the attempt's instant on the verifying clock, so the attempt that reaches
   * `max` dates the lockout after it.
   */
  async countAttempt(id: string, max: number, at: Date): Promise<boolean> {
    const { count } = await this.#database.otpCode.updateMany({
      where: { id, consumedAt: null, attemptCount: { lt: max } },
      data: { attemptCount: { increment: 1 }, updatedAt: at },
    });
    return count === 1;
  }

  /** Consumes the row once; true for the one call that did. */
  async consume(id: string, at: Date): Promise<boolean> {
    const { count } = await this.#database.otpCode.updateMany({
      where: { id, consumedAt: null },
      data: { consumedAt: at },
    });
    return count === 1;
  }
}
