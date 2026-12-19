// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
//
// 002:T234 (frames st119, st121; E's te70, te71): `account.deletionCheck`, the deletion page's read
// before any typing. It answers what `account.delete` would refuse by, under the same rules
// (`#refuseOpenMatterOwn`: an ongoing enrollment first, then a teacher's undecided ijazah request,
// each with its count), and the day the account would be erased if closed now (the database's clock
// plus `account_deletion_grace_days`). It locks nothing and changes nothing. Each case asks the read
// and then `account.delete` itself, and the two agree: a refusal by the same cause and count, or
// none and the account closed. Settings are the seed's (`seeded-settings.ts`); no weekday matters.
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createOngoingEnrollments } from '../../apps/api/src/modules/booking/index';
import { openRequestCountOfTeacher } from '../../apps/api/src/modules/certification/index';
import {
  AccountConsequences,
  createIdentityServices,
} from '../../apps/api/src/modules/identity/index';
import { ColumnCipher } from '../../apps/api/src/platform/crypto/encryption';
import { hashPassword } from '../../apps/api/src/platform/crypto/hashing';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service';
import { MemorySingleUseMarks } from '../../apps/api/src/platform/redis/single-use-marks.fixtures';
import {
  SettingError,
  type SettingsReader,
} from '../../apps/api/src/platform/settings/settings-reader';
import { seededSettings } from '../seed/seeded-settings';

const KEY = Buffer.alloc(32, 7).toString('base64');
const PASSWORD = 'a long probe passphrase 31';
const CAIRO = 'Africa/Cairo';
const SILENT = { info: () => undefined, warn: () => undefined, error: () => undefined };
const DAY_MS = 86_400_000;

let database: Database;
let passwordHash: string;
let graceDays: number;
let deletion: ReturnType<typeof createIdentityServices>['deletion'];

beforeAll(async () => {
  const seeded = await seededSettings();
  const settings: SettingsReader = {
    async read(key, schema) {
      if (!seeded.has(key)) throw new SettingError(key, 'missing');
      return schema.parse(seeded.get(key));
    },
  };
  graceDays = Number(seeded.get('account_deletion_grace_days'));
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  passwordHash = await hashPassword(PASSWORD);
  const unreachable = () => Promise.reject(new Error('probe: not reached'));
  deletion = createIdentityServices({
    database,
    settings,
    encryptionKey: KEY,
    cipher: new ColumnCipher(KEY),
    marks: new MemorySingleUseMarks(() => new Date()),
    signIn: {
      verifyIdentityToken: unreachable,
      exchangeAuthorization: unreachable,
      revoke: unreachable,
    },
    email: { deliver: async () => undefined },
    storage: { temporaryLink: unreachable, remove: async () => undefined },
    log: SILENT,
    payment: { registerPayoutRecipient: unreachable },
    idempotency: new IdempotencyService<Transaction>({
      store: new IdempotencyRepository(database),
      settings,
    }),
    consequences: new AccountConsequences(),
    fileErasures: [],
    ongoingEnrollments: createOngoingEnrollments({ settings }),
    openIjazahRequests: { count: openRequestCountOfTeacher },
    openCases: { count: async () => 0 },
    report: () => undefined,
  }).deletion;
});

afterAll(async () => {
  if (database !== undefined) await closeDatabase(database);
});

async function person(role: 'student' | 'teacher'): Promise<string> {
  const { id } = await database.user.create({
    data: {
      email: `probe-${randomUUID()}@example.invalid`,
      passwordHash,
      gender: 'female',
      dateOfBirth: new Date('1990-01-01T00:00:00Z'),
      displayName: 'Probe person',
      preferredLanguage: 'ar',
      timezone: CAIRO,
      accountStatus: 'active',
    },
    select: { id: true },
  });
  await database.userRole.create({ data: { userId: id, role, status: 'active' } });
  return id;
}

async function teacher(): Promise<string> {
  const teacherId = await person('teacher');
  await database.teacherProfile.create({
    data: {
      chosenTracks: ['recitation', 'ijazah_track'],
      userId: teacherId,
      bio: 'Probe',
      qualificationSummary: 'Probe',
      verificationStatus: 'approved',
      applicationStatus: 'approved',
      approvedAt: new Date('2026-09-01T00:00:00Z'),
      payoutVerifiedAt: new Date('2026-10-01T00:00:00Z'),
    },
  });
  return teacherId;
}

