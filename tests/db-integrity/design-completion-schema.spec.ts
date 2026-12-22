// Batch DC-B (T242, T247, T248 of specs/002-identity/tasks.md; ERD changelog rows 132 to 134, §15
// rules 126 to 128) — its three migrations over the real tables:
//
//   - RULE 126: `teacher_profiles.years_teaching` NULL or 0 to 60, NULL where it is not written;
//   - RULE 127: the redo's held time on `programmes`: its four columns together, only on a claim, a
//     claim without it admitted (one made before it); its make-up time must exist and is kept while
//     named; two claims may name one occurrence (no unique index: the move request's reason);
//   - RULE 128: `chat_messages.attachment_size_bytes` NULL or above zero, only beside the key; a file
//     without a size admitted (one sent before it); the purge nulls the size with the name and the
//     type, and a size left behind refuses the key's clearing.
//
// As the other schema specs: each probe first writes the rows the rule admits, so a refusal is the
// rule and not a broken row; every probe runs as the application role in a rolled-back transaction,
// so it also proves that role may write each new column.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  attempt,
  connectAsApplication,
  type Db,
  inRollback,
  insertRow,
  insertStatement,
  makeEnrollment,
  makeSession,
  makeUser,
  SQLSTATE,
} from './harness';

const FOREIGN_KEY_VIOLATION = '23503';

let db: Db;

beforeAll(async () => {
  db = await connectAsApplication();
});

afterAll(async () => {
  await db?.end();
});

/** One row written under a savepoint, with no `RETURNING id` (a programme is keyed by its enrollment). */
async function tryRow(
  probe: Db,
  table: string,
  values: Readonly<Record<string, unknown>>,
): Promise<string | null> {
  const { sql, params } = await insertStatement(probe, table, values);
  return attempt(probe, sql.replace(/ RETURNING id$/, ''), params);
}

/** Each named column's type, nullability and default, as the catalogue holds them. */
async function columnsOf(table: string, names: readonly string[]) {
  const { rows } = await db.query<{ name: string; type: string; nullable: boolean; def: string }>(
    `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type,
            NOT a.attnotnull AS nullable, pg_get_expr(d.adbin, d.adrelid) AS def
       FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = $1::regclass AND a.attname = ANY($2) ORDER BY a.attname`,
    [table, names],
  );
  return rows;
}

describe('rule 126: the years of teaching (T248)', () => {
  async function tryYears(probe: Db, values: Record<string, unknown>): Promise<string | null> {
    return tryRow(probe, 'teacher_profiles', {
      user_id: await makeUser(probe),
      bio: '',
      qualification_summary: '',
      verification_status: 'pending',
      chosen_tracks: ['recitation'],
      ...values,
    });
  }

  it('is a nullable smallint with no default', async () => {
    expect(await columnsOf('teacher_profiles', ['years_teaching'])).toEqual([
      { name: 'years_teaching', type: 'smallint', nullable: true, def: null },
    ]);
  });

  it('admits a profile without it, NULL, and 0 to 60; refuses the numbers beside', async () => {
    await inRollback(db, async (probe) => {
      expect(await tryYears(probe, {})).toBeNull();
      for (const years of [null, 0, 1, 60]) {
        expect(await tryYears(probe, { years_teaching: years }), String(years)).toBeNull();
      }
      for (const years of [-1, 61]) {
        expect(await tryYears(probe, { years_teaching: years }), String(years)).toBe(
          SQLSTATE.checkViolation,
        );
      }
    });
  });
});

