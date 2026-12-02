// 006:T032 (B-FA; SRS DEC-120, FR-762; the owner's «ب» and his (b) of 2026-12-01; ERD changelog row 91,
// §15 rules 62 as amended and 94) — the migrations `…_share_release_dropout_excused` and
// `…_share_release_cancel` over the real table:
//
//   - `share_release_milestone` takes `dropout_excused`;
//   - RULE 94: one live (not cancelled) `dropout_excused` release per enrollment, a partial unique on
//     `(enrollment_id)`; a cancelled one leaves room for the correct amount;
//   - RULE 62 as amended: every other milestone keeps one release per enrollment, the reshaped
//     unique now partial on `(enrollment_id, milestone)` WHERE the milestone is not `dropout_excused`;
//   - the cancel's three columns set together, its reason 1 to 500 characters, only on an excused
//     release and never on a marked one (`teacher_share_releases_cancel_check`); its administrator
//     must exist (`ON DELETE RESTRICT`, as the marker's);
//   - both uniques are indexes (the migration's `DROP INDEX` and `CREATE UNIQUE INDEX`).
//
// As free-assessment-schema.spec.ts: every probe runs as the application role in a rolled-back
// transaction. Observed red: every case on this database before the migrations.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  attempt,
  connectAsApplication,
  type Db,
  inRollback,
  insertRow,
  makeAdmin,
  makeEnrollment,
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

/** A release of `milestone` on the enrollment, due once, of 385.00 EGP (006:T035's example). */
function release(
  enrollment: { readonly enrollmentId: string; readonly teacherId: string },
  milestone: string,
  extra: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    enrollment_id: enrollment.enrollmentId,
    teacher_user_id: enrollment.teacherId,
    milestone,
    amount_piasters: 38_500,
    due_at: '2026-12-01T08:00:00Z',
    ...extra,
  };
}

/** The INSERT of one release under a savepoint: null when admitted, else the SQLSTATE. */
async function tryRelease(probe: Db, values: Readonly<Record<string, unknown>>) {
  const columns = Object.keys(values);
  return attempt(
    probe,
    `INSERT INTO teacher_share_releases (${columns.join(', ')})
       VALUES (${columns.map((_, index) => `$${String(index + 1)}`).join(', ')})`,
    Object.values(values),
  );
}

const cancelledBy = (adminId: string, reason = 'the wrong amount was typed') => ({
  cancelled_at: '2026-12-01T09:00:00Z',
  cancelled_by_admin_id: adminId,
  cancel_reason: reason,
});

describe('rule 94: one live excused release per enrollment', () => {
  it('refuses a second live one, admits the correct amount once the first is cancelled, and keeps rule 62 for every other milestone', async () => {
    await inRollback(db, async (probe) => {
      const adminId = await makeAdmin(probe);
      const enrollment = await makeEnrollment(probe);
      const first = await insertRow(
        probe,
        'teacher_share_releases',
        release(enrollment, 'dropout_excused'),
      );
      expect(await tryRelease(probe, release(enrollment, 'dropout_excused'))).toBe(
        SQLSTATE.uniqueViolation,
      );
      await probe.query(
        `UPDATE teacher_share_releases
            SET cancelled_at = now(), cancelled_by_admin_id = $2, cancel_reason = 'wrong amount'
          WHERE id = $1`,
        [first, adminId],
      );
      expect(
        await tryRelease(
          probe,
          release(enrollment, 'dropout_excused', { amount_piasters: 50_000 }),
        ),
      ).toBeNull();
      // Rule 62 as amended: every other milestone, one per enrollment, as before.
      expect(await tryRelease(probe, release(enrollment, 'recitation_end'))).toBeNull();
      expect(await tryRelease(probe, release(enrollment, 'recitation_end'))).toBe(
        SQLSTATE.uniqueViolation,
      );
    });
  });

  it('builds both uniques as partial indexes over the predicates the ERD names', async () => {
    const { rows } = await db.query<{ indexname: string; indexdef: string }>(
      `SELECT indexname, indexdef FROM pg_indexes
        WHERE tablename = 'teacher_share_releases'
          AND indexname IN ('teacher_share_releases_enrollment_id_milestone_key',
                            'teacher_share_releases_dropout_excused_live_key')
        ORDER BY indexname`,
    );
    expect(rows.map(({ indexname }) => indexname)).toEqual([
      'teacher_share_releases_dropout_excused_live_key',
      'teacher_share_releases_enrollment_id_milestone_key',
    ]);
    const [live, perMilestone] = rows;
    expect(live?.indexdef).toMatch(/UNIQUE INDEX .* \(enrollment_id\) WHERE/);
    expect(live?.indexdef).toMatch(/milestone = 'dropout_excused'/);
    expect(live?.indexdef).toMatch(/cancelled_at IS NULL/);
    expect(perMilestone?.indexdef).toMatch(/UNIQUE INDEX .* \(enrollment_id, milestone\) WHERE/);
    expect(perMilestone?.indexdef).toMatch(/milestone <> 'dropout_excused'/);
  });
});

