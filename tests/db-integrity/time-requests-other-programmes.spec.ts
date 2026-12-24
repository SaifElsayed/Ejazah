// 006:T041 and T042 as amended by the owner's answer 9 of 2026-12-15 (R4 lane B; SRS FR-BOOK-5; U-1;
// FR-774 to FR-786): a time request reads the weekly times of the student's OTHER active programmes,
// as a hold and the offer read them (`offerBusyTimesOf`), in weeks not generated yet too.
//
// - To the end: programme 1, monthly, Sunday 18:00, a 30-minute time stretched to an hour, its month 1
//   over; programme 2 (another teacher) asks for Sunday 18:30. Before the answer it was offered, sent
//   and accepted, and programme 1's month 2, once paid, generated nothing and opened one
//   `slot_unavailable` case. Now: not offered, refused `SLOT_TAKEN` at the send, and month 2 is whole.
// - At the acceptance, where programme 1 came after the proposal; at the next month's options,
//   proposal and acceptance; and where the request moves no session, on its time's next occurrence.
// - Both lessons at full length: the other programme's stretched time, and the request's own.
// - The race: two acceptances at once in two programmes of one student with two teachers. Nothing but
//   the student's `users` row is common to both, the first lock each takes: one waits on it, reads the
//   other's new weekly time and is refused.
// - Beside 006:T047: an ended month's weekly time given back no longer stands in the way, but its
//   make-up still to come does on its own date; and a renewal beside its old month changes its times.
//
// Committed worlds of their own with new accounts, as `time-requests.spec.ts`'. The requests' clock is
// injected, Monday 8 February 2027 for a swap and Thursday 25 February for the next month; the two
// cases beside T047 run near the database's clock, which the release reads.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { confirmEnrollment } from '../../apps/api/src/jobs/confirm-enrollment';
import {
  createProgrammeServices,
  createRenewals,
  createTimeRequests,
  endProgramme,
  placeHold,
  programmeTimesOf,
  type TimeRequestServices,
} from '../../apps/api/src/modules/booking/index';
import { createNotificationWriter } from '../../apps/api/src/modules/notifications/index';
import {
  orderStandingsOf,
  programmeOfferAmountsOf,
} from '../../apps/api/src/modules/payments/index';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader';
import { piasters } from '../../packages/money/src/index.js';
import {
  addDays,
  addHours,
  calendarWeeksAfter,
  dayOfWeekOfDate,
  dateColumnOf,
  type DayOfWeek,
  localDateIn,
  type Occurrence,
  resolveOccurrences,
  timeColumnOf,
} from '../../packages/time/src/index.js';
import {
  CAIRO,
  confirmationWorld,
  LATER,
  NOW as CONFIRMED_AT,
  settings as confirmSettings,
} from './confirmation-world';
import { bindStandInEgpView } from './pricing.fixtures.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindStandInEgpView();

const [SUNDAY, TUESDAY, FRIDAY] = [0, 2, 5] as const;
/** Monday 8 February 2027, 10:00 in Cairo. */
const SWAPPING = new Date('2027-02-08T08:00:00.000Z');
/** Thursday 25 February 2027, 10:00 in Cairo: the next month's section is open. */
const RENEWING = new Date('2027-02-25T08:00:00.000Z');
const HELD_MS = 1_500;
/** The programme open, its assessment 30 minutes at 200 EGP. */
const PROGRAMMES_OPEN = {
  open: true,
  assessmentPrice_piasters: piasters(20_000),
  assessmentDurationMinutes: 30,
} as const;

const VALUES: Record<string, unknown> = {
  time_change_swap_enabled: 1,
  time_change_add_enabled: 1,
  time_change_remove_enabled: 1,
  multiple_weekly_times_enabled: 1,
  offer_stretch_enabled: 1,
  next_month_section_days: 7,
  next_month_cutoff_hours: 48,
  weekly_times_cap_recitation: 7,
  first_session_lead_hours: 12,
  time_request_answer_hours: 48,
  time_swap_start_hours: 24,
  time_request_count: 2,
  time_request_wait_days: 7,
  time_request_grace_minutes: 10,
  slot_release_buffer_weeks: 0,
  enrollment_restore_window_days: 14,
  ban_restore_window_days: 14,
  idempotency_key_ttl_hours: 24,
  renewal_late_open_days: 7,
  renewal_pay_days: 5,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 70,
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  programme_pay_rest_hours: 48,
  assessment_not_held_answer_hours: 24,
  makeup_times_minimum: 0,
};
const settings: SettingsReader = {
  read: async (key, schema) => {
    if (!(key in VALUES)) throw new Error(`other-programmes spec: no value for ${key}`);
    return schema.parse(VALUES[key]);
  },
};

let database: Database;
let idempotency: IdempotencyService<Transaction>;
let now = SWAPPING;
const lines: Record<string, unknown>[] = [];
const users: string[] = [];
const subjects: string[] = [];

const requestsOver = (over: IdempotencyService<Transaction>): TimeRequestServices =>
  createTimeRequests({
    idempotency: over,
    transactions: {
      run: <T>(work: (tx: Transaction) => Promise<T>) => database.$transaction(work),
    },
    settings,
    log: { info: (fields: Readonly<Record<string, unknown>>) => void lines.push({ ...fields }) },
    clock: async () => now,
  });
let requests: TimeRequestServices;

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 8,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  idempotency = new IdempotencyService<Transaction>({
    store: new IdempotencyRepository(database),
    settings,
  });
  requests = requestsOver(idempotency);
});

beforeEach(() => {
  now = SWAPPING;
});

