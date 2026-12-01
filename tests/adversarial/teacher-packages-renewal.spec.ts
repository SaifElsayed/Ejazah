// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-754, FR-760; R-GENDER-2, R-GENDER-4) —
// `teacher.packages.setRenewal`, the teacher's renewal switch, through the real router over the real
// catalog services against Postgres, in both directions: a male teacher and a female teacher.
//
// Each teacher sets the switch of their own recitation programme package; the other gender's
// teacher's package, named by its id, answers exactly as a package that never existed (NOT_FOUND)
// and its switch is unchanged; an input naming a teacher is refused VALIDATION_FAILED before any
// read; a student and an anonymous caller are refused before any read.
//
// Not a registration of `registered-attacks.ts`: its completeness check takes the student-facing
// procedures only (`studentFacingProcedures`); this file is the teacher-kind spec in
// `package-average-price.spec.ts`'s shape, run by `test:adversarial`. Every case runs inside one
// Prisma interactive transaction that ends by throwing, so nothing is left behind.
//
// Observed red: against the router before the procedure existed (`packages-renewal.router.spec.ts`
// and this file's first run), and the other teacher's case against M-r2 «the package read without
// its teacher», restored and `cmp`-checked.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import { createCatalogUse } from '../../apps/api/src/modules/booking/index.js';
import { createCatalogServices, packagesRouter } from '../../apps/api/src/modules/catalog/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import {
  specDatabaseUrl,
  whenDatabaseSpecs,
} from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import type { RateLimiter } from '../../apps/api/src/platform/guards/rate-limit.guard.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import { createAppContext } from '../../apps/api/src/surfaces/context.js';
import {
  createAppCallerFactory,
  createAppRouter,
  toErrorShape,
} from '../../apps/api/src/surfaces/procedures.js';
import {
  unusedBookingServices,
  unusedCatalogServices,
  unusedCertificationServices,
  unusedChatServices,
  unusedCheckoutServices,
  unusedDiscoveryServices,
  unusedIdentityServices,
  unusedModerationServices,
  unusedSessionsServices,
  unusedTeacherProfileServices,
  unusedVerificationServices,
} from '../../apps/api/src/surfaces/services.fixtures.js';

const database = whenDatabaseSpecs(() =>
  openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 2,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 30_000,
  }),
);
afterAll(() => closeDatabase(database));

const ROLLBACK = new Error('rolled back on purpose: the case leaves no row behind');

async function inRollback(attack: (tx: Transaction) => Promise<void>): Promise<void> {
  try {
    await database.$transaction(
      async (tx) => {
        await attack(tx);
        throw ROLLBACK;
      },
      { timeout: 30_000 },
    );
  } catch (error: unknown) {
    if (error !== ROLLBACK) throw error;
  }
}

type Gender = 'male' | 'female';
const DIRECTIONS: readonly Gender[] = ['male', 'female'];
const otherGender = (gender: Gender): Gender => (gender === 'male' ? 'female' : 'male');

// The release buffer at its default of 0 weeks; the late open's days at 7 (006:T028's second part).
const use = createCatalogUse({
  settings: {
    read: async (key, schema) => schema.parse(key === 'renewal_late_open_days' ? 7 : 0),
  },
});

function catalogOn(tx: Transaction) {
  const on = new Proxy(database, {
    get: (target, member) =>
      member === '$transaction'
        ? (work: (inner: Transaction) => Promise<unknown>) => work(tx)
        : Reflect.get(target, member),
  }) as Database;
  return createCatalogServices({
    database: on,
    use,
    idempotency: { run: (_request, effect) => effect(tx) },
    settings: { read: async () => Promise.reject(new Error('setRenewal reads no setting')) },
    makeupTimeBookings: { nextBookedOf: async () => new Map() },
  });
}

/** An active, approved, published teacher of `gender` with a recitation programme package. */
async function teacherWithPackage(tx: Transaction, gender: Gender) {
  const { id: teacherId } = await tx.user.create({
    data: {
      email: `adversarial-${randomUUID()}@example.invalid`,
      gender,
      dateOfBirth: new Date('1990-04-12'),
      displayName: 'محمد عبدالله',
      preferredLanguage: 'ar',
      timezone: 'Africa/Cairo',
      accountStatus: 'active',
    },
    select: { id: true },
  });
  await tx.teacherProfile.create({
    data: {
      userId: teacherId,
      bio: '',
      qualificationSummary: '',
      verificationStatus: 'approved',
      payoutVerifiedAt: new Date('2026-10-20T09:00:00Z'),
    },
  });
  const { id: subjectId } = await tx.subject.create({
    data: { nameAr: 'تسميع', nameEn: 'Recitation', isActive: true },
    select: { id: true },
  });
  const { id: packageId } = await tx.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      track: 'recitation',
      isProgramme: true,
      price30Piasters: 20_000n,
      price45Piasters: 25_000n,
      price60Piasters: 30_000n,
      isActive: true,
    },
    select: { id: true },
  });
  return { teacherId, packageId };
}

