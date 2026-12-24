// 006:T081 (SRS DEC-198; FR-706) — the time to pay stands still while a suspension is open, over the
// real tables as the application role: an `offered` programme's `pay_by_at` moves in the closing's own
// transaction by as long as paying was shut, an offer's after its assessment and a renewal's, which has
// no session, alike; by the whole when both parties were suspended and the last case closes; a second
// suspension adds its own time only; nothing where the suspension ends the enrollment.
//
// Every world is committed: the suspensions through identity's `StandingService` with booking's
// subscriber, the closings through sessions' reinstatement and `cases.resolve` / `cases.dismiss`, as
// `main.ts` binds them. The deadline is the database's clock's, so a suspension's beginning is moved
// back on its case.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  checkedProgrammePay,
  createEnrollmentSide,
  createProgrammeWindows,
  terminationSubscriber,
} from '../../apps/api/src/modules/booking/index.js';
import { revokeSubjects } from '../../apps/api/src/modules/catalog/index.js';
import {
  AccountConsequences,
  StandingService,
  standingStoreOver,
} from '../../apps/api/src/modules/identity/index.js';
import {
  checkoutOrdersAmong,
  createProgrammePayee,
  orderStandingsOf,
} from '../../apps/api/src/modules/payments/index.js';
import {
  createCaseClosing,
  createRemedyOffer,
  createSuspensionCase,
  createTeacherReinstatement,
} from '../../apps/api/src/modules/sessions/index.js';
import { openRequestOf } from '../../apps/api/src/modules/verification/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { addHours, addMinutes, measureSeconds } from '../../packages/time/src/index.js';
import { CAIRO, confirmationWorld, THURSDAY_0900 } from './confirmation-world';
import { connectAsApplication, type Db, makeAdmin } from './harness';
import { bindStandInEgpView } from './pricing.fixtures.js';

bindStandInEgpView();

const SETTINGS: Record<string, number> = {
  makeup_choice_window_days: 7,
  makeup_counter_answer_hours: 72,
  first_session_lead_hours: 12,
  makeup_times_minimum: 2,
  makeup_time_horizon_days: 14,
  makeup_end_placement_enabled: 1,
  slot_release_buffer_weeks: 0,
  admin_list_page_size: 50,
  assessment_not_held_answer_hours: 48,
};
const settings: SettingsReader = { read: async (key, schema) => schema.parse(SETTINGS[key]) };

const lines: { fields: Readonly<Record<string, unknown>> }[] = [];
const log = {
  info: (fields: Readonly<Record<string, unknown>>) => void lines.push({ fields }),
  warn: () => undefined,
} as never;
const deleteProgrammeCard = async () => undefined;

let database: Database;
let db: Db;
let admin: string;
let standing: StandingService;

const enrollments = createEnrollmentSide({ settings, programmes: { deleteProgrammeCard, log } });
const offers = createRemedyOffer({ enrollments, settings, log });
const closing = createCaseClosing({
  log,
  suspension: createSuspensionCase({ enrollments, offers, log }),
});

beforeAll(async () => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  db = await connectAsApplication();
  admin = await makeAdmin(db);
  const consequences = new AccountConsequences();
  consequences.subscribe(terminationSubscriber({ orders: orderStandingsOf, log }));
  standing = new StandingService({
    store: standingStoreOver(database),
    consequences,
    revokeSubjects,
    hasOpenIdentityRequest: async (tx, userId) => (await openRequestOf(tx, userId)) !== null,
    reinstatement: createTeacherReinstatement({ enrollments, offers, log }),
  });
});

afterAll(async () => {
  await db?.end();
  if (database !== undefined) await closeDatabase(database);
});

const { person } = confirmationWorld(() => database);

const steps = () =>
  createProgrammeWindows({
    transactions: transactionsOver(database),
    settings,
    payee: createProgrammePayee({ paymentMode: 'test', cipher: { decrypt: () => 'rcpt_probe' } }),
    deleteProgrammeCard,
    orders: checkoutOrdersAmong,
    log,
  });

/** `hours` before the run, by the database's clock. */
async function ago(hours: number): Promise<Date> {
  const [{ now }] = await database.$queryRaw<[{ now: Date }]>`SELECT clock_timestamp() AS now`;
  return new Date(addHours(now, -hours));
}

interface Offered {
  readonly studentId: string;
  readonly teacherId: string;
  readonly enrollmentId: string;
  readonly payByAt: Date;
}

/**
 * A recitation programme `offered` `sentHoursAgo` before the run, to be paid by `dueHoursAgo` before it:
 * an offer after its paid assessment, held, or a renewal, which has no session.
 */
