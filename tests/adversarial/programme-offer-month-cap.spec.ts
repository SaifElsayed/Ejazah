// 006:T035 of specs/006-programme (B-FA lane k; FR-765; SRS DEC-116's note of 2026-12-01; the owner's
// «التسميع بيبقى بالشهر …»; R-GENDER-2, R-GENDER-4; the review session's rule «adversarial in both gender
// directions plus a same-gender stranger») — a recitation offer is at most a month of the
// enrollment's weekly time (4), and the teacher's read answers that cap before a press
// (`offerTerms.maxSessionCount`), through the real `programme` router over the real booking services
// against Postgres, in both directions: a male requester and a female requester.
//
//   - the own teacher reads `maxSessionCount` 4 on the recitation programme awaiting its offer; an
//     offer of 5 is refused `recitation_sessions_above_month` and nothing is written (the programme
//     stays `awaiting_offer`); an offer of 4 is sent;
//   - the other gender's teacher and a teacher of the same gender who is not its teacher, naming that
//     enrollment, are answered exactly as for an enrollment that never existed (404, `NOT_FOUND`, no
//     field), on the offer and on the read; the programme is unchanged;
//   - its own student reads the programme with no `offerTerms` (the teacher's field alone).
//
// Not a registration of `registered-attacks.ts` alone: `programme.offer` and `programme.get` are
// registered there (`programme.attacks.ts`, on the world's ijazah programmes); this file holds a
// recitation programme with no assessment (FR-761), made for it alone. Every case runs inside one
// Prisma interactive transaction that ends by throwing, so nothing is left behind. Red first on the
// code before T035 (no cap, no field).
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
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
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
import { piasters, programmeOfferAmounts } from '../../packages/money/src/index.js';
import { addHours } from '../../packages/time/src/index.js';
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

/** The settings the offer and the read take (the seed's, the pay window 006:T035's 72 hours). */
const SETTINGS: Record<string, number> = {
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  programme_pay_rest_hours: 72,
  programme_pay_reminder_hours: 12,
  programme_renew_early_days: 3,
  programme_stop_request_days: 7,
  assessment_not_held_answer_hours: 48,
  renewal_late_open_days: 7,
  renewal_pay_days: 5,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 70,
  // 006:T048 (rule d): the offer's stretch of a held time, seeded on, and the lead it reads.
  offer_stretch_enabled: 1,
  first_session_lead_hours: 24,
};
const settings = {
  read: async <T>(key: string, schema: { parse(value: unknown): T }): Promise<T> => {
    if (!Object.hasOwn(SETTINGS, key)) throw new Error(`no setting ${key} in this spec`);
    return schema.parse(SETTINGS[key]);
  },
};

const quiet = createLogger({ level: 'info', destination: { write: () => undefined } });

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
        payee: { unverifiedInLiveMode: async () => false },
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
      email: `offer-month-cap-${randomUUID()}@example.invalid`,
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
      price30UsdCents: 300n,
      price45UsdCents: 400n,
      price60UsdCents: 500n,
      isActive: true,
    },
    select: { id: true },
  });
  const { id: slotId } = await tx.availabilitySlot.create({
    data: {
      teacherUserId: teacherId,
      dayOfWeek: 0,
      startTimeLocal: new Date('1970-01-01T18:00:00Z'),
      durationMinutes: 60,
      timezone: 'Africa/Cairo',
      isActive: true,
    },
    select: { id: true },
  });
  return { teacherId, packageId, subjectId, slotId };
}

/**
 * The student's recitation programme with no assessment (FR-761), booked an hour ago by the
 * database's clock, so its offer window (24 hours from the booking) is open: `awaiting_offer`.
 */
async function awaitingOffer(
  tx: Transaction,
  on: Awaited<ReturnType<typeof recitationTeacher>>,
  studentId: string,
): Promise<string> {
  const [clock] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  const bookedAt = new Date(addHours(clock?.now ?? new Date(), -1));
  const { id: enrollmentId } = await tx.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: on.teacherId,
      packageId: on.packageId,
      slotId: on.slotId,
      snapshotPricePiasters: 0n,
      snapshotSessionCount: 1,
      snapshotDurationMinutes: 45,
      snapshotSubjectId: on.subjectId,
      snapshotSlotTimezone: 'Africa/Cairo',
      snapshotTrack: 'recitation',
      status: 'confirmed',
      confirmedAt: bookedAt,
      purchasedAt: bookedAt,
      quotedFirstSessionLocalDate: new Date('2026-12-06T00:00:00Z'),
    },
    select: { id: true },
  });
  await tx.programme.create({
    data: {
      enrollmentId,
      track: 'recitation',
      assessmentKind: 'none',
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: null,
      state: 'awaiting_offer',
    },
  });
  return enrollmentId;
}

