// 002:T217 (decision 15, M14): a read that opens its transaction and then reads a setting needs a
// second connection. With the settings reader on the calls' own pool, as many calls at once as the
// pool has connections each hold one and wait for another, until the pool's time limit: both homes
// below failed so. The reader has its own small pool, and the homes and explore read their settings
// before their transaction, so either alone is enough.
//
// The calls meet on a barrier inside their transactions, so both connections are taken before either
// reads on. The student's programme is committed (two connections must see it) and deleted at the end.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createEnrollmentListServices } from '../../apps/api/src/modules/booking/index.js';
import {
  createDiscoveryCatalog,
  createDiscoveryReads,
} from '../../apps/api/src/modules/catalog/index.js';
import { clockTimestamp } from '../../apps/api/src/platform/db/db-clock.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import {
  type Transactions,
  transactionsOver,
} from '../../apps/api/src/platform/db/transaction.repository.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { seededSettings } from '../seed/seeded-settings.js';
import {
  connectAsApplication,
  enrollmentValues,
  insertRow,
  makeOffer,
  makeUser,
} from './harness.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
const open = (poolMax: number): Database =>
  openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });

/**
 * A reader over `database`, its query the admin module's (`settings.repository.ts`, which no spec
 * here may import, R-API-4); a key CI's unseeded table lacks is the seed's default.
 */
async function readerOver(database: Database): Promise<SettingsReader> {
  const seeded = await seededSettings();
  return {
    read: async (key, schema) => {
      const row = await database.setting.findUnique({ where: { key }, select: { value: true } });
      return schema.parse(row === null ? seeded.get(key) : row.value);
    },
  };
}

/** Lets nobody on until `parties` have come. */
function barrierOf(parties: number): () => Promise<void> {
  let release = (): void => undefined;
  const all = new Promise<void>((resolve) => {
    release = resolve;
  });
  let come = 0;
  return () => {
    come += 1;
    if (come === parties) release();
    return all;
  };
}

describe.skipIf(!requested)('002:T217: two reads at once on a pool of two', () => {
  let calls: Database;
  let own: Database;
  let studentId: string;
  let teacherId: string;
  let undo: () => Promise<void> = async () => undefined;

  beforeAll(async () => {
    calls = open(2);
    own = open(2);
    const db = await connectAsApplication();
    try {
      const offer = await makeOffer(db);
      teacherId = offer.teacherId;
      studentId = await makeUser(db);
      const enrollmentId = await insertRow(db, 'enrollments', {
        ...enrollmentValues(offer, studentId),
        snapshot_track: 'recitation',
        status: 'confirmed',
        confirmed_at: '2026-10-04T07:05:00Z',
      });
      await db.query(
        `INSERT INTO programmes (enrollment_id, track, state, offered_at, payment_plan,
           teacher_share_percent, assessment_teacher_percent, updated_at)
         VALUES ($1, 'recitation', 'active', now(), 'in_full', 70, 70, now())`,
        [enrollmentId],
      );
      undo = async () => {
        const owner = new pg.Client({
          connectionString: specDatabaseUrl('DATABASE_URL_OWNER'),
          connectionTimeoutMillis: 5_000,
        });
        await owner.connect();
        try {
          await owner.query('DELETE FROM programmes WHERE enrollment_id = $1', [enrollmentId]);
          await owner.query('DELETE FROM enrollments WHERE id = $1', [enrollmentId]);
          await owner.query('DELETE FROM availability_slots WHERE id = $1', [offer.slotId]);
          await owner.query('DELETE FROM packages WHERE id = $1', [offer.packageId]);
          await owner.query('DELETE FROM subjects WHERE id = $1', [offer.subjectId]);
          await owner.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [
            [studentId, teacherId],
          ]);
        } finally {
          await owner.end();
        }
      };
    } finally {
      await db.end();
    }
  });

  afterAll(async () => {
    await undo();
    await closeDatabase(calls);
    await closeDatabase(own);
  });

  /** The reader over the named pool, and the keys asked of it. */
  async function readerOn(which: string): Promise<{ settings: SettingsReader; asked: string[] }> {
    const reader = await readerOver(which === 'its own pool' ? own : calls);
    const asked: string[] = [];
    const settings: SettingsReader = {
      read: (key, schema) => {
        asked.push(key);
        return reader.read(key, schema);
      },
    };
    return { settings, asked };
  }

  const READERS = ['the calls’ pool', 'its own pool'] as const;
  const bothAnswered = ['fulfilled', 'fulfilled'];
  const nobody = async () => {
    throw new Error('a programme paid in full asks no payment read');
  };

  it.each(READERS)('two student homes answer, the reader on %s', async (which) => {
    const { settings, asked } = await readerOn(which);
    const met = barrierOf(2);
    const lists = createEnrollmentListServices({
      database: calls,
      settings,
      ijazahRequests: { of: async () => new Map(), awaitingName: async () => null },
      // Bound, as `main.ts` binds it, so the home asks `programme_renew_early_days`.
      programmeReads: {
        payee: { unverifiedInLiveMode: nobody },
        monthOrders: nobody,
        cardOf: nobody,
        assessmentPaidOf: nobody,
      },
      clock: async (tx) => {
        const now = await clockTimestamp(tx);
        await met();
        return now;
      },
    });
    const homes = await Promise.allSettled([lists.home(studentId), lists.home(studentId)]);
    expect(homes.map(({ status }) => status)).toEqual(bothAnswered);
    expect(asked).toContain('programme_renew_early_days');
  });

  const storage = { temporaryLink: async () => 'https://example.invalid/photo' };
  const input = { query: 'لا أحد بهذا الاسم' };

  /** Transactions on the calls' pool, each met by the other once open. */
  function meeting(): Transactions {
    const met = barrierOf(2);
    return {
      run: (work) =>
        transactionsOver(calls).run(async (tx) => {
          await met();
          return work(tx);
        }),
    };
  }

  it.each(READERS)('two pages of explore answer, the reader on %s', async (which) => {
    const { settings } = await readerOn(which);
    const reads = createDiscoveryReads({ transactions: meeting(), settings, storage });
    const browse = () => reads.browse('male' as RequesterGender, input);
    const pages = await Promise.allSettled([browse(), browse()]);
    expect(pages.map(({ status }) => status)).toEqual(bothAnswered);
  });

  // What every other read of this shape relies on: the pool alone, the setting read inside.
  it('two transactions that read a setting inside answer, the reader on its own pool', async () => {
    const { settings } = await readerOn('its own pool');
    const transactions = meeting();
    const discovery = createDiscoveryCatalog(settings, storage);
    const browse = () =>
      transactions.run((tx) => discovery.browse(tx, 'male' as RequesterGender, input));
    const pages = await Promise.allSettled([browse(), browse()]);
    expect(pages.map(({ status }) => status)).toEqual(bothAnswered);
  });
});