// Nothing of the spec stays: its accounts with all they own, by the owner's connection (the
// application's role deletes neither a payment event nor a session event).
afterAll(async () => {
  await closeDatabase(database);
  if (users.length === 0) return;
  const owner = new pg.Client({
    connectionString: specDatabaseUrl('DATABASE_URL_OWNER'),
    connectionTimeoutMillis: 5_000,
  });
  await owner.connect();
  const enrollments =
    'SELECT id FROM "enrollments" WHERE teacher_user_id = ANY($1) OR student_user_id = ANY($1)';
  const payments = `SELECT id FROM "payments" WHERE enrollment_id IN (${enrollments})`;
  try {
    await owner.query('BEGIN');
    for (const statement of [
      `DELETE FROM "payment_events" WHERE payment_id IN (${payments})`,
      `DELETE FROM "session_events" WHERE enrollment_id IN (${enrollments})`,
      `DELETE FROM "enrollment_events" WHERE enrollment_id IN (${enrollments})`,
      `DELETE FROM "teacher_share_releases" WHERE enrollment_id IN (${enrollments})`,
      `DELETE FROM "disputes" WHERE enrollment_id IN (${enrollments})`,
      `DELETE FROM "programmes" WHERE enrollment_id IN (${enrollments})`,
      `DELETE FROM "sessions" WHERE enrollment_id IN (${enrollments})`,
      `DELETE FROM "payments" WHERE enrollment_id IN (${enrollments})`,
      `DELETE FROM "enrollment_time_requests" WHERE enrollment_id IN (${enrollments})`,
      `DELETE FROM "enrollment_slots" WHERE enrollment_id IN (${enrollments})`,
      'DELETE FROM "notifications" WHERE user_id = ANY($1)',
      'DELETE FROM "assessment_note_edits" WHERE assessment_note_id IN (SELECT id FROM "assessment_notes" WHERE teacher_user_id = ANY($1))',
      'DELETE FROM "assessment_notes" WHERE teacher_user_id = ANY($1)',
      'DELETE FROM "slot_holds" WHERE student_user_id = ANY($1)',
      'DELETE FROM "enrollments" WHERE teacher_user_id = ANY($1)',
      'DELETE FROM "idempotency_keys" WHERE actor_id = ANY($1)',
      'DELETE FROM "availability_slots" WHERE teacher_user_id = ANY($1)',
      'DELETE FROM "packages" WHERE teacher_user_id = ANY($1)',
      'DELETE FROM "teacher_profiles" WHERE user_id = ANY($1)',
    ]) {
      await owner.query(statement, [users]);
    }
    await owner.query('DELETE FROM "subjects" WHERE id = ANY($1)', [subjects]);
    await owner.query('DELETE FROM "users" WHERE id = ANY($1)', [users]);
    await owner.query('COMMIT');
  } finally {
    await owner.end();
  }
});

const { person: anyone, paidEvent, casesOf } = confirmationWorld(() => database);
/** A man's new account, its rows deleted at the end with it. */
async function person(gender: 'male'): Promise<string> {
  const id = await anyone(gender);
  users.push(id);
  return id;
}
const noSignal = { afterCommit: () => undefined };
const KEY = () => `other-programmes-${randomUUID()}`;

interface Teacher {
  readonly teacherId: string;
  readonly subjectId: string;
}

async function teacher(): Promise<Teacher> {
  const teacherId = await person('male');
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
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  subjects.push(subjectId);
  return { teacherId, subjectId };
}

/** A weekly time of the teacher, `minutes` long. */
interface Time {
  readonly slotId: string;
  readonly dayOfWeek: number;
  readonly hhmm: string;
}

async function timeAt(
  on: Teacher,
  dayOfWeek: number,
  hhmm: string,
  durationMinutes = 60,
): Promise<Time> {
  const { id } = await database.availabilitySlot.create({
    data: {
      teacherUserId: on.teacherId,
      dayOfWeek,
      startTimeLocal: timeColumnOf(`${hhmm}:00`),
      durationMinutes,
      timezone: CAIRO,
      isActive: true,
    },
    select: { id: true },
  });
  return { slotId: id, dayOfWeek, hhmm };
}

const weekly = (
  { dayOfWeek, hhmm }: Pick<Time, 'dayOfWeek' | 'hhmm'>,
  durationMinutes: number,
  fromLocalDate: string,
  count = 4,
) =>
  resolveOccurrences(
    {
      dayOfWeek: dayOfWeek as DayOfWeek,
      startTimeLocal: `${hhmm}:00`,
      durationMinutes,
      timezone: CAIRO,
    },
    { fromLocalDate, count },
  );

interface Programme extends Teacher {
  readonly enrollmentId: string;
  readonly studentId: string;
  readonly packageId: string;
}

async function packageOf(on: Teacher, track: 'recitation' | 'ijazah_track'): Promise<string> {
  const { id } = await database.package.create({
    data: {
      teacherUserId: on.teacherId,
      subjectId: on.subjectId,
      track,
      isProgramme: true,
      price30UsdCents: 400n,
      price45UsdCents: 500n,
      price60UsdCents: 600n,
      isActive: true,
    },
    select: { id: true },
  });
  return id;
}

/**
 * An active programme of `studentId` on the one weekly time, lessons of `minutes`, its month 1 four
 * lessons from `from`, each `done` when it ended before the requests' clock.
 */
async function programmeOf(
  on: Teacher,
  studentId: string,
  time: Time,
  over: {
    readonly from: string;
    readonly minutes?: number;
    readonly track?: 'recitation' | 'ijazah_track';
    readonly packageId?: string;
    /** Every lesson of the month held, so a request moves none. */
    readonly held?: boolean;
    /** Its lessons; four when unset. */
    readonly lessons?: number;
  },
): Promise<Programme> {
  const { from, minutes = 60, track = 'ijazah_track', held = false } = over;
  const packageId = over.packageId ?? (await packageOf(on, track));
  const ijazah = track === 'ijazah_track';
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: on.teacherId,
      packageId,
      slotId: time.slotId,
      snapshotPricePiasters: 240_000n,
      // The assessment and three months of four, or one.
      snapshotSessionCount: ijazah ? 13 : 5,
      snapshotDurationMinutes: minutes,
      snapshotSubjectId: on.subjectId,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: track,
      status: 'confirmed',
      confirmedAt: new Date('2026-11-20T07:01:00Z'),
      purchasedAt: new Date('2026-11-20T07:00:00Z'),
      quotedFirstSessionLocalDate: dateColumnOf('2026-11-21'),
    },
    select: { id: true },
  });
  await database.enrollmentSlot.create({
    data: { enrollmentId, slotId: time.slotId, dayOfWeek: time.dayOfWeek, position: 1 },
  });
  await database.programme.create({
    data: {
      enrollmentId,
      state: 'active',
      track,
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: ijazah ? 25 : null,
      offeredAt: new Date('2026-11-22T07:00:00Z'),
      payByAt: new Date('2026-11-24T07:00:00Z'),
      paymentPlan: ijazah ? 'monthly' : 'in_full',
      ...(ijazah ? { monthCount: 3, monthsPaid: 1 } : { renewalEnabled: true }),
    },
  });
  const programme = { ...on, enrollmentId, studentId, packageId };
  for (const [index, lesson] of weekly(time, minutes, from, over.lessons).entries()) {
    await lessonAt(programme, lesson, {
      sequenceNumber: index + 2,
      status: held || new Date(lesson.endsAt) < now ? 'done' : 'scheduled',
    });
  }
  return programme;
}

