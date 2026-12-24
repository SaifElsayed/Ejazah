// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-754, FR-760; kernel.md's renewal rows; the
// owner's Q-r1 (a), additions 1 and 2, the amendment and «موافق عالكل» of 2026-12-01) over the real
// tables, as the application role, through the services `main.ts` binds. B-FA lane r2 (2026-12-01,
// the owner's «لا انا عايز زر التجديد يكون لكل اشتراك», «يبقى شغال ديفولت», «ايوة», and his «موافق» on
// the outcome shown before pressing): the switch is each enrollment's (`programmes.renewal_enabled`),
// turned by `programme.setRenewal` and read by `programme.get`.
//
//   - AT THE END. A recitation programme completed with its switch on opens its renewal (PR #165 r1
//     Major 1: by the `advance-programmes` sweep's step after the completion, no longer on the
//     completion's transaction): a new enrollment of the same student and weekly time, `confirmed`
//     with no order and no session, its programme `offered`, `none`, `recitation`, the same 4
//     sessions of 45 minutes at the package's price now (4 × 250 = 1,000 EGP; 006:T035, FR-765: a
//     recitation programme is at most a month, the example was 12 × 250), the texts copied, no
//     month count, `pay_by_at` = its opening + `renewal_pay_days` (5), and the switch inherited (on).
//     Switch off: none.
//   - THE LATE TURN-ON, ONE RULE FOR THE READ AND THE PROCEDURE. Ended 7 days ago: the teacher's
//     read says `can_open` and the turn-on opens it (its switch inherited on); 8 days ago: the read
//     says `late_open_passed` and the turn-on is refused `late_open_passed`, the switch left off;
//     the weekly time taken by another student's enrollment: `time_taken` on both. Ended on a Monday
//     and opened on the Saturday, its window ends on the Thursday: the opening + 5 days.
//   - THE RACE. A late turn-on against another student's hold of the same weekly time: the turn-on
//     holds the teacher's account, which the hold takes too, so the hold, run while the turn-on is
//     held open, waits and then reads the slot taken; one wins, never both.
//   - THE GUARD. While the renewal is open, the slot's move and its deactivation answer
//     `SLOT_IN_USE` with `cause: renewal_open`, the teacher's list shows the hold, and the ended
//     enrollment's switch cannot be turned off (`renewal_lock`, the window's end in the refusal and
//     on the teacher's read). Once the renewal is paid, or its window has passed, it turns off again.
//
// The suite removes every row it wrote through an OWNER connection afterwards.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomBytes, randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createCatalogUse,
  createEnrollmentSide,
  createProgrammeServices,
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
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import type { Logger } from '../../apps/api/src/platform/logging/logger.js';
import {
  SettingError,
  type SettingsReader,
} from '../../apps/api/src/platform/settings/settings-reader.js';
import { piasters, programmeOfferAmounts } from '../../packages/money/src/index.js';
import { addDays, addMinutes, dateColumnOf, localDateIn } from '../../packages/time/src/index.js';
import { bindStandInEgpView } from './pricing.fixtures.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindStandInEgpView();

const CAIRO = 'Africa/Cairo';
/** The race's window: how long the turn-on waits, after deciding, for the hold to settle. */
const RACE_WINDOW_MS = 2_000;
const FEE = 30_000;

