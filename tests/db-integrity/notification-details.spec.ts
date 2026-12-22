// 002:T248 (SRS DEC-163; FR-NOTIF-2 as amended): the names and times of the notification centre's
// rows over the real tables, through the reader `main.ts` binds (`createNotificationDetails`):
//
//   - a reminder names the other person, the subject and the session's time, to each of its parties,
//     and nothing to a person who is a party of neither, whichever id the row carries;
//   - a deleted person's row: no name, `deleted`;
//   - a move request's two times and its reply-before instant, the lapse by the seed's notice;
//   - a failed payment's pay-before, the hold's end, gone once the hold is released; an offer's;
//   - a package's count, weekly times and first session.
//
// Every probe writes its rows on one transaction and rolls back (as student-home.spec.ts).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createNotificationDetails,
  type NotificationDetailsReader,
} from '../../apps/api/src/modules/booking/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { addMinutes, dateColumnOf, timeColumnOf } from '../../packages/time/src/index.js';
import { seededSettings } from '../seed/seeded-settings.js';

let database: Database;
let detailsOf: NotificationDetailsReader['detailsOf'];

beforeAll(async () => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 2,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  const seeded = await seededSettings();
  ({ detailsOf } = createNotificationDetails({
    settings: { read: async (key, schema) => schema.parse(seeded.get(key)) },
  }));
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
const STARTS = '2026-11-17T12:00:00.000Z';
const hoursFromNow = (hours: number) => new Date(addMinutes(NOW, hours * 60));

/** A teacher, her student and a stranger, and a confirmed package of four with its first session. */
async function world(tx: Transaction, status: 'confirmed' | 'pending_payment' = 'confirmed') {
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
  const [teacher, student, stranger] = [
    await person('هدى محمود'),
    await person('يسرى علي'),
    await person('زينب حسن'),
  ];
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
  const subject = await tx.subject.create({
    data: { nameAr: 'التجويد', nameEn: 'Tajweed', isActive: true },
    select: { id: true, nameAr: true, nameEn: true },
  });
  const { id: packageId } = await tx.package.create({
    data: {
      teacherUserId: teacher,
      subjectId: subject.id,
      sessionCount: 4,
      sessionDurationMinutes: 60,
      pricePiasters: 100_000n,
      isActive: true,
    },
    select: { id: true },
  });
  const weekly = {
    teacherUserId: teacher,
    startTimeLocal: timeColumnOf('14:00:00'),
    durationMinutes: 60,
    timezone: CAIRO,
    isActive: true,
  };
  const { id: slotId } = await tx.availabilitySlot.create({
    data: { ...weekly, dayOfWeek: 2 },
    select: { id: true },
  });
  const { id: makeupTimeId } = await tx.makeupTime.create({
    data: {
      teacherUserId: teacher,
      dayOfWeek: 4,
      startTimeLocal: timeColumnOf('20:00:00'),
      durationMinutes: 60,
      timezone: CAIRO,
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
      snapshotSessionCount: 4,
      snapshotDurationMinutes: 60,
      snapshotSubjectId: subject.id,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: 'ijazah_track',
      status,
      confirmedAt: status === 'confirmed' ? new Date('2026-10-01T00:00:00Z') : null,
      purchasedAt: new Date('2026-10-01T00:00:00Z'),
      quotedFirstSessionLocalDate: new Date('2026-11-17T00:00:00Z'),
    },
    select: { id: true },
  });
  const start = new Date(STARTS);
  const { id: sessionId } = await tx.session.create({
    data: {
      enrollmentId,
      teacherUserId: teacher,
      studentUserId: student,
      sequenceNumber: 1,
      scheduledDateLocal: dateColumnOf('2026-11-17'),
      scheduledStartTimeLocal: timeColumnOf('14:00:00'),
      timezone: CAIRO,
      scheduledStartAt: start,
      scheduledEndAt: new Date(addMinutes(start, 60)),
      status: 'scheduled',
    },
    select: { id: true },
  });
  const named = { track: 'ijazah_track', subject };
  return {
    ids: { teacher, student, stranger, enrollmentId, sessionId, slotId, packageId, makeupTimeId },
    asTeacher: {
      role: 'teacher',
      displayNameOrNull: 'هدى محمود',
      deleted: false,
      gender: 'female',
    },
    asStudent: {
      role: 'student',
      displayNameOrNull: 'يسرى علي',
      deleted: false,
      gender: 'female',
    },
    named,
  };
}

const NOTIFICATION = randomUUID();

/** What the one row of `kind` naming `ids` says to `viewer`. */
async function said(
  tx: Transaction,
  viewer: string,
  kind: string,
  ids: { readonly enrollmentId?: string; readonly sessionId?: string },
) {
  const { enrollmentId, sessionId } = ids;
  const row = { notificationId: NOTIFICATION, kind, createdAt: NOW, enrollmentId, sessionId };
  return (await detailsOf(tx, viewer, [row], NOW)).get(NOTIFICATION);
}

describe(
  '002:T248: the names and times of the centre’s rows on the database',
  { tags: ['database'] },
  () => {
    it('names the other person, the subject and the time to each party, by the session alone', async () => {
      await rolledBack(async (tx) => {
        const { ids, asTeacher, asStudent, named } = await world(tx);
        const session = { startsAt: STARTS, scheduled: true };
        const { sessionId } = ids;
        expect(await said(tx, ids.teacher, 'session_reminder', { sessionId })).toEqual({
          person: asStudent,
          ...named,
          session,
        });
        expect(await said(tx, ids.student, 'session_reminder', { sessionId })).toEqual({
          person: asTeacher,
          ...named,
          session,
        });
      });
    });

    it('says nothing to a person who is a party of neither, whichever id the row carries', async () => {
      await rolledBack(async (tx) => {
        const { ids } = await world(tx);
        const { enrollmentId, sessionId } = ids;
        for (const named of [{ sessionId }, { enrollmentId }, { sessionId, enrollmentId }]) {
          for (const kind of ['session_reminder', 'cancellation_requested', 'payment_confirmed']) {
            expect(await said(tx, ids.stranger, kind, named)).toBeUndefined();
          }
        }
      });
    });

    it('marks a deleted person, with no name', async () => {
      await rolledBack(async (tx) => {
        const { ids, named } = await world(tx);
        await tx.user.update({
          where: { id: ids.student },
          data: {
            deletedAt: NOW,
            displayName: null,
            email: null,
            phone: null,
            passwordHash: null,
            dateOfBirth: null,
            certificateName: null,
          },
        });
        expect(
          await said(tx, ids.teacher, 'session_reminder', { sessionId: ids.sessionId }),
        ).toEqual({
          person: { role: 'student', displayNameOrNull: null, deleted: true },
          ...named,
          session: { startsAt: STARTS, scheduled: true },
        });
      });
    });

    it('tells a move request’s two times, and its reply-before instant only while it is open', async () => {
      await rolledBack(async (tx) => {
        const { ids } = await world(tx);
        const { id } = await tx.cancellationRequest.create({
          data: {
            sessionId: ids.sessionId,
            requestedByUserId: ids.student,
            status: 'pending',
            requestedMakeupTimeId: ids.makeupTimeId,
            requestedDateLocal: dateColumnOf('2026-11-19'),
            requestedStartTimeLocal: timeColumnOf('20:00:00'),
            requestedTimezone: CAIRO,
            createdAt: hoursFromNow(-1),
          },
          select: { id: true },
        });
        const times = { from: STARTS, to: '2026-11-19T18:00:00.000Z' };
        const { sessionId } = ids;
        const asked = await said(tx, ids.teacher, 'cancellation_requested', { sessionId });
        // The seed's 12 hours before the earlier of the two times.
        expect(asked?.move).toEqual({ ...times, answerBy: '2026-11-17T00:00:00.000Z' });

        await tx.cancellationRequest.update({
          where: { id },
          data: { status: 'declined', respondedAt: NOW },
        });
        const over = await said(tx, ids.teacher, 'cancellation_requested', { sessionId });
        expect(over?.move).toEqual(times);
        const answer = await said(tx, ids.student, 'cancellation_request_declined', { sessionId });
        expect(answer?.move).toEqual(times);
      });
    });

    it('tells a failed payment’s pay-before while its hold lasts, and none once it is released', async () => {
      await rolledBack(async (tx) => {
        const { ids, asTeacher, named } = await world(tx, 'pending_payment');
        const { enrollmentId } = ids;
        const { id } = await tx.slotHold.create({
          data: {
            slotId: ids.slotId,
            studentUserId: ids.student,
            packageId: ids.packageId,
            sessionCount: 4,
            enrollmentId,
            expiresAt: hoursFromNow(1),
          },
          select: { id: true },
        });
        expect(await said(tx, ids.student, 'payment_failed', { enrollmentId })).toEqual({
          person: asTeacher,
          ...named,
          payBy: hoursFromNow(1).toISOString(),
        });
        await tx.slotHold.update({
          where: { id },
          data: { releasedAt: NOW, releaseReason: 'expired' },
        });
        expect(await said(tx, ids.student, 'payment_failed', { enrollmentId })).toEqual({
          person: asTeacher,
          ...named,
        });
      });
    });

    it('tells an offer’s pay-before, and no package on a programme’s payment', async () => {
      await rolledBack(async (tx) => {
        const { ids, asTeacher, named } = await world(tx);
        const { enrollmentId } = ids;
        await tx.programme.create({
          data: {
            enrollmentId,
            track: 'ijazah_track',
            teacherSharePercent: 70,
            assessmentTeacherPercent: 70,
            halfReleasePercent: 25,
            state: 'offered',
            offeredAt: hoursFromNow(-1),
            payByAt: hoursFromNow(72),
          },
        });
        expect(await said(tx, ids.student, 'programme_offer_received', { enrollmentId })).toEqual({
          person: asTeacher,
          ...named,
          payBy: hoursFromNow(72).toISOString(),
        });
        expect(await said(tx, ids.student, 'payment_confirmed', { enrollmentId })).toEqual({
          person: asTeacher,
          ...named,
        });
      });
    });

    it('tells a package’s count, its current weekly times and its first session', async () => {
      await rolledBack(async (tx) => {
        const { ids } = await world(tx);
        const { enrollmentId } = ids;
        const bought = await said(tx, ids.student, 'payment_confirmed', { enrollmentId });
        expect(bought?.purchase).toEqual({
          sessionCount: 4,
          weeklyTimes: 1,
          firstSessionStartsAt: STARTS,
        });
      });
    });
  },
);
