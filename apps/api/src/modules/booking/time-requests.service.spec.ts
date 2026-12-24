// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-123, DEC-125; FR-774 to FR-786; owner-
// decisions §C1, §C3; the reviewer's addition of 2026-12-03, the parties' overlap check): the time
// requests over a recorded store. Every case asserts what is written and what is refused, each
// refusal with its cause, nothing written and one line of ids and its reason. The same over the real
// tables, the races and the locks, is `tests/db-integrity/time-requests.spec.ts`'s.
import type { TimeRequestSendInput } from '@ijazah/contracts';
import {
  addHours,
  addMinutes,
  type DayOfWeek,
  localDateIn,
  resolveOccurrences,
} from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { publisherOn } from '../../platform/live/live-publisher.js';
import type { SlotRow } from '../catalog/index.js';
import type { SessionTime, SwapSession, SwapSessionMove } from '../sessions/index.js';
import type { EnrollmentTime } from './enrollment-slots.repository.js';
import type {
  AcceptedNextRow,
  AcceptedSwapRow,
  RequestEnrollment,
  TimeRequestRow,
} from './time-requests.repository.js';
import {
  createTimeRequestAdmin,
  createTimeRequests,
  type TimeRequestDependencies,
  type TimeRequestStore,
} from './time-requests.service.js';

const id = (n: number) => `0199d0a0-0000-7000-8000-0000000e${String(n).padStart(4, '0')}`;
const STUDENT = id(1);
const TEACHER = id(2);
const STRANGER = id(3);
const ENROLLMENT = id(10);
const SAT = id(21); // a current time, Saturday 18:00
const TUE = id(22); // the time replaced, Tuesday 18:00
const THU = id(23); // the teacher's free Thursday 18:00
const THU_LATE = id(24); // inactive
const RIYADH = id(25); // another zone
const SAT_LATE = id(26); // Saturday 20:00, a current time's day
const TUE_LATE = id(27); // Tuesday 20:00, the replaced time's day
const TUE_NIGHT = id(28); // Tuesday 23:30, its sessions ending on Wednesday
const WED_ZERO = id(29); // Wednesday 00:00
const REQUEST = id(30);
const ADMIN = id(40);
const KEY = 'time-request-key-0001';
const TZ = 'Africa/Cairo';
// Monday 3 August 2026, 10:00 UTC (13:00 in Cairo).
const NOW = new Date('2026-08-03T10:00:00.000Z');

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
  slot(TUE_NIGHT, 2, '23:30:00'),
  slot(WED_ZERO, 3, '00:00:00'),
];

