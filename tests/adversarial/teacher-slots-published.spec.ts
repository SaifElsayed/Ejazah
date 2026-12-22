// T069 — a suspended teacher's slots answer `published: false` (FR-315, FR-PROFILE-10, FR-PAYG-14;
// SRS §3.7.1 as amended by `002:T143`; R-GENDER-5).
//
// `teacher.slots.list` answers `published` from identity's `isPublishedTeacher`, the visibility
// predicate asked for the teacher as a student of the session's gender would get it, as
// `teacher.packages.list` does. Its caller kind refuses a session already read as suspended
// (ACCOUNT_RESTRICTED, slots.router.spec.ts), so the attack here is the session read while the
// teacher was active and the suspension committed after it: the call reaches the service, and the
// answer must still say the slots are not published. Run in both directions, a male teacher and a
// female teacher, each with an active, approved, payout-verified control of the same gender that
// answers `published: true`, so the case cannot pass on a predicate that answers false to everyone.
// The suspended teacher still sees their own slots: drafting goes on (FR-315).
//
// 002:T245 (R-GENDER-1/2; 005:T044): the same answer names the student a booked slot is held by. One
// the server's records hold as of the other gender is never named: the slot still reads booked, to
// its date, with no name and not as deleted. Run in both directions, the same student named before.
//
// Called through the real `teacher.slots` router over the real catalog services and identity's
// predicate, against Postgres. NOTHING IS LEFT BEHIND: every case runs inside one Prisma interactive
// transaction that always ends by throwing, and every transaction the services open is that one, so
// its rows roll back, as in `visibility-standing.spec.ts`.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { createCatalogUse } from '../../apps/api/src/modules/booking/index.js';
import { createCatalogServices, slotsRouter } from '../../apps/api/src/modules/catalog/index.js';
import { makeupTimeBookingsOf } from '../../apps/api/src/modules/sessions/index.js';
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
import { createAppCallerFactory, createAppRouter } from '../../apps/api/src/surfaces/procedures.js';
import {
  unusedBookingServices,
  unusedCatalogServices,
  unusedCertificationServices,
  unusedModerationServices,
  unusedChatServices,
  unusedCheckoutServices,
  unusedDiscoveryServices,
  unusedIdentityServices,
  unusedSessionsServices,
  unusedTeacherProfileServices,
  unusedVerificationServices,
} from '../../apps/api/src/surfaces/services.fixtures.js';
import { dateColumnOf, timeColumnOf } from '../../packages/time/src/index.js';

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

/** Booking's port as `main.ts` binds it, the release buffer at its default of 0 weeks. */
const use = createCatalogUse({ settings: { read: async (_key, schema) => schema.parse(0) } });

/** The catalog services as `main.ts` builds them, every transaction they open being `tx`. */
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
    // 003:T129 (rule d): `makeup_times_minimum` at the seed's 2, the only setting the slots read.
    settings: {
      read: async (key, schema) =>
        key === 'makeup_times_minimum'
          ? schema.parse(2)
          : Promise.reject(new Error('no setting in this probe')),
    },
    makeupTimeBookings: { nextBookedOf: makeupTimeBookingsOf },
  });
}

/** The request's logger the routers hand the services (003:T129), silent here. */
const SILENT = createLogger({ level: 'fatal' });

/** An active, approved teacher of `gender` with a verified payout account. */
async function publishableTeacher(tx: Transaction, gender: Gender): Promise<string> {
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
      payoutVerifiedAt: new Date('2026-10-20T09:00:00Z'),
    },
  });
  return id;
}

const callerFor = createAppCallerFactory(
  createAppRouter({ teacher: createAppRouter({ slots: slotsRouter }) }),
);

/**
 * `teacher.slots` over the real services, called with the session the teacher had when it was read:
 * active, approved and payout-verified, so a suspension committed after it reaches the service.
 */
function teacherCaller(tx: Transaction, teacherId: string, gender: Gender) {
  return callerFor(
    createAppContext({
      session: {
        userId: teacherId,
        sessionId: randomUUID(),
        gender,
        preferredLanguage: 'ar',
        role: 'teacher',
        accountStatus: 'active',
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
        // T003 of specs/005-certification: the signature's service is composed apart, unused here.
        catalog: { ...catalogOn(tx), signature: unusedCatalogServices.signature },
      },
    }),
  );
}

/**
 * A teacher with one free slot, Sunday 19:30 for 45 minutes; 003:T129 (rule d; Q-7 (a)): after the
 * two make-up times a new weekly slot needs, on Friday.
 */
