// 006:T032 (B-FA; SRS DEC-120, FR-762; the owner's «ب» on DEC-119's excuse and his (b), 2026-12-01;
// the review session's amendments; ERD §15 rules 62 as amended and 94; kernel.md, the excused
// release's rows) — an administrator's excused release on a recitation teacher's dropout over the
// real tables, the payouts' service and its store over the real queries:
//
//   - the money: 4 × 200 EGP, the fee 300, 2 sessions taken, the teacher gone: the cap is 210 +
//     2 × 87.50 = 385.00 (006:T035, FR-765: a recitation programme is a month at most; the example
//     was 12 × 200 with 5 taken, 822.50). 385.00 is added, 385.01 refused `above_cap`; a cancel keeps
//     the row, and the correct amount is added again; a second live one is refused `excused_live`;
//   - two adds at once: the account's key share and the enrollment's row lock order them, so the
//     second reads the first's row and is refused `excused_live`; one live row;
//   - a cancel and a mark at once: exactly one wins, the other refused by name; a marked one is never
//     cancelled, a cancelled one never marked;
//   - a cancelled excused release is invisible on the teacher's dues and the administrator's lists.
//
// The enrollment and its releases are real rows (the foreign keys, the locks, the partial uniques);
// what the cap is computed from (the orders, the sessions, the case) is handed in, as
// `share-release-race.spec.ts` hands the sweep's in, except the written releases, which are read
// from the real table. The last case reads every owner for real.
//
// Observed red: each case under its named mutant, restored and `cmp`-checked (lane m's R files):
// M-T032-2 (`lockForExcuse` takes no lock), M-T032-3 (the mark's update without `cancelled_at IS
// NULL`), M-T032-4 (`releasesOf` and `releasesAfter` without the cancel filter), M-T032-5 (the cap
// check dropped).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createPayouts,
  payoutsStoreOver,
  type ReleaseReads,
  releasesOf,
} from '../../apps/api/src/modules/payments/index.js';
import type { EnrollmentSessionRow } from '../../apps/api/src/modules/sessions/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import type { PayoutsListItem } from '../../packages/contracts/src/admin/payouts.js';
import { piasters } from '../../packages/money/src/index.js';
import { addDays } from '../../packages/time/src/index.js';
import { confirmationWorld } from './confirmation-world.js';

let database: Database;

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 6,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await closeDatabase(database);
});

const { world } = confirmationWorld(() => database);
const lines: unknown[][] = [];
const log = { info: (...line: unknown[]) => void lines.push(line) };

async function admin(): Promise<string> {
  const { id } = await database.adminUser.create({
    data: {
      email: `probe-admin-${randomUUID()}@example.invalid`,
      passwordHash: 'probe-hash',
      mfaSecretEncrypted: Buffer.from('probe'),
      displayName: 'Probe administrator',
      isActive: true,
    },
    select: { id: true },
  });
  return id;
}