describe('the cancel’s columns (teacher_share_releases_cancel_check)', () => {
  it('sets the three columns together, with a reason of 1 to 500 characters', async () => {
    await inRollback(db, async (probe) => {
      const adminId = await makeAdmin(probe);
      const enrollment = await makeEnrollment(probe);
      const half = { cancelled_at: '2026-12-01T09:00:00Z', cancelled_by_admin_id: adminId };
      expect(await tryRelease(probe, release(enrollment, 'dropout_excused', half))).toBe(
        SQLSTATE.checkViolation,
      );
      expect(
        await tryRelease(
          probe,
          release(enrollment, 'dropout_excused', { cancel_reason: 'a reason alone' }),
        ),
      ).toBe(SQLSTATE.checkViolation);
      expect(
        await tryRelease(probe, release(enrollment, 'dropout_excused', cancelledBy(adminId, ''))),
      ).toBe(SQLSTATE.checkViolation);
      expect(
        await tryRelease(
          probe,
          release(enrollment, 'dropout_excused', cancelledBy(adminId, 'x'.repeat(501))),
        ),
      ).toBe(SQLSTATE.checkViolation);
      expect(
        await tryRelease(probe, release(enrollment, 'dropout_excused', cancelledBy(adminId))),
      ).toBeNull();
    });
  });

  it('cancels an excused release only, and never a marked one', async () => {
    await inRollback(db, async (probe) => {
      const adminId = await makeAdmin(probe);
      const enrollment = await makeEnrollment(probe);
      expect(
        await tryRelease(probe, release(enrollment, 'recitation_end', cancelledBy(adminId))),
      ).toBe(SQLSTATE.checkViolation);
      const marked = { marked_at: '2026-12-01T08:30:00Z', marked_by_admin_id: adminId };
      expect(
        await tryRelease(
          probe,
          release(enrollment, 'dropout_excused', { ...marked, ...cancelledBy(adminId) }),
        ),
      ).toBe(SQLSTATE.checkViolation);
      const id = await insertRow(
        probe,
        'teacher_share_releases',
        release(enrollment, 'dropout_excused', marked),
      );
      expect(
        await attempt(
          probe,
          `UPDATE teacher_share_releases
              SET cancelled_at = now(), cancelled_by_admin_id = $2, cancel_reason = 'late'
            WHERE id = $1`,
          [id, adminId],
        ),
      ).toBe(SQLSTATE.checkViolation);
    });
  });

  it('names an administrator who exists', async () => {
    await inRollback(db, async (probe) => {
      const enrollment = await makeEnrollment(probe);
      expect(
        await tryRelease(
          probe,
          release(
            enrollment,
            'dropout_excused',
            cancelledBy('0199d0a0-0000-7000-8000-0000000000ff'),
          ),
        ),
      ).toBe(FOREIGN_KEY_VIOLATION);
    });
  });
});
