// 003:T105: the payouts' reads and mark (`payouts.service.ts`), over a fake store. The worked
// example: 10,000 EGP packages of 10 sessions, the share at 70% (7,000 EGP, 700,000 piasters); a
// refund of 1,000 EGP (100,000 piasters) takes 700 EGP of the teacher's share off (Q-6 as revised);
// the dispute window 72 hours (and 48, to show the teacher's read answers the setting). The mark's race on the real table is
// `tests/db-integrity/payout-mark-race.spec.ts`.
import { money, piasters } from '@ijazah/money';
import { addDays } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { EnrollmentCase } from '../moderation/index.js';
import type { EnrollmentSessionRow } from '../sessions/index.js';
import {
  createPayouts,
  maskedReference,
  monthStartOf,
  type PayoutsStore,
} from './payouts.service.js';
import { refundInPounds } from './share-release.fixtures.js';
import type {
  CheckedRelease,
  PaidReleaseRow,
  ReleaseRow,
  ShareOrderRow,
} from './share-release.repository.js';
import type { ReleaseEnrollment } from './share-release.rules.js';

const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ADMIN = id(1);
const T1 = id(11);
const T2 = id(12);
const NOW = new Date('2026-11-18T12:00:00Z');
const tx = {} as Transaction;

const settings: SettingsReader = {
  read: async (key, schema) =>
    schema.parse({ dispute_window_hours: 72, admin_list_page_size: 1 }[key]),
};

/** Ten sessions ending on 2026-10-01 … 10, `done` up to `done`, then `scheduled`. */
const sessions = (done: number): EnrollmentSessionRow[] =>
  Array.from({ length: 10 }, (_, index) => ({
    sequenceNumber: index + 1,
    endsAt: new Date(addDays(new Date('2026-10-01T10:00:00Z'), index)),
    status: index < done ? 'done' : 'scheduled',
  })) as unknown as EnrollmentSessionRow[];

interface Fixture {
  readonly enrollmentId: string;
  readonly teacherUserId: string;
  readonly studentUserId: string;
  readonly status: ReleaseEnrollment['status'];
  readonly done: number;
  readonly refunded?: number;
  readonly cases?: readonly EnrollmentCase[];
}

/**
 * T1: E1 completed (its release written and marked paid on 2026-11-02), E2 completed (its release
 * written, due since 2026-10-13), E3 running (held), E4 cancelled by an administrator's cancellation
 * with a refund of 1,000 EGP (003:T125, rule d: was a gender correction, which now releases). T2: E5
 * completed, its release written and due since 2026-10-05.
 */
const fixtures: readonly Fixture[] = [
  {
    enrollmentId: id(101),
    teacherUserId: T1,
    studentUserId: id(201),
    status: 'completed',
    done: 10,
  },
  {
    enrollmentId: id(102),
    teacherUserId: T1,
    studentUserId: id(202),
    status: 'completed',
    done: 10,
  },
  {
    enrollmentId: id(103),
    teacherUserId: T1,
    studentUserId: id(203),
    status: 'confirmed',
    done: 4,
  },
  {
    enrollmentId: id(104),
    teacherUserId: T1,
    studentUserId: id(204),
    status: 'cancelled',
    done: 2,
    refunded: 100_000,
    cases: [{ caseId: id(404), reason: 'admin_cancellation', status: 'resolved', createdAt: NOW }],
  },
  {
    enrollmentId: id(105),
    teacherUserId: T2,
    studentUserId: id(205),
    status: 'completed',
    done: 10,
  },
];

const order = (f: Fixture): ShareOrderRow => ({
  paymentId: `${f.enrollmentId.slice(0, -3)}9${f.enrollmentId.slice(-2)}`,
  enrollmentId: f.enrollmentId,
  kind: 'package',
  instalmentMonth: null,
  paid_piasters: piasters(1_000_000),
  share_piasters: piasters(700_000),
  topup_piasters: piasters(0),
  sharePercent: 70,
  halfPercent: null,
  refund: refundInPounds(piasters(f.refunded ?? 0), piasters(1_000_000)),
});

const written: ReleaseRow[] = [
  {
    id: id(501),
    enrollmentId: id(101),
    teacherUserId: T1,
    milestone: 'recitation_end',
    amount_piasters: piasters(700_000),
    dueAt: new Date('2026-10-13T10:00:00Z'),
    markedAt: new Date('2026-11-02T09:00:00Z'),
    refundTakenOff_piasters: piasters(0),
    topup_piasters: piasters(0),
  },
  {
    id: id(502),
    enrollmentId: id(102),
    teacherUserId: T1,
    milestone: 'recitation_end',
    amount_piasters: piasters(700_000),
    dueAt: new Date('2026-10-13T10:00:00Z'),
    markedAt: null,
    refundTakenOff_piasters: piasters(0),
    topup_piasters: piasters(0),
  },
  {
    id: id(505),
    enrollmentId: id(105),
    teacherUserId: T2,
    milestone: 'recitation_end',
    amount_piasters: piasters(700_000),
    dueAt: new Date('2026-10-05T10:00:00Z'),
    markedAt: null,
    refundTakenOff_piasters: piasters(0),
    topup_piasters: piasters(0),
  },
];

/** 003:T142: a fake of `paidReleasesOf` over `rows`, ordered and paged as the query is. */
function paidOf(
  rows: readonly ReleaseRow[],
  teacherUserId: string,
  after: { readonly markedAt: Date; readonly id: string } | undefined,
): PaidReleaseRow[] {
  return rows
    .flatMap((row) =>
      row.teacherUserId === teacherUserId && row.markedAt !== null
        ? [{ ...row, markedAt: row.markedAt }]
        : [],
    )
    .sort((a, b) => b.markedAt.getTime() - a.markedAt.getTime() || (a.id < b.id ? 1 : -1))
    .filter(
      (row) =>
        after === undefined ||
        row.markedAt.getTime() < after.markedAt.getTime() ||
        (row.markedAt.getTime() === after.markedAt.getTime() && row.id < after.id),
    );
}