async function lessonAt(
  programme: Programme,
  lesson: Occurrence,
  over: {
    readonly sequenceNumber: number;
    readonly status: 'done' | 'scheduled';
    readonly makeupForSessionId?: string;
  },
): Promise<string> {
  const { id } = await database.session.create({
    data: {
      enrollmentId: programme.enrollmentId,
      teacherUserId: programme.teacherId,
      studentUserId: programme.studentId,
      programmeMonth: 1,
      ...over,
      scheduledDateLocal: dateColumnOf(lesson.requestedLocalDate),
      scheduledStartTimeLocal: timeColumnOf(lesson.requestedStartTimeLocal),
      timezone: CAIRO,
      scheduledStartAt: new Date(lesson.startsAt),
      scheduledEndAt: new Date(lesson.endsAt),
    },
    select: { id: true },
  });
  return id;
}

/** A paid order of the programme, by SQL (the amount column is named only in payments, R-MONEY-6). */
async function order(
  enrollmentId: string,
  kind: 'assessment' | 'instalment' | 'rest_in_full',
  month: number | null,
  processedAt: Date | null,
): Promise<string> {
  const [row] = await database.$queryRaw<{ id: string }[]>`
    INSERT INTO payments (enrollment_id, gateway, gateway_order_id, gross_piasters, currency,
                          status, expires_at, updated_at, kind, instalment_month, confirmed_at)
    VALUES (${enrollmentId}::uuid, 'fake', ${`probe-order-${randomUUID()}`}, 120000, 'EGP',
            'paid'::payment_status, ${LATER}, now(), ${kind}::order_kind, ${month}::smallint,
            ${processedAt}::timestamptz)
    RETURNING id::text AS id`;
  if (row === undefined) throw new Error('no order written');
  await paidEvent(row.id);
  return row.id;
}

/** The paid order handled by the confirm job at `at`. */
const confirmed = (paymentId: string, at: Date) =>
  confirmEnrollment({
    database,
    settings: confirmSettings,
    notices: createNotificationWriter({
      database,
      queue: { enqueue: async () => undefined },
      log: { info: () => undefined, warn: () => undefined },
    }),
    clock: () => at,
  }).handle({ paymentId });

/** Month 2 of `enrollmentId` paid and confirmed by the job: its lessons, and the cases it opened. */
async function monthTwoOf(enrollmentId: string) {
  await order(enrollmentId, 'assessment', null, CONFIRMED_AT);
  await order(enrollmentId, 'instalment', 1, CONFIRMED_AT);
  await confirmed(await order(enrollmentId, 'instalment', 2, null), CONFIRMED_AT);
  const { monthsPaid } = await database.programme.findUniqueOrThrow({
    where: { enrollmentId },
    select: { monthsPaid: true },
  });
  return {
    monthsPaid,
    lessons: await database.session.count({ where: { enrollmentId, programmeMonth: 2 } }),
    cases: (await casesOf(enrollmentId)).map(({ reason }) => reason),
  };
}

/** The refusal's code and its first detail, or `answered`. */
async function causeOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
    return 'answered';
  } catch (error: unknown) {
    const { code, details } = error as { code?: string; details?: readonly { code: string }[] };
    return `${code ?? String(error)}:${details?.[0]?.code ?? ''}`;
  }
}

/** The swap of `from` for `to`: whether it is offered, and its proposal's answer. */
const offered = async (programme: Programme, from: Time, to: Time) =>
  (
    await requests.options(programme.studentId, {
      enrollmentId: programme.enrollmentId,
      replacedSlotId: from.slotId,
    })
  ).times.some(({ slotId, own }) => slotId === to.slotId && !own);

const send = (programme: Programme, from: Time, to: Time) =>
  requests.send(
    programme.studentId,
    {
      enrollmentId: programme.enrollmentId,
      replacedSlotId: from.slotId,
      proposedSlotId: to.slotId,
      idempotencyKey: KEY(),
    },
    noSignal,
  );

const openIdOf = async ({ enrollmentId }: Programme) =>
  (
    await database.enrollmentTimeRequest.findFirstOrThrow({
      where: { enrollmentId, state: 'open' },
      select: { id: true },
    })
  ).id;

const accept = async (programme: Programme, over: TimeRequestServices = requests) =>
  over.accept(
    programme.teacherId,
    { requestId: await openIdOf(programme), idempotencyKey: KEY() },
    noSignal,
  );

const reasonsOf = ({ enrollmentId }: Programme) =>
  lines.filter((line) => line.enrollmentId === enrollmentId).map(({ reason }) => reason);

const timesOf = async ({ enrollmentId }: Programme) =>
  (
    await database.enrollmentSlot.findMany({
      where: { enrollmentId, replacedAt: null },
      orderBy: { position: 'asc' },
      select: { slotId: true },
    })
  ).map(({ slotId }) => slotId);

/** Programme 1: Sunday 18:00, a 30-minute time of hour-long lessons, month 1 over on 7 February. */
async function sundays(studentId: string, hhmm = '18:00'): Promise<Programme> {
  const on = await teacher();
  return programmeOf(on, studentId, await timeAt(on, SUNDAY, hhmm, 30), { from: '2027-01-17' });
}