/** Month 1 from Saturday 1 August: Saturdays and Tuesdays 18:00, eight sessions. */
function monthOne(tuesday = '18:00:00'): SwapSession[] {
  const sat = resolveOccurrences(
    { dayOfWeek: 6, startTimeLocal: '18:00:00', durationMinutes: 60, timezone: TZ },
    { fromLocalDate: '2026-08-01', count: 4 },
  );
  const tue = resolveOccurrences(
    { dayOfWeek: 2 as DayOfWeek, startTimeLocal: tuesday, durationMinutes: 60, timezone: TZ },
    { fromLocalDate: '2026-08-04', count: 4 },
  );
  return [...sat, ...tue]
    .toSorted((one, other) => one.startsAt.localeCompare(other.startsAt))
    .map((occurrence, index) => ({
      id: `s${index + 2}`,
      programmeMonth: 1,
      sequenceNumber: index + 2,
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
  times: EnrollmentTime[];
  requests: TimeRequestRow[];
  /** 006:T043/T044 (lane h, Q-f1): the accepted swaps, oldest first. */
  swaps: AcceptedSwapRow[];
  /** PR #167 r1 Minor 1: the accepted, not undone, next-month changes; none unless set. */
  nextAccepted?: AcceptedNextRow[];
  counted: Date[];
  /** 006:T048: the teacher's slots when a case shortens one. */
  slots?: readonly SlotRow[];
  /** 006:T048: `offer_stretch_enabled`; on when unset. */
  stretch?: 0 | 1;
  taken: Set<string>;
  busy: SessionTime[];
  /** The owner's answer 9: each busy read's window and the enrollment it leaves out. */
  busyReads: { from: string; to: string; except: string }[];
  sessions: SwapSession[];
  pending: Set<string>;
  complaint: string | null;
  suspended: boolean;
  swapEnabled: number;
  /** Round 3 (Q-h3 (b)): `time_swap_start_hours` as an administrator set it later; 24 when unset. */
  swapStartHours?: number;
  /** Every lock and write, in order. */
  calls: unknown[][];
  lines: [Readonly<Record<string, unknown>>, string][];
  warnings: [Readonly<Record<string, unknown>>, string][];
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
    requests: [],
    swaps: [],
    counted: [],
    taken: new Set(),
    busy: [],
    busyReads: [],
    sessions: monthOne(),
    pending: new Set(),
    complaint: null,
    suspended: false,
    swapEnabled: 1,
    calls: [],
    lines: [],
    warnings: [],
    signals: [],
    told: [],
  };
}

const TX = { tx: true } as unknown as Transaction;

function servicesOver(world: World, { writer = true } = {}) {
  const store: TimeRequestStore = {
    enrollmentOf: async (_tx, enrollmentId) =>
      enrollmentId === world.enrollment.id ? { ...world.enrollment } : null,
    requestOf: async (_tx, requestId) => world.requests.find((one) => one.id === requestId) ?? null,
    openRequestOf: async () => world.requests.find(({ state }) => state === 'open') ?? null,
    countedTimes: async () => world.counted,
    acceptedSwaps: async () => world.swaps,
    currentTimes: async () => world.times.filter(({ replacedAt }) => replacedAt === null),
    // 006:T043/T044 (lane h, Q-f1): the replaced times still held at the clock.
    heldTimes: async () =>
      world.times.filter(
        ({ replacedAt, heldUntilAt }) =>
          replacedAt !== null &&
          heldUntilAt !== null &&
          heldUntilAt.getTime() > world.now.getTime(),
      ),
    // 006:T042 (rule d): the next month's removal, which no case here reaches.
    markLeaving: async () => {
      throw new Error('time-requests spec: markLeaving is not reached');
    },
    // Finding 3 (a1) (rule d): the next month's undo, which no case here reaches.
    undoNextChange: async () => {
      throw new Error('time-requests spec: undoNextChange is not reached');
    },
    undoneNextChanges: async () => [],
    insertTimes: async (_tx, enrollmentId, times) => {
      world.calls.push(['insertTimes', enrollmentId, times]);
      for (const time of times) {
        world.times.push({
          id: id(60 + world.times.length),
          enrollmentId,
          ...time,
          replacedAt: null,
          heldUntilAt: null,
          leavesAt: null,
        });
      }
    },
    teacherSlots: async () => world.slots ?? SLOTS,
    // 006:T048: the slots others use now, as `slotTaken` says of one.
    teacherWeekOf: async () => ({
      slots: world.slots ?? SLOTS,
      occupancy: new Map([...world.taken].map((one) => [one, { kind: 'taken' as const }])),
      makeupTimes: [],
    }),
    slotTaken: async (_tx, slotId) => world.taken.has(slotId),
    busyBetween: async (_tx, _parties, { from, to }, except) => {
      world.busyReads.push({ from: from.toISOString(), to: to.toISOString(), except });
      return world.busy;
    },
    sessionsOf: async () => world.sessions,
    pendingCancellations: async () => world.pending,
    openComplaint: async () => world.complaint,
    suspended: async () => world.suspended,
    lockRows: async (_tx, table, ids) => {
      world.calls.push(['lock', table, [...ids]]);
    },
    lockSessions: async (_tx, ids) => {
      world.calls.push(['lock', 'sessions', [...ids].sort()]);
    },
    moveSessions: async (_tx, moves: readonly SwapSessionMove[]) => {
      world.calls.push([
        'moveSessions',
        moves.map(({ sessionId, dateLocal }) => [sessionId, dateLocal]),
      ]);
      return moves.length;
    },
    insertRequest: async (_tx, row) => {
      world.calls.push(['insertRequest', row]);
      world.requests.push({
        id: REQUEST,
        enrollmentId: row.enrollmentId,
        sentBy: row.sentBy,
        kind: 'swap',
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
        returnsRequestId: null,
        undoneAt: null,
        createdAt: row.createdAt,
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
      const was = world.requests[index]!;
      world.requests[index] = {
        ...was,
        state: close.state,
        closedAt: close.at,
        isCounted: close.isCounted ?? was.isCounted,
      };
      return true;
    },
    pause: async (_tx, requestId, at) => {
      world.calls.push(['pause', requestId, at]);
      return true;
    },
    restart: async (_tx, requestId, answerDueAt) => {
      world.calls.push(['restart', requestId, answerDueAt]);
      return true;
    },
    returnRequest: async (_tx, requestId, returned) => {
      world.calls.push(['returnRequest', requestId, returned]);
      return true;
    },
    replaceTime: async (_tx, enrollmentSlotId, replaced) => {
      world.calls.push(['replaceTime', enrollmentSlotId, replaced]);
      const index = world.times.findIndex(({ id: one }) => one === enrollmentSlotId);
      world.times[index] = {
        ...world.times[index]!,
        replacedAt: replaced.at,
        heldUntilAt: replaced.heldUntilAt,
      };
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
    // 006:T042 (lane e2): the next month's reads, unused by the swap's cases.
    renewalSource: async () => null,
    acceptedNextChanges: async () => world.nextAccepted ?? [],
    packageOf: async () => null,
  };
  const values: Readonly<Record<string, number>> = {
    time_request_answer_hours: 48,
    time_swap_start_hours: 24,
    time_request_count: 2,
    time_request_wait_days: 7,
    time_request_grace_minutes: 10,
    slot_release_buffer_weeks: 0,
  };
  const dependencies: TimeRequestDependencies = {
    idempotency: {
      run: async (_request: unknown, effect: (tx: Transaction) => Promise<unknown>) => effect(TX),
      runOn: async (
        tx: Transaction,
        _request: unknown,
        effect: (tx: Transaction) => Promise<unknown>,
      ) => ({ outcome: await effect(tx), replayed: false }),
    } as unknown as TimeRequestDependencies['idempotency'],
    transactions: { run: (work) => work(TX) },
    settings: {
      read: async (key: string) =>
        key === 'offer_stretch_enabled'
          ? (world.stretch ?? 1)
          : key === 'time_change_swap_enabled'
            ? world.swapEnabled
            : key === 'time_swap_start_hours' && world.swapStartHours !== undefined
              ? world.swapStartHours
              : values[key],
    } as unknown as TimeRequestDependencies['settings'],
    log: {
      info: (fields, message) => world.lines.push([fields, message]),
      warn: (fields, message) => world.warnings.push([fields, message]),
    },
    clock: async () => world.now,
    store,
    // 005:T054 (rule d): the notifications' writer.
    ...(writer
      ? {
          notices: {
            record: async (tx, notice) => {
              world.told.push([notice, publisherOn(tx) !== undefined]);
            },
          },
        }
      : {}),
  };
  return {
    ...createTimeRequests({ ...dependencies, idempotency: { run: dependencies.idempotency.run! } }),
    ...createTimeRequestAdmin({
      ...dependencies,
      idempotency: { runOn: dependencies.idempotency.runOn! },
    }),
  };
}

const live = (world: World) =>
  ({
    afterCommit: (to: readonly string[], event: unknown) => world.signals.push([to, event]),
  }) as never;

const SEND: TimeRequestSendInput = {
  enrollmentId: ENROLLMENT,
  replacedSlotId: TUE,
  proposedSlotId: THU,
  idempotencyKey: KEY,
};

/** The refusal `act` throws: its code and its cause. */
async function refusalOf(act: Promise<unknown>): Promise<[string, string | undefined]> {
  try {
    await act;
  } catch (error: unknown) {
    if (!(error instanceof DomainError)) throw error;
    return [
      error.code,
      error.details?.find(({ path }) => path !== 'cause' && path !== 'nextAllowedAt')?.code ??
        error.details?.[0]?.code,
    ];
  }
  throw new Error('expected a refusal');
}

const writes = (world: World) =>
  world.calls.filter(([kind]) => kind !== 'lock').map(([kind]) => kind);

/** A world with the student's request open, sent at `sentAt`. */
async function withOpen(world: World, sentAt: Date = NOW): Promise<void> {
  world.now = sentAt;
  await servicesOver(world).send(STUDENT, SEND, live(world));
  world.calls.length = 0;
  world.lines.length = 0;
  world.signals.length = 0;
  world.told.length = 0;
}

// 005:T054 (SRS DEC-201): the party who must answer a swap is told, once, on the request's own list.
describe('005:T054 time_request_received: a swap in the running month', () => {
  const told = (userId: string) => [
    [{ userId, type: 'time_request_received', payload: { enrollmentId: ENROLLMENT } }, true],
  ];

  it.each([
    ['the student’s to the teacher', STUDENT, TEACHER],
    ['the teacher’s to the student', TEACHER, STUDENT],
  ])('tells %s, and nobody else', async (_name, sender, answers) => {
    const world = newWorld();
    await servicesOver(world).send(sender, SEND, live(world));
    expect(world.told).toEqual(told(answers));
  });

  it('tells of one sent while a party is suspended, its window paused', async () => {
    const world = newWorld();
    world.suspended = true;
    await servicesOver(world).send(TEACHER, SEND, live(world));
    expect(world.told).toEqual(told(STUDENT));
  });

  it('a refused send tells nobody', async () => {
    const world = newWorld();
    world.swapEnabled = 0;
    await refusalOf(servicesOver(world).send(STUDENT, SEND, live(world)));
    expect(world.told).toEqual([]);
  });

  it('an edit, a withdrawal, an acceptance and a refusal tell nobody', async () => {
    const ACT = { requestId: REQUEST, idempotencyKey: KEY };
    const acts = [
      (world: World) =>
        servicesOver(world).edit(STUDENT, { ...ACT, proposedSlotId: TUE_LATE }, live(world)),
      (world: World) => servicesOver(world).withdraw(STUDENT, ACT, live(world)),
      (world: World) => servicesOver(world).accept(TEACHER, ACT, live(world)),
      (world: World) => servicesOver(world).refuse(TEACHER, ACT, live(world)),
    ];
    for (const act of acts) {
      const world = newWorld();
      await withOpen(world);
      await act(world);
      expect(world.told).toEqual([]);
    }
  });

  it('with no writer bound the request is sent all the same', async () => {
    const world = newWorld();
    const { request } = await servicesOver(world, { writer: false }).send(
      STUDENT,
      SEND,
      live(world),
    );
    expect(request.state).toBe('open');
  });
});

describe('006:T041 programme.timeRequests.send', () => {
  it('writes the open request, its window the send plus 48 h, keyed, and signals both parties', async () => {
    const world = newWorld();
    const { request } = await servicesOver(world).send(STUDENT, SEND, live(world));
    expect(request).toMatchObject({
      state: 'open',
      sentBy: 'student',
      replaced: { slotId: TUE, dayOfWeek: 2, startTimeLocal: '18:00' },
      proposed: { slotId: THU, dayOfWeek: 4, startTimeLocal: '18:00' },
      answerDueAt: new Date(addHours(NOW, 48)).toISOString(),
      pausedAt: null,
      graceEndsAt: new Date(addMinutes(NOW, 10)).toISOString(),
    });
    expect(world.signals).toEqual([
      [[STUDENT, TEACHER], { type: 'enrollment', enrollmentId: ENROLLMENT }],
    ]);
    expect(world.lines.at(-1)?.[0]).toMatchObject({ reason: 'sent' });
  });

  it('locks both accounts, the proposed slot, the programme, then the enrollment', async () => {
    const world = newWorld();
    await servicesOver(world).send(STUDENT, SEND, live(world));
    expect(world.calls.filter(([kind]) => kind === 'lock')).toEqual([
      ['lock', 'users', [STUDENT, TEACHER].sort()],
      ['lock', 'availability_slots', [THU]],
      ['lock', 'programmes', [ENROLLMENT]],
      ['lock', 'enrollments', [ENROLLMENT]],
    ]);
  });

  it('pauses the window from the start while a party is suspended (DEC-125)', async () => {
    const world = newWorld();
    world.suspended = true;
    const { request } = await servicesOver(world).send(TEACHER, SEND, live(world));
    expect(request).toMatchObject({
      sentBy: 'teacher',
      answerDueAt: null,
      pausedAt: NOW.toISOString(),
    });
  });

  it('answers NOT_FOUND to anyone but the two parties, writing nothing', async () => {
    const world = newWorld();
    expect(await refusalOf(servicesOver(world).send(STRANGER, SEND, live(world)))).toEqual([
      'NOT_FOUND',
      undefined,
    ]);
    expect(writes(world)).toEqual([]);
    expect(world.lines).toEqual([
      [
        { userId: STRANGER, enrollmentId: ENROLLMENT, reason: 'not_found' },
        'A time request was refused',
      ],
    ]);
  });

  it.each([
    [
      'feature_off',
      (world: World) => {
        world.swapEnabled = 0;
      },
    ],
    [
      'not_in_subscription',
      (world: World) => {
        world.enrollment = { ...world.enrollment, programmeState: 'offered' };
      },
    ],
    [
      'not_in_subscription',
      (world: World) => {
        world.enrollment = { ...world.enrollment, status: 'completed' };
      },
    ],
  ] as const)('refuses %s, writing nothing', async (cause, arrange) => {
    const world = newWorld();
    arrange(world);
    expect(await refusalOf(servicesOver(world).send(STUDENT, SEND, live(world)))).toEqual([
      'CONFLICT',
      cause,
    ]);
    expect(writes(world)).toEqual([]);
    expect(world.lines.at(-1)?.[0]).toMatchObject({ reason: cause });
  });

  it('refuses a second open request (time_request_open)', async () => {
    const world = newWorld();
    await withOpen(world);
    expect(await refusalOf(servicesOver(world).send(TEACHER, SEND, live(world)))).toEqual([
      'CONFLICT',
      'time_request_open',
    ]);
    expect(writes(world)).toEqual([]);
  });

  it('refuses after the party’s count, with the date it may send again (time_request_wait)', async () => {
    const world = newWorld();
    world.counted = [new Date('2026-07-31T10:00:00.000Z'), new Date('2026-08-01T10:00:00.000Z')];
    try {
      await servicesOver(world).send(STUDENT, SEND, live(world));
      throw new Error('expected a refusal');
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).details).toEqual([
        { path: 'cause', code: 'time_request_wait' },
        { path: 'nextAllowedAt', code: '2026-08-08T10:00:00.000Z' },
      ]);
    }
    expect(writes(world)).toEqual([]);
  });

  it.each([
    ['time_not_held', { replacedSlotId: THU }],
    ['swap_time_not_offered', { proposedSlotId: THU_LATE }],
    ['swap_time_not_offered', { proposedSlotId: SAT }],
    ['swap_time_not_offered', { proposedSlotId: id(99) }],
    ['weekly_times_mixed_zones', { proposedSlotId: RIYADH }],
    ['weekly_times_same_day', { proposedSlotId: SAT_LATE }],
  ] as const)('refuses %s, writing nothing', async (cause, change) => {
    const world = newWorld();
    expect(
      await refusalOf(servicesOver(world).send(STUDENT, { ...SEND, ...change }, live(world))),
    ).toEqual(['CONFLICT', cause]);
    expect(writes(world)).toEqual([]);
  });

  // PR #167 r1 Minor 1 (Saif): a time an accepted next-month swap already replaces is not swapped
  // mid-month, or the next month would drop that change silently (`nextMonthTimesOf`).
  it('refuses open_matter on a time an accepted next-month swap replaces, writing nothing', async () => {
    const world = newWorld();
    world.nextAccepted = [
      { requestId: id(41), kind: 'next_swap', replacedSlotId: TUE, proposedSlotId: SAT_LATE },
    ];
    expect(await refusalOf(servicesOver(world).send(STUDENT, SEND, live(world)))).toEqual([
      'CONFLICT',
      'open_matter',
    ]);
    expect(writes(world)).toEqual([]);
  });

  it('sends where the accepted next-month change is an add, or a swap of another time', async () => {
    for (const change of [
      { requestId: id(41), kind: 'next_add', replacedSlotId: null, proposedSlotId: SAT_LATE },
      { requestId: id(42), kind: 'next_swap', replacedSlotId: SAT, proposedSlotId: SAT_LATE },
    ] as const) {
      const world = newWorld();
      world.nextAccepted = [change];
      const { request } = await servicesOver(world).send(STUDENT, SEND, live(world));
      expect(request.state).toBe('open');
    }
  });

  it('counts the replaced time’s day as free (§C1 10)', async () => {
    const world = newWorld();
    const { request } = await servicesOver(world).send(
      STUDENT,
      { ...SEND, proposedSlotId: TUE_LATE },
      live(world),
    );
    expect(request.proposed.slotId).toBe(TUE_LATE);
  });

  it('refuses SLOT_TAKEN, with the slot’s id, when another enrollment, hold or request uses it', async () => {
    const world = newWorld();
    world.taken.add(THU);
    expect(await refusalOf(servicesOver(world).send(STUDENT, SEND, live(world)))).toEqual([
      'SLOT_TAKEN',
      THU,
    ]);
    expect(writes(world)).toEqual([]);
    expect(world.lines.at(-1)?.[0]).toMatchObject({ slotId: THU, reason: 'slot_taken' });
  });

  it.each(['student', 'teacher'])(
    'refuses SLOT_TAKEN when the %s has another session at a moved session’s new time (the booking’s overlap check)',
    async () => {
      const world = newWorld();
      // Thursday 13 August 18:00 Cairo, where Tuesday 11's session would move.
      world.busy = [
        {
          startsAt: new Date('2026-08-13T15:30:00.000Z'),
          endsAt: new Date('2026-08-13T16:30:00.000Z'),
        },
      ];
      expect(await refusalOf(servicesOver(world).send(STUDENT, SEND, live(world)))).toEqual([
        'SLOT_TAKEN',
        THU,
      ]);
      expect(writes(world)).toEqual([]);
      expect(world.lines.at(-1)?.[0]).toMatchObject({ slotId: THU, reason: 'sessions_overlap' });
    },
  );

  // The owner's answer 9 (2026-12-15; red first): with no session to move the check was skipped.
  it('checks a swap that moves no session on its time’s next occurrence from the swap’s start, its own enrollment left out', async () => {
    const world = newWorld();
    world.sessions = world.sessions.map((session) => ({ ...session, status: 'done' as const }));
    const [next] = resolveOccurrences(
      { dayOfWeek: 4, startTimeLocal: '18:00:00', durationMinutes: 60, timezone: TZ },
      { fromLocalDate: localDateIn(new Date(addHours(world.now, 24)), TZ), count: 1 },
    );
    const startsAt = new Date(next!.startsAt);
    const endsAt = new Date(next!.endsAt);
    world.busy = [{ startsAt, endsAt }];
    expect(await refusalOf(servicesOver(world).send(STUDENT, SEND, live(world)))).toEqual([
      'SLOT_TAKEN',
      THU,
    ]);
    expect(writes(world)).toEqual([]);
    expect(world.busyReads).toEqual([
      { from: startsAt.toISOString(), to: endsAt.toISOString(), except: ENROLLMENT },
    ]);
  });

  it('does not count a moved session’s own place as a clash (Tuesday 23:30 to Wednesday 00:00)', async () => {
    const world = newWorld();
    world.enrollment = { ...world.enrollment, slotId: TUE_NIGHT };
    world.times[0] = { ...world.times[0]!, slotId: TUE_NIGHT };
    world.sessions = monthOne('23:30:00');
    // The parties' sessions as the overlap read answers them: the enrollment's own, at their places.
    world.busy = world.sessions.map(({ startsAt, endsAt }) => ({ startsAt, endsAt }));
    const { request } = await servicesOver(world).send(
      STUDENT,
      { ...SEND, replacedSlotId: TUE_NIGHT, proposedSlotId: WED_ZERO },
      live(world),
    );
    expect(request.state).toBe('open');
  });
});

describe('006:T041 edit and withdraw (the sender, DEC-125)', () => {
  it('edits within the grace minutes', async () => {
    const world = newWorld();
    await withOpen(world);
    world.now = new Date(addMinutes(NOW, 9));
    const { request } = await servicesOver(world).edit(
      STUDENT,
      { requestId: REQUEST, proposedSlotId: TUE_LATE, idempotencyKey: KEY },
      live(world),
    );
    expect(request.proposed.slotId).toBe(TUE_LATE);
  });

  it('refuses an edit after the grace minutes (time_request_grace_passed)', async () => {
    const world = newWorld();
    await withOpen(world);
    world.now = new Date(addMinutes(NOW, 10));
    expect(
      await refusalOf(
        servicesOver(world).edit(
          STUDENT,
          { requestId: REQUEST, proposedSlotId: TUE_LATE, idempotencyKey: KEY },
          live(world),
        ),
      ),
    ).toEqual(['CONFLICT', 'time_request_grace_passed']);
    expect(writes(world)).toEqual([]);
  });

  it('refuses the other party’s edit or withdrawal (time_request_other)', async () => {
    const world = newWorld();
    await withOpen(world);
    const services = servicesOver(world);
    expect(
      await refusalOf(
        services.withdraw(TEACHER, { requestId: REQUEST, idempotencyKey: KEY }, live(world)),
      ),
    ).toEqual(['CONFLICT', 'time_request_other']);
    expect(writes(world)).toEqual([]);
  });

  it('withdraws uncounted within the grace minutes, and counted after them', async () => {
    const world = newWorld();
    await withOpen(world);
    world.now = new Date(addMinutes(NOW, 9));
    await servicesOver(world).withdraw(
      STUDENT,
      { requestId: REQUEST, idempotencyKey: KEY },
      live(world),
    );
    expect(world.calls.find(([kind]) => kind === 'closeRequest')?.[2]).toMatchObject({
      state: 'withdrawn',
      cause: 'withdrawn',
      isCounted: false,
    });
    const later = newWorld();
    await withOpen(later);
    later.now = new Date(addMinutes(NOW, 10));
    await servicesOver(later).withdraw(
      STUDENT,
      { requestId: REQUEST, idempotencyKey: KEY },
      live(later),
    );
    expect(later.calls.find(([kind]) => kind === 'closeRequest')?.[2]).toMatchObject({
      state: 'withdrawn',
      cause: 'withdrawn',
      isCounted: true,
    });
  });

  it('answers NOT_FOUND for a request of an enrollment the caller is no party of', async () => {
    const world = newWorld();
    await withOpen(world);
    expect(
      await refusalOf(
        servicesOver(world).withdraw(
          STRANGER,
          { requestId: REQUEST, idempotencyKey: KEY },
          live(world),
        ),
      ),
    ).toEqual(['NOT_FOUND', undefined]);
  });
});

describe('006:T041 accept and refuse (the other party)', () => {
  const action = { requestId: REQUEST, idempotencyKey: KEY };

  it('refuses one’s own request (time_request_own)', async () => {
    const world = newWorld();
    await withOpen(world);
    expect(await refusalOf(servicesOver(world).accept(STUDENT, action, live(world)))).toEqual([
      'CONFLICT',
      'time_request_own',
    ]);
    expect(writes(world)).toEqual([]);
  });

  it('refuses an answer while a suspension pauses the window (time_request_paused)', async () => {
    const world = newWorld();
    world.suspended = true;
    await withOpen(world);
    expect(await refusalOf(servicesOver(world).accept(TEACHER, action, live(world)))).toEqual([
      'CONFLICT',
      'time_request_paused',
    ]);
  });

  it('refuses an answer after the window (time_request_expired)', async () => {
    const world = newWorld();
    await withOpen(world);
    world.now = new Date(addHours(NOW, 48));
    expect(await refusalOf(servicesOver(world).refuse(TEACHER, action, live(world)))).toEqual([
      'CONFLICT',
      'time_request_expired',
    ]);
    expect(writes(world)).toEqual([]);
  });

  it('refuses: the request closed refused, nothing else written', async () => {
    const world = newWorld();
    await withOpen(world);
    const { request } = await servicesOver(world).refuse(TEACHER, action, live(world));
    expect(request.state).toBe('refused');
    expect(writes(world)).toEqual(['closeRequest']);
    // 006:T042 (§H 59 (2); red first): the receiver's refusal.
    expect(world.calls.find(([kind]) => kind === 'closeRequest')?.[2]).toMatchObject({
      state: 'refused',
      cause: 'refused_by_receiver',
    });
  });

  it('accepts: the moves inside their blocks from 24 h on, the old time held, the new at its position, the first time moved', async () => {
    const world = newWorld();
    await withOpen(world);
    const { request } = await servicesOver(world).accept(TEACHER, action, live(world));
    expect(request.state).toBe('accepted');
    expect(world.calls.find(([kind]) => kind === 'moveSessions')?.[1]).toEqual([
      ['s3', '2026-08-06'],
      ['s5', '2026-08-13'],
      ['s7', '2026-08-20'],
      ['s9', '2026-08-27'],
    ]);
    expect(world.calls.find(([kind]) => kind === 'replaceTime')).toEqual([
      'replaceTime',
      id(51),
      { at: NOW, heldUntilAt: null },
    ]);
    expect(world.calls.find(([kind]) => kind === 'insertTimes')?.[2]).toEqual([
      { slotId: THU, dayOfWeek: 4, position: 1 },
    ]);
    expect(world.calls.find(([kind]) => kind === 'moveFirstTime')).toEqual([
      'moveFirstTime',
      ENROLLMENT,
      TUE,
      THU,
    ]);
    expect(writes(world)).toEqual([
      'moveSessions',
      'replaceTime',
      'insertTimes',
      'moveFirstTime',
      'closeRequest',
    ]);
    // 006:T042 (§H 59 (2); red first).
    expect(world.calls.find(([kind]) => kind === 'closeRequest')?.[2]).toMatchObject({
      state: 'accepted',
      cause: 'accepted',
    });
  });

  it('locks in kernel.md’s order: accounts, slot, programme, enrollment, request, then the moved sessions', async () => {
    const world = newWorld();
    await withOpen(world);
    await servicesOver(world).accept(TEACHER, action, live(world));
    expect(world.calls.filter(([kind]) => kind === 'lock')).toEqual([
      ['lock', 'users', [STUDENT, TEACHER].sort()],
      ['lock', 'availability_slots', [THU]],
      ['lock', 'programmes', [ENROLLMENT]],
      ['lock', 'enrollments', [ENROLLMENT]],
      ['lock', 'enrollment_time_requests', [REQUEST]],
      ['lock', 'sessions', ['s3', 's5', 's7', 's9']],
    ]);
  });

  it('keeps a session with something open and holds the old time until it ends', async () => {
    const world = newWorld();
    world.pending.add('s5');
    await withOpen(world);
    await servicesOver(world).accept(TEACHER, action, live(world));
    const kept = world.sessions.find(({ id: one }) => one === 's5')!;
    expect(world.calls.find(([kind]) => kind === 'replaceTime')?.[2]).toEqual({
      at: NOW,
      heldUntilAt: kept.endsAt,
    });
  });

  it('refuses SLOT_TAKEN at the accept when a party took the new time meanwhile, writing nothing', async () => {
    const world = newWorld();
    await withOpen(world);
    world.busy = [
      {
        startsAt: new Date('2026-08-20T15:00:00.000Z'),
        endsAt: new Date('2026-08-20T16:00:00.000Z'),
      },
    ];
    expect(await refusalOf(servicesOver(world).accept(TEACHER, action, live(world)))).toEqual([
      'SLOT_TAKEN',
      THU,
    ]);
    expect(writes(world)).toEqual([]);
  });
});

describe('006:T041 the administrator’s cancel and return (§C3 23)', () => {
  const ACTION = { requestId: REQUEST, reason: 'طلب من الطالب', idempotencyKey: KEY };

  it('cancels an open request, its time freed, still counted', async () => {
    const world = newWorld();
    await withOpen(world);
    const { answer } = await servicesOver(world).cancelTimeRequest(TX, ADMIN, ACTION, live(world));
    expect(answer).toEqual({
      requestId: REQUEST,
      enrollmentId: ENROLLMENT,
      state: 'cancelled',
      returned: false,
    });
    expect(world.calls.find(([kind]) => kind === 'closeRequest')?.[2]).toEqual({
      state: 'cancelled',
      cause: 'cancelled_by_admin',
      at: NOW,
    });
  });

  it('refuses to cancel a closed request (time_request_not_open)', async () => {
    const world = newWorld();
    await withOpen(world);
    await servicesOver(world).refuse(
      TEACHER,
      { requestId: REQUEST, idempotencyKey: KEY },
      live(world),
    );
    world.calls.length = 0;
    expect(
      await refusalOf(servicesOver(world).cancelTimeRequest(TX, ADMIN, ACTION, live(world))),
    ).toEqual(['CONFLICT', 'time_request_not_open']);
    expect(writes(world)).toEqual([]);
  });

  it('returns a closed counted request to its sender’s count, with the reason', async () => {
    const world = newWorld();
    await withOpen(world);
    await servicesOver(world).refuse(
      TEACHER,
      { requestId: REQUEST, idempotencyKey: KEY },
      live(world),
    );
    const { answer } = await servicesOver(world).returnTimeRequest(TX, ADMIN, ACTION, live(world));
    expect(answer).toMatchObject({ state: 'refused', returned: true });
    expect(world.calls.find(([kind]) => kind === 'returnRequest')?.[2]).toEqual({
      adminId: ADMIN,
      reason: ACTION.reason,
      at: NOW,
    });
  });

  it.each([
    ['time_request_open', (world: World) => world],
    [
      'time_request_returned',
      (world: World) => {
        world.requests[0] = { ...world.requests[0]!, state: 'refused', returnedAt: NOW };
      },
    ],
    [
      'time_request_not_counted',
      (world: World) => {
        world.requests[0] = { ...world.requests[0]!, state: 'withdrawn', isCounted: false };
      },
    ],
  ] as const)('refuses a return: %s', async (cause, arrange) => {
    const world = newWorld();
    await withOpen(world);
    arrange(world);
    expect(
      await refusalOf(servicesOver(world).returnTimeRequest(TX, ADMIN, ACTION, live(world))),
    ).toEqual(['CONFLICT', cause]);
    expect(writes(world)).toEqual([]);
  });
});

describe('006:T041 the sweep (DEC-125; §C3 24)', () => {
  it('pauses an open request while a party is suspended, and restarts it in full on the restore', async () => {
    const world = newWorld();
    await withOpen(world);
    world.suspended = true;
    expect(await servicesOver(world).step(REQUEST)).toBe('paused');
    world.requests[0] = { ...world.requests[0]!, pausedAt: NOW, answerDueAt: null };
    world.suspended = false;
    world.now = new Date(addHours(NOW, 100));
    expect(await servicesOver(world).step(REQUEST)).toBe('restarted');
    expect(world.calls.find(([kind]) => kind === 'restart')?.[2]).toEqual(
      new Date(addHours(world.now, 48)),
    );
  });

  it('expires an unanswered request at the end of its window', async () => {
    const world = newWorld();
    await withOpen(world);
    world.now = new Date(addHours(NOW, 47));
    expect(await servicesOver(world).step(REQUEST)).toBe('none');
    world.now = new Date(addHours(NOW, 48));
    expect(await servicesOver(world).step(REQUEST)).toBe('expired');
    // 006:T042 (§H 59 (2); red first).
    expect(world.calls.find(([kind]) => kind === 'closeRequest')?.[2]).toMatchObject({
      state: 'expired',
      cause: 'expired',
      // 003:T155 (SRS DEC-191): nobody answered, so it is not counted against its sender.
      isCounted: false,
    });
  });

  it.each([
    [
      'closed_enrollment_ended',
      (world: World) => {
        world.enrollment = { ...world.enrollment, status: 'terminated_no_show' };
      },
    ],
    [
      'closed_time_inactive',
      (world: World) => {
        world.requests[0] = { ...world.requests[0]!, proposedSlotId: THU_LATE };
      },
    ],
  ] as const)('closes as refused: %s', async (action, arrange) => {
    const world = newWorld();
    await withOpen(world);
    arrange(world);
    expect(await servicesOver(world).step(REQUEST)).toBe(action);
    // 006:T042 (owner-decisions §H 59 (2); red first): the close's cause is the sweep's action.
    expect(world.calls.find(([kind]) => kind === 'closeRequest')?.[2]).toMatchObject({
      state: 'refused',
      cause: action,
    });
  });

  it('run twice, does what one run does', async () => {
    const world = newWorld();
    await withOpen(world);
    world.now = new Date(addHours(NOW, 48));
    const services = servicesOver(world);
    expect(await services.sweep(100)).toMatchObject({ expired: 1 });
    expect(await services.sweep(100)).toMatchObject({ expired: 0 });
    expect(world.calls.filter(([kind]) => kind === 'closeRequest')).toHaveLength(1);
  });
});

// 006:T043/T044 (B-MW lane h, Q-f1; owner-decisions §H 63): `programme.timeRequests.get` answers the
// enrollment's times with their slot ids (current in position order, then the replaced ones still
// held, with the end of the hold) and the last accepted swap with the instant it applies from (the
// accept plus `time_swap_start_hours`, 24 h here), so the phone shows the times, sends a swap, marks
// the old time's sessions and fades the student's own times. Written before the fields, red first.
// B-MW lane h, round 6 (the coordinator's item 1 after the return): «المتبقي لك: {left} من {total}».
describe('programme.timeRequests.get’s requests left of the live count', () => {
  it('answers the caller’s requests left in the cycle of time_request_count', async () => {
    const world = newWorld();
    const read = () => servicesOver(world).get(STUDENT, { enrollmentId: ENROLLMENT });
    expect((await read()).requests).toEqual({ left: 2, total: 2 });
    world.counted = [new Date('2026-08-01T10:00:00.000Z')];
    expect((await read()).requests).toEqual({ left: 1, total: 2 });
    world.counted = [new Date('2026-07-31T10:00:00.000Z'), new Date('2026-08-01T10:00:00.000Z')];
    expect((await read()).requests).toEqual({ left: 0, total: 2 });
  });
});

describe('006:T043/T044 programme.timeRequests.get’s times and last swap (Q-f1)', () => {
  // Accepted Monday 3 August 2026 at 10:00 UTC: Tuesday 18:00 → Thursday 18:00, the old time held
  // until the end of the last session left on it, Tuesday 4 August 19:00 in Cairo (16:00 UTC).
  const ACCEPTED_AT = NOW;
  const HELD_UNTIL = new Date('2026-08-04T16:00:00.000Z');

  function swapped(world: World): void {
    world.times = [
      { ...world.times[0]!, replacedAt: ACCEPTED_AT, heldUntilAt: HELD_UNTIL },
      world.times[1]!,
      {
        id: id(53),
        enrollmentId: ENROLLMENT,
        slotId: THU,
        dayOfWeek: 4,
        position: 1,
        replacedAt: null,
        heldUntilAt: null,
        leavesAt: null,
      },
    ];
    world.swaps = [{ requestId: REQUEST, fromSlotId: TUE, toSlotId: THU, at: ACCEPTED_AT }];
    // Round 3 (Q-h3 (b)): Tuesday 4 August stays on the old time; the rest moved to Thursday.
    world.sessions = [
      ...monthOne().filter(({ dateLocal }) => dateLocal <= '2026-08-04'),
      ...thursdays('2026-08-13', 3, 7),
    ];
  }

  /** `count` sessions on Thursday 18:00 from `from`, numbered from `first`. */
  function thursdays(from: string, count: number, first: number, isMakeup = false): SwapSession[] {
    return resolveOccurrences(
      { dayOfWeek: 4 as DayOfWeek, startTimeLocal: '18:00:00', durationMinutes: 60, timezone: TZ },
      { fromLocalDate: from, count },
    ).map((occurrence, index) => ({
      id: `thu${first + index}`,
      programmeMonth: 1,
      sequenceNumber: first + index,
      dateLocal: occurrence.requestedLocalDate,
      startTimeLocal: occurrence.requestedStartTimeLocal,
      startsAt: new Date(occurrence.startsAt),
      endsAt: new Date(occurrence.endsAt),
      status: 'scheduled',
      isMakeup,
      createdAt: new Date('2026-07-30T10:00:00.000Z'),
    }));
  }

  /** Thursday 13 August 2026, 18:00 in Cairo: the first session at the new time. */
  const FIRST_ON_THU = () => thursdays('2026-08-13', 1, 7)[0]!.startsAt.toISOString();

  it('answers the current times in position order, then the replaced one still held, with its end', async () => {
    const world = newWorld();
    swapped(world);
    world.now = new Date('2026-08-03T12:00:00.000Z');
    const answer = await servicesOver(world).get(STUDENT, { enrollmentId: ENROLLMENT });
    expect(answer.times).toEqual([
      { slotId: THU, dayOfWeek: 4, startTimeLocal: '18:00', position: 1, heldUntil: null },
      { slotId: SAT, dayOfWeek: 6, startTimeLocal: '18:00', position: 2, heldUntil: null },
      {
        slotId: TUE,
        dayOfWeek: 2,
        startTimeLocal: '18:00',
        position: 1,
        heldUntil: HELD_UNTIL.toISOString(),
      },
    ]);
  });

  it('answers the last accepted swap, applying from the first session at the new time, to either party', async () => {
    const world = newWorld();
    swapped(world);
    world.swaps = [
      {
        requestId: id(31),
        fromSlotId: SAT,
        toSlotId: SAT_LATE,
        at: new Date('2026-07-20T10:00:00Z'),
      },
      ...world.swaps,
    ];
    const expected = {
      requestId: REQUEST,
      from: { slotId: TUE, dayOfWeek: 2, startTimeLocal: '18:00' },
      to: { slotId: THU, dayOfWeek: 4, startTimeLocal: '18:00' },
      acceptedAt: ACCEPTED_AT.toISOString(),
      appliesFrom: FIRST_ON_THU(),
    };
    for (const caller of [STUDENT, TEACHER]) {
      const { lastSwap } = await servicesOver(world).get(caller, { enrollmentId: ENROLLMENT });
      expect(lastSwap).toEqual(expected);
    }
  });

  // Round 3 (the reviewer's ruling on Q-h3 (b)): the accept moved the sessions by the setting as it
  // was then; an administrator's later change moves none, so the instant shown does not move either.
  it('keeps appliesFrom when an administrator changes time_swap_start_hours after the accept', async () => {
    const world = newWorld();
    swapped(world);
    const before = (await servicesOver(world).get(STUDENT, { enrollmentId: ENROLLMENT })).lastSwap;
    world.swapStartHours = 168;
    const after = (await servicesOver(world).get(STUDENT, { enrollmentId: ENROLLMENT })).lastSwap;
    expect(before?.appliesFrom).toBe(FIRST_ON_THU());
    expect(after?.appliesFrom).toBe(FIRST_ON_THU());
  });

  it('answers appliesFrom null with no session at the new time from the accept on', async () => {
    const world = newWorld();
    swapped(world);
    // A Thursday session before the accept, and a make-up on Thursday after it, are neither.
    world.sessions = [
      ...monthOne(),
      ...thursdays('2026-07-30', 1, 20),
      ...thursdays('2026-08-13', 1, 21, true),
    ];
    const { lastSwap } = await servicesOver(world).get(TEACHER, { enrollmentId: ENROLLMENT });
    expect(lastSwap).toMatchObject({ requestId: REQUEST, appliesFrom: null });
  });

  it('answers no last swap with none accepted, and a renewal’s slot_id alone as its one time', async () => {
    const world = newWorld();
    world.times = [];
    const answer = await servicesOver(world).get(STUDENT, { enrollmentId: ENROLLMENT });
    expect(answer.lastSwap).toBeNull();
    expect(answer.times).toEqual([
      { slotId: TUE, dayOfWeek: 2, startTimeLocal: '18:00', position: 1, heldUntil: null },
    ]);
  });

  it('answers NOT_FOUND to anyone but the two parties', async () => {
    const world = newWorld();
    swapped(world);
    expect(
      await refusalOf(servicesOver(world).get(STRANGER, { enrollmentId: ENROLLMENT })),
    ).toEqual(['NOT_FOUND', undefined]);
  });
});

// 006:T048 (R4; SRS DEC-139; the owner's two answers of 2026-12-15): a proposed time shorter than the
// enrollment's hour stretches over the minutes after it, checked at the proposal and again at the
// acceptance; the switch off stops a new one everywhere and leaves an open one acceptable.
describe('a swap to a time shorter than the sessions (006:T048)', () => {
  const THU_NEXT = id(31); // Thursday 18:30, straight after the proposed half hour
  const shortWorld = (change: Partial<World> = {}): World => ({
    ...newWorld(),
    slots: [
      ...SLOTS.filter(({ id: one }) => one !== THU),
      slot(THU, 4, '18:00:00', { durationMinutes: 30 }),
      slot(THU_NEXT, 4, '18:30:00', { durationMinutes: 30 }),
    ],
    ...change,
  });
  const ANSWER = { requestId: REQUEST, idempotencyKey: KEY };
  const listed = async (world: World) => {
    const { times } = await servicesOver(world).options(STUDENT, {
      enrollmentId: ENROLLMENT,
      replacedSlotId: TUE,
    });
    return times.map(({ slotId }) => slotId);
  };

  it('lists and takes it while the minutes after it are free', async () => {
    const world = shortWorld();
    expect(await listed(world)).toContain(THU);
    const { request } = await servicesOver(world).send(STUDENT, SEND, live(world));
    expect(request.proposed.slotId).toBe(THU);
  });

  it('leaves it out and refuses time_cannot_stretch, with its id, while another student has them', async () => {
    const world = shortWorld({ taken: new Set([THU_NEXT]) });
    expect(await listed(world)).not.toContain(THU);
    const error: unknown = await servicesOver(world)
      .send(STUDENT, SEND, live(world))
      .catch((thrown: unknown) => thrown);
    expect((error as DomainError).details).toEqual([
      { path: 'cause', code: 'time_cannot_stretch' },
      { path: 'slotId', code: THU },
    ]);
    expect(writes(world)).toEqual([]);
    expect(world.lines).toHaveLength(1);
    expect(world.lines[0]?.[0]).toMatchObject({
      enrollmentId: ENROLLMENT,
      slotId: THU,
      reason: 'time_cannot_stretch',
    });
  });

  it('checks again at the acceptance: minutes taken since refuse it, moving nothing', async () => {
    const world = shortWorld();
    await withOpen(world);
    world.taken = new Set([THU_NEXT]);
    const [code] = await refusalOf(servicesOver(world).accept(TEACHER, ANSWER, live(world)));
    expect(code).toBe('CONFLICT');
    expect(world.lines.at(-1)?.[0]).toMatchObject({ slotId: THU, reason: 'time_cannot_stretch' });
    expect(writes(world)).toEqual([]);
  });

  it('the switch off: not listed, refused swap_time_not_offered on a send and an edit; a full-length time goes through', async () => {
    const world = shortWorld({ stretch: 0 });
    expect(await listed(world)).not.toContain(THU);
    expect(await listed(world)).toContain(TUE_LATE);
    expect(await refusalOf(servicesOver(world).send(STUDENT, SEND, live(world)))).toEqual([
      'CONFLICT',
      'swap_time_not_offered',
    ]);
    expect(writes(world)).toEqual([]);
    await servicesOver(world).send(STUDENT, { ...SEND, proposedSlotId: TUE_LATE }, live(world));
    expect(
      await refusalOf(
        servicesOver(world).edit(STUDENT, { ...ANSWER, proposedSlotId: THU }, live(world)),
      ),
    ).toEqual(['CONFLICT', 'swap_time_not_offered']);
  });

  it('the switch turned off after the send leaves the open request acceptable', async () => {
    const world = shortWorld();
    await withOpen(world);
    world.stretch = 0;
    const { request } = await servicesOver(world).accept(TEACHER, ANSWER, live(world));
    expect(request.state).toBe('accepted');
  });
});
