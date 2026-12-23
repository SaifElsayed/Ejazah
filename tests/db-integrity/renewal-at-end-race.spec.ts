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
//   - THE DUE PAGE: a month ended with its switch on is listed; with it off, renewed since, or
//     ended past `renewal_late_open_days`, it is not.
//
// 006:T047 (R4 lane B; SRS DEC-133, FR-BOOK-10 as amended 2026-12-12; FR-802): the month ends at its
// last regular session's scheduled end, not at the completion.
//   - THE OPENING WITH A MAKE-UP TO COME, and with the last regular session moved: the renewal opens
//     beside the old month, which stays `confirmed` with its make-up.
//   - THE RELEASE: no renewal within the days, the weekly time given back while a make-up is booked;
//     that make-up's row unchanged; a second run, or two at once, write nothing more.
//   - THE LATE TURN-ON AGAINST ANOTHER STUDENT'S BOOKING of the time of a completed month, on the
//     seventh day, when both may have it: both orders, one winner.
//   - BESIDE THE ENDED MONTH: its make-up refused on the time another student booked since; a swap of
//     its weekly time, which moves no make-up and after the release holds nothing; a time its paid
//     renewal dropped, freed while it is still `confirmed`.
//   - THE RENEWAL AGAINST THE RELEASE, both orders, each party held open inside its transaction: one
//     outcome.
//
// The suite removes every row it wrote through an OWNER connection afterwards.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createEnrollmentSide,
  createProgrammeAdminReads,
  createProgrammeServices,
  createRenewals,
  createTimeRequests,
  placeHold,
  slotInUse,
} from '../../apps/api/src/modules/booking/index.js';
import { orderStandingsOf } from '../../apps/api/src/modules/payments/index.js';
import { createMakeupBooking } from '../../apps/api/src/modules/sessions/index.js';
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
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import type { Logger } from '../../apps/api/src/platform/logging/logger.js';
import {
  SettingError,
  type SettingsReader,
} from '../../apps/api/src/platform/settings/settings-reader.js';
import { programmeOfferAmounts } from '../../packages/money/src/index.js';
import {
  addDays,
  addHours,
  addMinutes,
  dateColumnOf,
  localDateIn,
  resolveOccurrences,
} from '../../packages/time/src/index.js';
import { bindStandInEgpView } from './pricing.fixtures.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindStandInEgpView();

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
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  assessment_not_held_answer_hours: 48,
  // The swap's (006:T041), as seeded.
  time_change_swap_enabled: 1,
  offer_stretch_enabled: 1,
  time_request_answer_hours: 48,
  time_swap_start_hours: 24,
  time_request_count: 2,
  time_request_wait_days: 7,
  time_request_grace_minutes: 10,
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
    await owner.query(
      `DELETE FROM "session_remedies" WHERE session_id IN (SELECT id FROM "sessions" WHERE enrollment_id IN (${enrollments}))`,
      [users],
    );
    await owner.query(
      `DELETE FROM "session_events" WHERE session_id IN (SELECT id FROM "sessions" WHERE enrollment_id IN (${enrollments}))`,
      [users],
    );
    for (const table of [
      'sessions',
      'enrollment_events',
      'enrollment_time_requests',
      'enrollment_slots',
      'programmes',
    ]) {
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

/** The database's clock, `minutes` ago. */
async function minutesAgo(minutes: number): Promise<Date> {
  const [row] = await database.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  if (row === undefined) throw new Error('no clock');
  return new Date(addMinutes(row.now, -minutes));
}

/** A session of the enrollment of 45 minutes, ending at `endsAt`; its id. */
async function sessionEnding(
  on: Teacher,
  studentId: string,
  enrollmentId: string,
  endsAt: Date,
  over: {
    readonly sequenceNumber: number;
    readonly status?: 'scheduled' | 'done' | 'cancelled_by_agreement';
    readonly makeupForSessionId?: string;
  },
): Promise<string> {
  const { id } = await database.session.create({
    data: {
      enrollmentId,
      teacherUserId: on.teacherId,
      studentUserId: studentId,
      programmeMonth: 1,
      status: 'done',
      ...over,
      scheduledDateLocal: dateColumnOf(localDateIn(endsAt, CAIRO)),
      scheduledStartTimeLocal: new Date('1970-01-01T09:00:00Z'),
      timezone: CAIRO,
      scheduledStartAt: new Date(addMinutes(endsAt, -45)),
      scheduledEndAt: endsAt,
    },
    select: { id: true },
  });
  return id;
}

/** 006:T047: the month's last regular session, ended `ago` minutes ago. */
const monthEnds = async (on: Teacher, studentId: string, enrollmentId: string, ago: number) =>
  sessionEnding(on, studentId, enrollmentId, await minutesAgo(ago), { sequenceNumber: 5 });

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
    await monthEnds(on, student, ended, 1);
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
    await monthEnds(on, student, ended, 1);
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
    await monthEnds(on, student, ended, 1);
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
    await monthEnds(on, student, ended, 1);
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
    await monthEnds(on, student, ended, 1);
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
    const WEEK = 7 * 24 * 60;
    // 006:T047 (rule d): each month ends at its last regular session; the teacher's do not overlap.
    const ended = async (student: string, ago: number, renewalEnabled = true) => {
      const enrollmentId = await running(on, student, renewalEnabled);
      await monthEnds(on, student, enrollmentId, ago);
      return enrollmentId;
    };
    const due = await ended(await person(), WEEK - 1);
    const off = await ended(await person(), 60, false);
    const renewedStudent = await person();
    const renewed = await ended(renewedStudent, 120);
    const old = await ended(await person(), WEEK + 60);
    const ahead = await ended(await person(), -120);
    // One still waits for a make-up (`confirmed`), the rest completed.
    for (const enrollmentId of [off, renewed, old]) await complete(enrollmentId);
    // Renewed since its end: another enrollment of the student on the package.
    await running(on, renewedStudent, true);
    const listed: string[] = [];
    let after: string | undefined;
    for (;;) {
      const page = await transactionsOver(database).run((tx) => renewals().due(tx, after, 200));
      listed.push(...page.due);
      if (page.next === undefined) break;
      after = page.next;
    }
    expect(listed).toContain(due);
    for (const enrollmentId of [off, renewed, old, ahead])
      expect(listed).not.toContain(enrollmentId);
  });
});

