// 002:T209 of specs/002-identity/tasks.md (SRS DEC-131; ERD §4 `riwayat`, `teacher_credentials`,
// §15 rule 23 as corrected, changelog row 113; the owner's Q1 (أ) of 2026-12-13 and 2026-12-14 and
// his F2 of 2026-12-13): `20261214100000_riwayat` on a database that already holds credentials.
//
// HOW. As `restore-window-step.spec.ts`: an empty database of this file's own
// (tests/seed/fresh-database.ts) is given, as the owner, every migration before this one in name
// order, each file's text sent whole as `prisma migrate deploy` sends it, after the ledger table they
// name. Then a teacher's credentials are planted: one whose free-text riwaya equals a list name
// exactly, two that only resemble one, and one with none; then this migration's file, read from disk,
// so the spec runs the text that ships.
//
// What it proves: the 20 riwayat in their order with both names and the reading; the link set only
// on the exact match; nothing deleted or changed but the link; `subject_id` nullable; the approved
// unique per subject dropped, so a second approved ijazah of the teacher in the same riwaya is taken.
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
const THIS_MIGRATION = '20261214100000_riwayat';
const PLANTED_AT = '2026-10-10T00:00:00+00:00';
const SUBJECT_ID = '01a1231c-0000-7000-8000-000000000101';
const TEACHER_ID = '01a1231c-0000-7000-8000-0000000a0001';
const DOCUMENT_IDS = [
  '01a1231c-0000-7000-8000-0000000b0001',
  '01a1231c-0000-7000-8000-0000000b0002',
  '01a1231c-0000-7000-8000-0000000b0003',
  '01a1231c-0000-7000-8000-0000000b0004',
  '01a1231c-0000-7000-8000-0000000b0005',
] as const;
const EXACT = '01a1231c-0000-7000-8000-0000000c0001';
const TRAILING_SPACE = '01a1231c-0000-7000-8000-0000000c0002';
const LONGER = '01a1231c-0000-7000-8000-0000000c0003';
const NONE = '01a1231c-0000-7000-8000-0000000c0004';

/** ERD §4's seeded rows, in their order: sort_order, name_ar, name_en, reading_ar, reading_en. */
const RIWAYAT: readonly (readonly [number, string, string, string, string])[] = [
  [1, 'قالون عن نافع', "Qalun from Nafi'", 'نافع', "Nafi'"],
  [2, 'ورش عن نافع', "Warsh from Nafi'", 'نافع', "Nafi'"],
  [3, 'البزي عن ابن كثير', 'al-Bazzi from Ibn Kathir', 'ابن كثير', 'Ibn Kathir'],
  [4, 'قنبل عن ابن كثير', 'Qunbul from Ibn Kathir', 'ابن كثير', 'Ibn Kathir'],
  [5, 'الدوري عن أبي عمرو', 'al-Duri from Abu Amr', 'أبو عمرو', 'Abu Amr'],
  [6, 'السوسي عن أبي عمرو', 'al-Susi from Abu Amr', 'أبو عمرو', 'Abu Amr'],
  [7, 'هشام عن ابن عامر', 'Hisham from Ibn Amir', 'ابن عامر', 'Ibn Amir'],
  [8, 'ابن ذكوان عن ابن عامر', 'Ibn Dhakwan from Ibn Amir', 'ابن عامر', 'Ibn Amir'],
  [9, 'شعبة عن عاصم', "Shu'bah from Asim", 'عاصم', 'Asim'],
  [10, 'حفص عن عاصم', 'Hafs from Asim', 'عاصم', 'Asim'],
  [11, 'خلف عن حمزة', 'Khalaf from Hamzah', 'حمزة', 'Hamzah'],
  [12, 'خلاد عن حمزة', 'Khallad from Hamzah', 'حمزة', 'Hamzah'],
  [13, 'أبو الحارث عن الكسائي', "Abu al-Harith from al-Kisa'i", 'الكسائي', "al-Kisa'i"],
  [14, 'الدوري عن الكسائي', "al-Duri from al-Kisa'i", 'الكسائي', "al-Kisa'i"],
  [15, 'ابن وردان عن أبي جعفر', "Ibn Wardan from Abu Ja'far", 'أبو جعفر', "Abu Ja'far"],
  [16, 'ابن جماز عن أبي جعفر', "Ibn Jammaz from Abu Ja'far", 'أبو جعفر', "Abu Ja'far"],
  [17, 'رويس عن يعقوب', "Ruways from Ya'qub", 'يعقوب', "Ya'qub"],
  [18, 'روح عن يعقوب', "Rawh from Ya'qub", 'يعقوب', "Ya'qub"],
  [19, 'إسحاق عن خلف العاشر', 'Ishaq from Khalaf al-Ashir', 'خلف العاشر', 'Khalaf al-Ashir'],
  [20, 'إدريس عن خلف العاشر', 'Idris from Khalaf al-Ashir', 'خلف العاشر', 'Khalaf al-Ashir'],
];

