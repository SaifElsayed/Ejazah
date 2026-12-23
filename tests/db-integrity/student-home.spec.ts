// 003:T137 (FR-390, FR-415, M3): the queries the student's home reads, over the real tables, through
// the store as `main.ts` binds it (`enrollmentListsStore`, booking's export for the lists' probes):
// booking's programme and weekly-time-change rows, and sessions' move requests and make-up deadlines
// through its entry. How the home orders and composes them is enrollment-lists.service.spec.ts'.
//
//   - each programme's state, `pay_by_at`, `offer_due_at` and assessment, of the enrollments asked;
//   - the open weekly-time changes the named party sent, of the enrollments asked only, a paused one
//     (its window stopped, no answer due) none;
//   - who asked to move each session with a request pending, and when each make-up choice closes;
//   - the active enrollments of the student asked, never another student's of the same teacher;
//   - 002:T233 (diff A G10): the home's programme waiting on the teacher's offer and its due
//     instant, through `studentHomeOf` over the rows; none when there is none.
//
// Every probe writes its rows on one transaction and rolls back (as enrollment-lists.spec.ts).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { addMinutes, dateColumnOf, timeColumnOf } from '../../packages/time/src/index.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  enrollmentListsStore,
  type EnrollmentListsStore,
  studentHomeOf,
} from '../../apps/api/src/modules/booking/index.js';
import type { WindowDays } from '../../apps/api/src/modules/sessions/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';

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
/** Tuesday 2026-11-10 14:00 in Cairo (+02:00). */
const NOW = new Date('2026-11-10T12:00:00Z');
const hoursFromNow = (hours: number) => new Date(addMinutes(NOW, hours * 60));
const store = enrollmentListsStore;

type SessionStatus = 'scheduled' | 'done' | 'teacher_no_show';

