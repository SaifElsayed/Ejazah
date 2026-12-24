// 006:T034 of specs/006-programme (B-FA lane k; FR-764; the owner's «ايوة صح» and «لا مينفعش يفتحها»,
// 2026-12-01) — `teacher.packages.create` and a reactivation under the track's creation switch,
// through the real router over the real catalog services, against Postgres, in both directions: a
// male teacher and a female teacher. The create names no other party (the teacher's own package on
// the teacher's own subject), so the attack is the teacher's own call: while the track's switch is off
// the create and the reactivation are refused CONFLICT `package_creation_off` and nothing is written;
// the other track creates; with the switch on both pass. An input naming a gender or another teacher
// is ignored: the package is the caller's own.
//
// Not a registration of `registered-attacks.ts`: a teacher-kind path, as
// `package-average-price.spec.ts` is. NOTHING IS LEFT BEHIND: every case runs inside one Prisma
// interactive transaction that always ends by throwing.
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
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { createAppContext } from '../../apps/api/src/surfaces/context.js';
import { createAppCallerFactory, createAppRouter } from '../../apps/api/src/surfaces/procedures.js';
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
import { PRICING_STAND_IN } from '../db-integrity/pricing.fixtures.js';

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
const DIRECTIONS: readonly { readonly name: string; readonly gender: Gender }[] = [
  { name: 'a male teacher', gender: 'male' },
  { name: 'a female teacher', gender: 'female' },
];

/** The two creation switches and both fees; `off` turns a track's switch off. */
function settingsWith(off: readonly string[] = []): SettingsReader {
  const stored: Record<string, unknown> = {
    programme_enabled: off.includes('programme_enabled') ? 0 : 1,
    recitation_programme_enabled: off.includes('recitation_programme_enabled') ? 0 : 1,
    assessment_price_egypt_usd_cents: 1_000,
    assessment_price_usd_cents: 1_000,
    recitation_assessment_price_egypt_usd_cents: 600,
    recitation_assessment_price_usd_cents: 600,
    price_average_min_teachers: 3,
  };
  return { read: async (key, schema) => schema.parse(stored[key]) };
}

const use = createCatalogUse({ settings: { read: async (_key, schema) => schema.parse(0) } });

function catalogOn(tx: Transaction, settings: SettingsReader) {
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
    settings,
    makeupTimeBookings: { nextBookedOf: async () => new Map() },
    pricing: PRICING_STAND_IN,
  });
}

/**
 * 003:T135 (SRS DEC-131): the launch subject every new package is written on, the seeded «القرآن
 * الكريم» (`prisma/seed.ts`; catalog's `LAUNCH_SUBJECT_ID`).
 */
const LAUNCH_SUBJECT = '01a1231c-0000-7000-8000-000000000101';

/**
 * An active, approved teacher of `gender` holding a fresh subject; 003:T135 (rule d): and the launch
 * subject, with one approved ijazah (`credentialId`) an ijazah-track package names.
 */
async function teacherWithSubject(tx: Transaction, gender: Gender) {
  const { id } = await tx.user.create({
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
      chosenTracks: ['recitation', 'ijazah_track'],
      userId: id,
      bio: '',
      qualificationSummary: '',
      verificationStatus: 'approved',
      applicationStatus: 'approved',
    },
  });
  const { id: subjectId } = await tx.subject.create({
    data: { nameAr: 'القرآن الكريم', nameEn: "Qur'an", isActive: true },
    select: { id: true },
  });
  await tx.teacherSubject.create({ data: { teacherUserId: id, subjectId } });
  await tx.subject.upsert({
    where: { id: LAUNCH_SUBJECT },
    create: { id: LAUNCH_SUBJECT, nameAr: 'القرآن الكريم', nameEn: "Qur'an", isActive: true },
    update: {},
  });
  await tx.teacherSubject.create({ data: { teacherUserId: id, subjectId: LAUNCH_SUBJECT } });
  const { id: documentId } = await tx.verificationDocument.create({
    data: { userId: id, documentType: 'credential', storageKeyEncrypted: Buffer.from('probe') },
    select: { id: true },
  });
  const { id: credentialId } = await tx.teacherCredential.create({
    data: {
      teacherUserId: id,
      subjectId: LAUNCH_SUBJECT,
      documentId,
      status: 'approved',
      submittedWithApplication: true,
    },
    select: { id: true },
  });
  return { teacherId: id, subjectId, credentialId };
}

