// T033 — holds (FR-351 to FR-353, FR-363, R-208, R-216; T005's lock rules), over a store of fakes
// standing for booking's rows, catalog's, identity's and sessions' entries and payments' order
// standing. What the fakes let a spec see that the database cannot show as plainly: the order the
// locks are taken in, that a refusal before the insert writes nothing, the reason each release
// cancels with, and that an enrollment with a paid order is left awaiting payment. Over the real
// tables, with the concurrency probes, `tests/db-integrity/holds.spec.ts` and
// `tests/db-integrity/hold-concurrency.spec.ts`.
import { piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { BookablePackage, OfferedSlot, ProgrammeAvailability } from '../catalog/index.js';
import type { SessionTime } from '../sessions/index.js';
import type { EnrollmentOutcome } from './enrollment-events.repository.js';
import type { PaymentOutcomeNotices } from './payment-outcome-notices.port.js';
import {
  type HeldRow,
  type HoldsStore,
  type HoldTerms,
  type OrderStanding,
  placeHold,
  type RefusalLog,
  releaseExpiredHolds,
  releaseHolds,
  reholdEnrollment,
  slotTaken,
} from './holds.service.js';
import type { SlotOccupancy } from './slot-occupancy.service.js';

const tx = {} as Transaction;

/** 005:T016: the payment pushes' port a caller hands in; the fake store records what reaches it. */
const NOTICES: PaymentOutcomeNotices = {
  record: () => Promise.reject(new Error('the fake store records the port; nothing is recorded')),
};
const female = 'female' as RequesterGender;
const CAIRO = 'Africa/Cairo';

// Ids in UUIDv7's shape, ordered as their names say.
const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEACHER = id(90);
const STUDENT = id(10);
const OTHER = id(20);
const PACKAGE = id(30);
const SLOT = id(40);
const ELSEWHERE = id(41);
const THURSDAY_ID = SLOT;

/** Tuesday 2026-11-03, 10:00 in Cairo. */
const NOW = new Date('2026-11-03T08:00:00Z');
const PAST = new Date('2026-11-03T07:00:00Z');
const LATER = new Date('2026-11-03T08:10:00Z');

const sixtyMinutes: BookablePackage = {
  id: PACKAGE,
  teacherUserId: TEACHER,
  isProgramme: false,
  sessionCount: 4,
  sessionDurationMinutes: 60,
};
/** 006:T005: a programme package, held as its assessment (R-504). */
const programmePackage: BookablePackage = {
  id: PACKAGE,
  teacherUserId: TEACHER,
  isProgramme: true,
  // 006:T028 (rule d): whose switch, fee and length the booking reads.
  track: 'ijazah_track',
  prices: {
    m30_piasters: piasters(20_000),
    m45_piasters: piasters(28_000),
    m60_piasters: piasters(35_000),
  },
};
const thursday: OfferedSlot = {
  id: SLOT,
  teacherUserId: TEACHER,
  dayOfWeek: 4,
  startTimeLocal: '09:00:00',
  durationMinutes: 60,
  timezone: CAIRO,
};

interface Hold extends HeldRow {
  releasedAt: Date | null;
  releaseReason?: string;
  // 006:T040 (§H 52 (3)): the lead hold's preferences, as written.
  preferredDurationMinutes?: number;
  preferredSessionCount?: number;
}

interface World {
  pkg?: BookablePackage | null;
  /** 006:T005: the programme's availability the hold's terms read (none: the reader is absent). */
  programme?: ProgrammeAvailability;
  discoverable?: boolean;
  bookable?: boolean;
  studentActive?: boolean;
  slots?: readonly OfferedSlot[];
  occupancy?: ReadonlyMap<string, SlotOccupancy>;
  sessions?: readonly SessionTime[];
  holds?: Hold[];
  pending?: string[];
  standings?: ReadonlyMap<string, OrderStanding>;
}

/** A store over `world`: every lock, read of the order standing and write is logged in order. */
function storeOf(world: World) {
  const log: unknown[][] = [];
  const holds = world.holds ?? [];
  const pending = new Set(world.pending ?? []);
  const cancelled = new Map<string, string>();
  const events: EnrollmentOutcome[] = [];
  const ports: (PaymentOutcomeNotices | undefined)[] = [];
  const inserted: Hold[] = [];
  const offeredAsked: (number | undefined)[] = [];
  const active = (hold: Hold) => hold.releasedAt === null;
  const store: HoldsStore = {
    lockRows: async (_tx, table, ids) => void log.push(['lock', table, [...ids]]),
    packageOf: async () => (world.pkg === undefined ? sixtyMinutes : world.pkg),
    visible: async (_tx, _requester, _teacher, purpose) =>
      purpose === 'discover' ? (world.discoverable ?? true) : (world.bookable ?? true),
    studentActive: async () => world.studentActive ?? true,
    offeredSlotsOf: async (_tx, _teachers, programmeMinMinutes) => {
      offeredAsked.push(programmeMinMinutes);
      return [...(world.slots ?? [thursday])];
    },
    occupancyOf: async () => world.occupancy ?? new Map(),
    sessionsBetween: async () => world.sessions ?? [],
    expiredHoldIds: async (_tx, scope, at) =>
      holds
        .filter(
          (hold) =>
            active(hold) &&
            hold.expiresAt <= at &&
            (hold.slotId === scope.slotId || hold.studentUserId === scope.studentUserId),
        )
        .map((hold) => hold.id)
        .toSorted(),
    activeHoldsByIds: async (_tx, ids) =>
      holds
        .filter((hold) => active(hold) && ids.includes(hold.id))
        .toSorted((a, b) => (a.id < b.id ? -1 : 1)),
    activeHoldsOf: async (_tx, scope) =>
      holds.filter(
        (hold) =>
          active(hold) &&
          (hold.slotId === scope.slotId || hold.studentUserId === scope.studentUserId),
      ),
    // 006:T039 (rule d): the placement reads around every slot it takes, and a release its groups.
    activeHoldsOn: async (_tx, scope) =>
      holds.filter(
        (hold) =>
          active(hold) &&
          (scope.slotIds.includes(hold.slotId) || hold.studentUserId === scope.studentUserId),
      ),
    expiredHoldIdsOn: async (_tx, scope, at) =>
      holds
        .filter(
          (hold) =>
            active(hold) &&
            hold.expiresAt <= at &&
            (scope.slotIds.includes(hold.slotId) || hold.studentUserId === scope.studentUserId),
        )
        .map((hold) => hold.id)
        .toSorted(),
    groupMemberIds: async (_tx, ids) => {
      const groups = new Set(
        holds.filter((hold) => ids.includes(hold.id)).map((hold) => hold.groupId ?? hold.id),
      );
      const members = holds.filter((hold) => active(hold) && groups.has(hold.groupId ?? hold.id));
      return [...new Set([...ids, ...members.map((hold) => hold.id)])].toSorted();
    },
    markReleased: async (_tx, ids, at, reason) => {
      log.push(['release', [...ids]]);
      for (const hold of holds) {
        if (ids.includes(hold.id)) Object.assign(hold, { releasedAt: at, releaseReason: reason });
      }
    },
    pendingAmong: async (_tx, ids) => ids.filter((one) => pending.has(one)),
    cancelPending: async (_tx, ids, reason) => {
      log.push(['cancel', [...ids], reason]);
      for (const one of ids) {
        pending.delete(one);
        cancelled.set(one, reason);
      }
    },
    recordEvents: async (_tx, outcomes, notices) => {
      log.push(['events', outcomes.length]);
      events.push(...outcomes);
      // 005:T016: the port the release was handed, as booking's writer receives it.
      if (outcomes.length > 0) ports.push(notices);
    },
    enrollmentTerms: async () => ({ packageId: PACKAGE, sessionCount: 4 }),
    insertHold: async (_tx, hold) => {
      log.push(['insert', hold]);
      const row = { ...hold, id: id(100 + inserted.length), releasedAt: null };
      inserted.push(row);
      holds.push(row);
      return row.id;
    },
  };
  const orders = async (_tx: Transaction, enrollmentIds: readonly string[]) => {
    log.push(['orders', [...enrollmentIds]]);
    return new Map(
      [...(world.standings ?? new Map<string, OrderStanding>())].filter(([enrollment]) =>
        enrollmentIds.includes(enrollment),
      ),
    );
  };
  return { store, orders, log, holds, pending, cancelled, events, ports, inserted, offeredAsked };
}

const terms: HoldTerms = {
  now: NOW,
  ttlMinutes: 10,
  graceMinutes: 5,
  leadHours: 24,
  bufferWeeks: async () => 0,
  // T070 (rule d): the windows a closing's hold reads; the fake occupancy reads none.
  windowDays: async () => 14,
};

const hold = (
  holdId: string,
  values: Partial<Hold> & Pick<Hold, 'slotId' | 'studentUserId'>,
): Hold => ({ id: holdId, enrollmentId: null, expiresAt: PAST, releasedAt: null, ...values });

function place(
  world: World,
  // 006:T040 (§H 52 (3)): with the student's optional preferences.
  request: {
    readonly packageId: string;
    readonly slotIds: readonly string[];
    readonly preferences?: {
      readonly durationMinutes?: 30 | 45 | 60;
      readonly sessionCount?: number;
    };
  } = {
    packageId: PACKAGE,
    slotIds: [SLOT],
  },
  weekly?: { readonly enabled: boolean; readonly cap: number },
) {
  const fake = storeOf(world);
  const { programme } = world;
  const lines: unknown[][] = [];
  const answer = placeHold(tx, { userId: STUDENT, gender: female }, request, {
    terms: {
      ...terms,
      ...(programme === undefined ? {} : { programme: async () => programme }),
      ...(weekly === undefined ? {} : { weeklyTimes: async () => weekly }),
    },
    orders: fake.orders,
    store: fake.store,
    notices: NOTICES,
    log: {
      info: ((fields: unknown, message: string) =>
        void lines.push([fields, message])) as RefusalLog['info'],
    },
  });
  return { ...fake, answer, lines };
}

const writes = (log: unknown[][]) =>
  log.filter(([kind]) => ['release', 'cancel', 'events', 'insert'].includes(kind as string));

describe("placeHold: FR-353's refusals write nothing", () => {
  it.each<[string, World, string]>([
    ['an unknown or inactive package', { pkg: null }, 'NOT_FOUND'],
    ['a teacher the predicate hides', { discoverable: false, bookable: false }, 'NOT_FOUND'],
    ['a visible teacher whose account is not active (T143)', { bookable: false }, 'NOT_BOOKABLE'],
    [
      "the student's own account not active (FR-VERIFY-10)",
      { studentActive: false },
      'ACCOUNT_NOT_ACTIVE',
    ],
    ["a slot not among the package's teacher's (round 2 N2)", { slots: [] }, 'NOT_FOUND'],
    ['a slot of another length', { slots: [{ ...thursday, durationMinutes: 45 }] }, 'NOT_FOUND'],
  ])('refuses %s', async (_label, world, code) => {
    const placing = place({
      ...world,
      holds: [hold(id(1), { slotId: SLOT, studentUserId: OTHER, enrollmentId: id(2) })],
      pending: [id(2)],
    });
    await expect(placing.answer).rejects.toEqual(new DomainError(code as 'NOT_FOUND'));
    expect(writes(placing.log)).toEqual([]);
  });

  it('refuses the buyer who is the teacher (FR-BOOK-11) before any lock', async () => {
    const placing = place({ pkg: { ...sixtyMinutes, teacherUserId: STUDENT } });
    await expect(placing.answer).rejects.toEqual(new DomainError('FORBIDDEN'));
    expect(placing.log).toEqual([]);
  });

  it('locks nothing for an unknown package', async () => {
    const placing = place({ pkg: null });
    await expect(placing.answer).rejects.toThrow(DomainError);
    expect(placing.log).toEqual([]);
  });
});

describe('placeHold: the order (FR-351, T005)', () => {
  it('locks both accounts with the students of the slot’s and the student’s holds in one call (005:T016), then the slot, the expired holds, their enrollments, then asks their orders; releases, then inserts', async () => {
    const placing = place({
      holds: [
        hold(id(3), { slotId: ELSEWHERE, studentUserId: STUDENT, enrollmentId: id(6) }),
        hold(id(1), { slotId: SLOT, studentUserId: OTHER, enrollmentId: id(5) }),
      ],
      pending: [id(5), id(6)],
    });
    const placed = await placing.answer;
    expect(
      placing.log.map(([kind, ...rest]) => (kind === 'insert' ? [kind] : [kind, ...rest])),
    ).toEqual([
      // 005:T016: OTHER, whose expired hold the placement releases with its push, locked first.
      ['lock', 'users', [STUDENT, TEACHER, OTHER].sort()],
      ['lock', 'availability_slots', [SLOT]],
      ['lock', 'slot_holds', [id(1), id(3)]],
      ['lock', 'enrollments', [id(5), id(6)]],
      ['orders', [id(5), id(6)]],
      ['release', [id(1), id(3)]],
      ['cancel', [id(5), id(6)], 'payment_expired'],
      ['events', 2],
      ['insert'],
    ]);
    expect(placed.holdId).toBe(placing.inserted[0]?.id);
  });

  it('inserts the hold for the checkout time plus the grace from now, with no enrollment (FR-BOOK-9)', async () => {
    const placing = place({});
    const placed = await placing.answer;
    expect(placing.inserted).toEqual([
      expect.objectContaining({
        slotId: SLOT,
        studentUserId: STUDENT,
        packageId: PACKAGE,
        sessionCount: 4,
        enrollmentId: null,
        expiresAt: new Date('2026-11-03T08:15:00Z'),
      }),
    ]);
    expect(placed.expiresAt).toEqual(new Date('2026-11-03T08:15:00Z'));
    expect(placed.firstSession.requestedLocalDate).toBe('2026-11-05');
    expect(placed.lastSession.requestedLocalDate).toBe('2026-11-26');
  });
});

describe('placeHold: SLOT_TAKEN and PREVIOUS_CHECKOUT', () => {
  it('answers SLOT_TAKEN for a slot another student holds unexpired, writing nothing', async () => {
    const placing = place({
      holds: [hold(id(1), { slotId: SLOT, studentUserId: OTHER, expiresAt: LATER })],
    });
    await expect(placing.answer).rejects.toEqual(slotTaken(SLOT));
    expect(writes(placing.log)).toEqual([]);
  });

  it('answers SLOT_TAKEN for a slot an enrollment occupies', async () => {
    const placing = place({ occupancy: new Map([[SLOT, { kind: 'taken' }]]) });
    await expect(placing.answer).rejects.toEqual(slotTaken(SLOT));
    expect(placing.inserted).toEqual([]);
  });

  it("answers SLOT_TAKEN when the package's third session would overlap one of the parties' sessions, after the insert", async () => {
    const placing = place({
      sessions: [
        { startsAt: new Date('2026-11-19T07:30:00Z'), endsAt: new Date('2026-11-19T08:30:00Z') },
      ],
    });
    await expect(placing.answer).rejects.toEqual(slotTaken(SLOT));
    expect(placing.inserted).toHaveLength(1);
  });

  it("answers PREVIOUS_CHECKOUT while the student's own hold has not expired (FR-BOOK-12 is the caller's)", async () => {
    const placing = place({
      holds: [hold(id(1), { slotId: ELSEWHERE, studentUserId: STUDENT, expiresAt: LATER })],
    });
    await expect(placing.answer).rejects.toEqual(new DomainError('PREVIOUS_CHECKOUT'));
    expect(writes(placing.log)).toEqual([]);
  });
});

describe('releaseHolds: FR-363 and the paid order (the owner’s decision of 2026-11-03)', () => {
  function release(
    world: World,
    holdIds: readonly string[],
    reason: Parameters<typeof releaseHolds>[2],
  ) {
    const fake = storeOf(world);
    const answer = releaseHolds(tx, holdIds, reason, {
      at: NOW,
      orders: fake.orders,
      store: fake.store,
    });
    return { ...fake, answer };
  }

  it('cancels an expired hold’s enrollment payment_failed when its last order failed, payment_expired otherwise, one event each', async () => {
    const released = release(
      {
        holds: [
          hold(id(1), { slotId: SLOT, studentUserId: STUDENT, enrollmentId: id(5) }),
          hold(id(2), { slotId: ELSEWHERE, studentUserId: OTHER, enrollmentId: id(6) }),
        ],
        pending: [id(5), id(6)],
        standings: new Map([[id(5), { paid: false, lastFailed: true }]]),
      },
      [id(1), id(2)],
      'expired',
    );
    await released.answer;
    expect([...released.cancelled]).toEqual([
      [id(5), 'payment_failed'],
      [id(6), 'payment_expired'],
    ]);
    expect(released.events).toEqual([
      {
        kind: 'cancelled',
        enrollmentId: id(5),
        cancellationReason: 'payment_failed',
        occurredAt: NOW,
      },
      {
        kind: 'cancelled',
        enrollmentId: id(6),
        cancellationReason: 'payment_expired',
        occurredAt: NOW,
      },
    ]);
  });

  it.each(['expired', 'checkout_abandoned', 'teacher_suspended'] as const)(
    'releases a %s hold whose enrollment has a paid order and leaves it awaiting payment, with no event',
    async (reason) => {
      const released = release(
        {
          holds: [hold(id(1), { slotId: SLOT, studentUserId: STUDENT, enrollmentId: id(5) })],
          pending: [id(5)],
          standings: new Map([[id(5), { paid: true, lastFailed: false }]]),
        },
        [id(1)],
        reason,
      );
      expect(await released.answer).toEqual({
        released: [id(1)],
        cancelled: [],
        keptPending: [id(5)],
      });
      expect(released.holds[0]?.releasedAt).toEqual(NOW);
      expect(released.pending.has(id(5))).toBe(true);
      expect(released.events).toEqual([]);
    },
  );

  // 005:T014 (B47, the owner's Q-G2 (c)): a gender correction releases the corrected person's
  // holds with the hold reason `admin` and cancels each enrollment awaiting payment with the reason
  // it names, `gender_correction`; a paid one stays awaiting payment, as under `admin`.
  it('releases admin holds and cancels their unpaid enrollments with the enrollment reason given', async () => {
    const fake = storeOf({
      holds: [
        hold(id(1), { slotId: SLOT, studentUserId: STUDENT, enrollmentId: id(5) }),
        hold(id(2), { slotId: ELSEWHERE, studentUserId: OTHER, enrollmentId: id(6) }),
      ],
      pending: [id(5), id(6)],
      standings: new Map([[id(6), { paid: true, lastFailed: false }]]),
    });
    const answer = await releaseHolds(
      tx,
      [id(1), id(2)],
      'admin',
      { at: NOW, orders: fake.orders, store: fake.store },
      'gender_correction',
    );
    expect(answer).toEqual({
      released: [id(1), id(2)],
      cancelled: [{ enrollmentId: id(5), reason: 'gender_correction' }],
      keptPending: [id(6)],
    });
    expect(fake.holds.map(({ releaseReason }) => releaseReason)).toEqual(['admin', 'admin']);
    expect([...fake.cancelled]).toEqual([[id(5), 'gender_correction']]);
    expect(fake.events).toEqual([
      {
        kind: 'cancelled',
        enrollmentId: id(5),
        cancellationReason: 'gender_correction',
        occurredAt: NOW,
      },
    ]);
  });

  it("cancels a paid one slot_unavailable: FR-362's refusal of that paid order", async () => {
    const released = release(
      {
        holds: [hold(id(1), { slotId: SLOT, studentUserId: STUDENT, enrollmentId: id(5) })],
        pending: [id(5)],
        standings: new Map([[id(5), { paid: true, lastFailed: false }]]),
      },
      [id(1)],
      'slot_unavailable',
    );
    await released.answer;
    expect([...released.cancelled]).toEqual([[id(5), 'slot_unavailable']]);
  });

  it('leaves a hold already released, and does not release an unexpired one as expired', async () => {
    const released = release(
      {
        holds: [
          hold(id(1), { slotId: SLOT, studentUserId: STUDENT, releasedAt: PAST }),
          hold(id(2), { slotId: ELSEWHERE, studentUserId: OTHER, expiresAt: LATER }),
        ],
      },
      [id(1), id(2)],
      'expired',
    );
    expect(await released.answer).toEqual({ released: [], cancelled: [], keptPending: [] });
    expect(writes(released.log)).toEqual([]);
  });

  it('releases a hold with no enrollment and cancels nothing; an enrollment no longer awaiting payment is not cancelled', async () => {
    const released = release(
      {
        holds: [
          hold(id(1), { slotId: SLOT, studentUserId: STUDENT }),
          hold(id(2), { slotId: ELSEWHERE, studentUserId: OTHER, enrollmentId: id(6) }),
        ],
      },
      [id(1), id(2)],
      'checkout_abandoned',
    );
    expect(await released.answer).toEqual({
      released: [id(1), id(2)],
      cancelled: [],
      keptPending: [],
    });
    expect(released.events).toEqual([]);
  });

  it.each([
    'expired',
    'checkout_abandoned',
    'slot_unavailable',
    'admin',
    'teacher_suspended',
    'account_deleted',
  ] as const)(
    'writes the release reason %s with released_at (T027 of specs/004-sessions, GAP-8)',
    async (reason) => {
      const released = release(
        { holds: [hold(id(1), { slotId: SLOT, studentUserId: STUDENT })] },
        [id(1)],
        reason,
      );
      await released.answer;
      expect(released.holds[0]).toMatchObject({ releasedAt: NOW, releaseReason: reason });
    },
  );

  it('takes the holds, then their enrollments, then their orders, each in one call', async () => {
    const released = release(
      {
        holds: [hold(id(2), { slotId: SLOT, studentUserId: STUDENT, enrollmentId: id(6) })],
        pending: [id(6)],
      },
      [id(2)],
      'checkout_abandoned',
    );
    await released.answer;
    expect(released.log.slice(0, 3)).toEqual([
      ['lock', 'slot_holds', [id(2)]],
      ['lock', 'enrollments', [id(6)]],
      ['orders', [id(6)]],
    ]);
  });
});

describe('releaseExpiredHolds: a slot’s and a student’s', () => {
  it('releases the expired holds on the slot and the student’s own, not another slot’s', async () => {
    const fake = storeOf({
      holds: [
        hold(id(1), { slotId: SLOT, studentUserId: OTHER }),
        hold(id(2), { slotId: ELSEWHERE, studentUserId: STUDENT }),
        hold(id(3), { slotId: id(42), studentUserId: id(21) }),
      ],
    });
    const released = await releaseExpiredHolds(
      tx,
      { slotId: SLOT, studentUserId: STUDENT },
      { at: NOW, orders: fake.orders, store: fake.store },
    );
    expect(released.released).toEqual([id(1), id(2)]);
    expect(fake.holds.filter(({ releaseReason }) => releaseReason === 'expired')).toHaveLength(2);
    expect(fake.holds.find((one) => one.id === id(3))?.releasedAt).toBeNull();
  });
});

describe('reholdEnrollment: FR-PAYG-19’s new hold (for T039)', () => {
  it('releases the expired holds, takes the enrollments with the re-held one in one call, and inserts a hold linked to it', async () => {
    const fake = storeOf({
      holds: [hold(id(1), { slotId: SLOT, studentUserId: OTHER, enrollmentId: id(7) })],
      pending: [id(7)],
    });
    const holdId = await reholdEnrollment(
      tx,
      { id: id(5), slotId: SLOT, studentUserId: STUDENT },
      { terms, orders: fake.orders, store: fake.store, notices: NOTICES },
    );
    expect(fake.log.filter(([kind]) => kind === 'lock')).toEqual([
      ['lock', 'slot_holds', [id(1)]],
      ['lock', 'enrollments', [id(5), id(7)]],
    ]);
    expect(fake.inserted).toEqual([
      expect.objectContaining({
        slotId: SLOT,
        studentUserId: STUDENT,
        enrollmentId: id(5),
        // The enrollment's package and snapshot count, read under its lock (B29).
        packageId: PACKAGE,
        sessionCount: 4,
      }),
    ]);
    expect(holdId).toBe(fake.inserted[0]?.id);
    expect(fake.holds.find((one) => one.id === id(1))?.releaseReason).toBe('expired');
  });
});

describe('the payment pushes reach booking’s writer (005:T016, the note under T016, Q-N1 (a))', () => {
  const expiredWithEnrollment = () =>
    storeOf({
      holds: [hold(id(1), { slotId: SLOT, studentUserId: OTHER, enrollmentId: id(7) })],
      pending: [id(7)],
    });

  it('a placement hands its port to the release of the expired holds it finds', async () => {
    const fake = expiredWithEnrollment();
    await placeHold(
      tx,
      { userId: STUDENT, gender: female },
      { packageId: PACKAGE, slotIds: [SLOT] },
      { terms, orders: fake.orders, store: fake.store, notices: NOTICES },
    );
    expect(fake.events).toEqual([
      {
        kind: 'cancelled',
        enrollmentId: id(7),
        cancellationReason: 'payment_expired',
        occurredAt: NOW,
      },
    ]);
    expect(fake.ports).toEqual([NOTICES]);
  });

  it('a re-hold hands its port to the release of the expired holds it finds', async () => {
    const fake = expiredWithEnrollment();
    await reholdEnrollment(
      tx,
      { id: id(5), slotId: SLOT, studentUserId: STUDENT },
      { terms, orders: fake.orders, store: fake.store, notices: NOTICES },
    );
    expect(fake.ports).toEqual([NOTICES]);
  });

  it('a release hands the port it was given, and none when given none', async () => {
    const given = expiredWithEnrollment();
    await releaseHolds(tx, [id(1)], 'expired', {
      at: NOW,
      orders: given.orders,
      store: given.store,
      notices: NOTICES,
    });
    const none = expiredWithEnrollment();
    await releaseHolds(tx, [id(1)], 'admin', { at: NOW, orders: none.orders, store: none.store });
    expect([given.ports, none.ports]).toEqual([[NOTICES], [undefined]]);
  });
});

describe('placeHold: a programme package, held as its assessment (006:T005; FR-701, R-504, Q-5 (a))', () => {
  /** The fee 200 EGP, the assessment 30 minutes (§3.14's default). */
  const OPEN: ProgrammeAvailability = {
    open: true,
    assessmentPrice_piasters: piasters(20_000),
    assessmentDurationMinutes: 30,
  };

  it('holds a weekly time longer than the assessment for one session, asking the slots at the assessment’s length', async () => {
    const placing = place({ pkg: programmePackage, programme: OPEN });
    const placed = await placing.answer;
    expect(placing.inserted).toEqual([
      expect.objectContaining({ slotId: SLOT, packageId: PACKAGE, sessionCount: 1 }),
    ]);
    expect(placed.firstSession.requestedLocalDate).toBe('2026-11-05');
    expect(placed.lastSession.requestedLocalDate).toBe('2026-11-05');
    expect(placing.offeredAsked).toEqual([30]);
  });

  it('refuses a weekly time shorter than the assessment, NOT_FOUND, writing nothing', async () => {
    const placing = place({
      pkg: programmePackage,
      programme: { ...OPEN, assessmentDurationMinutes: 45 },
      slots: [{ ...thursday, durationMinutes: 30 }],
    });
    await expect(placing.answer).rejects.toEqual(new DomainError('NOT_FOUND'));
    expect(writes(placing.log)).toEqual([]);
  });

  it('checks the one session at the assessment’s length: a session after its end stands, one inside it refuses', async () => {
    const after = place({
      pkg: programmePackage,
      programme: OPEN,
      sessions: [
        { startsAt: new Date('2026-11-05T07:40:00Z'), endsAt: new Date('2026-11-05T08:00:00Z') },
      ],
    });
    const placed = await after.answer;
    expect(placed.holdId).toBe(after.inserted[0]?.id);
    const inside = place({
      pkg: programmePackage,
      programme: OPEN,
      sessions: [
        { startsAt: new Date('2026-11-05T07:20:00Z'), endsAt: new Date('2026-11-05T07:50:00Z') },
      ],
    });
    await expect(inside.answer).rejects.toEqual(slotTaken(SLOT));
  });

  it('refuses while the switch is off or the fee is unset, CONFLICT with the cause, before the slot’s lock', async () => {
    for (const refusal of ['programme_disabled', 'assessment_fee_unset'] as const) {
      const placing = place({ pkg: programmePackage, programme: { open: false, refusal } });
      await expect(placing.answer).rejects.toEqual(
        new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: refusal }] }),
      );
      expect(writes(placing.log)).toEqual([]);
      expect(placing.log).not.toContainEqual(['lock', 'availability_slots', [SLOT]]);
    }
  });

  it('refuses a programme package as closed when the terms carry no reader', async () => {
    const placing = place({ pkg: programmePackage });
    await expect(placing.answer).rejects.toEqual(
      new DomainError('CONFLICT', undefined, {
        details: [{ path: 'cause', code: 'programme_disabled' }],
      }),
    );
  });

  it('asks a package with a count and a length for no programme slot', async () => {
    const placing = place({});
    await placing.answer;
    expect(placing.offeredAsked).toEqual([undefined]);
  });
});

