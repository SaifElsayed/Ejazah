// 003:T135 of specs/003-booking/tasks.md (SRS DEC-131; ERD §4 `packages.credential_id`, changelog
// row 106; the owner's Q5 (a) of 2026-12-12 and F2 of 2026-12-13): `20261214110000_package_credential`
// on a database that already holds a package.
//
// HOW. As `riwayat-migration.spec.ts`: an empty database of this file's own, given, as the owner,
// every migration before this one in name order (T209's `20261214100000_riwayat` included), then a
// teacher with one approved ijazah and an old package, then this migration's file read from disk.
//
// What it proves: the old package kept as it was, its link NULL; an ijazah-track package names the
// teacher's ijazah; a link to no credential, and a link on a recitation package, refused by the
// database; the link's foreign-key index.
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
const THIS_MIGRATION = '20261214110000_package_credential';
const PLANTED_AT = '2026-10-10T00:00:00+00:00';
const SUBJECT_ID = '01a1231c-0000-7000-8000-000000000101';
const TEACHER_ID = '01a1231c-0000-7000-8000-0000000a0001';
const DOCUMENT_ID = '01a1231c-0000-7000-8000-0000000b0001';
const CREDENTIAL_ID = '01a1231c-0000-7000-8000-0000000c0001';
const OLD_PACKAGE = '01a1231c-0000-7000-8000-0000000e0001';

function scriptOf(directory: string): string {
  return readFileSync(join(migrations, directory, 'migration.sql'), 'utf8');
}

function earlierMigrations(): string[] {
  return readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name < THIS_MIGRATION)
    .map((entry) => entry.name)
    .sort();
}

const PACKAGES_AS_PLANTED = `
  SELECT id, teacher_user_id, subject_id, session_count, session_duration_minutes,
         price_piasters::text, track::text, is_programme, is_active,
         to_json(updated_at)#>>'{}' AS updated_at
    FROM packages ORDER BY id`;

/** A programme package of the track, with the credential named, or none. */
function programmePackage(track: 'ijazah_track' | 'recitation', credentialId: string | null) {
  return {
    text: `INSERT INTO packages (teacher_user_id, subject_id, track, is_programme, price_30_piasters,
                                 price_45_piasters, price_60_piasters, is_active, credential_id,
                                 created_at, updated_at)
           VALUES ($1, $2, $3::package_track, true, 10000, 15000, 20000, true, $4, $5, $5)`,
    values: [TEACHER_ID, SUBJECT_ID, track, credentialId, PLANTED_AT],
  };
}

async function plant(owner: pg.Client): Promise<void> {
  await owner.query(
    `INSERT INTO subjects (id, name_ar, name_en, is_active, created_at, updated_at)
     VALUES ($1, 'القرآن الكريم', 'Qur''an', true, $2, $2)`,
    [SUBJECT_ID, PLANTED_AT],
  );
  await owner.query(
    `INSERT INTO users (id, email, gender, date_of_birth, display_name, preferred_language, timezone,
                        account_status, created_at, updated_at)
     VALUES ($1, 'teacher@ijazah.invalid', 'male', '1980-01-01', 'Teacher', 'ar', 'Africa/Cairo',
             'active', $2, $2)`,
    [TEACHER_ID, PLANTED_AT],
  );
  await owner.query(
    `INSERT INTO verification_documents (id, user_id, document_type, storage_key_encrypted)
     VALUES ($1, $2, 'credential', '\\x00'::bytea)`,
    [DOCUMENT_ID, TEACHER_ID],
  );
  await owner.query(
    `INSERT INTO teacher_credentials (id, teacher_user_id, document_id, riwaya_id, status,
                                      submitted_with_application, created_at, updated_at)
     SELECT $1, $2, $3, id, 'approved', true, $4, $4 FROM riwayat WHERE sort_order = 10`,
    [CREDENTIAL_ID, TEACHER_ID, DOCUMENT_ID, PLANTED_AT],
  );
  await owner.query(
    `INSERT INTO packages (id, teacher_user_id, subject_id, session_count, session_duration_minutes,
                           price_piasters, track, is_active, created_at, updated_at)
     VALUES ($1, $2, $3, 8, 30, 80000, 'ijazah_track', true, $4, $4)`,
    [OLD_PACKAGE, TEACHER_ID, SUBJECT_ID, PLANTED_AT],
  );
}

describe('the package credential migration on a database that holds a package (003:T135)', () => {
  let database: FreshDatabase;
  let owner: pg.Client;
  let before: Record<string, unknown>[];

  beforeAll(async () => {
    database = await createEmptyDatabase();
    owner = await connect(database.ownerUrl, 'UTC');
    await owner.query('CREATE TABLE "_prisma_migrations" (id varchar(36) PRIMARY KEY)');
    for (const directory of earlierMigrations()) await owner.query(scriptOf(directory));
    await plant(owner);
    before = (await owner.query<Record<string, unknown>>(PACKAGES_AS_PLANTED)).rows;
    await owner.query(scriptOf(THIS_MIGRATION));
  }, MIGRATE_TIMEOUT_MILLISECONDS);

  afterAll(async () => {
    await owner?.end();
    await database?.drop();
  });

  it('keeps the old package as it was, its link NULL', async () => {
    expect((await owner.query(PACKAGES_AS_PLANTED)).rows).toEqual(before);
    const { rows } = await owner.query<{ credential_id: string | null }>(
      `SELECT credential_id FROM packages WHERE id = $1`,
      [OLD_PACKAGE],
    );
    expect(rows).toEqual([{ credential_id: null }]);
  });

  it('takes an ijazah-track package naming the teacher’s ijazah, and a recitation one naming none', async () => {
    expect((await owner.query(programmePackage('ijazah_track', CREDENTIAL_ID))).rowCount).toBe(1);
    expect((await owner.query(programmePackage('recitation', null))).rowCount).toBe(1);
  });

  it('refuses a link to a credential that does not exist', async () => {
    await expect(
      owner.query(programmePackage('ijazah_track', '01a1231c-0000-7000-8000-0000000d0001')),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('refuses a credential on a recitation package', async () => {
    await expect(owner.query(programmePackage('recitation', CREDENTIAL_ID))).rejects.toMatchObject({
      code: '23514',
      constraint: 'packages_credential_track_check',
    });
  });

  it('indexes the link, as every foreign key (ERD §14)', async () => {
    const { rows } = await owner.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE indexname = 'packages_credential_id_idx'`,
    );
    expect(rows).toEqual([
      {
        indexdef:
          'CREATE INDEX packages_credential_id_idx ON public.packages USING btree (credential_id)',
      },
    ]);
  });
});