function scriptOf(directory: string): string {
  return readFileSync(join(migrations, directory, 'migration.sql'), 'utf8');
}

/** Every migration directory that sorts before this one. */
function earlierMigrations(): string[] {
  return readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name < THIS_MIGRATION)
    .map((entry) => entry.name)
    .sort();
}

/** Every credential column but the new link, as text, by id. */
const CREDENTIALS_AS_PLANTED = `
  SELECT id, teacher_user_id, subject_id, document_id, holder_name, riwaya, tariq, status::text,
         review_reason, submitted_with_application, to_json(created_at)#>>'{}' AS created_at,
         to_json(updated_at)#>>'{}' AS updated_at
    FROM teacher_credentials ORDER BY id`;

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
  for (const documentId of DOCUMENT_IDS) {
    await owner.query(
      `INSERT INTO verification_documents (id, user_id, document_type, storage_key_encrypted)
       VALUES ($1, $2, 'credential', '\\x00'::bytea)`,
      [documentId, TEACHER_ID],
    );
  }
  const credentials: readonly (readonly [string, string, string | null, string])[] = [
    [EXACT, DOCUMENT_IDS[0], 'حفص عن عاصم', 'approved'],
    [TRAILING_SPACE, DOCUMENT_IDS[1], 'حفص عن عاصم ', 'rejected'],
    [LONGER, DOCUMENT_IDS[2], 'رواية ورش عن نافع', 'rejected'],
    [NONE, DOCUMENT_IDS[3], null, 'pending'],
  ];
  for (const [id, documentId, riwaya, status] of credentials) {
    await owner.query(
      `INSERT INTO teacher_credentials (id, teacher_user_id, subject_id, document_id, riwaya, status,
                                        submitted_with_application, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6::teacher_credential_status, true, $7, $7)`,
      [id, TEACHER_ID, SUBJECT_ID, documentId, riwaya, status, PLANTED_AT],
    );
  }
}

