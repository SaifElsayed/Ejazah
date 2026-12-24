// 006:T041 of specs/006-programme/tasks.md (B-MW lane e1; SRS DEC-123, DEC-125; FR-774 to FR-786;
// owner-decisions §C1 13; kernel.md's T041 row; the reviewer's addition of 2026-12-03, the parties'
// overlap check): the mid-subscription swap over the real tables.
//
// - The accept moves the month's sessions on the replaced time to the proposed one (the month-block
//   rule), replaces the weekly time (`replaced_at`), adds the new one at its position and moves the
//   booking's first time; nothing stays on the old time, so another enrollment finds it free.
// - A session kept by an open matter (a pending cancellation) keeps the old time held until it
//   ends (`held_until_at`); another enrollment finds the time taken meanwhile.
// - The parties' overlap check (`session-overlap.service.ts`, the booking's): the student's session
//   with another teacher, or the teacher's with another student, at a new time refuses the send
//   `SLOT_TAKEN` with the proposed slot, one `sessions_overlap` line, and writes nothing.
// - The races: two sends at once leave one open request, the other refused `time_request_open`; a
//   double tap of one key writes one request; an accept and a withdrawal at once leave one outcome,
//   the sessions moved only on the accept; and an accept waits on a session's row lock and plans
//   again under it.
// - The administrator's return gives a counted request back to its sender's count.
// - Q-e1-2 (owner-decisions §H 59 group 3, §H 61): a remedy on the session kept on the replaced time,
//   its proposal on that weekday, is read at the held time; each close carries its `close_cause`
//   (rule 103, T042's column).
//
// - 006:T048 (R4; SRS DEC-139; the owner's answers of 2026-12-15): a proposed time shorter than the
//   sessions stretches over the minutes after it, held from the proposal, freed by the refusal, checked
//   again at the acceptance; the switch off stops a new one and leaves an open one acceptable. Red
//   against the code before it, which read no length.
//
// Committed worlds of their own, each with new accounts, so no case reads another's rows. The
// requests' clock is injected (Monday 8 February 2027, 08:00 UTC) so the month's dates are fixed; the
// occupancy's held time is read against the database's clock, before it.
//
// Observed red: every case against T041's stub service (each method throwing); the two-sends race
// under M-DB1 (the parties', the programme's and the enrollment's locks removed from the send); the
// two send cases under M-DB2 (the parties' check removed), the accept case staying green there by
// the database's exclusions, mapped to SLOT_TAKEN; all three under M-DB5 (the check and that
// mapping removed); the held case under M-DB3 (`heldUntilAt` dropped); and the session-lock case
// under M-DB4 (the sessions' lock removed from the accept). The remedy case against the code before
// Q-e1-2 (it threw «a date on no weekly time») and under M-H1 (the held fallback removed from
// `weeklyTimeOn`), M-H2 (booking's `heldSlotIds` left unset) and M-H3 (reservations not passing the
// held times); the close causes under M-H4 (`closeCause` dropped from the close). Each restored and
// `cmp`-checked.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  bookingSlotsStore,
  createCatalogUse,
  createEnrollmentSide,
  createTimeRequestAdmin,
  createTimeRequests,
  type TimeRequestAdmin,
  type TimeRequestServices,
  type TimeRequestSweep,
} from '../../apps/api/src/modules/booking/index';
import { reservedTimesOf } from '../../apps/api/src/modules/sessions/index';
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
  dateColumnOf,
  type DayOfWeek,
  resolveOccurrences,
  timeColumnOf,
} from '../../packages/time/src/index.js';
import { CAIRO, confirmationWorld } from './confirmation-world';
import { bindStandInEgpView } from './pricing.fixtures.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindStandInEgpView();

let database: Database;
let requests: TimeRequestServices & TimeRequestSweep;
let admin: TimeRequestAdmin;
let idempotency: IdempotencyService<Transaction>;
const lines: Record<string, unknown>[] = [];

// Monday 8 February 2027, 10:00 in Cairo.
const NOW = new Date('2027-02-08T08:00:00.000Z');

const VALUES: Record<string, unknown> = {
  time_change_swap_enabled: 1,
  offer_stretch_enabled: 1,
  time_request_answer_hours: 48,
  time_swap_start_hours: 24,
  time_request_count: 2,
  time_request_wait_days: 7,
  time_request_grace_minutes: 10,
  slot_release_buffer_weeks: 0,
  idempotency_key_ttl_hours: 24,
};
const settings: SettingsReader = {
  read: async (key, schema) => {
    if (!(key in VALUES)) throw new Error(`time-requests spec: no value for ${key}`);
    return schema.parse(VALUES[key]);
  },
};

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
  const common = {
    transactions: {
      run: <T>(work: (tx: Transaction) => Promise<T>) => database.$transaction(work),
    },
    settings,
    log: { info: (fields: Readonly<Record<string, unknown>>) => void lines.push({ ...fields }) },
    clock: async () => NOW,
  };
  requests = createTimeRequests({ ...common, idempotency });
  admin = createTimeRequestAdmin({ ...common, idempotency });
});