/** An enrollment between the two, in `status`; its subject's id with it. */
async function enrollment(
  studentId: string,
  teacherId: string,
  status: 'confirmed' | 'completed',
): Promise<{ enrollmentId: string; subjectId: string }> {
  const { id: subjectId } = await database.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      sessionCount: 4,
      sessionDurationMinutes: 60,
      pricePiasters: 100_000n,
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
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: teacherId,
      packageId,
      slotId,
      snapshotPricePiasters: 100_000n,
      snapshotSessionCount: 4,
      snapshotDurationMinutes: 60,
      snapshotSubjectId: subjectId,
      snapshotSlotTimezone: CAIRO,
      status,
      confirmedAt: new Date('2026-10-01T09:00:00Z'),
      purchasedAt: new Date('2026-10-01T08:50:00Z'),
      quotedFirstSessionLocalDate: new Date('2026-10-08T00:00:00Z'),
    },
    select: { id: true },
  });
  return { enrollmentId, subjectId };
}

/** A teacher's ijazah request still with the administration (`pending`), on a completed enrollment. */
async function undecidedRequest(teacherId: string): Promise<void> {
  const studentId = await person('student');
  const { enrollmentId, subjectId } = await enrollment(studentId, teacherId, 'completed');
  await database.ijazahRequest.create({
    data: {
      enrollmentId,
      teacherUserId: teacherId,
      studentUserId: studentId,
      subjectId,
      completionDate: new Date('2026-11-11T00:00:00Z'),
      language: 'ar',
      status: 'pending',
      chainSnapshot: [['محمد ﷺ'], ['فاطمة بنت علي']],
      teacherNamePrinted: 'فاطمة بنت علي',
      riwayaPrinted: 'حفص عن عاصم',
      tariqPrinted: null,
    },
  });
}

/** What `account.delete` came to: its refusal's cause and count, or null when it closed the account. */
async function deleteRefusal(userId: string): Promise<{ cause: string; count: number } | null> {
  try {
    await deletion.deleteAccount(userId, {
      confirmation: 'DELETE',
      reauth: { kind: 'password', password: PASSWORD },
      idempotencyKey: randomUUID(),
    });
    return null;
  } catch (error: unknown) {
    if (!(error instanceof DomainError)) throw error;
    const details = error.details ?? [];
    return {
      cause: details.find(({ path }) => path === 'cause')?.code ?? '',
      count: Number(details.find(({ path }) => path === 'count')?.code),
    };
  }
}

async function databaseNow(): Promise<number> {
  const [row] = await database.$queryRaw<{ at: Date }[]>`SELECT clock_timestamp() AS at`;
  return row!.at.getTime();
}

describe('account.deletionCheck agrees with account.delete (002:T234)', () => {
  it('answers no refusal for a student with no ongoing enrollment, and the day it would be erased', async () => {
    const studentId = await person('student');
    const before = await databaseNow();
    const check = await deletion.deletionCheck(studentId);
    const after = await databaseNow();
    expect(check.refusal).toBeNull();
    const erases = Date.parse(check.erasesAt);
    expect(erases).toBeGreaterThanOrEqual(before + graceDays * DAY_MS - 1000);
    expect(erases).toBeLessThanOrEqual(after + graceDays * DAY_MS);
    // The read changed nothing: the account is still open, and the deletion goes through.
    const row = await database.user.findUniqueOrThrow({
      where: { id: studentId },
      select: { deletionRequestedAt: true },
    });
    expect(row.deletionRequestedAt).toBeNull();
    expect(await deleteRefusal(studentId)).toBeNull();
  });

  it.each([1, 2])(
    'answers the ongoing count for a student with %i ongoing enrollments, as the deletion refuses',
    async (ongoing) => {
      const studentId = await person('student');
      const teacherId = await teacher();
      for (let index = 0; index < ongoing; index += 1) {
        await enrollment(studentId, teacherId, 'confirmed');
      }
      const check = await deletion.deletionCheck(studentId);
      expect(check.refusal).toEqual({ cause: 'active_enrollments', count: ongoing });
      expect(await deleteRefusal(studentId)).toEqual(check.refusal);
    },
  );

  it('answers the teacher’s ongoing count with the students, as the deletion refuses', async () => {
    const teacherId = await teacher();
    await enrollment(await person('student'), teacherId, 'confirmed');
    await enrollment(await person('student'), teacherId, 'confirmed');
    const check = await deletion.deletionCheck(teacherId);
    expect(check.refusal).toEqual({ cause: 'active_enrollments', count: 2 });
    expect(await deleteRefusal(teacherId)).toEqual(check.refusal);
  });

  it('answers a teacher’s undecided ijazah request, as the deletion refuses', async () => {
    const teacherId = await teacher();
    await undecidedRequest(teacherId);
    const check = await deletion.deletionCheck(teacherId);
    expect(check.refusal).toEqual({ cause: 'pending_ijazah_requests', count: 1 });
    expect(await deleteRefusal(teacherId)).toEqual(check.refusal);
  });

});