const callerFor = createAppCallerFactory(
  createAppRouter({ teacher: createAppRouter({ packages: packagesRouter }) }),
);

type Standing = 'teacher' | 'student' | 'anonymous';

function callerAs(tx: Transaction, userId: string, gender: Gender, standing: Standing = 'teacher') {
  const base = {
    userId,
    sessionId: randomUUID(),
    gender,
    preferredLanguage: 'ar' as const,
    accountStatus: 'active' as const,
  };
  const session =
    standing === 'anonymous'
      ? null
      : standing === 'student'
        ? { ...base, role: 'student' as const }
        : {
            ...base,
            role: 'teacher' as const,
            teacher: {
              verificationStatus: 'approved' as const,
              payoutVerified: true,
              applicationStatus: 'approved' as const,
            },
          };
  return callerFor(
    createAppContext({
      session,
      log: createLogger({ level: 'info', destination: { write: () => undefined } }),
      rateLimiter: { check: async () => undefined } as unknown as RateLimiter,
      clientAddress: '203.0.113.9',
      services: {
        settings: { read: async () => Promise.reject(new Error('no setting in this case')) },
        publicConfig: { supportEmail: 'support@ijazah.invalid' },
        subjects: { listActive: async () => [] },
        identity: unusedIdentityServices,
        verification: unusedVerificationServices,
        teacherProfile: unusedTeacherProfileServices,
        discovery: unusedDiscoveryServices,
        booking: unusedBookingServices,
        checkout: unusedCheckoutServices,
        sessions: unusedSessionsServices,
        chat: unusedChatServices,
        certification: unusedCertificationServices,
        moderation: unusedModerationServices,
        catalog: { ...catalogOn(tx), signature: unusedCatalogServices.signature },
      },
    }),
  );
}

const refused = (code: string) =>
  expect.objectContaining({ cause: expect.objectContaining({ code }) });

const switchOf = async (tx: Transaction, packageId: string) =>
  (
    await tx.package.findUniqueOrThrow({
      where: { id: packageId },
      select: { renewalEnabled: true },
    })
  ).renewalEnabled;

describe.each(DIRECTIONS)('teacher.packages.setRenewal, a %s teacher (006:T028)', (gender) => {
  it('sets the switch of the teacher’s own recitation programme package', async () => {
    await inRollback(async (tx) => {
      const own = await teacherWithPackage(tx, gender);
      await expect(
        callerAs(tx, own.teacherId, gender).teacher.packages.setRenewal({
          packageId: own.packageId,
          enabled: true,
          idempotencyKey: `renewal-${randomUUID()}`,
        }),
      ).resolves.toEqual({ renewalEnabled: true, lateOpen: { opened: [], notOpened: [] } });
      expect(await switchOf(tx, own.packageId)).toBe(true);
    });
  });

  it('answers the other gender’s teacher’s package as one that never existed, its switch unchanged', async () => {
    await inRollback(async (tx) => {
      const own = await teacherWithPackage(tx, gender);
      const theirs = await teacherWithPackage(tx, otherGender(gender));
      const caller = callerAs(tx, own.teacherId, gender);
      for (const packageId of [theirs.packageId, randomUUID()]) {
        await expect(
          caller.teacher.packages.setRenewal({
            packageId,
            enabled: true,
            idempotencyKey: `renewal-${randomUUID()}`,
          }),
        ).rejects.toEqual(refused('NOT_FOUND'));
      }
      expect(await switchOf(tx, theirs.packageId)).toBe(false);
    });
  });

  it('refuses an input naming a teacher, a student and an anonymous caller before any read', async () => {
    await inRollback(async (tx) => {
      const own = await teacherWithPackage(tx, gender);
      const theirs = await teacherWithPackage(tx, otherGender(gender));
      const input = {
        packageId: theirs.packageId,
        enabled: true,
        idempotencyKey: `renewal-${randomUUID()}`,
      };
      const named: unknown = await callerAs(tx, own.teacherId, gender)
        .teacher.packages.setRenewal({ ...input, teacherUserId: theirs.teacherId } as never)
        .catch((error: unknown) => error);
      expect(toErrorShape(named as Parameters<typeof toErrorShape>[0]).body.code).toBe(
        'VALIDATION_FAILED',
      );
      await expect(
        callerAs(tx, own.teacherId, gender, 'student').teacher.packages.setRenewal(input),
      ).rejects.toEqual(refused('FORBIDDEN'));
      await expect(
        callerAs(tx, own.teacherId, gender, 'anonymous').teacher.packages.setRenewal(input),
      ).rejects.toEqual(refused('UNAUTHENTICATED'));
      expect(await switchOf(tx, theirs.packageId)).toBe(false);
    });
  });
});
