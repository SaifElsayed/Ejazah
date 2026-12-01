// B-FA lane x (T030; the owner's approval of lane p's questions, «موافق», review session, 2026-12-01;
// the review session's condition «for each new student or teacher field, an adversarial case in both
// gender directions: another student or teacher reading it gets nothing») — the read fields the
// phone's screens gained, through the real surface against Postgres (`discovery-world.ts`), in both
// directions: a male requester and a female requester.
//
//   - `sessions.get`'s `notHeldClaim` (Q-p1): a waiting claim reaches both parties of the assessment;
//     the other gender's parties and a stranger of the same gender read the session as one that
//     never existed (404, `NOT_FOUND`, no field).
//   - `sessions.get`'s `noTimeCancelOpensAt` (Q-p2): the own student reads the instant (the teacher
//     postponed Monday 2026-11-30 10:00 Cairo, 3 days: Thursday 00:00 Cairo), the teacher null; no
//     one else reaches it.
//   - `programme.get`'s `assessmentKind` and `refundRequestOpen` (Q-p3), and `offerTerms`' `track`
//     and `assessmentDeducted_piasters` (Q-p5: the paid assessment's 500 EGP): each party its own; the other
//     gender's parties and a stranger answered as a nonexistent programme.
//   - `discovery.teacher`'s `bookAgainOpen` (Q-p4): false on an ijazah programme package, and the
//     other gender's student reads no profile at all.
//   - `teacher.packages.setRenewal`'s late lists' `studentName` (Q-p8): only the caller's own
//     students, another teacher of either gender reading none (the block at the end of this file).
//
// Not a registration of `registered-attacks.ts`: these are fields of procedures registered there
// already (`sessions.get`, `programme.get`, `discovery.teacher`); this file is the fields' own
// both-direction cases beside them. The claim and the postponement are written on programmes made
// for this file alone (`assessmentProgramme`, a new one per call).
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
import { addDays, addMinutes } from '../../packages/time/src/index.js';
import { type AppCaller, discoverySurface } from './discovery-world.js';
import { directions, expectAnswersAsNonexistent } from './procedure-harness.js';

const TIMEOUT_MS = 180_000;

type Gender = 'male' | 'female';

const database = whenDatabaseSpecs(() =>
  openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 2,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  }),
);

afterAll(async () => {
  if (database !== undefined) await closeDatabase(database);
});

/** Monday 2026-11-30 10:00 Cairo; 3 days on, the cancel is admitted from Thursday 00:00 Cairo. */
const POSTPONED = new Date('2026-11-30T08:00:00Z');
const OPENS_AT = '2026-12-02T22:00:00.000Z';

const sessionOf = (caller: AppCaller, sessionId: string) => caller.sessions.get({ sessionId });
const programmeOf = (caller: AppCaller, enrollmentId: string) =>
  caller.programme.get({ enrollmentId });

