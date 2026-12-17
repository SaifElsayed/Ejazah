// T113: the queries behind settings (FR-034). `settings` is the admin module's table (R-API-6).
// Reading is `valueOf`. Writing is `update`, the one writer (T002 of specs/005-certification,
// research R-410): R-PROC-11 lets settings change only from the admin panel, prospectively and
// audit-logged, and that page (T024) is its only caller. Constructed over a transaction, so the
// change and its audit entry commit together.
//
// T024 (the follow-up under T024, B45 Q-B2 (a); the note under T024): the writer names the
// administrator (`updated_by_admin_id`, ERD `settings`) and answers the value it replaced, for the
// audit entry's `before`. LOCK, THEN READ (T005's rule 1, `platform/db/row-lock.ts`): its first
// statement is the row's FOR UPDATE (the kernel's `lockSettings`; R1 T205, was the update of
// `updated_by_admin_id`), which makes a concurrent change of the same key wait until this
// transaction ends; the value is read after it, so `before` is always the value this change
// replaced, never one another change replaced meanwhile (the race in `settings.repository.spec.ts`).
//
// R1 T205 as amended (the reviewer's refinements (1), 2026-12-13): a raised `terms_version` takes
// effect `terms_notice_days` after its row's own `updated_at`, so the write sets the value, the
// administrator and `updated_at` in one statement, dated on the database's clock (Prisma's
// `@updatedAt` would write the process's), and only when the value differs from the one stored (the
// jsonb's own equality): a re-save writes nothing and never moves the day, for every key. Since PR #172
// (the type-aware lint, R-API-6) the clock is the kernel's `transactionTimestamp`, the transaction's
// `now()`, and the write is Prisma's `updateMany`: raw SQL lives only under `platform/db/`.
// `changedAtOf` reads that `updated_at`. No other lock is taken: the row is in no path's one order, and
// the only rows the transaction references are the administrator's (`admin_users`, key-shared by
// the two foreign keys), which no path locks before a setting.
//
// 006:T037 (B-MW; SRS DEC-124; the owner's §H 42; kernel.md, the `settings.update` row): the
// cross-setting rules' change (002:T220: `SETTING_PAIRS`) takes the rows its rules bind first, in key order, through the kernel's
// `lockSettings` (`lockedValuesOf`), then reads their values under those locks; its own row's
// `update` then finds the lock already held. A key no rule binds does not take it.
import type { Prisma } from '@prisma/client';
import { transactionTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockSettings } from '../../platform/db/row-lock.js';
import { isRegisteredSetting } from '../../platform/settings/registry.js';
import { SettingError } from '../../platform/settings/settings-reader.js';
import type { StoredSettings } from './settings.service.js';

type Client = Pick<Transaction, 'setting'>;

/**
 * 006:T037: a client that can also take the kernel's row lock (a transaction, never the reader's);
 * R1 T205: and read the transaction's clock for the dated change.
 */
type LockingClient = Client & Pick<Transaction, '$queryRaw'>;

export class SettingsRepository<C extends Client = Client> implements StoredSettings {
  readonly #database: C;

  constructor(database: C) {
    this.#database = database;
  }

  /** The stored JSON value, or undefined when the key is not stored. */
  async valueOf(key: string): Promise<unknown> {
    const row = await this.#database.setting.findUnique({
      where: { key },
      select: { value: true },
    });
    return row === null ? undefined : row.value;
  }

  /** R1 T205 as amended: the row's `updated_at`, or undefined when no row holds `key`. */
  async changedAtOf(key: string): Promise<Date | undefined> {
    const row = await this.#database.setting.findUnique({
      where: { key },
      select: { updatedAt: true },
    });
    return row?.updatedAt;
  }

  /** The stored JSON values of `keys`, by key, in one statement; a key no row holds is absent. */
  async valuesOf(keys: readonly string[]): Promise<ReadonlyMap<string, unknown>> {
    // Bounded by the registry: the caller asks its keys, under a hundred, by primary key.
    const rows = await this.#database.setting.findMany({
      where: { key: { in: [...keys] } },
      select: { key: true, value: true },
    });
    return new Map(rows.map(({ key, value }) => [key, value]));
  }

  /**
   * 006:T037: the stored values of `keys`, read after their rows are locked FOR UPDATE in key order
   * (`lockSettings`), so a concurrent change of any of them waits until this transaction ends and
   * the value read is the one committed (rule 1, lock then read).
   */
  async lockedValuesOf(
    this: SettingsRepository<LockingClient>,
    keys: readonly string[],
  ): Promise<ReadonlyMap<string, unknown>> {
    await lockSettings(this.#database, keys);
    return this.valuesOf(keys);
  }

  /** Every stored key, in one statement selecting the key alone (002:T180's start-up report). */
  async storedKeys(): Promise<readonly string[]> {
    // Bounded by the seed: rows enter `settings` only through it (`update` never inserts).
    const rows = await this.#database.setting.findMany({ select: { key: true } });
    return rows.map(({ key }) => key);
  }

  /**
   * Replaces the value stored under `key` by `adminId`'s change and answers the value it replaced,
   * read under the row's lock (the head). Refused with `SettingError` (the key, never the value)
   * when the registry does not name the key, before any query, or when no row holds it, so a
   * change is never reported done that wrote nothing. The value's bounds are the caller's
   * (`settingRefusal` in the registry).
   */
  async update(
    this: SettingsRepository<LockingClient>,
    key: string,
    value: Prisma.InputJsonValue,
    adminId: string,
  ): Promise<{ readonly before: unknown }> {
    if (!isRegisteredSetting(key)) throw new SettingError(key, 'missing');
    await lockSettings(this.#database, [key]);
    const before = await this.valueOf(key);
    if (before === undefined) throw new SettingError(key, 'missing');
    // R1 T205: `now()`, the database's clock, never Prisma's `@updatedAt` (the process's); and no
    // write at all when the value is the one stored, so a re-save never moves `updated_at`.
    const updatedAt = await transactionTimestamp(this.#database);
    await this.#database.setting.updateMany({
      where: { key, NOT: { value: { equals: value } } },
      data: { value, updatedByAdminId: adminId, updatedAt },
    });
    return { before };
  }
}