function store(overrides: Partial<PayoutsStore> = {}): {
  readonly store: PayoutsStore;
  readonly marks: unknown[];
  readonly unmarks: string[];
} {
  const marks: unknown[] = [];
  const unmarks: string[] = [];
  const byIds = <T>(ids: readonly string[], pick: (f: Fixture) => T) =>
    new Map(
      fixtures.filter((f) => ids.includes(f.enrollmentId)).map((f) => [f.enrollmentId, pick(f)]),
    );
  const base: PayoutsStore = {
    reads: {
      shareOrdersOf: async (_tx, ids) => byIds(ids, (f) => [order(f)]),
      releasesOf: async (_tx, ids) => written.filter((row) => ids.includes(row.enrollmentId)),
      enrollmentsAmong: async (_tx, ids) =>
        byIds(ids, (f) => ({
          enrollmentId: f.enrollmentId,
          teacherUserId: f.teacherUserId,
          studentUserId: f.studentUserId,
          track: 'recitation' as const,
          status: f.status,
          sessionCount: 10,
          cancellationReason: null,
          programme: null,
        })),
      sessionsAmong: async (_tx, ids) => byIds(ids, (f) => sessions(f.done)),
      casesAmong: async (_tx, ids) => byIds(ids, (f) => [...(f.cases ?? [])]),
      openMattersAmong: async () => new Set(),
      caseRecordOf: async () => null,
      offerQuotesOf: async () => new Map(),
      renewedAmong: async () => new Set(),
      makeupsAmong: async () => new Map(),
    },
    enrollmentIdsOfTeacher: async (_tx, teacherUserId) =>
      fixtures.filter((f) => f.teacherUserId === teacherUserId).map((f) => f.enrollmentId),
    refundedOrdersOf: async (_tx, ids) =>
      fixtures.filter((f) => ids.includes(f.enrollmentId) && (f.refunded ?? 0) > 0).map(order),
    shareOrdersAfter: async (_tx, after, take) =>
      fixtures
        .map(order)
        .filter((o) => after === undefined || o.paymentId > after)
        .slice(0, take),
    refundedOrdersAfter: async (_tx, after, take) =>
      fixtures
        .filter((f) => (f.refunded ?? 0) > 0)
        .map(order)
        .filter((o) => after === undefined || o.paymentId > after)
        .slice(0, take),
    releasesAfter: async (_tx, after, take) =>
      written.filter((row) => after === undefined || row.id > after).slice(0, take),
    // 003:T142: the caller's marked releases, newest paid first, then by id, after the cursor's pair.
    paidReleasesOf: async (_tx, teacherUserId, { after, take }) =>
      paidOf(written, teacherUserId, after).slice(0, take),
    namesOf: async (_tx, ids) => new Map(ids.map((one) => [one, `name-${one.slice(-3)}`])),
    payoutReferenceOf: async (_tx, teacherUserId) => (teacherUserId === T1 ? 'rcp_00001234' : null),
    // 006:T032 (rule d): the release with its cancel's instant, none cancelled here.
    releaseById: async (_tx, releaseId) => {
      const row = written.find((one) => one.id === releaseId);
      return row === undefined ? null : { ...row, cancelledAt: null };
    },
    // 003:T105's undo: true only while the release is marked (`WHERE marked_at IS NOT NULL`).
    unmarkRelease: async (_tx, releaseId) => {
      unmarks.push(releaseId);
      return (written.find((row) => row.id === releaseId)?.markedAt ?? null) !== null;
    },
    markRelease: async (_tx, mark) => {
      marks.push(mark);
      const row = written.find((one) => one.id === mark.releaseId);
      return row?.markedAt === null &&
        (mark.amount_piasters ?? row.amount_piasters) === row.amount_piasters
        ? { ...row, markedAt: mark.at }
        : null;
    },
    // 006:T032 (rule d): none of the reads above writes an excused release. 003:T120: the mark locks.
    lockForExcuse: async () => undefined,
    insertExcused: () => Promise.reject(new Error('no excused release in this fixture')),
    cancelExcused: () => Promise.reject(new Error('no excused release in this fixture')),
  };
  return { store: { ...base, ...overrides }, marks, unmarks };
}

/** An idempotency that runs the effect, or replays when told to. */
const runOnce = (replay = false) => ({
  runOn: async <T>(_tx: Transaction, _request: unknown, effect: (tx: Transaction) => Promise<T>) =>
    replay
      ? { outcome: { teacherUserId: T1 } as T, replayed: true }
      : { outcome: await effect(tx), replayed: false },
});

function payouts(
  overrides: Partial<PayoutsStore> = {},
  replay = false,
  reader: SettingsReader = settings,
) {
  const lines: unknown[][] = [];
  const { store: s, marks, unmarks } = store(overrides);
  const service = createPayouts({
    settings: reader,
    idempotency: runOnce(replay) as never,
    store: s,
    log: { info: (...line: unknown[]) => void lines.push(line) },
    clock: async () => NOW,
  });
  return { service, lines, marks, unmarks };
}

describe('teacher.dues.get: «مستحقاتي» (DEC-89)', () => {
  it('answers his own releases held, due and paid, the two totals, and his share of each refund', async () => {
    const dues = await payouts().service.teacherDues(tx, T1);

    expect(dues).toEqual({
      held_piasters: 700_000,
      paid_piasters: 700_000,
      releases: [
        {
          part: 'recitation_end',
          amount_piasters: 700_000,
          state: 'paid',
          fallsDueAt: '2026-10-13T10:00:00.000Z',
          waitsForCase: false,
          paidAt: '2026-11-02T09:00:00.000Z',
        },
        {
          part: 'recitation_end',
          amount_piasters: 700_000,
          state: 'due',
          fallsDueAt: '2026-10-13T10:00:00.000Z',
          waitsForCase: false,
        },
        {
          part: 'recitation_end',
          amount_piasters: 700_000,
          state: 'held',
          fallsDueAt: '2026-10-13T10:00:00.000Z',
          waitsForCase: false,
        },
      ],
      deductions: [{ share_piasters: 70_000, caseReason: 'admin_cancellation' }],
      disputeWindowHours: 72,
    });
  });

  // 006:T062 (FR-813, FR-814): the confirmed enrollment's order, changed as `change` says.
  const changed = (change: Partial<ShareOrderRow>): Partial<PayoutsStore> => {
    const { reads } = store().store;
    return {
      reads: {
        ...reads,
        shareOrdersOf: async (on, ids) =>
          new Map(
            [...(await reads.shareOrdersOf(on, ids))].map(([enrollmentId, orders]) => [
              enrollmentId,
              enrollmentId === id(103) ? orders.map((one) => ({ ...one, ...change })) : orders,
            ]),
          ),
      },
    };
  };

  it('lists a release whose amount is not known apart, in no total, with the order to record', async () => {
    const unknown = changed({ paid_piasters: null, share_piasters: null });
    const dues = await payouts(unknown).service.teacherDues(tx, T1);
    expect(dues.releases.map(({ state }) => state)).toEqual(['paid', 'due']);
    expect(dues.held_piasters).toBe(0);
    const line = {
      part: 'recitation_end',
      fallsDueAt: '2026-10-13T10:00:00.000Z',
      waitsForCase: false,
    };
    expect(dues.undetermined).toEqual([line]);

    const panel = await payouts(unknown).service.get(tx, id(900), T1);
    expect(panel.figures).toMatchObject({ held_piasters: 0, awaitingEgp: 1 });
    expect(panel.undetermined).toEqual([
      {
        ...line,
        enrollmentId: id(103),
        student: { userId: id(203), displayName: 'name-203' },
        awaitedPaymentIds: [id(903)],
      },
    ]);
  });

  it('says the platform’s addition apart in a release’s amount, and nothing of it where there is none', async () => {
    const added = changed({ topup_piasters: piasters(10_000) });
    const { releases, undetermined } = await payouts(added).service.teacherDues(tx, T1);
    expect(undetermined).toBeUndefined();
    expect(releases.map((one) => [one.amount_piasters, one.addition_piasters])).toEqual([
      [700_000, undefined],
      [700_000, undefined],
      [710_000, 10_000],
    ]);
  });

  it('answers the dispute window read from its setting at each request, 72 or 48 hours, never a constant (the owner, 2026-11-18)', async () => {
    const at = (hours: number): SettingsReader => ({
      read: async (key, schema) =>
        schema.parse({ dispute_window_hours: hours, admin_list_page_size: 1 }[key]),
    });
    const reads: string[] = [];
    const counting: SettingsReader = {
      read: async (key, schema) => {
        reads.push(key);
        return at(48).read(key, schema);
      },
    };
    const { service } = payouts({}, false, counting);

    expect((await payouts({}, false, at(72)).service.teacherDues(tx, T1)).disputeWindowHours).toBe(
      72,
    );
    expect((await service.teacherDues(tx, T1)).disputeWindowHours).toBe(48);
    await service.teacherDues(tx, T1);
    expect(reads.filter((key) => key === 'dispute_window_hours')).toHaveLength(2);
  });

  it('never answers another teacher’s release, even one a read hands back', async () => {
    const dues = await payouts({
      enrollmentIdsOfTeacher: async () => [id(101), id(105)],
    }).service.teacherDues(tx, T1);

    expect(dues.releases).toHaveLength(1);
    expect(dues.paid_piasters).toBe(700_000);
    expect(JSON.stringify(dues)).not.toContain(id(105));
  });

  it('carries no order, enrollment or student id and no name', async () => {
    const text = JSON.stringify(await payouts().service.teacherDues(tx, T1));
    for (const leak of [
      id(101),
      id(201),
      id(204),
      'name-',
      'paymentId',
      'enrollmentId',
      'student',
    ]) {
      expect(text).not.toContain(leak);
    }
  });
});