describe('the riwayat migration on a database that holds credentials (002:T209)', () => {
  let database: FreshDatabase;
  let owner: pg.Client;
  let before: Record<string, unknown>[];

  beforeAll(async () => {
    database = await createEmptyDatabase();
    owner = await connect(database.ownerUrl, 'UTC');
    await owner.query('CREATE TABLE "_prisma_migrations" (id varchar(36) PRIMARY KEY)');
    for (const directory of earlierMigrations()) await owner.query(scriptOf(directory));
    await plant(owner);
    before = (await owner.query<Record<string, unknown>>(CREDENTIALS_AS_PLANTED)).rows;
    await owner.query(scriptOf(THIS_MIGRATION));
  }, MIGRATE_TIMEOUT_MILLISECONDS);

  afterAll(async () => {
    await owner?.end();
    await database?.drop();
  });

  it('holds the 20 riwayat of the ten readings in their order, with both names and the reading', async () => {
    const { rows } = await owner.query<{
      sort_order: number;
      name_ar: string;
      name_en: string;
      reading_ar: string;
      reading_en: string;
    }>(`SELECT sort_order, name_ar, name_en, reading_ar, reading_en FROM riwayat ORDER BY sort_order`);
    expect(
      rows.map((row) => [row.sort_order, row.name_ar, row.name_en, row.reading_ar, row.reading_en]),
    ).toEqual(RIWAYAT);
  });

  it('links the credential whose riwaya equals a list name exactly', async () => {
    const { rows } = await owner.query<{ name_ar: string | null }>(
      `SELECT r.name_ar FROM teacher_credentials c LEFT JOIN riwayat r ON r.id = c.riwaya_id
        WHERE c.id = $1`,
      [EXACT],
    );
    expect(rows).toEqual([{ name_ar: 'حفص عن عاصم' }]);
  });

  it('leaves the link empty where the riwaya only resembles a name, or is absent', async () => {
    const { rows } = await owner.query<{ id: string; riwaya_id: string | null }>(
      `SELECT id, riwaya_id FROM teacher_credentials WHERE id = ANY($1::uuid[]) ORDER BY id`,
      [[TRAILING_SPACE, LONGER, NONE]],
    );
    expect(rows).toEqual([
      { id: TRAILING_SPACE, riwaya_id: null },
      { id: LONGER, riwaya_id: null },
      { id: NONE, riwaya_id: null },
    ]);
  });

  it('deletes nothing and changes nothing on a credential but its link', async () => {
    const { rows } = await owner.query<Record<string, unknown>>(CREDENTIALS_AS_PLANTED);
    expect(rows).toEqual(before);
    expect(rows).toHaveLength(4);
  });

  it('makes subject_id nullable', async () => {
    const { rows } = await owner.query<{ is_nullable: string }>(
      `SELECT is_nullable FROM information_schema.columns
        WHERE table_name = 'teacher_credentials' AND column_name = 'subject_id'`,
    );
    expect(rows).toEqual([{ is_nullable: 'YES' }]);
  });

  it('drops the one-approved-per-subject unique, with none in its place', async () => {
    const { rows } = await owner.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes
        WHERE tablename = 'teacher_credentials' AND indexdef LIKE 'CREATE UNIQUE INDEX%'
        ORDER BY indexname`,
    );
    expect(rows).toEqual([{ indexname: 'teacher_credentials_pkey' }]);
  });

  it('takes a second approved ijazah of the teacher in the same riwaya, with no subject', async () => {
    const insert = await owner.query(
      `INSERT INTO teacher_credentials (teacher_user_id, subject_id, document_id, riwaya_id, status,
                                        submitted_with_application, created_at, updated_at)
       SELECT $1, NULL, $2, id, 'approved', false, $3, $3 FROM riwayat WHERE name_ar = 'حفص عن عاصم'`,
      [TEACHER_ID, DOCUMENT_IDS[4], PLANTED_AT],
    );
    expect(insert.rowCount).toBe(1);
    const { rows } = await owner.query<{ approved: string }>(
      `SELECT count(*)::text AS approved FROM teacher_credentials c JOIN riwayat r ON r.id = c.riwaya_id
        WHERE c.teacher_user_id = $1 AND c.status = 'approved' AND r.name_ar = 'حفص عن عاصم'`,
      [TEACHER_ID],
    );
    expect(rows).toEqual([{ approved: '2' }]);
  });

  it('refuses a link to a riwaya that is not on the list', async () => {
    await expect(
      owner.query(`UPDATE teacher_credentials SET riwaya_id = $1 WHERE id = $2`, [
        '01a1231c-0000-7000-8000-0000000d0001',
        NONE,
      ]),
    ).rejects.toMatchObject({ code: '23503' });
  });
});