const SETTINGS: Record<string, unknown> = {
  slot_hold_ttl_minutes: 10,
  // 002:T250 (SRS DEC-165): new bookings, on as seeded.
  new_bookings_enabled: 1,
  slot_hold_grace_minutes: 5,
  first_session_lead_hours: 12,
  slot_release_buffer_weeks: 0,
  enrollment_restore_window_days: 14,
  ban_restore_window_days: 14,
  idempotency_key_ttl_hours: 24,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 70,
  programme_enabled: 1,
  assessment_price_egypt_usd_cents: FEE / 50,
  assessment_price_usd_cents: FEE / 50,
  assessment_duration_minutes: 30,
  recitation_programme_enabled: 1,
  recitation_assessment_price_egypt_usd_cents: FEE / 50,
  recitation_assessment_price_usd_cents: FEE / 50,
  recitation_assessment_duration_minutes: 30,
  renewal_pay_days: 5,
  renewal_late_open_days: 7,
  // B-FA lane r2: `programme.get`'s own settings.
  programme_renew_early_days: 3,
  programme_stop_request_days: 7,
  programme_pay_reminder_hours: 12,
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  assessment_not_held_answer_hours: 48,
  makeup_times_minimum: 0,
  price_average_min_teachers: 3,
  weekly_times_cap_recitation: 7,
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
    for (const table of ['sessions', 'enrollment_events', 'enrollment_slots', 'programmes']) {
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
async function teacher(): Promise<Teacher> {
  const teacherId = await person();
  await database.teacherProfile.create({
    data: {
      chosenTracks: ['recitation', 'ijazah_track'],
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
      startTimeLocal: new Date('1970-01-01T09:00:00Z'),
      durationMinutes: 60,
      timezone: CAIRO,
      isActive: true,
    },
    select: { id: true },
  });
  return { teacherId, packageId, subjectId, slotId };
}

/**
 * A recitation programme of 4 sessions of 45 minutes (006:T035, FR-765: a month at most) on the
 * teacher's weekly time, in `status`,
 * its renewal switch as given (B-FA lane r2: each enrollment's).
 */
async function programmeOf(
  on: Teacher,
  studentId: string,
  status: 'confirmed' | 'completed',
  renewalEnabled = true,
  lessonMinutes = 45,
): Promise<string> {
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: on.teacherId,
      packageId: on.packageId,
      slotId: on.slotId,
      snapshotPricePiasters: 100_000n,
      snapshotSessionCount: 5,
      snapshotDurationMinutes: lessonMinutes,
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
      assessmentNotes: 'يحفظ جزء عم',
      offeredAt: new Date('2026-08-02T07:00:00Z'),
      payByAt: new Date('2026-08-05T07:00:00Z'),
      paymentPlan: 'in_full',
      renewalEnabled,
      ...(status === 'completed'
        ? { state: 'closed', closedAt: new Date('2026-11-01T07:00:00Z') }
        : { state: 'active' }),
    },
  });
  return enrollmentId;
}

/** The database's clock. */
async function databaseNow(): Promise<Date> {
  const [row] = await database.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  if (row === undefined) throw new Error('no clock');
  return row.now;
}

/** 006:T047 (rule d): the month's last regular session, ended at `endsAt`: the renewal counts from it. */
async function monthEnds(
  on: Pick<Teacher, 'teacherId'>,
  studentId: string,
  enrollmentId: string,
  endsAt: Date,
): Promise<void> {
  await database.session.create({
    data: {
      enrollmentId,
      teacherUserId: on.teacherId,
      studentUserId: studentId,
      sequenceNumber: 5,
      programmeMonth: 1,
      scheduledDateLocal: dateColumnOf(localDateIn(endsAt, CAIRO)),
      scheduledStartTimeLocal: new Date('1970-01-01T09:00:00Z'),
      timezone: CAIRO,
      scheduledStartAt: new Date(addMinutes(endsAt, -45)),
      scheduledEndAt: endsAt,
      status: 'done',
    },
  });
}

/**
 * An ended programme, its switch off, its last regular session ended `daysAgo` days ago (a minute
 * inside the count, so «7 days ago» is still within 7 days of now), its `completed` event since.
 */
