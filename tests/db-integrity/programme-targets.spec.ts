// 006:T026 of specs/006-programme (B-FA; SRS DEC-115, DEC-117; FR-746, FR-748; the owner's W-1 (b)
// of 2026-12-01, lane m's `questions.md`): the programme's rows that payments' targets are built from
// carry how the assessment was taken and the programme's three rates, over the real tables, for a
// paid programme (70, 65, 25) and a free one (70, 70, 25): `programme.pay`'s row
// (`payEnrollmentOf`, behind `ProgrammePayTarget`), the month steps' and the renewal's row
// (`programmeMonthOf`, behind `ProgrammeChargeRequest` and `ProgrammeRenewTarget`), and the
// releases' programme (`enrollmentsAmong`). The targets' own mapping is the service specs'. Red first
// against the code before the change, each case on its own assertion.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  enrollmentsAmong,
  payEnrollmentOf,
  programmeMonthOf,
} from '../../apps/api/src/modules/booking/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';

const CAIRO = 'Africa/Cairo';

let database: Database;
const users: string[] = [];
const subjects: string[] = [];
const admins: string[] = [];
const offers: string[] = [];

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 2,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await closeDatabase(database);
  if (users.length === 0) return;
  const owner = new pg.Client({
    connectionString: specDatabaseUrl('DATABASE_URL_OWNER'),
    connectionTimeoutMillis: 5_000,
  });
  await owner.connect();
  try {
    await owner.query('BEGIN');
    const enrollments =
      'SELECT id FROM "enrollments" WHERE teacher_user_id = ANY($1) OR student_user_id = ANY($1)';
    await owner.query(`DELETE FROM "programmes" WHERE enrollment_id IN (${enrollments})`, [users]);
    await owner.query(
      'DELETE FROM "enrollments" WHERE teacher_user_id = ANY($1) OR student_user_id = ANY($1)',
      [users],
    );
    await owner.query('DELETE FROM "free_assessment_offers" WHERE id = ANY($1)', [offers]);
    await owner.query('DELETE FROM "admin_users" WHERE id = ANY($1)', [admins]);
    await owner.query('DELETE FROM "availability_slots" WHERE teacher_user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "packages" WHERE teacher_user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "teacher_profiles" WHERE user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "subjects" WHERE id = ANY($1)', [subjects]);
    await owner.query('DELETE FROM "users" WHERE id = ANY($1)', [users]);
    await owner.query('COMMIT');
  } finally {
    await owner.end();
  }
});

async function person(): Promise<string> {
  const { id } = await database.user.create({
    data: {
      email: `programme-targets-${randomUUID()}@example.invalid`,
      gender: 'female',
      dateOfBirth: new Date('1990-01-01T00:00:00Z'),
      displayName: 'Probe person',
      preferredLanguage: 'ar',
      timezone: CAIRO,
      accountStatus: 'active',
    },
    select: { id: true },
  });
  users.push(id);
  return id;
}

/** An ended free offer of the ijazah track, so no open offer is left for another run. */
async function endedOffer(): Promise<string> {
  const { id: adminId } = await database.adminUser.create({
    data: {
      email: `probe-admin-${randomUUID()}@example.invalid`,
      passwordHash: 'probe-hash',
      mfaSecretEncrypted: Buffer.from('probe'),
      displayName: 'Probe administrator',
      isActive: true,
    },
    select: { id: true },
  });
  admins.push(adminId);
  const now = new Date();
  const { id } = await database.freeAssessmentOffer.create({
    data: {
      track: 'ijazah_track',
      startedAt: now,
      startedBy: adminId,
      endedAt: now,
      endedBy: adminId,
      endReason: 'admin',
      periodMode: 'none',
      startedWith: { count: 1, everyDays: 1, dailyCap: 10 },
    },
    select: { id: true },
  });
  offers.push(id);
  return id;
}

interface Rates {
  readonly teacherSharePercent: number;
  readonly assessmentTeacherPercent: number;
  readonly halfReleasePercent: number | null;
}

/**
 * A confirmed ijazah programme of 40 offer sessions (the snapshot's 41, 10,000 EGP), awaiting its
 * offer, its assessment taken `kind` with `rates`; its enrollment's id.
 */
async function programme(kind: 'paid' | 'free', rates: Rates): Promise<string> {
  const teacherId = await person();
  await database.teacherProfile.create({
    data: {
      userId: teacherId,
      bio: 'Probe',
      qualificationSummary: 'Probe',
      verificationStatus: 'approved',
      applicationStatus: 'approved',
      payoutVerifiedAt: new Date('2026-10-01T00:00:00Z'),
    },
  });
  const { id: subjectId } = await database.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  subjects.push(subjectId);
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      track: 'ijazah_track',
      isProgramme: true,
      price30Piasters: 25_000n,
      price45Piasters: 30_000n,
      price60Piasters: 35_000n,
      isActive: true,
    },
    select: { id: true },
  });
  const { id: slotId } = await database.availabilitySlot.create({
    data: {
      teacherUserId: teacherId,
      dayOfWeek: 4,
      startTimeLocal: new Date('1970-01-01T09:00:00Z'),
      durationMinutes: 60,
      timezone: CAIRO,
      isActive: true,
    },
    select: { id: true },
  });
  const studentId = await person();
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: teacherId,
      packageId,
      slotId,
      snapshotPricePiasters: 1_000_000n,
      snapshotSessionCount: 41,
      snapshotDurationMinutes: 30,
      snapshotSubjectId: subjectId,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: 'ijazah_track',
      status: 'confirmed',
      confirmedAt: new Date('2026-11-01T07:01:00Z'),
      purchasedAt: new Date('2026-11-01T07:00:00Z'),
      quotedFirstSessionLocalDate: new Date('2026-11-05T00:00:00Z'),
    },
    select: { id: true },
  });
  await database.programme.create({
    data: {
      enrollmentId,
      state: 'awaiting_offer',
      track: 'ijazah_track',
      ...rates,
      ...(kind === 'free' ? { assessmentKind: 'free', freeOfferId: await endedOffer() } : {}),
    },
  });
  return enrollmentId;
}

const PAID: Rates = {
  teacherSharePercent: 70,
  assessmentTeacherPercent: 65,
  halfReleasePercent: 25,
};
const FREE: Rates = {
  teacherSharePercent: 70,
  assessmentTeacherPercent: 70,
  halfReleasePercent: 25,
};

describe.each([
  ['paid', PAID],
  ['free', FREE],
] as const)('a %s programme’s rows for payments (W-1 (b))', (kind, rates) => {
  it(`programme.pay's row carries the ${kind} kind and its rates`, async () => {
    const enrollmentId = await programme(kind, rates);
    expect(await payEnrollmentOf(database, enrollmentId)).toMatchObject({
      assessmentKind: kind,
      rates,
    });
  });

  it(`the month steps' and the renewal's row carries the ${kind} kind and its rates`, async () => {
    const enrollmentId = await programme(kind, rates);
    expect(await programmeMonthOf(database, enrollmentId)).toMatchObject({
      assessmentKind: kind,
      rates,
    });
  });

  it(`the releases' programme carries the ${kind} kind`, async () => {
    const enrollmentId = await programme(kind, rates);
    const [row] = await enrollmentsAmong(database, [enrollmentId]);
    expect(row?.programme).toMatchObject({ assessmentKind: kind });
  });
});