/** A recitation enrollment closed on the teacher's stop: its real row, its handed-in facts. */
async function dropout({ paidPercent = 100 }: { readonly paidPercent?: number } = {}) {
  const w = await world({ enrollment: { status: 'cancelled', reason: 'teacher_suspended' } });
  const order = (n: number, kind: 'assessment' | 'rest_in_full', gross: number, share: number) => ({
    paymentId: `0199d0a0-0000-7000-8000-${String(900 + n).padStart(12, '0')}`,
    enrollmentId: w.enrollmentId,
    kind,
    instalmentMonth: null,
    // 003:T147: what a discount the platform bears leaves of it, and the rest the platform's.
    paid_piasters: piasters((gross * paidPercent) / 100),
    share_piasters: piasters((share * paidPercent) / 100),
    topup_piasters: piasters((share * (100 - paidPercent)) / 100),
    sharePercent: 70,
    halfPercent: null,
    refund: null,
  });
  /** Session 1 the assessment, then the 4 offer sessions, one month; the first 3 done. */
  const sessions = Array.from({ length: 5 }, (_, index) => ({
    sequenceNumber: index + 1,
    endsAt: new Date(addDays(new Date('2026-10-01T10:00:00Z'), index)),
    status: index < 3 ? 'done' : 'cancelled_by_admin',
    ...(index === 0 ? {} : { programmeMonth: Math.floor((index - 1) / 4) + 1 }),
  })) as unknown as EnrollmentSessionRow[];
  const only = <T>(ids: readonly string[], value: T) =>
    new Map(ids.includes(w.enrollmentId) ? [[w.enrollmentId, value]] : []);
  const reads: ReleaseReads = {
    shareOrdersOf: async (_tx, ids) =>
      only(ids, [order(0, 'assessment', 30_000, 21_000), order(1, 'rest_in_full', 50_000, 35_000)]),
    // The written releases from the real table: the add's own live check reads them.
    releasesOf,
    enrollmentsAmong: async (_tx, ids) =>
      only(ids, {
        enrollmentId: w.enrollmentId,
        teacherUserId: w.teacherId,
        studentUserId: w.studentId,
        track: 'recitation' as const,
        status: 'cancelled' as const,
        sessionCount: 5,
        cancellationReason: 'admin',
        programme: {
          state: 'closed' as const,
          assessmentKind: 'paid' as const,
          total_piasters: piasters(80_000),
          payByAt: null,
          closedAt: new Date('2026-10-20T08:00:00Z'),
          payBlockedOpen: false,
        },
      }),
    sessionsAmong: async (_tx, ids) => only(ids, sessions),
    casesAmong: async (_tx, ids) =>
      only(ids, [
        {
          caseId: randomUUID(),
          reason: 'teacher_ended',
          status: 'open' as const,
          createdAt: new Date('2026-10-20T08:00:00Z'),
        },
      ]),
    openMattersAmong: async () => new Set(),
    caseRecordOf: async () => null,
    offerQuotesOf: async () => new Map(),
    renewedAmong: async () => new Map(),
    makeupsAmong: async () => new Map(),
  };
  return { ...w, reads };
}

/** The payouts over the real store, the facts handed in; `gate` runs inside each keyed effect. */
function payoutsOver(reads: ReleaseReads, gate: (scope: string) => Promise<void> = async () => {}) {
  return createPayouts({
    settings: { read: async (_key, schema) => schema.parse(72) },
    idempotency: {
      runOn: async <T>(
        tx: Transaction,
        request: { readonly scope: string },
        effect: (on: Transaction) => Promise<T>,
      ) => {
        await gate(request.scope);
        return { outcome: await effect(tx), replayed: false };
      },
    } as never,
    store: { ...payoutsStoreOver({ decrypt: () => '' }), reads },
    log,
  });
}

const KEY = 'excused-db-key-00000001';
const REASON = 'the teacher fell ill';

/** One call on a transaction of its own: 'done', or the refusal's code and cause. */
function settled(work: (tx: Transaction) => Promise<unknown>): Promise<string> {
  return database
    .$transaction((tx: Transaction) => work(tx), { timeout: 30_000 })
    .then(
      () => 'done',
      (error: unknown) =>
        error instanceof DomainError
          ? [error.code, error.details?.[0]?.code].filter(Boolean).join(' ')
          : `error ${(error as { code?: string }).code ?? String(error)}`,
    );
}

const rowsOf = (enrollmentId: string) =>
  database.teacherShareRelease.findMany({
    where: { enrollmentId, milestone: 'dropout_excused' },
    orderBy: { id: 'asc' },
    select: { amountPiasters: true, cancelledAt: true, markedAt: true, cancelReason: true },
  });

