// 002:T243 (diff D, #12's API flag; the owner's yes, round 2, 1; 003:T140, FR-391): «الحلقة n من m» on
// the teacher's «اليوم», over the real rows, through `teacherHomeOf` and the store `main.ts` binds.
// Each session of the day, the hero and an empty day's next session answer `placed`, the
// enrollment's own sessions with whether each counts, which the app's `enrollmentProgress` counts
// by time: the place is never the stored sequence number, a cancelled session counts for none, and
// another student's sessions are never in it.
//
// Review 3: a student's «did not happen» claim waiting on the teacher (L2-1, ended with the offer's
// window, L2-3), a request about the next month, due at the month's end (L2-6), and no name of a
// student whose gender was corrected (L3-1), each through the same rows.
//
// Every probe writes its rows on one transaction and rolls back (as student-home.spec.ts).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import type { TeacherTodaySession } from '../../packages/contracts/src/index.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  enrollmentListsStore,
  type EnrollmentListsStore,
  teacherHomeOf,
} from '../../apps/api/src/modules/booking/index.js';
import type { WindowDays } from '../../apps/api/src/modules/sessions/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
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
/** Tuesday 2026-11-10 12:00 in Cairo (+02:00). */
const NOW = new Date('2026-11-10T10:00:00Z');
const CLOCK = {
  now: NOW,
  joinLeadMinutes: 2,
  moveNoticeHours: 12,
  notHeldAnswerHours: { answer: 48, lead: 12 },
};
const WINDOWS: WindowDays = async () => 14;
/** The joined entries stand in as student-home.spec.ts' do (none of them is this read's). */
const store: EnrollmentListsStore = {
  ...enrollmentListsStore,
  ijazahRequestsOf: async () => new Map(),
  awaitingNameOf: async () => null,
  programmesOf: async () => new Map(),
  monthPaymentsOf: async () => new Map(),
};

type SessionStatus = 'scheduled' | 'done' | 'cancelled_by_agreement' | 'student_no_show';
type Planned = readonly [sequenceNumber: number, startsAt: string, status?: SessionStatus];

/** One teacher, and a student's confirmed enrollment of 8 for each list of sessions given. */
async function world(
  tx: Transaction,
  plans: readonly (readonly Planned[])[],
  track: 'recitation' | 'ijazah_track' = 'recitation',
): Promise<{ readonly teacher: string; readonly enrollments: readonly string[] }> {
  async function person(displayName: string): Promise<string> {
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
  const teacher = await person('أحمد سالم');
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
  const enrollments: string[] = [];
  for (const [index, plan] of plans.entries()) {
    const student = await person(`طالب ${index + 1}`);
    const { id: slotId } = await tx.availabilitySlot.create({
      data: {
        teacherUserId: teacher,
        dayOfWeek: 2,
        startTimeLocal: timeColumnOf(`${String(14 + index)}:00:00`),
        durationMinutes: 45,
        timezone: CAIRO,
        isActive: true,
      },
      select: { id: true },
    });
    const { id: enrollmentId } = await tx.enrollment.create({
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
        snapshotTrack: track,
        status: 'confirmed',
        confirmedAt: new Date('2026-10-01T00:00:00Z'),
        purchasedAt: new Date('2026-10-01T00:00:00Z'),
        quotedFirstSessionLocalDate: new Date('2026-10-20T00:00:00Z'),
      },
      select: { id: true },
    });
    enrollments.push(enrollmentId);
    for (const [sequenceNumber, startsAt, status = 'scheduled'] of plan) {
      const start = new Date(startsAt);
      const local = new Date(addMinutes(start, 120)).toISOString();
      await tx.session.create({
        data: {
          enrollmentId,
          teacherUserId: teacher,
          studentUserId: student,
          sequenceNumber,
          scheduledDateLocal: dateColumnOf(local.slice(0, 10)),
          scheduledStartTimeLocal: timeColumnOf(local.slice(11, 19)),
          timezone: CAIRO,
          scheduledStartAt: start,
          scheduledEndAt: new Date(addMinutes(start, 45)),
          status,
        },
      });
    }
  }
  return { teacher, enrollments };
}

/** n of «الحلقة n من m», as the app counts it (T140's `sessionPlace`): what counts before it, plus 1. */
function placeOf({ placed, startsAt }: TeacherTodaySession): number | undefined {
  return placed === undefined
    ? undefined
    : placed.filter((one) => one.counts === true && one.startsAt < startsAt).length + 1;
}

describe('teacher.today’s place of each session (002:T243)', { tags: ['database'] }, () => {
  it('counts the sessions held or consumed before it, never the stored sequence number', async () => {
    await rolledBack(async (tx) => {
      const { teacher, enrollments } = await world(tx, [
        [
          [1, '2026-10-20T12:00:00Z', 'done'],
          [2, '2026-10-27T12:00:00Z', 'cancelled_by_agreement'],
          [3, '2026-11-03T12:00:00Z', 'student_no_show'],
          // Two counted before it: the third of 8, its stored number 4.
          [4, '2026-11-10T12:00:00Z'],
          [5, '2026-11-17T12:00:00Z'],
        ],
        // Another student's, the same day: its own first session.
        [[1, '2026-11-10T15:00:00Z']],
      ]);
      const today = await teacherHomeOf(tx, store, teacher, CLOCK, WINDOWS);
      expect(
        today.sessions.map((one) => [one.enrollmentId, placeOf(one), one.placed?.length]),
      ).toEqual([
        [enrollments[0], 3, 5],
        [enrollments[1], 1, 1],
      ]);
      expect(today.hero?.sequenceNumber).toBe(4);
      expect(today.hero && placeOf(today.hero)).toBe(3);
      expect(today.hero?.summary.sessionCount).toBe(8);
    });
  });

  it('answers it for the next session of a day with none', async () => {
    await rolledBack(async (tx) => {
      const { teacher } = await world(tx, [
        [
          [1, '2026-11-03T12:00:00Z', 'done'],
          [6, '2026-11-12T12:00:00Z'],
        ],
      ]);
      const today = await teacherHomeOf(tx, store, teacher, CLOCK, WINDOWS);
      expect(today.sessions).toEqual([]);
      expect(today.next && placeOf(today.next)).toBe(2);
    });
  });
});

