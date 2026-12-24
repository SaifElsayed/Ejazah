// 006:T028 amended (B-FA lane r2; SRS DEC-116's note of 2026-12-01; R-GENDER-2, R-GENDER-4; the
// review session's rule «adversarial in both gender directions plus a same-gender stranger» and the
// owner's «موافق» on the read field «another teacher reads nothing») — `programme.setRenewal` and
// `programme.get`'s renewal fields, through the real `programme` router over the real booking
// services against Postgres, in both directions: a male requester and a female requester.
//
//   - the own teacher reads the switch of their own ended recitation enrollment and the late
//     turn-on's outcome before pressing (`renewalLateOpen`), then turns it on: the renewal opens
//     (ended 2 days ago), and the read shows the switch on, locked until the window's end;
//   - the other gender's teacher and a teacher of the same gender who is not its teacher, naming
//     that enrollment, are answered exactly as for an enrollment that never existed (404,
//     `NOT_FOUND`, no field), on the switch and on the read, and the switch is unchanged;
//   - its own student reads the programme with no renewal field, and is FORBIDDEN the switch;
//   - an input naming a teacher is refused VALIDATION_FAILED before any read.
//
// Not a registration of `registered-attacks.ts` alone: `programme.setRenewal` is registered there
// too (`programme.attacks.ts`, on the world's ijazah programmes, `not_recitation_programme`); this
// file holds the recitation enrollments. Every case runs inside one Prisma interactive transaction
// that ends by throwing, so nothing is left behind.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import {
  createProgrammeServices,
  programmesRouter,
} from '../../apps/api/src/modules/booking/index.js';
import {
  closeDatabase,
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
import { piasters, programmeOfferAmounts } from '../../packages/money/src/index.js';
import { addDays, addMinutes, dateColumnOf, localDateIn } from '../../packages/time/src/index.js';
import { directions, expectAnswersAsNonexistent } from './procedure-harness.js';
import { bindStandInEgpView } from '../db-integrity/pricing.fixtures.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindStandInEgpView();

const TIMEOUT_MS = 180_000;
type Gender = 'male' | 'female';

const database = whenDatabaseSpecs(() =>
  openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 2,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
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
      { timeout: 60_000 },
    );
  } catch (error: unknown) {
    if (error !== ROLLBACK) throw error;
  }
}

/** The settings the switch and the read take: 7 days late, 5 to pay, the rates, the read's own. */
const SETTINGS: Record<string, number> = {
  renewal_late_open_days: 7,
  renewal_pay_days: 5,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 70,
  programme_renew_early_days: 3,
  programme_stop_request_days: 7,
  programme_pay_reminder_hours: 12,
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  assessment_not_held_answer_hours: 48,
  // PR #165 r1 Minor 1: the renewal's quote, the first weekly time the lead after its opening.
  first_session_lead_hours: 12,
};
const settings = {
  read: async <T>(key: string, schema: { parse(value: unknown): T }): Promise<T> => {
    if (!Object.hasOwn(SETTINGS, key)) throw new Error(`no setting ${key} in this spec`);
    return schema.parse(SETTINGS[key]);
  },
};

const quiet = createLogger({ level: 'info', destination: { write: () => undefined } });

/** PR #165 r1, the owner's «موافق ب»: the payee as payments reads it, unverified in a case that says so. */
let payeeUnverified = false;

/** Booking's `programme` services, every transaction the case's own. */
function programmeOn(tx: Transaction) {
  return createProgrammeServices({
    idempotency: { run: (_request, effect) => effect(tx) },
    settings,
    amounts: programmeOfferAmounts,
    log: quiet,
    reads: {
      transactions: { run: (work) => work(tx) },
      payments: {
        payee: { unverifiedInLiveMode: async () => payeeUnverified },
        monthOrders: async () => Promise.reject(new Error('no month to pay here')),
        cardOf: async () => null,
        // B-MW lane h (Q-h2; rule d): no assessment order is seeded; the fee is not under test.
        assessmentPaidOf: async () => piasters(0),
      },
    },
  });
}