describe('the excused release’s money (006:T032, DEC-120)', () => {
  it('adds 385.00 at the cap and refuses 385.01; a cancel keeps the row, the correct amount added again; a second live one refused', async () => {
    const one = await dropout();
    const adminId = await admin();
    const payouts = payoutsOver(one.reads);
    const add = (amount: number) =>
      settled((tx) =>
        payouts.addExcused(tx, adminId, {
          enrollmentId: one.enrollmentId,
          amount_piasters: amount,
          reason: REASON,
          idempotencyKey: KEY,
        }),
      );

    expect(await add(38_501)).toBe('CONFLICT above_cap');
    expect(await add(38_500)).toBe('done');
    expect(await add(1_000)).toBe('CONFLICT excused_live');
    const [live] = await database.teacherShareRelease.findMany({
      where: { enrollmentId: one.enrollmentId, milestone: 'dropout_excused' },
      select: { id: true, dueAt: true, createdAt: true },
    });
    // Due at once: at the add's instant (the database's clock in the add's transaction).
    expect(live?.dueAt.getTime()).toBeLessThanOrEqual(live?.createdAt.getTime() ?? 0);
    expect(
      await settled((tx) =>
        payouts.cancelExcused(tx, adminId, {
          releaseId: live?.id ?? '',
          reason: 'the wrong amount was typed',
          idempotencyKey: KEY,
        }),
      ),
    ).toBe('done');
    expect(await add(30_000)).toBe('done');
    expect(await rowsOf(one.enrollmentId)).toEqual([
      expect.objectContaining({
        amountPiasters: 38_500n,
        cancelReason: 'the wrong amount was typed',
      }),
      { amountPiasters: 30_000n, cancelledAt: null, markedAt: null, cancelReason: null },
    ]);
  });
});

describe('two adds at once (kernel.md: the account, then the enrollment)', () => {
  it('red first (M-T032-2): the second waits on the enrollment’s lock, reads the first’s row and is refused excused_live; one live row', async () => {
    const one = await dropout();
    const adminId = await admin();
    // Both calls meet inside their transactions before either reads the cap: the first waits up to
    // a second for the second; under the lock the second cannot come, so the first goes on alone.
    let arrived = 0;
    let release: () => void = () => undefined;
    const met = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reads: ReleaseReads = {
      ...one.reads,
      shareOrdersOf: async (tx, ids) => {
        arrived += 1;
        if (arrived >= 2) release();
        await Promise.race([met, new Promise((resolve) => setTimeout(resolve, 1_000))]);
        return one.reads.shareOrdersOf(tx, ids);
      },
    };
    const payouts = payoutsOver(reads);
    const add = (amount: number) =>
      settled((tx) =>
        payouts.addExcused(tx, adminId, {
          enrollmentId: one.enrollmentId,
          amount_piasters: amount,
          reason: REASON,
          idempotencyKey: KEY,
        }),
      );

    const outcomes = await Promise.all([add(38_500), add(20_000)]);

    expect(outcomes.toSorted()).toEqual(['CONFLICT excused_live', 'done']);
    const rows = await rowsOf(one.enrollmentId);
    expect(rows.filter(({ cancelledAt }) => cancelledAt === null)).toHaveLength(1);
  });
});