afterAll(async () => {
  await closeDatabase(database);
});

const { person } = confirmationWorld(() => database);
const noSignal = { afterCommit: () => undefined };

const timeOf = (hhmm: string) => timeColumnOf(`${hhmm}:00`);
const dateOf = (localDate: string) => dateColumnOf(localDate);

async function slotOf(
  teacherId: string,
  dayOfWeek: number,
  hhmm: string,
  isActive = true,
  durationMinutes = 60,
) {
  const { id } = await database.availabilitySlot.create({
    data: {
      teacherUserId: teacherId,
      dayOfWeek,
      startTimeLocal: timeOf(hhmm),
      durationMinutes,
      timezone: CAIRO,
      isActive,
    },
    select: { id: true },
  });
  return id;
}

async function teacher() {
  const teacherId = await person('male');
  await database.teacherProfile.create({
    data: {
      chosenTracks: ['recitation', 'ijazah_track'],
      userId: teacherId,
      bio: 'Probe',
      qualificationSummary: 'Probe',
      verificationStatus: 'approved',
      payoutVerifiedAt: new Date('2026-10-01T00:00:00Z'),
    },
  });
  return teacherId;
}

async function subject() {
  const { id } = await database.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  return id;
}

/** One session row of `enrollmentId` at `occurrence`, scheduled. */
async function sessionAt(
  ids: { enrollmentId: string; teacherId: string; studentId: string },
  occurrence: {
    requestedLocalDate: string;
    requestedStartTimeLocal: string;
    startsAt: string;
    endsAt: string;
  },
  sequenceNumber: number,
  programmeMonth: number | null,
) {
  const { id } = await database.session.create({
    data: {
      enrollmentId: ids.enrollmentId,
      teacherUserId: ids.teacherId,
      studentUserId: ids.studentId,
      sequenceNumber,
      programmeMonth,
      scheduledDateLocal: dateOf(occurrence.requestedLocalDate),
      scheduledStartTimeLocal: timeOf(occurrence.requestedStartTimeLocal.slice(0, 5)),
      timezone: CAIRO,
      scheduledStartAt: new Date(occurrence.startsAt),
      scheduledEndAt: new Date(occurrence.endsAt),
      status: 'scheduled',
    },
    select: { id: true },
  });
  return id;
}

const weekly = (dayOfWeek: number, hhmm: string, fromLocalDate: string, count: number) =>
  resolveOccurrences(
    {
      dayOfWeek: dayOfWeek as DayOfWeek,
      startTimeLocal: `${hhmm}:00`,
      durationMinutes: 60,
      timezone: CAIRO,
    },
    { fromLocalDate, count },
  );

/**
 * A programme in its first month: a male teacher with Saturday, Tuesday and Thursday 18:00 in Cairo,
 * 60 minutes; the enrollment confirmed on Tuesday (its `slot_id`) with Saturday as its second weekly
 * time; the programme active; month 1's eight sessions from Saturday 6 February 2027 (Saturdays and
 * Tuesdays, sequence 2 to 9).
 */
async function subscription() {
  const teacherId = await teacher();
  const studentId = await person('male');
  const subjectId = await subject();
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      track: 'ijazah_track',
      isProgramme: true,
      price30UsdCents: 400n,
      price45UsdCents: 500n,
      price60UsdCents: 600n,
      isActive: true,
    },
    select: { id: true },
  });
  const [sat, tue, thu] = [
    await slotOf(teacherId, 6, '18:00'),
    await slotOf(teacherId, 2, '18:00'),
    await slotOf(teacherId, 4, '18:00'),
  ];
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: teacherId,
      packageId,
      slotId: tue,
      snapshotPricePiasters: 240_000n,
      snapshotSessionCount: 9,
      snapshotDurationMinutes: 60,
      snapshotSubjectId: subjectId,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: 'ijazah_track',
      status: 'confirmed',
      confirmedAt: new Date('2027-01-20T07:01:00Z'),
      purchasedAt: new Date('2027-01-20T07:00:00Z'),
      quotedFirstSessionLocalDate: dateOf('2027-01-23'),
    },
    select: { id: true },
  });
  await database.enrollmentSlot.createMany({
    data: [
      { enrollmentId, slotId: tue, dayOfWeek: 2, position: 1 },
      { enrollmentId, slotId: sat, dayOfWeek: 6, position: 2 },
    ],
  });
  await database.programme.create({
    data: {
      enrollmentId,
      state: 'active',
      track: 'ijazah_track',
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: 25,
      offeredAt: new Date('2027-01-24T07:00:00Z'),
      monthCount: 2,
      monthsPaid: 1,
    },
  });
  const ids = { enrollmentId, teacherId, studentId };
  const month = [
    ...weekly(6, '18:00', '2027-02-06', 4),
    ...weekly(2, '18:00', '2027-02-09', 4),
  ].toSorted((one, other) => one.startsAt.localeCompare(other.startsAt));
  const sessions: Record<string, string> = {};
  for (const [index, occurrence] of month.entries()) {
    sessions[occurrence.requestedLocalDate] = await sessionAt(ids, occurrence, index + 2, 1);
  }
  return { ...ids, subjectId, slots: { sat, tue, thu }, sessions };
}