/** The sweep's release step in a transaction of its own; `held` keeps it open before commit. */
const release = (
  enrollmentId: string,
  {
    over = settings,
    held,
  }: { readonly over?: SettingsReader; readonly held?: () => Promise<void> } = {},
) =>
  transactionsOver(database).run(async (tx) => {
    const outcome = await createRenewals({ settings: over, log }).releaseEndedMonth(
      tx,
      enrollmentId,
    );
    await held?.();
    return outcome;
  });

const releasedAtOf = async (enrollmentId: string) =>
  (
    await database.enrollment.findUniqueOrThrow({
      where: { id: enrollmentId },
      select: { slotReleasedAt: true },
    })
  ).slotReleasedAt;

/** The administrator's answer of a month's renewal and release (`programmes.get`). */
const monthTrace = (enrollmentId: string) =>
  transactionsOver(database).run(async (tx) => {
    const { renewalOpenedAt, weeklyTimeReleasedAt } = await createProgrammeAdminReads({
      settings,
      payments: {
        payee: { unverifiedInLiveMode: async () => false },
        monthOrders: async () => ({
          cardSaved: false,
          payable: false,
          processing: false,
          automatic: null,
        }),
        ordersOf: async () => [],
        assessmentReleased: async () => true,
      },
    }).get(tx, enrollmentId);
    return { renewalOpenedAt, weeklyTimeReleasedAt };
  });

const releaseEvents = (enrollmentId: string) =>
  database.enrollmentEvent.count({ where: { enrollmentId, kind: 'slot_released' } });

const WEEK_MINUTES = 7 * 24 * 60;

