// 006:T049 of specs/006-programme/tasks.md (R4; FR-795, FR-801; SRS DEC-140; R-GENDER-2, R-GENDER-4;
// the owner's «أ» of 2026-12-15 on the hide) — the pair's assessment notes, read, edited and hidden,
// through the real `programme` and administrator `programmes` routers over the real booking services
// against Postgres, in both directions: a male requester and a female requester.
//
//   - the own teacher edits them and both parties read them; the other gender's teacher and a teacher
//     of the same gender who is not the pair's are answered exactly as for an enrollment that never
//     existed (404, `NOT_FOUND`, no field), on the edit and the read; so is another student on the
//     read, and the student's own edit is FORBIDDEN; the text is unchanged after each;
//   - the pair's ijazah-track programme neither reads the recitation track's notes nor edits them;
//   - hidden, the text and the administrator's reason are in no answer the student gets (the details,
//     the offer with the three old fields that carry it, the ended enrollment), the reason in none the teacher gets;
//   - `programmes.hideNotes` and `programmes.showNotes` answer an administrator alone: a caller with
//     no administrator session (a teacher's or a student's bearer is none) is UNAUTHENTICATED, and one
//     short of the second factor refused, nothing written.
//
// Not a registration of `registered-attacks.ts` alone: `programme.notes.update` is registered there
// (`programme.attacks.ts`, on programmes whose notes are not written yet). Every case runs inside one
// Prisma interactive transaction that ends by throwing, so nothing is left behind.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import {
  createProgrammeAdminReads,
  createProgrammeDecisions,
  createProgrammeServices,
  programmesAdminRouter,
  programmesRouter,
} from '../../apps/api/src/modules/booking/index.js';
import { enrollmentChatBlocks } from '../../apps/api/src/modules/chat/index.js';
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
import {
  type AdminSurfaceServices,
  createAdminContext,
  createAppContext,
} from '../../apps/api/src/surfaces/context.js';
import {
  createAdminCallerFactory,
  createAdminRouter,
  createAppCallerFactory,
  createAppRouter,
  toErrorShape,
} from '../../apps/api/src/surfaces/procedures.js';
import {
  unusedAdminServices,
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
type Track = 'recitation' | 'ijazah_track';

const TEXT = 'يحفظ جزء عم ويخطئ في المتشابه';
const REASON = 'شكوى من ولي الأمر';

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
    // 005:T043: as `main.ts` hands it in.
    chatBlocks: enrollmentChatBlocks,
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
      email: `notes-attack-${randomUUID()}@example.invalid`,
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

/** An approved teacher of `gender`, with a programme package of each track and two weekly times. */
async function teacherOf(tx: Transaction, gender: Gender) {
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
  const on = async (track: Track, dayOfWeek: number) => {
    const { id: packageId } = await tx.package.create({
      data: {
        teacherUserId: teacherId,
        subjectId,
        track,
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
        dayOfWeek,
        startTimeLocal: new Date('1970-01-01T18:00:00Z'),
        durationMinutes: 60,
        timezone: 'Africa/Cairo',
        isActive: true,
      },
      select: { id: true },
    });
    return { packageId, slotId };
  };
  return {
    teacherId,
    subjectId,
    recitation: await on('recitation', 0),
    ijazah_track: await on('ijazah_track', 2),
  };
}

/**
 * The student's programme on `track` with no assessment (FR-761), booked an hour ago by the
 * database's clock, so its offer window (24 hours from the booking) is open: `awaiting_offer`.
 */
async function awaitingOffer(
  tx: Transaction,
  on: Awaited<ReturnType<typeof teacherOf>>,
  studentId: string,
  track: Track = 'recitation',
): Promise<string> {
  const [clock] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  const bookedAt = new Date(addHours(clock?.now ?? new Date(), -1));
  const { id: enrollmentId } = await tx.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: on.teacherId,
      packageId: on[track].packageId,
      slotId: on[track].slotId,
      snapshotPricePiasters: 0n,
      snapshotSessionCount: 1,
      snapshotDurationMinutes: 45,
      snapshotSubjectId: on.subjectId,
      snapshotSlotTimezone: 'Africa/Cairo',
      snapshotTrack: track,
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
      track,
      assessmentKind: 'none',
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: track === 'recitation' ? null : 25,
      state: 'awaiting_offer',
    },
  });
  return enrollmentId;
}

