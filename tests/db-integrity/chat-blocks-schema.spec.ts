// R3 T094 of specs/004-sessions (SRS DEC-137, FR-SESS-22; FR-518; ERD §6 «The chat block», changelog
// row 109) — the chat block's table over the real database, `20261214130000_chat_block` applied.
//
//   - one standing block per chat and blocker: a second one while the first stands is refused, a new
//     one after its lift is taken (each block and lift a durable row of its own);
//   - a block names two different people, and its lift's administrator only on a lifted block, its
//     lift never before its block;
//   - the record is durable: the application role may not DELETE or TRUNCATE it, and may UPDATE only
//     the lift's two columns;
//   - its foreign keys refuse a missing enrollment, account or administrator, and refuse the update of
//     a referenced key (`ON UPDATE RESTRICT`).
//
// Every probe runs in a rolled-back transaction, as the application role.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  attempt,
  connectAsApplication,
  type Db,
  inRollback,
  makeAdmin,
  makeEnrollment,
  SQLSTATE,
} from './harness';

let db: Db;

beforeAll(async () => {
  db = await connectAsApplication();
});

afterAll(async () => {
  await db?.end();
});

const INSERT_BLOCK = `INSERT INTO chat_blocks (id, enrollment_id, blocker_user_id, blocked_user_id, blocked_at)
  VALUES ($1, $2, $3, $4, now())`;

const LIFT = `UPDATE chat_blocks SET lifted_at = now() WHERE id = $1`;

describe('one standing block per chat and blocker', () => {
  it('refuses a second standing block of the same blocker, and takes a new one after the lift', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId, studentId, teacherId } = await makeEnrollment(probe);
      const first = randomUUID();
      expect(await attempt(probe, INSERT_BLOCK, [first, enrollmentId, studentId, teacherId])).toBeNull();
      expect(
        await attempt(probe, INSERT_BLOCK, [randomUUID(), enrollmentId, studentId, teacherId]),
      ).toBe(SQLSTATE.uniqueViolation);
      expect(await attempt(probe, LIFT, [first])).toBeNull();
      expect(
        await attempt(probe, INSERT_BLOCK, [randomUUID(), enrollmentId, studentId, teacherId]),
      ).toBeNull();
    });
  });

  it('takes each party’s own standing block on the same chat', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId, studentId, teacherId } = await makeEnrollment(probe);
      expect(
        await attempt(probe, INSERT_BLOCK, [randomUUID(), enrollmentId, studentId, teacherId]),
      ).toBeNull();
      expect(
        await attempt(probe, INSERT_BLOCK, [randomUUID(), enrollmentId, teacherId, studentId]),
      ).toBeNull();
    });
  });
});

describe('what a block row may say', () => {
  it('refuses a block of oneself', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId, studentId } = await makeEnrollment(probe);
      expect(
        await attempt(probe, INSERT_BLOCK, [randomUUID(), enrollmentId, studentId, studentId]),
      ).toBe(SQLSTATE.checkViolation);
    });
  });

  it('refuses a lift’s administrator on a standing block, and a lift before its block', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId, studentId, teacherId } = await makeEnrollment(probe);
      const adminId = await makeAdmin(probe);
      const id = randomUUID();
      expect(await attempt(probe, INSERT_BLOCK, [id, enrollmentId, studentId, teacherId])).toBeNull();
      expect(
        await attempt(probe, 'UPDATE chat_blocks SET lifted_by_admin_id = $2 WHERE id = $1', [
          id,
          adminId,
        ]),
      ).toBe(SQLSTATE.checkViolation);
      expect(
        await attempt(
          probe,
          `UPDATE chat_blocks SET lifted_at = blocked_at - interval '1 second' WHERE id = $1`,
          [id],
        ),
      ).toBe(SQLSTATE.checkViolation);
      expect(
        await attempt(
          probe,
          'UPDATE chat_blocks SET lifted_at = now(), lifted_by_admin_id = $2 WHERE id = $1',
          [id, adminId],
        ),
      ).toBeNull();
    });
  });
});

describe('the record is durable', () => {
  it('refuses the application role a DELETE and a TRUNCATE', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId, studentId, teacherId } = await makeEnrollment(probe);
      const id = randomUUID();
      expect(await attempt(probe, INSERT_BLOCK, [id, enrollmentId, studentId, teacherId])).toBeNull();
      expect(await attempt(probe, 'DELETE FROM chat_blocks WHERE id = $1', [id])).toBe(
        SQLSTATE.insufficientPrivilege,
      );
      expect(await attempt(probe, 'TRUNCATE chat_blocks')).toBe(SQLSTATE.insufficientPrivilege);
    });
  });

  it('refuses an UPDATE of any column but the lift’s two', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId, studentId, teacherId } = await makeEnrollment(probe);
      const id = randomUUID();
      expect(await attempt(probe, INSERT_BLOCK, [id, enrollmentId, studentId, teacherId])).toBeNull();
      for (const assignment of [
        'blocked_at = now()',
        'blocker_user_id = blocked_user_id',
        'blocked_user_id = blocker_user_id',
        'enrollment_id = enrollment_id',
      ]) {
        expect(
          await attempt(probe, `UPDATE chat_blocks SET ${assignment} WHERE id = $1`, [id]),
        ).toBe(SQLSTATE.insufficientPrivilege);
      }
      expect(await attempt(probe, LIFT, [id])).toBeNull();
    });
  });
});

describe('its foreign keys', () => {
  it('refuses a missing enrollment, account or administrator', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId, studentId, teacherId } = await makeEnrollment(probe);
      const foreignKeyViolation = '23503';
      expect(
        await attempt(probe, INSERT_BLOCK, [randomUUID(), randomUUID(), studentId, teacherId]),
      ).toBe(foreignKeyViolation);
      expect(
        await attempt(probe, INSERT_BLOCK, [randomUUID(), enrollmentId, randomUUID(), teacherId]),
      ).toBe(foreignKeyViolation);
      expect(
        await attempt(probe, INSERT_BLOCK, [randomUUID(), enrollmentId, studentId, randomUUID()]),
      ).toBe(foreignKeyViolation);
      const id = randomUUID();
      expect(await attempt(probe, INSERT_BLOCK, [id, enrollmentId, studentId, teacherId])).toBeNull();
      expect(
        await attempt(
          probe,
          'UPDATE chat_blocks SET lifted_at = now(), lifted_by_admin_id = $2 WHERE id = $1',
          [id, randomUUID()],
        ),
      ).toBe(foreignKeyViolation);
    });
  });

  it('refuses the update of a referenced enrollment’s key (ON UPDATE RESTRICT)', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId, studentId, teacherId } = await makeEnrollment(probe);
      expect(
        await attempt(probe, INSERT_BLOCK, [randomUUID(), enrollmentId, studentId, teacherId]),
      ).toBeNull();
      expect(
        await attempt(probe, 'UPDATE enrollments SET id = $2 WHERE id = $1', [
          enrollmentId,
          randomUUID(),
        ]),
      ).toBe(SQLSTATE.restrictViolation);
    });
  });
});