describe('006:T047 the renewal opens at the last regular session’s end (FR-754 as amended)', () => {
  it('with a make-up of the month still to come: opened beside it, the old month confirmed and its make-up kept', async () => {
    const on = await teacher();
    const student = await person();
    const month = await running(on, student, true);
    const last = await monthEnds(on, student, month, 1);
    const makeup = await sessionEnding(on, student, month, await minutesAgo(-3 * 24 * 60), {
      sequenceNumber: 6,
      status: 'scheduled',
      makeupForSessionId: last,
    });
    expect(await step(month)).toBe('renewal_opened');
    expect(await renewalsOf(on, student, month)).toMatchObject([{ status: 'confirmed' }]);
    const old = await database.enrollment.findUniqueOrThrow({
      where: { id: month },
      select: { status: true, slotReleasedAt: true },
    });
    expect(old).toEqual({ status: 'confirmed', slotReleasedAt: null });
    expect(
      (
        await database.session.findUniqueOrThrow({
          where: { id: makeup },
          select: { status: true },
        })
      ).status,
    ).toBe('scheduled');
    // Run again, by the sweep's next minute: nothing more.
    expect(await step(month)).toBe('already_renewed');
    const [renewal] = await renewalsOf(on, student, month);
    expect(await renewalsOf(on, student, month)).toHaveLength(1);
    // The administrator reads the opening on the ended month's page; the renewal has none of its own.
    const { offeredAt } = await database.programme.findUniqueOrThrow({
      where: { enrollmentId: renewal?.id ?? '' },
      select: { offeredAt: true },
    });
    expect(await monthTrace(month)).toEqual({
      renewalOpenedAt: offeredAt?.toISOString(),
      weeklyTimeReleasedAt: null,
    });
    expect(await monthTrace(renewal?.id ?? '')).toEqual({
      renewalOpenedAt: null,
      weeklyTimeReleasedAt: null,
    });
  });

  it('with the last regular session moved later (004:T090): its own time decides', async () => {
    const moved = async (ago: number) => {
      const on = await teacher();
      const student = await person();
      const month = await running(on, student, true);
      const original = await sessionEnding(on, student, month, await minutesAgo(ago), {
        sequenceNumber: 5,
        status: 'cancelled_by_agreement',
      });
      await sessionEnding(on, student, month, await minutesAgo(ago - 2 * 24 * 60), {
        sequenceNumber: 6,
        status: 'scheduled',
        makeupForSessionId: original,
      });
      return month;
    };
    // Before its own time: nothing, though the session itself moved two days later.
    expect(await step(await moved(-60))).toBe('month_not_ended');
    expect(await step(await moved(5))).toBe('renewal_opened');
  });
});

