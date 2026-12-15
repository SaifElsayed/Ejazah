// T051 of specs/006-programme/tasks.md (Batch R4; SRS DEC-145; FR-713 as amended) — the migration
// `20261215110000_checkout_consents` on this database: the two ticks' evidence on the order paid,
// `card_consent_version`, `terms_consent_at` and `terms_consent_version`, and its check
// `payments_consents_check` (ERD §15 rule 112).
//
// As programme-card-consent.spec.ts: each probe first writes the rows the rule admits, so a refusal is
// the rule and not a broken row, then each forbidden one, expecting its SQLSTATE; every probe runs as
// the application role in a transaction that is rolled back.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  SQLSTATE,
  attempt,
  connectAsApplication,
  type Db,
  inRollback,
  insertStatement,
  makeEnrollment,
} from './harness';

let db: Db;

beforeAll(async () => {
  db = await connectAsApplication();
});

afterAll(async () => {
  await db?.end();
});

const AT = '2026-12-15T10:00:00Z';
const BOTH = {
  card_consent_at: AT,
  card_consent_version: '2026-12-13',
  terms_consent_at: AT,
  terms_consent_version: '2026-12',
} as const;

/** A month's order paid by hand, of a fresh enrollment, its amount left to the harness (R-MONEY-6). */
async function tryMonth(
  probe: Db,
  values: Readonly<Record<string, unknown>>,
): Promise<string | null> {
  const { enrollmentId } = await makeEnrollment(probe);
  const { sql, params } = await insertStatement(probe, 'payments', {
    enrollment_id: enrollmentId,
    gateway: 'fake',
    gateway_order_id: `probe_${randomUUID()}`,
    currency: 'EGP',
    status: 'created',
    expires_at: '2026-12-15T10:10:00Z',
    kind: 'instalment',
    instalment_month: 1,
    ...values,
  });
  return attempt(probe, sql, params);
}

describe('the migration 20261215110000_checkout_consents: the catalogue (006:T051)', () => {
  it('adds the three columns NULL-able with no default', async () => {
    const { rows } = await db.query(
      `SELECT column_name AS name, udt_name AS type, is_nullable AS nullable, column_default AS fallback
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'payments'
          AND column_name IN ('card_consent_version', 'terms_consent_at', 'terms_consent_version')
        ORDER BY column_name`,
    );
    expect(rows).toEqual([
      { name: 'card_consent_version', type: 'text', nullable: 'YES', fallback: null },
      { name: 'terms_consent_at', type: 'timestamptz', nullable: 'YES', fallback: null },
      { name: 'terms_consent_version', type: 'text', nullable: 'YES', fallback: null },
    ]);
  });
});

describe('payments_consents_check: both ticks or neither', () => {
  it('admits both ticks, none, and the one consent of before', async () => {
    await inRollback(db, async (probe) => {
      expect(await tryMonth(probe, BOTH)).toBeNull();
      expect(await tryMonth(probe, {})).toBeNull();
      expect(await tryMonth(probe, { card_consent_at: AT })).toBeNull();
    });
  });

  it.each([
    ['the first tick’s version', 'card_consent_version'],
    ['the second tick’s instant', 'terms_consent_at'],
    ['the second tick’s version', 'terms_consent_version'],
    ['the first tick’s instant', 'card_consent_at'],
  ] as const)('refuses the evidence without %s', async (_words, column) => {
    await inRollback(db, async (probe) => {
      expect(await tryMonth(probe, BOTH)).toBeNull();
      expect(await tryMonth(probe, { ...BOTH, [column]: null })).toBe(SQLSTATE.checkViolation);
    });
  });

  it('refuses a blank version and one above 32 characters, in either tick', async () => {
    await inRollback(db, async (probe) => {
      expect(await tryMonth(probe, { ...BOTH, card_consent_version: 'v'.repeat(32) })).toBeNull();
      for (const column of ['card_consent_version', 'terms_consent_version']) {
        for (const version of ['  ', 'v'.repeat(33)]) {
          expect(await tryMonth(probe, { ...BOTH, [column]: version })).toBe(
            SQLSTATE.checkViolation,
          );
        }
      }
    });
  });

  it('refuses the evidence on an automatic charge and on a package’s order (rule 82)', async () => {
    await inRollback(db, async (probe) => {
      expect(await tryMonth(probe, { automatic: true, attempt: 0 })).toBeNull();
      expect(await tryMonth(probe, { ...BOTH, automatic: true, attempt: 0 })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(await tryMonth(probe, { ...BOTH, kind: 'package', instalment_month: null })).toBe(
        SQLSTATE.checkViolation,
      );
    });
  });
});
