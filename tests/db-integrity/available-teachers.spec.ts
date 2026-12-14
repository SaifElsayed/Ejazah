// 003:T137 (FR-416; R-GENDER-2, R-GENDER-5): «معلمون متاحون هذا الأسبوع» over the real tables: the
// real nearest-slot read and the real predicate, in both gender directions.
//
//   - a female student is answered only women teachers, a male student only men, whatever else the
//     database holds;
//   - a teacher whose payout is not verified, though her slot is the nearest, is never answered;
//   - among the probe's own teachers (catalog's offerings narrowed to them, the rest real), the two
//     nearest this week, nearest first.
//
// Every probe writes its rows on one transaction and rolls back (as enrollment-lists.spec.ts).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type AvailableTeacherReads,
  availableTeacherReads,
  availableTeachersOf,
} from '../../apps/api/src/modules/booking/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import type {
  Gender,
  RequesterGender,
} from '../../apps/api/src/platform/guards/requester-gender.js';

let database: Database;

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 2,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await closeDatabase(database);
});

const ROLLED_BACK = Symbol('rolled back');

async function rolledBack(probe: (tx: Transaction) => Promise<void>): Promise<void> {
  try {
    await database.$transaction(
      async (tx) => {
        await probe(tx);
        throw ROLLED_BACK;
      },
      { timeout: 30_000 },
    );
  } catch (thrown) {
    if (thrown !== ROLLED_BACK) throw thrown;
  }
}

const CAIRO = 'Africa/Cairo';
/** Monday 2026-11-09 10:00 in Cairo. */
/** The read's clock (`DiscoveryClock`), as booking's entry takes it. */
const CLOCK: Parameters<typeof availableTeachersOf>[2] = {
  now: new Date('2026-11-09T08:00:00Z'),
  leadHours: 0,
  bufferWeeks: async () => 1,
  windowDays: async () => 14,
};

/** A teacher of `gender` with one active package and one weekly slot on `dayOfWeek` at 14:00 Cairo. */
async function teacher(
  tx: Transaction,
  gender: Gender,
  dayOfWeek: number,
  payoutVerified = true,
): Promise<string> {
  const { id } = await tx.user.create({
    data: {
      email: `probe-${randomUUID()}@example.invalid`,
      gender,
      dateOfBirth: new Date('1990-01-01T00:00:00Z'),
      displayName: `معلم ${dayOfWeek}`,
      preferredLanguage: 'ar',
      timezone: CAIRO,
      accountStatus: 'active',
    },
    select: { id: true },
  });
  await tx.teacherProfile.create({
    data: {
      chosenTracks: ['recitation', 'ijazah_track'],
      userId: id,
      bio: 'Probe',
      qualificationSummary: 'Probe',
      verificationStatus: 'approved',
      payoutVerifiedAt: payoutVerified ? new Date('2026-10-01T00:00:00Z') : null,
    },
  });
  const { id: subjectId } = await tx.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  await tx.package.create({
    data: {
      teacherUserId: id,
      subjectId,
      sessionCount: 4,
      sessionDurationMinutes: 60,
      pricePiasters: 100_000n,
      isActive: true,
    },
  });
  await tx.availabilitySlot.create({
    data: {
      teacherUserId: id,
      dayOfWeek,
      startTimeLocal: new Date('1970-01-01T14:00:00Z'),
      durationMinutes: 60,
      timezone: CAIRO,
      isActive: true,
    },
  });
  return id;
}

/** Two to three women and a man, one woman unverified with the nearest slot. */
async function world(tx: Transaction) {
  const unverified = await teacher(tx, 'female', 1, false);
  const tuesday = await teacher(tx, 'female', 2);
  const wednesday = await teacher(tx, 'female', 3);
  const thursday = await teacher(tx, 'female', 4);
  const man = await teacher(tx, 'male', 2);
  return { unverified, tuesday, wednesday, thursday, man };
}

/** The real reads, catalog's offerings narrowed to `ids`. */
function narrowedTo(ids: readonly string[]): AvailableTeacherReads {
  return {
    ...availableTeacherReads,
    offerings: async (tx) =>
      (await availableTeacherReads.offerings(tx)).filter(({ teacherUserId }) =>
        ids.includes(teacherUserId),
      ),
  };
}

async function gendersOf(tx: Transaction, ids: readonly string[]): Promise<Set<string>> {
  const rows = await tx.user.findMany({
    where: { id: { in: [...ids] } },
    select: { gender: true },
  });
  return new Set(rows.map(({ gender }) => gender));
}

describe(
  '003:T137: «معلمون متاحون هذا الأسبوع» on the database (FR-416)',
  { tags: ['database'] },
  () => {
    for (const requester of ['female', 'male'] as const) {
      it(`answers a ${requester} student only teachers of her or his gender, never the unverified`, async () => {
        await rolledBack(async (tx) => {
          const mine = await world(tx);
          const { teachers } = await availableTeachersOf(
            tx,
            requester as RequesterGender,
            CLOCK,
            undefined,
          );
          const ids = teachers.map(({ teacherId }) => teacherId);
          expect(ids.length).toBeLessThanOrEqual(2);
          if (ids.length > 0) expect([...(await gendersOf(tx, ids))]).toEqual([requester]);
          expect(ids).not.toContain(mine.unverified);
          expect(ids).not.toContain(requester === 'female' ? mine.man : mine.tuesday);
        });
      });
    }

    it('answers the two nearest of the probe’s teachers this week, nearest first, in both directions', async () => {
      await rolledBack(async (tx) => {
        const mine = await world(tx);
        const reads = narrowedTo(Object.values(mine));
        const women = await availableTeachersOf(
          tx,
          'female' as RequesterGender,
          CLOCK,
          undefined,
          reads,
        );
        expect(women.teachers.map(({ teacherId }) => teacherId)).toEqual([
          mine.tuesday,
          mine.wednesday,
        ]);
        expect(women.teachers[0]?.nearestSlot).toEqual({
          // `packages/time`'s instant, as the discovery card answers it.
          startsAt: '2026-11-10T12:00:00Z',
          timezone: CAIRO,
        });
        const men = await availableTeachersOf(
          tx,
          'male' as RequesterGender,
          CLOCK,
          undefined,
          reads,
        );
        expect(men.teachers.map(({ teacherId }) => teacherId)).toEqual([mine.man]);
      });
    });
  },
);
