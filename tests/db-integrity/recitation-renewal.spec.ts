// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-754, FR-760; kernel.md's renewal rows; the
// owner's Q-r1 (a), additions 1 and 2, the amendment and «موافق عالكل» of 2026-12-01) over the real
// tables, as the application role, through the services `main.ts` binds.
//
//   - AT THE END. A recitation programme completed with its package's renewal switch on opens its
//     renewal on the completion's transaction: a new enrollment of the same student and weekly time,
//     `confirmed` with no order and no session, its programme `offered`, `none`, `recitation`, the
//     same 12 sessions of 45 minutes at the package's price now (12 × 250 = 3,000 EGP), the texts
//     copied, no month count, `pay_by_at` = its opening + `renewal_pay_days` (5). Switch off: none.
//   - THE LATE OPEN (`teacher.packages.setRenewal` turned on): ended 7 days ago, opened; 8 days ago,
//     `late_open_passed`; the weekly time taken by another student's enrollment, `time_taken`. Ended
//     on a Monday and opened on the Saturday, its window ends on the Thursday: the opening + 5 days,
//     never the end + 5.
//   - THE RACE. A late turn-on against another student's hold of the same weekly time: the turn-on
//     holds the teacher's account, which the hold takes first too, so the hold, run while the turn-on
//     is held open, waits and then reads the slot taken (`SLOT_TAKEN`); one wins, never both.
//   - THE GUARD. While the renewal is open, the slot's move and its deactivation answer `SLOT_IN_USE`
//     with `cause: renewal_open`, the teacher's list shows the hold (the student's name and the
//     window's end), and the switch cannot be turned off (`renewal_lock`, the window's end in the
//     answer and on the package). Once the window has passed (the lapse), the slot and the switch
//     change again.
//
// The suite removes every row it wrote through an OWNER connection afterwards.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomBytes, randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createCatalogUse,
  createEnrollmentSide,
  createRenewals,
} from '../../apps/api/src/modules/booking/index.js';
import { createCatalogServices } from '../../apps/api/src/modules/catalog/index.js';
import {
  type CheckoutServices,
  createCheckoutServices,
} from '../../apps/api/src/modules/payments/index.js';
import { ColumnCipher } from '../../apps/api/src/platform/crypto/encryption.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import type { Logger } from '../../apps/api/src/platform/logging/logger.js';
import {
  SettingError,
  type SettingsReader,
} from '../../apps/api/src/platform/settings/settings-reader.js';
import { addDays, addMinutes } from '../../packages/time/src/index.js';

const CAIRO = 'Africa/Cairo';
const FEE = 30_000;

const SETTINGS: Record<string, unknown> = {
  slot_hold_ttl_minutes: 10,
  slot_hold_grace_minutes: 5,
  first_session_lead_hours: 24,
  slot_release_buffer_weeks: 0,
  enrollment_restore_window_days: 14,
  ban_restore_window_days: 14,
  idempotency_key_ttl_hours: 24,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 70,
  programme_enabled: 1,
  assessment_price_piasters: FEE,
  assessment_duration_minutes: 30,
  recitation_programme_enabled: 1,
  recitation_assessment_price_piasters: FEE,
  recitation_assessment_duration_minutes: 30,
  renewal_pay_days: 5,
  renewal_late_open_days: 7,
  makeup_times_minimum: 0,
  price_average_min_teachers: 3,
};
const settings: SettingsReader = {
  async read(key, schema) {
    if (!Object.hasOwn(SETTINGS, key)) throw new SettingError(key, 'missing');
    return schema.parse(SETTINGS[key]);
  },
};

const lines: Record<string, unknown>[] = [];
const log = { info: (fields: Record<string, unknown>) => lines.push(fields) } as unknown as Logger;

