// 006:T046 (B-MW; SRS DEC-128; ERD changelog row 97, §15 rule 101, rule 78 as amended; FR-797; the
// owner's §I 47) — the migration `<stamp>_assessment_notes`:
//
//   - THE BACK-FILL, as the migration writes it, over a temporary `programmes` that shadows the real
//     one in this transaction: each row's notes are the set ones of `level`, `readiness` and
//     `expected_length`, joined by a line break in that order; none set, NULL; no row deleted;
//   - THE STOP: the migration refuses to go on when a joined text is above 1,000 characters, and goes
//     on at exactly 1,000;
//   - RULE 101 over the real table: `assessment_notes` NULL, or 1 to 1,000 characters and not blank
//     (`programmes_assessment_notes_check`);
//   - RULE 78 AS AMENDED: the three columns and `programmes_offer_words_check` are gone.
//
// As the other schema specs: each probe first writes the rows the rule admits, so a refusal is the
// rule and not a broken row; every probe runs as the application role in a rolled-back transaction.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  attempt,
  connectAsApplication,
  type Db,
  inRollback,
  insertStatement,
  makeEnrollment,
  SQLSTATE,
} from './harness';

/** PostgreSQL's `raise_exception`, the migration's own stop. */
const RAISE_EXCEPTION = 'P0001';

let db: Db;

beforeAll(async () => {
  db = await connectAsApplication();
});

afterAll(async () => {
  await db?.end();
});

/** The migration's own text: its back-fill and its stop are run as written. */
function migrationText(): string {
  const root = join(import.meta.dirname, '../../prisma/migrations');
  const folder = readdirSync(root).find((name) => name.endsWith('_assessment_notes'));
  if (folder === undefined) throw new Error('No migration named <stamp>_assessment_notes');
  return readFileSync(join(root, folder, 'migration.sql'), 'utf8');
}

function statementOf(pattern: RegExp): string {
  const found = migrationText().match(pattern);
  if (found === null) {
    throw new Error(`The migration holds no statement matching ${String(pattern)}`);
  }
  return found[0];
}

const STOP = /DO \$\$[\s\S]*?\$\$;/;
const BACKFILL = /UPDATE "programmes"[\s\S]*?;/;

/** A temporary `programmes` with the columns the back-fill reads and writes. */
async function shadowProgrammes(probe: Db): Promise<void> {
  await probe.query(`CREATE TEMPORARY TABLE programmes (
      enrollment_id text PRIMARY KEY, level text, readiness text, expected_length text,
      assessment_notes text) ON COMMIT DROP`);
}

async function plant(
  probe: Db,
  id: string,
  words: { level?: string; readiness?: string; expectedLength?: string },
): Promise<void> {
  await probe.query(
    `INSERT INTO pg_temp.programmes (enrollment_id, level, readiness, expected_length)
     VALUES ($1, $2, $3, $4)`,
    [id, words.level ?? null, words.readiness ?? null, words.expectedLength ?? null],
  );
}

async function notesOf(probe: Db): Promise<Record<string, string | null>> {
  const { rows } = await probe.query<{ enrollment_id: string; assessment_notes: string | null }>(
    'SELECT enrollment_id, assessment_notes FROM pg_temp.programmes ORDER BY enrollment_id',
  );
  return Object.fromEntries(rows.map((row) => [row.enrollment_id, row.assessment_notes]));
}

