// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-761, FR-760; kernel.md's `bookAgain` row;
// the conflict check's §2.2a; the owner's Q-9 (a) and round 3 of 2026-12-01) over the real tables, as
// the application role, through the services `main.ts` binds: `checkout.hold` (payments', over a
// gateway double), then `booking.programme.bookAgain` (booking's, keyed through the kernel's real
// idempotency), on a female teacher's recitation programme package, the recitation fee 300 EGP.
//
//   - THE PATH. The student whose assessment this teacher held (an earlier programme, its session 1
//     `done`) books another of her recitation packages: the enrollment confirmed with its hold
//     converted, no `payments` row, no `enrollment_events(confirmed)` row, no session, the programme
//     `awaiting_offer`, `assessment_kind = 'none'`, `track = 'recitation'`, at the rates in force
//     (70, 70, no half); the gateway double never called.
//   - THE CHAT (FR-SESS-6, FR-761). After it both parties send.
//   - THE OFFER (FR-761, FR-753). The teacher's offer two hours after the booking: open with no
//     assessment, due 24 hours after the booking, the snapshot the offer's 4 sessions alone (006:T035,
//     FR-765: a recitation offer is a month at most; was 40), no month count (rule 92).
//   - `assessment_needed`: a student this teacher never assessed; nothing written, the hold
//     untouched. Red under M-r1 «the pair's assessment not read».
//   - 006:T034: the recitation creation switch off books as on (`programme_disabled` removed).
//   - A double tap with one key answers the first's enrollment.
//   - 006:T033 (B-FA lane k; FR-763; the owner's «موافق على كله», 2026-12-01): `book_again_enabled`
//     off refuses `feature_off`, nothing written, the hold untouched; a programme booked before the
//     switch-off goes on (its offer sent, its pay admitted after it); THE RACE: a switch-off committed
//     while the booking waits on the student's account is honoured (the switch read under the locks,
//     at the decision), never a booking decided on a switch read before them. Red first: M-k1 (no
//     switch read) and M-k2 (the switch read before the transaction).
//
// The suite removes every row it wrote through an OWNER connection afterwards.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomBytes, randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  checkedProgrammePay,
  createBookAgainServices,
  createEnrollmentSide,
  createProgrammeServices,
} from '../../apps/api/src/modules/booking/index.js';
import { createChatServices } from '../../apps/api/src/modules/chat/index.js';
import {
  type CheckoutServices,
  checkoutOrdersAmong,
  createCheckoutServices,
  payableProgrammeOrderAmong,
  programmeOfferAmountsOf,
} from '../../apps/api/src/modules/payments/index.js';
import { ColumnCipher } from '../../apps/api/src/platform/crypto/encryption.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { lockRows } from '../../apps/api/src/platform/db/row-lock.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import type { LivePublisher } from '../../apps/api/src/platform/live/live-publisher.js';
import type { Logger } from '../../apps/api/src/platform/logging/logger.js';
import {
  SettingError,
  type SettingsReader,
} from '../../apps/api/src/platform/settings/settings-reader.js';
import { addHours, addMinutes } from '../../packages/time/src/index.js';

const CAIRO = 'Africa/Cairo';
/** 300 EGP. Both tracks' fee and length alike: the hold reads the ijazah track's (lane r's Q-r2). */
const FEE = 30_000;

const SETTINGS: Record<string, unknown> = {
  slot_hold_ttl_minutes: 10,
  slot_hold_grace_minutes: 5,
  first_session_lead_hours: 24,
  slot_release_buffer_weeks: 0,
  idempotency_key_ttl_hours: 24,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 70,
  ijazah_half_release_percent: 25,
  programme_enabled: 1,
  assessment_price_piasters: FEE,
  assessment_duration_minutes: 30,
  recitation_programme_enabled: 1,
  recitation_assessment_price_piasters: FEE,
  recitation_assessment_duration_minutes: 30,
  programme_offer_hours: 24,
  programme_pay_rest_hours: 48,
  chat_page_size: 50,
  document_link_ttl_seconds: 300,
  // 006:T033 (FR-763): the booking's own switch, on unless a case turns it off.
  book_again_enabled: 1,
  // 006:T040 (FR-766): a booking may take several weekly times, the switch on.
  multiple_weekly_times_enabled: 1,
  weekly_times_cap_recitation: 7,
  weekly_times_cap_ijazah: 7,
};
const settings: SettingsReader = {
  async read(key, schema) {
    if (!Object.hasOwn(SETTINGS, key)) throw new SettingError(key, 'missing');
    return schema.parse(SETTINGS[key]);
  },
};