/** A world: the owner and its student's programme, the other gender's and a stranger teacher. */
async function worldOf(tx: Transaction, requester: Gender, other: Gender) {
  const owner = await recitationTeacher(tx, requester);
  const studentId = await personOf(tx, requester);
  const enrollmentId = await awaitingOffer(tx, owner, studentId);
  const theirs = await recitationTeacher(tx, other);
  const stranger = await recitationTeacher(tx, requester);
  return { owner, studentId, enrollmentId, theirs, stranger };
}

const offerOf = (caller: ReturnType<typeof callerAs>, enrollmentId: string, sessionCount: number) =>
  caller.programme.offer({
    enrollmentId,
    assessmentNotes: 'يحفظ جزء عم',
    durationMinutes: 45,
    sessionCount,
    idempotencyKey: `offer-month-cap-${randomUUID()}`,
  });

/** The code and the cause a refusal carries through the surface. */
async function refusalOf(attempt: () => Promise<unknown>) {
  const thrown: unknown = await attempt().then(
    () => 'answered where it must be refused',
    (error: unknown) => error,
  );
  const cause: unknown = thrown instanceof Error ? thrown.cause : undefined;
  expect(cause).toBeInstanceOf(DomainError);
  const domain = cause as DomainError;
  return { code: domain.code, cause: domain.details?.find(({ path }) => path === 'cause')?.code };
}

const stateOf = async (tx: Transaction, enrollmentId: string) =>
  (
    await tx.programme.findUniqueOrThrow({
      where: { enrollmentId },
      select: { state: true },
    })
  ).state;

describe.each(directions)(
  'a recitation offer’s month cap and its read, $name',
  { timeout: TIMEOUT_MS },
  ({ requester, other }) => {
    it('the own teacher reads the cap 4, is refused 5 by its cause with nothing written, then sends 4', async () => {
      await inRollback(async (tx) => {
        const { owner, enrollmentId } = await worldOf(tx, requester, other);
        const caller = callerAs(tx, owner.teacherId, requester);
        const read = await caller.programme.get({ enrollmentId });
        expect(read.offerTerms?.maxSessionCount).toBe(4);
        expect(await refusalOf(() => offerOf(caller, enrollmentId, 5))).toEqual({
          code: 'CONFLICT',
          cause: 'recitation_sessions_above_month',
        });
        expect(await stateOf(tx, enrollmentId)).toBe('awaiting_offer');
        await expect(offerOf(caller, enrollmentId, 4)).resolves.toMatchObject({
          total_piasters: 80_000,
        });
        expect(await stateOf(tx, enrollmentId)).toBe('offered');
      });
    });

    it('the other gender’s teacher and a same-gender stranger are answered as for an enrollment that never existed, on the offer and the read', async () => {
      await inRollback(async (tx) => {
        const { enrollmentId, theirs, stranger } = await worldOf(tx, requester, other);
        for (const [teacher, gender] of [
          [theirs, other],
          [stranger, requester],
        ] as const) {
          const caller = callerAs(tx, teacher.teacherId, gender);
          for (const count of [4, 5]) {
            await expectAnswersAsNonexistent(
              () => offerOf(caller, enrollmentId, count),
              () => offerOf(caller, randomUUID(), count),
            );
          }
          await expectAnswersAsNonexistent(
            () => caller.programme.get({ enrollmentId }),
            () => caller.programme.get({ enrollmentId: randomUUID() }),
          );
        }
        expect(await stateOf(tx, enrollmentId)).toBe('awaiting_offer');
      });
    });

    it('its own student reads no offerTerms', async () => {
      await inRollback(async (tx) => {
        const { studentId, enrollmentId } = await worldOf(tx, requester, other);
        const read = await callerAs(tx, studentId, requester, 'student').programme.get({
          enrollmentId,
        });
        expect(read.offerTerms ?? null).toBeNull();
      });
    });
  },
);