describe('006:T047 the weekly time’s release after an ended month (FR-802; SRS FR-BOOK-10)', () => {
  it('not renewed within 7 days: given back with a make-up booked, the make-up and the enrollment kept; a second run writes nothing', async () => {
    const on = await teacher();
    const student = await person();
    const month = await running(on, student, false);
    const last = await monthEnds(on, student, month, WEEK_MINUTES + 1);
    const makeup = await sessionEnding(on, student, month, await minutesAgo(-3 * 24 * 60), {
      sequenceNumber: 6,
      status: 'scheduled',
      makeupForSessionId: last,
    });
    const before = await database.session.findUniqueOrThrow({ where: { id: makeup } });
    expect(await release(month)).toBe('slot_released');
    const releasedAt = await releasedAtOf(month);
    expect(releasedAt).not.toBeNull();
    expect(await monthTrace(month)).toEqual({
      renewalOpenedAt: null,
      weeklyTimeReleasedAt: releasedAt?.toISOString(),
    });
    expect(await release(month)).toBe('already_released');
    expect(await releasedAtOf(month)).toEqual(releasedAt);
    expect(await releaseEvents(month)).toBe(1);
    expect(await database.session.findUniqueOrThrow({ where: { id: makeup } })).toEqual(before);
    expect((await database.enrollment.findUniqueOrThrow({ where: { id: month } })).status).toBe(
      'confirmed',
    );
  });

  it('given back with a make-up left, it no longer takes the time from another month ending on it: that one renews', async () => {
    const on = await teacher();
    const former = await person();
    const month = await running(on, former, false);
    const last = await monthEnds(on, former, month, WEEK_MINUTES + 1);
    await sessionEnding(on, former, month, await minutesAgo(-3 * 24 * 60), {
      sequenceNumber: 6,
      status: 'scheduled',
      makeupForSessionId: last,
    });
    const student = await person();
    const next = await running(on, student, true);
    await monthEnds(on, student, next, 1);
    expect(await step(next)).toBe('time_taken');
    expect(await release(month)).toBe('slot_released');
    expect(await step(next)).toBe('renewal_opened');
  });

  it('given back with a make-up left, no reader of the slot finds it in use: its first time, its weekly time nor the next month’s', async () => {
    const on = await teacher();
    const student = await person();
    const month = await running(on, student, false);
    const last = await monthEnds(on, student, month, WEEK_MINUTES + 1);
    await sessionEnding(on, student, month, await minutesAgo(-3 * 24 * 60), {
      sequenceNumber: 6,
      status: 'scheduled',
      makeupForSessionId: last,
    });
    const another = async (dayOfWeek: number) =>
      (
        await database.availabilitySlot.create({
          data: {
            teacherUserId: on.teacherId,
            dayOfWeek,
            startTimeLocal: new Date('1970-01-01T09:00:00Z'),
            durationMinutes: 60,
            timezone: CAIRO,
            isActive: true,
          },
          select: { id: true },
        })
      ).id;
    const [weekly, added] = [await another(1), await another(2)];
    await database.enrollmentSlot.create({
      data: { enrollmentId: month, slotId: weekly, dayOfWeek: 1, position: 2 },
    });
    await database.enrollmentTimeRequest.create({
      data: {
        enrollmentId: month,
        kind: 'next_add',
        state: 'accepted',
        sentBy: 'student',
        proposedSlotId: added,
        closedAt: await minutesAgo(WEEK_MINUTES + 60),
      },
    });
    const inUse = () =>
      transactionsOver(database).run(async (tx) => {
        const used: boolean[] = [];
        for (const slotId of [on.slotId, weekly, added]) {
          used.push(
            await slotInUse(tx, slotId, {
              now: () => new Date(),
              bufferWeeks: async () => 0,
              windowDays: async () => 14,
            }),
          );
        }
        return used;
      });
    expect(await inUse()).toEqual([true, true, true]);
    expect(await release(month)).toBe('slot_released');
    expect(await inUse()).toEqual([false, false, false]);
  });

  it('two releases at once write one release and one event', async () => {
    const on = await teacher();
    const student = await person();
    const month = await running(on, student, false);
    await monthEnds(on, student, month, WEEK_MINUTES + 1);
    const outcome = await Promise.all([release(month), release(month)]);
    expect([...outcome].sort()).toEqual(['already_released', 'slot_released']);
    expect(await releaseEvents(month)).toBe(1);
  });

  it('lists the ended months not given back, running or completed, and none released or still running its month', async () => {
    const on = await teacher();
    const ended = async (ago: number) => {
      const student = await person();
      const month = await running(on, student, true);
      await monthEnds(on, student, month, ago);
      return month;
    };
    const waiting = await ended(WEEK_MINUTES + 60);
    const completed = await ended(WEEK_MINUTES + 180);
    await complete(completed);
    const given = await ended(WEEK_MINUTES + 300);
    expect(await release(given)).toBe('slot_released');
    const ahead = await ended(-120);
    const listed: string[] = [];
    let after: string | undefined;
    for (;;) {
      const page = await transactionsOver(database).run((tx) =>
        renewals().releasesDue(tx, after, 200),
      );
      listed.push(...page.due);
      if (page.next === undefined) break;
      after = page.next;
    }
    expect(listed).toEqual(expect.arrayContaining([waiting, completed]));
    for (const month of [given, ahead]) expect(listed).not.toContain(month);
  });
});

/** The teacher's weekly time on `dayOfWeek` 09:00, 60 minutes. */
const weeklyTime = async (on: Teacher, dayOfWeek: number) =>
  (
    await database.availabilitySlot.create({
      data: {
        teacherUserId: on.teacherId,
        dayOfWeek,
        startTimeLocal: new Date('1970-01-01T09:00:00Z'),
        durationMinutes: 60,
        timezone: CAIRO,
        isActive: true,
      },
      select: { id: true },
    })
  ).id;

/** A call's refusal as text, or `answered`. */
const outcomeOf = (call: Promise<unknown>): Promise<string> =>
  call.then(
    () => 'answered',
    (error: unknown) =>
      error instanceof DomainError
        ? [error.code, error.details?.[0]?.code].filter((part) => part !== undefined).join(':')
        : `failed: ${String((error as Error).message).slice(-300)}`,
  );

