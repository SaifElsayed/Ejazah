// 006:T028 of specs/006-programme, PR #165 r1 Major 1 (Saif; the owner's «موافق» on the one-minute gap,
// reading (a), 2026-12-02; kernel.md's renewal-at-the-end row): the renewal at a recitation package's
// end leaves the completion's transaction. Over the real tables, as the application role.
//
//   - THE COMPLETION AGAINST A SWITCH-OFF. The completion holds what evaluation holds (the ended
//     enrollment's programme and enrollment through `lockEnrollments`, then its session), waits, then
//     completes through the side as `main.ts` binds it; `programme.setRenewal(E, off)` starts once
//     those locks are held and takes the pair's `users` rows and the slot, then waits on the
//     programme. Red on 581dc974: the close hook's renewal INSERT waited on the `users` rows, a
//     deadlock (Saif's probe, `r1-runs/02c-*`). Green: both commit, and the completion writes no
//     renewal.
//   - THE SWEEP'S STEP AGAINST A SWITCH-OFF, both orders, each from a party held open inside its
//     transaction: the switch-off first, the step then reads `switch_off` and opens none; the step
//     first, it opens one renewal and the switch-off then reads it open (`renewal_lock`).
//   - TWO STEPS AT ONCE, from a barrier: one renewal; the other reads it (`already_renewed`). A step
//     after that renewal lapsed opens none either.
//   - THE TIME TAKEN IN THE GAP: another student's enrollment takes the weekly time between the
//     completion and the step: no renewal, `time_taken`, and no line of the step's own (the sweep logs
//     it once, the review session's decision 3 (b): `advance-programmes.spec.ts`).
//   - THE DUE PAGE: an ended programme with its switch on is listed; with it off, renewed since, or
//     ended past `renewal_late_open_days`, it is not.
//
// The suite removes every row it wrote through an OWNER connection afterwards.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createEnrollmentSide,
  createProgrammeServices,
  createRenewals,
} from '../../apps/api/src/modules/booking/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { lockRows } from '../../apps/api/src/platform/db/row-lock.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import type { Logger } from '../../apps/api/src/platform/logging/logger.js';
import {
  SettingError,
  type SettingsReader,
} from '../../apps/api/src/platform/settings/settings-reader.js';
import { programmeOfferAmounts } from '../../packages/money/src/index.js';

const CAIRO = 'Africa/Cairo';
/** How long a party held open inside its transaction waits before it commits. */
const HELD_MS = 1_500;

