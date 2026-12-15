// 006:T049 of specs/006-programme/tasks.md (R4; SRS DEC-140; FR-796 as amended, FR-801; ERD §5
// `assessment_notes`, `assessment_note_edits`, changelog row 118, §15 rules 109 and 110):
// `20261215100000_assessment_notes_pair` on a database that already holds offers.
//
// HOW. As `package-credential-migration.spec.ts`: an empty database of this file's own, given, as the
// owner, every migration before this one in name order, then offers of several pairs, then this
// migration's file read from disk. The probes run as the application role.
//
// What it proves:
//   - THE BACK-FILL: each pair and track takes the text of its latest offer whose notes are set, as
//     the prefill read it until now (`pairLastNotesOf`): the latest `offered_at`, the higher
//     enrollment id on a tie, a soft-deleted enrollment left out, a deleted account's programme
//     kept; never across pairs or tracks; `edited_at` that offer's instant; no edit row; every
//     programme's own copy unchanged;
//   - RULES 109 AND 110: one row per pair and track, two different people, both tables' texts 1 to
//     1,000 characters and not blank, an edit that changes something, the foreign keys RESTRICT;
//   - RULE 111: the hide's instant, administrator and reason together or none, its reason 1 to 1,000
//     characters and not blank; no back-filled text is hidden;
//   - THE PRIVILEGES: the application role changes the text, its instant and the hide alone, and can neither
//     delete nor truncate; of the edits it can change nothing.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  attempt,
  enrollmentValues,
  inRollback,
  insertRow,
  insertStatement,
  makeAdmin,
  makeOffer,
  makeUser,
  SQLSTATE,
} from '../db-integrity/harness';
import {
  MIGRATE_TIMEOUT_MILLISECONDS,
  connect,
  createEmptyDatabase,
  type FreshDatabase,
} from './fresh-database';

const root = join(__dirname, '..', '..');
const migrations = join(root, 'prisma', 'migrations');
const THIS_MIGRATION = '20261215100000_assessment_notes_pair';

type Track = 'ijazah_track' | 'recitation';
type Offer = Awaited<ReturnType<typeof makeOffer>>;

function scriptOf(directory: string): string {
  return readFileSync(join(migrations, directory, 'migration.sql'), 'utf8');
}

function earlierMigrations(): string[] {
  return readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name < THIS_MIGRATION)
    .map((entry) => entry.name)
    .sort();
}

const enrollmentId = (n: number) => `01a1231c-0000-7000-8000-${String(n).padStart(12, '0')}`;

/** A programme of the pair on `track`, its offer's notes and instant when given. */
async function programme(
  owner: pg.Client,
  {
    id,
    offer,
    studentId,
    track,
    notes,
    offeredAt,
    softDeleted = false,
  }: {
    readonly id: string;
    readonly offer: Offer;
    readonly studentId: string;
    readonly track: Track;
    readonly notes: string | null;
    readonly offeredAt: string | null;
    readonly softDeleted?: boolean;
  },
): Promise<void> {
  await insertRow(owner, 'enrollments', {
    ...enrollmentValues(offer, studentId),
    id,
    status: 'cancelled',
    cancellation_reason: 'programme_stopped',
    snapshot_track: track,
    ...(softDeleted ? { deleted_at: '2026-12-01T00:00:00Z' } : {}),
  });
  const { sql, params } = await insertStatement(owner, 'programmes', {
    enrollment_id: id,
    state: 'closed',
    closed_at: '2026-12-01T00:00:00Z',
    track,
    teacher_share_percent: 70,
    assessment_teacher_percent: 70,
    half_release_percent: track === 'ijazah_track' ? 25 : null,
    offered_at: offeredAt,
    assessment_notes: notes,
  });
  await owner.query(sql.replace(' RETURNING id', ''), params);
}

const NOTES_OF = `
  SELECT student_user_id, teacher_user_id, track::text, notes,
         to_char(edited_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS edited_at
    FROM assessment_notes WHERE student_user_id = $1 ORDER BY teacher_user_id, track::text`;