/** Another student's hold of `slotId` on an ordinary package; `held` keeps it open before commit. */
async function booking(
  on: Teacher,
  slotId: string,
): Promise<(held?: () => Promise<void>) => Promise<string>> {
  const studentId = await person();
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: on.teacherId,
      subjectId: on.subjectId,
      sessionCount: 4,
      sessionDurationMinutes: 60,
      pricePiasters: 40_000n,
      isActive: true,
    },
    select: { id: true },
  });
  return (held) =>
    outcomeOf(
      database.$transaction(
        async (tx: Transaction) => {
          await placeHold(
            tx,
            { userId: studentId, gender: 'female' as RequesterGender },
            { packageId, slotIds: [slotId] },
            {
              terms: {
                now: new Date(),
                ttlMinutes: 10,
                graceMinutes: 5,
                leadHours: 12,
                bufferWeeks: async () => 0,
                windowDays: async () => 14,
              },
              orders: orderStandingsOf,
              notices: { record: async () => undefined },
            },
          );
          await held?.();
        },
        { timeout: 20_000 },
      ),
    );
}

/** Whether another student finds each of `slotIds` in use now. */
const usedNow = (slotIds: readonly string[]) =>
  transactionsOver(database).run(async (tx) => {
    const used: boolean[] = [];
    for (const slotId of slotIds) {
      used.push(
        await slotInUse(tx, slotId, {
          now: () => new Date(),
          bufferWeeks: async () => 0,
          windowDays: async () => 14,
        }),
      );
    }
    return used;
  });

describe('006:T047 the late turn-on against another student’s booking of the time (a race, both orders)', () => {
  /** A completed month, its switch off, that ended a minute less than 7 days ago: its time is free
   * to others from today (the buffer 0), and its renewal may still open. */
  const contended = async () => {
    const on = await teacher();
    const student = await person();
    const month = await running(on, student, false);
    await monthEnds(on, student, month, WEEK_MINUTES - 1);
    await complete(month);
    return { on, student, month, book: await booking(on, on.slotId) };
  };
  const turnOn = (
    on: Teacher,
    enrollmentId: string,
    over: IdempotencyService<Transaction> = idempotency,
  ) =>
    outcomeOf(
      createProgrammeServices({
        idempotency: over,
        settings,
        amounts: programmeOfferAmounts,
        log,
        // The late turn-on reads the payee alone of these, verified here.
        reads: {
          transactions: transactionsOver(database),
          payments: { payee: { unverifiedInLiveMode: async () => false } },
        } as unknown as NonNullable<Parameters<typeof createProgrammeServices>[0]['reads']>,
      }).setRenewal(
        on.teacherId,
        { enrollmentId, on: true, idempotencyKey: `renewal-end-${randomUUID()}` },
        log,
      ),
    );
  const activeHolds = (slotId: string) =>
    database.slotHold.count({ where: { slotId, releasedAt: null } });

  it('the turn-on first: the renewal opens, and the booking then finds the time taken', async () => {
    const { on, student, month, book } = await contended();
    const inside = signal();
    const turning = turnOn(on, month, heldAfterEffect(inside.fire));
    await inside.wait;
    expect(await Promise.all([turning, book()])).toEqual(['answered', `SLOT_TAKEN:${on.slotId}`]);
    expect(await renewalsOf(on, student, month)).toMatchObject([{ status: 'confirmed' }]);
    expect(await activeHolds(on.slotId)).toBe(0);
  }, 30_000);

  it('the booking first: it has the time, and the turn-on is refused time_taken, its switch still off', async () => {
    const { on, student, month, book } = await contended();
    const inside = signal();
    const placing = book(async () => {
      inside.fire();
      await new Promise((resolve) => setTimeout(resolve, HELD_MS));
    });
    await inside.wait;
    expect(await Promise.all([placing, turnOn(on, month)])).toEqual([
      'answered',
      'CONFLICT:time_taken',
    ]);
    expect(await renewalsOf(on, student, month)).toEqual([]);
    expect(await switchOf(month)).toBe(false);
    expect(await activeHolds(on.slotId)).toBe(1);
  }, 30_000);
});

