// 002:T245 (diff E G4; the owner's yes, round 2, 1; FR-314, FR-318, R-205): who a teacher's booked
// slot is held by, and until when, on `teacher.slots.list` over the real rows, through the services
// `main.ts` binds. A slot a confirmed enrollment meets on, by its own slot or one of its current
// weekly times, names the student and the date of its last session; a free slot, one an unpaid
// booking alone holds, and one the teacher stopped name none; a deleted student has no name; and
// no other teacher's slot is in the answer.
//
// Every probe writes its rows on one transaction and rolls back (as student-home.spec.ts).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import type { TeacherSlot } from '../../packages/contracts/src/index.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createCatalogUse } from '../../apps/api/src/modules/booking/index.js';
import { createCatalogServices } from '../../apps/api/src/modules/catalog/index.js';
import { makeupTimeBookingsOf } from '../../apps/api/src/modules/sessions/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import { addMinutes, dateColumnOf, timeColumnOf } from '../../packages/time/src/index.js';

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

/** Runs `probe` on one transaction and rolls back whatever it wrote. */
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
const use = createCatalogUse({ settings: { read: async (_key, schema) => schema.parse(0) } });

/** `teacher.slots.list` as `main.ts` builds it, every transaction it opens being `tx`. */
async function listed(tx: Transaction, teacherId: string): Promise<readonly TeacherSlot[]> {
  const on = new Proxy(database, {
    get: (target, member) =>
      member === '$transaction'
        ? (work: (inner: Transaction) => Promise<unknown>) => work(tx)
        : Reflect.get(target, member),
  }) as Database;
  const { slots } = createCatalogServices({
    database: on,
    use,
    idempotency: { run: () => Promise.reject(new Error('nothing is created here')) },
    settings: { read: () => Promise.reject(new Error('no setting in this probe')) },
    makeupTimeBookings: { nextBookedOf: makeupTimeBookingsOf },
  });
  return (await slots.list(teacherId, 'male' as RequesterGender)).slots;
}

async function person(tx: Transaction, displayName: string): Promise<string> {
  const { id } = await tx.user.create({
    data: {
      email: `probe-${randomUUID()}@example.invalid`,
      gender: 'male',
      dateOfBirth: new Date('1994-01-01T00:00:00Z'),
      displayName,
      preferredLanguage: 'ar',
      timezone: CAIRO,
      accountStatus: 'active',
    },
    select: { id: true },
  });
  return id;
}

/** A teacher with a package, and what its probes add: slots, and students' enrollments on them. */
async function teacherWith(tx: Transaction) {
  const teacher = await person(tx, 'أحمد سالم');
  await tx.teacherProfile.create({
    data: {
      chosenTracks: ['recitation'],
      userId: teacher,
      bio: 'Probe',
      qualificationSummary: 'Probe',
      verificationStatus: 'approved',
      payoutVerifiedAt: new Date('2026-10-01T00:00:00Z'),
    },
  });
  const { id: subjectId } = await tx.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  const { id: packageId } = await tx.package.create({
    data: {
      teacherUserId: teacher,
      subjectId,
      sessionCount: 8,
      sessionDurationMinutes: 45,
      pricePiasters: 100_000n,
      isActive: true,
    },
    select: { id: true },
  });
  let hour = 8;
  return {
    teacher,
    slot: async (dayOfWeek: number, isActive = true): Promise<string> => {
      hour += 1;
      const { id } = await tx.availabilitySlot.create({
        data: {
          teacherUserId: teacher,
          dayOfWeek,
          startTimeLocal: timeColumnOf(`${String(hour).padStart(2, '0')}:00:00`),
          durationMinutes: 45,
          timezone: CAIRO,
          isActive,
        },
        select: { id: true },
      });
      return id;
    },
    /** `student`'s enrollment on `slotId`, confirmed with a session on each of `dates`, or unpaid. */
    enroll: async (student: string, slotId: string, dates: readonly string[]): Promise<string> => {
      const paid = dates.length > 0;
      const { id } = await tx.enrollment.create({
        data: {
          studentUserId: student,
          teacherUserId: teacher,
          packageId,
          slotId,
          snapshotPricePiasters: 100_000n,
          snapshotSessionCount: 8,
          snapshotDurationMinutes: 45,
          snapshotSubjectId: subjectId,
          snapshotSlotTimezone: CAIRO,
          snapshotTrack: 'recitation',
          status: paid ? 'confirmed' : 'pending_payment',
          ...(paid ? { confirmedAt: new Date('2026-10-01T00:00:00Z') } : {}),
          purchasedAt: new Date('2026-10-01T00:00:00Z'),
          quotedFirstSessionLocalDate: new Date('2026-12-05T00:00:00Z'),
        },
        select: { id: true },
      });
      for (const [index, date] of dates.entries()) {
        const start = new Date(addMinutes(dateColumnOf(date), 16 * 60));
        await tx.session.create({
          data: {
            enrollmentId: id,
            teacherUserId: teacher,
            studentUserId: student,
            sequenceNumber: index + 1,
            scheduledDateLocal: dateColumnOf(date),
            scheduledStartTimeLocal: timeColumnOf('18:00:00'),
            timezone: CAIRO,
            scheduledStartAt: start,
            scheduledEndAt: new Date(addMinutes(start, 45)),
            status: 'scheduled',
          },
        });
      }
      return id;
    },
  };
}