describe('a cancel and a mark at once (the owner’s (b); the review session’s amendment 1)', () => {
  /** An excused release of `amount`, unmarked, written by the add itself. */
  async function excused() {
    const one = await dropout();
    const adminId = await admin();
    expect(
      await settled((tx) =>
        payoutsOver(one.reads).addExcused(tx, adminId, {
          enrollmentId: one.enrollmentId,
          amount_piasters: 38_500,
          reason: REASON,
          idempotencyKey: KEY,
        }),
      ),
    ).toBe('done');
    const { id } = await database.teacherShareRelease.findFirstOrThrow({
      where: { enrollmentId: one.enrollmentId, milestone: 'dropout_excused' },
      select: { id: true },
    });
    return { ...one, adminId, releaseId: id };
  }

  it('red first (M-T032-3): the cancel’s update first, the mark waiting on its row lock: the cancel wins, the mark is refused cancelled', async () => {
    const one = await excused();
    let cancelStepped: () => void = () => undefined;
    const cancelRan = new Promise<void>((resolve) => {
      cancelStepped = resolve;
    });
    const payouts = createPayouts({
      settings: { read: async (_key, schema) => schema.parse(72) },
      idempotency: {
        runOn: async <T>(
          tx: Transaction,
          request: { readonly scope: string },
          effect: (on: Transaction) => Promise<T>,
        ) => {
          if (request.scope === 'payouts.cancelExcused') {
            try {
              return { outcome: await effect(tx), replayed: false };
            } finally {
              cancelStepped();
            }
          }
          await cancelRan;
          return { outcome: await effect(tx), replayed: false };
        },
      } as never,
      store: { ...payoutsStoreOver({ decrypt: () => '' }), reads: one.reads },
      log,
    });
    const [cancel, mark] = await Promise.all([
      settled((tx) =>
        payouts.cancelExcused(tx, one.adminId, {
          releaseId: one.releaseId,
          reason: 'the wrong amount was typed',
          idempotencyKey: KEY,
        }),
      ),
      settled((tx) =>
        payouts.mark(tx, one.adminId, { releaseId: one.releaseId, idempotencyKey: KEY }),
      ),
    ]);

    expect({ cancel, mark }).toEqual({ cancel: 'done', mark: 'CONFLICT cancelled' });
    const [row] = await rowsOf(one.enrollmentId);
    expect(row?.markedAt).toBeNull();
    expect(row?.cancelledAt).not.toBeNull();
  });

  it('refuses a cancel of a marked one already_marked', async () => {
    const one = await excused();
    const payouts = payoutsOver(one.reads);
    expect(
      await settled((tx) =>
        payouts.mark(tx, one.adminId, { releaseId: one.releaseId, idempotencyKey: KEY }),
      ),
    ).toBe('done');
    expect(
      await settled((tx) =>
        payouts.cancelExcused(tx, one.adminId, {
          releaseId: one.releaseId,
          reason: 'too late',
          idempotencyKey: KEY,
        }),
      ),
    ).toBe('CONFLICT already_marked');
  });
});

describe('a cancelled excused release is invisible (the review session’s amendment 2)', () => {
  it('red first (M-T032-4): the teacher’s dues and the administrator’s list and detail show the live one only', async () => {
    const w = await world({ enrollment: { status: 'cancelled', reason: 'teacher_suspended' } });
    const adminId = await admin();
    // A paid order with a share, so the enrollment's releases are read (SQL: R-MONEY-6).
    await database.$executeRaw`
      INSERT INTO payments (enrollment_id, gateway, gateway_order_id, gross_piasters, currency, status,
                            expires_at, kind, teacher_share_rate_percent, teacher_share_piasters,
                            confirmed_at, updated_at)
      VALUES (${w.enrollmentId}::uuid, 'fake', ${`fake_ord_${randomUUID()}`}, 100000, 'EGP', 'paid',
              now(), 'package', 70, 70000, now(), now())`;
    const excused = (amount: bigint, cancelled: boolean) =>
      database.teacherShareRelease.create({
        data: {
          enrollmentId: w.enrollmentId,
          teacherUserId: w.teacherId,
          milestone: 'dropout_excused',
          amountPiasters: amount,
          dueAt: new Date('2026-11-20T08:00:00Z'),
          ...(cancelled
            ? {
                cancelledAt: new Date('2026-11-21T08:00:00Z'),
                cancelledByAdminId: adminId,
                cancelReason: 'the wrong amount was typed',
              }
            : {}),
        },
        select: { id: true },
      });
    await excused(38_500n, true);
    const live = await excused(30_000n, false);
    const payouts = createPayouts({
      settings: {
        read: async (key, schema) =>
          schema.parse({ dispute_window_hours: 72, admin_list_page_size: 500 }[key]),
      },
      idempotency: { runOn: async () => ({ outcome: undefined, replayed: false }) } as never,
      store: payoutsStoreOver({ decrypt: () => '' }),
      log,
    });

    const dues = await database.$transaction((tx: Transaction) =>
      payouts.teacherDues(tx, w.teacherId),
    );
    expect(dues.releases.filter(({ part }) => part === 'dropout_excused')).toEqual([
      expect.objectContaining({ amount_piasters: 30_000, state: 'due' }),
    ]);
    const detail = await database.$transaction((tx: Transaction) =>
      payouts.get(tx, adminId, w.teacherId),
    );
    expect(
      detail.releases
        .filter(({ part }) => part === 'dropout_excused')
        .map(({ releaseId, amount_piasters }) => [releaseId, amount_piasters]),
    ).toEqual([[live.id, 30_000]]);
    expect(detail.figures.dueNow_piasters).toBe(30_000);
    // The due list, page by page until this teacher's row.
    let cursor: string | undefined;
    let own: PayoutsListItem | undefined;
    for (let page = 0; page < 20 && own === undefined; page += 1) {
      const list = await database.$transaction(
        (tx: Transaction) =>
          payouts.list(tx, adminId, { dueOnly: true, ...(cursor === undefined ? {} : { cursor }) }),
        { timeout: 60_000 },
      );
      own = list.items.find(({ teacher }) => teacher.userId === w.teacherId);
      cursor = list.nextCursor;
      if (cursor === undefined) break;
    }
    expect(own?.dueNow_piasters).toBe(30_000);
  });
});