async function endedDaysAgo(on: Teacher, studentId: string, daysAgo: number): Promise<string> {
  const enrollmentId = await programmeOf(on, studentId, 'completed', false);
  const at = await databaseNow();
  await monthEnds(
    on,
    studentId,
    enrollmentId,
    new Date(addDays(new Date(addMinutes(at, 1)), -daysAgo)),
  );
  await database.enrollmentEvent.create({
    data: { enrollmentId, kind: 'completed', occurredAt: at },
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

/**
 * Booking's `programme` services as `main.ts` binds them, payments' reads stood in; the payee
 * verified unless `unverified` (PR #165 r1, the owner's «موافق ب»: the late turn-on reads it).
 */
function programmes(
  over: Pick<IdempotencyService<Transaction>, 'run'> = idempotency,
  unverified = false,
) {
  return createProgrammeServices({
    idempotency: over,
    settings,
    amounts: programmeOfferAmounts,
    log,
    reads: {
      transactions: transactionsOver(database),
      payments: {
        payee: { unverifiedInLiveMode: async () => unverified },
        monthOrders: async () => Promise.reject(new Error('no month to pay here')),
        cardOf: async () => null,
        // B-MW lane h (Q-h2; rule d): no assessment order is seeded; the fee is not under test.
        assessmentPaidOf: async () => piasters(0),
      },
    },
  });
}

/** `programme.setRenewal` on the enrollment, as its teacher. */
const setRenewal = (on: Teacher, enrollmentId: string, enabled: boolean, unverified = false) =>
  programmes(idempotency, unverified).setRenewal(
    on.teacherId,
    { enrollmentId, on: enabled, idempotencyKey: `renewal-${randomUUID()}` },
    log,
  );

/** The teacher's `programme.get` of the enrollment. */
const teacherRead = (on: Teacher, enrollmentId: string, unverified = false) =>
  programmes(idempotency, unverified).get(on.teacherId, { enrollmentId });

/** The switch of the enrollment's programme. */
const switchOf = async (enrollmentId: string) =>
  (
    await database.programme.findUniqueOrThrow({
      where: { enrollmentId },
      select: { renewalEnabled: true },
    })
  ).renewalEnabled;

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
          // 006:T046 (rule d; FR-797): the renewal carries the notes, the three words gone.
          assessmentNotes: true,
          renewalEnabled: true,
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

/**
 * PR #165 r1 Major 1: the completion through the side as `main.ts` binds it (no renewal on its
 * transaction), then the `advance-programmes` sweep's step in a transaction of its own.
 */
async function completeThenStep(ended: string): Promise<void> {
  const { teacherUserId, studentUserId } = await database.enrollment.findUniqueOrThrow({
    where: { id: ended },
    select: { teacherUserId: true, studentUserId: true },
  });
  await monthEnds(
    { teacherId: teacherUserId },
    studentUserId,
    ended,
    new Date(addMinutes(await databaseNow(), -1)),
  );
  await database.$transaction((tx: Transaction) =>
    createEnrollmentSide({
      settings,
      programmes: { deleteProgrammeCard: async () => undefined, log },
    }).complete(tx, ended),
  );
  await transactionsOver(database).run((tx) =>
    createRenewals({
      settings,
      log,
      payee: { unverifiedInLiveMode: async () => false },
    }).openAtEnd(tx, ended),
  );
}

describe('the renewal at the end (006:T028, FR-754; B-FA lane r2: the enrollment’s switch)', () => {
  it('opens it at the end (the sweep’s step after the completion) with the switch on: confirmed, no order, no session, offered at the price now, 5 days from its opening, the switch inherited on', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await programmeOf(on, student, 'confirmed', true);
    await completeThenStep(ended);
    const renewal = await renewalOf(on, student);
    expect(renewal).not.toBeNull();
    expect(renewal?.slotId).toBe(on.slotId);
    expect(renewal?.snapshotSessionCount).toBe(4);
    expect(renewal?.snapshotDurationMinutes).toBe(45);
    expect(renewal?.snapshotPricePiasters).toBe(100_000n);
    expect(renewal?.programme).toMatchObject({
      state: 'offered',
      track: 'recitation',
      monthCount: null,
      assessmentNotes: 'يحفظ جزء عم',
      renewalEnabled: true,
    });
    const offeredAt = renewal?.programme?.offeredAt ?? new Date(0);
    expect(renewal?.confirmedAt).toEqual(offeredAt);
    expect(renewal?.programme?.payByAt).toEqual(new Date(addDays(offeredAt, 5)));
    expect(await database.payment.count({ where: { enrollmentId: renewal?.id ?? '' } })).toBe(0);
    expect(await database.session.count({ where: { enrollmentId: renewal?.id ?? '' } })).toBe(0);
  });

  // 006:T034 (B-FA lane k; FR-764; the owner's «ايوة صح», 2026-12-01): the recitation switch is
  // «creating new recitation packages»; off, a running enrollment's renewal opens as before.
  it('opens it with the recitation creation switch off (006:T034)', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await programmeOf(on, student, 'confirmed', true);
    SETTINGS.recitation_programme_enabled = 0;
    try {
      await completeThenStep(ended);
    } finally {
      SETTINGS.recitation_programme_enabled = 1;
    }
    expect((await renewalOf(on, student))?.programme).toMatchObject({ state: 'offered' });
  });

  it('opens none with the enrollment’s switch off, whatever another enrollment of the package says', async () => {
    const on = await teacher();
    const student = await person();
    // Another student's enrollment on the same package with its switch on: not this one's switch.
    await programmeOf(on, await person(), 'completed', true);
    const ended = await programmeOf(on, student, 'confirmed', false);
    await completeThenStep(ended);
    expect(await renewalOf(on, student)).toBeNull();
  });
});

// PR #165 r1, the owner's «موافق ب» (2026-12-02; «يبان مقفول من الأول، مش يضغط ويترفض»): Follow-up 1's
// checks on the late path too. Each state is read before a press and refused under the locks, nothing
// written. The teacher's read never names which party is suspended.
describe('the late turn-on: Follow-up 1’s checks, read and refused alike (the owner’s «موافق ب»)', () => {
  // 003:T145 (batch A1; SRS DEC-156, changing «س٢ أ»): a package the teacher hid since renews.
  it('the package hidden: can_open on the read, and the turn-on opens it', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await endedDaysAgo(on, student, 2);
    await database.package.update({ where: { id: on.packageId }, data: { isActive: false } });
    expect((await teacherRead(on, ended)).renewalLateOpen?.state).toBe('can_open');
    await setRenewal(on, ended, true);
    expect(await switchOf(ended)).toBe(true);
    expect((await renewalOf(on, student))?.programme).toMatchObject({ state: 'offered' });
  });

  it('the payee unverified in live mode: payee_unverified on the read and the turn-on, nothing written', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await endedDaysAgo(on, student, 2);
    expect((await teacherRead(on, ended, true)).renewalLateOpen?.state).toBe('payee_unverified');
    expect(await causeOf(setRenewal(on, ended, true, true))).toBe('CONFLICT:payee_unverified');
    expect(await switchOf(ended)).toBe(false);
    expect(await renewalOf(on, student)).toBeNull();
  });

  it('the student suspended: renewal_unavailable on the read and the turn-on, nothing written, no «suspend» on the wire', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await endedDaysAgo(on, student, 2);
    await database.user.update({ where: { id: student }, data: { accountStatus: 'suspended' } });
    const read = await teacherRead(on, ended);
    expect(read.renewalLateOpen?.state).toBe('renewal_unavailable');
    expect(JSON.stringify(read)).not.toMatch(/suspend/i);
    expect(JSON.stringify(read)).not.toMatch(/student_suspended|suspended_party|accountStatus/);
    expect(await causeOf(setRenewal(on, ended, true))).toBe('CONFLICT:renewal_unavailable');
    expect(await switchOf(ended)).toBe(false);
    expect(await renewalOf(on, student)).toBeNull();
  });
});

