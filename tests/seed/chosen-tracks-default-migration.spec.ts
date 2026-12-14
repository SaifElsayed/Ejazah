// PR #174 r1 Major A1 (002:T209; the owner's «ب» of 2026-12-14, `r3\owner-answers.md`; ERD §4
// `teacher_profiles.chosen_tracks`, changelog row 117): `20261214160000_chosen_tracks_default` puts the
// column back on the approved DDL, `DEFAULT '{}'`, on a database that already holds a profile.
//
// HOW. As `teacher-tracks-migration.spec.ts`: an empty database of this file's own, given, as the
// owner, every migration before this one in name order, then a teacher's profile, then this
// migration and every later one, read from disk.
//
// What it proves: the existing profile keeps both tracks and is otherwise unchanged; a profile
// written without the column is refused by the one-or-two check (it fails closed); one naming its
// tracks is kept as written.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MIGRATE_TIMEOUT_MILLISECONDS,
  connect,
  createEmptyDatabase,
  type FreshDatabase,
} from './fresh-database';

const root = join(__dirname, '..', '..');
const migrations = join(root, 'prisma', 'migrations');
const THIS_MIGRATION = '20261214160000_chosen_tracks_default';
const PLANTED_AT = '2026-10-10T00:00:00+00:00';
const TEACHER_ID = '01a1231c-0000-7000-8000-0000000b0001';

function scriptOf(directory: string): string {
  return readFileSync(join(migrations, directory, 'migration.sql'), 'utf8');
}

function migrationsWhere(keep: (name: string) => boolean): string[] {
  return readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && keep(entry.name))
    .map((entry) => entry.name)
    .sort();
}

const PROFILES = `SELECT user_id, bio, qualification_summary, verification_status::text,
         chosen_tracks::text AS tracks, to_json(updated_at)#>>'{}' AS updated_at
    FROM teacher_profiles ORDER BY user_id`;

async function user(owner: pg.Client, id: string): Promise<void> {
  await owner.query(
    `INSERT INTO users (id, email, gender, date_of_birth, display_name, preferred_language, timezone,
                        account_status, created_at, updated_at)
     VALUES ($1, $3, 'male', '1980-01-01', 'Teacher', 'ar', 'Africa/Cairo',
             'active', $2, $2)`,
    [id, PLANTED_AT, `${id}@ijazah.invalid`],
  );
}

/** A profile of a fresh teacher, with the tracks given or without the column. */
async function profile(owner: pg.Client, id: string, tracks?: string): Promise<void> {
  await user(owner, id);
  await owner.query(
    `INSERT INTO teacher_profiles (user_id, bio, qualification_summary, verification_status,
                                   created_at, updated_at${tracks === undefined ? '' : ', chosen_tracks'})
     VALUES ($1, '', 'إجازة', 'pending', $2, $2${tracks === undefined ? '' : ', $3::package_track[]'})`,
    tracks === undefined ? [id, PLANTED_AT] : [id, PLANTED_AT, tracks],
  );
}

async function tracksOf(owner: pg.Client, id: string): Promise<string> {
  const { rows } = await owner.query<{ tracks: string }>(
    `SELECT chosen_tracks::text AS tracks FROM teacher_profiles WHERE user_id = $1`,
    [id],
  );
  return rows[0]?.tracks ?? 'none';
}

const id = (n: number) => `01a1231c-0000-7000-8000-0000000b00${String(n).padStart(2, '0')}`;

describe('the chosen tracks default put back on the approved DDL (002:T209, PR #174 r1 A1)', () => {
  let database: FreshDatabase;
  let owner: pg.Client;
  let before: Record<string, unknown>[];

  beforeAll(async () => {
    database = await createEmptyDatabase();
    owner = await connect(database.ownerUrl, 'UTC');
    await owner.query('CREATE TABLE "_prisma_migrations" (id varchar(36) PRIMARY KEY)');
    for (const directory of migrationsWhere((name) => name < THIS_MIGRATION)) {
      await owner.query(scriptOf(directory));
    }
    await user(owner, TEACHER_ID);
    await owner.query(
      `INSERT INTO teacher_profiles (user_id, bio, qualification_summary, verification_status,
                                     created_at, updated_at, chosen_tracks)
       VALUES ($1, '', 'إجازة', 'approved', $2, $2, '{recitation,ijazah_track}')`,
      [TEACHER_ID, PLANTED_AT],
    );
    before = (await owner.query<Record<string, unknown>>(PROFILES)).rows;
    for (const directory of migrationsWhere((name) => name >= THIS_MIGRATION)) {
      await owner.query(scriptOf(directory));
    }
  }, MIGRATE_TIMEOUT_MILLISECONDS);

  afterAll(async () => {
    await owner?.end();
    await database?.drop();
  });

  it('keeps the existing profile’s both tracks, nothing else changed', async () => {
    expect(await tracksOf(owner, TEACHER_ID)).toBe('{recitation,ijazah_track}');
    expect((await owner.query(PROFILES)).rows).toEqual(before);
  });

  it('refuses a profile written without the tracks: the default is none, which the check refuses', async () => {
    await expect(profile(owner, id(2))).rejects.toMatchObject({
      code: '23514',
      constraint: 'teacher_profiles_chosen_tracks_check',
    });
    expect(await tracksOf(owner, id(2))).toBe('none');
  });

  it('keeps one track or both as written', async () => {
    await profile(owner, id(3), '{recitation}');
    await profile(owner, id(4), '{recitation,ijazah_track}');
    expect(await tracksOf(owner, id(3))).toBe('{recitation}');
    expect(await tracksOf(owner, id(4))).toBe('{recitation,ijazah_track}');
  });
});
