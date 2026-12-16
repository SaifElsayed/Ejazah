// T108: the admin module's implementation of the kernel's `AuditWriter` over `audit_logs` (FR-049,
// R-API-6, R-API-12). It only inserts and reads: the table is append-only, and the application role
// holds no UPDATE, DELETE or TRUNCATE on it (T065, T147).
//
// The insert runs on the transaction it is handed, the action's own, never on the process's client,
// so it commits or rolls back with the action. `occurred_at` and `created_at` take the database's
// default, the transaction's own time.
//
// The target label is rendered here, once, from the record's type and id (T021, FR-180, ADR 0021
// D2): `targetLabel` throws for an empty, unknown or over-long result before the insert, and the
// administrator caller kind rolls the action back with it. The column is NOT NULL and checked to
// 200 characters (ERD §15 rule 29), so a row without a sound label cannot exist either way.
import type { Prisma } from '@prisma/client';
import { z } from 'zod';

import type { AuditRecord, AuditWriter } from '../../platform/audit/audit-writer.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type {
  CountrySwitchReason,
  DiscountActReason,
  PricingReasonsPort,
} from '../pricing/index.js';
import { targetLabel } from './labels/target-label.js';
import { likeLiteral } from '../../platform/db/like-literal.js';

/** What the admin pages filter the log by (T065); every bound optional. */
export interface AuditFilter {
  readonly search?: string;
  readonly targetType?: string;
  readonly targetId?: string;
  /** The first instant admitted. */
  readonly from?: Date;
  /** The first instant no longer admitted. */
  readonly until?: Date;
}

/** The suffix of a read's action: audited, never listed (owner's decision 2026-10-21, T065). */
export const READ_ACTION_SUFFIX = '.read';

function whereOf(filter: AuditFilter): Prisma.AuditLogWhereInput {
  const search = filter.search === undefined ? undefined : likeLiteral(filter.search);
  const occurredAt = {
    ...(filter.from === undefined ? {} : { gte: filter.from }),
    ...(filter.until === undefined ? {} : { lt: filter.until }),
  };
  return {
    NOT: { action: { endsWith: READ_ACTION_SUFFIX } },
    ...(filter.targetType === undefined ? {} : { targetType: filter.targetType }),
    ...(filter.targetId === undefined ? {} : { targetId: filter.targetId }),
    ...(Object.keys(occurredAt).length === 0 ? {} : { occurredAt }),
    ...(search === undefined
      ? {}
      : {
          OR: [
            { targetLabel: { contains: search, mode: 'insensitive' } },
            { reason: { contains: search, mode: 'insensitive' } },
          ],
        }),
  };
}

/** One entry as the pages read it, with the acting administrator's name. */
export interface AuditEntryRow {
  readonly id: string;
  readonly occurredAt: Date;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly targetLabel: string;
  readonly reason: string | null;
  readonly before: Prisma.JsonValue;
  readonly after: Prisma.JsonValue;
  readonly admin: { readonly displayName: string };
}

export class AuditRepository implements AuditWriter {
  async write(tx: Transaction, record: AuditRecord): Promise<void> {
    // Rendered before the insert: a refusal here leaves the transaction with nothing to commit.
    const label = targetLabel(record.targetType, record.targetId);
    await tx.auditLog.create({
      data: {
        adminId: record.adminId,
        action: record.action,
        targetType: record.targetType,
        targetId: record.targetId,
        targetLabel: label,
        reason: record.reason ?? null,
        // An absent snapshot is SQL NULL: the field is left out rather than sent as JSON null.
        ...(record.before === undefined ? {} : { before: record.before }),
        ...(record.after === undefined ? {} : { after: record.after }),
      },
    });
  }

  /** One page of the entries `filter` admits, newest first, reads left out. */
  page(tx: Transaction, filter: AuditFilter, skip: number, take: number): Promise<AuditEntryRow[]> {
    return tx.auditLog.findMany({
      where: whereOf(filter),
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
      select: {
        id: true,
        occurredAt: true,
        action: true,
        targetType: true,
        targetId: true,
        targetLabel: true,
        reason: true,
        before: true,
        after: true,
        admin: { select: { displayName: true } },
      },
    });
  }

  /** How many entries `filter` admits, reads left out. */
  count(tx: Transaction, filter: AuditFilter): Promise<number> {
    return tx.auditLog.count({ where: whereOf(filter) });
  }

  /** One entry by its id, or null. */
  entry(tx: Transaction, id: string): Promise<AuditEntryRow | null> {
    return tx.auditLog.findUnique({
      where: { id },
      select: {
        id: true,
        occurredAt: true,
        action: true,
        targetType: true,
        targetId: true,
        targetLabel: true,
        reason: true,
        before: true,
        after: true,
        admin: { select: { displayName: true } },
      },
    });
  }
}

