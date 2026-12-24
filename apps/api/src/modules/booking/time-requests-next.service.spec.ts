// 006:T042 of specs/006-programme (B-MW lane e2; SRS DEC-124, DEC-125; FR-778 to FR-781, FR-786;
// owner-decisions §C2 15 to 17, §C3 24, §D 26, §D 27): the next month's requests and section over a
// recorded store. Every refusal is asserted with its cause, nothing written and one line of ids and
// its reason. The same over the real tables, with the renewal's opening, is
// `tests/db-integrity/next-month.spec.ts`'s.
//
// The world: a recitation month of eight sessions, Saturdays and Tuesdays 18:00 in Cairo from Saturday
// 1 August 2026; its last session Tuesday 25 August 18:00 (15:00 UTC), so the section opens on 18
// August at 16:00 UTC (7 days before its end) and sends stop on 23 August at 15:00 UTC (48 hours before
// its start). The clock: Friday 21 August, 10:00 UTC. The package's hour: 100 EGP, so 8 × 100 = 800
// today and 12 × 100 = 1,200 with a third time (the owner's example, §C2 15).
import type { TimeRequestNextLeavingInput, TimeRequestSendNextInput } from '@ijazah/contracts';
import { piasters } from '@ijazah/money';
import { addMinutes, addSeconds, type DayOfWeek, resolveOccurrences } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { publisherOn } from '../../platform/live/live-publisher.js';
import type { SlotRow } from '../catalog/index.js';
import type { SessionTime, SwapSession } from '../sessions/index.js';
import type { EnrollmentTime } from './enrollment-slots.repository.js';
import type { RenewalSource } from './renewals.repository.js';
import type {
  AcceptedNextRow,
  RequestEnrollment,
  TimeRequestRow,
  UndoneNextRow,
} from './time-requests.repository.js';
import {
  createTimeRequests,
  type TimeRequestDependencies,
  type TimeRequestStore,
} from './time-requests.service.js';

const id = (n: number) => `0199d0a0-0000-7000-8000-0000000e${String(n).padStart(4, '0')}`;
const STUDENT = id(1);
const TEACHER = id(2);
const STRANGER = id(3);
const ENROLLMENT = id(10);
const PACKAGE = id(11);
const SAT = id(21); // a current time, Saturday 18:00
const TUE = id(22); // a current time, Tuesday 18:00
const THU = id(23); // the teacher's free Thursday 18:00
const THU_LATE = id(24); // inactive
const RIYADH = id(25); // another zone
const SAT_LATE = id(26); // Saturday 20:00, a current time's day
const TUE_LATE = id(27); // Tuesday 20:00
const MON = id(28); // the teacher's free Monday 17:00
const REQUEST = id(30);
const KEY = 'next-month-key-0001';
const TZ = 'Africa/Cairo';
/** Friday 21 August 2026, 10:00 UTC: inside the section, before the cut-off. */
const NOW = new Date('2026-08-21T10:00:00.000Z');
const OPENS_AT = new Date('2026-08-18T16:00:00.000Z');
const CUTOFF_AT = new Date('2026-08-23T15:00:00.000Z');
/** The month's last session's end, Tuesday 25 August, 16:00 UTC. */
const MONTH_ENDS_AT = '2026-08-25T16:00:00.000Z';

const slot = (
  slotId: string,
  dayOfWeek: number,
  startTimeLocal: string,
  more: Partial<SlotRow> = {},
): SlotRow => ({
  id: slotId,
  dayOfWeek,
  startTimeLocal,
  durationMinutes: 60,
  timezone: TZ,
  isActive: true,
  createdAt: new Date('2026-06-01T00:00:00.000Z'),
  ...more,
});

const SLOTS: readonly SlotRow[] = [
  slot(SAT, 6, '18:00:00'),
  slot(TUE, 2, '18:00:00'),
  slot(THU, 4, '18:00:00'),
  slot(THU_LATE, 4, '20:00:00', { isActive: false }),
  slot(RIYADH, 3, '18:00:00', { timezone: 'Asia/Riyadh' }),
  slot(SAT_LATE, 6, '20:00:00'),
  slot(TUE_LATE, 2, '20:00:00'),
  slot(MON, 1, '17:00:00'),
];