describe('the late turn-on: the read and the procedure agree (006:T028, FR-754; the owner’s «موافق»)', () => {
  it('day 7: the read says can_open, the turn-on opens it, its window from the opening, the switch inherited on', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await endedDaysAgo(on, student, 7);
    const before = await teacherRead(on, ended);
    expect(before.renewalEnabled).toBe(false);
    expect(before.renewalLateOpen?.state).toBe('can_open');
    const answer = await setRenewal(on, ended, true);
    const renewal = await renewalOf(on, student);
    expect(answer).toEqual({
      renewalEnabled: true,
      lateOpen: { outcome: 'opened', enrollmentId: renewal?.id },
    });
    expect(await switchOf(ended)).toBe(true);
    expect(renewal?.programme?.renewalEnabled).toBe(true);
    const offeredAt = renewal?.programme?.offeredAt ?? new Date(0);
    expect(renewal?.programme?.payByAt).toEqual(new Date(addDays(offeredAt, 5)));
  });

  it('counts the window from the opening, never the end: ended Monday, opened Saturday, due Thursday', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await endedDaysAgo(on, student, 5);
    await setRenewal(on, ended, true);
    const renewal = await renewalOf(on, student);
    const offeredAt = renewal?.programme?.offeredAt ?? new Date(0);
    expect(renewal?.programme?.payByAt).toEqual(new Date(addDays(offeredAt, 5)));
  });

  it('day 8: the read says late_open_passed, the turn-on is refused late_open_passed, nothing written', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await endedDaysAgo(on, student, 8);
    const before = await teacherRead(on, ended);
    expect(before.renewalLateOpen?.state).toBe('late_open_passed');
    expect(await causeOf(setRenewal(on, ended, true))).toBe('CONFLICT:late_open_passed');
    expect(await switchOf(ended)).toBe(false);
    expect(await renewalOf(on, student)).toBeNull();
    expect((await teacherRead(on, ended)).renewalLateOpen?.state).toBe('late_open_passed');
  });

  it('a taken time: the read says time_taken, the turn-on is refused time_taken, nothing written', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await endedDaysAgo(on, student, 2);
    await programmeOf(on, await person(), 'confirmed');
    expect((await teacherRead(on, ended)).renewalLateOpen?.state).toBe('time_taken');
    expect(await causeOf(setRenewal(on, ended, true))).toBe('CONFLICT:time_taken');
    expect(await switchOf(ended)).toBe(false);
    expect(await renewalOf(on, student)).toBeNull();
  });

  // B-FA lane r2, the review session's rerun (2026-12-01). What serialises the two paths: both take
  // the teacher's `users` row FOR UPDATE, then the weekly time's `availability_slots` row FOR UPDATE
  // (`renewal-locks.ts`' `lockedRenewalSource`, PR #165 r1; `holds.service.ts`' `placeHold`, its one
  // `users` call and then the slot). An idempotency key orders one caller's retries only, and
  // `idempotency_keys.actor_id` references no row, so it orders nothing here.
  //
  // The race: both calls enter their transactions and meet at a barrier before either takes a lock.
  // The turn-on then decides and, before it writes, waits up to RACE_WINDOW_MS for the hold to
  // settle. With the shared locks the hold waits on the turn-on's `users` row, the window passes,
  // the renewal opens and the hold, let through, reads the weekly time taken. Without them
  // (M-r2-14) the hold commits inside the window and the turn-on, having decided before it, opens
  // the renewal too: both win, and this case is red. Without the `users` lock alone (M-r2-15) the
  // turn-on's slot lock and the hold's `users` lock deadlock, red too; without the slot lock alone
  // it stays green: the teacher's `users` row is what serialises the two.
  it('race: a late turn-on against another student’s hold of the same weekly time, exactly one wins', async () => {
    const on = await teacher();
    const student = await person();
    // 006:T047 (rule d): on the last day a renewal may open, which FR-BOOK-10 frees the completed month's
    // weekly time on too: the two really contend for it.
    const ended = await endedDaysAgo(on, student, 7);
    const other = await person();

    // Two parties: each waits here, inside its transaction, until both have arrived.
    let arrived = 0;
    let bothIn = (): void => undefined;
    const met = new Promise<void>((resolve) => {
      bothIn = resolve;
    });
    const barrier = async (): Promise<void> => {
      arrived += 1;
      if (arrived === 2) bothIn();
      await met;
    };
    /** The kernel's idempotency, its `run` meeting the barrier inside the transaction it opens. */
    const atBarrier = (over: IdempotencyService<Transaction>): IdempotencyService<Transaction> =>
      new Proxy(over, {
        get: (target, member) => {
          const value: unknown = Reflect.get(target, member);
          if (member !== 'run') return typeof value === 'function' ? value.bind(target) : value;
          const run: IdempotencyService<Transaction>['run'] = (request, effect, replay) =>
            target.run(
              request,
              async (tx) => {
                await barrier();
                return effect(tx);
              },
              replay,
            );
          return run;
        },
      });

    let holdSettled = (): void => undefined;
    const settled = new Promise<void>((resolve) => {
      holdSettled = resolve;
    });
    // The turn-on's write starts with this read (`openRenewal`), after its decision.
    const gated: SettingsReader = {
      async read(key, schema) {
        if (key === 'renewal_pay_days') {
          await Promise.race([
            settled,
            new Promise((resolve) => setTimeout(resolve, RACE_WINDOW_MS)),
          ]);
        }
        return settings.read(key, schema);
      },
    };
    const turnOn = createProgrammeServices({
      idempotency: atBarrier(idempotency),
      settings: gated,
      amounts: programmeOfferAmounts,
      log,
      // PR #165 r1, the owner's «موافق ب»: the late turn-on reads the payee, as `main.ts` binds it.
      reads: {
        transactions: transactionsOver(database),
        payments: {
          payee: { unverifiedInLiveMode: async () => false },
          monthOrders: async () => Promise.reject(new Error('no month to pay here')),
          cardOf: async () => null,
          // B-MW lane h (Q-h2; rule d): no assessment order is seeded; the fee is not under test.
          assessmentPaidOf: async () => piasters(0),
        },
      },
    })
      .setRenewal(
        on.teacherId,
        { enrollmentId: ended, on: true, idempotencyKey: `renewal-${randomUUID()}` },
        log,
      )
      .then(
        (answer) => (answer.lateOpen?.outcome === 'opened' ? 'opened' : 'answered'),
        (error: unknown) =>
          error instanceof DomainError
            ? `${error.code}:${String(error.details?.[0]?.code)}`
            : 'error',
      );
    const hold = createCheckoutServices({
      notices: { record: async () => undefined },
      database,
      settings,
      idempotency: atBarrier(idempotency),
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
    })
      .hold(
        { userId: other, gender: 'female' as RequesterGender },
        { packageId: on.packageId, slotId: on.slotId, idempotencyKey: `race-hold-${randomUUID()}` },
      )
      .then(
        () => 'held',
        (error: unknown) => (error instanceof DomainError ? error.code : 'error'),
      )
      .finally(holdSettled);
    const outcome = await Promise.all([turnOn, hold]);
    expect(arrived).toBe(2);
    expect([
      ['opened', 'SLOT_TAKEN'],
      ['CONFLICT:time_taken', 'held'],
    ]).toContainEqual(outcome);
    const renewal = await renewalOf(on, student);
    const holds = await database.slotHold.count({
      where: { slotId: on.slotId, studentUserId: other, releasedAt: null },
    });
    expect([renewal === null ? 0 : 1, holds]).toEqual(outcome[0] === 'opened' ? [1, 0] : [0, 1]);
  });
});