describe('payouts.list: «تحويلات المعلمين»', () => {
  it('puts the teacher with the oldest due release first and totals every teacher', async () => {
    const page = await payouts().service.list(tx, ADMIN, {});

    expect(page.totals).toEqual({
      held_piasters: 700_000,
      dueNow_piasters: 1_400_000,
      paid_piasters: 700_000,
      paidThisMonth_piasters: 700_000,
      takenOff_piasters: 70_000,
    });
    expect(page.items).toEqual([
      {
        teacher: { userId: T2, displayName: 'name-012' },
        held_piasters: 0,
        dueNow_piasters: 700_000,
        paid_piasters: 0,
        paidThisMonth_piasters: 0,
        takenOff_piasters: 0,
        oldestDueAt: '2026-10-05T10:00:00.000Z',
      },
    ]);
    expect(page.nextCursor).toBe(T2);
  });

  it('pages after the cursor, the last page with no cursor', async () => {
    const page = await payouts().service.list(tx, ADMIN, { cursor: T2 });

    expect(page.items.map(({ teacher }) => teacher.userId)).toEqual([T1]);
    expect(page.items[0]).toMatchObject({ dueNow_piasters: 700_000, takenOff_piasters: 70_000 });
    expect(page.nextCursor).toBeUndefined();
  });

  it('ends its scan when a page does not move the cursor, so a read that ignores it cannot loop', async () => {
    // A store that answers every written release whatever the cursor, at a page size of 1.
    const { service } = payouts({ releasesAfter: async () => written });
    await expect(service.list(tx, ADMIN, {})).resolves.toBeDefined();
  });

  it('keeps only the teachers with something due under «due now only»', async () => {
    // T1's due release marked: T1 has nothing due now, T2 still has.
    const paid = written.map((row) =>
      row.id === id(502) ? { ...row, markedAt: new Date('2026-11-03T09:00:00Z') } : row,
    );
    const base = store().store;
    const { service } = payouts({
      releasesAfter: async (_tx, after, take) =>
        paid.filter((row) => after === undefined || row.id > after).slice(0, take),
      reads: {
        ...base.reads,
        releasesOf: async (_tx, ids) => paid.filter((row) => ids.includes(row.enrollmentId)),
      },
    });
    const all = await service.list(tx, ADMIN, { cursor: T2 });
    const dueOnly = await service.list(tx, ADMIN, { dueOnly: true });

    expect(all.items).toEqual([
      expect.objectContaining({ dueNow_piasters: 0, paid_piasters: 1_400_000 }),
    ]);
    expect(all.items[0]?.oldestDueAt).toBeUndefined();
    expect(dueOnly.items.map(({ teacher }) => teacher.userId)).toEqual([T2]);
    expect(dueOnly.nextCursor).toBeUndefined();
  });
});

describe('payouts.get: a teacher’s detail', () => {
  it('shows each release with its order and student, each refund with its share and case, and the masked account', async () => {
    const detail = await payouts().service.get(tx, ADMIN, T1);

    expect(detail.teacher).toEqual({ userId: T1, displayName: 'name-011' });
    expect(detail.payoutAccountMasked).toBe('••••1234');
    expect(
      detail.releases.map(({ releaseId, state, enrollmentId, student }) => ({
        releaseId,
        state,
        enrollmentId,
        student: student.displayName,
      })),
    ).toEqual([
      { releaseId: id(501), state: 'paid', enrollmentId: id(101), student: 'name-201' },
      { releaseId: id(502), state: 'due', enrollmentId: id(102), student: 'name-202' },
      { releaseId: undefined, state: 'held', enrollmentId: id(103), student: 'name-203' },
    ]);
    expect(detail.deductions).toEqual([
      {
        paymentId: order(fixtures[3] as Fixture).paymentId,
        enrollmentId: id(104),
        student: { userId: id(204), displayName: 'name-204' },
        refunded_piasters: 100_000,
        share_piasters: 70_000,
        case: { caseId: id(404), reason: 'admin_cancellation' },
      },
    ]);
    expect(detail.figures).toMatchObject({
      held_piasters: 700_000,
      dueNow_piasters: 700_000,
      takenOff_piasters: 70_000,
    });
  });

  it('006:T063 leaves out a refunded order whose pounds are not known: none of it drawn or summed', async () => {
    const refund = { refunded: money('SAR', 3_740), price: money('SAR', 7_480) };
    const awaited: ShareOrderRow = {
      ...order(fixtures[3] as Fixture),
      paid_piasters: null,
      share_piasters: null,
      refund: { ...refund, refunded_piasters: null },
    };
    const { service } = payouts({
      refundedOrdersOf: async () => [awaited],
      refundedOrdersAfter: async (_tx, from) => (from === undefined ? [awaited] : []),
    });
    const { deductions, figures } = await service.get(tx, ADMIN, T1);
    expect(deductions).toEqual([]);
    expect(figures.takenOff_piasters).toBe(0);
    expect((await service.teacherDues(tx, T1)).deductions).toEqual([]);
  });

  it('shows no account while the gateway has not verified one', async () => {
    expect((await payouts().service.get(tx, ADMIN, T2)).payoutAccountMasked).toBeUndefined();
  });
});

describe('payouts.mark: «تم الصرف»', () => {
  it('marks a due release once and answers its teacher, with one line of ids', async () => {
    const { service, lines, marks } = payouts();
    const marked = await service.mark(tx, ADMIN, {
      releaseId: id(502),
      idempotencyKey: 'k'.repeat(16),
    });

    expect(marked).toEqual({
      teacherUserId: T1,
      release: {
        releaseId: id(502),
        enrollmentId: id(102),
        milestone: 'recitation_end',
        amount_piasters: 700_000,
      },
      replayed: false,
    });
    expect(marks).toEqual([{ releaseId: id(502), adminId: ADMIN, at: NOW }]);
    expect(lines).toEqual([
      [
        { adminId: ADMIN, releaseId: id(502), enrollmentId: id(102), teacherUserId: T1 },
        "A release of the teacher's share was marked paid",
      ],
    ]);
  });

  // 006:T065 (FR-813): a correction changes an unmarked release, so the administrator says the amount seen.
  it('marks the amount the administrator saw, and refuses another by name, marking nothing', async () => {
    const { service, lines, marks } = payouts();
    const mark = (seen: number) =>
      service
        .mark(tx, ADMIN, {
          releaseId: id(502),
          amount_piasters: seen,
          idempotencyKey: 'k'.repeat(16),
        })
        .then(
          ({ release }) => release.amount_piasters,
          (error: unknown) => (error as DomainError).details?.[0],
        );

    expect(await mark(700_000)).toBe(700_000);
    expect(await mark(620_060)).toEqual({ path: 'releaseId', code: 'amount_changed' });
    expect(marks).toEqual([
      { releaseId: id(502), adminId: ADMIN, at: NOW, amount_piasters: 700_000 },
      { releaseId: id(502), adminId: ADMIN, at: NOW, amount_piasters: 620_060 },
    ]);
    expect(JSON.stringify(lines)).not.toMatch(/620060|700000/);
  });

  it('names the amount of the row the mark wrote, not of a read before it', async () => {
    const { service } = payouts({
      markRelease: async (_tx, { at }) =>
        written
          .filter((row) => row.id === id(502))
          .map((row) => ({ ...row, markedAt: at, amount_piasters: piasters(620_060) }))[0] ?? null,
    });
    const { release } = await service.mark(tx, ADMIN, {
      releaseId: id(502),
      idempotencyKey: 'k'.repeat(16),
    });
    expect(release.amount_piasters).toBe(620_060);
  });

  it('refuses an unknown release NOT_FOUND, logging ids and the reason', async () => {
    const { service, lines } = payouts();
    const refused = await service
      .mark(tx, ADMIN, { releaseId: id(599), idempotencyKey: 'k'.repeat(16) })
      .catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(DomainError);
    expect((refused as DomainError).code).toBe('NOT_FOUND');
    expect(lines).toEqual([
      [
        { adminId: ADMIN, releaseId: id(599), errorCode: 'NOT_FOUND', reason: 'no_release' },
        "A payout release's mark was refused",
      ],
    ]);
  });

  it('refuses a release already marked CONFLICT, no longer due', async () => {
    const { service, lines } = payouts();
    const refused = await service
      .mark(tx, ADMIN, { releaseId: id(501), idempotencyKey: 'k'.repeat(16) })
      .catch((error: unknown) => error);

    expect((refused as DomainError).code).toBe('CONFLICT');
    expect(lines).toEqual([
      [
        { adminId: ADMIN, releaseId: id(501), errorCode: 'CONFLICT', reason: 'already_marked' },
        "A payout release's mark was refused",
      ],
    ]);
  });

  it('answers a replay from the key, marking nothing again', async () => {
    const { service, marks } = payouts({}, true);
    expect(
      await service.mark(tx, ADMIN, { releaseId: id(502), idempotencyKey: 'k'.repeat(16) }),
    ).toEqual({ teacherUserId: T1, replayed: true });
    expect(marks).toEqual([]);
  });
});