let database: Database;
let idempotency: IdempotencyService<Transaction>;
let checkout: CheckoutServices;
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
        throw new Error('no gateway in this probe');
      },
      cancelCheckout: async () => {
        throw new Error('no gateway in this probe');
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
    for (const table of ['sessions', 'enrollment_events', 'programmes']) {
      await owner.query(`DELETE FROM "${table}" WHERE enrollment_id IN (${enrollments})`, [users]);
    }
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

async function person(displayName = 'Probe person'): Promise<string> {
  const { id } = await database.user.create({
    data: {
      email: `renewal-${randomUUID()}@example.invalid`,
      gender: 'female',
      dateOfBirth: new Date('1990-01-01T00:00:00Z'),
      displayName,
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
  readonly slotId: string;
}

/** A teacher with a recitation programme package (45 minutes at 250 EGP) and one weekly time. */
async function teacher(renewalEnabled: boolean): Promise<Teacher> {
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
      renewalEnabled,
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
  return { teacherId, packageId, subjectId, slotId };
}

/** A recitation programme of 12 sessions of 45 minutes on the teacher's weekly time, in `status`. */
async function programmeOf(
  on: Teacher,
  studentId: string,
  status: 'confirmed' | 'completed',
): Promise<string> {
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: on.teacherId,
      packageId: on.packageId,
      slotId: on.slotId,
      snapshotPricePiasters: 300_000n,
      snapshotSessionCount: 13,
      snapshotDurationMinutes: 45,
      snapshotSubjectId: on.subjectId,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: 'recitation',
      status,
      confirmedAt: new Date('2026-08-01T07:01:00Z'),
      purchasedAt: new Date('2026-08-01T07:00:00Z'),
      quotedFirstSessionLocalDate: new Date('2026-08-06T00:00:00Z'),
    },
    select: { id: true },
  });
  await database.programme.create({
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
      ...(status === 'completed'
        ? { state: 'closed', closedAt: new Date('2026-11-01T07:00:00Z') }
        : { state: 'active' }),
    },
  });
  return enrollmentId;
}

/** An ended programme whose `completed` event is `daysAgo` days (and a minute) before now. */
async function endedDaysAgo(on: Teacher, studentId: string, daysAgo: number): Promise<string> {
  const enrollmentId = await programmeOf(on, studentId, 'completed');
  const now = await database.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  const at = now[0]?.now ?? new Date();
  await database.enrollmentEvent.create({
    data: {
      enrollmentId,
      kind: 'completed',
      // A minute inside the day count, so «7 days ago» is still within 7 days of now.
      occurredAt: new Date(addDays(new Date(addMinutes(at, 1)), -daysAgo)),
    },
  });
  return enrollmentId;
}

function catalog() {
  return createCatalogServices({
    database,
    use: createCatalogUse({ settings }),
    idempotency,
    settings,
    makeupTimeBookings: { nextBookedOf: async () => new Map() },
  });
}

const setRenewal = (on: Teacher, enabled: boolean) =>
  catalog().packages.setRenewal(
    on.teacherId,
    { packageId: on.packageId, enabled, idempotencyKey: `renewal-${randomUUID()}` },
    log,
  );

/** The renewal of `studentId` on the teacher's package (the enrollment written after the ended one). */
async function renewalOf(on: Teacher, studentId: string) {
  return database.enrollment.findFirst({
    where: {
      studentUserId: studentId,
      packageId: on.packageId,
      status: 'confirmed',
      programme: { assessmentKind: 'none' },
    },
    select: {
      id: true,
      slotId: true,
      confirmedAt: true,
      snapshotSessionCount: true,
      snapshotDurationMinutes: true,
      snapshotPricePiasters: true,
      programme: {
        select: {
          state: true,
          track: true,
          offeredAt: true,
          payByAt: true,
          monthCount: true,
          level: true,
        },
      },
    },
  });
}

async function causeOf(call: Promise<unknown>): Promise<string> {
  const thrown: unknown = await call.then(
    () => new Error('answered instead of refused'),
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError)) throw thrown;
  return `${thrown.code}:${String(thrown.details?.[0]?.code)}`;
}