// Saif's r1 Major A1 on PR #175 (006:T047 with T048; SRS DEC-139): a renewal's lesson longer than its
// weekly time takes the minutes after it too. Another student who booked them since the month's end,
// or whose own stretched lesson reaches the kept time, takes the time: paid, the renewal would
// generate no session (`sessions_teacher_no_overlap`). One check for the step and the late turn-on.
describe('the minutes a renewal’s lessons stretch over (PR #175 r1 A1)', () => {
  /** A 30-minute weekly time of the teacher's on Thursday. */
  const halfHour = async (on: Teacher, startTimeLocal: Date): Promise<string> =>
    (
      await database.availabilitySlot.create({
        data: {
          teacherUserId: on.teacherId,
          dayOfWeek: 4,
          startTimeLocal,
          durationMinutes: 30,
          timezone: CAIRO,
          isActive: true,
        },
        select: { id: true },
      })
    ).id;
  /**
   * The teacher's 30-minute time at 17:00, its month of `lesson` minutes ended 2 days ago, and
   * another student's programme of `other.lesson` minutes on the 30-minute time at `other.start`.
   */
  async function worldOf(lesson: number, other: { readonly start: Date; readonly lesson: number }) {
    const base = await teacher();
    const on = { ...base, slotId: await halfHour(base, new Date('1970-01-01T17:00:00Z')) };
    const beside = { ...base, slotId: await halfHour(base, other.start) };
    const student = await person();
    const ended = await programmeOf(on, student, 'completed', false, lesson);
    await monthEnds(on, student, ended, new Date(addDays(await databaseNow(), -2)));
    await programmeOf(beside, await person(), 'confirmed', true, other.lesson);
    return { on, student, ended };
  }
  const step = (ended: string) =>
    transactionsOver(database).run((tx) =>
      createRenewals({
        settings,
        log,
        payee: { unverifiedInLiveMode: async () => false },
      }).openAtEnd(tx, ended),
    );

  it.each([
    [
      'its own added minutes booked: 60 minutes on 17:00, another on 17:30',
      60,
      new Date('1970-01-01T17:30:00Z'),
      30,
    ],
    [
      'another’s stretched lesson reaches it: 60 minutes on 16:30',
      30,
      new Date('1970-01-01T16:30:00Z'),
      60,
    ],
  ])('%s: time_taken on the read, the turn-on and the step', async (_name, lesson, start, long) => {
    const { on, student, ended } = await worldOf(lesson, { start, lesson: long });
    expect((await teacherRead(on, ended)).renewalLateOpen?.state).toBe('time_taken');
    expect(await causeOf(setRenewal(on, ended, true))).toBe('CONFLICT:time_taken');
    expect(await switchOf(ended)).toBe(false);
    await database.programme.update({
      where: { enrollmentId: ended },
      data: { renewalEnabled: true },
    });
    expect(await step(ended)).toBe('time_taken');
    expect(await renewalOf(on, student)).toBeNull();
  });

  // T047's follow-up (9): two weekly times, the second one's added minutes another student's.
  it('the second of two weekly times taken: time_taken on the read and the step', async () => {
    const { on, student, ended } = await worldOf(60, {
      start: new Date('1970-01-01T17:30:00Z'),
      lesson: 30,
    });
    // Monday's is the first, and free; Thursday's minutes after it are the other student's.
    const monday = await database.availabilitySlot.create({
      data: {
        teacherUserId: on.teacherId,
        dayOfWeek: 1,
        startTimeLocal: new Date('1970-01-01T17:00:00Z'),
        durationMinutes: 30,
        timezone: CAIRO,
        isActive: true,
      },
      select: { id: true },
    });
    await database.enrollment.update({ where: { id: ended }, data: { slotId: monday.id } });
    await database.enrollmentSlot.createMany({
      data: [
        { enrollmentId: ended, slotId: monday.id, dayOfWeek: 1, position: 1 },
        { enrollmentId: ended, slotId: on.slotId, dayOfWeek: 4, position: 2 },
      ],
    });
    expect((await teacherRead(on, ended)).renewalLateOpen?.state).toBe('time_taken');
    await database.programme.update({
      where: { enrollmentId: ended },
      data: { renewalEnabled: true },
    });
    expect(await step(ended)).toBe('time_taken');
    expect(await renewalOf(on, student)).toBeNull();
  });

  // T047's follow-up (8): the student's own earlier month, `confirmed` for its late make-up.
  it.each([45, 60])(
    'an earlier month of the same student on the package does not hold back the third, %i minutes',
    async (lesson) => {
      const base = await teacher();
      const on = { ...base, slotId: await halfHour(base, new Date('1970-01-01T17:00:00Z')) };
      const student = await person();
      const first = await programmeOf(on, student, 'confirmed', true, lesson);
      const ended = await programmeOf(on, student, 'completed', false, lesson);
      await database.enrollment.updateMany({
        where: { id: { in: [first, ended] } },
        data: { createdAt: new Date('2026-08-01T07:00:00Z') },
      });
      await monthEnds(on, student, ended, new Date(addDays(await databaseNow(), -2)));
      expect((await teacherRead(on, ended)).renewalLateOpen?.state).toBe('can_open');
      await setRenewal(on, ended, true);
      const opened = await database.enrollment.findMany({
        where: { studentUserId: student, packageId: on.packageId, id: { notIn: [first, ended] } },
        select: { programme: { select: { state: true } } },
      });
      expect(opened).toEqual([{ programme: { state: 'offered' } }]);
    },
  );

  it('an earlier month of another student on the package does: time_taken', async () => {
    const on = await teacher();
    await programmeOf(on, await person(), 'confirmed');
    const student = await person();
    const ended = await programmeOf(on, student, 'completed', false);
    await monthEnds(on, student, ended, new Date(addDays(await databaseNow(), -2)));
    expect((await teacherRead(on, ended)).renewalLateOpen?.state).toBe('time_taken');
  });

  it.each([
    ['another on 18:00, after the added minutes', new Date('1970-01-01T18:00:00Z'), 30],
    ['another’s 30 minutes on 16:30, ending as it starts', new Date('1970-01-01T16:30:00Z'), 30],
  ])('%s: it opens with its 60 minutes', async (_name, start, long) => {
    const { on, student, ended } = await worldOf(60, { start, lesson: long });
    expect((await teacherRead(on, ended)).renewalLateOpen?.state).toBe('can_open');
    await setRenewal(on, ended, true);
    expect((await renewalOf(on, student))?.snapshotDurationMinutes).toBe(60);
  });
});