// 006:T039 (B-MW lane c1; SRS DEC-121; FR-766 to FR-768, FR-770; ADR 0028 D2, D5): a booking holds
// one to seven weekly times, one hold per time, grouped under the first; the refusals write nothing.
describe('placeHold: the weekly times (006:T039)', () => {
  const OPEN: ProgrammeAvailability = {
    open: true,
    assessmentPrice_piasters: piasters(20_000),
    assessmentDurationMinutes: 30,
  };
  const SUNDAY = id(42);
  const TUESDAY = id(43);
  const SUNDAY_LATE = id(44);
  const weekly = (dayOfWeek: number, slotId: string, startTimeLocal = '09:00:00'): OfferedSlot => ({
    ...thursday,
    id: slotId,
    dayOfWeek,
    startTimeLocal,
  });
  const sunday = weekly(0, SUNDAY);
  const tuesday = weekly(2, TUESDAY);
  const sundayLate = weekly(0, SUNDAY_LATE, '18:00:00');
  const ON = { enabled: true, cap: 7 };
  const programmeWorld = (slots: readonly OfferedSlot[], more: World = {}): World => ({
    pkg: programmePackage,
    programme: OPEN,
    slots,
    ...more,
  });
  const asking = (slotIds: readonly string[]) => ({ packageId: PACKAGE, slotIds });
  const refusal = (cause: string) =>
    expect.objectContaining({ code: 'CONFLICT', details: [{ path: 'cause', code: cause }] });

  it('holds every time, the first the group lead and the rest naming it, all slots locked in one call in id order', async () => {
    const placing = place(
      programmeWorld([sunday, tuesday, thursday]),
      asking([THURSDAY_ID, SUNDAY, TUESDAY]),
      ON,
    );
    const placed = await placing.answer;
    const [lead, ...rest] = placing.inserted;
    expect(placing.inserted.map(({ slotId }) => slotId)).toEqual([THURSDAY_ID, SUNDAY, TUESDAY]);
    expect(lead?.groupId).toBeUndefined();
    expect(rest.map(({ groupId }) => groupId)).toEqual([lead?.id, lead?.id]);
    expect(placed.holdId).toBe(lead?.id);
    expect(placing.log).toContainEqual([
      'lock',
      'availability_slots',
      [SLOT, SUNDAY, TUESDAY].toSorted(),
    ]);
    expect(
      placing.log.filter(([kind, table]) => kind === 'lock' && table === 'availability_slots'),
    ).toHaveLength(1);
  });

  it('answers the earliest chosen time after the lead as the first session (FR-770)', async () => {
    // Tuesday 2026-11-03 10:00 Cairo, lead 24 hours: Thursday the 5th comes before Sunday the 8th.
    const placing = place(programmeWorld([sunday, thursday]), asking([SUNDAY, THURSDAY_ID]), ON);
    const placed = await placing.answer;
    expect(placed.firstSession.requestedLocalDate).toBe('2026-11-05');
    expect(placed.slot.id).toBe(THURSDAY_ID);
    expect(placed.slots.map(({ id: one }) => one)).toEqual([SUNDAY, THURSDAY_ID]);
  });

  it('refuses two times on one day weekly_times_same_day, writing nothing, logged with ids and the cause', async () => {
    const placing = place(
      programmeWorld([sunday, sundayLate, tuesday]),
      asking([SUNDAY, SUNDAY_LATE]),
      ON,
    );
    await expect(placing.answer).rejects.toEqual(refusal('weekly_times_same_day'));
    expect(writes(placing.log)).toEqual([]);
    expect(placing.lines).toEqual([
      [
        {
          studentUserId: STUDENT,
          teacherUserId: TEACHER,
          slotIds: [SUNDAY, SUNDAY_LATE],
          cause: 'weekly_times_same_day',
        },
        'A booking of weekly times was refused',
      ],
    ]);
  });

  it('refuses more times than the track’s cap weekly_times_above_cap, before the slots’ lock', async () => {
    const placing = place(
      programmeWorld([sunday, tuesday, thursday]),
      asking([SUNDAY, TUESDAY, THURSDAY_ID]),
      { enabled: true, cap: 2 },
    );
    await expect(placing.answer).rejects.toEqual(refusal('weekly_times_above_cap'));
    expect(writes(placing.log)).toEqual([]);
    expect(
      placing.log.some(([kind, table]) => kind === 'lock' && table === 'availability_slots'),
    ).toBe(false);
  });

  it('refuses more times than the teacher’s free days weekly_times_above_cap (FR-767)', async () => {
    // Free on two days only (Sunday twice, Tuesday): three times asked.
    const placing = place(
      programmeWorld([sunday, sundayLate, tuesday]),
      asking([SUNDAY, SUNDAY_LATE, TUESDAY]),
      ON,
    );
    await expect(placing.answer).rejects.toEqual(refusal('weekly_times_above_cap'));
    expect(writes(placing.log)).toEqual([]);
  });

  it('refuses more than one time while the switch is off weekly_times_disabled; one time still books', async () => {
    const off = { enabled: false, cap: 7 };
    const two = place(programmeWorld([sunday, tuesday]), asking([SUNDAY, TUESDAY]), off);
    await expect(two.answer).rejects.toEqual(refusal('weekly_times_disabled'));
    expect(writes(two.log)).toEqual([]);
    const one = place(programmeWorld([sunday, tuesday]), asking([SUNDAY]), off);
    const placed = await one.answer;
    expect(placed.holdId).toBe(one.inserted[0]?.id);
    expect(one.inserted).toHaveLength(1);
  });

  it('refuses times of two zones weekly_times_mixed_zones', async () => {
    const riyadh = { ...tuesday, timezone: 'Asia/Riyadh' };
    const placing = place(programmeWorld([sunday, riyadh]), asking([SUNDAY, TUESDAY]), ON);
    await expect(placing.answer).rejects.toEqual(refusal('weekly_times_mixed_zones'));
    expect(writes(placing.log)).toEqual([]);
  });

  it('refuses a time another student holds SLOT_TAKEN with its slot id, writing nothing', async () => {
    const placing = place(
      programmeWorld([sunday, tuesday], {
        holds: [hold(id(1), { slotId: TUESDAY, studentUserId: OTHER, expiresAt: LATER })],
      }),
      asking([SUNDAY, TUESDAY]),
      ON,
    );
    await expect(placing.answer).rejects.toEqual(
      expect.objectContaining({ code: 'SLOT_TAKEN', details: [{ path: 'slotId', code: TUESDAY }] }),
    );
    expect(writes(placing.log)).toEqual([]);
  });

  it('refuses a time an enrollment occupies SLOT_TAKEN with its slot id', async () => {
    const placing = place(
      programmeWorld([sunday, tuesday], { occupancy: new Map([[TUESDAY, { kind: 'taken' }]]) }),
      asking([SUNDAY, TUESDAY]),
      ON,
    );
    await expect(placing.answer).rejects.toEqual(
      expect.objectContaining({ code: 'SLOT_TAKEN', details: [{ path: 'slotId', code: TUESDAY }] }),
    );
    expect(placing.inserted).toEqual([]);
  });

  it('refuses several times on a package that is no programme’s weekly_times_above_cap (one time)', async () => {
    const placing = place(
      { slots: [{ ...sunday, durationMinutes: 60 }, thursday] },
      asking([SUNDAY, THURSDAY_ID]),
      ON,
    );
    await expect(placing.answer).rejects.toEqual(refusal('weekly_times_above_cap'));
  });

  // 006:T040 (B-MW lane d; owner-decisions §H 52 (3), Q-d2 (a); the owner's Q-9): the student's
  // preferences ride on the lead hold of a programme package only; a recitation count above 4 × N is
  // refused before the slots' lock, nothing written, logged with the ids and the cause.
  const recitation: BookablePackage = { ...programmePackage, track: 'recitation' };
  const preferring = (slotIds: readonly string[], sessionCount: number) => ({
    ...asking(slotIds),
    preferences: { durationMinutes: 45 as const, sessionCount },
  });

  it('red first (§H 52 (3)): writes the preferences on the lead hold only, the followers none', async () => {
    const placing = place(
      programmeWorld([sunday, tuesday, thursday]),
      preferring([THURSDAY_ID, SUNDAY], 40),
      ON,
    );
    await placing.answer;
    expect(
      placing.inserted.map(({ preferredDurationMinutes, preferredSessionCount }) => [
        preferredDurationMinutes,
        preferredSessionCount,
      ]),
    ).toEqual([
      [45, 40],
      [undefined, undefined],
    ]);
  });

  it('red first (§H 52 (3)): takes a recitation count of 4 × N, 8 over two times', async () => {
    const placing = place(
      programmeWorld([sunday, tuesday, thursday], { pkg: recitation }),
      preferring([THURSDAY_ID, SUNDAY], 8),
      ON,
    );
    await placing.answer;
    expect(placing.inserted[0]).toMatchObject({ preferredSessionCount: 8 });
  });

  it('red first (§H 52 (3)): refuses a recitation count above 4 × N preferred_count_above_month, before the slots’ lock, nothing written', async () => {
    const placing = place(
      programmeWorld([sunday, tuesday, thursday], { pkg: recitation }),
      preferring([THURSDAY_ID, SUNDAY], 9),
      ON,
    );
    await expect(placing.answer).rejects.toEqual(refusal('preferred_count_above_month'));
    expect(writes(placing.log)).toEqual([]);
    expect(
      placing.log.some(([kind, table]) => kind === 'lock' && table === 'availability_slots'),
    ).toBe(false);
    expect(placing.lines).toEqual([
      [
        {
          studentUserId: STUDENT,
          teacherUserId: TEACHER,
          slotIds: [THURSDAY_ID, SUNDAY],
          cause: 'preferred_count_above_month',
        },
        'A booking of weekly times was refused',
      ],
    ]);
  });

  it('red first (§H 52 (3)): writes no preferences on a package that is no programme’s', async () => {
    const placing = place({ slots: [thursday] }, preferring([THURSDAY_ID], 4));
    await placing.answer;
    expect(placing.inserted[0]).not.toHaveProperty('preferredSessionCount');
    expect(placing.inserted[0]).not.toHaveProperty('preferredDurationMinutes');
  });
});