const SETTINGS: Record<string, unknown> = {
  slot_hold_ttl_minutes: 10,
  slot_hold_grace_minutes: 5,
  first_session_lead_hours: 12,
  slot_release_buffer_weeks: 0,
  enrollment_restore_window_days: 14,
  ban_restore_window_days: 14,
  idempotency_key_ttl_hours: 24,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 70,
  renewal_pay_days: 5,
  renewal_late_open_days: 7,
  programme_offer_hours: 24,
  assessment_not_held_answer_hours: 48,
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

async function person(): Promise<string> {
  const { id } = await database.user.create({
    data: {
      email: `renewal-end-${randomUUID()}@example.invalid`,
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
      price30Piasters: 20_000n,
      price45Piasters: 25_000n,
      price60Piasters: 30_000n,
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
 * A recitation programme of 4 sessions of 45 minutes on the teacher's weekly time, `confirmed` and
 * `active`, its switch as given.
 */
async function running(on: Teacher, studentId: string, renewalEnabled = true): Promise<string> {
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: on.teacherId,
      packageId: on.packageId,
      slotId: on.slotId,
      snapshotPricePiasters: 100_000n,
      snapshotSessionCount: 5,
      snapshotDurationMinutes: 45,
      snapshotSubjectId: on.subjectId,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: 'recitation',
      status: 'confirmed',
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
      state: 'active',
    },
  });
  return enrollmentId;
}

/** The enrollment's last session (done), which evaluation holds as it settles it. */
async function lastSession(on: Teacher, studentId: string, enrollmentId: string): Promise<string> {
  const { id } = await database.session.create({
    data: {
      enrollmentId,
      teacherUserId: on.teacherId,
      studentUserId: studentId,
      sequenceNumber: 5,
      scheduledDateLocal: new Date('2026-10-01T00:00:00Z'),
      scheduledStartTimeLocal: new Date('1970-01-01T09:00:00Z'),
      timezone: CAIRO,
      scheduledStartAt: new Date('2026-10-01T06:00:00Z'),
      scheduledEndAt: new Date('2026-10-01T06:45:00Z'),
      status: 'done',
    },
    select: { id: true },
  });
  return id;
}

/** Sessions' `EnrollmentSide` as `main.ts` and `worker.ts` bind it. */
function side() {
  return createEnrollmentSide({
    settings,
    programmes: { deleteProgrammeCard: async () => undefined, log },
  });
}

/** The completion as evaluation reaches it, in a transaction of its own. */
const complete = (enrollmentId: string) =>
  database.$transaction(async (tx: Transaction) => {
    await side().lockEnrollments(tx, [enrollmentId]);
    await side().complete(tx, enrollmentId);
  });

/** Booking's renewals as the sweep binds them (`advance-programmes.ts`), the payee verified. */
const renewals = () =>
  createRenewals({ settings, log, payee: { unverifiedInLiveMode: async () => false } });

/** The sweep's step: `openAtEnd` in a transaction of its own; `held` keeps it open before commit. */
const step = (enrollmentId: string, held?: () => Promise<void>) =>
  transactionsOver(database).run(async (tx) => {
    const outcome = await renewals().openAtEnd(tx, enrollmentId);
    await held?.();
    return outcome;
  });

/** The kernel's idempotency, its `run` held open after its effect, before its commit. */
function heldAfterEffect(during: () => void): IdempotencyService<Transaction> {
  return new Proxy(idempotency, {
    get: (target, member) => {
      const value: unknown = Reflect.get(target, member);
      if (member !== 'run') return typeof value === 'function' ? value.bind(target) : value;
      const run: IdempotencyService<Transaction>['run'] = (request, effect, replay) =>
        target.run(
          request,
          async (tx) => {
            const answer = await effect(tx);
            during();
            await new Promise((resolve) => setTimeout(resolve, HELD_MS));
            return answer;
          },
          replay,
        );
      return run;
    },
  });
}

/** `programme.setRenewal(E, off)` as its teacher, its answer or its refusal as text. */
const turnOff = (
  on: Teacher,
  enrollmentId: string,
  over: IdempotencyService<Transaction> = idempotency,
) =>
  createProgrammeServices({ idempotency: over, settings, amounts: programmeOfferAmounts, log })
    .setRenewal(
      on.teacherId,
      { enrollmentId, on: false, idempotencyKey: `renewal-end-${randomUUID()}` },
      log,
    )
    .then(
      (answer) => `answered ${String(answer.renewalEnabled)}`,
      (error: unknown) =>
        error instanceof DomainError
          ? `${error.code}:${String(error.details?.[0]?.code)}`
          : `failed: ${String((error as Error).message).slice(-300)}`,
    );

/** The student's enrollments on the package other than the ended one (its renewals). */
const renewalsOf = (on: Teacher, studentId: string, ended: string) =>
  database.enrollment.findMany({
    where: { studentUserId: studentId, packageId: on.packageId, id: { not: ended } },
    select: { id: true, status: true },
  });

const switchOf = async (enrollmentId: string) =>
  (
    await database.programme.findUniqueOrThrow({
      where: { enrollmentId },
      select: { renewalEnabled: true },
    })
  ).renewalEnabled;

/** A promise and the function that settles it. */
function signal(): { readonly wait: Promise<void>; readonly fire: () => void } {
  let fire = (): void => undefined;
  const wait = new Promise<void>((resolve) => {
    fire = resolve;
  });
  return { wait, fire };
}

describe('the completion against the switch-off of the same enrollment (PR #165 r1 Major 1)', () => {
  it('both commit, and the completion writes no renewal', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await running(on, student, true);
    const sessionId = await lastSession(on, student, ended);
    const locked = signal();
    const completion = database
      .$transaction(
        async (tx: Transaction) => {
          // Evaluation's locks: the enrollment (its programme first), then the session it settles.
          await side().lockEnrollments(tx, [ended]);
          await lockRows(tx, 'sessions', [sessionId]);
          locked.fire();
          // Let the switch-off take its `users` and slot locks and wait on the programme.
          await new Promise((resolve) => setTimeout(resolve, HELD_MS));
          await side().complete(tx, ended);
        },
        { timeout: 20_000 },
      )
      .then(
        () => 'completed',
        (error: unknown) => `failed: ${String((error as Error).message).slice(-300)}`,
      );
    await locked.wait;
    const outcome = await Promise.all([completion, turnOff(on, ended)]);
    expect(outcome).toEqual(['completed', 'answered false']);
    expect(await renewalsOf(on, student, ended)).toEqual([]);
  }, 30_000);
});

describe('the sweep’s step against the switch-off (PR #165 r1 Major 1; kernel.md’s row)', () => {
  it('the switch-off first: the step waits on the accounts, then reads switch_off and opens none', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await running(on, student, true);
    await complete(ended);
    const held = signal();
    const off = turnOff(on, ended, heldAfterEffect(held.fire));
    await held.wait;
    const outcome = await Promise.all([off, step(ended)]);
    expect(outcome).toEqual(['answered false', 'switch_off']);
    expect(await renewalsOf(on, student, ended)).toEqual([]);
  }, 30_000);

  it('the step first: one renewal, and the switch-off then reads it open, refused renewal_lock', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await running(on, student, true);
    await complete(ended);
    const held = signal();
    const opening = step(ended, async () => {
      held.fire();
      await new Promise((resolve) => setTimeout(resolve, HELD_MS));
    });
    await held.wait;
    const outcome = await Promise.all([opening, turnOff(on, ended)]);
    expect(outcome).toEqual(['renewal_opened', 'CONFLICT:renewal_lock']);
    expect(await renewalsOf(on, student, ended)).toHaveLength(1);
    expect(await switchOf(ended)).toBe(true);
  }, 30_000);
});