const callerFor = createAppCallerFactory(createAppRouter({ programme: programmesRouter }));

type Role = 'teacher' | 'student';

function callerAs(tx: Transaction, userId: string, gender: Gender, role: Role = 'teacher') {
  const base = {
    userId,
    sessionId: randomUUID(),
    gender,
    preferredLanguage: 'ar' as const,
    accountStatus: 'active' as const,
  };
  const session =
    role === 'student'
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
      log: quiet,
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
        booking: new Proxy(unusedBookingServices, {
          get: (target, member) =>
            member === 'programme' ? programmeOn(tx) : Reflect.get(target, member),
        }),
        checkout: unusedCheckoutServices,
        sessions: unusedSessionsServices,
        chat: unusedChatServices,
        certification: unusedCertificationServices,
        moderation: unusedModerationServices,
        catalog: unusedCatalogServices,
      },
    }),
  );
}

async function personOf(tx: Transaction, gender: Gender): Promise<string> {
  const { id } = await tx.user.create({
    data: {
      email: `renewal-switch-${randomUUID()}@example.invalid`,
      gender,
      dateOfBirth: new Date('1990-04-12'),
      displayName: 'محمد عبدالله',
      preferredLanguage: 'ar',
      timezone: 'Africa/Cairo',
      accountStatus: 'active',
    },
    select: { id: true },
  });
  return id;
}