describe('the renewal’s guard (006:T028, the owner’s addition 2; B-FA lane r2: the enrollment’s switch)', () => {
  it('holds the slot and the ended enrollment’s switch while open, shows both, and frees them once the window has passed', async () => {
    const on = await teacher();
    const student = await person('مريم');
    const ended = await endedDaysAgo(on, student, 1);
    await setRenewal(on, ended, true);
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

    expect(await causeOf(setRenewal(on, ended, false))).toBe('CONFLICT:renewal_lock');
    expect(await switchOf(ended)).toBe(true);
    expect(await teacherRead(on, ended)).toMatchObject({
      renewalEnabled: true,
      renewalLockedUntil: until,
    });
    // The renewal's own switch is not locked: it is its own enrollment's, for its own end.
    await expect(setRenewal(on, renewal?.id ?? '', false)).resolves.toEqual({
      renewalEnabled: false,
    });

    // The window passed unpaid (the sweep's lapse is `programme-windows.spec.ts`'s): both free again.
    await database.programme.update({
      where: { enrollmentId: renewal?.id ?? '' },
      data: { payByAt: new Date('2026-01-01T00:00:00Z') },
    });
    expect(await teacherRead(on, ended)).not.toHaveProperty('renewalLockedUntil');
    await expect(setRenewal(on, ended, false)).resolves.toEqual({ renewalEnabled: false });
    await expect(
      slots.update(on.teacherId, { slotId: on.slotId, isActive: false }, log),
    ).resolves.toMatchObject({ isActive: false });
  });

  it('frees the switch once the renewal is paid (its programme no longer offered)', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await endedDaysAgo(on, student, 1);
    await setRenewal(on, ended, true);
    const renewal = await renewalOf(on, student);
    expect(await causeOf(setRenewal(on, ended, false))).toBe('CONFLICT:renewal_lock');
    // Paid in full: the confirm step moves it `active` (`programme-confirmation.spec.ts`'s).
    await database.programme.update({
      where: { enrollmentId: renewal?.id ?? '' },
      data: { state: 'active', paymentPlan: 'in_full' },
    });
    await expect(setRenewal(on, ended, false)).resolves.toEqual({ renewalEnabled: false });
  });
});