describe('the sweep’s step, run twice (PR #165 r1 Major 1; R-API-14)', () => {
  it('two steps at once open one renewal; the other reads it (already_renewed)', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await running(on, student, true);
    await complete(ended);
    // Both enter their transactions and meet here before either takes a lock.
    let arrived = 0;
    const met = signal();
    const barrier = (tx: Transaction, id: string) => {
      arrived += 1;
      if (arrived === 2) met.fire();
      return met.wait.then(() => renewals().openAtEnd(tx, id));
    };
    const outcome = await Promise.all([
      transactionsOver(database).run((tx) => barrier(tx, ended)),
      transactionsOver(database).run((tx) => barrier(tx, ended)),
    ]);
    expect([...outcome].sort()).toEqual(['already_renewed', 'renewal_opened']);
    expect(await renewalsOf(on, student, ended)).toHaveLength(1);
  }, 30_000);

  it('a step after that renewal lapsed opens none (already_renewed)', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await running(on, student, true);
    await complete(ended);
    expect(await step(ended)).toBe('renewal_opened');
    const [renewal] = await renewalsOf(on, student, ended);
    // Lapsed by the sweep: cancelled `offer_lapsed`, the weekly time free again.
    await database.enrollment.update({
      where: { id: renewal?.id ?? '' },
      data: { status: 'cancelled', cancellationReason: 'offer_lapsed' },
    });
    expect(await step(ended)).toBe('already_renewed');
    expect(await renewalsOf(on, student, ended)).toHaveLength(1);
  });
});

describe('the time taken in the gap (PR #165 r1 Major 1; the owner’s «موافق», reading (a))', () => {
  it('another student’s enrollment of the weekly time before the step: no renewal, time_taken, no line of its own', async () => {
    const on = await teacher();
    const student = await person();
    const ended = await running(on, student, true);
    await complete(ended);
    await running(on, await person(), true);
    expect(await step(ended)).toBe('time_taken');
    expect(await renewalsOf(on, student, ended)).toEqual([]);
    expect(
      lines.filter((line) => line.endedEnrollmentId === ended && line.reason === 'time_taken'),
    ).toHaveLength(0);
  });
});

describe('the due page (PR #165 r1 Major 1; booking’s renewalsDue)', () => {
  it('lists an ended programme with its switch on; not one off, renewed since, or past the days', async () => {
    const on = await teacher();
    const due = await running(on, await person(), true);
    const off = await running(on, await person(), false);
    const renewedStudent = await person();
    const renewed = await running(on, renewedStudent, true);
    const old = await running(on, await person(), true);
    for (const enrollmentId of [due, off, renewed, old]) await complete(enrollmentId);
    // Renewed since its end: another enrollment of the student on the package.
    await running(on, renewedStudent, true);
    await database.programme.update({
      where: { enrollmentId: old },
      data: { closedAt: new Date('2026-11-01T07:00:00Z') },
    });
    const listed: string[] = [];
    let after: string | undefined;
    for (;;) {
      const page = await transactionsOver(database).run((tx) => renewals().due(tx, after, 200));
      listed.push(...page.due);
      if (page.next === undefined) break;
      after = page.next;
    }
    expect(listed).toContain(due);
    for (const enrollmentId of [off, renewed, old]) expect(listed).not.toContain(enrollmentId);
  });
});