describe('006:T047 beside the ended month: its make-up, its swap and its renewal’s dropped time', () => {
  it('a make-up of the month on its weekly time: booked while the time is free, refused once another student has it', async () => {
    const placed = async (taken: boolean) => {
      const on = await teacher();
      const student = await person();
      const month = await running(on, student, false);
      const last = await monthEnds(on, student, month, WEEK_MINUTES + 1);
      await database.session.update({ where: { id: last }, data: { status: 'teacher_no_show' } });
      const [week] = resolveOccurrences(
        { dayOfWeek: 4, startTimeLocal: '09:00:00', durationMinutes: 45, timezone: CAIRO },
        { fromLocalDate: localDateIn(new Date(addDays(new Date(), 3)), CAIRO), count: 1 },
      );
      const now = new Date();
      expect(await release(month)).toBe('slot_released');
      const book = await booking(on, on.slotId);
      if (taken) expect(await book()).toBe('answered');
      // The teacher's counter on the month's own weekly time.
      const { id: remedyId } = await database.sessionRemedy.create({
        data: {
          sessionId: last,
          kind: 'makeup',
          status: 'counter_proposed',
          proposedDate: dateColumnOf(week!.requestedLocalDate),
          offeredAt: now,
          choiceClosesAt: new Date(addDays(now, 2)),
          snapshotAnswerWindowHours: 72,
          snapshotFirstSessionLeadHours: 24,
          counterSlotId: on.slotId,
          counterDate: dateColumnOf(week!.requestedLocalDate),
          counterStartTimeLocal: new Date('1970-01-01T09:00:00Z'),
          counterTimezone: CAIRO,
          counterProposedAt: now,
        },
        select: { id: true },
      });
      // Pending, it keeps its own hour: no one books over it, the weekly time given back or not.
      if (!taken) expect(await book()).toBe(`SLOT_TAKEN:${on.slotId}`);
      const refusals: unknown[] = [];
      const outcome = await outcomeOf(
        createMakeupBooking({
          transactions: transactionsOver(database),
          enrollments: side(),
          log: {
            info: (fields: Record<string, unknown>) => refusals.push(fields.reason),
            warn: () => undefined,
          } as unknown as Pick<Logger, 'info' | 'warn'>,
        }).book({ remedyId, booking: 'counter', operation: 'sessions.remedy.answerCounter' }),
      );
      const booked = await database.session.count({ where: { makeupForSessionId: last } });
      return { outcome, refusals, booked };
    };
    expect(await placed(false)).toEqual({ outcome: 'answered', refusals: [], booked: 1 });
    expect(await placed(true)).toEqual({
      outcome: 'MAKEUP_REFUSED',
      refusals: ['slot_taken'],
      booked: 0,
    });
  });

  it('a swap of the month’s weekly time after its end moves no make-up; after the release the new time is held for nobody', async () => {
    const requests = createTimeRequests({
      transactions: transactionsOver(database),
      idempotency,
      settings,
      log,
      clock: async () => new Date(),
    });
    const swapped = async (ago: number, released: boolean) => {
      const on = await teacher();
      const student = await person();
      const month = await running(on, student, false);
      const last = await monthEnds(on, student, month, ago);
      const makeup = await sessionEnding(
        on,
        student,
        month,
        new Date(addHours(new Date(), 5 * 24)),
        { sequenceNumber: 6, status: 'scheduled', makeupForSessionId: last },
      );
      const before = await database.session.findUniqueOrThrow({ where: { id: makeup } });
      if (released) expect(await release(month)).toBe('slot_released');
      const tuesday = await weeklyTime(on, 2);
      const live = { afterCommit: () => undefined };
      const { request } = await requests.send(
        student,
        {
          enrollmentId: month,
          replacedSlotId: on.slotId,
          proposedSlotId: tuesday,
          idempotencyKey: `renewal-end-${randomUUID()}`,
        },
        live,
      );
      const asked = await usedNow([on.slotId, tuesday]);
      await requests.accept(
        on.teacherId,
        { requestId: request.id, idempotencyKey: `renewal-end-${randomUUID()}` },
        live,
      );
      expect(await database.session.findUniqueOrThrow({ where: { id: makeup } })).toEqual(before);
      return { asked, accepted: await usedNow([on.slotId, tuesday]) };
    };
    // Ended yesterday, its renewal may still open: the new time is held in the old one's place.
    expect(await swapped(24 * 60, false)).toEqual({ asked: [true, true], accepted: [false, true] });
    expect(await swapped(WEEK_MINUTES + 1, true)).toEqual({
      asked: [false, false],
      accepted: [false, false],
    });
  });

  it('a time its paid renewal dropped is free at the next sweep, the month still confirmed; the kept one is the renewal’s', async () => {
    const on = await teacher();
    const student = await person();
    const dropped = await weeklyTime(on, 1);
    const month = await running(on, student, true);
    await database.enrollmentSlot.createMany({
      data: [
        { enrollmentId: month, slotId: on.slotId, dayOfWeek: 4, position: 1 },
        { enrollmentId: month, slotId: dropped, dayOfWeek: 1, position: 2 },
      ],
    });
    const last = await monthEnds(on, student, month, 1);
    await sessionEnding(on, student, month, await minutesAgo(-3 * 24 * 60), {
      sequenceNumber: 6,
      status: 'scheduled',
      makeupForSessionId: last,
    });
    // The student took Monday out of the next month (§H 59 (1)).
    await database.enrollmentSlot.updateMany({
      where: { enrollmentId: month, slotId: dropped },
      data: { leavesAt: await minutesAgo(1) },
    });
    expect(await step(month)).toBe('renewal_opened');
    const [renewal] = await renewalsOf(on, student, month);
    expect(await release(month)).toBe('renewal_open');
    expect(await usedNow([on.slotId, dropped])).toEqual([true, true]);
    await database.programme.update({
      where: { enrollmentId: renewal?.id ?? '' },
      data: { state: 'active', paymentPlan: 'in_full' },
    });
    expect(await release(month)).toBe('slot_released');
    expect((await database.enrollment.findUniqueOrThrow({ where: { id: month } })).status).toBe(
      'confirmed',
    );
    expect(await usedNow([on.slotId, dropped])).toEqual([true, false]);
  });
});