/** Programme 2: Tuesday 18:00 from 9 February with another teacher, who also has `to`, a Sunday. */
async function tuesdays(
  studentId: string,
  to: { readonly hhmm: string; readonly minutes?: number },
  over: Partial<Parameters<typeof programmeOf>[3]> = {},
) {
  const on = await teacher();
  const from = await timeAt(on, TUESDAY, '18:00');
  const sunday = await timeAt(on, SUNDAY, to.hhmm, to.minutes);
  const programme = await programmeOf(on, studentId, from, { from: '2027-02-09', ...over });
  return { programme, from, sunday };
}

const nextOffered = async (
  programme: Programme,
  sunday: Time,
  kind: 'next_add' | 'next_swap',
  from: Time,
) =>
  (
    await requests.nextOptions(programme.studentId, {
      enrollmentId: programme.enrollmentId,
      kind,
      ...(kind === 'next_swap' ? { replacedSlotId: from.slotId } : {}),
    })
  ).times.some(({ slotId, own }) => slotId === sunday.slotId && !own);
const sendNext = (programme: Programme, sunday: Time, kind: 'next_add' | 'next_swap', from: Time) =>
  requests.sendNext(
    programme.studentId,
    {
      enrollmentId: programme.enrollmentId,
      kind,
      ...(kind === 'next_swap' ? { replacedSlotId: from.slotId } : {}),
      proposedSlotId: sunday.slotId,
      idempotencyKey: KEY(),
    },
    noSignal,
  );

describe('a swap over the student’s other programme, in weeks not generated yet (the owner’s answer 9)', () => {
  it('is not offered nor sent, and the other programme’s month 2 is generated once paid', async () => {
    const studentId = await person('male');
    const first = await sundays(studentId);
    const { programme, from, sunday } = await tuesdays(studentId, { hhmm: '18:30' });
    const seen = {
      offered: await offered(programme, from, sunday),
      sent: await causeOf(send(programme, from, sunday)),
      // What follows where the proposal passes: the teacher accepts it.
      accepted: await openIdOf(programme).then(
        () => causeOf(accept(programme)),
        () => 'nothing to accept',
      ),
      monthTwo: await monthTwoOf(first.enrollmentId),
    };
    expect(seen).toEqual({
      offered: false,
      sent: `SLOT_TAKEN:${sunday.slotId}`,
      accepted: 'nothing to accept',
      monthTwo: { monthsPaid: 2, lessons: 4, cases: [] },
    });
    expect(reasonsOf(programme)).toEqual(['sessions_overlap']);
    expect(await timesOf(programme)).toEqual([from.slotId]);
  }, 30_000);

  it('is refused at the acceptance where the other programme came after the proposal, writing nothing', async () => {
    const studentId = await person('male');
    const { programme, from, sunday } = await tuesdays(studentId, { hhmm: '18:30' });
    expect(await offered(programme, from, sunday)).toBe(true);
    await send(programme, from, sunday);
    await sundays(studentId);
    expect(await causeOf(accept(programme))).toBe(`SLOT_TAKEN:${sunday.slotId}`);
    expect(await timesOf(programme)).toEqual([from.slotId]);
    expect(reasonsOf(programme)).toEqual(['sent', 'sessions_overlap']);
  });

  it('is refused where it moves no session, on its time’s next occurrence', async () => {
    const studentId = await person('male');
    // January's lessons, every one held: the swap is for the months to come.
    const { programme, from, sunday } = await tuesdays(
      studentId,
      { hhmm: '18:30' },
      { from: '2027-01-12', held: true },
    );
    expect(await offered(programme, from, sunday)).toBe(true);
    await sundays(studentId);
    expect(await offered(programme, from, sunday)).toBe(false);
    expect(await causeOf(send(programme, from, sunday))).toBe(`SLOT_TAKEN:${sunday.slotId}`);
  });

  it('reads its own stretched lesson at full length, and one that only touches passes', async () => {
    // An hour from a 30-minute Sunday 17:30, to 18:30.
    const asked = async (other: string) => {
      const studentId = await person('male');
      await sundays(studentId, other);
      const { programme, from, sunday } = await tuesdays(studentId, { hhmm: '17:30', minutes: 30 });
      return [
        await offered(programme, from, sunday),
        (await causeOf(send(programme, from, sunday))).split(':')[0],
      ];
    };
    expect(await asked('18:00')).toEqual([false, 'SLOT_TAKEN']);
    expect(await asked('18:30')).toEqual([true, 'answered']);
  });
});

describe('the request’s own enrollment (the owner’s answer 9)', () => {
  /** Hour-long lessons on a 30-minute Sunday 18:00, and the 18:30 they reach over. */
  async function besideItself(over: Parameters<typeof programmeOf>[3]) {
    const studentId = await person('male');
    const on = await teacher();
    const from = await timeAt(on, SUNDAY, '18:00', 30);
    const beside = await timeAt(on, SUNDAY, '18:30', 30);
    return { programme: await programmeOf(on, studentId, from, over), from, beside };
  }

  it.each([
    ['moves its sessions', { from: '2027-02-14' }],
    ['moves none', { from: '2027-01-10', held: true }],
  ])('a swap that %s is never refused over the time it gives up', async (_name, over) => {
    const { programme, from, beside } = await besideItself(over);
    expect(await offered(programme, from, beside)).toBe(true);
    await send(programme, from, beside);
    expect(await causeOf(accept(programme))).toBe('answered');
    expect(await timesOf(programme)).toEqual([beside.slotId]);
  });

  it('a next month’s swap is never refused over the time it gives up', async () => {
    now = RENEWING;
    const { programme, from, beside } = await besideItself({
      from: '2027-02-07',
      track: 'recitation',
    });
    expect(await nextOffered(programme, beside, 'next_swap', from)).toBe(true);
    await sendNext(programme, beside, 'next_swap', from);
    expect(await causeOf(accept(programme))).toBe('answered');
  });
});