async function offered(
  kind: 'offer' | 'renewal',
  { sentHoursAgo, dueHoursAgo }: { readonly sentHoursAgo: number; readonly dueHoursAgo: number },
): Promise<Offered> {
  const [studentId, teacherId] = [await person('male'), await person('male')];
  await database.userRole.createMany({
    data: [
      { userId: studentId, role: 'student', status: 'active' },
      { userId: teacherId, role: 'teacher', status: 'active' },
    ],
  });
  await database.teacherProfile.create({
    data: {
      chosenTracks: ['recitation', 'ijazah_track'],
      userId: teacherId,
      bio: 'Probe',
      qualificationSummary: 'Probe',
      verificationStatus: 'approved',
    },
  });
  const { id: subjectId } = await database.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  const { id: packageId } = await database.package.create({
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
  const { id: slotId } = await database.availabilitySlot.create({
    data: {
      teacherUserId: teacherId,
      dayOfWeek: 4,
      startTimeLocal: THURSDAY_0900,
      durationMinutes: 60,
      timezone: CAIRO,
      isActive: true,
    },
    select: { id: true },
  });
  const offeredAt = await ago(sentHoursAgo);
  const payByAt = await ago(dueHoursAgo);
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: teacherId,
      packageId,
      slotId,
      snapshotPricePiasters: 80_000n,
      snapshotSessionCount: 4,
      snapshotDurationMinutes: 30,
      snapshotSubjectId: subjectId,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: 'recitation',
      status: 'confirmed',
      confirmedAt: offeredAt,
      purchasedAt: offeredAt,
      quotedFirstSessionLocalDate: new Date('2026-11-05T00:00:00Z'),
    },
    select: { id: true },
  });
  await database.programme.create({
    data: {
      enrollmentId,
      state: 'offered',
      track: 'recitation',
      ...(kind === 'renewal' ? { assessmentKind: 'none' as const } : {}),
      assessmentNotes: 'يحفظ جزء عم',
      offeredAt,
      payByAt,
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: null,
    },
  });
  if (kind === 'offer') {
    const endsAt = new Date(addHours(offeredAt, -2));
    await database.session.create({
      data: {
        enrollmentId,
        teacherUserId: teacherId,
        studentUserId: studentId,
        sequenceNumber: 1,
        scheduledDateLocal: new Date('2026-11-20T00:00:00Z'),
        scheduledStartTimeLocal: THURSDAY_0900,
        timezone: CAIRO,
        scheduledStartAt: new Date(addMinutes(endsAt, -30)),
        scheduledEndAt: endsAt,
        status: 'done',
      },
    });
  }
  return { studentId, teacherId, enrollmentId, payByAt };
}

type Reason = 'teacher_suspended' | 'student_suspended';

/** Suspends the party, the case's beginning moved back to `hoursAgo` before the run; the case. */
async function suspended(on: Offered, reason: Reason, hoursAgo: number): Promise<string> {
  await database.$transaction((tx) =>
    reason === 'teacher_suspended'
      ? standing.suspend(tx, admin, on.teacherId)
      : standing.suspendStudent(tx, admin, on.studentId),
  );
  const { id } = await database.dispute.findFirstOrThrow({
    where: { enrollmentId: on.enrollmentId, reason, status: 'open' },
    select: { id: true },
  });
  await database.dispute.update({ where: { id }, data: { createdAt: await ago(hoursAgo) } });
  return id;
}

const reinstateTeacher = (on: Offered) =>
  database.$transaction((tx) => standing.reinstate(tx, admin, on.teacherId));
/** The student's account back; the case stays open until it is resolved. */
const reinstateStudent = (on: Offered) =>
  database.$transaction((tx) => standing.reinstateStudent(tx, admin, on.studentId));
const cleared = (caseId: string) =>
  database.$transaction((tx) => closing.resolve(tx, admin, { caseId, note: 'بُرّئ الطالب' }));

async function payByOf({ enrollmentId }: Offered): Promise<Date> {
  const { payByAt } = await database.programme.findUniqueOrThrow({
    where: { enrollmentId },
    select: { payByAt: true },
  });
  if (payByAt === null) throw new Error('an offer without its deadline');
  return payByAt;
}

/** The hours the deadline moved by, to a tenth. */
async function movedHours(on: Offered): Promise<number> {
  const moved = measureSeconds([{ startsAt: on.payByAt, endsAt: await payByOf(on) }]);
  return Math.round(moved / 360) / 10;
}

