// 006:T040 (B-MW lane d; owner-decisions §H 52 (3), Q-d2 (a), the owner's «Approve all four» of
// 2026-12-03; ERD changelog row 98, §15 rule 102) — the migration
// `20261202232143_slot_hold_preferences` over the real tables:
//
//   - RULE 102: `slot_holds`' preferences, the student's at `checkout.hold`, carried to the programme:
//     the length 30, 45 or 60, the count at least 1, both NULL by default (rule 100's bounds).
//
// As multiple-weekly-times-schema.spec.ts: each probe first writes the rows the rule admits, so a
// refusal is the rule and not a broken row; every probe runs as the application role in a
// rolled-back transaction.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  attempt,
  connectAsApplication,
  type Db,
  inRollback,
  insertRow,
  insertStatement,
  makeOffer,
  makeUser,
  SQLSTATE,
} from './harness';

let db: Db;

beforeAll(async () => {
  db = await connectAsApplication();
});

afterAll(async () => {
  await db?.end();
});

describe('rule 102: a hold’s preferences, information only', () => {
  it('leaves both NULL by default, takes 30, 45 or 60 and a count of at least 1, and refuses the rest', async () => {
    await inRollback(db, async (probe) => {
      const offer = await makeOffer(probe);
      // A hold per probe, each its own student: one active group per student (rule 96).
      const hold = async (values: Readonly<Record<string, unknown>>) => {
        const studentId = await makeUser(probe, { gender: 'male' });
        const { sql, params } = await insertStatement(probe, 'slot_holds', {
          slot_id: offer.slotId,
          student_user_id: studentId,
          package_id: offer.packageId,
          session_count: 4,
          expires_at: '2026-12-03T10:15:00Z',
          released_at: '2026-12-03T10:00:00Z',
          ...values,
        });
        return attempt(probe, sql, params);
      };
      const id = await insertRow(probe, 'slot_holds', {
        slot_id: offer.slotId,
        student_user_id: await makeUser(probe, { gender: 'male' }),
        package_id: offer.packageId,
        session_count: 4,
        expires_at: '2026-12-03T10:15:00Z',
        released_at: '2026-12-03T10:00:00Z',
      });
      const { rows } = await probe.query(
        'SELECT preferred_duration_minutes, preferred_session_count FROM slot_holds WHERE id = $1',
        [id],
      );
      expect(rows).toEqual([{ preferred_duration_minutes: null, preferred_session_count: null }]);
      for (const minutes of [30, 45, 60]) {
        expect(await hold({ preferred_duration_minutes: minutes }), String(minutes)).toBeNull();
      }
      expect(await hold({ preferred_duration_minutes: 40 })).toBe(SQLSTATE.checkViolation);
      expect(await hold({ preferred_session_count: 1 })).toBeNull();
      expect(await hold({ preferred_session_count: 0 })).toBe(SQLSTATE.checkViolation);
    });
  });
});