// 003:T147 (SRS DEC-160): the cap is of the price before the discount, and the part of an excused
// release above his share of what was paid is recorded as the platform's, beside the amount.
describe('003:T147 the excused release of a discounted package', () => {
  it.each([
    [100, 38_500, 0n],
    [50, 38_500, 19_250n],
    [50, 20_000, 750n],
    [50, 10_000, 0n],
    [0, 38_500, 38_500n],
  ])('%s percent paid, %s added: %s of it the platform’s', async (paidPercent, amount, topup) => {
    const one = await dropout({ paidPercent });
    const payouts = payoutsOver(one.reads);
    const adminId = await admin();
    const add = (asked: number) =>
      settled((tx) =>
        payouts.addExcused(tx, adminId, {
          enrollmentId: one.enrollmentId,
          amount_piasters: asked,
          reason: REASON,
          idempotencyKey: KEY,
        }),
      );
    expect(await add(38_501)).toBe('CONFLICT above_cap');
    expect(await add(amount)).toBe('done');
    expect(
      await database.teacherShareRelease.findMany({
        where: { enrollmentId: one.enrollmentId },
        select: { amountPiasters: true, topupPiasters: true },
      }),
    ).toEqual([{ amountPiasters: BigInt(amount), topupPiasters: topup }]);
  });
});

// 003:T120 (DEC-85; kernel.md, `payouts.mark`'s row): the mark judges under the enrollment's lock, which
// a raised complaint takes too, so one that commits first is read by the mark that waited on it.
describe('003:T120 a mark while a complaint is raised', () => {
  it('waits on the enrollment’s lock, reads the matter and is refused waits_for_case; once it closes, marks', async () => {
    const one = await dropout();
    const { id: releaseId } = await database.teacherShareRelease.create({
      data: {
        enrollmentId: one.enrollmentId,
        teacherUserId: one.teacherId,
        milestone: 'student_complaint_close',
        amountPiasters: 70_000n,
        dueAt: new Date('2026-10-07T10:00:00Z'),
      },
      select: { id: true },
    });
    let matters: readonly string[] = [];
    const payouts = payoutsOver({ ...one.reads, openMattersAmong: async () => new Set(matters) });
    const adminId = await admin();
    const mark = () =>
      settled((tx) => payouts.mark(tx, adminId, { releaseId, idempotencyKey: KEY }));
    let holding = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      holding = resolve;
    });
    let raise = (): void => undefined;
    const raised = new Promise<void>((resolve) => {
      raise = resolve;
    });
    const complaint = database.$transaction(
      async (tx: Transaction) => {
        await tx.$queryRaw`SELECT id FROM enrollments WHERE id = ${one.enrollmentId}::uuid FOR UPDATE`;
        holding();
        await raised;
      },
      { timeout: 30_000 },
    );
    await held;
    const marked = mark();
    // Read by the mark only once it passes the lock.
    await new Promise((resolve) => setTimeout(resolve, 500));
    matters = [one.enrollmentId];
    raise();
    await complaint;
    expect(await marked).toBe('CONFLICT waits_for_case');
    const row = () =>
      database.teacherShareRelease.findUniqueOrThrow({
        where: { id: releaseId },
        select: { markedAt: true },
      });
    expect(await row()).toEqual({ markedAt: null });
    matters = [];
    expect(await mark()).toBe('done');
    expect((await row()).markedAt).not.toBeNull();
  });
});