/** An approved teacher of `gender` with a recitation programme package and a weekly time. */
async function recitationTeacher(tx: Transaction, gender: Gender) {
  const teacherId = await personOf(tx, gender);
  await tx.teacherProfile.create({
    data: {
      chosenTracks: ['recitation', 'ijazah_track'],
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
      price30UsdCents: 400n,
      price45UsdCents: 500n,
      price60UsdCents: 600n,
      isActive: true,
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

/**
 * The student's recitation programme (4 sessions, a month: 006:T035, FR-765), its switch off,
 * its last regular session ended `daysAgo` days (less a minute) ago, completed then.
 */
async function endedDaysAgo(
  tx: Transaction,
  on: RecitationTeacher,
  studentId: string,
  daysAgo: number,
): Promise<string> {
  const { id: enrollmentId } = await tx.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: on.teacherId,
      packageId: on.packageId,
      slotId: on.slotId,
      snapshotPricePiasters: 100_000n,
      snapshotSessionCount: 5,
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
      assessmentNotes: 'يحفظ جزء عم',
      offeredAt: new Date('2026-08-02T07:00:00Z'),
      payByAt: new Date('2026-08-05T07:00:00Z'),
      paymentPlan: 'in_full',
      state: 'closed',
      closedAt: new Date('2026-11-01T07:00:00Z'),
      renewalEnabled: false,
    },
  });
  const [clock] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  const endedAt = new Date(addDays(new Date(addMinutes(clock?.now ?? new Date(), 1)), -daysAgo));
  // 006:T047 (rule d): the month's last regular session, whose end the renewal counts from.
  await tx.session.create({
    data: {
      enrollmentId,
      teacherUserId: on.teacherId,
      studentUserId: studentId,
      sequenceNumber: 5,
      programmeMonth: 1,
      scheduledDateLocal: dateColumnOf(localDateIn(endedAt, 'Africa/Cairo')),
      scheduledStartTimeLocal: new Date('1970-01-01T09:00:00Z'),
      timezone: 'Africa/Cairo',
      scheduledStartAt: new Date(addMinutes(endedAt, -45)),
      scheduledEndAt: endedAt,
      status: 'done',
    },
  });
  await tx.enrollmentEvent.create({
    data: { enrollmentId, kind: 'completed', occurredAt: endedAt },
  });
  return enrollmentId;
}

const setRenewal = (
  caller: ReturnType<typeof callerAs>,
  enrollmentId: string,
  extra: object = {},
) =>
  caller.programme.setRenewal({
    enrollmentId,
    on: true,
    idempotencyKey: `renewal-switch-${randomUUID()}`,
    ...extra,
  } as Parameters<typeof caller.programme.setRenewal>[0]);

const switchOf = async (tx: Transaction, enrollmentId: string) =>
  (
    await tx.programme.findUniqueOrThrow({
      where: { enrollmentId },
      select: { renewalEnabled: true },
    })
  ).renewalEnabled;

/** A world: the owner, its student's ended enrollment, the other gender's and a stranger teacher. */
async function worldOf(tx: Transaction, requester: Gender, other: Gender, daysAgo = 2) {
  const owner = await recitationTeacher(tx, requester);
  const studentId = await personOf(tx, requester);
  const enrollmentId = await endedDaysAgo(tx, owner, studentId, daysAgo);
  const theirs = await recitationTeacher(tx, other);
  const stranger = await recitationTeacher(tx, requester);
  return { owner, studentId, enrollmentId, theirs, stranger };
}

describe.each(directions)(
  'programme.setRenewal and its read, $name',
  { timeout: TIMEOUT_MS },
  ({ requester, other }) => {
    it('the own teacher reads the outcome before pressing, then opens the renewal and reads it locked', async () => {
      await inRollback(async (tx) => {
        const { owner, enrollmentId } = await worldOf(tx, requester, other);
        const caller = callerAs(tx, owner.teacherId, requester);
        const before = await caller.programme.get({ enrollmentId });
        expect(before.renewalEnabled).toBe(false);
        expect(before.renewalLateOpen?.state).toBe('can_open');
        const answer = await setRenewal(caller, enrollmentId);
        expect(answer.renewalEnabled).toBe(true);
        expect(answer.lateOpen?.outcome).toBe('opened');
        const after = await caller.programme.get({ enrollmentId });
        expect(after.renewalEnabled).toBe(true);
        expect(after.renewalLockedUntil).toEqual(expect.any(String));
        expect(after).not.toHaveProperty('renewalLateOpen');
      });
    });

    it('the other gender’s teacher and a same-gender stranger are answered as for an enrollment that never existed, on the switch and the read', async () => {
      await inRollback(async (tx) => {
        const { enrollmentId, theirs, stranger } = await worldOf(tx, requester, other);
        for (const [teacher, gender] of [
          [theirs, other],
          [stranger, requester],
        ] as const) {
          const caller = callerAs(tx, teacher.teacherId, gender);
          await expectAnswersAsNonexistent(
            () => setRenewal(caller, enrollmentId),
            () => setRenewal(caller, randomUUID()),
          );
          await expectAnswersAsNonexistent(
            () => caller.programme.get({ enrollmentId }),
            () => caller.programme.get({ enrollmentId: randomUUID() }),
          );
        }
        expect(await switchOf(tx, enrollmentId)).toBe(false);
      });
    });

    it('its own student reads no renewal field and is FORBIDDEN the switch', async () => {
      await inRollback(async (tx) => {
        const { studentId, enrollmentId } = await worldOf(tx, requester, other);
        const caller = callerAs(tx, studentId, requester, 'student');
        const read = await caller.programme.get({ enrollmentId });
        expect(read).not.toHaveProperty('renewalEnabled');
        expect(read).not.toHaveProperty('renewalLockedUntil');
        expect(read).not.toHaveProperty('renewalLateOpen');
        const refused: unknown = await setRenewal(caller, enrollmentId).catch(
          (error: unknown) => error,
        );
        expect(toErrorShape(refused as Parameters<typeof toErrorShape>[0]).body.code).toBe(
          'FORBIDDEN',
        );
        expect(await switchOf(tx, enrollmentId)).toBe(false);
      });
    });

    // PR #165 r1, the owner's «موافق ب» (2026-12-02): Follow-up 1's causes on the late path
    // (003:T145: a hidden package is none, it renews). The
    // own teacher reads each before a press and is refused it, nothing written; the other gender's
    // teacher and a stranger still read nothing. The review session (2026-12-02): a suspended party is
    // answered `renewal_unavailable`, and nothing the teacher reads or is refused carries «suspend».
    const followUpCases: readonly {
      readonly cause: 'payee_unverified' | 'renewal_unavailable';
      /** Its name, where two cases answer one cause. */
      readonly name?: string;
      readonly make: (tx: Transaction, world: Awaited<ReturnType<typeof worldOf>>) => Promise<void>;
    }[] = [
      {
        cause: 'payee_unverified',
        make: async () => {
          payeeUnverified = true;
        },
      },
      {
        cause: 'renewal_unavailable',
        make: async (tx, { studentId }) => {
          await tx.user.update({ where: { id: studentId }, data: { accountStatus: 'suspended' } });
        },
      },
      {
        // 003:T144 (batch A1): the student's gender corrected since; the answer names no gender.
        cause: 'renewal_unavailable',
        name: 'renewal_unavailable (the two genders differ)',
        make: async (tx, { studentId }) => {
          await tx.user.update({ where: { id: studentId }, data: { gender: other } });
        },
      },
    ];
    for (const { cause, name = cause, make } of followUpCases) {
      it(`${name}: the own teacher reads it before pressing and is refused it; the others read nothing`, async () => {
        try {
          await inRollback(async (tx) => {
            const world = await worldOf(tx, requester, other);
            await make(tx, world);
            const caller = callerAs(tx, world.owner.teacherId, requester);
            const before = await caller.programme.get({ enrollmentId: world.enrollmentId });
            expect(JSON.stringify(before)).not.toMatch(/suspend/i);
            expect(before.renewalLateOpen).toStrictEqual({
              state: cause,
              endedAt: expect.any(String),
              until: expect.any(String),
            });
            const refused: unknown = await setRenewal(caller, world.enrollmentId).catch(
              (error: unknown) => error,
            );
            const shape = toErrorShape(refused as Parameters<typeof toErrorShape>[0]);
            expect(shape.body.code).toBe('CONFLICT');
            // The cause alone: no party, no account, no id beyond the caller's own enrollment.
            expect(JSON.stringify(shape.body)).not.toContain(world.studentId);
            expect(JSON.stringify(shape.body)).not.toMatch(
              /student|teacher_suspended|accountStatus/,
            );
            expect(JSON.stringify(shape.body)).toContain(cause);
            expect(JSON.stringify(shape.body)).not.toMatch(/suspend|gender|male/i);
            expect(await switchOf(tx, world.enrollmentId)).toBe(false);
            for (const [teacher, gender] of [
              [world.theirs, other],
              [world.stranger, requester],
            ] as const) {
              const stranger = callerAs(tx, teacher.teacherId, gender);
              await expectAnswersAsNonexistent(
                () => setRenewal(stranger, world.enrollmentId),
                () => setRenewal(stranger, randomUUID()),
              );
              await expectAnswersAsNonexistent(
                () => stranger.programme.get({ enrollmentId: world.enrollmentId }),
                () => stranger.programme.get({ enrollmentId: randomUUID() }),
              );
            }
          });
        } finally {
          payeeUnverified = false;
        }
      });
    }

    it('refuses an input naming a teacher VALIDATION_FAILED before any read', async () => {
      await inRollback(async (tx) => {
        const { owner, enrollmentId, theirs } = await worldOf(tx, requester, other);
        const refused: unknown = await setRenewal(
          callerAs(tx, theirs.teacherId, other),
          enrollmentId,
          { teacherUserId: owner.teacherId },
        ).catch((error: unknown) => error);
        expect(toErrorShape(refused as Parameters<typeof toErrorShape>[0]).body.code).toBe(
          'VALIDATION_FAILED',
        );
        expect(await switchOf(tx, enrollmentId)).toBe(false);
      });
    });
  },
);