const PROGRAMMES = `
  SELECT enrollment_id, state::text, assessment_notes, offered_at::text FROM programmes
   ORDER BY enrollment_id`;

describe('the assessment notes of a pair, on a database that holds offers (006:T049)', () => {
  let database: FreshDatabase;
  let owner: pg.Client;
  let application: pg.Client;
  let first: Offer;
  let second: Offer;
  let ahmad: string;
  let omar: string;
  let deleted: string;
  let untouched: string;
  let before: Record<string, unknown>[];

  beforeAll(async () => {
    database = await createEmptyDatabase();
    owner = await connect(database.ownerUrl, 'UTC');
    await owner.query('CREATE TABLE "_prisma_migrations" (id varchar(36) PRIMARY KEY)');
    for (const directory of earlierMigrations()) await owner.query(scriptOf(directory));
    first = await makeOffer(owner);
    second = await makeOffer(owner);
    ahmad = await makeUser(owner);
    omar = await makeUser(owner);
    deleted = await makeUser(owner);
    untouched = await makeUser(owner);
    const rows: Parameters<typeof programme>[1][] = [
      // Ahmad with the first teacher, ijazah: two offers, the later one's text stands, though its
      // enrollment's id is the lower.
      {
        id: enrollmentId(2),
        offer: first,
        studentId: ahmad,
        track: 'ijazah_track',
        notes: 'الإجازة، الأقدم',
        offeredAt: '2026-10-01T09:00:00Z',
      },
      {
        id: enrollmentId(1),
        offer: first,
        studentId: ahmad,
        track: 'ijazah_track',
        notes: 'الإجازة، الأحدث',
        offeredAt: '2026-10-05T09:00:00Z',
      },
      // Later still, with no notes: never the text.
      {
        id: enrollmentId(3),
        offer: first,
        studentId: ahmad,
        track: 'ijazah_track',
        notes: null,
        offeredAt: null,
      },
      // Later still, soft-deleted: left out.
      {
        id: enrollmentId(4),
        offer: first,
        studentId: ahmad,
        track: 'ijazah_track',
        notes: 'محذوفة',
        offeredAt: '2026-10-09T09:00:00Z',
        softDeleted: true,
      },
      // The same pair's other track: its own text.
      {
        id: enrollmentId(5),
        offer: first,
        studentId: ahmad,
        track: 'recitation',
        notes: 'الحفظ',
        offeredAt: '2026-10-07T09:00:00Z',
      },
      // Ahmad with another teacher.
      {
        id: enrollmentId(6),
        offer: second,
        studentId: ahmad,
        track: 'ijazah_track',
        notes: 'عند شيخ آخر',
        offeredAt: '2026-10-08T09:00:00Z',
      },
      // Omar with the first teacher: two offers at one instant, the higher enrollment id's stands.
      {
        id: enrollmentId(8),
        offer: first,
        studentId: omar,
        track: 'ijazah_track',
        notes: 'عمر، الأعلى',
        offeredAt: '2026-10-03T09:00:00Z',
      },
      {
        id: enrollmentId(7),
        offer: first,
        studentId: omar,
        track: 'ijazah_track',
        notes: 'عمر، الأدنى',
        offeredAt: '2026-10-03T09:00:00Z',
      },
      // An account deleted since.
      {
        id: enrollmentId(9),
        offer: first,
        studentId: deleted,
        track: 'recitation',
        notes: 'حساب محذوف',
        offeredAt: '2026-10-04T09:00:00Z',
      },
      // No notes, and a soft-deleted one alone: no row.
      {
        id: enrollmentId(10),
        offer: first,
        studentId: untouched,
        track: 'ijazah_track',
        notes: null,
        offeredAt: null,
      },
      {
        id: enrollmentId(11),
        offer: first,
        studentId: untouched,
        track: 'recitation',
        notes: 'محذوفة',
        offeredAt: '2026-10-04T09:00:00Z',
        softDeleted: true,
      },
    ];
    for (const row of rows) await programme(owner, row);
    await owner.query(
      `UPDATE users SET deleted_at = now(), email = NULL, phone = NULL, display_name = NULL WHERE id = $1`,
      [deleted],
    );
    before = (await owner.query<Record<string, unknown>>(PROGRAMMES)).rows;
    await owner.query(scriptOf(THIS_MIGRATION));
    application = await connect(database.applicationUrl);
  }, MIGRATE_TIMEOUT_MILLISECONDS);

  afterAll(async () => {
    await application?.end();
    await owner?.end();
    await database?.drop();
  });

  it('gives each pair and track its latest offer’s text, dated by that offer', async () => {
    const { rows } = await owner.query<Record<string, string>>(NOTES_OF, [ahmad]);
    const of = (offer: Offer, track: Track) =>
      rows.find((row) => row['teacher_user_id'] === offer.teacherId && row['track'] === track);
    expect(rows).toHaveLength(3);
    expect(of(first, 'ijazah_track')).toMatchObject({
      notes: 'الإجازة، الأحدث',
      edited_at: '2026-10-05T09:00:00Z',
    });
    expect(of(first, 'recitation')).toMatchObject({
      notes: 'الحفظ',
      edited_at: '2026-10-07T09:00:00Z',
    });
    expect(of(second, 'ijazah_track')).toMatchObject({
      notes: 'عند شيخ آخر',
      edited_at: '2026-10-08T09:00:00Z',
    });
  });

  it('takes the higher enrollment id’s on two offers at one instant', async () => {
    const { rows } = await owner.query<Record<string, string>>(NOTES_OF, [omar]);
    expect(rows.map(({ notes }) => notes)).toEqual(['عمر، الأعلى']);
  });

  it('keeps a deleted account’s, and writes nothing for no notes or a soft-deleted enrollment alone', async () => {
    const { rows } = await owner.query<Record<string, string>>(NOTES_OF, [deleted]);
    expect(rows.map(({ notes, track }) => [notes, track])).toEqual([['حساب محذوف', 'recitation']]);
    expect((await owner.query(NOTES_OF, [untouched])).rows).toEqual([]);
  });

  it('writes no edit, and leaves every programme’s own copy as sent', async () => {
    const { rows } = await owner.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM assessment_note_edits',
    );
    expect(rows).toEqual([{ n: '0' }]);
    expect((await owner.query(PROGRAMMES)).rows).toEqual(before);
  });

  /** A pair's notes by hand, refused with a SQLSTATE or null when written. */
  const tryNotes = async (db: pg.Client, values: Readonly<Record<string, unknown>> = {}) => {
    const { sql, params } = await insertStatement(db, 'assessment_notes', {
      student_user_id: omar,
      teacher_user_id: second.teacherId,
      track: 'recitation',
      notes: 'نص',
      edited_at: '2026-12-15T09:00:00Z',
      ...values,
    });
    return attempt(db, sql, params);
  };

  it('holds rule 109: one row per pair and track, two people, a text of 1 to 1,000 characters', async () => {
    await inRollback(application, async (db) => {
      expect(await tryNotes(db, { notes: 'ا'.repeat(1000) })).toBeNull();
      expect(await tryNotes(db)).toBe(SQLSTATE.uniqueViolation);
      expect(await tryNotes(db, { track: 'ijazah_track', notes: 'ا' })).toBeNull();
    });
    await inRollback(application, async (db) => {
      expect(await tryNotes(db, { notes: 'ا'.repeat(1001) })).toBe(SQLSTATE.checkViolation);
      expect(await tryNotes(db, { notes: '   ' })).toBe(SQLSTATE.checkViolation);
      expect(await tryNotes(db, { student_user_id: second.teacherId })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(await tryNotes(db)).toBeNull();
    });
  });

  it('holds rule 110: both texts under the same rule, and never an edit that changes nothing', async () => {
    await inRollback(application, async (db) => {
      const noteId = (await db.query<{ id: string }>('SELECT id FROM assessment_notes LIMIT 1'))
        .rows[0]?.id;
      const tryEdit = async (
        old_notes: string | null,
        new_notes: string,
        old_hidden_at: string | null = null,
      ) => {
        const { sql, params } = await insertStatement(db, 'assessment_note_edits', {
          assessment_note_id: noteId,
          old_notes,
          new_notes,
          edited_at: '2026-12-15T09:00:00Z',
          old_hidden_at,
        });
        return attempt(db, sql, params);
      };
      const longest = 'ا'.repeat(1000);
      expect(await tryEdit(null, longest)).toBeNull();
      expect(await tryEdit(longest, 'ب')).toBeNull();
      expect(await tryEdit('ب', `${longest}ا`)).toBe(SQLSTATE.checkViolation);
      expect(await tryEdit(`${longest}ا`, 'ب')).toBe(SQLSTATE.checkViolation);
      expect(await tryEdit('ب', ' ')).toBe(SQLSTATE.checkViolation);
      expect(await tryEdit(' ', 'ب')).toBe(SQLSTATE.checkViolation);
      expect(await tryEdit('ب', 'ب')).toBe(SQLSTATE.checkViolation);
      // The text before may have stood hidden; the first text had none before it.
      expect(await tryEdit('ب', 'ت', '2026-12-14T09:00:00Z')).toBeNull();
      expect(await tryEdit(null, 'ت', '2026-12-14T09:00:00Z')).toBe(SQLSTATE.checkViolation);
    });
  });

  it('holds rule 111: a hide’s instant, administrator and reason together or none', async () => {
    const { rows } = await owner.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM assessment_notes WHERE hidden_at IS NOT NULL',
    );
    expect(rows).toEqual([{ n: '0' }]);
    const adminId = await makeAdmin(owner);
    await inRollback(application, async (db) => {
      const hide = (at: string | null, by: string | null, reason: string | null) =>
        attempt(
          db,
          'UPDATE assessment_notes SET hidden_at = $1, hidden_by_admin_id = $2, hide_reason = $3',
          [at, by, reason],
        );
      const at = '2026-12-15T10:00:00Z';
      expect(await hide(at, adminId, 'ألفاظ مسيئة')).toBeNull();
      expect(await hide(null, null, null)).toBeNull();
      expect(await hide(at, adminId, 'ا'.repeat(1000))).toBeNull();
      for (const [hiddenAt, by, reason] of [
        [at, adminId, null],
        [at, null, 'سبب'],
        [null, adminId, 'سبب'],
        [at, null, null],
        [at, adminId, '  '],
        [at, adminId, 'ا'.repeat(1001)],
      ] as const) {
        expect(await hide(hiddenAt, by, reason), JSON.stringify([hiddenAt, by, reason])).toBe(
          SQLSTATE.checkViolation,
        );
      }
    });
  });

  it('keeps the rows: RESTRICT on every foreign key, on delete and update', async () => {
    const { rows } = await owner.query<{ name: string; del: string; upd: string }>(
      `SELECT conname AS name, confdeltype::text AS del, confupdtype::text AS upd FROM pg_constraint
        WHERE contype = 'f' AND conrelid IN ('assessment_notes'::regclass, 'assessment_note_edits'::regclass)
        ORDER BY conname`,
    );
    expect(rows).toEqual(
      [
        'assessment_note_edits_assessment_note_id_fkey',
        'assessment_notes_hidden_by_admin_id_fkey',
        'assessment_notes_student_user_id_fkey',
        'assessment_notes_teacher_user_id_fkey',
      ].map((name) => ({ name, del: 'r', upd: 'r' })),
    );
  });

  it('lets the application role change the text, its instant and the hide alone, and remove nothing', async () => {
    await inRollback(application, async (db) => {
      expect(
        await attempt(db, `UPDATE assessment_notes SET notes = 'نص جديد', edited_at = now()`),
      ).toBeNull();
      for (const refused of [
        `UPDATE assessment_notes SET track = 'recitation'`,
        `UPDATE assessment_notes SET teacher_user_id = student_user_id`,
        'DELETE FROM assessment_notes',
        'TRUNCATE assessment_notes CASCADE',
        `UPDATE assessment_note_edits SET new_notes = 'نص'`,
        'DELETE FROM assessment_note_edits',
        'TRUNCATE assessment_note_edits',
      ]) {
        expect(await attempt(db, refused), refused).toBe(SQLSTATE.insufficientPrivilege);
      }
    });
  });
});