describe('payouts.unmark: a mark made in error undone (DEC-89, the owner of 2026-11-18)', () => {
  const REASON = 'marked by mistake: the transfer did not go through';
  const KEY = 'u'.repeat(16);

  it('unmarks a marked release and answers its teacher, its one line of ids carrying no reason', async () => {
    const { service, lines, unmarks } = payouts();
    const undone = await service.unmark(tx, ADMIN, {
      releaseId: id(501),
      reason: REASON,
      idempotencyKey: KEY,
    });

    expect(undone).toEqual({
      teacherUserId: T1,
      release: {
        releaseId: id(501),
        enrollmentId: id(101),
        milestone: 'recitation_end',
        amount_piasters: 700_000,
      },
      replayed: false,
    });
    expect(unmarks).toEqual([id(501)]);
    expect(lines).toEqual([
      [
        { adminId: ADMIN, releaseId: id(501), enrollmentId: id(101), teacherUserId: T1 },
        "A release of the teacher's share was unmarked",
      ],
    ]);
    expect(JSON.stringify(lines)).not.toContain('mistake');
  });

  it('refuses an unknown release NOT_FOUND, logging ids and the reason code', async () => {
    const { service, lines } = payouts();
    const refused = await service
      .unmark(tx, ADMIN, { releaseId: id(599), reason: REASON, idempotencyKey: KEY })
      .catch((error: unknown) => error);

    expect((refused as DomainError).code).toBe('NOT_FOUND');
    expect(lines).toEqual([
      [
        { adminId: ADMIN, releaseId: id(599), errorCode: 'NOT_FOUND', reason: 'no_release' },
        "A payout release's unmark was refused",
      ],
    ]);
  });

  it('refuses a release not marked CONFLICT', async () => {
    const { service, lines } = payouts();
    const refused = await service
      .unmark(tx, ADMIN, { releaseId: id(502), reason: REASON, idempotencyKey: KEY })
      .catch((error: unknown) => error);

    expect((refused as DomainError).code).toBe('CONFLICT');
    expect(lines).toEqual([
      [
        { adminId: ADMIN, releaseId: id(502), errorCode: 'CONFLICT', reason: 'not_marked' },
        "A payout release's unmark was refused",
      ],
    ]);
  });

  it('answers a replay from the key, unmarking nothing again', async () => {
    const { service, unmarks } = payouts({}, true);
    expect(
      await service.unmark(tx, ADMIN, { releaseId: id(501), reason: REASON, idempotencyKey: KEY }),
    ).toEqual({ teacherUserId: T1, replayed: true });
    expect(unmarks).toEqual([]);
  });
});

describe('the month and the mask', () => {
  it('starts «this month» at Cairo’s midnight of the 1st (Q-B1-9 (a))', () => {
    expect(monthStartOf(NOW).toISOString()).toBe('2026-10-31T22:00:00.000Z');
  });

  it('shows the reference’s last four characters only', () => {
    expect(maskedReference('rcp_00001234')).toBe('••••1234');
  });
});

// ---------------------------------------------------------------------------------------------
// 003:T127 (SRS DEC-98; Q-4 (a)): once an enrollment's end release is written, a refund recorded
// afterwards is the platform's: the teacher's «عليك» and `takenOff` show only the share the release
// took off (`refund_taken_off_piasters`), the administrator's page shows the rest marked as the
// platform's. A refund before the release, and a closing release, as today. E2: «due 7,000».
describe('003:T127 a refund after the end release (DEC-98)', () => {
  const E2 = id(102);
  const e2 = fixtures[1] as Fixture;
  /** E2's order refunded `refunded` piasters, its end release keeping `takenOff`. */
  const after = (
    refunded: number,
    takenOff: number,
    milestone: ReleaseRow['milestone'] = 'recitation_end',
  ) => {
    const rows = written.map((row) =>
      row.enrollmentId === E2
        ? { ...row, milestone, refundTakenOff_piasters: piasters(takenOff) }
        : row,
    );
    const refundedOrder = {
      ...order(e2),
      refund: refundInPounds(piasters(refunded), piasters(1_000_000)),
    };
    const base = store().store;
    return payouts({
      reads: {
        ...base.reads,
        releasesOf: async (_tx, ids) => rows.filter((row) => ids.includes(row.enrollmentId)),
      },
      releasesAfter: async (_tx, from, take) =>
        rows.filter((row) => from === undefined || row.id > from).slice(0, take),
      refundedOrdersOf: async (_tx, ids) => (ids.includes(E2) ? [refundedOrder] : []),
      refundedOrdersAfter: async (_tx, from, take) =>
        [refundedOrder].filter((one) => from === undefined || one.paymentId > from).slice(0, take),
    }).service;
  };

  it('«due 7,000», then 1,000 EGP refunded: the row stays 7,000 and the teacher sees no «عليك 700»', async () => {
    const dues = await after(100_000, 0).teacherDues(tx, T1);

    expect(dues.deductions).toEqual([]);
    expect(dues.releases).toContainEqual(
      expect.objectContaining({ part: 'recitation_end', amount_piasters: 700_000, state: 'due' }),
    );
  });

  it('the administrator sees the 700 EGP marked the platform’s, none of it taken off the teacher', async () => {
    const service = after(100_000, 0);
    const detail = await service.get(tx, ADMIN, T1);

    expect(detail.deductions).toEqual([
      {
        paymentId: order(e2).paymentId,
        enrollmentId: E2,
        student: { userId: id(202), displayName: 'name-202' },
        refunded_piasters: 100_000,
        share_piasters: 70_000,
        platformShare_piasters: 70_000,
      },
    ]);
    expect(detail.figures.takenOff_piasters).toBe(0);
    expect((await service.list(tx, ADMIN, {})).totals.takenOff_piasters).toBe(0);
  });

  it('a refund before the release, taken off by it, stays the teacher’s as today', async () => {
    const service = after(100_000, 70_000);

    expect((await service.teacherDues(tx, T1)).deductions).toEqual([{ share_piasters: 70_000 }]);
    const detail = await service.get(tx, ADMIN, T1);
    expect(detail.deductions[0]).not.toHaveProperty('platformShare_piasters');
    expect(detail.figures.takenOff_piasters).toBe(70_000);
    expect((await service.list(tx, ADMIN, {})).totals.takenOff_piasters).toBe(70_000);
  });

  it('a refund partly after the release: 700 EGP the teacher’s, 700 EGP the platform’s', async () => {
    const service = after(200_000, 70_000);

    expect((await service.teacherDues(tx, T1)).deductions).toEqual([{ share_piasters: 70_000 }]);
    expect((await service.get(tx, ADMIN, T1)).deductions[0]).toMatchObject({
      share_piasters: 140_000,
      platformShare_piasters: 70_000,
    });
  });

  // PR #159 r1 Minor 2: the list reads the refunded orders a page at a time (page size 1 here), so
  // the share the end release took off is given once across the pages, not on each (mutant S9).
  it('the list gives the end release’s taken-off share once across pages: 350 EGP, not 700', async () => {
    const rows = written.map((row) =>
      row.enrollmentId === E2
        ? {
            ...row,
            milestone: 'recitation_end' as const,
            refundTakenOff_piasters: piasters(35_000),
          }
        : row,
    );
    const first = { ...order(e2), refund: refundInPounds(piasters(50_000), piasters(1_000_000)) };
    const second = {
      ...order(e2),
      paymentId: `${first.paymentId.slice(0, -1)}x`,
      refund: refundInPounds(piasters(50_000), piasters(1_000_000)),
    };
    const refunded = [first, second];
    const base = store().store;
    const service = payouts({
      reads: {
        ...base.reads,
        releasesOf: async (_tx, ids) => rows.filter((row) => ids.includes(row.enrollmentId)),
      },
      releasesAfter: async (_tx, from, take) =>
        rows.filter((row) => from === undefined || row.id > from).slice(0, take),
      refundedOrdersOf: async (_tx, ids) => (ids.includes(E2) ? refunded : []),
      refundedOrdersAfter: async (_tx, from, take) =>
        refunded.filter((one) => from === undefined || one.paymentId > from).slice(0, take),
    }).service;

    expect((await service.list(tx, ADMIN, {})).totals.takenOff_piasters).toBe(35_000);
  });

  it('a closing release keeps today’s reading: the whole share the teacher’s (T120’s open case)', async () => {
    const service = after(100_000, 0, 'teacher_dropout');

    expect((await service.teacherDues(tx, T1)).deductions).toEqual([{ share_piasters: 70_000 }]);
    expect((await service.get(tx, ADMIN, T1)).deductions[0]).not.toHaveProperty(
      'platformShare_piasters',
    );
  });
});