const quiet = { info: () => undefined } as unknown as Logger;
const noLive = { afterCommit: () => undefined } as unknown as LivePublisher;

let database: Database;
let idempotency: IdempotencyService<Transaction>;
let checkout: CheckoutServices;
/** Every call the gateway double received: none is expected on `bookAgain`'s path. */
const gatewayCalls: string[] = [];
const lines: Record<string, unknown>[] = [];
const users: string[] = [];
const subjects: string[] = [];

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 6,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  idempotency = new IdempotencyService<Transaction>({
    store: new IdempotencyRepository(database),
    settings,
  });
  checkout = createCheckoutServices({
    notices: { record: async () => undefined },
    database,
    settings,
    idempotency,
    payment: {
      createCheckout: async () => {
        gatewayCalls.push('createCheckout');
        throw new Error('bookAgain called the gateway');
      },
      cancelCheckout: async () => {
        gatewayCalls.push('cancelCheckout');
        throw new Error('bookAgain called the gateway');
      },
    },
    cipher: new ColumnCipher(randomBytes(32).toString('base64')),
    gateway: 'fake',
    paymentMode: 'test',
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
    for (const table of ['chat_messages', 'session_events', 'sessions', 'enrollment_events']) {
      await owner.query(`DELETE FROM "${table}" WHERE enrollment_id IN (${enrollments})`, [users]);
    }
    await owner.query(`DELETE FROM "programmes" WHERE enrollment_id IN (${enrollments})`, [users]);
    // 006:T039 (rule d): Pay writes the enrollment's weekly times (`enrollment_slots`, RESTRICT).
    await owner.query(`DELETE FROM "enrollment_slots" WHERE enrollment_id IN (${enrollments})`, [
      users,
    ]);
    await owner.query(
      'DELETE FROM "slot_holds" WHERE student_user_id = ANY($1) OR slot_id IN (SELECT id FROM "availability_slots" WHERE teacher_user_id = ANY($1))',
      [users],
    );
    await owner.query(
      'DELETE FROM "enrollments" WHERE teacher_user_id = ANY($1) OR student_user_id = ANY($1)',
      [users],
    );
    await owner.query('DELETE FROM "idempotency_keys" WHERE actor_id = ANY($1)', [users]);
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
      email: `book-again-${randomUUID()}@example.invalid`,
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

interface Teacher {
  readonly teacherId: string;
  readonly packageId: string;
  readonly subjectId: string;
  /** Thursday and Sunday 09:00 Cairo, 60 minutes. */
  readonly slotIds: readonly [string, string];
}

/** An approved, payable teacher with a recitation programme package and two weekly times. */
async function teacher(): Promise<Teacher> {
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
    data: { nameAr: 'تسميع', nameEn: 'Recitation', isActive: true },
    select: { id: true },
  });
  subjects.push(subjectId);
  const { id: packageId } = await database.package.create({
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
  const slot = async (dayOfWeek: number) =>
    (
      await database.availabilitySlot.create({
        data: {
          teacherUserId: teacherId,
          dayOfWeek,
          startTimeLocal: new Date('1970-01-01T09:00:00Z'),
          durationMinutes: 60,
          timezone: CAIRO,
          isActive: true,
        },
        select: { id: true },
      })
    ).id;
  return { teacherId, packageId, subjectId, slotIds: [await slot(4), await slot(0)] };
}

/** An earlier recitation programme of the pair on the second weekly time, its session 1 `done`. */
async function assessedBefore(on: Teacher, studentId: string): Promise<void> {
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: on.teacherId,
      packageId: on.packageId,
      slotId: on.slotIds[1],
      snapshotPricePiasters: BigInt(FEE),
      snapshotSessionCount: 1,
      snapshotDurationMinutes: 30,
      snapshotSubjectId: on.subjectId,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: 'recitation',
      status: 'completed',
      confirmedAt: new Date('2026-10-01T07:01:00Z'),
      purchasedAt: new Date('2026-10-01T07:00:00Z'),
      quotedFirstSessionLocalDate: new Date('2026-10-04T00:00:00Z'),
    },
    select: { id: true },
  });
  await database.programme.create({
    data: {
      enrollmentId,
      state: 'closed',
      closedAt: new Date('2026-10-10T00:00:00Z'),
      track: 'recitation',
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: null,
    },
  });
  await database.session.create({
    data: {
      enrollmentId,
      teacherUserId: on.teacherId,
      studentUserId: studentId,
      sequenceNumber: 1,
      scheduledDateLocal: new Date('2026-10-04T00:00:00Z'),
      scheduledStartTimeLocal: new Date('1970-01-01T09:00:00Z'),
      timezone: CAIRO,
      scheduledStartAt: new Date('2026-10-04T07:00:00Z'),
      scheduledEndAt: new Date(addMinutes(new Date('2026-10-04T07:00:00Z'), 30)),
      status: 'done',
    },
  });
}