describe('what waits on the teacher, over the real rows (review 3)', { tags: ['database'] }, () => {
  it('answers a student’s claim that the assessment did not happen, until the offer’s window ends', async () => {
    await rolledBack(async (tx) => {
      // The assessment ended Monday 14:45 in Cairo; its student claimed at 20:00.
      const { teacher, enrollments } = await world(
        tx,
        [[[1, '2026-11-09T12:00:00Z', 'done']]],
        'ijazah_track',
      );
      const enrollmentId = enrollments[0]!;
      const { id: sessionId, studentUserId } = await tx.session.findFirstOrThrow({
        where: { enrollmentId },
        select: { id: true, studentUserId: true },
      });
      await tx.programme.create({
        data: {
          enrollmentId,
          track: 'ijazah_track',
          teacherSharePercent: 70,
          assessmentTeacherPercent: 70,
          halfReleasePercent: 25,
          state: 'awaiting_offer',
          offerDueAt: new Date('2026-11-10T12:45:00Z'),
          // 006:T079: a limit of 24 hours, as an administrator may set it.
          offerClosesAt: new Date('2026-11-10T12:45:00Z'),
          notHeldBy: 'student',
          notHeldAt: new Date('2026-11-09T18:00:00Z'),
          notHeldReason: 'لم يدخل المعلم',
          notHeldSessionId: sessionId,
        },
      });
      const waiting = async (now = NOW) =>
        (await teacherHomeOf(tx, store, teacher, { ...CLOCK, now }, WINDOWS))
          .assessmentClaimsWaiting;
      expect(await waiting()).toEqual([
        {
          enrollmentId,
          sessionId,
          startsAt: '2026-11-09T12:00:00.000Z',
          student: {
            studentId: studentUserId,
            displayName: 'طالب 1',
            displayNameOrNull: 'طالب 1',
            deleted: false,
          },
          answerBy: '2026-11-10T12:45:00.000Z',
        },
      ]);
      expect(await waiting(new Date('2026-11-10T12:45:00Z'))).toBeUndefined();
      // While the offer's time is open (SRS DEC-183) the claim keeps its own 48 hours.
      await tx.programme.update({ where: { enrollmentId }, data: { offerClosesAt: null } });
      expect(await waiting(new Date('2026-11-10T12:45:00Z'))).toMatchObject([
        { sessionId, answerBy: '2026-11-11T18:00:00.000Z' },
      ]);
      await tx.programme.update({
        where: { enrollmentId },
        data: { notHeldAnswer: 'refused', notHeldAnsweredAt: NOW },
      });
      expect(await waiting()).toBeUndefined();
    });
  });

  it('answers a student’s request about the next month, due at the end of the month’s last session', async () => {
    await rolledBack(async (tx) => {
      const { teacher, enrollments } = await world(tx, [
        [
          [1, '2026-11-03T12:00:00Z', 'done'],
          [2, '2026-11-12T12:00:00Z'],
        ],
      ]);
      const enrollmentId = enrollments[0]!;
      const { slotId } = await tx.enrollment.findUniqueOrThrow({
        where: { id: enrollmentId },
        select: { slotId: true },
      });
      await tx.enrollmentTimeRequest.create({
        data: {
          enrollmentId,
          sentBy: 'student',
          kind: 'next_add',
          proposedSlotId: slotId,
          state: 'open',
          answerDueAt: null,
        },
      });
      const rowsAt = async (now: Date) =>
        (await teacherHomeOf(tx, store, teacher, { ...CLOCK, now }, WINDOWS)).required?.map(
          ({ kind, dueAt }) => [kind, dueAt],
        );
      expect(await rowsAt(NOW)).toEqual([['answer_time_change', '2026-11-12T12:45:00.000Z']]);
      expect(await rowsAt(new Date('2026-11-12T12:45:00Z'))).toEqual([]);
    });
  });

  it('names no student whose gender an administrator corrected, on the day', async () => {
    await rolledBack(async (tx) => {
      const { teacher, enrollments } = await world(tx, [[[1, '2026-11-10T08:00:00Z', 'done']]]);
      const { studentUserId } = await tx.enrollment.findUniqueOrThrow({
        where: { id: enrollments[0]! },
        select: { studentUserId: true },
      });
      const names = async () =>
        (await teacherHomeOf(tx, store, teacher, CLOCK, WINDOWS)).sessions.map(
          ({ student }) => student.displayNameOrNull,
        );
      expect(await names()).toEqual(['طالب 1']);
      await tx.enrollment.update({ where: { id: enrollments[0]! }, data: { status: 'completed' } });
      await tx.user.update({ where: { id: studentUserId }, data: { gender: 'female' } });
      expect(await names()).toEqual([null]);
    });
  });
});