// 003:T126 (SRS DEC-96's last clause; the owner's Q15 (a)): the mark and the unmark answer the release
// they touched, its id, enrollment, part and amount, read before the write, for the audit entry.
// Three releases of one teacher, 7,000, 1,750 and 2,800 EGP, marked then unmarked over a store that
// writes as the repository does (the unmark clears `marked_at` only): each answer names its own, and
// a replay answers the first call's release from the key, as the key's row stores it (JSON).
describe('003:T126 the mark and the unmark name the release and its amount', () => {
  const THREE = [
    { releaseId: id(511), enrollmentId: id(111), milestone: 'recitation_end', amount: 700_000 },
    { releaseId: id(512), enrollmentId: id(112), milestone: 'ijazah_half', amount: 175_000 },
    { releaseId: id(513), enrollmentId: id(113), milestone: 'direct_end', amount: 280_000 },
  ] as const;
  const KEY = 'r'.repeat(16);

  /** The three rows, marked and unmarked in place as `markRelease` and `unmarkRelease` write. */
  function live(): Partial<PayoutsStore> {
    const rows: ReleaseRow[] = THREE.map((one) => ({
      id: one.releaseId,
      enrollmentId: one.enrollmentId,
      teacherUserId: T1,
      milestone: one.milestone,
      amount_piasters: piasters(one.amount),
      dueAt: new Date('2026-11-10T10:00:00Z'),
      markedAt: null,
      refundTakenOff_piasters: piasters(0),
      topup_piasters: piasters(0),
    }));
    const write = (releaseId: string, markedAt: Date | null): ReleaseRow | null => {
      const at = rows.findIndex((row) => row.id === releaseId);
      const row = rows[at];
      if (row === undefined || (row.markedAt === null) === (markedAt === null)) return null;
      const now = { ...row, markedAt };
      rows[at] = now;
      return now;
    };
    return {
      // 006:T032 (rule d): the release with its cancel's instant, none cancelled here.
      releaseById: async (_tx, releaseId) => {
        const row = rows.find((one) => one.id === releaseId);
        return row === undefined ? null : { ...row, cancelledAt: null };
      },
      releasesAfter: async (_tx, after, take) =>
        rows.filter((row) => after === undefined || row.id > after).slice(0, take),
      markRelease: async (_tx, mark) => write(mark.releaseId, mark.at),
      unmarkRelease: async (_tx, releaseId) => write(releaseId, null) !== null,
    };
  }

  /** A key's first outcome stored as its row stores it, and replayed from there. */
  function keyed() {
    const stored = new Map<string, unknown>();
    return {
      runOn: async <T>(
        _tx: Transaction,
        request: { readonly scope: string; readonly key: string },
        effect: (on: Transaction) => Promise<T>,
      ) => {
        const at = `${request.scope}:${request.key}`;
        if (stored.has(at)) return { outcome: stored.get(at) as T, replayed: true };
        const outcome = JSON.parse(JSON.stringify(await effect(tx))) as T;
        stored.set(at, outcome);
        return { outcome, replayed: false };
      },
    };
  }

  const serviceOver = () =>
    createPayouts({
      settings,
      idempotency: keyed() as never,
      store: store(live()).store,
      log: { info: () => undefined },
      clock: async () => NOW,
    });

  const named = (one: (typeof THREE)[number]) => ({
    releaseId: one.releaseId,
    enrollmentId: one.enrollmentId,
    milestone: one.milestone,
    amount_piasters: one.amount,
  });

  it('each mark answers its own release: 7,000, 1,750 and 2,800 EGP', async () => {
    const service = serviceOver();
    for (const one of THREE) {
      expect(
        await service.mark(tx, ADMIN, {
          releaseId: one.releaseId,
          idempotencyKey: `${KEY}${one.releaseId.slice(-1)}`,
        }),
      ).toEqual({ teacherUserId: T1, release: named(one), replayed: false });
    }
  });

  it('each unmark answers its own release after the mark’s columns are cleared', async () => {
    const service = serviceOver();
    for (const one of THREE) {
      await service.mark(tx, ADMIN, {
        releaseId: one.releaseId,
        idempotencyKey: `m${KEY}${one.releaseId.slice(-1)}`,
      });
    }
    for (const one of THREE) {
      expect(
        await service.unmark(tx, ADMIN, {
          releaseId: one.releaseId,
          reason: 'the transfer did not go through',
          idempotencyKey: `u${KEY}${one.releaseId.slice(-1)}`,
        }),
      ).toEqual({ teacherUserId: T1, release: named(one), replayed: false });
    }
  });

  it('a replay answers the first call’s release from the key', async () => {
    const service = serviceOver();
    const [first] = THREE;
    const mark = { releaseId: first.releaseId, idempotencyKey: `m${KEY}` };
    const unmark = {
      ...mark,
      reason: 'the transfer did not go through',
      idempotencyKey: `u${KEY}`,
    };
    await service.mark(tx, ADMIN, mark);
    await service.unmark(tx, ADMIN, unmark);

    expect(await service.mark(tx, ADMIN, mark)).toEqual({
      teacherUserId: T1,
      release: named(first),
      replayed: true,
    });
    expect(await service.unmark(tx, ADMIN, unmark)).toEqual({
      teacherUserId: T1,
      release: named(first),
      replayed: true,
    });
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T032 (B-FA; SRS DEC-120, FR-762; the owner's «ب» on DEC-119's excuse and his (b), 2026-12-01;
// the review session's amendments): an administrator's excused release on a recitation teacher's
// dropout and its cancel. E6: a recitation package of 10,000 EGP, 10 sessions, the share 70 %, 5
// delivered, closed on the teacher's stop: the cap is 5 × 700 = 3,500 EGP. The worked example of 4 ×
// 200 with a 300 fee and 2 taken (385.00; 006:T035, FR-765) is the cap's rule spec's and the DB spec's.
describe('payouts.addExcused and payouts.cancelExcused (006:T032, DEC-120)', () => {
  const E6 = id(106);
  const KEY = 'e'.repeat(16);
  const REASON = 'the teacher fell ill';
  const EXCUSED = id(506);
  const dropout = (
    overrides: { readonly track?: 'recitation' | 'ijazah_track'; readonly reason?: string } = {},
  ) => {
    const added: unknown[] = [];
    const locks: unknown[] = [];
    const cancels: unknown[] = [];
    const rows: (ReleaseRow & { markedAt: Date | null; cancelledAt: Date | null })[] = [];
    const known = (ids: readonly string[]) => ids.includes(E6);
    const extra: Partial<PayoutsStore> = {
      reads: {
        shareOrdersOf: async (_tx, ids) =>
          new Map(
            known(ids) ? [[E6, [{ ...order(fixtures[0] as Fixture), enrollmentId: E6 }]]] : [],
          ),
        releasesOf: async (_tx, ids) =>
          rows.filter((row) => ids.includes(row.enrollmentId) && row.cancelledAt === null),
        enrollmentsAmong: async (_tx, ids) =>
          new Map(
            known(ids)
              ? [
                  [
                    E6,
                    {
                      enrollmentId: E6,
                      teacherUserId: T1,
                      studentUserId: id(206),
                      track: overrides.track ?? 'recitation',
                      status: 'cancelled' as const,
                      sessionCount: 10,
                      cancellationReason: 'admin',
                      programme: null,
                    },
                  ],
                ]
              : [],
          ),
        sessionsAmong: async (_tx, ids) => new Map(known(ids) ? [[E6, sessions(5)]] : []),
        casesAmong: async (_tx, ids) =>
          new Map(
            known(ids)
              ? [
                  [
                    E6,
                    [
                      {
                        caseId: id(406),
                        reason: overrides.reason ?? 'teacher_ended',
                        status: 'open' as const,
                        createdAt: NOW,
                      },
                    ],
                  ],
                ]
              : [],
          ),
        openMattersAmong: async () => new Set(),
        caseRecordOf: async () => null,
        offerQuotesOf: async () => new Map(),
        renewedAmong: async () => new Set(),
        makeupsAmong: async () => new Map(),
      },
      lockForExcuse: async (_tx, ids) => void locks.push(ids),
      insertExcused: async (_tx, release) => {
        added.push(release);
        const row = {
          id: rows.length === 0 ? EXCUSED : id(507),
          enrollmentId: release.enrollmentId,
          teacherUserId: release.teacherUserId,
          milestone: 'dropout_excused' as const,
          amount_piasters: release.amount_piasters,
          dueAt: release.dueAt,
          markedAt: null,
          refundTakenOff_piasters: piasters(0),
          topup_piasters: piasters(0),
          cancelledAt: null,
        };
        rows.push(row);
        return row;
      },
      releaseById: async (_tx, releaseId) =>
        rows.find((row) => row.id === releaseId) ??
        ((): CheckedRelease | null => {
          const one = written.find((row) => row.id === releaseId);
          return one === undefined ? null : { ...one, cancelledAt: null };
        })(),
      cancelExcused: async (_tx, cancel) => {
        cancels.push(cancel);
        const row = rows.find((one) => one.id === cancel.releaseId);
        if (row === undefined || row.markedAt !== null || row.cancelledAt !== null) return false;
        row.cancelledAt = cancel.at;
        return true;
      },
      markRelease: async (_tx, mark) => {
        const row = rows.find((one) => one.id === mark.releaseId);
        return row !== undefined && row.markedAt === null && row.cancelledAt === null ? row : null;
      },
    };
    return { ...payouts(extra), added, locks, cancels, rows };
  };
  const add = (amount: number) => ({
    enrollmentId: E6,
    amount_piasters: amount,
    reason: REASON,
    idempotencyKey: KEY,
  });
  const cancel = (releaseId: string, reason = 'the wrong amount was typed') => ({
    releaseId,
    reason,
    idempotencyKey: KEY,
  });
  const refusalOf = (call: Promise<unknown>): Promise<DomainError | undefined> =>
    call.then(
      () => undefined,
      (error: unknown) => error as DomainError,
    );
  const conflict = (cause: string, path = 'enrollmentId') =>
    new DomainError('CONFLICT', undefined, { details: [{ path, code: cause }] });

  it('red first: adds at the cap, 3,500 EGP, under the account’s and the enrollment’s locks, due at once, the cap kept for the audit', async () => {
    const { service, added, locks, lines } = dropout();
    expect(await service.addExcused(tx, ADMIN, add(350_000))).toEqual({
      teacherUserId: T1,
      release: {
        releaseId: EXCUSED,
        enrollmentId: E6,
        milestone: 'dropout_excused',
        amount_piasters: 350_000,
      },
      cap_piasters: 350_000,
      replayed: false,
    });
    expect(locks).toEqual([{ teacherUserId: T1, enrollmentId: E6 }]);
    expect(added).toEqual([
      // 003:T147: no discount, so nothing of it is the platform's.
      {
        enrollmentId: E6,
        teacherUserId: T1,
        amount_piasters: 350_000,
        topup_piasters: 0,
        dueAt: NOW,
      },
    ]);
    expect(lines).toEqual([
      [
        { adminId: ADMIN, enrollmentId: E6, releaseId: EXCUSED, teacherUserId: T1 },
        "An excused release of the teacher's share was added",
      ],
    ]);
    expect(JSON.stringify(lines)).not.toContain('ill');
  });

  it('red first: refuses one piaster above the cap, above_cap, writing nothing', async () => {
    const { service, added, lines } = dropout();
    expect(await refusalOf(service.addExcused(tx, ADMIN, add(350_001)))).toEqual(
      conflict('above_cap'),
    );
    expect(added).toEqual([]);
    expect(lines).toEqual([
      [
        { adminId: ADMIN, enrollmentId: E6, errorCode: 'CONFLICT', reason: 'above_cap' },
        "A payout release's excused add was refused",
      ],
    ]);
  });

  it('red first: refuses an amount not whole piasters above zero, amount_invalid, before any lock', async () => {
    for (const amount of [0, -1, 1.5]) {
      const { service, added, locks } = dropout();
      expect(await refusalOf(service.addExcused(tx, ADMIN, add(amount)))).toEqual(
        conflict('amount_invalid'),
      );
      expect([added, locks]).toEqual([[], []]);
    }
  });

  it('red first: refuses the ijazah track, not_recitation, and a close that is no teacher’s dropout, not_teacher_dropout', async () => {
    expect(
      await refusalOf(dropout({ track: 'ijazah_track' }).service.addExcused(tx, ADMIN, add(100))),
    ).toEqual(conflict('not_recitation'));
    expect(
      await refusalOf(
        dropout({ reason: 'student_complaint_ended' }).service.addExcused(tx, ADMIN, add(100)),
      ),
    ).toEqual(conflict('not_teacher_dropout'));
  });

  it('red first: refuses a second live one, excused_live; after a cancel, adds the correct amount again', async () => {
    const { service, rows } = dropout();
    await service.addExcused(tx, ADMIN, add(350_000));
    expect(await refusalOf(service.addExcused(tx, ADMIN, add(100_000)))).toEqual(
      conflict('excused_live'),
    );
    await service.cancelExcused(tx, ADMIN, cancel(EXCUSED));
    await service.addExcused(tx, ADMIN, add(100_000));
    expect(rows.map(({ amount_piasters, cancelledAt }) => [amount_piasters, cancelledAt])).toEqual([
      [350_000, NOW],
      [100_000, null],
    ]);
  });

  it('red first: refuses an unknown enrollment NOT_FOUND', async () => {
    const refused = await refusalOf(
      dropout().service.addExcused(tx, ADMIN, { ...add(100), enrollmentId: id(199) }),
    );
    expect(refused?.code).toBe('NOT_FOUND');
  });

  it('red first: cancels an unmarked excused release with its reason, one line of ids', async () => {
    const { service, cancels, lines } = dropout();
    await service.addExcused(tx, ADMIN, add(350_000));
    lines.length = 0;
    expect(await service.cancelExcused(tx, ADMIN, cancel(EXCUSED))).toEqual({
      teacherUserId: T1,
      release: {
        releaseId: EXCUSED,
        enrollmentId: E6,
        milestone: 'dropout_excused',
        amount_piasters: 350_000,
      },
      replayed: false,
    });
    expect(cancels).toEqual([
      { releaseId: EXCUSED, adminId: ADMIN, at: NOW, reason: 'the wrong amount was typed' },
    ]);
    expect(lines).toEqual([
      [
        { adminId: ADMIN, releaseId: EXCUSED, enrollmentId: E6, teacherUserId: T1 },
        "An excused release of the teacher's share was cancelled",
      ],
    ]);
    expect(JSON.stringify(lines)).not.toContain('wrong');
  });

  it('red first: refuses a cancel of a marked one already_marked, of a cancelled one cancelled, of another release not_excused, of none NOT_FOUND', async () => {
    const marked = dropout();
    await marked.service.addExcused(tx, ADMIN, add(350_000));
    (marked.rows[0] as { markedAt: Date | null }).markedAt = NOW;
    expect(await refusalOf(marked.service.cancelExcused(tx, ADMIN, cancel(EXCUSED)))).toEqual(
      conflict('already_marked', 'releaseId'),
    );
    const twice = dropout();
    await twice.service.addExcused(tx, ADMIN, add(350_000));
    await twice.service.cancelExcused(tx, ADMIN, cancel(EXCUSED));
    expect(await refusalOf(twice.service.cancelExcused(tx, ADMIN, cancel(EXCUSED)))).toEqual(
      conflict('cancelled', 'releaseId'),
    );
    const other = dropout();
    expect(await refusalOf(other.service.cancelExcused(tx, ADMIN, cancel(id(502))))).toEqual(
      conflict('not_excused', 'releaseId'),
    );
    expect((await refusalOf(other.service.cancelExcused(tx, ADMIN, cancel(id(599)))))?.code).toBe(
      'NOT_FOUND',
    );
  });

  it('red first: refuses to mark a cancelled excused release, cancelled (the review session’s amendment 1)', async () => {
    const { service, lines } = dropout();
    await service.addExcused(tx, ADMIN, add(350_000));
    await service.cancelExcused(tx, ADMIN, cancel(EXCUSED));
    lines.length = 0;
    expect(
      await refusalOf(service.mark(tx, ADMIN, { releaseId: EXCUSED, idempotencyKey: KEY })),
    ).toEqual(conflict('cancelled', 'releaseId'));
    expect(lines).toEqual([
      [
        { adminId: ADMIN, releaseId: EXCUSED, errorCode: 'CONFLICT', reason: 'cancelled' },
        "A payout release's mark was refused",
      ],
    ]);
  });

  it('red first: answers a replay of either from the key, writing nothing again', async () => {
    const { service, added, cancels } = (() => {
      const once = dropout();
      return { ...once, service: payouts({}, true).service };
    })();
    expect(await service.addExcused(tx, ADMIN, add(350_000))).toEqual({
      teacherUserId: T1,
      replayed: true,
    });
    expect(await service.cancelExcused(tx, ADMIN, cancel(EXCUSED))).toEqual({
      teacherUserId: T1,
      replayed: true,
    });
    expect([added, cancels]).toEqual([[], []]);
  });
});

// 003:T142 (FR-419; SRS DEC-134, DEC-89 as amended): «وصلك», the caller's paid releases newest
// first, 20 a load, read through `paidReleasesOf` for the caller's own id; the cursor the service
// writes names the last row's paid instant and id, so a page after it is stable on ties.
describe('teacher.dues.paid: «وصلك», 20 a load (003:T142)', () => {
  /** `count` releases of T1 marked paid, two to a day from 2026-11-01, ids ascending. */
  const paidRows = (count: number): ReleaseRow[] =>
    Array.from({ length: count }, (_, index) => ({
      id: id(1000 + index),
      enrollmentId: id(2000 + index),
      teacherUserId: T1,
      milestone: index % 2 === 0 ? 'recitation_end' : 'ijazah_half',
      amount_piasters: piasters(100_000 + index),
      dueAt: new Date('2026-10-13T10:00:00Z'),
      markedAt: new Date(addDays(new Date('2026-11-01T09:00:00Z'), Math.floor(index / 2))),
      refundTakenOff_piasters: piasters(0),
      topup_piasters: piasters(0),
    }));
  const reading = (rows: readonly ReleaseRow[]) => {
    const calls: unknown[] = [];
    const run = payouts({
      paidReleasesOf: async (_tx, teacherUserId, page) => {
        calls.push({ teacherUserId, ...page });
        return paidOf(rows, teacherUserId, page.after).slice(0, page.take);
      },
    });
    return { ...run, calls };
  };

  it('answers his paid releases newest first, 20, and a cursor while more follow', async () => {
    const rows = paidRows(25);
    const { service, calls } = reading(rows);

    const first = await service.teacherDuesPaid(tx, T1, {});

    expect(calls).toEqual([{ teacherUserId: T1, take: 21 }]);
    expect(first.items).toHaveLength(20);
    expect(first.items[0]).toEqual({
      part: 'recitation_end',
      amount_piasters: 100_024,
      paidAt: '2026-11-13T09:00:00.000Z',
    });
    // Two to a day: the later id first on a tie.
    expect(first.items.slice(1, 3).map(({ amount_piasters }) => amount_piasters)).toEqual([
      100_023, 100_022,
    ]);
    expect(first.nextCursor).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('reads the page after its cursor, by the date then the id, and none after the last', async () => {
    const rows = paidRows(25);
    const { service, calls } = reading(rows);
    const first = await service.teacherDuesPaid(tx, T1, {});

    const second = await service.teacherDuesPaid(tx, T1, { cursor: first.nextCursor ?? '' });

    expect(calls[1]).toEqual({
      teacherUserId: T1,
      take: 21,
      after: { markedAt: new Date('2026-11-03T09:00:00Z'), id: id(1005) },
    });
    expect(second.items.map(({ amount_piasters }) => amount_piasters)).toEqual([
      100_004, 100_003, 100_002, 100_001, 100_000,
    ]);
    expect(second).not.toHaveProperty('nextCursor');
    const amounts = [...first.items, ...second.items].map(({ amount_piasters }) => amount_piasters);
    expect(new Set(amounts).size).toBe(25);
  });

  it('answers a page of exactly 20 with no cursor, and none with nothing paid', async () => {
    expect(await reading(paidRows(20)).service.teacherDuesPaid(tx, T1, {})).not.toHaveProperty(
      'nextCursor',
    );
    expect(await reading([]).service.teacherDuesPaid(tx, T1, {})).toEqual({ items: [] });
  });

  it('asks for the caller’s own releases only, and drops another’s a read hands back', async () => {
    const own = paidRows(2);
    const other: ReleaseRow = { ...own[0]!, id: id(1999), teacherUserId: T2 };
    const { service, calls } = reading([...own, other]);
    const answer = await payouts({
      paidReleasesOf: async () => [...paidOf(own, T1, undefined), { ...other, markedAt: NOW }],
    }).service.teacherDuesPaid(tx, T1, {});

    expect(answer.items).toHaveLength(2);
    expect(JSON.stringify(answer)).not.toContain(id(1999));
    await service.teacherDuesPaid(tx, T2, {});
    expect(calls).toEqual([{ teacherUserId: T2, take: 21 }]);
  });

  it('carries no order, enrollment or student id and no name', async () => {
    const text = JSON.stringify(await reading(paidRows(3)).service.teacherDuesPaid(tx, T1, {}));
    for (const leak of [id(2000), id(1000), 'enrollmentId', 'student', 'name-', T1]) {
      expect(text).not.toContain(leak);
    }
  });

  it.each([
    ['a cursor it did not write', 'bm90LWEtY3Vyc29y'],
    ['a cursor of no date', Buffer.from(`never~${id(1000)}`).toString('base64url')],
    ['a cursor of no id', Buffer.from('2026-11-03T09:00:00.000Z~x').toString('base64url')],
  ])('refuses %s VALIDATION_FAILED, reading nothing, logged by ids', async (_case, cursor) => {
    const { service, calls, lines } = reading(paidRows(3));

    await expect(service.teacherDuesPaid(tx, T1, { cursor })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    expect(calls).toEqual([]);
    expect(lines).toEqual([
      [
        { teacherUserId: T1, errorCode: 'VALIDATION_FAILED', reason: 'bad_cursor' },
        expect.any(String),
      ],
    ]);
  });
});

// 003:T149 (DEC-162), 003:T120 (DEC-85): E2's written, unmarked 7,000 read on each surface while a case
// is open on its enrollment or after the teacher left its ijazah programme, and its mark.
describe('003:T120 a written release that is not to be paid now, on each surface', () => {
  const over = (
    change: {
      readonly open?: true;
      readonly left?: true;
      readonly missed?: number;
    },
    extra: Partial<PayoutsStore> = {},
  ): Partial<PayoutsStore> => {
    const { reads } = store().store;
    return {
      reads: {
        ...reads,
        openMattersAmong: async () => new Set(change.open ? [id(102)] : []),
        enrollmentsAmong: async (on, ids) =>
          new Map(
            [...(await reads.enrollmentsAmong(on, ids))].map(([enrollmentId, one]) => [
              enrollmentId,
              enrollmentId === id(102) && change.left
                ? { ...one, track: 'ijazah_track' as const, status: 'cancelled' as const }
                : one,
            ]),
          ),
        casesAmong: async (_tx, ids) =>
          new Map(
            change.left && ids.includes(id(102))
              ? [
                  [
                    id(102),
                    [
                      {
                        caseId: id(402),
                        reason: 'teacher_ended' as const,
                        status: 'resolved' as const,
                        createdAt: NOW,
                      },
                    ],
                  ],
                ]
              : [],
          ),
        sessionsAmong: async (on, ids) =>
          new Map(
            [...(await reads.sessionsAmong(on, ids))].map(([enrollmentId, among]) => [
              enrollmentId,
              enrollmentId === id(102)
                ? among.map((one) =>
                    one.sequenceNumber > 10 - (change.missed ?? 0)
                      ? { ...one, status: 'student_no_show' as const }
                      : one,
                  )
                : among,
            ]),
          ),
      },
      ...extra,
    };
  };
  const ofE2 = <T extends { readonly releaseId?: string | undefined }>(rows: readonly T[]) =>
    rows.find(({ releaseId }) => releaseId === id(502));

  it('a case open: held and waiting in his dues and in the panel, and out of «due now»', async () => {
    const { service } = payouts(over({ open: true }));
    const dues = await service.teacherDues(tx, T1);
    expect(dues.held_piasters).toBe(1_400_000);
    expect(dues.releases.map(({ state, waitsForCase }) => [state, waitsForCase])).toEqual([
      ['paid', false],
      ['held', true],
      ['held', false],
    ]);
    const detail = await service.get(tx, ADMIN, T1);
    expect(ofE2(detail.releases)).toMatchObject({ state: 'held', waitsForCase: true });
    expect(ofE2(detail.releases)).not.toHaveProperty('withdrawn');
    const { items } = await service.list(tx, ADMIN, { dueOnly: true });
    expect(items.map(({ teacher }) => teacher.userId)).toEqual([T2]);
  });

  it('the teacher left the ijazah programme: withdrawn, in none of the totals', async () => {
    const { service } = payouts(over({ left: true }));
    const dues = await service.teacherDues(tx, T1);
    expect(dues).toMatchObject({ held_piasters: 700_000, paid_piasters: 700_000 });
    const withdrawn = { state: 'held', waitsForCase: true, withdrawn: true };
    expect(dues.releases).toContainEqual(expect.objectContaining(withdrawn));
    expect(ofE2((await service.get(tx, ADMIN, T1)).releases)).toMatchObject(withdrawn);
  });

  it.each([
    ['waits_for_case', { open: true }],
    ['withdrawn', { left: true }],
  ] as const)(
    'its mark is refused %s under the enrollment’s lock, writing nothing',
    async (reason, change) => {
      const locks: unknown[] = [];
      const { service, marks, lines } = payouts(
        over(change, { lockForExcuse: async (_tx, ids) => void locks.push(ids) }),
      );
      const refused = await service
        .mark(tx, ADMIN, { releaseId: id(502), idempotencyKey: 'k'.repeat(16) })
        .catch((error: unknown) => error);
      expect(refused).toMatchObject({
        code: 'CONFLICT',
        details: [{ path: 'releaseId', code: reason }],
      });
      expect(locks).toEqual([{ teacherUserId: T1, enrollmentId: id(102) }]);
      expect(marks).toEqual([]);
      expect(lines).toEqual([
        [
          { adminId: ADMIN, releaseId: id(502), errorCode: 'CONFLICT', reason },
          "A payout release's mark was refused",
        ],
      ]);
    },
  );

  it('the absences a written end left out show where the rules still give its amount (003:T149)', async () => {
    // Held to the seventh of ten: 4,900 written, 2,100 the platform's.
    const amounted = (amount: number, change: Parameters<typeof over>[0]) => {
      const base = over(change);
      return {
        ...base,
        reads: {
          ...(base.reads as PayoutsStore['reads']),
          releasesOf: async (_tx: Transaction, ids: readonly string[]) =>
            written
              .filter(({ enrollmentId }) => ids.includes(enrollmentId))
              .map((row) =>
                row.id === id(502) ? { ...row, amount_piasters: piasters(amount) } : row,
              ),
        },
      };
    };
    const read = async (amount: number) => {
      const { service } = payouts(amounted(amount, { missed: 3 }));
      const row = ofE2((await service.get(tx, ADMIN, T1)).releases);
      const dues = (await service.teacherDues(tx, T1)).releases[1];
      expect(dues?.absences_piasters).toBe(row?.absences_piasters);
      return row?.absences_piasters;
    };
    expect(await read(490_000)).toBe(210_000);
    // Written whole, before the rule: its amount is not explained by the absences.
    expect(await read(700_000)).toBeUndefined();
  });
});