const studentOf = (id: string) => ({ userId: id, gender: 'female' as RequesterGender });

/** The student's hold of the first weekly time, and what the checkout showed. */
async function hold(student: string, on: Teacher) {
  const held = await checkout.hold(studentOf(student), {
    packageId: on.packageId,
    slotId: on.slotIds[0],
    idempotencyKey: `again-hold-${randomUUID()}`,
  });
  const { price_piasters, sessionCount, sessionDurationMinutes, track } = held.summary;
  return {
    holdId: held.holdId,
    quoted: { price_piasters, sessionCount, sessionDurationMinutes, track },
  };
}

function services() {
  return createBookAgainServices({
    database,
    idempotency,
    settings,
    log: { info: (fields: Record<string, unknown>) => lines.push(fields) } as unknown as Logger,
    programmeOrders: payableProgrammeOrderAmong,
  });
}

async function causeOf(call: Promise<unknown>): Promise<string> {
  const thrown: unknown = await call.then(
    () => new Error('answered instead of refused'),
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError)) throw thrown;
  return thrown.code === 'CONFLICT' ? String(thrown.details?.[0]?.code) : thrown.code;
}

describe('booking.programme.bookAgain (006:T028, FR-761)', () => {
  it('confirms the enrollment with no order, no session and no gateway call; the programme `none`; the chat open', async () => {
    const on = await teacher();
    const student = await person();
    await assessedBefore(on, student);
    const asked = await hold(student, on);
    const { enrollmentId } = await services().bookAgain(studentOf(student), {
      ...asked,
      idempotencyKey: `again-${randomUUID()}`,
    });
    const enrollment = await database.enrollment.findUniqueOrThrow({
      where: { id: enrollmentId },
      select: { status: true, confirmedAt: true },
    });
    expect(enrollment.status).toBe('confirmed');
    expect(enrollment.confirmedAt).not.toBeNull();
    expect(
      await database.slotHold.findUniqueOrThrow({
        where: { id: asked.holdId },
        select: { releaseReason: true, enrollmentId: true },
      }),
    ).toEqual({ releaseReason: 'converted', enrollmentId });
    expect(await database.payment.count({ where: { enrollmentId } })).toBe(0);
    expect(
      await database.enrollmentEvent.count({ where: { enrollmentId, kind: 'confirmed' } }),
    ).toBe(0);
    expect(await database.session.count({ where: { enrollmentId } })).toBe(0);
    expect(
      await database.programme.findUniqueOrThrow({
        where: { enrollmentId },
        select: {
          state: true,
          assessmentKind: true,
          track: true,
          teacherSharePercent: true,
          assessmentTeacherPercent: true,
          halfReleasePercent: true,
          // B-FA lane r2 (006:T028 amended; the owner's «يبقى شغال ديفولت»): the switch starts on.
          renewalEnabled: true,
        },
      }),
    ).toEqual({
      state: 'awaiting_offer',
      assessmentKind: 'none',
      track: 'recitation',
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: null,
      renewalEnabled: true,
    });
    expect(gatewayCalls).toEqual([]);
    expect(lines).toContainEqual(expect.objectContaining({ enrollmentId, action: 'booked_again' }));

    const chat = createChatServices({
      transactions: { run: (work) => database.$transaction(work) },
      idempotency,
      settings,
      enrollments: createEnrollmentSide({ settings }),
      storage: { temporaryLink: async () => 'https://storage.example.invalid/x' },
    });
    const send = (userId: string) =>
      chat.send(
        { userId },
        { enrollmentId, body: 'السلام عليكم', idempotencyKey: `again-chat-${randomUUID()}` },
        quiet,
        noLive,
      );
    await expect(send(student)).resolves.toBeDefined();
    await expect(send(on.teacherId)).resolves.toBeDefined();
  });

  it('takes the teacher’s offer from the booking: due 24 hours after it, the 4 sessions alone, no months', async () => {
    const on = await teacher();
    const student = await person();
    await assessedBefore(on, student);
    const { enrollmentId } = await services().bookAgain(studentOf(student), {
      ...(await hold(student, on)),
      idempotencyKey: `again-${randomUUID()}`,
    });
    const { confirmedAt } = await database.enrollment.findUniqueOrThrow({
      where: { id: enrollmentId },
      select: { confirmedAt: true },
    });
    const programme = createProgrammeServices({
      idempotency,
      settings,
      amounts: programmeOfferAmountsOf,
      log: { info: () => undefined },
    });
    await expect(
      programme.offer(
        on.teacherId,
        {
          enrollmentId,
          level: 'يحفظ جزء تبارك',
          readiness: 'جاهز',
          expectedLength: 'عشرة أشهر',
          durationMinutes: 45,
          sessionCount: 4,
          idempotencyKey: `again-offer-${randomUUID()}`,
        },
        noLive,
      ),
    ).resolves.toMatchObject({ total_piasters: 100_000 });
    const row = await database.programme.findUniqueOrThrow({
      where: { enrollmentId },
      select: { state: true, offerDueAt: true, monthCount: true },
    });
    expect(row.state).toBe('offered');
    expect(row.monthCount).toBeNull();
    expect(row.offerDueAt).toEqual(new Date(addHours(confirmedAt ?? new Date(0), 24)));
    expect(
      await database.enrollment.findUniqueOrThrow({
        where: { id: enrollmentId },
        select: { snapshotSessionCount: true, snapshotPricePiasters: true },
      }),
    ).toEqual({ snapshotSessionCount: 4, snapshotPricePiasters: 100_000n });
  });

  it('refuses a student this teacher never assessed `assessment_needed`: nothing written, the hold untouched', async () => {
    const on = await teacher();
    const student = await person();
    const asked = await hold(student, on);
    expect(
      await causeOf(
        services().bookAgain(studentOf(student), {
          ...asked,
          idempotencyKey: `again-${randomUUID()}`,
        }),
      ),
    ).toBe('assessment_needed');
    expect(await database.enrollment.count({ where: { studentUserId: student } })).toBe(0);
    expect(
      await database.slotHold.findUniqueOrThrow({
        where: { id: asked.holdId },
        select: { releasedAt: true, enrollmentId: true },
      }),
    ).toEqual({ releasedAt: null, enrollmentId: null });
    expect(lines).toContainEqual({
      studentUserId: student,
      teacherUserId: on.teacherId,
      cause: 'assessment_needed',
    });
  });

  // 006:T034 (B-FA lane k, rule d; FR-764; the owner's «ايوة صح», 2026-12-01): the recitation switch
  // is «creating new recitation packages» now, so off it refuses no booking: `programme_disabled` is
  // removed and the later package is booked as with it on. Red first on the code that refused.
  it('holds and books with no assessment while the recitation creation switch is off (006:T034)', async () => {
    const on = await teacher();
    const student = await person();
    await assessedBefore(on, student);
    SETTINGS.recitation_programme_enabled = 0;
    try {
      // An existing programme package stays bookable: its hold is placed while the switch is off.
      const asked = await hold(student, on);
      await expect(
        services().bookAgain(studentOf(student), {
          ...asked,
          idempotencyKey: `again-${randomUUID()}`,
        }),
      ).resolves.toMatchObject({ enrollmentId: expect.any(String) });
    } finally {
      SETTINGS.recitation_programme_enabled = 1;
    }
    expect(
      await database.enrollment.count({ where: { studentUserId: student, status: 'confirmed' } }),
    ).toBe(1);
  });

  it('answers a double tap with one key with the first’s enrollment, one programme written', async () => {
    const on = await teacher();
    const student = await person();
    await assessedBefore(on, student);
    const asked = await hold(student, on);
    const key = `again-${randomUUID()}`;
    const first = await services().bookAgain(studentOf(student), { ...asked, idempotencyKey: key });
    const second = await services().bookAgain(studentOf(student), {
      ...asked,
      idempotencyKey: key,
    });
    expect(second).toEqual(first);
    expect(
      await database.programme.count({
        where: { assessmentKind: 'none', enrollment: { studentUserId: student } },
      }),
    ).toBe(1);
  });

  // 006:T040 (B-MW lane d; SRS DEC-121, DEC-122; FR-761, FR-765): `bookAgain` takes the hold's N
  // weekly times, as Pay does, and the offer's recitation month is then 4 × N. Red under M5 (the
  // offer's cap over one time, the code before T040).
  it('takes two weekly times: both written, the offer then a month of 8 sessions, 9 refused (006:T040)', async () => {
    const on = await teacher();
    const student = await person();
    await assessedBefore(on, student);
    const { id: tuesdayId } = await database.availabilitySlot.create({
      data: {
        teacherUserId: on.teacherId,
        dayOfWeek: 2,
        startTimeLocal: new Date('1970-01-01T09:00:00Z'),
        durationMinutes: 60,
        timezone: CAIRO,
        isActive: true,
      },
      select: { id: true },
    });
    const held = await checkout.hold(studentOf(student), {
      packageId: on.packageId,
      slotIds: [on.slotIds[0], tuesdayId],
      idempotencyKey: `again-hold-${randomUUID()}`,
    });
    const { price_piasters, sessionCount, sessionDurationMinutes, track } = held.summary;
    const { enrollmentId } = await services().bookAgain(studentOf(student), {
      holdId: held.holdId,
      quoted: { price_piasters, sessionCount, sessionDurationMinutes, track },
      idempotencyKey: `again-${randomUUID()}`,
    });
    // Pay orders the times by their first session (the booking's order), which the run's date decides.
    const times = await database.enrollmentSlot.findMany({
      where: { enrollmentId },
      orderBy: { slotId: 'asc' },
      select: { slotId: true, dayOfWeek: true, replacedAt: true },
    });
    expect(times).toEqual(
      [
        { slotId: on.slotIds[0], dayOfWeek: 4, replacedAt: null },
        { slotId: tuesdayId, dayOfWeek: 2, replacedAt: null },
      ].sort((a, b) => a.slotId.localeCompare(b.slotId)),
    );
    const programme = createProgrammeServices({
      idempotency,
      settings,
      amounts: programmeOfferAmountsOf,
      log: { info: () => undefined },
    });
    const offer = (count: number) =>
      programme.offer(
        on.teacherId,
        {
          enrollmentId,
          level: 'يحفظ جزء تبارك',
          readiness: 'جاهز',
          expectedLength: 'شهر',
          durationMinutes: 45,
          sessionCount: count,
          idempotencyKey: `again-offer-${randomUUID()}`,
        },
        noLive,
      );
    expect(await causeOf(offer(9))).toBe('recitation_sessions_above_month');
    await expect(offer(8)).resolves.toMatchObject({ total_piasters: 200_000 });
    expect(
      await database.enrollment.findUniqueOrThrow({
        where: { id: enrollmentId },
        select: { snapshotSessionCount: true },
      }),
    ).toEqual({ snapshotSessionCount: 8 });
  });

  // 006:T040 (B-MW lane d; owner-decisions §H 52 (3), Q-d2 (a), 2026-12-03; ERD changelog row 98):
  // the student's preferences, stated at `checkout.hold`, ride on the lead hold and are copied to the
  // programme `bookAgain` starts; a recitation count above 4 × N is refused at the hold, nothing held.
  // Red against the code before it (the preferences dropped).
  it('006:T040 red first (§H 52 (3)): carries the hold’s preferences, 45 minutes and 8 sessions over two times, to the programme', async () => {
    const on = await teacher();
    const student = await person();
    await assessedBefore(on, student);
    const { id: tuesdayId } = await database.availabilitySlot.create({
      data: {
        teacherUserId: on.teacherId,
        dayOfWeek: 2,
        startTimeLocal: new Date('1970-01-01T09:00:00Z'),
        durationMinutes: 60,
        timezone: CAIRO,
        isActive: true,
      },
      select: { id: true },
    });
    const held = await checkout.hold(studentOf(student), {
      packageId: on.packageId,
      slotIds: [on.slotIds[0], tuesdayId],
      preferences: { durationMinutes: 45, sessionCount: 8 },
      idempotencyKey: `again-hold-${randomUUID()}`,
    });
    expect(
      await database.slotHold.findMany({
        where: { groupId: held.holdId },
        orderBy: { id: 'asc' },
        select: { id: true, preferredDurationMinutes: true, preferredSessionCount: true },
      }),
    ).toEqual([
      { id: held.holdId, preferredDurationMinutes: 45, preferredSessionCount: 8 },
      { id: expect.any(String), preferredDurationMinutes: null, preferredSessionCount: null },
    ]);
    const { price_piasters, sessionCount, sessionDurationMinutes, track } = held.summary;
    const { enrollmentId } = await services().bookAgain(studentOf(student), {
      holdId: held.holdId,
      quoted: { price_piasters, sessionCount, sessionDurationMinutes, track },
      idempotencyKey: `again-${randomUUID()}`,
    });
    expect(
      await database.programme.findUniqueOrThrow({
        where: { enrollmentId },
        select: { preferredDurationMinutes: true, preferredSessionCount: true },
      }),
    ).toEqual({ preferredDurationMinutes: 45, preferredSessionCount: 8 });
  });

  it('006:T040 red first (§H 52 (3); Q-9): refuses a recitation count above 4 × N at the hold, preferred_count_above_month, nothing held', async () => {
    const on = await teacher();
    const student = await person();
    expect(
      await causeOf(
        checkout.hold(studentOf(student), {
          packageId: on.packageId,
          slotId: on.slotIds[0],
          preferences: { sessionCount: 5 },
          idempotencyKey: `again-hold-${randomUUID()}`,
        }),
      ),
    ).toBe('preferred_count_above_month');
    expect(await database.slotHold.count({ where: { studentUserId: student } })).toBe(0);
  });
});