describe.each(directions)(
  'the read fields, $name',
  { timeout: TIMEOUT_MS },
  ({ requester, other }) => {
    it('sessions.get’s waiting claim reaches both parties, and no one else reaches the session', async () => {
      const surface = await discoverySurface();
      const own = await surface.assessmentProgramme(requester);
      const theirs = await surface.assessmentProgramme(other);
      await own.teacher.caller.sessions.assessmentNotHeld.claim({
        sessionId: own.assessmentSessionId,
        reason: 'لم يحضر الطالب',
        idempotencyKey: `read-fields-${randomUUID()}`,
      });
      for (const party of [own.student, own.teacher]) {
        expect((await sessionOf(party.caller, own.assessmentSessionId)).notHeldClaim).toMatchObject(
          {
            by: 'teacher',
            reason: 'لم يحضر الطالب',
          },
        );
      }
      for (const stranger of [theirs.student, theirs.teacher, surface.student(requester)]) {
        await expectAnswersAsNonexistent(
          () => sessionOf(stranger.caller, own.assessmentSessionId),
          () => sessionOf(stranger.caller, randomUUID()),
        );
      }
    });

    it('sessions.get’s noTimeCancelOpensAt: the own student the instant, the teacher null, no one else', async () => {
      const surface = await discoverySurface();
      const own = await surface.assessmentProgramme(requester);
      const theirs = await surface.assessmentProgramme(other);
      // The teacher's postponement as `sessions.postpone` leaves it (rule 91's column), in this spec.
      await database?.programme.update({
        where: { enrollmentId: own.enrollmentId },
        data: { teacherPostponedAt: POSTPONED },
      });
      expect(
        (await sessionOf(own.student.caller, own.assessmentSessionId)).noTimeCancelOpensAt,
      ).toBe(OPENS_AT);
      expect(
        (await sessionOf(own.teacher.caller, own.assessmentSessionId)).noTimeCancelOpensAt,
      ).toBeNull();
      for (const stranger of [theirs.student, theirs.teacher, surface.student(requester)]) {
        await expectAnswersAsNonexistent(
          () => sessionOf(stranger.caller, own.assessmentSessionId),
          () => sessionOf(stranger.caller, randomUUID()),
        );
      }
    });

    it('programme.get’s assessment kind, refund request and offer terms: each party its own, no one else', async () => {
      const surface = await discoverySurface();
      const own = await surface.assessmentProgramme(requester);
      const theirs = await surface.assessmentProgramme(other);
      const student = await programmeOf(own.student.caller, own.enrollmentId);
      expect(student).toMatchObject({
        assessmentKind: 'paid',
        refundRequestOpen: false,
        offerTerms: null,
      });
      const teacher = await programmeOf(own.teacher.caller, own.enrollmentId);
      expect(teacher).toMatchObject({ assessmentKind: 'paid', refundRequestOpen: false });
      expect(teacher.offerTerms).toMatchObject({
        track: 'ijazah_track',
        assessmentDeducted_piasters: 50_000,
      });
      for (const stranger of [theirs.student, theirs.teacher, surface.student(requester)]) {
        await expectAnswersAsNonexistent(
          () => programmeOf(stranger.caller, own.enrollmentId),
          () => programmeOf(stranger.caller, randomUUID()),
        );
      }
    });

    it('discovery.teacher’s bookAgainOpen: false on an ijazah programme package; the other gender reads no profile', async () => {
      const surface = await discoverySurface();
      const own = await surface.assessmentProgramme(requester);
      const theirs = await surface.assessmentProgramme(other);
      const profile = await own.student.caller.discovery.teacher({ teacherId: own.teacher.userId });
      const programmes = profile.packages.filter((one) => one.isProgramme === true);
      expect(programmes.length).toBeGreaterThan(0);
      for (const one of programmes) {
        expect(one).toMatchObject({ track: 'ijazah_track', bookAgainOpen: false });
      }
      await expectAnswersAsNonexistent(
        () => theirs.student.caller.discovery.teacher({ teacherId: own.teacher.userId }),
        () => theirs.student.caller.discovery.teacher({ teacherId: randomUUID() }),
      );
    });
  },
);

// ---------------------------------------------------------------------------------------------
// B-FA lane x (T030; Q-p8; the review session's word on point 7, 2026-12-01): `setRenewal`'s late
// open names only the caller's own students. In both directions: teacher A's student ended a
// recitation programme on A's package 8 days ago (`late_open_passed`, named on A's own answer);
// another teacher of the same gender and a teacher of the other gender each turn their own package's
// switch on, and neither answer carries A's student's name; the other gender's teacher naming A's
// package is answered as a package that never existed. Through the real router over the real catalog
// services (`teacher-packages-renewal.spec.ts`' shape), each case in one transaction rolled back.
// Observed red under M-x8 «the late open reads any package's ended programmes» (`endedProgrammesOf`
// without its `packageId`), restored and `cmp`-checked.

const ROLLBACK = new Error('rolled back on purpose: the case leaves no row behind');

async function inRollback(attack: (tx: Transaction) => Promise<void>): Promise<void> {
  try {
    await database.$transaction(
      async (tx) => {
        await attack(tx);
        throw ROLLBACK;
      },
      { timeout: 60_000 },
    );
  } catch (error: unknown) {
    if (error !== ROLLBACK) throw error;
  }
}

/** The late open's settings: 7 days late, 5 days to pay, the rates in force. */
const RENEWAL_SETTINGS: Record<string, number> = {
  renewal_late_open_days: 7,
  renewal_pay_days: 5,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 70,
};
const renewalUse = createCatalogUse({
  settings: { read: async (key, schema) => schema.parse(RENEWAL_SETTINGS[key] ?? 0) },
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
    use: renewalUse,
    idempotency: { run: (_request, effect) => effect(tx) },
    settings: { read: async () => Promise.reject(new Error('setRenewal reads no setting')) },
    makeupTimeBookings: { nextBookedOf: async () => new Map() },
  });
}

const packagesCallerFor = createAppCallerFactory(
  createAppRouter({ teacher: createAppRouter({ packages: packagesRouter }) }),
);