/** The owner's recitation programme, its offer sent with TEXT; the other gender's and strangers. */
async function worldOf(tx: Transaction, requester: Gender, other: Gender) {
  const owner = await teacherOf(tx, requester);
  const studentId = await personOf(tx, requester);
  const enrollmentId = await awaitingOffer(tx, owner, studentId);
  const teacher = callerAs(tx, owner.teacherId, requester);
  await teacher.programme.offer({
    enrollmentId,
    assessmentNotes: TEXT,
    durationMinutes: 45,
    sessionCount: 4,
    idempotencyKey: key(),
  });
  return {
    owner,
    studentId,
    enrollmentId,
    teacher,
    student: callerAs(tx, studentId, requester, 'student'),
    strangers: {
      teachers: [
        callerAs(tx, (await teacherOf(tx, other)).teacherId, other),
        callerAs(tx, (await teacherOf(tx, requester)).teacherId, requester),
      ],
      students: [
        callerAs(tx, await personOf(tx, other), other, 'student'),
        callerAs(tx, await personOf(tx, requester), requester, 'student'),
      ],
    },
  };
}

const key = () => `notes-attack-${randomUUID()}`;
const edit = (caller: ReturnType<typeof callerAs>, enrollmentId: string, text: string) =>
  caller.programme.notes.update({ enrollmentId, text, idempotencyKey: key() });

/** The notes as the tables hold them, with the count of their edits. */
const rowsOf = (tx: Transaction, teacherId: string) =>
  tx.assessmentNote.findMany({
    where: { teacherUserId: teacherId },
    orderBy: { track: 'asc' },
    select: {
      track: true,
      notes: true,
      editedAt: true,
      hiddenAt: true,
      _count: { select: { edits: true } },
    },
  });

async function codeOf(call: Promise<unknown>): Promise<string> {
  const refusal: unknown = await call.then(
    () => new Error('answered where it must be refused'),
    (error: unknown) => error,
  );
  return toErrorShape(refusal as Parameters<typeof toErrorShape>[0]).body.code;
}

const adminCallerFor = createAdminCallerFactory(
  createAdminRouter({ programmes: programmesAdminRouter }),
);

/** The administrator surface on the case's transaction, under `session`. */
function adminCaller(
  tx: Transaction,
  session: Parameters<typeof createAdminContext>[0]['session'],
) {
  const programmes = {
    ...createProgrammeDecisions({
      idempotency: {
        runOn: async (on, _request, effect) => ({ outcome: await effect(on), replayed: false }),
      },
      settings,
      deleteProgrammeCard: async () => undefined,
      log: quiet,
    }),
    ...createProgrammeAdminReads({
      settings,
      payments: {
        payee: { unverifiedInLiveMode: async () => false },
        monthOrders: async () => Promise.reject(new Error('no month to read here')),
        ordersOf: async () => [],
        assessmentReleased: async () => false,
      },
    }),
  };
  return adminCallerFor(
    createAdminContext({
      session,
      log: quiet,
      administration: {
        transactions: { run: (work) => work(tx) },
        auditWriter: { write: async () => undefined },
      },
      services: new Proxy(unusedAdminServices, {
        get: (target, name, receiver) =>
          name === 'programmes' ? programmes : Reflect.get(target, name, receiver),
      }) as AdminSurfaceServices,
      rateLimiter: { check: async () => undefined } as unknown as RateLimiter,
      clientAddress: '203.0.113.9',
    }),
  );
}

async function administrator(tx: Transaction) {
  const { id: adminId } = await tx.adminUser.create({
    data: {
      email: `notes-attack-admin-${randomUUID()}@example.invalid`,
      mfaSecretEncrypted: Buffer.from('spec'),
      displayName: 'Adversarial administrator',
      isActive: true,
    },
    select: { id: true },
  });
  return adminCaller(tx, { adminId, sessionId: randomUUID(), mfaVerified: true });
}