describe('a next-month time over the student’s other programme (the owner’s answer 9)', () => {
  it.each(['next_add', 'next_swap'] as const)(
    'a %s is not offered, not sent, and refused at the acceptance where the other came after',
    async (kind) => {
      now = RENEWING;
      const studentId = await person('male');
      const { programme, from, sunday } = await tuesdays(
        studentId,
        { hhmm: '18:30' },
        { track: 'recitation' },
      );
      expect(await nextOffered(programme, sunday, kind, from)).toBe(true);
      await sendNext(programme, sunday, kind, from);
      await sundays(studentId);
      expect({
        accepted: await causeOf(accept(programme)),
        state: (
          await database.enrollmentTimeRequest.findFirstOrThrow({
            where: { enrollmentId: programme.enrollmentId },
            select: { state: true },
          })
        ).state,
      }).toEqual({ accepted: `SLOT_TAKEN:${sunday.slotId}`, state: 'open' });
      await requests.withdraw(
        studentId,
        { requestId: await openIdOf(programme), idempotencyKey: KEY() },
        noSignal,
      );
      expect(await nextOffered(programme, sunday, kind, from)).toBe(false);
      expect(await causeOf(sendNext(programme, sunday, kind, from))).toBe(
        `SLOT_TAKEN:${sunday.slotId}`,
      );
    },
  );
});