describe('the renewal at the package’s end (006:T028, FR-754)', () => {
  it('opens it on the completion with the switch on: confirmed, no order, no session, offered at the price now, 5 days from its opening', async () => {
    const on = await teacher(true);
    const student = await person();
    const ended = await programmeOf(on, student, 'confirmed');
    const side = createEnrollmentSide({
      settings,
      programmes: {
        deleteProgrammeCard: async () => undefined,
        log,
        renewal: createRenewals({ settings, log }).atEnd,
      },
    });
    await database.$transaction((tx: Transaction) => side.complete(tx, ended));
    const renewal = await renewalOf(on, student);
    expect(renewal).not.toBeNull();
    expect(renewal?.slotId).toBe(on.slotId);
    expect(renewal?.snapshotSessionCount).toBe(12);
    expect(renewal?.snapshotDurationMinutes).toBe(45);
    expect(renewal?.snapshotPricePiasters).toBe(300_000n);
    expect(renewal?.programme).toMatchObject({
      state: 'offered',
      track: 'recitation',
      monthCount: null,
      level: 'يحفظ جزء عم',
    });
    const offeredAt = renewal?.programme?.offeredAt ?? new Date(0);
    expect(renewal?.confirmedAt).toEqual(offeredAt);
    expect(renewal?.programme?.payByAt).toEqual(new Date(addDays(offeredAt, 5)));
    expect(await database.payment.count({ where: { enrollmentId: renewal?.id ?? '' } })).toBe(0);
    expect(await database.session.count({ where: { enrollmentId: renewal?.id ?? '' } })).toBe(0);
  });

  it('opens none with the switch off', async () => {
    const on = await teacher(false);
    const student = await person();
    const ended = await programmeOf(on, student, 'confirmed');
    const side = createEnrollmentSide({
      settings,
      programmes: {
        deleteProgrammeCard: async () => undefined,
        log,
        renewal: createRenewals({ settings, log }).atEnd,
      },
    });
    await database.$transaction((tx: Transaction) => side.complete(tx, ended));
    expect(await renewalOf(on, student)).toBeNull();
  });
});

describe('the late open (006:T028, FR-754)', () => {
  it('opens a renewal ended 7 days ago, its window from the opening', async () => {
    const on = await teacher(false);
    const student = await person();
    const ended = await endedDaysAgo(on, student, 7);
    const answer = await setRenewal(on, true);
    const renewal = await renewalOf(on, student);
    expect(answer.lateOpen).toEqual({
      // B-FA lane x (rule d; Q-p8): with the student's name.
      opened: [
        { endedEnrollmentId: ended, enrollmentId: renewal?.id, studentName: 'Probe person' },
      ],
      notOpened: [],
    });
    const offeredAt = renewal?.programme?.offeredAt ?? new Date(0);
    expect(renewal?.programme?.payByAt).toEqual(new Date(addDays(offeredAt, 5)));
  });

  it('counts the window from the opening, never the end: ended Monday, opened Saturday, due Thursday', async () => {
    const on = await teacher(false);
    const student = await person();
    await endedDaysAgo(on, student, 5);
    await setRenewal(on, true);
    const renewal = await renewalOf(on, student);
    const offeredAt = renewal?.programme?.offeredAt ?? new Date(0);
    const payBy = renewal?.programme?.payByAt ?? new Date(0);
    expect(payBy).toEqual(new Date(addDays(offeredAt, 5)));
  });

  it('answers late_open_passed 8 days after the end, nothing written', async () => {
    const on = await teacher(false);
    const student = await person();
    const ended = await endedDaysAgo(on, student, 8);
    const answer = await setRenewal(on, true);
    expect(answer.lateOpen).toEqual({
      opened: [],
      notOpened: [
        { endedEnrollmentId: ended, cause: 'late_open_passed', studentName: 'Probe person' },
      ],
    });
    expect(await renewalOf(on, student)).toBeNull();
  });

  it('answers time_taken while another student holds the weekly time, nothing written', async () => {
    const on = await teacher(false);
    const student = await person();
    const ended = await endedDaysAgo(on, student, 2);
    await programmeOf(on, await person(), 'confirmed');
    const answer = await setRenewal(on, true);
    expect(answer.lateOpen).toEqual({
      opened: [],
      notOpened: [{ endedEnrollmentId: ended, cause: 'time_taken', studentName: 'Probe person' }],
    });
    expect(await renewalOf(on, student)).toBeNull();
  });

  it('race: a late turn-on against another student’s hold of the same weekly time, one wins', async () => {
    const on = await teacher(false);
    const student = await person();
    await endedDaysAgo(on, student, 2);
    const other = await person();
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let ran = (): void => undefined;
    const reached = new Promise<void>((resolve) => {
      ran = resolve;
    });
    const services = createCatalogServices({
      database,
      use: createCatalogUse({ settings }),
      idempotency: {
        run: (request, effect) =>
          idempotency.run(request, async (tx) => {
            const outcome = await effect(tx);
            ran();
            await held;
            return outcome;
          }),
      } as typeof idempotency,
      settings,
      makeupTimeBookings: { nextBookedOf: async () => new Map() },
    });
    const turnOn = services.packages.setRenewal(
      on.teacherId,
      { packageId: on.packageId, enabled: true, idempotencyKey: `renewal-${randomUUID()}` },
      log,
    );
    await reached;
    const hold = checkout
      .hold(
        { userId: other, gender: 'female' as RequesterGender },
        { packageId: on.packageId, slotId: on.slotId, idempotencyKey: `race-hold-${randomUUID()}` },
      )
      .then(
        () => 'held',
        (error: unknown) => (error instanceof DomainError ? error.code : 'error'),
      );
    release();
    const [answer, holdOutcome] = await Promise.all([turnOn, hold]);
    expect(answer.lateOpen?.opened).toHaveLength(1);
    expect(holdOutcome).not.toBe('held');
    expect(await renewalOf(on, student)).not.toBeNull();
  });
});