describe.each(directions)(
  'the pair’s assessment notes, $name',
  { timeout: TIMEOUT_MS },
  ({ requester, other }) => {
    it('the own teacher edits them, both parties read them, the student’s without the pen', async () => {
      await inRollback(async (tx) => {
        const { enrollmentId, teacher, student } = await worldOf(tx, requester, other);
        await expect(edit(teacher, enrollmentId, 'أتم جزء تبارك')).resolves.toMatchObject({
          text: 'أتم جزء تبارك',
          canEdit: true,
        });
        expect((await student.programme.get({ enrollmentId })).notes).toMatchObject({
          text: 'أتم جزء تبارك',
          canEdit: false,
        });
      });
    });

    it('every other teacher and student is answered as for an enrollment that never existed, and the student’s edit is FORBIDDEN', async () => {
      await inRollback(async (tx) => {
        const { owner, enrollmentId, student, strangers } = await worldOf(tx, requester, other);
        const before = await rowsOf(tx, owner.teacherId);
        for (const caller of strangers.teachers) {
          await expectAnswersAsNonexistent(
            () => edit(caller, enrollmentId, 'نص غريب'),
            () => edit(caller, randomUUID(), 'نص غريب'),
          );
        }
        for (const caller of [...strangers.teachers, ...strangers.students]) {
          await expectAnswersAsNonexistent(
            () => caller.programme.get({ enrollmentId }),
            () => caller.programme.get({ enrollmentId: randomUUID() }),
          );
        }
        for (const caller of [student, ...strangers.students]) {
          expect(await codeOf(edit(caller, enrollmentId, 'نص الطالب'))).toBe('FORBIDDEN');
        }
        expect(await rowsOf(tx, owner.teacherId)).toEqual(before);
      });
    });

    it('the pair’s other track neither reads them nor edits them', async () => {
      await inRollback(async (tx) => {
        const { owner, studentId, teacher, student } = await worldOf(tx, requester, other);
        const ijazah = await awaitingOffer(tx, owner, studentId, 'ijazah_track');
        for (const caller of [teacher, student]) {
          const read = await caller.programme.get({ enrollmentId: ijazah });
          expect(read.notes).toBeNull();
          expect(JSON.stringify(read)).not.toContain(TEXT);
        }
        expect(await codeOf(edit(teacher, ijazah, 'نص المسار الآخر'))).toBe('CONFLICT');
        expect(await rowsOf(tx, owner.teacherId)).toMatchObject([
          { track: 'recitation', notes: TEXT, _count: { edits: 1 } },
        ]);
      });
    });

    // 005:T043 (batch A1; decisions 2 and 27).
    describe('the edit stops, and what is written stays read by both', () => {
      /** Neither party loses the text; the teacher has no pen and his edit is refused for `cause`. */
      const closed = async (
        tx: Transaction,
        { owner, enrollmentId, teacher, student }: Awaited<ReturnType<typeof worldOf>>,
        cause: 'gender_mismatch' | 'chat_blocked',
      ) => {
        const before = await rowsOf(tx, owner.teacherId);
        const refusal: unknown = await edit(teacher, enrollmentId, 'نص بعد الإغلاق').catch(
          (error: unknown) => error,
        );
        const { body } = toErrorShape(refusal as Parameters<typeof toErrorShape>[0]);
        expect(body.code).toBe('CONFLICT');
        expect(body.details).toEqual([{ path: 'cause', code: cause }]);
        expect((await teacher.programme.get({ enrollmentId })).notes).toMatchObject({
          text: TEXT,
          canEdit: false,
        });
        expect((await student.programme.get({ enrollmentId })).notes?.text).toBe(TEXT);
        expect(await rowsOf(tx, owner.teacherId)).toEqual(before);
      };
      const block = (tx: Transaction, enrollmentId: string, by: string, on: string) =>
        tx.chatBlock.create({
          data: {
            enrollmentId,
            blockerUserId: by,
            blockedUserId: on,
            blockedAt: new Date('2026-12-01T08:00:00Z'),
          },
          select: { id: true },
        });

      it('one gender corrected since: gender_mismatch', async () => {
        await inRollback(async (tx) => {
          const world = await worldOf(tx, requester, other);
          await tx.user.update({ where: { id: world.studentId }, data: { gender: other } });
          await closed(tx, world, 'gender_mismatch');
        });
      });

      it('the student blocks him: chat_blocked, until the block is lifted', async () => {
        await inRollback(async (tx) => {
          const world = await worldOf(tx, requester, other);
          const { id } = await block(
            tx,
            world.enrollmentId,
            world.studentId,
            world.owner.teacherId,
          );
          await closed(tx, world, 'chat_blocked');
          await tx.chatBlock.update({ where: { id }, data: { liftedAt: new Date() } });
          await expect(
            edit(world.teacher, world.enrollmentId, 'بعد رفع الحظر'),
          ).resolves.toMatchObject({ canEdit: true });
        });
      });

      it('the student blocks him on the pair’s newest month: an older month’s page is no way round it', async () => {
        await inRollback(async (tx) => {
          const world = await worldOf(tx, requester, other);
          await tx.enrollment.update({
            where: { id: world.enrollmentId },
            data: { purchasedAt: new Date('2026-11-01T08:00:00Z') },
          });
          const newest = await awaitingOffer(tx, world.owner, world.studentId);
          await block(tx, newest, world.studentId, world.owner.teacherId);
          await closed(tx, world, 'chat_blocked');
        });
      });

      it('the teacher’s own block stops nothing', async () => {
        await inRollback(async (tx) => {
          const world = await worldOf(tx, requester, other);
          const { teacher, enrollmentId, owner, studentId } = world;
          await block(tx, enrollmentId, owner.teacherId, studentId);
          expect((await teacher.programme.get({ enrollmentId })).notes?.canEdit).toBe(true);
          await expect(edit(teacher, enrollmentId, 'أتم جزء تبارك')).resolves.toMatchObject({
            text: 'أتم جزء تبارك',
            canEdit: true,
          });
        });
      });
    });

    it('hidden, the student reads neither the text nor the reason, running or ended; the teacher never the reason', async () => {
      await inRollback(async (tx) => {
        const { owner, enrollmentId, teacher, student } = await worldOf(tx, requester, other);
        const admin = await administrator(tx);
        const [row] = await rowsOf(tx, owner.teacherId);
        const named = {
          enrollmentId,
          textRead: row!.notes,
          reason: REASON,
        };
        await admin.programmes.hideNotes({ ...named, idempotencyKey: key() });
        const secrets = [TEXT, REASON];
        const withheld = async () => {
          const read = await student.programme.get({ enrollmentId });
          expect(read.notes).toBeNull();
          expect(read.offer?.notesWithheld).toBe(true);
          for (const secret of secrets) expect(JSON.stringify(read)).not.toContain(secret);
        };
        await withheld();
        const teacherRead = await teacher.programme.get({ enrollmentId });
        expect(teacherRead.notes).toMatchObject({ text: TEXT, hidden: true });
        expect(JSON.stringify(teacherRead)).not.toContain(REASON);
        await tx.programme.update({
          where: { enrollmentId },
          data: { state: 'closed', closedAt: new Date() },
        });
        await tx.enrollment.update({
          where: { id: enrollmentId },
          data: { status: 'cancelled', cancellationReason: 'programme_stopped' },
        });
        await withheld();
        await admin.programmes.showNotes({ ...named, idempotencyKey: key() });
        const shown = await student.programme.get({ enrollmentId });
        expect(shown.notes?.text).toBe(TEXT);
        expect(shown.offer).toMatchObject({
          assessmentNotes: TEXT,
          level: TEXT,
          readiness: TEXT,
          expectedLength: TEXT,
        });
        expect(JSON.stringify(shown)).not.toContain(REASON);
      });
    });

    it('a teacher and a student, who hold no administrator session, hide and show nothing', async () => {
      await inRollback(async (tx) => {
        const { owner, studentId, enrollmentId } = await worldOf(tx, requester, other);
        const before = await rowsOf(tx, owner.teacherId);
        const input = () => ({
          enrollmentId,
          textRead: before[0]!.notes,
          reason: REASON,
          idempotencyKey: key(),
        });
        // A user's bearer resolves to no administrator session; nor does a password with no code.
        const unsigned = adminCaller(tx, null);
        expect(await codeOf(unsigned.programmes.hideNotes(input()))).toBe('UNAUTHENTICATED');
        expect(await codeOf(unsigned.programmes.showNotes(input()))).toBe('UNAUTHENTICATED');
        for (const adminId of [owner.teacherId, studentId]) {
          const halfway = adminCaller(tx, { adminId, sessionId: randomUUID(), mfaVerified: false });
          expect(await codeOf(halfway.programmes.hideNotes(input()))).toBe('MFA_REQUIRED');
          expect(await codeOf(halfway.programmes.showNotes(input()))).toBe('MFA_REQUIRED');
        }
        expect(await rowsOf(tx, owner.teacherId)).toEqual(before);
      });
    });
  },
);