describe('the back-fill: the set words joined by a line break, in order (FR-797)', () => {
  it('joins the three, skips the ones not set, leaves NULL where none is set, and deletes no row', async () => {
    await inRollback(db, async (probe) => {
      await shadowProgrammes(probe);
      await plant(probe, 'a-all', { level: 'جزء عم', readiness: 'جاهز', expectedLength: 'سنة' });
      await plant(probe, 'b-two', { level: 'جزء عم', expectedLength: 'سنة' });
      await plant(probe, 'c-one', { readiness: 'جاهز' });
      await plant(probe, 'd-none', {});
      await probe.query(statementOf(STOP));
      await probe.query(statementOf(BACKFILL));
      expect(await notesOf(probe)).toEqual({
        'a-all': 'جزء عم\nجاهز\nسنة',
        'b-two': 'جزء عم\nسنة',
        'c-one': 'جاهز',
        'd-none': null,
      });
    });
  });

  it('goes on at a joined text of exactly 1,000 characters', async () => {
    await inRollback(db, async (probe) => {
      await shadowProgrammes(probe);
      // 500 + 1 + 499 = 1,000 with the line break.
      await plant(probe, 'edge', { level: 'ا'.repeat(500), readiness: 'ب'.repeat(499) });
      expect(await attempt(probe, statementOf(STOP))).toBeNull();
      await probe.query(statementOf(BACKFILL));
      expect((await notesOf(probe))['edge']).toHaveLength(1000);
    });
  });

  it('stops above 1,000 characters, writing nothing', async () => {
    await inRollback(db, async (probe) => {
      await shadowProgrammes(probe);
      // 500 + 1 + 500 = 1,001 with the line break.
      await plant(probe, 'over', { level: 'ا'.repeat(500), expectedLength: 'ب'.repeat(500) });
      await plant(probe, 'fine', { level: 'جزء عم' });
      expect(await attempt(probe, statementOf(STOP))).toBe(RAISE_EXCEPTION);
      expect(await notesOf(probe)).toEqual({ fine: null, over: null });
    });
  });
});

/** A programme of a fresh ijazah-track enrollment, with the columns given. */
async function tryProgramme(
  probe: Db,
  values: Readonly<Record<string, unknown>>,
): Promise<string | null> {
  const { enrollmentId } = await makeEnrollment(probe);
  await probe.query(`UPDATE enrollments SET snapshot_track = 'ijazah_track' WHERE id = $1`, [
    enrollmentId,
  ]);
  const { sql, params } = await insertStatement(probe, 'programmes', {
    enrollment_id: enrollmentId,
    state: 'offered',
    offered_at: '2026-12-03T09:00:00Z',
    month_count: 10,
    track: 'ijazah_track',
    teacher_share_percent: 70,
    assessment_teacher_percent: 70,
    half_release_percent: 25,
    ...values,
  });
  return attempt(probe, sql.replace(/\s+RETURNING\s+id\s*$/i, ''), params);
}

describe('rule 101: the notes NULL, or 1 to 1,000 characters and not blank', () => {
  it('admits NULL, 1 and 1,000 characters, and refuses empty, blank and 1,001', async () => {
    await inRollback(db, async (probe) => {
      expect(await tryProgramme(probe, { state: 'awaiting_offer', offered_at: null, month_count: null })).toBeNull();
      expect(await tryProgramme(probe, { assessment_notes: 'ا' })).toBeNull();
      expect(await tryProgramme(probe, { assessment_notes: 'ا'.repeat(1000) })).toBeNull();
      for (const notes of ['', '   ', 'ا'.repeat(1001)]) {
        expect(await tryProgramme(probe, { assessment_notes: notes })).toBe(
          SQLSTATE.checkViolation,
        );
      }
    });
  });
});

describe('rule 78 as amended: the three columns and their check are gone', () => {
  it('has no level, readiness or expected_length, no programmes_offer_words_check, and the new check', async () => {
    const { rows: columns } = await db.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'programmes'
          AND column_name IN ('level', 'readiness', 'expected_length', 'assessment_notes')`,
    );
    expect(columns.map(({ column_name }) => column_name)).toEqual(['assessment_notes']);
    const { rows: checks } = await db.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint
        WHERE conrelid = 'public.programmes'::regclass
          AND conname IN ('programmes_offer_words_check', 'programmes_assessment_notes_check')`,
    );
    expect(checks.map(({ conname }) => conname)).toEqual(['programmes_assessment_notes_check']);
  });
});