/**
 * 005:T007 of B46 (Q10 (a), Q-C4 (a); FR-628): the actions that set or restore a teacher's standing,
 * each on the person (`user`). A standing set by a case ruling is not among them: `complaint.decided`
 * and `dispute.resolved` target the dispute (the follow-up under T007).
 */
export const STANDING_ACTIONS = [
  'teacher.suspend',
  'teacher.revoke',
  'teacher.ban',
  'teacher.reinstate',
  'teacher.ban_lifted',
  'teacher.revocation_lifted',
  'application.ban',
  'user.require_identity',
  // 005:T015 of B47 (the owner's word of 2026-11-18): the fraud ban (`genderFlags.fraudBan`), on the
  // person with its reason.
  'gender.fraud_banned',
] as const;

/**
 * The newest standing entry on the user (005:T007, Q-C4 (a)): its action and its reason, or null.
 * One read per `ijazahRequests.get`, on the same `(target_type, target_id)` filter as the log's
 * pages (`whereOf` above); no index is added for it (R-DB-9: none without a measured slow query).
 */
export async function latestStandingReasonOf(
  tx: Transaction,
  userId: string,
): Promise<{ readonly action: string; readonly reason: string | null } | null> {
  return tx.auditLog.findFirst({
    where: { targetType: 'user', targetId: userId, action: { in: [...STANDING_ACTIONS] } },
    orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
    select: { action: true, reason: true },
  });
}

/** The pricing acts that carry a reason (`countries-admin.router.ts`, `discounts-admin.router.ts`). */
const COUNTRY_SWITCHES = ['pricing_country.turned_on', 'pricing_country.turned_off'];
const DISCOUNT_ACTS: Readonly<Record<string, DiscountActReason['act']>> = {
  'discount.created': 'made',
  'discount.replaced': 'made',
  'discount.ended': 'closed',
  'discount.turned_on': 'turned_on',
  'discount.turned_off': 'turned_off',
};

const snapshotSchema = z.object({
  country: z.string().optional(),
  discountId: z.string().optional(),
});

/** What an entry's snapshot names, the discount or the country; nothing for an entry with none. */
function namedIn(snapshot: Prisma.JsonValue): z.infer<typeof snapshotSchema> {
  return snapshotSchema.safeParse(snapshot).data ?? {};
}

const newestFirst = [{ occurredAt: 'desc' as const }, { id: 'desc' as const }];

/**
 * 006:T065 (FR-817): why the pricing acts were done, pricing's port, handed in by `main.ts`. The acts
 * target the administrator, so a country and a discount are found by the code and the id in the entry's
 * own snapshot. One query a page, its rows the administrators' own acts on that page; no index is added
 * for it (R-DB-9: none without a measured slow query).
 */
export const pricingReasons: PricingReasonsPort = {
  ofCountries: async (tx, codes) => {
    if (codes.length === 0) return [];
    const rows = await tx.auditLog.findMany({
      where: {
        action: { in: COUNTRY_SWITCHES },
        OR: codes.map((code) => ({ after: { path: ['country'], equals: code } })),
      },
      orderBy: newestFirst,
      select: { action: true, reason: true, after: true },
    });
    const last = new Map<string, CountrySwitchReason>();
    for (const { action, reason, after } of rows) {
      const code = namedIn(after).country;
      if (code === undefined || reason === null || last.has(`${code} ${action}`)) continue;
      last.set(`${code} ${action}`, {
        code,
        enabled: action === 'pricing_country.turned_on',
        reason,
      });
    }
    return [...last.values()];
  },

  ofDiscounts: async (tx, discountIds) => {
    if (discountIds.length === 0) return [];
    const rows = await tx.auditLog.findMany({
      where: {
        action: { in: Object.keys(DISCOUNT_ACTS) },
        OR: discountIds.flatMap((id) => [
          { after: { path: ['discountId'], equals: id } },
          { before: { path: ['discountId'], equals: id } },
        ]),
      },
      orderBy: newestFirst,
      select: {
        action: true,
        reason: true,
        before: true,
        after: true,
        occurredAt: true,
        adminId: true,
        admin: { select: { displayName: true } },
      },
    });
    const last = new Map<string, DiscountActReason>();
    for (const { action, reason, before, after, occurredAt, adminId, admin } of rows) {
      const act = DISCOUNT_ACTS[action];
      if (act === undefined || reason === null) continue;
      // A replacement is two acts: it makes the discount of its `after` and closes that of its `before`.
      const done = [
        { discountId: namedIn(after).discountId, act },
        ...(action === 'discount.replaced'
          ? [{ discountId: namedIn(before).discountId, act: 'closed' as const }]
          : []),
      ];
      for (const one of done) {
        const { discountId } = one;
        if (discountId === undefined || !discountIds.includes(discountId)) continue;
        const key = `${discountId} ${one.act}`;
        if (last.has(key)) continue;
        last.set(key, {
          discountId,
          act: one.act,
          adminId,
          adminName: admin.displayName,
          at: occurredAt,
          reason,
        });
      }
    }
    return [...last.values()];
  },
};
