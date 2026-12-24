// 006:T025 (B-FA; SRS DEC-115; FR-735, FR-737; kernel.md's `freeOffers` and `end-free-offers`
// rows; the conflict check's §2.6) over the real tables, as the application role.
//
// TWO TURN-ONS AT ONCE. Two administrators turn the same track's offer on, both inside their
// transactions at a barrier before either takes the track's `lockKey('free-assessment', …)`. The
// second waits on the key, then reads the first's open offer: one offer, the other refused
// `free_offer_open`. Observed red first against the mutant M-f1 «no track key» (`lockTrack` a no-op):
// both read no open offer and both insert, and the second meets the partial unique (rule 88) as a
// unique violation, not the refusal.
//
// THE END AT THE END DATE. An open offer whose `ends_at` has passed is ended by `createFreeOfferEnds`
// with `end_reason = 'end_date'`, no administrator, and one `audit_logs` row
// `free_offer.ended_on_date` by its `started_by` (the owner's change to lane f's Q-f4), handed to
// the writer on the end's own transaction (the admin module's writer is `worker.ts`' to bind: no
// spec outside the admin module imports it, R-API-4); run twice, one end and one row (R-API-14).
//
// Each case first ends whatever offer of its track another run left open (rule 88's UPDATE of the
// end's columns, the one write the role has), so no case depends on rows another run leaves.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import type { PackageTrack } from '../../packages/contracts/src/index.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createFreeOfferAdmin,
  createFreeOfferEnds,
} from '../../apps/api/src/modules/booking/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import type { AuditRecord } from '../../apps/api/src/platform/audit/audit-writer.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { addHours } from '../../packages/time/src/index.js';

let database: Database;

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await closeDatabase(database);
});

const log = { info: () => undefined };

/** The settings a turn-on reads: both tracks' fees set, the conflict check's numbers. */
const settings: SettingsReader = {
  read: async (key, schema) =>
    schema.parse(
      (
        {
          assessment_price_egypt_usd_cents: 1_000,
          assessment_price_usd_cents: 1_000,
          recitation_assessment_price_egypt_usd_cents: 600,
          recitation_assessment_price_usd_cents: 600,
          free_assessment_count_ijazah: 1,
          free_assessment_every_days_ijazah: 1,
          free_assessment_daily_cap_ijazah: 10,
          free_assessment_count_recitation: 1,
          free_assessment_every_days_recitation: 1,
          free_assessment_daily_cap_recitation: 20,
          // B-FA lane x (Q-a2): the list's page.
          admin_list_page_size: 20,
        } as Record<string, unknown>
      )[key],
    ),
};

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

/** Ends the track's open offer another run left, as an administrator would. */
async function endOpen(track: PackageTrack, adminId: string): Promise<void> {
  await database.freeAssessmentOffer.updateMany({
    where: { track, endedAt: null },
    data: { endedAt: new Date(), endedBy: adminId, endReason: 'admin' },
  });
}

/** A barrier every caller reaches before any goes on. */
function barrier(parties: number): () => Promise<void> {
  let arrived = 0;
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  return async () => {
    arrived += 1;
    if (arrived === parties) open();
    await gate;
  };
}

function causeOf(reason: unknown): string {
  if (!(reason instanceof DomainError)) return `not a refusal: ${String(reason)}`;
  return reason.details?.find(({ path }) => path === 'cause')?.code ?? reason.code;
}

describe('two turn-ons of one track at once (006:T025; rule 88)', () => {
  it('write one offer, and refuse the other free_offer_open', async () => {
    const admins = [await admin(), await admin()];
    await endOpen('ijazah_track', admins[0] ?? '');
    const meet = barrier(2);
    const offers = createFreeOfferAdmin({
      settings,
      log,
      idempotency: {
        runOn: async <T>(
          tx: Transaction,
          _request: unknown,
          effect: (on: Transaction) => Promise<T>,
        ) => {
          await meet();
          return { outcome: await effect(tx), replayed: false };
        },
      },
    });

    try {
      const outcomes = await Promise.allSettled(
        admins.map((adminId, index) =>
          database.$transaction(
            (tx: Transaction) =>
              offers.start(tx, adminId, {
                track: 'ijazah_track',
                confirmation: 'تشغيل',
                period: { mode: 'same_day_for_all', days: 7 },
                idempotencyKey: `free-offer-race-000${String(index)}`,
              }),
            { timeout: 30_000 },
          ),
        ),
      );

      const refusals = outcomes.flatMap((outcome) =>
        outcome.status === 'rejected' ? [causeOf(outcome.reason)] : [],
      );
      expect(refusals).toEqual(['free_offer_open']);
      const open = await database.freeAssessmentOffer.findMany({
        where: { track: 'ijazah_track', endedAt: null },
        select: { startedBy: true, periodMode: true, periodDays: true },
      });
      expect(open).toHaveLength(1);
      expect(admins).toContain(open[0]?.startedBy);
      expect(open[0]).toMatchObject({ periodMode: 'same_day_for_all', periodDays: 7 });
    } finally {
      // Whatever the outcome, no offer of this case is left open for another run (rule 88).
      await endOpen('ijazah_track', admins[0] ?? '');
    }
  });
});