function teacherCaller(tx: Transaction, userId: string, gender: Gender) {
  return packagesCallerFor(
    createAppContext({
      session: {
        userId,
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

async function personOf(tx: Transaction, gender: Gender, displayName: string): Promise<string> {
  const { id } = await tx.user.create({
    data: {
      email: `read-fields-${randomUUID()}@example.invalid`,
      gender,
      dateOfBirth: new Date('1990-04-12'),
      displayName,
      preferredLanguage: 'ar',
      timezone: 'Africa/Cairo',
      accountStatus: 'active',
    },
    select: { id: true },
  });
  return id;
}

/** An approved teacher of `gender` with a recitation programme package (its switch off) and a slot. */
async function recitationTeacher(tx: Transaction, gender: Gender) {
  const teacherId = await personOf(tx, gender, 'محمد عبدالله');
  await tx.teacherProfile.create({
    data: {
      userId: teacherId,
      bio: '',
      qualificationSummary: '',
      verificationStatus: 'approved',
      applicationStatus: 'approved',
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
      renewalEnabled: false,
    },
    select: { id: true },
  });
  const { id: slotId } = await tx.availabilitySlot.create({
    data: {
      teacherUserId: teacherId,
      dayOfWeek: 4,
      startTimeLocal: new Date('1970-01-01T09:00:00Z'),
      durationMinutes: 60,
      timezone: 'Africa/Cairo',
      isActive: true,
    },
    select: { id: true },
  });
  return { teacherId, packageId, subjectId, slotId };
}

type RecitationTeacher = Awaited<ReturnType<typeof recitationTeacher>>;

/** The student's recitation programme on the teacher's package, completed 8 days (and a minute) ago. */
async function endedEightDaysAgo(
  tx: Transaction,
  on: RecitationTeacher,
  studentId: string,
): Promise<string> {
  const { id: enrollmentId } = await tx.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: on.teacherId,
      packageId: on.packageId,
      slotId: on.slotId,
      snapshotPricePiasters: 300_000n,
      snapshotSessionCount: 13,
      snapshotDurationMinutes: 45,
      snapshotSubjectId: on.subjectId,
      snapshotSlotTimezone: 'Africa/Cairo',
      snapshotTrack: 'recitation',
      status: 'completed',
      confirmedAt: new Date('2026-08-01T07:01:00Z'),
      purchasedAt: new Date('2026-08-01T07:00:00Z'),
      quotedFirstSessionLocalDate: new Date('2026-08-06T00:00:00Z'),
    },
    select: { id: true },
  });
  await tx.programme.create({
    data: {
      enrollmentId,
      track: 'recitation',
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: null,
      level: 'يحفظ جزء عم',
      readiness: 'جاهز',
      expectedLength: 'ثلاثة أشهر',
      offeredAt: new Date('2026-08-02T07:00:00Z'),
      payByAt: new Date('2026-08-04T07:00:00Z'),
      paymentPlan: 'in_full',
      state: 'closed',
      closedAt: new Date('2026-11-01T07:00:00Z'),
    },
  });
  const [clock] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  await tx.enrollmentEvent.create({
    data: {
      enrollmentId,
      kind: 'completed',
      occurredAt: new Date(addDays(new Date(addMinutes(clock?.now ?? new Date(), 1)), -8)),
    },
  });
  return enrollmentId;
}

function turnOn(tx: Transaction, teacher: RecitationTeacher, gender: Gender, packageId: string) {
  return teacherCaller(tx, teacher.teacherId, gender).teacher.packages.setRenewal({
    packageId,
    enabled: true,
    idempotencyKey: `read-fields-${randomUUID()}`,
  });
}

/** Every student name an answer's late lists carry. */
function namesIn(answer: Awaited<ReturnType<typeof turnOn>>): (string | undefined)[] {
  return [
    ...(answer.lateOpen?.opened ?? []).map(({ studentName }) => studentName),
    ...(answer.lateOpen?.notOpened ?? []).map(({ studentName }) => studentName),
  ];
}

describe.each(directions)(
  'setRenewal’s late lists name only the caller’s own students, $name',
  { timeout: TIMEOUT_MS },
  ({ requester, other }) => {
    it('another teacher of the same gender reads no name of a student who is not theirs', async () => {
      await inRollback(async (tx) => {
        const owner = await recitationTeacher(tx, requester);
        const name = `طالب ${randomUUID().slice(0, 8)}`;
        const ended = await endedEightDaysAgo(tx, owner, await personOf(tx, requester, name));
        const another = await recitationTeacher(tx, requester);
        expect(namesIn(await turnOn(tx, another, requester, another.packageId))).not.toContain(
          name,
        );
        // The owner's own answer names the student: the field is there to be leaked.
        expect((await turnOn(tx, owner, requester, owner.packageId)).lateOpen?.notOpened).toEqual([
          { endedEnrollmentId: ended, cause: 'late_open_passed', studentName: name },
        ]);
      });
    });

    it('a teacher of the other gender reads no name of it, and finds no such package', async () => {
      await inRollback(async (tx) => {
        const owner = await recitationTeacher(tx, requester);
        const name = `طالب ${randomUUID().slice(0, 8)}`;
        await endedEightDaysAgo(tx, owner, await personOf(tx, requester, name));
        const theirs = await recitationTeacher(tx, other);
        expect(namesIn(await turnOn(tx, theirs, other, theirs.packageId))).not.toContain(name);
        await expect(turnOn(tx, theirs, other, owner.packageId)).rejects.toEqual(
          expect.objectContaining({ cause: expect.objectContaining({ code: 'NOT_FOUND' }) }),
        );
      });
    });
  },
);