// The two steps cannot both be due at one instant (the end + 7 days opens, only after it releases), so
// the race is made by the days read: the release reads a setting lowered to 1 while the opening
// still reads 7, as at a change of the setting. The locks then leave one outcome.
describe('006:T047 the renewal against the release of the same month (a race, both orders)', () => {
  const lowered: SettingsReader = {
    read: async (key, schema) =>
      key === 'renewal_late_open_days' ? schema.parse(1) : settings.read(key, schema),
  };
  /** A month that ended a minute less than 7 days ago: its renewal may still open. */
  const contended = async () => {
    const on = await teacher();
    const student = await person();
    const month = await running(on, student, true);
    await monthEnds(on, student, month, WEEK_MINUTES - 1);
    return { on, student, month };
  };

  it('the opening first: the release waits on the accounts, then reads it open and gives nothing back', async () => {
    const { on, student, month } = await contended();
    const inside = signal();
    const opening = step(month, async () => {
      inside.fire();
      await new Promise((resolve) => setTimeout(resolve, HELD_MS));
    });
    await inside.wait;
    const outcome = await Promise.all([opening, release(month, { over: lowered })]);
    expect(outcome).toEqual(['renewal_opened', 'renewal_open']);
    expect(await releasedAtOf(month)).toBeNull();
    expect(await releaseEvents(month)).toBe(0);
    expect(await renewalsOf(on, student, month)).toHaveLength(1);
  }, 30_000);

  it('the release first: the opening then reads it given back and opens none', async () => {
    const { on, student, month } = await contended();
    const inside = signal();
    const releasing = release(month, {
      over: lowered,
      held: async () => {
        inside.fire();
        await new Promise((resolve) => setTimeout(resolve, HELD_MS));
      },
    });
    await inside.wait;
    const outcome = await Promise.all([releasing, step(month)]);
    expect(outcome).toEqual(['slot_released', 'late_open_passed']);
    expect(await renewalsOf(on, student, month)).toEqual([]);
    expect(await releaseEvents(month)).toBe(1);
  }, 30_000);
});