async function teacherWithSlot(tx: Transaction, gender: Gender) {
  const teacherId = await publishableTeacher(tx, gender);
  for (const startTimeLocal of ['05:00', '06:00']) {
    await catalogOn(tx).makeupTimes.create(
      teacherId,
      {
        dayOfWeek: 5,
        startTimeLocal,
        durationMinutes: 30,
        idempotencyKey: `adversarial-makeup-${randomUUID()}`,
      },
      SILENT,
    );
  }
  const slot = await catalogOn(tx).slots.create(
    teacherId,
    {
      dayOfWeek: 0,
      startTimeLocal: '19:30',
      durationMinutes: 45,
      idempotencyKey: `adversarial-slot-${randomUUID()}`,
    },
    SILENT,
  );
  return { teacherId, slotId: slot.id };
}

/** A student of `gender` with a confirmed enrollment on `slotId`, its one session on 2026-12-20. */
async function studentOn(tx: Transaction, teacherId: string, slotId: string, gender: Gender) {
  const { id: studentId } = await tx.user.create({
    data: {
      email: `adversarial-${randomUUID()}@example.invalid`,
      gender,
      dateOfBirth: new Date('1994-01-01'),
      displayName: 'نور أحمد',
      preferredLanguage: 'ar',
      timezone: 'Africa/Cairo',
      accountStatus: 'active',
    },
    select: { id: true },
  });
  const { id: subjectId } = await tx.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  const { id: packageId } = await tx.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      sessionCount: 1,
      sessionDurationMinutes: 45,
      pricePiasters: 100_000n,
      isActive: true,
    },
    select: { id: true },
  });
  const { id: enrollmentId } = await tx.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: teacherId,
      packageId,
      slotId,
      snapshotPricePiasters: 100_000n,
      snapshotSessionCount: 1,
      snapshotDurationMinutes: 45,
      snapshotSubjectId: subjectId,
      snapshotSlotTimezone: 'Africa/Cairo',
      snapshotTrack: 'recitation',
      status: 'confirmed',
      confirmedAt: new Date('2026-12-01T00:00:00Z'),
      purchasedAt: new Date('2026-12-01T00:00:00Z'),
      quotedFirstSessionLocalDate: dateColumnOf('2026-12-20'),
    },
    select: { id: true },
  });
  await tx.session.create({
    data: {
      enrollmentId,
      teacherUserId: teacherId,
      studentUserId: studentId,
      sequenceNumber: 1,
      scheduledDateLocal: dateColumnOf('2026-12-20'),
      scheduledStartTimeLocal: timeColumnOf('19:30:00'),
      timezone: 'Africa/Cairo',
      scheduledStartAt: new Date('2026-12-20T17:30:00Z'),
      scheduledEndAt: new Date('2026-12-20T18:15:00Z'),
      status: 'scheduled',
    },
  });
  return studentId;
}

describe.each(DIRECTIONS)('002:T245, $name: the student on a booked slot', ({ gender }) => {
  it('is named while of the teacher’s gender, and never once the records say the other', async () => {
    await inRollback(async (tx) => {
      const { teacherId, slotId } = await teacherWithSlot(tx, gender);
      const studentId = await studentOn(tx, teacherId, slotId, gender);
      const booking = async () => {
        const { slots } = await teacherCaller(tx, teacherId, gender).teacher.slots.list();
        return slots.find(({ id }) => id === slotId)?.booking;
      };
      expect(await booking()).toEqual({
        student: { displayNameOrNull: 'نور أحمد', deleted: false },
        until: '2026-12-20',
      });

      await tx.user.update({
        where: { id: studentId },
        data: { gender: gender === 'male' ? 'female' : 'male' },
      });
      expect(await booking()).toEqual({
        student: { displayNameOrNull: null, deleted: false },
        until: '2026-12-20',
      });
    });
  });
});

describe.each(DIRECTIONS)(
  'T069, $name: a suspended teacher’s slots are not published',
  ({ gender }) => {
    it('answers `published: false` for the suspended teacher and `published: true` for the control', async () => {
      await inRollback(async (tx) => {
        const control = await teacherWithSlot(tx, gender);
        const suspended = await teacherWithSlot(tx, gender);
        const before = await teacherCaller(tx, suspended.teacherId, gender).teacher.slots.list();
        expect(before.published).toBe(true);

        await tx.user.update({
          where: { id: suspended.teacherId },
          data: { accountStatus: 'suspended' },
        });

        const answer = await teacherCaller(tx, suspended.teacherId, gender).teacher.slots.list();
        expect(answer.published).toBe(false);
        // Drafting goes on: the teacher still reads their own slot.
        expect(answer.slots.map(({ id }) => id)).toEqual([suspended.slotId]);

        const controlAnswer = await teacherCaller(
          tx,
          control.teacherId,
          gender,
        ).teacher.slots.list();
        expect(controlAnswer.published).toBe(true);
        expect(controlAnswer.slots.map(({ id }) => id)).toEqual([control.slotId]);
      });
    });
  },
);