describe('releaseHolds: a group is released together (006:T039, ADR 0028 D2)', () => {
  it('releases every hold of the group of the one named, locked in one call, and cancels its enrollment once', async () => {
    const fake = storeOf({
      holds: [
        hold(id(1), { slotId: SLOT, studentUserId: STUDENT, enrollmentId: id(5) }),
        {
          ...hold(id(2), { slotId: ELSEWHERE, studentUserId: STUDENT, enrollmentId: id(5) }),
          groupId: id(1),
        },
        hold(id(3), { slotId: id(45), studentUserId: OTHER }),
      ],
      pending: [id(5)],
    });
    const answer = await releaseHolds(tx, [id(2)], 'checkout_abandoned', {
      at: NOW,
      orders: fake.orders,
      store: fake.store,
    });
    expect(answer.released).toEqual([id(1), id(2)]);
    expect(fake.log).toContainEqual(['lock', 'slot_holds', [id(1), id(2)]]);
    expect([...fake.cancelled]).toEqual([[id(5), 'checkout_abandoned']]);
    expect(fake.holds.find(({ id: one }) => one === id(3))?.releasedAt).toBeNull();
  });
});

// 006:T039 (B-MW lane c1, the coordinator's handover from lane c2; ADR 0028 D2; FR-BOOK-9): the
// confirm job's re-hold names every current weekly time of the enrollment (`slotIds`); the re-hold
// places one group, the enrollment's own `slot_id` its lead, every hold linked to the enrollment,
// after releasing the expired holds on every time and the student's own.
describe('reholdEnrollment: every weekly time, one group (006:T039)', () => {
  it('holds each time once, the enrollment’s slot the lead and the others naming it, after the expired ones on any time', async () => {
    const fake = storeOf({
      holds: [hold(id(1), { slotId: ELSEWHERE, studentUserId: OTHER, enrollmentId: id(7) })],
      pending: [id(7)],
    });
    const holdId = await reholdEnrollment(
      tx,
      { id: id(5), slotId: SLOT, slotIds: [ELSEWHERE, SLOT], studentUserId: STUDENT },
      { terms, orders: fake.orders, store: fake.store, notices: NOTICES },
    );
    const [lead, follower] = fake.inserted;
    expect(fake.inserted.map(({ slotId }) => slotId)).toEqual([SLOT, ELSEWHERE]);
    expect(lead?.groupId).toBeUndefined();
    expect(follower?.groupId).toBe(lead?.id);
    expect(fake.inserted.map(({ enrollmentId }) => enrollmentId)).toEqual([id(5), id(5)]);
    expect(holdId).toBe(lead?.id);
    expect(fake.holds.find((one) => one.id === id(1))?.releaseReason).toBe('expired');
  });
});