const bookingsIn = (slots: readonly TeacherSlot[]) =>
  Object.fromEntries(slots.map(({ id, state, booking }) => [id, [state, booking]]));

describe('teacher.slots.list’s booking (002:T245)', { tags: ['database'] }, () => {
  it('names the student and the last session’s date on a booked slot, none on any other', async () => {
    await rolledBack(async (tx) => {
      const mine = await teacherWith(tx);
      const [booked, free, unpaid, stopped] = [
        await mine.slot(6),
        await mine.slot(0),
        await mine.slot(1),
        await mine.slot(2, false),
      ];
      const yousef = await person(tx, 'يوسف أحمد');
      // The last by date, not by order written.
      await mine.enroll(yousef, booked, ['2026-12-05', '2026-12-26', '2026-12-19']);
      await mine.enroll(await person(tx, 'زياد سامي'), unpaid, []);
      await mine.enroll(await person(tx, 'عمر حسن'), stopped, ['2026-12-08']);
      // Another teacher's booked slot is not in the answer.
      const theirs = await teacherWith(tx);
      await theirs.enroll(yousef, await theirs.slot(3), ['2026-12-09']);

      expect(bookingsIn(await listed(tx, mine.teacher))).toEqual({
        [booked]: [
          'booked',
          { student: { displayNameOrNull: 'يوسف أحمد', deleted: false }, until: '2026-12-26' },
        ],
        [free]: ['free', undefined],
        [unpaid]: ['booked', undefined],
        [stopped]: ['disabled', undefined],
      });
    });
  });

  it('names it on each current weekly time, and answers a deleted student with no name', async () => {
    await rolledBack(async (tx) => {
      const mine = await teacherWith(tx);
      const [first, second, replaced] = [
        await mine.slot(6),
        await mine.slot(2),
        await mine.slot(4),
      ];
      const student = await person(tx, 'يوسف أحمد');
      const enrollmentId = await mine.enroll(student, first, ['2026-12-05', '2026-12-29']);
      await tx.enrollmentSlot.createMany({
        data: [
          { enrollmentId, slotId: first, dayOfWeek: 6, position: 1 },
          { enrollmentId, slotId: second, dayOfWeek: 2, position: 2 },
          {
            enrollmentId,
            slotId: replaced,
            dayOfWeek: 4,
            position: 3,
            replacedAt: new Date('2026-12-01T00:00:00Z'),
          },
        ],
      });
      await tx.user.update({
        where: { id: student },
        data: { deletedAt: new Date('2026-12-02T00:00:00Z'), displayName: null },
      });
      const gone = { student: { displayNameOrNull: null, deleted: true }, until: '2026-12-29' };
      expect(bookingsIn(await listed(tx, mine.teacher))).toEqual({
        [first]: ['booked', gone],
        [second]: ['booked', gone],
        [replaced]: ['free', undefined],
      });
    });
  });
});