/** One teacher, two students of one gender, each with a confirmed enrollment and what waits on them. */
async function world(tx: Transaction, { pausedChange = false, noAnswerTime = false } = {}) {
  async function person(displayName: string): Promise<string> {
    const { id } = await tx.user.create({
      data: {
        email: `probe-${randomUUID()}@example.invalid`,
        gender: 'female',
        dateOfBirth: new Date('2004-01-01T00:00:00Z'),
        displayName,
        preferredLanguage: 'ar',
        timezone: CAIRO,
        accountStatus: 'active',
      },
      select: { id: true },
    });
    return id;
  }
  const teacher = await person('المعلمة هدى');
  await tx.teacherProfile.create({
    data: {
      chosenTracks: ['recitation', 'ijazah_track'],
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
      sessionCount: 4,
      sessionDurationMinutes: 60,
      pricePiasters: 100_000n,
      isActive: true,
    },
    select: { id: true },
  });
  const { id: slotId } = await tx.availabilitySlot.create({
    data: {
      teacherUserId: teacher,
      dayOfWeek: 2,
      startTimeLocal: new Date('1970-01-01T14:00:00Z'),
      durationMinutes: 60,
      timezone: CAIRO,
      isActive: true,
    },
    select: { id: true },
  });
  async function enrollment(student: string): Promise<string> {
    const { id } = await tx.enrollment.create({
      data: {
        studentUserId: student,
        teacherUserId: teacher,
        packageId,
        slotId,
        snapshotPricePiasters: 100_000n,
        snapshotSessionCount: 4,
        snapshotDurationMinutes: 60,
        snapshotSubjectId: subjectId,
        snapshotSlotTimezone: CAIRO,
        snapshotTrack: 'ijazah_track',
        status: 'confirmed',
        confirmedAt: new Date('2026-10-01T00:00:00Z'),
        purchasedAt: new Date('2026-10-01T00:00:00Z'),
        quotedFirstSessionLocalDate: new Date('2026-11-03T00:00:00Z'),
      },
      select: { id: true },
    });
    return id;
  }
  /** A session of 60 minutes at `startsAt` (UTC), its local fields in Cairo (+02:00). */
  async function session(
    enrollmentId: string,
    student: string,
    sequenceNumber: number,
    startsAt: string,
    status: SessionStatus = 'scheduled',
  ): Promise<string> {
    const start = new Date(startsAt);
    const local = new Date(addMinutes(start, 120)).toISOString();
    const { id } = await tx.session.create({
      data: {
        enrollmentId,
        teacherUserId: teacher,
        studentUserId: student,
        sequenceNumber,
        scheduledDateLocal: dateColumnOf(local.slice(0, 10)),
        scheduledStartTimeLocal: timeColumnOf(local.slice(11, 19)),
        timezone: CAIRO,
        scheduledStartAt: start,
        scheduledEndAt: new Date(addMinutes(start, 60)),
        status,
      },
      select: { id: true },
    });
    return id;
  }
  async function offered(enrollmentId: string, payByAt: Date): Promise<void> {
    await tx.programme.create({
      data: {
        enrollmentId,
        track: 'ijazah_track',
        teacherSharePercent: 70,
        assessmentTeacherPercent: 70,
        halfReleasePercent: 25,
        state: 'offered',
        offeredAt: new Date('2026-11-01T00:00:00Z'),
        payByAt,
      },
    });
  }
  async function timeChange(
    enrollmentId: string,
    sentBy: 'student' | 'teacher',
    answerDueAt: Date | null,
    pausedAt: Date | null = null,
  ): Promise<void> {
    await tx.enrollmentTimeRequest.create({
      data: {
        enrollmentId,
        sentBy,
        kind: 'next_add',
        proposedSlotId: slotId,
        state: 'open',
        answerDueAt,
        pausedAt,
      },
    });
  }
  async function moveRequest(sessionId: string, by: string): Promise<void> {
    await tx.cancellationRequest.create({
      data: { sessionId, requestedByUserId: by, reason: 'سفر', status: 'pending' },
    });
  }
  async function owedMakeup(sessionId: string, choiceClosesAt: Date): Promise<void> {
    await tx.sessionRemedy.create({
      data: {
        sessionId,
        kind: 'makeup',
        status: 'awaiting_choice',
        offeredAt: new Date('2026-11-08T13:00:00Z'),
        choiceClosesAt,
        snapshotAnswerWindowHours: 72,
        snapshotFirstSessionLeadHours: 24,
      },
    });
  }

  const yusra = await person('يسرى علي');
  const zainab = await person('زينب حسن');
  const mine = await enrollment(yusra);
  const done = await session(mine, yusra, 1, '2026-11-03T12:00:00Z', 'done');
  const underWay = await session(mine, yusra, 2, '2026-11-10T11:30:00Z');
  const next = await session(mine, yusra, 3, '2026-11-17T12:00:00Z');
  const moved = await session(mine, yusra, 4, '2026-11-24T12:00:00Z');
  const owed = await session(mine, yusra, 5, '2026-11-08T12:00:00Z', 'teacher_no_show');
  await offered(mine, hoursFromNow(72));
  // The teacher's weekly-time change, open, or paused (its window stopped, no answer due).
  await (pausedChange
    ? timeChange(mine, 'teacher', null, hoursFromNow(-1))
    : timeChange(mine, 'teacher', noAnswerTime ? null : hoursFromNow(48)));
  await moveRequest(moved, teacher);
  await owedMakeup(owed, hoursFromNow(24));

  const theirs = await enrollment(zainab);
  // Nearer than any of Yusra's, and every row Yusra's has: none of it is on Yusra's home.
  const theirNext = await session(theirs, zainab, 1, '2026-11-11T08:00:00Z');
  const theirMoved = await session(theirs, zainab, 2, '2026-11-18T08:00:00Z');
  await offered(theirs, hoursFromNow(10));
  await timeChange(theirs, 'student', hoursFromNow(5));
  await moveRequest(theirMoved, teacher);

  return {
    teacher,
    students: { yusra, zainab },
    enrollments: { mine, theirs },
    sessions: { done, underWay, next, moved, owed, theirNext, theirMoved },
  };
}