/** The service whose keyed effect calls `during` and stays open `HELD_MS` before its commit. */
const heldAfterEffect = (during: () => void): IdempotencyService<Transaction> =>
  new Proxy(idempotency, {
    get: (target, member) => {
      if (member !== 'run') return Reflect.get(target, member);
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

/** The tables whose row a `FOR UPDATE` statement waits for now, by the database. */
const waitedOn = async () =>
  (
    await database.$queryRaw<{ query: string }[]>`
      SELECT query FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FOR %UPDATE%'`
  ).map(({ query }) => /FROM "?(\w+)"?/.exec(query)?.[1]);

/** `first` accepted and held open before its commit while `second` is accepted: both answers. */
async function acceptedAtOnce(first: Programme, second: Programme) {
  let inside: () => void = () => undefined;
  const entered = new Promise<void>((resolve) => {
    inside = resolve;
  });
  const winning = causeOf(accept(first, requestsOver(heldAfterEffect(inside))));
  await entered;
  const losing = causeOf(accept(second));
  await new Promise((resolve) => setTimeout(resolve, HELD_MS / 3));
  const waited = await waitedOn();
  return { answers: await Promise.all([winning, losing]), waited };
}

describe('two acceptances at once in two programmes of one student (a race, kernel.md’s T041 row)', () => {
  it('exactly one wins: the second waits on the student’s account, then reads the first’s new time', async () => {
    const studentId = await person('male');
    const held = { from: '2027-01-12', held: true };
    const one = await tuesdays(studentId, { hhmm: '18:00' }, held);
    // Its Tuesday is another hour, so the two programmes stand side by side.
    const on = await teacher();
    const from = await timeAt(on, TUESDAY, '20:00');
    const sunday = await timeAt(on, SUNDAY, '18:30');
    const other = { programme: await programmeOf(on, studentId, from, held), from, sunday };
    await send(one.programme, one.from, one.sunday);
    await send(other.programme, other.from, other.sunday);
    // The lock the second waits on, by the database: the row locked by the statement it runs.
    expect(await acceptedAtOnce(one.programme, other.programme)).toEqual({
      answers: ['answered', `SLOT_TAKEN:${other.sunday.slotId}`],
      waited: ['users'],
    });
    expect([await timesOf(one.programme), await timesOf(other.programme)]).toEqual([
      [one.sunday.slotId],
      [other.from.slotId],
    ]);
  }, 30_000);
});

describe('beside an ended month (006:T047)', () => {
  /** A recitation month on Sunday 17:00 whose last lesson ended more than a week ago. */
  async function endedMonth(studentId: string, makeup: (programme: Programme) => Occurrence) {
    const on = await teacher();
    const time = await timeAt(on, SUNDAY, '17:00', 30);
    const programme = await programmeOf(on, studentId, time, {
      from: localDateIn(new Date(addDays(now, -42)), CAIRO),
      minutes: 30,
      track: 'recitation',
    });
    const { id } = await database.session.findFirstOrThrow({
      where: { enrollmentId: programme.enrollmentId },
      orderBy: { sequenceNumber: 'desc' },
      select: { id: true },
    });
    await lessonAt(programme, makeup(programme), {
      sequenceNumber: 6,
      status: 'scheduled',
      makeupForSessionId: id,
    });
    const release = () =>
      database.$transaction((tx: Transaction) =>
        createRenewals({ settings }).releaseEndedMonth(tx, programme.enrollmentId),
      );
    return { programme, release };
  }

  it('its time given back, another programme moves to that hour, unless its make-up meets a moved lesson', async () => {
    now = new Date();
    const firstTuesday = weekly(
      { dayOfWeek: TUESDAY, hhmm: '18:00' },
      60,
      localDateIn(new Date(addDays(now, 3)), CAIRO),
      1,
    )[0]!.requestedLocalDate;
    /** The second of the lessons the swap moves: the Sunday of the month's second week. */
    const [moved] = weekly(
      { dayOfWeek: SUNDAY, hhmm: '17:00' },
      30,
      calendarWeeksAfter(firstTuesday, 1),
      1,
    );
    const [friday] = weekly({ dayOfWeek: FRIDAY, hhmm: '10:00' }, 30, firstTuesday, 1);
    const asked = async (makeup: Occurrence) => {
      const studentId = await person('male');
      const old = await endedMonth(studentId, () => makeup);
      const { programme, from, sunday } = await tuesdays(
        studentId,
        { hhmm: '17:00' },
        { from: firstTuesday },
      );
      const before = await offered(programme, from, sunday);
      expect(await old.release()).toBe('slot_released');
      const after = await offered(programme, from, sunday);
      const sent = (await causeOf(send(programme, from, sunday))).split(':')[0];
      return {
        before,
        after,
        sent,
        accepted: sent === 'answered' ? await causeOf(accept(programme)) : null,
      };
    };
    expect(await asked(friday!)).toEqual({
      before: false,
      after: true,
      sent: 'answered',
      accepted: 'answered',
    });
    expect(await asked(moved!)).toEqual({
      before: false,
      after: false,
      sent: 'SLOT_TAKEN',
      accepted: null,
    });
  }, 30_000);

  it('a renewal beside its old month, not given back, still changes its own time', async () => {
    now = new Date();
    const studentId = await person('male');
    const on = await teacher();
    const sunday = await timeAt(on, SUNDAY, '17:00', 30);
    const beside = await timeAt(on, SUNDAY, '17:30', 30);
    const monday = await timeAt(on, 1, '17:00', 30);
    const old = await programmeOf(on, studentId, sunday, {
      from: localDateIn(new Date(addDays(now, -28)), CAIRO),
      minutes: 30,
      track: 'recitation',
    });
    const { id } = await database.session.findFirstOrThrow({
      where: { enrollmentId: old.enrollmentId },
      orderBy: { sequenceNumber: 'desc' },
      select: { id: true },
    });
    const soon = localDateIn(new Date(addDays(now, 2)), CAIRO);
    const [friday] = weekly({ dayOfWeek: FRIDAY, hhmm: '10:00' }, 30, soon, 1);
    await lessonAt(old, friday!, {
      sequenceNumber: 6,
      status: 'scheduled',
      makeupForSessionId: id,
    });
    const renewal = await programmeOf(on, studentId, sunday, {
      from: soon,
      minutes: 30,
      track: 'recitation',
      packageId: old.packageId,
    });
    expect(await offered(renewal, sunday, beside)).toBe(true);
    expect(await offered(renewal, sunday, monday)).toBe(true);
    await send(renewal, sunday, beside);
    expect(await causeOf(accept(renewal))).toBe('answered');
    expect(await timesOf(renewal)).toEqual([beside.slotId]);
  }, 30_000);
});

// The owner's word of 2026-12-15 on lane B's finding: an accepted next-month time is its programme's
// from its acceptance until the renewal takes it over, so the student's other programmes see it.
describe('a next-month time already accepted, over the student’s other programmes', () => {
  /** Two recitation programmes of one student: Sunday 18:00 (30 minutes, stretched) and 18:30. */
  async function twoRenewing() {
    now = RENEWING;
    const studentId = await person('male');
    const one = await tuesdays(studentId, { hhmm: '18:00', minutes: 30 }, { track: 'recitation' });
    const on = await teacher();
    const from = await timeAt(on, TUESDAY, '20:00');
    const sunday = await timeAt(on, SUNDAY, '18:30');
    const other = {
      programme: await programmeOf(on, studentId, from, {
        from: '2027-02-09',
        track: 'recitation',
      }),
      from,
      sunday,
    };
    return { studentId, one, other };
  }
  type Side = Awaited<ReturnType<typeof twoRenewing>>['one'];
  const add = ({ programme, from, sunday }: Side) => sendNext(programme, sunday, 'next_add', from);

  it.each([
    ['the stretched 18:00 first', (world: { one: Side; other: Side }) => [world.one, world.other]],
    ['18:30 first', (world: { one: Side; other: Side }) => [world.other, world.one]],
  ] as const)('is not offered, sent nor accepted again, %s', async (_name, pick) => {
    const [first, second] = pick(await twoRenewing()) as [Side, Side];
    await add(first);
    await add(second);
    expect(await causeOf(accept(first.programme))).toBe('answered');
    expect(await causeOf(accept(second.programme))).toBe(`SLOT_TAKEN:${second.sunday.slotId}`);
    await requests.withdraw(
      second.programme.studentId,
      { requestId: await openIdOf(second.programme), idempotencyKey: KEY() },
      noSignal,
    );
    expect(await nextOffered(second.programme, second.sunday, 'next_add', second.from)).toBe(false);
    expect(await causeOf(add(second))).toBe(`SLOT_TAKEN:${second.sunday.slotId}`);
  });

  it('two accepted at once: exactly one wins, the second waiting on the student’s account', async () => {
    const { one, other } = await twoRenewing();
    await add(one);
    await add(other);
    expect(await acceptedAtOnce(one.programme, other.programme)).toEqual({
      answers: ['answered', `SLOT_TAKEN:${other.sunday.slotId}`],
      waited: ['users'],
    });
  }, 30_000);

  it('its own enrollment’s next change is not refused over it', async () => {
    const { one } = await twoRenewing();
    const monday = await timeAt(one.programme, 1, '18:30');
    await add(one);
    await accept(one.programme);
    expect(await nextOffered(one.programme, monday, 'next_add', one.from)).toBe(true);
    await sendNext(one.programme, monday, 'next_add', one.from);
    expect(await causeOf(accept(one.programme))).toBe('answered');
  });

  it('a new programme is not booked over it, its first session before the month changes too', async () => {
    const { studentId, one } = await twoRenewing();
    const third = await teacher();
    const sunday = await timeAt(third, SUNDAY, '18:30', 30);
    const packageId = await packageOf(third, 'recitation');
    // From Thursday 25 February the first Sunday is the 28th; the month ends on Tuesday 2 March.
    const held = () =>
      causeOf(
        database.$transaction(async (tx: Transaction) => {
          await placeHold(
            tx,
            { userId: studentId, gender: 'male' as RequesterGender },
            { packageId, slotIds: [sunday.slotId] },
            {
              terms: {
                now,
                leadHours: 12,
                bufferWeeks: async () => 0,
                windowDays: async () => 14,
                ttlMinutes: 10,
                graceMinutes: 5,
                programme: async () => PROGRAMMES_OPEN,
              },
              orders: orderStandingsOf,
              notices: { record: async () => undefined },
            },
          );
          throw new Error('placed');
        }),
      );
    expect(await held()).toBe('Error: placed:');
    await add(one);
    await accept(one.programme);
    expect(await held()).toBe(`SLOT_TAKEN:${sunday.slotId}`);
  });

  it('a swap replaces a time: the old one is held until the month ends and free from then', async () => {
    const { studentId, one } = await twoRenewing();
    const { programme, from, sunday } = one;
    // Another programme that would move to Tuesday 18:00, on 2 March or only from the 9th.
    const asking = async (lessonsFrom: string, hhmm: string) => {
      const on = await teacher();
      const own = await timeAt(on, FRIDAY, hhmm);
      const tuesday = await timeAt(on, TUESDAY, '18:30', 30);
      return {
        programme: await programmeOf(on, studentId, own, { from: lessonsFrom, minutes: 30 }),
        own,
        tuesday,
      };
    };
    const before = await asking('2027-02-26', '16:00');
    const after = await asking('2027-03-12', '17:00');
    const seen = async () => [
      await offered(before.programme, before.own, before.tuesday),
      await offered(after.programme, after.own, after.tuesday),
    ];
    expect(await seen()).toEqual([false, false]);
    await sendNext(programme, sunday, 'next_swap', from);
    await accept(programme);
    expect(await seen()).toEqual([false, true]);
    // Taken since, the old time cannot come back: the return reads the other programme.
    await send(after.programme, after.own, after.tuesday);
    expect(await causeOf(accept(after.programme))).toBe('answered');
    const { id: returnsRequestId } = await database.enrollmentTimeRequest.findFirstOrThrow({
      where: { enrollmentId: programme.enrollmentId, kind: 'next_swap' },
      select: { id: true },
    });
    expect(
      await causeOf(
        requests.sendNext(
          studentId,
          {
            enrollmentId: programme.enrollmentId,
            kind: 'next_return',
            returnsRequestId,
            proposedSlotId: from.slotId,
            idempotencyKey: KEY(),
          },
          noSignal,
        ),
      ),
    ).toBe(`SLOT_TAKEN:${from.slotId}`);
  });

  it('the student takes it out: it holds nothing', async () => {
    const { studentId, one, other } = await twoRenewing();
    await add(one);
    await accept(one.programme);
    expect(await nextOffered(other.programme, other.sunday, 'next_add', other.from)).toBe(false);
    await requests.nextLeaving(studentId, {
      enrollmentId: one.programme.enrollmentId,
      leavingSlotIds: [one.sunday.slotId],
      idempotencyKey: KEY(),
    });
    expect(await nextOffered(other.programme, other.sunday, 'next_add', other.from)).toBe(true);
  });
});

describe('an accepted next-month time once its month has ended (006:T042, 006:T047)', () => {
  const localIn = (days: number) => localDateIn(new Date(addDays(new Date(), days)), CAIRO);
  /** The day of the week `days` from today in Cairo. */
  const dayIn = (days: number) => dayOfWeekOfDate(localIn(days));

  /**
   * A recitation month whose last lesson was `daysAgo` days ago, a make-up still to come, and an
   * added next-month time, tomorrow's weekday at `hhmm`, asked for before its cut-off.
   */
  async function ended(studentId: string, daysAgo: number, hhmm: string, minutes: number) {
    const on = await teacher();
    const from = await timeAt(on, dayIn(-daysAgo), '18:00');
    const next = await timeAt(on, dayIn(1), hhmm, minutes);
    now = new Date();
    const programme = await programmeOf(on, studentId, from, {
      from: localIn(-daysAgo - 21),
      track: 'recitation',
    });
    const last = await database.session.findFirstOrThrow({
      where: { enrollmentId: programme.enrollmentId },
      orderBy: { sequenceNumber: 'desc' },
      select: { id: true, scheduledEndAt: true },
    });
    const [makeup] = weekly({ dayOfWeek: dayIn(2), hhmm: '08:00' }, 60, localIn(2), 1);
    const withMakeup = () =>
      lessonAt(programme, makeup!, {
        sequenceNumber: 6,
        status: 'scheduled',
        makeupForSessionId: last.id,
      });
    return { programme, from, next, endsAt: last.scheduledEndAt, withMakeup };
  }
  type Ended = Awaited<ReturnType<typeof ended>>;

  /** Sent and accepted `daysBefore` days before the month's end. */
  async function accepted({ programme, next, from }: Ended, at: Date): Promise<string> {
    now = at;
    const sent = await causeOf(sendNext(programme, next, 'next_add', from));
    const answer = sent === 'answered' ? await causeOf(accept(programme)) : sent;
    now = new Date();
    return answer.split(':')[0]!;
  }

  const renewals = () =>
    createRenewals({ settings, payee: { unverifiedInLiveMode: async () => false } });

  /** The sweep's step: the renewal opened; its enrollment. */
  async function renewed({ programme }: Ended): Promise<string> {
    const outcome = await database.$transaction((tx: Transaction) =>
      renewals().openAtEnd(tx, programme.enrollmentId),
    );
    expect(outcome).toBe('renewal_opened');
    return (
      await database.enrollment.findFirstOrThrow({
        where: { packageId: programme.packageId, id: { not: programme.enrollmentId } },
        select: { id: true },
      })
    ).id;
  }

  /** The renewal paid in full: its lessons and cases. */
  async function paid(renewalId: string) {
    await confirmed(await order(renewalId, 'rest_in_full', null, null), new Date());
    return {
      lessons: await database.session.count({ where: { enrollmentId: renewalId } }),
      cases: (await casesOf(renewalId)).map(({ reason }) => reason),
    };
  }

  /** The student's busy weekly times the week after next at the added hour, by their starts. */
  const heldAt = async (studentId: string, hhmm: string) => {
    const [at] = weekly({ dayOfWeek: dayIn(1), hhmm }, 60, localIn(8), 1);
    const window = { from: new Date(at!.startsAt), to: new Date(at!.endsAt) };
    return database.$transaction(
      async (tx: Transaction) => (await programmeTimesOf(tx, [studentId], window)).length,
    );
  };

  it.each([
    ['the stretched 18:00 first', 0],
    ['18:30 first', 1],
  ])(
    'to the end, %s: both second months paid, each has its lessons and no case opens',
    async (_name, lead) => {
      const studentId = await person('male');
      const worlds = [
        await ended(studentId, 2, '18:00', 30),
        await ended(studentId, 3, '18:30', 60),
      ] as const;
      const at = new Date(addHours(worlds[1].endsAt, -60));
      const first = worlds[lead as 0 | 1];
      const second = worlds[lead === 0 ? 1 : 0];
      const answers = [await accepted(first, at), await accepted(second, at)];
      const months = [await paid(await renewed(first)), await paid(await renewed(second))];
      // Four lessons a weekly time: the second programme renews on its own time alone.
      expect({ answers, months }).toEqual({
        answers: ['answered', 'SLOT_TAKEN'],
        months: [
          { lessons: 8, cases: [] },
          { lessons: 4, cases: [] },
        ],
      });
    },
    30_000,
  );

  it('an offer is refused over it, by a swap to its hour or a stretch into it', async () => {
    const services = createProgrammeServices({
      idempotency,
      settings,
      amounts: programmeOfferAmountsOf,
      log: { info: () => undefined },
    });
    const offers = async (studentId: string) => {
      const on = await teacher();
      const own = await timeAt(on, dayIn(1), '17:30', 30);
      const elsewhere = await timeAt(on, dayIn(4), '17:30', 30);
      const same = await timeAt(on, dayIn(1), '18:30', 30);
      const packageId = await packageOf(on, 'ijazah_track');
      // The assessment ended `hoursAgo`, within the day its offer is due in.
      const asked = async (held: Time, hoursAgo: number, over: object) => {
        const { enrollmentId } = await programmeOf(on, studentId, held, {
          from: localIn(-40),
          minutes: 30,
          packageId,
          lessons: 1,
        });
        await database.enrollment.update({
          where: { id: enrollmentId },
          data: { snapshotSessionCount: 1 },
        });
        await database.session.updateMany({
          where: { enrollmentId },
          data: {
            sequenceNumber: 1,
            programmeMonth: null,
            scheduledStartAt: new Date(addHours(new Date(), -hoursAgo - 1)),
            scheduledEndAt: new Date(addHours(new Date(), -hoursAgo)),
          },
        });
        await database.programme.update({
          where: { enrollmentId },
          data: {
            state: 'awaiting_offer',
            offeredAt: null,
            payByAt: null,
            paymentPlan: null,
            monthCount: null,
            monthsPaid: 0,
          },
        });
        const answer = await causeOf(
          services.offer(
            on.teacherId,
            {
              enrollmentId,
              assessmentNotes: 'يحفظ جزء عم',
              sessionCount: 40,
              durationMinutes: 30,
              idempotencyKey: KEY(),
              ...over,
            },
            noSignal,
          ),
        );
        // The next question's programme stands alone.
        await database.enrollment.update({
          where: { id: enrollmentId },
          data: { deletedAt: new Date() },
        });
        return answer;
      };
      return {
        stretch: (await asked(own, 2, { durationMinutes: 60 })).split(':')[0],
        swap: await asked(elsewhere, 4, {
          swappedTimes: [{ fromSlotId: elsewhere.slotId, toSlotId: same.slotId }],
        }),
        to: `SLOT_TAKEN:${same.slotId}`,
      };
    };
    expect(await offers(await person('male'))).toMatchObject({
      stretch: 'answered',
      swap: 'answered',
    });
    const studentId = await person('male');
    const month = await ended(studentId, 2, '18:00', 30);
    expect(await accepted(month, new Date(addHours(month.endsAt, -60)))).toBe('answered');
    const refused = await offers(studentId);
    expect(refused).toMatchObject({ stretch: 'CONFLICT', swap: refused.to });
  }, 30_000);

  /** The month with its added time accepted and a make-up still to come, so it runs on. */
  async function runningOn() {
    const studentId = await person('male');
    const month = await ended(studentId, 2, '18:00', 30);
    await month.withMakeup();
    expect(await heldAt(studentId, '18:00')).toBe(0);
    expect(await accepted(month, new Date(addHours(month.endsAt, -60)))).toBe('answered');
    expect(await heldAt(studentId, '18:00')).toBe(1);
    return { studentId, month };
  }

  it('its renewal opens: held once, by the renewal; unpaid and lapsed, it holds nothing', async () => {
    const { studentId, month } = await runningOn();
    const renewalId = await renewed(month);
    expect(await heldAt(studentId, '18:00')).toBe(1);
    const lapsed = await database.$transaction((tx: Transaction) =>
      endProgramme(tx, renewalId, 'offer_lapsed', {
        deleteProgrammeCard: async () => undefined,
        log: { info: () => undefined },
      }),
    );
    expect(lapsed).toBe(true);
    expect(await heldAt(studentId, '18:00')).toBe(0);
  });

  it('its renewal is paid: held once, and free when the renewal moves away from it', async () => {
    const { studentId, month } = await runningOn();
    const renewalId = await renewed(month);
    expect(await paid(renewalId)).toEqual({ lessons: 8, cases: [] });
    expect(await heldAt(studentId, '18:00')).toBe(1);
    const elsewhere = await timeAt(month.programme, dayIn(4), '12:00');
    const renewal = { ...month.programme, enrollmentId: renewalId };
    await send(renewal, month.next, elsewhere);
    expect(await causeOf(accept(renewal))).toBe('answered');
    expect(await heldAt(studentId, '18:00')).toBe(0);
  });

  it('the month is released: neither its time nor the accepted one is held', async () => {
    const studentId = await person('male');
    const month = await ended(studentId, 16, '18:00', 30);
    await month.withMakeup();
    expect(await accepted(month, new Date(addHours(month.endsAt, -60)))).toBe('answered');
    expect(await heldAt(studentId, '18:00')).toBe(1);
    const released = await database.$transaction((tx: Transaction) =>
      renewals().releaseEndedMonth(tx, month.programme.enrollmentId),
    );
    expect(released).toBe('slot_released');
    expect(await heldAt(studentId, '18:00')).toBe(0);
  });
});