describe('the renewal’s guard (006:T028, the owner’s addition 2)', () => {
  it('holds the slot and the switch while open, shows the hold, and frees both once the window has passed', async () => {
    const on = await teacher(false);
    const student = await person('مريم');
    await endedDaysAgo(on, student, 1);
    await setRenewal(on, true);
    const renewal = await renewalOf(on, student);
    const until = renewal?.programme?.payByAt?.toISOString();
    const slots = catalog().slots;

    expect(
      await causeOf(
        slots.update(on.teacherId, { slotId: on.slotId, startTimeLocal: '10:00' }, log),
      ),
    ).toBe('SLOT_IN_USE:renewal_open');
    expect(
      await causeOf(slots.update(on.teacherId, { slotId: on.slotId, isActive: false }, log)),
    ).toBe('SLOT_IN_USE:renewal_open');
    const listed = await slots.list(on.teacherId, 'female' as RequesterGender);
    expect(listed.slots.find(({ id }) => id === on.slotId)?.renewalHold).toEqual({
      studentName: 'مريم',
      until,
    });

    expect(await causeOf(setRenewal(on, false))).toBe('CONFLICT:renewal_lock');
    const packages = await catalog().packages.list(on.teacherId, 'female' as RequesterGender);
    expect(packages.packages.find(({ id }) => id === on.packageId)).toMatchObject({
      renewalEnabled: true,
      renewalLockedUntil: until,
    });

    // The window passed unpaid (the sweep's lapse is `programme-windows.spec.ts`'s): both free again.
    await database.programme.update({
      where: { enrollmentId: renewal?.id ?? '' },
      data: { payByAt: new Date('2026-01-01T00:00:00Z') },
    });
    await expect(setRenewal(on, false)).resolves.toMatchObject({ renewalEnabled: false });
    await expect(
      slots.update(on.teacherId, { slotId: on.slotId, isActive: false }, log),
    ).resolves.toMatchObject({ isActive: false });
  });
});

// B-FA lane x (T030; Q-p8, the owner's «موافق», 2026-12-01; his words «يعرض الطلاب اللي اتفتح لهم
// واللي لا»): each entry of the late open's lists names the teacher's own student by display name.
// Written before the names, run red first.
describe('the late open names the students (B-FA lane x, Q-p8)', () => {
  it('names the student of a renewal opened', async () => {
    const on = await teacher(false);
    const student = await person('آمال المفتوح لها');
    await endedDaysAgo(on, student, 3);
    const answer = await setRenewal(on, true);
    expect(answer.lateOpen?.opened.map(({ studentName }) => studentName)).toEqual([
      'آمال المفتوح لها',
    ]);
  });

  it('names the student of a renewal not opened', async () => {
    const on = await teacher(false);
    const student = await person('منى غير المفتوح لها');
    await endedDaysAgo(on, student, 8);
    const answer = await setRenewal(on, true);
    expect(answer.lateOpen?.notOpened.map(({ studentName }) => studentName)).toEqual([
      'منى غير المفتوح لها',
    ]);
  });
});