describe('rule 127: the redo’s held time (T247)', () => {
  /** A fresh programme's writer, with one make-up-only time of its teacher and a session to claim. */
  async function redoWorld(probe: Db) {
    const { enrollmentId, sessionId, teacherId } = await makeSession(probe);
    const makeupTimeId = await insertRow(probe, 'makeup_times', {
      teacher_user_id: teacherId,
      day_of_week: 3,
      start_time_local: '20:00:00',
      duration_minutes: 30,
      timezone: 'Africa/Cairo',
    });
    const claim = {
      not_held_by: 'student',
      not_held_at: '2026-12-21T18:00:00Z',
      not_held_reason: 'Probe reason',
      not_held_session_id: sessionId,
    };
    const held = {
      not_held_requested_makeup_time_id: makeupTimeId,
      not_held_requested_date_local: '2026-12-23',
      not_held_requested_start_time_local: '20:00:00',
      not_held_requested_timezone: 'Africa/Cairo',
    };
    const base = {
      state: 'awaiting_offer',
      track: 'recitation',
      teacher_share_percent: 70,
      assessment_teacher_percent: 70,
    };
    return {
      makeupTimeId,
      claim,
      held,
      /** The programme of a fresh enrollment, unless one is named. */
      write: async (values: Record<string, unknown>, own = false) =>
        tryRow(probe, 'programmes', {
          enrollment_id: own ? enrollmentId : (await makeEnrollment(probe)).enrollmentId,
          ...base,
          ...values,
        }),
    };
  }

  it('is four nullable columns with no default', async () => {
    expect(
      await columnsOf('programmes', [
        'not_held_requested_makeup_time_id',
        'not_held_requested_date_local',
        'not_held_requested_start_time_local',
        'not_held_requested_timezone',
      ]),
    ).toEqual([
      { name: 'not_held_requested_date_local', type: 'date', nullable: true, def: null },
      { name: 'not_held_requested_makeup_time_id', type: 'uuid', nullable: true, def: null },
      {
        name: 'not_held_requested_start_time_local',
        type: 'time(0) without time zone',
        nullable: true,
        def: null,
      },
      { name: 'not_held_requested_timezone', type: 'text', nullable: true, def: null },
    ]);
  });

  it('admits a claim with its time and one without, and no time without a claim', async () => {
    await inRollback(db, async (probe) => {
      const { claim, held, write } = await redoWorld(probe);
      expect(await write({})).toBeNull();
      expect(await write(claim)).toBeNull();
      expect(await write({ ...claim, ...held }, true)).toBeNull();
      expect(await write(held)).toBe(SQLSTATE.checkViolation);
    });
  });

  it('refuses a time missing one of its four columns', async () => {
    await inRollback(db, async (probe) => {
      const { claim, held, write } = await redoWorld(probe);
      expect(await write({ ...claim, ...held })).toBeNull();
      for (const column of Object.keys(held)) {
        expect(await write({ ...claim, ...held, [column]: null }), column).toBe(
          SQLSTATE.checkViolation,
        );
      }
    });
  });

  it('names a make-up time that exists, and lets two claims name one occurrence', async () => {
    await inRollback(db, async (probe) => {
      const { claim, held, write } = await redoWorld(probe);
      expect(await write({ ...claim, ...held })).toBeNull();
      expect(await write({ ...claim, ...held })).toBeNull();
      expect(
        await write({ ...claim, ...held, not_held_requested_makeup_time_id: randomUUID() }),
      ).toBe(FOREIGN_KEY_VIOLATION);
    });
  });

  it('keeps the make-up time while a claim names it (RESTRICT), on a plain index', async () => {
    const { rows: keys } = await db.query<{ definition: string }>(
      `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
        WHERE conname = 'programmes_not_held_requested_makeup_time_id_fkey'`,
    );
    expect(keys).toEqual([
      {
        definition:
          'FOREIGN KEY (not_held_requested_makeup_time_id) REFERENCES makeup_times(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      },
    ]);
    const { rows: indexes } = await db.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes
        WHERE tablename = 'programmes' AND indexdef LIKE '%not_held_requested%'`,
    );
    expect(indexes).toEqual([
      {
        indexdef:
          'CREATE INDEX programmes_not_held_requested_makeup_time_id_idx ON public.programmes USING btree (not_held_requested_makeup_time_id)',
      },
    ]);
  });
});

describe('rule 128: a chat file’s size (T242)', () => {
  const FILE = {
    attachment_key: 'chat/probe',
    attachment_filename: 'notes.pdf',
    attachment_mime: 'application/pdf',
  };

  async function messageOf(probe: Db) {
    const { enrollmentId, studentId } = await makeEnrollment(probe);
    return (values: Record<string, unknown>) => ({
      enrollment_id: enrollmentId,
      sender_user_id: studentId,
      sent_at: '2026-12-22T06:10:00Z',
      ...values,
    });
  }

  it('is a nullable integer with no default', async () => {
    expect(await columnsOf('chat_messages', ['attachment_size_bytes'])).toEqual([
      { name: 'attachment_size_bytes', type: 'integer', nullable: true, def: null },
    ]);
  });

  it('admits a file with its size or without one; refuses zero, less, and a size with no file', async () => {
    await inRollback(db, async (probe) => {
      const row = await messageOf(probe);
      const write = (values: Record<string, unknown>) =>
        tryRow(probe, 'chat_messages', row(values));
      expect(await write(FILE)).toBeNull();
      expect(await write({ ...FILE, attachment_size_bytes: 1 })).toBeNull();
      for (const size of [0, -1]) {
        expect(await write({ ...FILE, attachment_size_bytes: size }), String(size)).toBe(
          SQLSTATE.checkViolation,
        );
      }
      expect(await write({ body: 'Salam' })).toBeNull();
      expect(await write({ body: 'Salam', attachment_size_bytes: 1 })).toBe(
        SQLSTATE.checkViolation,
      );
    });
  });

  it('takes the purge that nulls the size with the name and the type; refuses to clear the key of one left', async () => {
    await inRollback(db, async (probe) => {
      const row = await messageOf(probe);
      const purge = (id: string, also: string) =>
        attempt(
          probe,
          `UPDATE chat_messages SET body = NULL, attachment_filename = NULL, attachment_mime = NULL,
             purged_at = now()${also} WHERE id = $1`,
          [id],
        );
      const clearKey = (id: string) =>
        attempt(probe, 'UPDATE chat_messages SET attachment_key = NULL WHERE id = $1', [id]);
      const message = () =>
        insertRow(probe, 'chat_messages', row({ ...FILE, attachment_size_bytes: 2048 }));
      const purged = await message();
      expect(await purge(purged, ', attachment_size_bytes = NULL')).toBeNull();
      expect(await clearKey(purged)).toBeNull();
      const left = await message();
      expect(await purge(left, '')).toBeNull();
      expect(await clearKey(left)).toBe(SQLSTATE.checkViolation);
    });
  });
});