/** The month: Saturdays and Tuesdays 18:00 from Saturday 1 August, eight sessions. */
function theMonth(): SwapSession[] {
  const one = (dayOfWeek: DayOfWeek, from: string) =>
    resolveOccurrences(
      { dayOfWeek, startTimeLocal: '18:00:00', durationMinutes: 60, timezone: TZ },
      { fromLocalDate: from, count: 4 },
    );
  return [...one(6, '2026-08-01'), ...one(2, '2026-08-04')]
    .toSorted((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map((occurrence, index) => ({
      id: `s${index + 1}`,
      programmeMonth: 1,
      sequenceNumber: index + 1,
      dateLocal: occurrence.requestedLocalDate,
      startTimeLocal: occurrence.requestedStartTimeLocal,
      startsAt: new Date(occurrence.startsAt),
      endsAt: new Date(occurrence.endsAt),
      status: 'scheduled',
      isMakeup: false,
      createdAt: new Date('2026-07-30T10:00:00.000Z'),
    }));
}

interface World {
  now: Date;
  enrollment: RequestEnrollment;
  source: RenewalSource | null;
  times: EnrollmentTime[];
  accepted: AcceptedNextRow[];
  /** Finding 3 (a1) (lane h): the accepted changes undone, oldest first. */
  undone: UndoneNextRow[];
  requests: TimeRequestRow[];
  /** §H 67 (lane h): the teacher's slots, a return's old one deactivated in a case. */
  slots: SlotRow[];
  counted: Date[];
  taken: Set<string>;
  busy: SessionTime[];
  /** The owner's answer 9: the enrollment each busy read leaves out. */
  busyExcept: string[];
  sessions: SwapSession[];
  suspended: boolean;
  values: Record<string, number>;
  calls: unknown[][];
  lines: [Readonly<Record<string, unknown>>, string][];
  signals: unknown[][];
  /** 005:T054: the pushes recorded, each with whether the request's list was bound to its `tx`. */
  told: [unknown, boolean][];
}

function newWorld(): World {
  return {
    now: NOW,
    enrollment: {
      id: ENROLLMENT,
      studentUserId: STUDENT,
      teacherUserId: TEACHER,
      slotId: TUE,
      status: 'confirmed',
      timezone: TZ,
      durationMinutes: 60,
      programmeState: 'active',
    },
    source: {
      enrollmentId: ENROLLMENT,
      studentUserId: STUDENT,
      teacherUserId: TEACHER,
      packageId: PACKAGE,
      slotId: TUE,
      subjectId: id(12),
      timezone: TZ,
      snapshotSessionCount: 8,
      durationMinutes: 60,
      assessmentKind: 'none',
      // 006:T046 (rule d): the notes in place of the three.
      assessmentNotes: null,
      track: 'recitation',
      status: 'confirmed',
      renewalEnabled: true,
    },
    times: [
      {
        id: id(51),
        enrollmentId: ENROLLMENT,
        slotId: TUE,
        dayOfWeek: 2,
        position: 1,
        replacedAt: null,
        heldUntilAt: null,
        leavesAt: null,
      },
      {
        id: id(52),
        enrollmentId: ENROLLMENT,
        slotId: SAT,
        dayOfWeek: 6,
        position: 2,
        replacedAt: null,
        heldUntilAt: null,
        leavesAt: null,
      },
    ],
    accepted: [],
    undone: [],
    requests: [],
    slots: [...SLOTS],
    counted: [],
    taken: new Set(),
    busy: [],
    busyExcept: [],
    sessions: theMonth(),
    suspended: false,
    values: {
      time_change_add_enabled: 1,
      time_change_remove_enabled: 1,
      time_change_swap_enabled: 1,
      multiple_weekly_times_enabled: 1,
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
      // 006:T048: the stretch on, as seeded.
      offer_stretch_enabled: 1,
    },
    calls: [],
    lines: [],
    signals: [],
    told: [],
  };
}

const TX = { tx: true } as unknown as Transaction;

function servicesOver(world: World) {
  const store: TimeRequestStore = {
    enrollmentOf: async (_tx, enrollmentId) =>
      enrollmentId === world.enrollment.id ? { ...world.enrollment } : null,
    requestOf: async (_tx, requestId) => world.requests.find((one) => one.id === requestId) ?? null,
    openRequestOf: async () => world.requests.find(({ state }) => state === 'open') ?? null,
    countedTimes: async () => world.counted,
    acceptedSwaps: async () => [],
    currentTimes: async () => world.times.filter(({ replacedAt }) => replacedAt === null),
    // 006:T043/T044 (lane h, Q-f1; rule d): no time here is replaced and held.
    heldTimes: async () => [],
    insertTimes: async (_tx, enrollmentId, times) => {
      world.calls.push(['insertTimes', enrollmentId, times]);
    },
    markLeaving: async (_tx, enrollmentId, leaving) => {
      world.calls.push(['markLeaving', enrollmentId, [...leaving.slotIds], leaving.at]);
      world.times = world.times.map((time) =>
        time.replacedAt === null
          ? { ...time, leavesAt: leaving.slotIds.includes(time.slotId) ? leaving.at : null }
          : time,
      );
    },
    teacherSlots: async () => world.slots,
    slotTaken: async (_tx, slotId) => world.taken.has(slotId),
    // 006:T048: the slots others use, as `slotTaken` says of one.
    teacherWeekOf: async () => ({
      slots: world.slots,
      occupancy: new Map([...world.taken].map((one) => [one, { kind: 'taken' as const }])),
      makeupTimes: [],
    }),
    busyBetween: async (_tx, _parties, _window, except) => {
      world.busyExcept.push(except);
      return world.busy;
    },
    sessionsOf: async () => world.sessions,
    pendingCancellations: async () => new Set(),
    openComplaint: async () => null,
    suspended: async () => world.suspended,
    lockRows: async (_tx, table, ids) => {
      world.calls.push(['lock', table, [...ids]]);
    },
    lockSessions: async (_tx, ids) => {
      world.calls.push(['lock', 'sessions', [...ids]]);
    },
    moveSessions: async (_tx, moves) => {
      world.calls.push(['moveSessions', moves]);
      return moves.length;
    },
    insertRequest: async (_tx, row) => {
      world.calls.push(['insertRequest', row]);
      world.requests.push({
        id: REQUEST,
        enrollmentId: row.enrollmentId,
        sentBy: row.sentBy,
        kind: row.kind ?? 'swap',
        replacedEnrollmentSlotId: row.replacedEnrollmentSlotId,
        replacedSlotId:
          world.times.find(({ id: one }) => one === row.replacedEnrollmentSlotId)?.slotId ?? null,
        proposedSlotId: row.proposedSlotId,
        state: 'open',
        answerDueAt: row.answerDueAt,
        pausedAt: row.pausedAt,
        isCounted: true,
        closedAt: null,
        returnedAt: null,
        createdAt: row.createdAt,
        // §H 67 (lane h): a return names the accepted swap it returns from.
        returnsRequestId: row.returnsRequestId ?? null,
        undoneAt: null,
      });
      return REQUEST;
    },
    editProposed: async (_tx, requestId, proposedSlotId) => {
      world.calls.push(['editProposed', requestId, proposedSlotId]);
      const index = world.requests.findIndex((one) => one.id === requestId);
      world.requests[index] = { ...world.requests[index]!, proposedSlotId };
      return true;
    },
    closeRequest: async (_tx, requestId, close) => {
      world.calls.push(['closeRequest', requestId, close]);
      const index = world.requests.findIndex((one) => one.id === requestId);
      world.requests[index] = { ...world.requests[index]!, state: close.state, closedAt: close.at };
      return true;
    },
    pause: async (_tx, requestId, at) => {
      world.calls.push(['pause', requestId, at]);
      const index = world.requests.findIndex((one) => one.id === requestId);
      world.requests[index] = { ...world.requests[index]!, pausedAt: at, answerDueAt: null };
      return true;
    },
    restart: async (_tx, requestId, answerDueAt) => {
      world.calls.push(['restart', requestId, answerDueAt]);
      const index = world.requests.findIndex((one) => one.id === requestId);
      world.requests[index] = { ...world.requests[index]!, pausedAt: null, answerDueAt };
      return true;
    },
    returnRequest: async () => true,
    replaceTime: async (_tx, enrollmentSlotId, replaced) => {
      world.calls.push(['replaceTime', enrollmentSlotId, replaced]);
      return true;
    },
    moveFirstTime: async (_tx, enrollmentId, from, to) => {
      world.calls.push(['moveFirstTime', enrollmentId, from, to]);
      return true;
    },
    openRequestsAfter: async () =>
      world.requests
        .filter(({ state }) => state === 'open')
        .map(({ id: one, enrollmentId }) => ({ id: one, enrollmentId })),
    renewalSource: async () => (world.source === null ? null : { ...world.source }),
    acceptedNextChanges: async () => world.accepted,
    // Finding 3 (a1) (lane h): the guarded undo moves the change out of the accepted ones.
    undoNextChange: async (_tx, requestId, undo) => {
      world.calls.push(['undoNextChange', requestId, undo]);
      const change = world.accepted.find((one) => one.requestId === requestId);
      if (change === undefined) return false;
      world.accepted = world.accepted.filter((one) => one.requestId !== requestId);
      world.undone.push({ ...change, undoneAt: undo.at, cause: undo.cause });
      world.requests = world.requests.map((one) =>
        one.id === requestId ? { ...one, undoneAt: undo.at } : one,
      );
      return true;
    },
    undoneNextChanges: async () => world.undone,
    packageOf: async () =>
      ({
        id: PACKAGE,
        subject: { id: id(12), nameAr: 'تسميع', nameEn: 'Recitation' },
        isActive: true,
        track: 'recitation',
        isProgramme: true,
        prices: {
          m30_piasters: piasters(6_000),
          m45_piasters: piasters(8_000),
          m60_piasters: piasters(10_000),
        },
      }) as Awaited<ReturnType<TimeRequestStore['packageOf']>>,
  };
  const dependencies: TimeRequestDependencies = {
    idempotency: {
      run: async (_request: unknown, effect: (tx: Transaction) => Promise<unknown>) => effect(TX),
    } as unknown as TimeRequestDependencies['idempotency'],
    transactions: { run: (work) => work(TX) },
    settings: {
      read: async (key: string) => {
        if (!(key in world.values)) throw new Error(`next-month spec: no value for ${key}`);
        return world.values[key];
      },
    } as unknown as TimeRequestDependencies['settings'],
    log: { info: (fields, message) => world.lines.push([fields, message]) },
    clock: async () => world.now,
    store,
    // 005:T054 (rule d): the notifications' writer.
    notices: {
      record: async (tx, notice) => {
        world.told.push([notice, publisherOn(tx) !== undefined]);
      },
    },
  };
  return createTimeRequests({
    ...dependencies,
    idempotency: { run: dependencies.idempotency.run! },
  });
}

const live = (world: World) =>
  ({
    afterCommit: (to: readonly string[], event: unknown) => world.signals.push([to, event]),
  }) as never;

const ADD: TimeRequestSendNextInput = {
  enrollmentId: ENROLLMENT,
  kind: 'next_add',
  proposedSlotId: THU,
  idempotencyKey: KEY,
};
const SWAP: TimeRequestSendNextInput = {
  enrollmentId: ENROLLMENT,
  kind: 'next_swap',
  replacedSlotId: TUE,
  proposedSlotId: THU,
  idempotencyKey: KEY,
};

/** The refusal `act` throws: its code and its cause (or the slot a SLOT_TAKEN names). */
async function refusalOf(act: Promise<unknown>): Promise<[string, string | undefined]> {
  try {
    await act;
  } catch (error: unknown) {
    if (!(error instanceof DomainError)) throw error;
    return [error.code, error.details?.[0]?.code];
  }
  throw new Error('expected a refusal');
}

const writes = (world: World) =>
  world.calls.filter(([kind]) => kind !== 'lock').map(([kind]) => kind);

/** A world with the student's next-month request open. */
async function withOpen(world: World, input: TimeRequestSendNextInput = ADD): Promise<void> {
  await servicesOver(world).sendNext(STUDENT, input, live(world));
  world.calls.length = 0;
  world.lines.length = 0;
  world.signals.length = 0;
}

/** Expects `act` refused with `cause`, nothing written and one line of the cause. */
async function expectRefused(world: World, act: Promise<unknown>, cause: [string, string]) {
  expect(await refusalOf(act)).toEqual(cause);
  expect(writes(world)).toEqual([]);
  const reason = world.lines.at(-1)?.[0].reason;
  if (cause[0] === 'CONFLICT') expect(reason).toBe(cause[1]);
  else expect(['slot_taken', 'sessions_overlap']).toContain(reason);
}

/** 005:T054: the one push of a request `userId` must answer. */
const TOLD = (userId: string) => [
  [{ userId, type: 'time_request_received', payload: { enrollmentId: ENROLLMENT } }, true],
];

// 005:T054 (SRS DEC-201): the next month's add and swap wait for the other party's answer too.
describe('005:T054 time_request_received: the next month', () => {
  it.each([
    ['the student’s add to the teacher', STUDENT, ADD, TEACHER],
    ['the teacher’s add to the student', TEACHER, ADD, STUDENT],
    ['the student’s swap to the teacher', STUDENT, SWAP, TEACHER],
    ['the teacher’s swap to the student', TEACHER, SWAP, STUDENT],
  ])('tells %s, and nobody else', async (_name, sender, input, answers) => {
    const world = newWorld();
    await servicesOver(world).sendNext(sender, input, live(world));
    expect(world.told).toEqual(TOLD(answers));
  });

  it('a refused send tells nobody', async () => {
    const world = newWorld();
    world.values.time_change_add_enabled = 0;
    await refusalOf(servicesOver(world).sendNext(STUDENT, ADD, live(world)));
    expect(world.told).toEqual([]);
  });

  it('the student’s own removal needs no answer: nobody is told, nor of taking it back', async () => {
    const world = newWorld();
    const leave = (leavingSlotIds: string[]) =>
      servicesOver(world).nextLeaving(STUDENT, {
        enrollmentId: ENROLLMENT,
        leavingSlotIds,
        idempotencyKey: KEY,
      });
    await leave([SAT]);
    expect(writes(world)).toEqual(['markLeaving']);
    await leave([]);
    expect(world.told).toEqual([]);
  });
});

describe('006:T042 programme.timeRequests.sendNext', () => {
  it('writes an open add, no replaced time and no answer window (open until the renewal opens), and signals both', async () => {
    const world = newWorld();
    const { request } = await servicesOver(world).sendNext(STUDENT, ADD, live(world));
    expect(request).toMatchObject({
      kind: 'next_add',
      state: 'open',
      sentBy: 'student',
      replaced: null,
      proposed: { slotId: THU, dayOfWeek: 4, startTimeLocal: '18:00' },
      answerDueAt: null,
      pausedAt: null,
    });
    expect(world.signals).toEqual([
      [[STUDENT, TEACHER], { type: 'enrollment', enrollmentId: ENROLLMENT }],
    ]);
    expect(world.lines.at(-1)?.[0]).toMatchObject({ reason: 'sent', kind: 'next_add' });
  });

  it('writes a swap naming the replaced time’s row', async () => {
    const world = newWorld();
    await servicesOver(world).sendNext(TEACHER, SWAP, live(world));
    expect(world.calls.find(([kind]) => kind === 'insertRequest')?.[1]).toMatchObject({
      kind: 'next_swap',
      sentBy: 'teacher',
      replacedEnrollmentSlotId: id(51),
      proposedSlotId: THU,
      answerDueAt: null,
    });
  });

  it('locks both accounts, the proposed slot, the programme, then the enrollment', async () => {
    const world = newWorld();
    await servicesOver(world).sendNext(STUDENT, ADD, live(world));
    expect(world.calls.filter(([kind]) => kind === 'lock')).toEqual([
      ['lock', 'users', [STUDENT, TEACHER].sort()],
      ['lock', 'availability_slots', [THU]],
      ['lock', 'programmes', [ENROLLMENT]],
      ['lock', 'enrollments', [ENROLLMENT]],
    ]);
  });

  it('pauses from the start while a party is suspended', async () => {
    const world = newWorld();
    world.suspended = true;
    const { request } = await servicesOver(world).sendNext(STUDENT, ADD, live(world));
    expect(request).toMatchObject({ answerDueAt: null, pausedAt: NOW.toISOString() });
  });

  it('refuses before the section opens (next_month_not_open)', async () => {
    const world = newWorld();
    world.now = new Date(addSeconds(OPENS_AT, -1));
    await expectRefused(world, servicesOver(world).sendNext(STUDENT, ADD, live(world)), [
      'CONFLICT',
      'next_month_not_open',
    ]);
  });

  it('refuses at and after the cut-off, 48 h before the last session (next_month_cutoff_passed)', async () => {
    const world = newWorld();
    world.now = CUTOFF_AT;
    await expectRefused(world, servicesOver(world).sendNext(STUDENT, ADD, live(world)), [
      'CONFLICT',
      'next_month_cutoff_passed',
    ]);
  });

  it('refuses on the ijazah track and with the renewal switch off (next_month_not_open)', async () => {
    for (const change of [{ track: 'ijazah_track' as const }, { renewalEnabled: false }]) {
      const world = newWorld();
      world.source = { ...world.source!, ...change };
      await expectRefused(world, servicesOver(world).sendNext(STUDENT, ADD, live(world)), [
        'CONFLICT',
        'next_month_not_open',
      ]);
    }
  });

  it('refuses with the add, the multiple-times or the swap switch off (feature_off)', async () => {
    const cases: [string, TimeRequestSendNextInput][] = [
      ['time_change_add_enabled', ADD],
      ['multiple_weekly_times_enabled', ADD],
      ['time_change_swap_enabled', SWAP],
    ];
    for (const [key, input] of cases) {
      const world = newWorld();
      world.values[key] = 0;
      await expectRefused(world, servicesOver(world).sendNext(STUDENT, input, live(world)), [
        'CONFLICT',
        'feature_off',
      ]);
    }
  });

  it('refuses an add above the recitation cap (weekly_times_above_cap)', async () => {
    const world = newWorld();
    world.values.weekly_times_cap_recitation = 2;
    await expectRefused(world, servicesOver(world).sendNext(STUDENT, ADD, live(world)), [
      'CONFLICT',
      'weekly_times_above_cap',
    ]);
  });

  it('counts an accepted add toward the cap', async () => {
    const world = newWorld();
    world.values.weekly_times_cap_recitation = 3;
    world.accepted = [
      { requestId: id(31), kind: 'next_add', replacedSlotId: null, proposedSlotId: MON },
    ];
    await expectRefused(world, servicesOver(world).sendNext(STUDENT, ADD, live(world)), [
      'CONFLICT',
      'weekly_times_above_cap',
    ]);
  });

  it('refuses a time on another next-month time’s day; a swap’s replaced day counts as free', async () => {
    const world = newWorld();
    await expectRefused(
      world,
      servicesOver(world).sendNext(STUDENT, { ...ADD, proposedSlotId: SAT_LATE }, live(world)),
      ['CONFLICT', 'weekly_times_same_day'],
    );
    const swapping = newWorld();
    const { request } = await servicesOver(swapping).sendNext(
      STUDENT,
      { ...SWAP, proposedSlotId: TUE_LATE },
      live(swapping),
    );
    expect(request.proposed.slotId).toBe(TUE_LATE);
  });

  it('refuses an inactive time, a current one and another zone’s', async () => {
    for (const [proposedSlotId, cause] of [
      [THU_LATE, 'swap_time_not_offered'],
      [SAT, 'swap_time_not_offered'],
      [RIYADH, 'weekly_times_mixed_zones'],
    ] as const) {
      const world = newWorld();
      await expectRefused(
        world,
        servicesOver(world).sendNext(STUDENT, { ...ADD, proposedSlotId }, live(world)),
        ['CONFLICT', cause],
      );
    }
  });

  it('refuses a swap of a time the next month no longer has (time_not_held)', async () => {
    const world = newWorld();
    world.accepted = [
      { requestId: id(31), kind: 'next_swap', replacedSlotId: TUE, proposedSlotId: MON },
    ];
    await expectRefused(world, servicesOver(world).sendNext(STUDENT, SWAP, live(world)), [
      'CONFLICT',
      'time_not_held',
    ]);
  });

  it('refuses SLOT_TAKEN with its id when another enrollment, hold or request uses the time', async () => {
    const world = newWorld();
    world.taken.add(THU);
    await expectRefused(world, servicesOver(world).sendNext(STUDENT, ADD, live(world)), [
      'SLOT_TAKEN',
      THU,
    ]);
  });

  it('runs the parties’ overlap check on the next month’s occurrences: Thursday 27 August 18:00 taken', async () => {
    const world = newWorld();
    world.busy = [
      {
        startsAt: new Date('2026-08-27T15:30:00.000Z'),
        endsAt: new Date('2026-08-27T16:30:00.000Z'),
      },
    ];
    await expectRefused(world, servicesOver(world).sendNext(STUDENT, ADD, live(world)), [
      'SLOT_TAKEN',
      THU,
    ]);
    expect(world.lines.at(-1)?.[0]).toMatchObject({ reason: 'sessions_overlap', slotId: THU });
    // The owner's answer 9: the request's own enrollment left out of the weekly times read.
    expect(world.busyExcept).toEqual([ENROLLMENT]);
  });

  it('refuses a second open request and after the party’s count', async () => {
    const world = newWorld();
    await withOpen(world);
    await expectRefused(
      world,
      servicesOver(world).sendNext(TEACHER, { ...ADD, proposedSlotId: MON }, live(world)),
      ['CONFLICT', 'time_request_open'],
    );
    const counted = newWorld();
    counted.counted = [new Date('2026-08-19T10:00:00.000Z'), new Date('2026-08-20T10:00:00.000Z')];
    await expectRefused(counted, servicesOver(counted).sendNext(STUDENT, ADD, live(counted)), [
      'CONFLICT',
      'time_request_wait',
    ]);
  });

  it('answers NOT_FOUND to anyone but the two parties, and refuses outside a subscription', async () => {
    const world = newWorld();
    expect(await refusalOf(servicesOver(world).sendNext(STRANGER, ADD, live(world)))).toEqual([
      'NOT_FOUND',
      undefined,
    ]);
    const ended = newWorld();
    ended.enrollment = { ...ended.enrollment, status: 'completed', programmeState: 'closed' };
    await expectRefused(ended, servicesOver(ended).sendNext(STUDENT, ADD, live(ended)), [
      'CONFLICT',
      'not_in_subscription',
    ]);
  });
});

describe('006:T042 edit, accept and refuse a next-month request', () => {
  it('edits within the grace minutes under the next month’s rules, and refuses past the cut-off', async () => {
    const world = newWorld();
    await withOpen(world);
    const { request } = await servicesOver(world).edit(
      STUDENT,
      { requestId: REQUEST, proposedSlotId: MON, idempotencyKey: KEY },
      live(world),
    );
    expect(request.proposed.slotId).toBe(MON);
    world.calls.length = 0;
    await expectRefused(
      world,
      servicesOver(world).edit(
        STUDENT,
        { requestId: REQUEST, proposedSlotId: SAT_LATE, idempotencyKey: KEY },
        live(world),
      ),
      ['CONFLICT', 'weekly_times_same_day'],
    );
    const late = newWorld();
    await withOpen(late);
    late.now = CUTOFF_AT;
    late.values.time_request_grace_minutes = 60;
    late.requests[0] = { ...late.requests[0]!, createdAt: new Date(addMinutes(CUTOFF_AT, -1)) };
    await expectRefused(
      late,
      servicesOver(late).edit(
        STUDENT,
        { requestId: REQUEST, proposedSlotId: MON, idempotencyKey: KEY },
        live(late),
      ),
      ['CONFLICT', 'next_month_cutoff_passed'],
    );
  });

  it('accepts: the request closed accepted, no session moved and no weekly time written', async () => {
    const world = newWorld();
    await withOpen(world);
    const { request } = await servicesOver(world).accept(
      TEACHER,
      { requestId: REQUEST, idempotencyKey: KEY },
      live(world),
    );
    expect(request.state).toBe('accepted');
    expect(writes(world)).toEqual(['closeRequest']);
    // 006:T042 (§H 59 (2); red first).
    expect(world.calls.find(([kind]) => kind === 'closeRequest')?.[2]).toMatchObject({
      cause: 'accepted',
    });
    expect(world.calls.some(([, table]) => table === 'sessions')).toBe(false);
    expect(world.lines.at(-1)?.[0]).toMatchObject({ reason: 'accepted', kind: 'next_add' });
  });

  it('accepts after the cut-off: the request stays open until the renewal opens', async () => {
    const world = newWorld();
    await withOpen(world);
    world.now = new Date('2026-08-25T14:00:00.000Z');
    const { request } = await servicesOver(world).accept(
      TEACHER,
      { requestId: REQUEST, idempotencyKey: KEY },
      live(world),
    );
    expect(request.state).toBe('accepted');
  });

  it('refuses an answer while a suspension pauses it, and with the renewal switch off', async () => {
    const world = newWorld();
    await withOpen(world);
    world.requests[0] = { ...world.requests[0]!, pausedAt: NOW };
    await expectRefused(
      world,
      servicesOver(world).accept(TEACHER, { requestId: REQUEST, idempotencyKey: KEY }, live(world)),
      ['CONFLICT', 'time_request_paused'],
    );
    const off = newWorld();
    await withOpen(off);
    off.source = { ...off.source!, renewalEnabled: false };
    await expectRefused(
      off,
      servicesOver(off).accept(TEACHER, { requestId: REQUEST, idempotencyKey: KEY }, live(off)),
      ['CONFLICT', 'next_month_not_open'],
    );
  });

  it('refuses SLOT_TAKEN at the accept when a party took the time meanwhile, writing nothing', async () => {
    const world = newWorld();
    await withOpen(world);
    world.busy = [
      {
        startsAt: new Date('2026-09-03T15:00:00.000Z'),
        endsAt: new Date('2026-09-03T16:00:00.000Z'),
      },
    ];
    await expectRefused(
      world,
      servicesOver(world).accept(TEACHER, { requestId: REQUEST, idempotencyKey: KEY }, live(world)),
      ['SLOT_TAKEN', THU],
    );
  });

  it('refuses: closed refused, nothing else written', async () => {
    const world = newWorld();
    await withOpen(world);
    const { request } = await servicesOver(world).refuse(
      TEACHER,
      { requestId: REQUEST, idempotencyKey: KEY },
      live(world),
    );
    expect(request.state).toBe('refused');
    expect(writes(world)).toEqual(['closeRequest']);
  });
});

describe('006:T042 the sweep on next-month requests (§C3 24)', () => {
  it('closes an open next-month request as refused when the renewal switch is turned off', async () => {
    const world = newWorld();
    await withOpen(world);
    world.source = { ...world.source!, renewalEnabled: false };
    await expect(servicesOver(world).step(REQUEST)).resolves.toBe('closed_renewal_off');
    // 006:T042 (§H 59 (2); red first).
    expect(world.calls.find(([kind]) => kind === 'closeRequest')?.[2]).toMatchObject({
      state: 'refused',
      cause: 'closed_renewal_off',
    });
    expect(world.requests[0]?.state).toBe('refused');
    expect(world.lines.at(-1)?.[0]).toMatchObject({
      reason: 'closed_renewal_off',
      requestId: REQUEST,
    });
  });

  it('never expires it by time; a restore after a pause restarts it with no due instant', async () => {
    const world = newWorld();
    await withOpen(world);
    world.now = new Date('2026-08-25T14:00:00.000Z');
    await expect(servicesOver(world).step(REQUEST)).resolves.toBe('none');
    world.suspended = true;
    await expect(servicesOver(world).step(REQUEST)).resolves.toBe('paused');
    world.suspended = false;
    await expect(servicesOver(world).step(REQUEST)).resolves.toBe('restarted');
    expect(world.calls.find(([kind]) => kind === 'restart')).toEqual(['restart', REQUEST, null]);
  });

  it('leaves a swap’s window as it was (the swap still expires at its due instant)', async () => {
    const world = newWorld();
    world.requests.push({
      id: REQUEST,
      enrollmentId: ENROLLMENT,
      sentBy: 'student',
      kind: 'swap',
      replacedEnrollmentSlotId: id(51),
      replacedSlotId: TUE,
      proposedSlotId: THU,
      state: 'open',
      answerDueAt: new Date('2026-08-21T09:00:00.000Z'),
      pausedAt: null,
      isCounted: true,
      closedAt: null,
      returnedAt: null,
      returnsRequestId: null,
      undoneAt: null,
      createdAt: new Date('2026-08-19T09:00:00.000Z'),
    });
    world.source = { ...world.source!, renewalEnabled: false };
    await expect(servicesOver(world).step(REQUEST)).resolves.toBe('expired');
  });
});

describe('006:T042 programme.timeRequests.nextMonth, the section (FR-778)', () => {
  it('shows the window, the times that renew and the price in numbers: 8 × 100 = 800', async () => {
    const world = newWorld();
    await expect(
      servicesOver(world).nextMonth(STUDENT, { enrollmentId: ENROLLMENT }),
    ).resolves.toEqual({
      shown: true,
      sendable: true,
      opensAt: OPENS_AT.toISOString(),
      cutoffAt: CUTOFF_AT.toISOString(),
      // 006:T047 (R4 lane B): the month's end, the instant the renewal opens from.
      monthEndsAt: MONTH_ENDS_AT,
      times: [
        { slotId: TUE, dayOfWeek: 2, startTimeLocal: '18:00' },
        { slotId: SAT, dayOfWeek: 6, startTimeLocal: '18:00' },
      ],
      cap: 7,
      cut: [],
      leaving: [],
      // Finding 3 (a1) (lane h, rule d): no change undone.
      undone: [],
      // §H 67 (rule d): no accepted swap to return from.
      returnable: [],
      current: { sessionCount: 8, total_piasters: 80_000 },
      next: { sessionCount: 8, sessionPrice_piasters: 10_000, total_piasters: 80_000 },
    });
  });

  // B-MW lane h, round 6 (the coordinator's item 2 after the return): each next-month time an
  // accepted request brought names it, so the phone tells an add's time from a swap's new one.
  it('marks each time an accepted change brought: the add’s, and the swap’s new one with its old', async () => {
    const world = newWorld();
    world.accepted = [
      { requestId: id(31), kind: 'next_add', replacedSlotId: null, proposedSlotId: MON },
      { requestId: id(32), kind: 'next_swap', replacedSlotId: TUE, proposedSlotId: THU },
    ];
    const section = await servicesOver(world).nextMonth(STUDENT, { enrollmentId: ENROLLMENT });
    expect(section.times).toEqual([
      {
        slotId: THU,
        dayOfWeek: 4,
        startTimeLocal: '18:00',
        acceptedChange: {
          kind: 'next_swap',
          requestId: id(32),
          replaced: { slotId: TUE, dayOfWeek: 2, startTimeLocal: '18:00' },
        },
      },
      { slotId: SAT, dayOfWeek: 6, startTimeLocal: '18:00' },
      {
        slotId: MON,
        dayOfWeek: 1,
        startTimeLocal: '17:00',
        acceptedChange: { kind: 'next_add', requestId: id(31), replaced: null },
      },
    ]);
  });

  it('an accepted add: 8 × 100 = 800 → 12 × 100 = 1,200 (the owner’s example)', async () => {
    const world = newWorld();
    world.accepted = [
      { requestId: id(31), kind: 'next_add', replacedSlotId: null, proposedSlotId: MON },
    ];
    const section = await servicesOver(world).nextMonth(TEACHER, { enrollmentId: ENROLLMENT });
    expect(section.times.map(({ slotId }) => slotId)).toEqual([TUE, SAT, MON]);
    expect(section.next).toEqual({
      sessionCount: 12,
      sessionPrice_piasters: 10_000,
      total_piasters: 120_000,
    });
  });

  it('a cap lowered to 1: Saturday kept in week order from Saturday, Tuesday cut, 4 × 100 = 400', async () => {
    const world = newWorld();
    world.values.weekly_times_cap_recitation = 1;
    const section = await servicesOver(world).nextMonth(STUDENT, { enrollmentId: ENROLLMENT });
    expect(section).toMatchObject({
      cap: 1,
      cut: [TUE],
      next: { sessionCount: 4, sessionPrice_piasters: 10_000, total_piasters: 40_000 },
    });
  });

  it('hidden before the window and with the switch off; shown and not sendable past the cut-off', async () => {
    const before = newWorld();
    before.now = new Date(addSeconds(OPENS_AT, -1));
    expect(
      await servicesOver(before).nextMonth(STUDENT, { enrollmentId: ENROLLMENT }),
    ).toMatchObject({
      shown: false,
      sendable: false,
      monthEndsAt: null,
    });
    const off = newWorld();
    off.source = { ...off.source!, renewalEnabled: false };
    expect(await servicesOver(off).nextMonth(STUDENT, { enrollmentId: ENROLLMENT })).toMatchObject({
      shown: false,
      sendable: false,
    });
    const late = newWorld();
    late.now = CUTOFF_AT;
    expect(await servicesOver(late).nextMonth(STUDENT, { enrollmentId: ENROLLMENT })).toMatchObject(
      {
        shown: true,
        sendable: false,
      },
    );
  });

  it('on the ijazah track: hidden, no price', async () => {
    const world = newWorld();
    world.source = { ...world.source!, track: 'ijazah_track' };
    expect(
      await servicesOver(world).nextMonth(STUDENT, { enrollmentId: ENROLLMENT }),
    ).toMatchObject({
      shown: false,
      sendable: false,
      current: null,
      next: null,
    });
  });

  it('answers NOT_FOUND to anyone but the two parties', async () => {
    const world = newWorld();
    expect(
      await refusalOf(servicesOver(world).nextMonth(STRANGER, { enrollmentId: ENROLLMENT })),
    ).toEqual(['NOT_FOUND', undefined]);
  });
});

// 006:T042 (§C2 16; owner-decisions §H 59 (1); red first): the student's removal with no request, a
// quiet path behind `time_change_remove_enabled`: his whole set of leaving times, each kept to the
// month's end (Tuesday 25 August 16:00 UTC, the last session's end) and not carried; under a lowered
// cap his kept choice. Until the renewal opens (past the cut-off too); one time kept at least.
describe('006:T042 programme.timeRequests.nextLeaving (§C2 16, §H 59 (1))', () => {
  const LEAVE = (leavingSlotIds: string[]): TimeRequestNextLeavingInput => ({
    enrollmentId: ENROLLMENT,
    leavingSlotIds,
    idempotencyKey: KEY,
  });
  const MONTH_END = new Date('2026-08-25T16:00:00.000Z');

  it('writes the leaving set at the month’s end; the section shows it apart, 4 × 100 = 400', async () => {
    const world = newWorld();
    const section = await servicesOver(world).nextLeaving(STUDENT, LEAVE([SAT]));
    expect(world.calls.filter(([kind]) => kind === 'markLeaving')).toEqual([
      ['markLeaving', ENROLLMENT, [SAT], MONTH_END],
    ]);
    expect(section).toMatchObject({
      times: [{ slotId: TUE, dayOfWeek: 2, startTimeLocal: '18:00' }],
      leaving: [SAT],
      cut: [],
      next: { sessionCount: 4, sessionPrice_piasters: 10_000, total_piasters: 40_000 },
    });
    expect(world.lines.at(-1)?.[0]).toEqual({
      userId: STUDENT,
      enrollmentId: ENROLLMENT,
      leavingSlotIds: [SAT],
      reason: 'next_leaving_set',
    });
    // The teacher reads it in the section too (§C2 16).
    expect(
      await servicesOver(world).nextMonth(TEACHER, { enrollmentId: ENROLLMENT }),
    ).toMatchObject({
      leaving: [SAT],
    });
  });

  it('takes a time back with the empty set; locks both accounts, the programme, then the enrollment', async () => {
    const world = newWorld();
    await servicesOver(world).nextLeaving(STUDENT, LEAVE([SAT]));
    world.calls.length = 0;
    const section = await servicesOver(world).nextLeaving(STUDENT, LEAVE([]));
    expect(section.leaving).toEqual([]);
    expect(world.calls).toEqual([
      ['lock', 'users', [STUDENT, TEACHER].sort()],
      ['lock', 'programmes', [ENROLLMENT]],
      ['lock', 'enrollments', [ENROLLMENT]],
      ['markLeaving', ENROLLMENT, [], MONTH_END],
    ]);
  });

  it('under a cap lowered to 1, the student’s kept choice wins the default cut', async () => {
    const world = newWorld();
    world.values.weekly_times_cap_recitation = 1;
    const section = await servicesOver(world).nextLeaving(STUDENT, LEAVE([SAT]));
    expect(section).toMatchObject({ times: [{ slotId: TUE }], cut: [], leaving: [SAT] });
  });

  it('is allowed past the cut-off, until the renewal opens', async () => {
    const world = newWorld();
    world.now = new Date(addSeconds(CUTOFF_AT, 1));
    await expect(servicesOver(world).nextLeaving(STUDENT, LEAVE([SAT]))).resolves.toMatchObject({
      leaving: [SAT],
    });
  });

  it('refuses the teacher (next_leaving_student_only) and with the switch off (feature_off)', async () => {
    const teacher = newWorld();
    await expectRefused(teacher, servicesOver(teacher).nextLeaving(TEACHER, LEAVE([SAT])), [
      'CONFLICT',
      'next_leaving_student_only',
    ]);
    const off = newWorld();
    off.values.time_change_remove_enabled = 0;
    await expectRefused(off, servicesOver(off).nextLeaving(STUDENT, LEAVE([SAT])), [
      'CONFLICT',
      'feature_off',
    ]);
  });

  it('refuses before the section opens and with the renewal switch off (next_month_not_open)', async () => {
    const before = newWorld();
    before.now = new Date(addSeconds(OPENS_AT, -1));
    await expectRefused(before, servicesOver(before).nextLeaving(STUDENT, LEAVE([SAT])), [
      'CONFLICT',
      'next_month_not_open',
    ]);
    const off = newWorld();
    off.source = { ...off.source!, renewalEnabled: false };
    await expectRefused(off, servicesOver(off).nextLeaving(STUDENT, LEAVE([SAT])), [
      'CONFLICT',
      'next_month_not_open',
    ]);
  });

  it('refuses every time leaving (next_times_none_kept), and a time not among the next month’s (time_not_held)', async () => {
    const all = newWorld();
    await expectRefused(all, servicesOver(all).nextLeaving(STUDENT, LEAVE([TUE, SAT])), [
      'CONFLICT',
      'next_times_none_kept',
    ]);
    const stranger = newWorld();
    await expectRefused(stranger, servicesOver(stranger).nextLeaving(STUDENT, LEAVE([THU])), [
      'CONFLICT',
      'time_not_held',
    ]);
    // A time an accepted next-month swap already replaces is not the next month's.
    const swapped = newWorld();
    swapped.accepted = [
      { requestId: id(31), kind: 'next_swap', replacedSlotId: SAT, proposedSlotId: THU },
    ];
    await expectRefused(swapped, servicesOver(swapped).nextLeaving(STUDENT, LEAVE([SAT])), [
      'CONFLICT',
      'time_not_held',
    ]);
  });

  it('answers NOT_FOUND to anyone but the two parties, and refuses outside a subscription', async () => {
    const world = newWorld();
    expect(await refusalOf(servicesOver(world).nextLeaving(STRANGER, LEAVE([SAT])))).toEqual([
      'NOT_FOUND',
      undefined,
    ]);
    const ended = newWorld();
    ended.enrollment = { ...ended.enrollment, status: 'completed', programmeState: 'closed' };
    await expectRefused(ended, servicesOver(ended).nextLeaving(STUDENT, LEAVE([SAT])), [
      'CONFLICT',
      'not_in_subscription',
    ]);
  });
});

describe('006:T042 programme.timeRequests.nextOptions (FR-786)', () => {
  it('an add: the own times faded, then only the free times that pass every rule', async () => {
    const world = newWorld();
    world.taken.add(MON);
    const { times } = await servicesOver(world).nextOptions(STUDENT, {
      enrollmentId: ENROLLMENT,
      kind: 'next_add',
    });
    expect(times).toEqual([
      { slotId: TUE, dayOfWeek: 2, startTimeLocal: '18:00', own: true },
      { slotId: SAT, dayOfWeek: 6, startTimeLocal: '18:00', own: true },
      { slotId: THU, dayOfWeek: 4, startTimeLocal: '18:00', own: false },
    ]);
  });

  it('a swap of Tuesday: Tuesday’s day is free; none at the cap for an add', async () => {
    const world = newWorld();
    const { times } = await servicesOver(world).nextOptions(STUDENT, {
      enrollmentId: ENROLLMENT,
      kind: 'next_swap',
      replacedSlotId: TUE,
    });
    expect(times.filter(({ own }) => !own).map(({ slotId }) => slotId)).toEqual([
      MON,
      TUE_LATE,
      THU,
    ]);
    const full = newWorld();
    full.values.weekly_times_cap_recitation = 2;
    const atCap = await servicesOver(full).nextOptions(STUDENT, {
      enrollmentId: ENROLLMENT,
      kind: 'next_add',
    });
    expect(atCap.times.filter(({ own }) => !own)).toEqual([]);
  });

  it('refuses outside the section like a send', async () => {
    const world = newWorld();
    world.now = CUTOFF_AT;
    expect(
      await refusalOf(
        servicesOver(world).nextOptions(STUDENT, { enrollmentId: ENROLLMENT, kind: 'next_add' }),
      ),
    ).toEqual(['CONFLICT', 'next_month_cutoff_passed']);
  });
});

// Finding 3 (a1) of B-MW (lane h; owner-decisions §H 63 (1); runs/b-mw/lane-e2/finding3-plan-a.md and
// the reviewer's ruling under it; ERD §15 rule 105): the student's removal of a time that exists only
// next month (an accepted add's, or an accepted swap's new time) undoes that accepted change: the
// added time leaves the next month and is freed; a swap's new time is freed and its old (current)
// time leaves like any removal. Not a request, not counted; logged with its cause; final (sending the
// set again without it does not bring it back). Written before the code, each case red first; the
// same over the real tables, with the opening, the occupancy and the race, is
// `tests/db-integrity/next-month-undo.spec.ts`'s.
describe('finding 3 (a1): nextLeaving undoes an accepted next-month change', () => {
  const LEAVE = (leavingSlotIds: string[]): TimeRequestNextLeavingInput => ({
    enrollmentId: ENROLLMENT,
    leavingSlotIds,
    idempotencyKey: KEY,
  });
  const MONTH_END = new Date('2026-08-25T16:00:00.000Z');
  const ADDED = id(31);
  const SWAPPED = id(32);
  const UNDO = { at: NOW, cause: 'removed_by_student' };

  it('an add: the change undone at the clock with its cause, its time out of the next month, nothing marked leaving', async () => {
    const world = newWorld();
    world.accepted = [
      { requestId: ADDED, kind: 'next_add', replacedSlotId: null, proposedSlotId: THU },
    ];
    const section = await servicesOver(world).nextLeaving(STUDENT, LEAVE([THU]));
    expect(world.calls.filter(([kind]) => kind !== 'lock')).toEqual([
      ['undoNextChange', ADDED, UNDO],
      ['markLeaving', ENROLLMENT, [], MONTH_END],
    ]);
    expect(section).toMatchObject({
      times: [{ slotId: TUE }, { slotId: SAT }],
      leaving: [],
      next: { sessionCount: 8, total_piasters: 80_000 },
    });
  });

  it('a swap’s new time: the change undone, the old (current) time leaving at the month’s end', async () => {
    const world = newWorld();
    world.accepted = [
      { requestId: SWAPPED, kind: 'next_swap', replacedSlotId: TUE, proposedSlotId: THU },
    ];
    const section = await servicesOver(world).nextLeaving(STUDENT, LEAVE([THU]));
    expect(world.calls.filter(([kind]) => kind !== 'lock')).toEqual([
      ['undoNextChange', SWAPPED, UNDO],
      ['markLeaving', ENROLLMENT, [TUE], MONTH_END],
    ]);
    expect(section).toMatchObject({ times: [{ slotId: SAT }], leaving: [TUE] });
  });

  // PR #167 r1 Major 1 (Saif): a swap's new time removed, its old time stays leaving whatever the
  // student sends after; only the teacher-answered return brings it back (§H 67).
  it('a swap undone stays undone: the removal undone again (an empty set) keeps the old time leaving', async () => {
    const world = newWorld();
    world.accepted = [
      { requestId: SWAPPED, kind: 'next_swap', replacedSlotId: TUE, proposedSlotId: THU },
    ];
    await servicesOver(world).nextLeaving(STUDENT, LEAVE([THU]));
    world.calls.length = 0;
    const section = await servicesOver(world).nextLeaving(STUDENT, LEAVE([]));
    expect(world.calls.filter(([kind]) => kind === 'markLeaving')).toEqual([
      ['markLeaving', ENROLLMENT, [TUE], MONTH_END],
    ]);
    expect(section).toMatchObject({ times: [{ slotId: SAT }], leaving: [TUE] });
  });

  it('counts the undone swap’s old time as leaving: the last other time leaving is next_times_none_kept', async () => {
    const world = newWorld();
    world.accepted = [
      { requestId: SWAPPED, kind: 'next_swap', replacedSlotId: TUE, proposedSlotId: THU },
    ];
    await servicesOver(world).nextLeaving(STUDENT, LEAVE([THU]));
    world.calls.length = 0;
    await expectRefused(world, servicesOver(world).nextLeaving(STUDENT, LEAVE([SAT])), [
      'CONFLICT',
      'next_times_none_kept',
    ]);
  });

  it('a swap returned by the teacher’s accept (returned_by_request) keeps nothing leaving', async () => {
    const world = newWorld();
    world.undone = [
      {
        requestId: SWAPPED,
        kind: 'next_swap',
        replacedSlotId: TUE,
        proposedSlotId: THU,
        undoneAt: NOW,
        cause: 'returned_by_request',
      },
    ];
    await servicesOver(world).nextLeaving(STUDENT, LEAVE([]));
    expect(world.calls.filter(([kind]) => kind === 'markLeaving')).toEqual([
      ['markLeaving', ENROLLMENT, [], MONTH_END],
    ]);
  });

  it('locks the named slots in id order after both accounts, before the programme and the enrollment (kernel.md)', async () => {
    const world = newWorld();
    world.accepted = [
      { requestId: ADDED, kind: 'next_add', replacedSlotId: null, proposedSlotId: THU },
    ];
    await servicesOver(world).nextLeaving(STUDENT, LEAVE([THU, SAT]));
    expect(world.calls.filter(([kind]) => kind === 'lock')).toEqual([
      ['lock', 'users', [STUDENT, TEACHER].sort()],
      ['lock', 'availability_slots', [THU, SAT].sort()],
      ['lock', 'programmes', [ENROLLMENT]],
      ['lock', 'enrollments', [ENROLLMENT]],
    ]);
  });

  it('is final: the set sent again without the time does not bring the change back', async () => {
    const world = newWorld();
    world.accepted = [
      { requestId: ADDED, kind: 'next_add', replacedSlotId: null, proposedSlotId: THU },
    ];
    await servicesOver(world).nextLeaving(STUDENT, LEAVE([THU]));
    world.calls.length = 0;
    const section = await servicesOver(world).nextLeaving(STUDENT, LEAVE([]));
    expect(world.calls.filter(([kind]) => kind === 'undoNextChange')).toEqual([]);
    expect(section.times.map(({ slotId }) => slotId)).toEqual([TUE, SAT]);
    // Sent again with it, the time is no longer the next month's.
    world.calls.length = 0;
    await expectRefused(world, servicesOver(world).nextLeaving(STUDENT, LEAVE([THU])), [
      'CONFLICT',
      'time_not_held',
    ]);
  });

  it('refuses every next-month time leaving, the added one included (next_times_none_kept), writing nothing', async () => {
    const world = newWorld();
    world.accepted = [
      { requestId: ADDED, kind: 'next_add', replacedSlotId: null, proposedSlotId: THU },
    ];
    await expectRefused(world, servicesOver(world).nextLeaving(STUDENT, LEAVE([TUE, SAT, THU])), [
      'CONFLICT',
      'next_times_none_kept',
    ]);
    const swapped = newWorld();
    swapped.times = [swapped.times[0]!];
    swapped.accepted = [
      { requestId: SWAPPED, kind: 'next_swap', replacedSlotId: TUE, proposedSlotId: THU },
    ];
    await expectRefused(swapped, servicesOver(swapped).nextLeaving(STUDENT, LEAVE([THU])), [
      'CONFLICT',
      'next_times_none_kept',
    ]);
  });

  it('logs the undo with its ids and cause, and both parties see it in the section with the cause', async () => {
    const world = newWorld();
    world.accepted = [
      { requestId: ADDED, kind: 'next_add', replacedSlotId: null, proposedSlotId: THU },
    ];
    const section = await servicesOver(world).nextLeaving(STUDENT, LEAVE([THU]));
    expect(world.lines.map(([fields]) => fields)).toContainEqual({
      userId: STUDENT,
      enrollmentId: ENROLLMENT,
      requestId: ADDED,
      kind: 'next_add',
      slotId: THU,
      cause: 'removed_by_student',
      reason: 'next_change_undone',
    });
    const undone = [
      {
        requestId: ADDED,
        kind: 'next_add',
        replaced: null,
        proposed: { slotId: THU, dayOfWeek: 4, startTimeLocal: '18:00' },
        undoneAt: NOW.toISOString(),
        cause: 'removed_by_student',
      },
    ];
    expect(section.undone).toEqual(undone);
    expect(
      (await servicesOver(world).nextMonth(TEACHER, { enrollmentId: ENROLLMENT })).undone,
    ).toEqual(undone);
  });

  it('is refused once the renewal opened (the ended enrollment no longer a subscription), nothing undone', async () => {
    const world = newWorld();
    world.accepted = [
      { requestId: ADDED, kind: 'next_add', replacedSlotId: null, proposedSlotId: THU },
    ];
    world.enrollment = { ...world.enrollment, status: 'completed', programmeState: 'closed' };
    await expectRefused(world, servicesOver(world).nextLeaving(STUDENT, LEAVE([THU])), [
      'CONFLICT',
      'not_in_subscription',
    ]);
  });
});

// §H 67 (B-MW lane h; runs/b-mw/lane-h/return-request-plan.md; owner-decisions §H 68, §H 69): the
// student's return from an accepted next-month swap to the time it replaced. Tuesday 18:00 swapped
// for Thursday 18:00 next month (accepted); the return proposes Tuesday back and frees Thursday.
describe('§H 67: the return request (next_return)', () => {
  const SWAPPED = id(32);
  const UNDO = { at: NOW, cause: 'returned_by_request' };
  const RETURN: TimeRequestSendNextInput = {
    enrollmentId: ENROLLMENT,
    kind: 'next_return',
    returnsRequestId: SWAPPED,
    proposedSlotId: TUE,
    idempotencyKey: KEY,
  };
  const swapRow = (more: Partial<TimeRequestRow> = {}): TimeRequestRow => ({
    id: SWAPPED,
    enrollmentId: ENROLLMENT,
    sentBy: 'teacher',
    kind: 'next_swap',
    replacedEnrollmentSlotId: id(51),
    replacedSlotId: TUE,
    proposedSlotId: THU,
    state: 'accepted',
    answerDueAt: null,
    pausedAt: null,
    isCounted: true,
    closedAt: new Date('2026-08-19T10:00:00.000Z'),
    returnedAt: null,
    createdAt: new Date('2026-08-19T09:00:00.000Z'),
    returnsRequestId: null,
    undoneAt: null,
    ...more,
  });
  /** A world with Tuesday swapped for Thursday next month, accepted. */
  const swappedWorld = (more: Partial<TimeRequestRow> = {}): World => {
    const world = newWorld();
    world.requests = [swapRow(more)];
    if (more.undoneAt === undefined && (more.state ?? 'accepted') === 'accepted') {
      world.accepted = [
        { requestId: SWAPPED, kind: 'next_swap', replacedSlotId: TUE, proposedSlotId: THU },
      ];
    }
    return world;
  };
  const withReturn = async (world: World): Promise<void> => {
    await servicesOver(world).sendNext(STUDENT, RETURN, live(world));
    world.calls.length = 0;
    world.lines.length = 0;
    world.signals.length = 0;
  };
  const ACCEPT = { requestId: REQUEST, idempotencyKey: KEY };

  it('sends an open return: no replaced time, Tuesday proposed, the swap named, Thursday shown as freed', async () => {
    const world = swappedWorld();
    const { request } = await servicesOver(world).sendNext(STUDENT, RETURN, live(world));
    expect(request).toMatchObject({
      kind: 'next_return',
      state: 'open',
      sentBy: 'student',
      replaced: null,
      proposed: { slotId: TUE, dayOfWeek: 2, startTimeLocal: '18:00' },
      freed: { slotId: THU, dayOfWeek: 4, startTimeLocal: '18:00' },
      answerDueAt: null,
    });
    expect(world.calls.find(([kind]) => kind === 'insertRequest')?.[1]).toMatchObject({
      kind: 'next_return',
      sentBy: 'student',
      replacedEnrollmentSlotId: null,
      proposedSlotId: TUE,
      returnsRequestId: SWAPPED,
      answerDueAt: null,
    });
  });

  it('005:T054: the return waits for the teacher’s answer, so the teacher is told of it', async () => {
    const world = swappedWorld();
    await servicesOver(world).sendNext(STUDENT, RETURN, live(world));
    expect(world.told).toEqual(TOLD(TEACHER));
  });

  it('locks both accounts, both slots, the programme, the enrollment, then the swap (kernel.md order)', async () => {
    const world = swappedWorld();
    await servicesOver(world).sendNext(STUDENT, RETURN, live(world));
    expect(world.calls.filter(([kind]) => kind === 'lock')).toEqual([
      ['lock', 'users', [STUDENT, TEACHER].sort()],
      ['lock', 'availability_slots', [TUE, THU].sort()],
      ['lock', 'programmes', [ENROLLMENT]],
      ['lock', 'enrollments', [ENROLLMENT]],
      ['lock', 'enrollment_time_requests', [SWAPPED]],
    ]);
  });

  it('accept (1): the swap undone with returned_by_request, the return closed accepted; Tuesday renews and Thursday is freed', async () => {
    const world = swappedWorld();
    await withReturn(world);
    const { request } = await servicesOver(world).accept(TEACHER, ACCEPT, live(world));
    expect(request.state).toBe('accepted');
    expect(world.calls.filter(([kind]) => kind !== 'lock')).toEqual([
      ['undoNextChange', SWAPPED, UNDO],
      ['closeRequest', REQUEST, { state: 'accepted', cause: 'accepted', at: NOW }],
    ]);
    const section = await servicesOver(world).nextMonth(STUDENT, { enrollmentId: ENROLLMENT });
    expect(section.times.map(({ slotId }) => slotId)).toEqual([TUE, SAT]);
    expect(section.undone).toEqual([
      expect.objectContaining({ requestId: SWAPPED, cause: 'returned_by_request' }),
    ]);
    expect(world.lines.map(([fields]) => fields)).toContainEqual(
      expect.objectContaining({
        requestId: SWAPPED,
        cause: 'returned_by_request',
        reason: 'next_change_undone',
      }),
    );
  });

  it('accept (1): Tuesday marked leaving is taken back (its leaves_at to null), the others kept', async () => {
    const world = swappedWorld();
    await withReturn(world);
    const MONTH_END = new Date('2026-08-25T16:00:00.000Z');
    world.times = world.times.map((time) => ({ ...time, leavesAt: MONTH_END }));
    await servicesOver(world).accept(TEACHER, ACCEPT, live(world));
    expect(world.calls.filter(([kind]) => kind === 'markLeaving')).toEqual([
      ['markLeaving', ENROLLMENT, [SAT], MONTH_END],
    ]);
  });

  it('accept locks the return and the swap together in id order after the enrollment, both slots first (race 7)', async () => {
    const world = swappedWorld();
    await withReturn(world);
    await servicesOver(world).accept(TEACHER, ACCEPT, live(world));
    expect(world.calls.filter(([kind]) => kind === 'lock')).toEqual([
      ['lock', 'users', [STUDENT, TEACHER].sort()],
      ['lock', 'availability_slots', [TUE, THU].sort()],
      ['lock', 'programmes', [ENROLLMENT]],
      ['lock', 'enrollments', [ENROLLMENT]],
      ['lock', 'enrollment_time_requests', [REQUEST, SWAPPED].sort()],
    ]);
  });

  it('refuse (2): the return closed refused, the swap stays accepted and Thursday stays', async () => {
    const world = swappedWorld();
    await withReturn(world);
    await servicesOver(world).refuse(TEACHER, ACCEPT, live(world));
    expect(writes(world)).toEqual(['closeRequest']);
    const section = await servicesOver(world).nextMonth(STUDENT, { enrollmentId: ENROLLMENT });
    expect(section.times.map(({ slotId }) => slotId)).toEqual([THU, SAT]);
  });

  it('guards (3): a swap undone, not accepted, an add, another enrollment’s or unknown (next_return_not_returnable)', async () => {
    const cases: Partial<TimeRequestRow>[] = [
      { undoneAt: new Date('2026-08-20T10:00:00.000Z') },
      { state: 'refused' },
      { kind: 'next_add', replacedEnrollmentSlotId: null, replacedSlotId: null },
      { enrollmentId: id(99) },
      { id: id(98) },
    ];
    for (const more of cases) {
      const world = swappedWorld(more);
      await expectRefused(world, servicesOver(world).sendNext(STUDENT, RETURN, live(world)), [
        'CONFLICT',
        'next_return_not_returnable',
      ]);
    }
  });

  it('guards (3): the old time not the one proposed, or no longer offered (swap_time_not_offered)', async () => {
    const other = swappedWorld();
    await expectRefused(
      other,
      servicesOver(other).sendNext(STUDENT, { ...RETURN, proposedSlotId: MON }, live(other)),
      ['CONFLICT', 'swap_time_not_offered'],
    );
    const gone = swappedWorld();
    gone.slots = gone.slots.map((one) => (one.id === TUE ? { ...one, isActive: false } : one));
    await expectRefused(gone, servicesOver(gone).sendNext(STUDENT, RETURN, live(gone)), [
      'CONFLICT',
      'swap_time_not_offered',
    ]);
  });

  it('guards (3): the old time held by another enrollment (SLOT_TAKEN)', async () => {
    const world = swappedWorld();
    world.taken.add(TUE);
    await expectRefused(world, servicesOver(world).sendNext(STUDENT, RETURN, live(world)), [
      'SLOT_TAKEN',
      TUE,
    ]);
  });

  it('guards (3): the teacher, past the cut-off, the swap switch off, another open request, the count', async () => {
    const teacher = swappedWorld();
    await expectRefused(teacher, servicesOver(teacher).sendNext(TEACHER, RETURN, live(teacher)), [
      'CONFLICT',
      'next_return_student_only',
    ]);
    const late = swappedWorld();
    late.now = CUTOFF_AT;
    await expectRefused(late, servicesOver(late).sendNext(STUDENT, RETURN, live(late)), [
      'CONFLICT',
      'next_month_cutoff_passed',
    ]);
    const off = swappedWorld();
    off.values.time_change_swap_enabled = 0;
    await expectRefused(off, servicesOver(off).sendNext(STUDENT, RETURN, live(off)), [
      'CONFLICT',
      'feature_off',
    ]);
    const open = swappedWorld();
    await withReturn(open);
    await expectRefused(open, servicesOver(open).sendNext(STUDENT, RETURN, live(open)), [
      'CONFLICT',
      'time_request_open',
    ]);
    const counted = swappedWorld();
    counted.counted = [new Date('2026-08-19T09:00:00.000Z'), new Date('2026-08-20T09:00:00.000Z')];
    expect(
      (await refusalOf(servicesOver(counted).sendNext(STUDENT, RETURN, live(counted))))[1],
    ).toBe('time_request_wait');
  });

  it('accept re-checks under the locks: the swap undone meanwhile, or the old time deactivated (race 6), writes nothing', async () => {
    const undone = swappedWorld();
    await withReturn(undone);
    undone.requests = undone.requests.map((one) =>
      one.id === SWAPPED ? { ...one, undoneAt: NOW } : one,
    );
    await expectRefused(undone, servicesOver(undone).accept(TEACHER, ACCEPT, live(undone)), [
      'CONFLICT',
      'next_return_not_returnable',
    ]);
    const gone = swappedWorld();
    await withReturn(gone);
    gone.slots = gone.slots.map((one) => (one.id === TUE ? { ...one, isActive: false } : one));
    await expectRefused(gone, servicesOver(gone).accept(TEACHER, ACCEPT, live(gone)), [
      'CONFLICT',
      'swap_time_not_offered',
    ]);
  });

  it('an edit of a return is refused (its one time is the old one)', async () => {
    const world = swappedWorld();
    await withReturn(world);
    await expectRefused(
      world,
      servicesOver(world).edit(
        STUDENT,
        { requestId: REQUEST, proposedSlotId: MON, idempotencyKey: KEY },
        live(world),
      ),
      ['CONFLICT', 'swap_time_not_offered'],
    );
  });

  it('auto-closes (4): the old time deactivated (closed_time_inactive), the renewal switch off (closed_renewal_off)', async () => {
    const gone = swappedWorld();
    await withReturn(gone);
    gone.slots = gone.slots.map((one) => (one.id === TUE ? { ...one, isActive: false } : one));
    expect(await servicesOver(gone).step(REQUEST)).toBe('closed_time_inactive');
    expect(gone.accepted).toHaveLength(1);
    const off = swappedWorld();
    await withReturn(off);
    off.source = { ...off.source!, renewalEnabled: false };
    expect(await servicesOver(off).step(REQUEST)).toBe('closed_renewal_off');
  });

  it('removing the new time (5) is refused while a return is open (time_request_open); another time is not', async () => {
    const world = swappedWorld();
    await withReturn(world);
    await expectRefused(
      world,
      servicesOver(world).nextLeaving(STUDENT, {
        enrollmentId: ENROLLMENT,
        leavingSlotIds: [THU],
        idempotencyKey: KEY,
      }),
      ['CONFLICT', 'time_request_open'],
    );
    const section = await servicesOver(world).nextLeaving(STUDENT, {
      enrollmentId: ENROLLMENT,
      leavingSlotIds: [SAT],
      idempotencyKey: KEY,
    });
    expect(section.leaving).toEqual([SAT]);
  });

  it('the section lists the accepted swaps a student may return from; none once undone', async () => {
    const world = swappedWorld();
    const section = await servicesOver(world).nextMonth(STUDENT, { enrollmentId: ENROLLMENT });
    expect(section.returnable).toEqual([
      {
        requestId: SWAPPED,
        from: { slotId: TUE, dayOfWeek: 2, startTimeLocal: '18:00' },
        to: { slotId: THU, dayOfWeek: 4, startTimeLocal: '18:00' },
      },
    ]);
    await withReturn(world);
    await servicesOver(world).accept(TEACHER, ACCEPT, live(world));
    expect(
      (await servicesOver(world).nextMonth(STUDENT, { enrollmentId: ENROLLMENT })).returnable,
    ).toEqual([]);
  });
});

// 006:T048 (R4; SRS DEC-139; the owner's two answers of 2026-12-15): the next month's add and swap to
// a time shorter than the enrollment's hour, as the mid-subscription swap's.
describe('the next month with a time shorter than the sessions (006:T048)', () => {
  const THU_NEXT = id(31); // Thursday 18:30
  const ANSWER = { requestId: REQUEST, idempotencyKey: KEY };
  function shortWorld(): World {
    const world = newWorld();
    world.slots = [
      ...world.slots.map((one) => (one.id === THU ? { ...one, durationMinutes: 30 } : one)),
      slot(THU_NEXT, 4, '18:30:00', { durationMinutes: 30 }),
    ];
    return world;
  }
  const listed = async (world: World) => {
    const { times } = await servicesOver(world).nextOptions(STUDENT, {
      enrollmentId: ENROLLMENT,
      kind: 'next_add',
    });
    return times.map(({ slotId }) => slotId);
  };

  it.each([
    ['an add', ADD],
    ['a swap', SWAP],
  ])(
    'takes %s to it while the minutes after it are free, and refuses time_cannot_stretch when not',
    async (_name, input) => {
      const free = shortWorld();
      expect(await listed(free)).toContain(THU);
      const { request } = await servicesOver(free).sendNext(STUDENT, input, live(free));
      expect(request.proposed?.slotId).toBe(THU);
      const world = shortWorld();
      world.taken = new Set([THU_NEXT]);
      expect(await listed(world)).not.toContain(THU);
      await expectRefused(world, servicesOver(world).sendNext(STUDENT, input, live(world)), [
        'CONFLICT',
        'time_cannot_stretch',
      ]);
      expect(world.lines.at(-1)?.[0]).toMatchObject({ slotId: THU });
    },
  );

  it('checks again at the acceptance', async () => {
    const world = shortWorld();
    await withOpen(world);
    world.taken = new Set([THU_NEXT]);
    await expectRefused(world, servicesOver(world).accept(TEACHER, ANSWER, live(world)), [
      'CONFLICT',
      'time_cannot_stretch',
    ]);
  });

  it('the switch off: not listed and refused swap_time_not_offered, an open one still acceptable', async () => {
    const world = shortWorld();
    await withOpen(world);
    world.values['offer_stretch_enabled'] = 0;
    const { request } = await servicesOver(world).accept(TEACHER, ANSWER, live(world));
    expect(request.state).toBe('accepted');
    const off = shortWorld();
    off.values['offer_stretch_enabled'] = 0;
    expect(await listed(off)).not.toContain(THU);
    expect(await listed(off)).toContain(MON);
    await expectRefused(off, servicesOver(off).sendNext(STUDENT, ADD, live(off)), [
      'CONFLICT',
      'swap_time_not_offered',
    ]);
  });
});