describe(
  '003:T137: the home’s queries on the database (FR-415, M3)',
  { tags: ['database'] },
  () => {
    it('reads each programme’s state, deadlines and assessment, of the enrollments asked only', async () => {
      await rolledBack(async (tx) => {
        const { enrollments } = await world(tx);
        const mineOnly = await store.homeProgrammesOf(tx, [enrollments.mine]);
        expect([...mineOnly]).toEqual([
          [
            enrollments.mine,
            {
              state: 'offered',
              payByAt: hoursFromNow(72),
              offerDueAt: null,
              // 006:T079: while the offer's time is open and nobody reported it.
              offerClosesAt: null,
              offerReportedAt: null,
              assessmentKind: 'paid',
            },
          ],
        ]);
        expect(await store.homeProgrammesOf(tx, [])).toEqual(new Map());
      });
    });

    it('reads the open weekly-time changes the named party sent, of the enrollments asked only', async () => {
      await rolledBack(async (tx) => {
        const { enrollments } = await world(tx);
        const both = [enrollments.mine, enrollments.theirs];
        const byTeacher = await store.openTimeRequestsOf(tx, both, 'teacher');
        expect(
          byTeacher.map(({ enrollmentId, answerDueAt }) => [enrollmentId, answerDueAt]),
        ).toEqual([[enrollments.mine, hoursFromNow(48)]]);
        const byStudent = await store.openTimeRequestsOf(tx, [enrollments.mine], 'student');
        expect(byStudent).toEqual([]);
        const theirs = await store.openTimeRequestsOf(tx, [enrollments.theirs], 'student');
        expect(theirs.map(({ enrollmentId }) => enrollmentId)).toEqual([enrollments.theirs]);
      });
    });

    // Review 3, L2-6: a next-month request has no answer time; it closes when the renewal opens.
    it('reads a change of the next month, due at the end of the month’s last regular session', async () => {
      await rolledBack(async (tx) => {
        const { enrollments } = await world(tx, { noAnswerTime: true });
        const open = await store.openTimeRequestsOf(tx, [enrollments.mine], 'teacher');
        expect(open.map(({ enrollmentId, answerDueAt }) => [enrollmentId, answerDueAt])).toEqual([
          [enrollments.mine, new Date('2026-11-24T13:00:00Z')],
        ]);
      });
    });

    it('reads no paused time change (its window stopped, no answer due)', async () => {
      await rolledBack(async (tx) => {
        const { enrollments } = await world(tx, { pausedChange: true });
        expect(await store.openTimeRequestsOf(tx, [enrollments.mine], 'teacher')).toEqual([]);
      });
    });

    it('reads who asked to move each session through sessions’ entry, none for a session without', async () => {
      await rolledBack(async (tx) => {
        const { teacher, sessions } = await world(tx);
        const asked = await store.pendingRequestsOf(tx, [
          sessions.moved,
          sessions.theirMoved,
          sessions.next,
        ]);
        expect(asked).toEqual(
          new Map([
            // R3 integration (004:T090): no new time chosen on these requests.
            [sessions.moved, { requestedByUserId: teacher, requested: null }],
            [sessions.theirMoved, { requestedByUserId: teacher, requested: null }],
          ]),
        );
      });
    });

    // 004:T106 (decision 7; M7): booking's claim columns, for the home's `assessmentClaimWaiting`.
    it('reads each party’s «did not happen» claim not answered, of the enrollments asked only', async () => {
      await rolledBack(async (tx) => {
        const { enrollments, sessions } = await world(tx);
        const at = hoursFromNow(-2);
        const claim = (sessionId: string, by: 'student' | 'teacher') => ({
          notHeldBy: by,
          notHeldAt: at,
          notHeldReason: 'انقطع الاتصال',
          notHeldSessionId: sessionId,
        });
        await tx.programme.update({
          where: { enrollmentId: enrollments.mine },
          data: claim(sessions.done, 'teacher'),
        });
        await tx.programme.update({
          where: { enrollmentId: enrollments.theirs },
          data: claim(sessions.theirNext, 'student'),
        });
        const both = [enrollments.mine, enrollments.theirs];
        expect(await store.claimsWaitingOf(tx, both, 'teacher')).toEqual([
          {
            enrollmentId: enrollments.mine,
            claim: {
              by: 'teacher',
              at,
              reason: 'انقطع الاتصال',
              sessionId: sessions.done,
              answer: null,
              answeredAt: null,
              // 002:T247: the new time it asks for, none here.
              requested: null,
            },
          },
        ]);
        expect(await store.claimsWaitingOf(tx, [enrollments.theirs], 'teacher')).toEqual([]);
        // Review 3, L2-1: the student's, for the teacher's home.
        expect(
          (await store.claimsWaitingOf(tx, both, 'student')).map(({ enrollmentId, claim }) => [
            enrollmentId,
            claim.by,
            claim.sessionId,
          ]),
        ).toEqual([[enrollments.theirs, 'student', sessions.theirNext]]);
        await tx.programme.update({
          where: { enrollmentId: enrollments.mine },
          data: { notHeldAnswer: 'refused', notHeldAnsweredAt: hoursFromNow(-1) },
        });
        expect(await store.claimsWaitingOf(tx, both, 'teacher')).toEqual([]);
        expect(await store.claimsWaitingOf(tx, [], 'teacher')).toEqual([]);
      });
    });

    it('reads when each make-up choice closes through sessions’ entry', async () => {
      await rolledBack(async (tx) => {
        const { sessions } = await world(tx);
        expect(await store.remedyDeadlinesOf(tx, [sessions.owed, sessions.next])).toEqual(
          new Map([[sessions.owed, hoursFromNow(24)]]),
        );
      });
    });

    it('reads the active enrollments of the student asked, never another’s of the same teacher', async () => {
      await rolledBack(async (tx) => {
        const { students, enrollments } = await world(tx);
        const [yusras, zainabs] = await Promise.all([
          store.activeOfStudent(tx, students.yusra),
          store.activeOfStudent(tx, students.zainab),
        ]);
        expect(yusras.map(({ id }) => id)).toEqual([enrollments.mine]);
        expect(zainabs.map(({ id }) => id)).toEqual([enrollments.theirs]);
      });
    });

    // 002:T233 (diff A G10; the owner's yes, round 2, 1): the home over the real rows. The joined
    // entries stand in as enrollment-lists.spec.ts' do (none of them is this read's).
    describe('002:T233: the programme waiting on the teacher’s offer', () => {
      const homeStore: EnrollmentListsStore = {
        ...store,
        ijazahRequestsOf: async () => new Map(),
        awaitingNameOf: async () => null,
        programmesOf: async () => new Map(),
        monthPaymentsOf: async () => new Map(),
      };
      const WINDOWS: WindowDays = async () => 14;
      const HOME_CLOCK = {
        now: NOW,
        joinLeadMinutes: 2,
        moveNoticeHours: 12,
        notHeldAnswerHours: { answer: 48, lead: 12 },
      };

      it('answers the awaiting programme and the instant its offer is due by', async () => {
        await rolledBack(async (tx) => {
          const { teacher, students, enrollments } = await world(tx);
          await tx.programme.update({
            where: { enrollmentId: enrollments.mine },
            data: {
              state: 'awaiting_offer',
              offeredAt: null,
              payByAt: null,
              offerDueAt: hoursFromNow(30),
            },
          });
          const home = await studentHomeOf(tx, homeStore, students.yusra, HOME_CLOCK, WINDOWS);
          expect(home.awaitingOffer).toEqual({
            enrollmentId: enrollments.mine,
            teacher: {
              teacherId: teacher,
              displayName: 'المعلمة هدى',
              displayNameOrNull: 'المعلمة هدى',
              deleted: false,
            },
            offerDueAt: hoursFromNow(30).toISOString(),
          });
          // Zainab's programme is still offered: nothing awaits on her home.
          const theirs = await studentHomeOf(tx, homeStore, students.zainab, HOME_CLOCK, WINDOWS);
          expect(theirs).not.toHaveProperty('awaitingOffer');
        });
      });

      // 006:T079 (SRS DEC-183): a late offer is still awaited while its time is open, and no more once
      // the limit an administrator set has passed.
      it('answers none for an offered programme, a late one while its time is open, and none past its limit', async () => {
        await rolledBack(async (tx) => {
          const { students, enrollments } = await world(tx);
          const offered = await studentHomeOf(tx, homeStore, students.yusra, HOME_CLOCK, WINDOWS);
          expect(offered).not.toHaveProperty('awaitingOffer');
          await tx.programme.update({
            where: { enrollmentId: enrollments.mine },
            data: {
              state: 'awaiting_offer',
              offeredAt: null,
              payByAt: null,
              offerDueAt: hoursFromNow(-1),
            },
          });
          const late = await studentHomeOf(tx, homeStore, students.yusra, HOME_CLOCK, WINDOWS);
          expect(late.awaitingOffer).toMatchObject({
            enrollmentId: enrollments.mine,
            offerDueAt: hoursFromNow(-1).toISOString(),
          });
          await tx.programme.update({
            where: { enrollmentId: enrollments.mine },
            data: { offerClosesAt: hoursFromNow(-1) },
          });
          const closed = await studentHomeOf(tx, homeStore, students.yusra, HOME_CLOCK, WINDOWS);
          expect(closed).not.toHaveProperty('awaitingOffer');
        });
      });
    });
  },
);