/** Another confirmed booking of `studentId` with `teacherId` on its own slot, one session at `at`. */
async function otherBooking(
  studentId: string,
  teacherId: string,
  slotId: string,
  at: { dayOfWeek: number; hhmm: string; localDate: string },
) {
  const subjectId = await subject();
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      sessionCount: 1,
      sessionDurationMinutes: 60,
      pricePiasters: 30_000n,
      isActive: true,
    },
    select: { id: true },
  });
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: teacherId,
      packageId,
      slotId,
      snapshotPricePiasters: 30_000n,
      snapshotSessionCount: 1,
      snapshotDurationMinutes: 60,
      snapshotSubjectId: subjectId,
      snapshotSlotTimezone: CAIRO,
      status: 'confirmed',
      confirmedAt: new Date('2027-01-20T07:01:00Z'),
      purchasedAt: new Date('2027-01-20T07:00:00Z'),
      quotedFirstSessionLocalDate: dateOf(at.localDate),
    },
    select: { id: true },
  });
  const [occurrence] = weekly(at.dayOfWeek, at.hhmm, at.localDate, 1);
  await sessionAt({ enrollmentId, teacherId, studentId }, occurrence!, 1, null);
  return enrollmentId;
}

const SWAP_KEY = () => `time-request-${randomUUID()}`;

