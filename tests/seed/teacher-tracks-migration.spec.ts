// 002:T209 of specs/002-identity/tasks.md (the owner's Q-A2 (a), 2026-12-14; ERD §4
// `teacher_profiles.chosen_tracks`, changelog row 115): `20261214140000_teacher_tracks` on a database
// that already holds a teacher's profile.
//
// HOW. As `riwayat-migration.spec.ts`: an empty database of this file's own, given, as the owner,
// every migration before this one in name order, then a teacher's profile, then this migration's
// file read from disk.
//
// What it proves: the existing profile holds both tracks and is otherwise unchanged; a profile
// written without the column holds both; one or both tracks are kept as written; no track at all
// or one track twice is refused by the database.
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
const THIS_MIGRATION = '20261214140000_teacher_tracks';
const PLANTED_AT = '2026-10-10T00:00:00+00:00';
const TEACHER_ID = '01a1231c-0000-7000-8000-0000000a0001';

function scriptOf(directory: string): string {
  return readFileSync(join(migrations, directory, 'migration.sql'), 'utf8');
}

function earlierMigrations(): string[] {
  return readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name < THIS_MIGRATION)
    .map((entry) => entry.name)
    .sort();
}

const PROFILES = `SELECT user_id, bio, qualification_summary, verification_status::text,
         to_json(updated_at)#>>'{}' AS updated_at FROM teacher_profiles ORDER BY user_id`;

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

const id = (n: number) => `01a1231c-0000-7000-8000-0000000a00${String(n).padStart(2, '0')}`;

describe('the teacher tracks migration on a database that holds a profile (002:T209, Q-A2)', () => {
  let database: FreshDatabase;
  let owner: pg.Client;
  let before: Record<string, unknown>[];

  beforeAll(async () => {
    database = await createEmptyDatabase();
    owner = await connect(database.ownerUrl, 'UTC');
    await owner.query('CREATE TABLE "_prisma_migrations" (id varchar(36) PRIMARY KEY)');
    for (const directory of earlierMigrations()) await owner.query(scriptOf(directory));
    await user(owner, TEACHER_ID);
    await owner.query(
      `INSERT INTO teacher_profiles (user_id, bio, qualification_summary, verification_status,
                                     created_at, updated_at)
       VALUES ($1, '', 'إجازة', 'approved', $2, $2)`,
      [TEACHER_ID, PLANTED_AT],
    );
    before = (await owner.query<Record<string, unknown>>(PROFILES)).rows;
    await owner.query(scriptOf(THIS_MIGRATION));
  }, MIGRATE_TIMEOUT_MILLISECONDS);

  afterAll(async () => {
    await owner?.end();
    await database?.drop();
  });

  it('gives the existing profile both tracks, nothing else changed', async () => {
    expect(await tracksOf(owner, TEACHER_ID)).toBe('{recitation,ijazah_track}');
    expect((await owner.query(PROFILES)).rows).toEqual(before);
  });

  it('gives a profile written without the column both tracks', async () => {
    await profile(owner, id(2));
    expect(await tracksOf(owner, id(2))).toBe('{recitation,ijazah_track}');
  });

  it('keeps one track or both as written', async () => {
    await profile(owner, id(3), '{recitation}');
    await profile(owner, id(4), '{ijazah_track}');
    expect(await tracksOf(owner, id(3))).toBe('{recitation}');
    expect(await tracksOf(owner, id(4))).toBe('{ijazah_track}');
  });

  it('refuses no track at all, one track twice, and three', async () => {
    for (const [n, tracks] of [
      [5, '{}'],
      [6, '{recitation,ijazah_track,recitation}'],
      [7, '{recitation,recitation}'],
    ] as const) {
      await expect(profile(owner, id(n), tracks)).rejects.toMatchObject({
        code: '23514',
        constraint: 'teacher_profiles_chosen_tracks_check',
      });
    }
  });
});