async function payRefusal(on: Offered): Promise<string> {
  try {
    await database.$transaction((tx) =>
      checkedProgrammePay(
        tx,
        { studentUserId: on.studentId, enrollmentId: on.enrollmentId },
        { orders: checkoutOrdersAmong, log },
      ),
    );
    return 'payable';
  } catch (error: unknown) {
    const { details } = error as { details?: readonly { code: string }[] };
    return details?.[0]?.code ?? String(error);
  }
}

describe('the time to pay stands still while a suspension is open (006:T081, SRS DEC-198)', () => {
  it.each(['offer', 'renewal'] as const)(
    'the teacher suspended over the deadline, %s: payable again for as long as it was shut',
    async (kind) => {
      const on = await offered(kind, { sentHoursAgo: 72, dueHoursAgo: 24 });
      await suspended(on, 'teacher_suspended', 48);
      await expect(steps().step(on.enrollmentId)).resolves.toBe('none');
      await reinstateTeacher(on);
      expect(await movedHours(on)).toBe(48);
      await expect(steps().step(on.enrollmentId)).resolves.toBe('none');
      expect(await payRefusal(on)).toBe('payable');
      expect(lines).toContainEqual({
        fields: {
          enrollmentId: on.enrollmentId,
          reason: 'suspension_closed',
          from: on.payByAt,
          payByAt: await payByOf(on),
        },
      });
    },
  );

  it.each(['offer', 'renewal'] as const)(
    'the student suspended over the deadline, %s: it stands still until the case is resolved',
    async (kind) => {
      const on = await offered(kind, { sentHoursAgo: 72, dueHoursAgo: 24 });
      const caseId = await suspended(on, 'student_suspended', 30);
      await reinstateStudent(on);
      expect(await movedHours(on)).toBe(0);
      await expect(steps().step(on.enrollmentId)).resolves.toBe('none');
      await cleared(caseId);
      expect(await movedHours(on)).toBe(30);
      expect(await payRefusal(on)).toBe('payable');
    },
  );

  it('counts no time before the offer was sent', async () => {
    const on = await offered('renewal', { sentHoursAgo: 10, dueHoursAgo: -20 });
    await suspended(on, 'teacher_suspended', 90);
    await reinstateTeacher(on);
    expect(await movedHours(on)).toBe(10);
  });

  it('a second suspension adds its own time only', async () => {
    const on = await offered('offer', { sentHoursAgo: 72, dueHoursAgo: 24 });
    const first = await suspended(on, 'teacher_suspended', 48);
    await reinstateTeacher(on);
    // The first one as if closed 20 hours ago: its 48 hours are in the deadline already.
    await database.dispute.update({ where: { id: first }, data: { resolvedAt: await ago(20) } });
    await suspended(on, 'teacher_suspended', 6);
    await reinstateTeacher(on);
    expect(await movedHours(on)).toBe(54);
  });

  it('both parties at once: nothing at the first close, the whole at the last', async () => {
    const on = await offered('offer', { sentHoursAgo: 72, dueHoursAgo: 24 });
    const caseId = await suspended(on, 'student_suspended', 60);
    await suspended(on, 'teacher_suspended', 40);
    await reinstateStudent(on);
    await reinstateTeacher(on);
    expect(await movedHours(on)).toBe(0);
    await expect(steps().step(on.enrollmentId)).resolves.toBe('none');
    expect(await payRefusal(on)).not.toBe('payable');
    await cleared(caseId);
    expect(await movedHours(on)).toBe(60);
    expect(await payRefusal(on)).toBe('payable');
  });

  it('an extension given during it counts from its own decision', async () => {
    const on = await offered('offer', { sentHoursAgo: 72, dueHoursAgo: -10 });
    await suspended(on, 'teacher_suspended', 48);
    await database.programmeRequest.create({
      data: {
        enrollmentId: on.enrollmentId,
        teacherUserId: on.teacherId,
        kind: 'pay_blocked',
        status: 'extended',
        decidedByAdminId: admin,
        decidedAt: await ago(5),
      },
    });
    await reinstateTeacher(on);
    expect(await movedHours(on)).toBe(5);
  });

  it('a suspension that ends the enrollment moves nothing', async () => {
    const on = await offered('offer', { sentHoursAgo: 72, dueHoursAgo: 24 });
    const caseId = await suspended(on, 'student_suspended', 48);
    await database.$transaction((tx) =>
      closing.dismiss(tx, admin, { caseId, note: 'ثبت خطأ الطالب' }),
    );
    expect(await movedHours(on)).toBe(0);
    const { state } = await database.programme.findUniqueOrThrow({
      where: { enrollmentId: on.enrollmentId },
      select: { state: true },
    });
    expect(state).toBe('closed');
    await expect(steps().step(on.enrollmentId)).resolves.toBe('none');
  });
});