describe('the end at the end date (006:T025; FR-737; the owner’s change to Q-f4)', () => {
  it('ends the offer end_date with no administrator, one audit row by its started_by; run twice, once', async () => {
    const starter = await admin();
    await endOpen('recitation', starter);
    const [clock] = await database.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
    const now = clock?.now ?? new Date();
    const offer = await database.freeAssessmentOffer.create({
      data: {
        track: 'recitation',
        startedAt: new Date(addHours(now, -2)),
        startedBy: starter,
        endsAt: new Date(addHours(now, -1)),
        periodMode: 'none',
        startedWith: { count: 1, everyDays: 1, dailyCap: 20 },
      },
      select: { id: true },
    });
    const written: { readonly record: AuditRecord; readonly onTheEnd: boolean }[] = [];
    const ends = createFreeOfferEnds({
      transactions: { run: (work) => database.$transaction(work, { timeout: 30_000 }) },
      // The record and whether the end is already written on the transaction it is handed.
      audit: {
        write: async (tx, record) => {
          const row = await tx.freeAssessmentOffer.findUniqueOrThrow({
            where: { id: offer.id },
            select: { endReason: true },
          });
          written.push({ record, onTheEnd: row.endReason === 'end_date' });
        },
      },
      log,
    });

    try {
      await ends.endDue();
      await ends.endDue();

      const row = await database.freeAssessmentOffer.findUniqueOrThrow({
        where: { id: offer.id },
        select: { endedAt: true, endedBy: true, endReason: true },
      });
      expect(row).toMatchObject({ endedBy: null, endReason: 'end_date' });
      expect(row.endedAt).not.toBeNull();
      expect(written).toHaveLength(1);
      expect(written[0]).toMatchObject({
        onTheEnd: true,
        record: {
          adminId: starter,
          action: 'free_offer.ended_on_date',
          targetType: 'admin',
          targetId: starter,
          after: { offerId: offer.id, track: 'recitation', endReason: 'end_date' },
        },
      });
    } finally {
      // No offer of this case is left open for another run (rule 88).
      await endOpen('recitation', starter);
    }
  });
});

// B-FA lane x (T031; Q-a2, the owner's «موافق», 2026-12-01): the list's page read names the
// administrators who started and ended each offer, read through the offer's own relations to
// `admin_users` (the precedent: `catalog/credential-review.repository.ts`' `reviewedByAdmin`).
// Written before the read, run red first.
describe('the offers list names the administrators (B-FA lane x, Q-a2)', () => {
  it('answers each offer’s starter and ender by display name', async () => {
    const named = async (displayName: string) =>
      (
        await database.adminUser.create({
          data: {
            email: `probe-admin-${randomUUID()}@example.invalid`,
            passwordHash: 'probe-hash',
            mfaSecretEncrypted: Buffer.from('probe'),
            displayName,
            isActive: true,
          },
          select: { id: true },
        })
      ).id;
    const starter = await named(`بادئ ${randomUUID().slice(0, 8)}`);
    const ender = await named(`منهي ${randomUUID().slice(0, 8)}`);
    await endOpen('recitation', starter);
    const offers = createFreeOfferAdmin({
      settings,
      log,
      idempotency: {
        runOn: async <T>(
          tx: Transaction,
          _request: unknown,
          effect: (on: Transaction) => Promise<T>,
        ) => ({ outcome: await effect(tx), replayed: false }),
      },
    });
    try {
      const started = await database.$transaction((tx: Transaction) =>
        offers.start(tx, starter, {
          track: 'recitation',
          confirmation: 'تشغيل',
          period: { mode: 'none' },
          idempotencyKey: `free-offer-names-${randomUUID()}`,
        }),
      );
      await database.$transaction((tx: Transaction) =>
        offers.end(tx, ender, {
          track: 'recitation',
          confirmation: 'إيقاف',
          idempotencyKey: `free-offer-names-${randomUUID()}`,
        }),
      );
      const { items } = await database.$transaction((tx: Transaction) => offers.list(tx, {}));
      const shown = items.find(({ offerId }) => offerId === started.outcome.offer.offerId);
      const names = await database.adminUser.findMany({
        where: { id: { in: [starter, ender] } },
        select: { id: true, displayName: true },
      });
      const nameOf = (adminId: string) => names.find(({ id }) => id === adminId)?.displayName;
      expect(shown?.startedByName).toBe(nameOf(starter));
      expect(shown?.endedByName).toBe(nameOf(ender));
    } finally {
      await endOpen('recitation', starter);
    }
  });
});