function sendOf(world: Awaited<ReturnType<typeof subscription>>, key: string = SWAP_KEY()) {
  return {
    enrollmentId: world.enrollmentId,
    replacedSlotId: world.slots.tue,
    proposedSlotId: world.slots.thu,
    idempotencyKey: key,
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

async function rowsOf(enrollmentId: string) {
  const [enrollment, times, requestRows, sessions] = await Promise.all([
    database.enrollment.findUniqueOrThrow({
      where: { id: enrollmentId },
      select: { slotId: true },
    }),
    database.enrollmentSlot.findMany({
      where: { enrollmentId },
      select: { slotId: true, position: true, replacedAt: true, heldUntilAt: true },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    }),
    database.enrollmentTimeRequest.findMany({
      where: { enrollmentId },
      select: {
        id: true,
        state: true,
        closeCause: true,
        sentBy: true,
        isCounted: true,
        closedAt: true,
        returnedAt: true,
      },
      orderBy: { createdAt: 'asc' },
    }),
    database.session.findMany({
      where: { enrollmentId },
      select: { id: true, scheduledDateLocal: true, scheduledStartAt: true, scheduledEndAt: true },
      orderBy: { sequenceNumber: 'asc' },
    }),
  ]);
  return {
    slotId: enrollment.slotId,
    times,
    requests: requestRows,
    dates: sessions.map(({ scheduledDateLocal }) => scheduledDateLocal.toISOString().slice(0, 10)),
    sessions,
  };
}

/** Whether another enrollment finds `slotId` taken now (booking's occupancy, as the sheet reads it). */
async function takenForOthers(slotId: string) {
  const occupancy = await database.$transaction((tx) =>
    bookingSlotsStore.occupancyOf(tx as Transaction, [slotId], {
      bufferWeeks: async () => 0,
      windowDays: async () => 14,
    }),
  );
  return occupancy.get(slotId)?.kind === 'taken';
}

const linesOf = (enrollmentId: string) =>
  lines.filter((line) => line.enrollmentId === enrollmentId).map(({ reason }) => reason);

const MONTH_ONE = [
  '2027-02-06',
  '2027-02-09',
  '2027-02-13',
  '2027-02-16',
  '2027-02-20',
  '2027-02-23',
  '2027-02-27',
  '2027-03-02',
];

describe('the swap accepted over the real tables (006:T041, FR-774 to FR-786, §C1 13)', () => {
  it('moves the month’s Tuesdays to Thursdays, replaces the time, moves the first time and frees Tuesday', async () => {
    const world = await subscription();
    const { request } = await requests.send(world.studentId, sendOf(world), noSignal);
    const accepted = await requests.accept(
      world.teacherId,
      { requestId: request.id, idempotencyKey: SWAP_KEY() },
      noSignal,
    );
    expect(accepted.request.state).toBe('accepted');
    const rows = await rowsOf(world.enrollmentId);
    expect(rows.dates).toEqual([
      '2027-02-06',
      '2027-02-11',
      '2027-02-13',
      '2027-02-18',
      '2027-02-20',
      '2027-02-25',
      '2027-02-27',
      '2027-03-04',
    ]);
    const thursdays = weekly(4, '18:00', '2027-02-11', 4);
    expect(
      rows.sessions
        .filter((_, index) => index % 2 === 1)
        .map(({ scheduledStartAt, scheduledEndAt }) => [
          scheduledStartAt.toISOString(),
          scheduledEndAt.toISOString(),
        ]),
    ).toEqual(
      thursdays.map(({ startsAt, endsAt }) => [
        new Date(startsAt).toISOString(),
        new Date(endsAt).toISOString(),
      ]),
    );
    expect(rows.slotId).toBe(world.slots.thu);
    expect(rows.times).toEqual([
      { slotId: world.slots.tue, position: 1, replacedAt: NOW, heldUntilAt: null },
      { slotId: world.slots.thu, position: 1, replacedAt: null, heldUntilAt: null },
      { slotId: world.slots.sat, position: 2, replacedAt: null, heldUntilAt: null },
    ]);
    expect(rows.requests).toEqual([
      expect.objectContaining({
        state: 'accepted',
        closeCause: 'accepted',
        sentBy: 'student',
        closedAt: NOW,
        isCounted: true,
      }),
    ]);
    expect(await takenForOthers(world.slots.tue)).toBe(false);
    expect(await takenForOthers(world.slots.thu)).toBe(true);
    expect(linesOf(world.enrollmentId)).toEqual(['sent', 'time_swapped', 'accepted']);
  });

  // Q-h1 of B-MW lane h (owner-decisions §H 66 (1)): the teacher's schedule marks the proposed time
  // while the request awaits its answer, until its window's end, and no longer once it is answered.
  it('answers the proposed slot held by the open request until its window ends, then nothing', async () => {
    const world = await subscription();
    const use = createCatalogUse({ settings });
    const holds = () =>
      database.$transaction(async (tx) =>
        Object.fromEntries(
          (
            await use.requestHoldsOf(tx as Transaction, [world.slots.thu, world.slots.sat])
          ).entries(),
        ),
      );
    expect(await holds()).toEqual({});
    const { request } = await requests.send(world.studentId, sendOf(world), noSignal);
    const { answerDueAt } = await database.enrollmentTimeRequest.findUniqueOrThrow({
      where: { id: request.id },
      select: { answerDueAt: true },
    });
    expect(answerDueAt).not.toBeNull();
    expect(await holds()).toEqual({ [world.slots.thu]: { until: answerDueAt } });
    await requests.accept(
      world.teacherId,
      { requestId: request.id, idempotencyKey: SWAP_KEY() },
      noSignal,
    );
    expect(await holds()).toEqual({});
  });

  // 003:T155 (SRS DEC-191; the owner, 2026-12-23): a request nobody answered is not counted against its
  // sender: both of the two are still theirs after one lapses.
  it('gives a request nobody answered back to its sender’s count at the end of its window', async () => {
    const world = await subscription();
    const left = async () => {
      const { requests: counted } = await requests.get(world.studentId, {
        enrollmentId: world.enrollmentId,
      });
      if (counted === undefined) throw new Error('the sender reads no count of requests');
      return counted;
    };
    const all = await left();
    const { request } = await requests.send(world.studentId, sendOf(world), noSignal);
    expect((await left()).left).toBe(all.left - 1);
    await database.enrollmentTimeRequest.update({
      where: { id: request.id },
      data: { answerDueAt: NOW },
    });
    expect(await requests.step(request.id)).toBe('expired');
    expect((await rowsOf(world.enrollmentId)).requests[0]).toMatchObject({
      state: 'expired',
      closeCause: 'expired',
      isCounted: false,
    });
    expect(await left()).toEqual(all);
  });

  // Round 3 of B-MW lane h (the reviewer's ruling on Q-h3 (b)): `get`'s last swap applies from the
  // first session at the new time, over the real sessions and slots; an administrator's later change
  // of `time_swap_start_hours` moves nothing shown.
  it('answers the last swap from the first Thursday session, unmoved by a later setting change', async () => {
    const world = await subscription();
    const { request } = await requests.send(world.studentId, sendOf(world), noSignal);
    await requests.accept(
      world.teacherId,
      { requestId: request.id, idempotencyKey: SWAP_KEY() },
      noSignal,
    );
    const first = new Date(weekly(4, '18:00', '2027-02-11', 1)[0]!.startsAt).toISOString();
    const read = async () =>
      (await requests.get(world.studentId, { enrollmentId: world.enrollmentId })).lastSwap;
    expect(await read()).toMatchObject({ requestId: request.id, appliesFrom: first });
    const was = VALUES.time_swap_start_hours;
    VALUES.time_swap_start_hours = 168;
    try {
      expect((await read())?.appliesFrom).toBe(first);
    } finally {
      VALUES.time_swap_start_hours = was;
    }
  });

  // 002:T238 (st81, te46): the open swap's `startsFrom` is the date the accept then writes as
  // `lastSwap.appliesFrom`, at the setting as it is and at a longer start that keeps the first week.
  it.each([undefined, 168])(
    'reads the open swap’s startsFrom as the appliesFrom its accept writes (time_swap_start_hours %s)',
    async (hours) => {
      const was = VALUES.time_swap_start_hours;
      if (hours !== undefined) VALUES.time_swap_start_hours = hours;
      try {
        const world = await subscription();
        const { request } = await requests.send(world.studentId, sendOf(world), noSignal);
        const open = (await requests.get(world.teacherId, { enrollmentId: world.enrollmentId }))
          .open;
        expect(open?.startsFrom).toEqual(expect.any(String));
        await requests.accept(
          world.teacherId,
          { requestId: request.id, idempotencyKey: SWAP_KEY() },
          noSignal,
        );
        const after = await requests.get(world.studentId, { enrollmentId: world.enrollmentId });
        expect(after.open).toBeNull();
        expect(after.lastSwap?.appliesFrom).toBe(open?.startsFrom);
        const first = new Date(weekly(4, '18:00', '2027-02-11', 1)[0]!.startsAt).toISOString();
        if (hours === undefined) expect(open?.startsFrom).toBe(first);
        else expect(open?.startsFrom).not.toBe(first);
      } finally {
        VALUES.time_swap_start_hours = was;
      }
    },
  );

  it('keeps a session with a pending cancellation on Tuesday and holds Tuesday until it ends', async () => {
    const world = await subscription();
    const kept = world.sessions['2027-02-16']!;
    await database.cancellationRequest.create({
      data: {
        sessionId: kept,
        requestedByUserId: world.studentId,
        reason: 'سفر',
        status: 'pending',
      },
    });
    const { request } = await requests.send(world.studentId, sendOf(world), noSignal);
    await requests.accept(
      world.teacherId,
      { requestId: request.id, idempotencyKey: SWAP_KEY() },
      noSignal,
    );
    const rows = await rowsOf(world.enrollmentId);
    expect(rows.dates).toEqual([
      '2027-02-06',
      '2027-02-11',
      '2027-02-13',
      '2027-02-16',
      '2027-02-20',
      '2027-02-25',
      '2027-02-27',
      '2027-03-04',
    ]);
    const keptEnd = rows.sessions.find(({ id }) => id === kept)!.scheduledEndAt;
    expect(rows.times[0]).toEqual({
      slotId: world.slots.tue,
      position: 1,
      replacedAt: NOW,
      heldUntilAt: keptEnd,
    });
    expect(await takenForOthers(world.slots.tue)).toBe(true);
  });
});

// Q-e1-2 (owner-decisions §H 59 group 3, §H 61): a remedy on the session kept on Tuesday, its
// proposal on a Tuesday, is read at the held Tuesday time by every overlap check (booking's terms
// through `createEnrollmentSide`); before, no current time was on its weekday and the read threw.
describe('a remedy on a session kept on the replaced time (006:T041, Q-e1-2)', () => {
  it('reads its Tuesday proposal at the held Tuesday time after the swap', async () => {
    const world = await subscription();
    const kept = world.sessions['2027-02-16']!;
    await database.cancellationRequest.create({
      data: {
        sessionId: kept,
        requestedByUserId: world.studentId,
        reason: 'سفر',
        status: 'pending',
      },
    });
    const { id: remedyId } = await database.sessionRemedy.create({
      data: {
        sessionId: kept,
        kind: 'makeup',
        status: 'proposed',
        proposedDate: dateOf('2027-02-23'),
        offeredAt: new Date('2027-02-07T08:00:00Z'),
        choiceClosesAt: new Date('2027-02-14T08:00:00Z'),
        snapshotAnswerWindowHours: 72,
        snapshotFirstSessionLeadHours: 24,
      },
      select: { id: true },
    });
    const { request } = await requests.send(world.studentId, sendOf(world), noSignal);
    await requests.accept(
      world.teacherId,
      { requestId: request.id, idempotencyKey: SWAP_KEY() },
      noSignal,
    );
    expect((await rowsOf(world.enrollmentId)).times[0]).toEqual(
      expect.objectContaining({
        slotId: world.slots.tue,
        replacedAt: NOW,
        heldUntilAt: expect.any(Date),
      }),
    );
    const february = {
      from: new Date('2027-02-01T00:00:00Z'),
      to: new Date('2027-03-01T00:00:00Z'),
    };
    const reserved = await database.$transaction((tx) =>
      reservedTimesOf(
        tx as Transaction,
        [world.studentId],
        february,
        createEnrollmentSide({ settings }),
      ),
    );
    const [tuesday] = weekly(2, '18:00', '2027-02-23', 1);
    expect(reserved).toEqual([
      {
        remedyId,
        sessionId: kept,
        startsAt: new Date(tuesday!.startsAt),
        endsAt: new Date(tuesday!.endsAt),
      },
    ]);
  });
});

describe('the parties’ overlap check over the real tables (the reviewer’s addition of 2026-12-03)', () => {
  it('refuses the send SLOT_TAKEN when the student has another teacher’s session at a new time', async () => {
    const world = await subscription();
    const otherTeacher = await teacher();
    const otherSlot = await slotOf(otherTeacher, 4, '18:00');
    await otherBooking(world.studentId, otherTeacher, otherSlot, {
      dayOfWeek: 4,
      hhmm: '18:00',
      localDate: '2027-02-18',
    });
    const before = await rowsOf(world.enrollmentId);
    expect(await causeOf(requests.send(world.studentId, sendOf(world), noSignal))).toBe(
      `SLOT_TAKEN:${world.slots.thu}`,
    );
    expect(await rowsOf(world.enrollmentId)).toEqual(before);
    expect(linesOf(world.enrollmentId)).toEqual(['sessions_overlap']);
  });

  it('refuses the send SLOT_TAKEN when the teacher has another student’s session over a new time', async () => {
    const world = await subscription();
    const otherStudent = await person('male');
    const early = await slotOf(world.teacherId, 4, '17:30');
    await otherBooking(otherStudent, world.teacherId, early, {
      dayOfWeek: 4,
      hhmm: '17:30',
      localDate: '2027-02-25',
    });
    const before = await rowsOf(world.enrollmentId);
    expect(await causeOf(requests.send(world.teacherId, sendOf(world), noSignal))).toBe(
      `SLOT_TAKEN:${world.slots.thu}`,
    );
    expect(await rowsOf(world.enrollmentId)).toEqual(before);
    expect(linesOf(world.enrollmentId)).toEqual(['sessions_overlap']);
  });

  it('refuses the accept SLOT_TAKEN, writing nothing, when a clash arrived after the send', async () => {
    const world = await subscription();
    const { request } = await requests.send(world.studentId, sendOf(world), noSignal);
    const otherTeacher = await teacher();
    const otherSlot = await slotOf(otherTeacher, 4, '18:30');
    await otherBooking(world.studentId, otherTeacher, otherSlot, {
      dayOfWeek: 4,
      hhmm: '18:30',
      localDate: '2027-03-04',
    });
    const before = await rowsOf(world.enrollmentId);
    expect(
      await causeOf(
        requests.accept(
          world.teacherId,
          { requestId: request.id, idempotencyKey: SWAP_KEY() },
          noSignal,
        ),
      ),
    ).toBe(`SLOT_TAKEN:${world.slots.thu}`);
    expect(await rowsOf(world.enrollmentId)).toEqual(before);
    expect(linesOf(world.enrollmentId)).toEqual(['sent', 'sessions_overlap']);
  });
});

// The sessions are an hour; Wednesday 18:00 is 30 minutes, with another 30-minute time after it.
describe('the swap to a time shorter than the sessions (006:T048)', () => {
  async function short() {
    const world = await subscription();
    const wed = await slotOf(world.teacherId, 3, '18:00', true, 30);
    const after = await slotOf(world.teacherId, 3, '18:30', true, 30);
    const send = () =>
      requests.send(world.studentId, { ...sendOf(world), proposedSlotId: wed }, noSignal);
    const answer = (requestId: string) => ({ requestId, idempotencyKey: SWAP_KEY() });
    const sessionEnds = async () =>
      (await rowsOf(world.enrollmentId)).sessions
        .filter(({ scheduledDateLocal }) => scheduledDateLocal.getUTCDay() === 3)
        .map(({ scheduledStartAt, scheduledEndAt }) => [
          scheduledStartAt.toISOString().slice(11, 16),
          scheduledEndAt.toISOString().slice(11, 16),
        ]);
    return { world, wed, after, send, answer, sessionEnds };
  }

  it('holds the minutes after it from the proposal, frees them on the refusal, keeps them on the acceptance', async () => {
    const { world, wed, after, send, answer, sessionEnds } = await short();
    expect(await takenForOthers(after)).toBe(false);
    const first = await send();
    expect([await takenForOthers(wed), await takenForOthers(after)]).toEqual([true, true]);
    await requests.refuse(world.teacherId, answer(first.request.id), noSignal);
    expect([await takenForOthers(wed), await takenForOthers(after)]).toEqual([false, false]);
    const second = await send();
    await requests.accept(world.teacherId, answer(second.request.id), noSignal);
    expect([await takenForOthers(wed), await takenForOthers(after)]).toEqual([true, true]);
    // 18:00 to 19:00 in Cairo's winter, UTC+2.
    expect(new Set((await sessionEnds()).map(String))).toEqual(new Set(['16:00,17:00']));
  });

  it('refuses time_cannot_stretch at the proposal while another student has them, writing nothing', async () => {
    const { world, wed, after, send } = await short();
    await otherBooking(await person('male'), world.teacherId, after, {
      dayOfWeek: 3,
      hhmm: '18:30',
      localDate: '2027-05-05',
    });
    const before = await rowsOf(world.enrollmentId);
    expect(await causeOf(send())).toBe('CONFLICT:time_cannot_stretch');
    expect(await rowsOf(world.enrollmentId)).toEqual(before);
    expect(lines.filter(({ enrollmentId }) => enrollmentId === world.enrollmentId)).toEqual([
      expect.objectContaining({ slotId: wed, reason: 'time_cannot_stretch' }),
    ]);
  });

  it('checks them again at the acceptance, moving nothing when they were taken since', async () => {
    const { world, after, send, answer } = await short();
    const { request } = await send();
    // A row no booking could write while the request holds them: the check does not trust the hold.
    await otherBooking(await person('male'), world.teacherId, after, {
      dayOfWeek: 3,
      hhmm: '18:30',
      localDate: '2027-05-05',
    });
    const before = await rowsOf(world.enrollmentId);
    expect(await causeOf(requests.accept(world.teacherId, answer(request.id), noSignal))).toBe(
      'CONFLICT:time_cannot_stretch',
    );
    expect(await rowsOf(world.enrollmentId)).toEqual(before);
  });

  it('the switch off refuses a new one swap_time_not_offered, and an open one keeps its minutes and is accepted', async () => {
    const open = await short();
    const { request } = await open.send();
    const other = await short();
    VALUES['offer_stretch_enabled'] = 0;
    try {
      expect(await causeOf(other.send())).toBe('CONFLICT:swap_time_not_offered');
      expect(await takenForOthers(open.after)).toBe(true);
      expect(
        await causeOf(requests.accept(open.world.teacherId, open.answer(request.id), noSignal)),
      ).toBe('answered');
      expect(await takenForOthers(open.after)).toBe(true);
    } finally {
      VALUES['offer_stretch_enabled'] = 1;
    }
  });
});

describe('the requests’ races over the real tables (kernel.md’s T041 row)', () => {
  it('leaves one open request for two sends at once; the other is refused time_request_open', async () => {
    const world = await subscription();
    const causes = await Promise.all([
      causeOf(requests.send(world.studentId, sendOf(world), noSignal)),
      causeOf(requests.send(world.teacherId, sendOf(world), noSignal)),
    ]);
    expect(causes.toSorted()).toEqual(['CONFLICT:time_request_open', 'answered']);
    const rows = await rowsOf(world.enrollmentId);
    expect(rows.requests.filter(({ state }) => state === 'open')).toHaveLength(1);
    expect(rows.requests).toHaveLength(1);
  });

  it('writes one request for a double tap of one key and answers both with it', async () => {
    const world = await subscription();
    const input = sendOf(world);
    const [first, second] = await Promise.all([
      requests.send(world.studentId, input, noSignal),
      requests.send(world.studentId, input, noSignal),
    ]);
    expect(second).toStrictEqual(first);
    expect((await rowsOf(world.enrollmentId)).requests).toHaveLength(1);
  });

  it('leaves one outcome for an accept and a withdrawal at once, the sessions moved only on the accept', async () => {
    const world = await subscription();
    const { request } = await requests.send(world.studentId, sendOf(world), noSignal);
    const causes = await Promise.all([
      causeOf(
        requests.accept(
          world.teacherId,
          { requestId: request.id, idempotencyKey: SWAP_KEY() },
          noSignal,
        ),
      ),
      causeOf(
        requests.withdraw(
          world.studentId,
          { requestId: request.id, idempotencyKey: SWAP_KEY() },
          noSignal,
        ),
      ),
    ]);
    expect(causes.filter((cause) => cause === 'answered')).toHaveLength(1);
    expect(causes).toContain('CONFLICT:time_request_not_open');
    const rows = await rowsOf(world.enrollmentId);
    const [row] = rows.requests;
    if (causes[0] === 'answered') {
      expect(row).toMatchObject({ state: 'accepted', closeCause: 'accepted' });
      expect(rows.dates).not.toEqual(MONTH_ONE);
    } else {
      expect(row).toMatchObject({ state: 'withdrawn', closeCause: 'withdrawn' });
      expect(rows.dates).toEqual(MONTH_ONE);
      expect(rows.slotId).toBe(world.slots.tue);
    }
  });

  it('waits on a session’s row lock and reads the plan again: a session cancelled meanwhile stays', async () => {
    const world = await subscription();
    const { request } = await requests.send(world.studentId, sendOf(world), noSignal);
    const locked = world.sessions['2027-02-23']!;
    let accepted: Promise<string> | undefined;
    await database.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM sessions WHERE id = ${locked}::uuid FOR UPDATE`;
      accepted = causeOf(
        requests.accept(
          world.teacherId,
          { requestId: request.id, idempotencyKey: SWAP_KEY() },
          noSignal,
        ),
      );
      // The accept has read its plan and now waits on this session's row.
      await new Promise((resolve) => setTimeout(resolve, 500));
      const { state } = await tx.enrollmentTimeRequest.findUniqueOrThrow({
        where: { id: request.id },
        select: { state: true },
      });
      expect(state).toBe('open');
      await tx.session.update({ where: { id: locked }, data: { status: 'cancelled_by_admin' } });
    });
    expect(await accepted).toBe('answered');
    const rows = await rowsOf(world.enrollmentId);
    expect(rows.dates).toEqual([
      '2027-02-06',
      '2027-02-11',
      '2027-02-13',
      '2027-02-18',
      '2027-02-20',
      '2027-02-23',
      '2027-02-27',
      '2027-03-04',
    ]);
  });
});

describe('the administrator’s return over the real tables (§C3 23)', () => {
  it('gives a counted withdrawal back to its sender’s count, once', async () => {
    const world = await subscription();
    const { id: adminId } = await database.adminUser.create({
      data: {
        email: `probe-admin-${randomUUID()}@example.invalid`,
        passwordHash: 'probe-hash',
        mfaSecretEncrypted: Buffer.from('probe'),
        displayName: 'Probe administrator',
        isActive: true,
      },
      select: { id: true },
    });
    const { request } = await requests.send(world.studentId, sendOf(world), noSignal);
    // The clock is 2027; the request's grace ended at its sending's 10 minutes: counted.
    await database.enrollmentTimeRequest.update({
      where: { id: request.id },
      data: { createdAt: new Date('2027-02-08T07:00:00Z') },
    });
    await requests.withdraw(
      world.studentId,
      { requestId: request.id, idempotencyKey: SWAP_KEY() },
      noSignal,
    );
    expect((await rowsOf(world.enrollmentId)).requests[0]).toMatchObject({
      state: 'withdrawn',
      closeCause: 'withdrawn',
      isCounted: true,
      returnedAt: null,
    });
    const input = { requestId: request.id, reason: 'خطأ في التطبيق', idempotencyKey: SWAP_KEY() };
    const first = await database.$transaction((tx) =>
      admin.returnTimeRequest(tx as Transaction, adminId, input, noSignal),
    );
    expect(first).toMatchObject({ replayed: false, answer: { returned: true } });
    const replay = await database.$transaction((tx) =>
      admin.returnTimeRequest(tx as Transaction, adminId, input, noSignal),
    );
    expect(replay).toMatchObject({ replayed: true, answer: first.answer });
    expect(
      await causeOf(
        database.$transaction((tx) =>
          admin.returnTimeRequest(
            tx as Transaction,
            adminId,
            { ...input, idempotencyKey: SWAP_KEY() },
            noSignal,
          ),
        ),
      ),
    ).toBe('CONFLICT:time_request_returned');
    expect((await rowsOf(world.enrollmentId)).requests[0]?.returnedAt).toEqual(NOW);
  });
});
