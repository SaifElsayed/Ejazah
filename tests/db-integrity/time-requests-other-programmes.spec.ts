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

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { confirmEnrollment } from '../../apps/api/src/jobs/confirm-enrollment';
import {
  createRenewals,
  createTimeRequests,
  type TimeRequestServices,
} from '../../apps/api/src/modules/booking/index';
import { createNotificationWriter } from '../../apps/api/src/modules/notifications/index';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader';
import {
  addDays,
  calendarWeeksAfter,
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

const [SUNDAY, TUESDAY, FRIDAY] = [0, 2, 5] as const;
/** Monday 8 February 2027, 10:00 in Cairo. */
const SWAPPING = new Date('2027-02-08T08:00:00.000Z');
/** Thursday 25 February 2027, 10:00 in Cairo: the next month's section is open. */
const RENEWING = new Date('2027-02-25T08:00:00.000Z');
const HELD_MS = 1_500;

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

afterAll(async () => {
  await closeDatabase(database);
});

const { person, paidEvent, casesOf } = confirmationWorld(() => database);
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
      price30Piasters: 20_000n,
      price45Piasters: 25_000n,
      price60Piasters: 30_000n,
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
  for (const [index, lesson] of weekly(time, minutes, from).entries()) {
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
  kind: 'assessment' | 'instalment',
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

/** Month 2 of `enrollmentId` paid and confirmed by the job: its lessons, and the cases it opened. */
async function monthTwoOf(enrollmentId: string) {
  await order(enrollmentId, 'assessment', null, CONFIRMED_AT);
  await order(enrollmentId, 'instalment', 1, CONFIRMED_AT);
  const paymentId = await order(enrollmentId, 'instalment', 2, null);
  await confirmEnrollment({
    database,
    settings: confirmSettings,
    notices: createNotificationWriter({
      database,
      queue: { enqueue: async () => undefined },
      log: { info: () => undefined, warn: () => undefined },
    }),
    clock: () => CONFIRMED_AT,
  }).handle({ paymentId });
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

describe('two acceptances at once in two programmes of one student (a race, kernel.md’s T041 row)', () => {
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
    let inside: () => void = () => undefined;
    const entered = new Promise<void>((resolve) => {
      inside = resolve;
    });
    const winning = causeOf(accept(one.programme, requestsOver(heldAfterEffect(inside))));
    await entered;
    const losing = causeOf(accept(other.programme));
    await new Promise((resolve) => setTimeout(resolve, HELD_MS / 3));
    // The lock the second waits on, by the database: the row locked by the statement it runs.
    const waiting = await database.$queryRaw<{ query: string }[]>`
      SELECT query FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FOR %UPDATE%'`;
    expect(await Promise.all([winning, losing])).toEqual([
      'answered',
      `SLOT_TAKEN:${other.sunday.slotId}`,
    ]);
    expect(waiting.map(({ query }) => /FROM "?(\w+)"?/.exec(query)?.[1])).toEqual(['users']);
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