// 006:T033 of specs/006-programme (B-FA lane k; FR-763; SRS DEC-116's note; kernel.md's `bookAgain`
// row; the owner's «موافق على كله», 2026-12-01).
describe('booking.programme.bookAgain behind book_again_enabled (006:T033, FR-763)', () => {
  const offerOf = (enrollmentId: string, teacherId: string) =>
    createProgrammeServices({
      idempotency,
      settings,
      amounts: programmeOfferAmountsOf,
      log: { info: () => undefined },
    }).offer(
      teacherId,
      {
        enrollmentId,
        level: 'يحفظ جزء تبارك',
        readiness: 'جاهز',
        expectedLength: 'عشرة أشهر',
        durationMinutes: 45,
        sessionCount: 4,
        idempotencyKey: `again-offer-${randomUUID()}`,
      },
      noLive,
    );

  it('refuses feature_off while the switch is off: nothing written, the hold untouched', async () => {
    const on = await teacher();
    const student = await person();
    await assessedBefore(on, student);
    const asked = await hold(student, on);
    SETTINGS.book_again_enabled = 0;
    try {
      expect(
        await causeOf(
          services().bookAgain(studentOf(student), {
            ...asked,
            idempotencyKey: `again-${randomUUID()}`,
          }),
        ),
      ).toBe('feature_off');
    } finally {
      SETTINGS.book_again_enabled = 1;
    }
    expect(
      await database.enrollment.count({ where: { studentUserId: student, status: 'confirmed' } }),
    ).toBe(0);
    expect(
      await database.slotHold.findUniqueOrThrow({
        where: { id: asked.holdId },
        select: { releasedAt: true, enrollmentId: true },
      }),
    ).toEqual({ releasedAt: null, enrollmentId: null });
    expect(lines).toContainEqual({
      studentUserId: student,
      teacherUserId: on.teacherId,
      cause: 'feature_off',
    });
  });

  it('books as today while it is on', async () => {
    const on = await teacher();
    const student = await person();
    await assessedBefore(on, student);
    const { enrollmentId } = await services().bookAgain(studentOf(student), {
      ...(await hold(student, on)),
      idempotencyKey: `again-${randomUUID()}`,
    });
    expect(
      await database.programme.findUniqueOrThrow({
        where: { enrollmentId },
        select: { state: true, assessmentKind: true },
      }),
    ).toEqual({ state: 'awaiting_offer', assessmentKind: 'none' });
  });

  it('lets a programme booked before the switch-off go on: its offer sent and its pay admitted after it', async () => {
    const on = await teacher();
    const student = await person();
    await assessedBefore(on, student);
    const { enrollmentId } = await services().bookAgain(studentOf(student), {
      ...(await hold(student, on)),
      idempotencyKey: `again-${randomUUID()}`,
    });
    SETTINGS.book_again_enabled = 0;
    try {
      await expect(offerOf(enrollmentId, on.teacherId)).resolves.toMatchObject({
        total_piasters: 100_000,
      });
      const target = await database.$transaction((tx) =>
        checkedProgrammePay(
          tx,
          { studentUserId: student, enrollmentId, plan: 'in_full' },
          { orders: checkoutOrdersAmong, log: { info: () => undefined } },
        ),
      );
      expect(target).toBeDefined();
    } finally {
      SETTINGS.book_again_enabled = 1;
    }
    expect(
      await database.programme.findUniqueOrThrow({
        where: { enrollmentId },
        select: { state: true },
      }),
    ).toEqual({ state: 'offered' });
  });

  it('THE RACE: a switch-off committed while the booking waits on the student’s account refuses it feature_off, nothing written', async () => {
    const on = await teacher();
    const student = await person();
    await assessedBefore(on, student);
    const asked = await hold(student, on);
    let letGo: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    let held: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      held = resolve;
    });
    const holder = database.$transaction(
      async (tx) => {
        await lockRows(tx, 'users', [student]);
        held();
        await gate;
      },
      { timeout: 30_000 },
    );
    await holding;
    let settled = false;
    const booking = causeOf(
      services().bookAgain(studentOf(student), {
        ...asked,
        idempotencyKey: `again-${randomUUID()}`,
      }),
    ).finally(() => {
      settled = true;
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 750));
      const settledWhileHeld = settled;
      // The switch-off commits while the booking waits on the account.
      SETTINGS.book_again_enabled = 0;
      letGo();
      await holder;
      expect([settledWhileHeld, await booking]).toEqual([false, 'feature_off']);
    } finally {
      letGo();
      SETTINGS.book_again_enabled = 1;
    }
    expect(
      await database.enrollment.count({ where: { studentUserId: student, status: 'confirmed' } }),
    ).toBe(0);
    expect(
      await database.slotHold.findUniqueOrThrow({
        where: { id: asked.holdId },
        select: { releasedAt: true, enrollmentId: true },
      }),
    ).toEqual({ releasedAt: null, enrollmentId: null });
  });
});