const callerFor = createAppCallerFactory(
  createAppRouter({ teacher: createAppRouter({ packages: packagesRouter }) }),
);

function callerAs(tx: Transaction, teacherId: string, gender: Gender, settings: SettingsReader) {
  return callerFor(
    createAppContext({
      session: {
        userId: teacherId,
        sessionId: randomUUID(),
        gender,
        preferredLanguage: 'ar',
        accountStatus: 'active',
        role: 'teacher',
        teacher: {
          verificationStatus: 'approved',
          payoutVerified: true,
          applicationStatus: 'approved',
        },
      },
      log: createLogger({ level: 'info', destination: { write: () => undefined } }),
      rateLimiter: { check: async () => undefined } as unknown as RateLimiter,
      clientAddress: '203.0.113.9',
      services: {
        settings,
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
        catalog: { ...catalogOn(tx, settings), signature: unusedCatalogServices.signature },
      },
    }),
  );
}

const USD_PRICES = { m30_usd_cents: 400, m45_usd_cents: 560, m60_usd_cents: 700 };

/** The code and the cause the router carries a refusal with. */
async function refusalOf(call: Promise<unknown>) {
  const thrown: unknown = await call.then(
    () => 'answered where it must be refused',
    (error: unknown) => error,
  );
  const cause = (thrown as { cause?: { code?: string; details?: { code: string }[] } }).cause;
  return { code: cause?.code, detail: cause?.details?.[0]?.code };
}

describe.each(DIRECTIONS)('006:T034, $name: the creation switch', ({ gender }) => {
  it('off: the own create in the track and the own reactivation are refused, nothing written; the other track creates', async () => {
    await inRollback(async (tx) => {
      const { teacherId, subjectId, credentialId } = await teacherWithSubject(tx, gender);
      const settings = settingsWith(['recitation_programme_enabled']);
      const caller = callerAs(tx, teacherId, gender, settings);
      const create = (track: 'recitation' | 'ijazah_track') =>
        caller.teacher.packages.create({
          subjectId,
          track,
          // 003:T135 (rule d): an ijazah-track package names the teacher's approved ijazah.
          ...(track === 'ijazah_track' ? { credentialId } : {}),
          usdPrices: USD_PRICES,
          isActive: true,
          idempotencyKey: randomUUID(),
        });
      expect(await refusalOf(create('recitation'))).toEqual({
        code: 'CONFLICT',
        detail: 'package_creation_off',
      });
      expect(await tx.package.count({ where: { teacherUserId: teacherId } })).toBe(0);
      await expect(create('ijazah_track')).resolves.toMatchObject({ track: 'ijazah_track' });
      const { id } = await tx.package.create({
        data: {
          teacherUserId: teacherId,
          subjectId,
          track: 'recitation',
          isProgramme: true,
          price30UsdCents: 400n,
          price45UsdCents: 560n,
          price60UsdCents: 700n,
          isActive: false,
        },
        select: { id: true },
      });
      expect(
        await refusalOf(caller.teacher.packages.update({ packageId: id, isActive: true })),
      ).toEqual({ code: 'CONFLICT', detail: 'package_creation_off' });
      expect(
        (await tx.package.findUniqueOrThrow({ where: { id }, select: { isActive: true } }))
          .isActive,
      ).toBe(false);
    });
  });

  it('on: the own create passes; an input naming a gender or another teacher is ignored, the package the caller’s', async () => {
    await inRollback(async (tx) => {
      const { teacherId, subjectId } = await teacherWithSubject(tx, gender);
      const caller = callerAs(tx, teacherId, gender, settingsWith());
      const input = {
        subjectId,
        track: 'recitation' as const,
        usdPrices: USD_PRICES,
        isActive: true,
        idempotencyKey: randomUUID(),
      };
      await expect(caller.teacher.packages.create(input)).resolves.toMatchObject({
        isProgramme: true,
      });
      const other = await teacherWithSubject(tx, gender === 'male' ? 'female' : 'male');
      for (const extra of [
        { gender: gender === 'male' ? 'female' : 'male' },
        { teacherId: other.teacherId },
      ]) {
        const { id } = await caller.teacher.packages.create({
          ...input,
          idempotencyKey: randomUUID(),
          ...extra,
        } as never);
        expect(
          (await tx.package.findUniqueOrThrow({ where: { id }, select: { teacherUserId: true } }))
            .teacherUserId,
        ).toBe(teacherId);
      }
      expect(await tx.package.count({ where: { teacherUserId: other.teacherId } })).toBe(0);
    });
  });
});
