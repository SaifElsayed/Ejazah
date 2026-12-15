// T021 — the audit writer renders the target label itself, before the insert, and refuses an
// empty, unknown or over-long one so the action rolls back (FR-180, ADR 0021 D2, research R-108).
//
// The repository is run over a transaction whose `audit_logs` insert is recorded, never sent: what
// is under test is what the writer puts in the row and when it refuses, not Postgres (the column's
// NOT NULL and check are probed in tests/db-integrity/phase1-rules.spec.ts, rule 29).
//
// 005:T007 of B46 (Q-C4 (a)): `latestStandingReasonOf` reads the newest entry targeting the user
// among the standing actions, another user's entries and other actions left out (on
// ijazah_integrity, rolled back). Moved here from `ijazah-requests.spec.ts`, since only admin's
// repository files may write `admin_users` and `audit_logs` (R-API-6; #146's CI).
import { randomUUID } from 'node:crypto';

import { addMinutes } from '@ijazah/time';
import { afterAll, describe, expect, it } from 'vitest';

import { closeDatabase, type Transaction } from '../../platform/db/prisma.repository.js';
import { openSpecDatabase, rolledBack } from './__fixtures__/admin.js';
import { AuditRepository, latestStandingReasonOf, pricingReasons } from './audit.repository.js';
import { TargetLabelError } from './labels/target-label.js';

const ADMIN = '0199d0a0-0000-7000-8000-000000000001';
const TARGET = '0199d0a0-0000-7000-8000-000000000007';

function transaction() {
  const inserts: Array<Record<string, unknown>> = [];
  const tx = {
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        inserts.push(data);
        return { id: 'entry-1' };
      },
    },
  } as unknown as Transaction;
  return { tx, inserts };
}

const writer = new AuditRepository();

describe('the audit writer and the target label (T021, FR-180)', () => {
  it('writes the label it rendered from the type and the id, beside the record', async () => {
    const { tx, inserts } = transaction();
    await writer.write(tx, {
      adminId: ADMIN,
      action: 'admin.disable',
      targetType: 'admin',
      targetId: TARGET,
      reason: 'left the team',
    });
    expect(inserts).toEqual([
      {
        adminId: ADMIN,
        action: 'admin.disable',
        targetType: 'admin',
        targetId: TARGET,
        targetLabel: `مشرف · ${TARGET}`,
        reason: 'left the team',
      },
    ]);
  });

  it('refuses an empty identifier, an unknown type and an over-long label before any insert', async () => {
    const { tx, inserts } = transaction();
    const base = { adminId: ADMIN, action: 'admin.disable' };
    await expect(
      writer.write(tx, { ...base, targetType: 'admin', targetId: '' }),
    ).rejects.toBeInstanceOf(TargetLabelError);
    await expect(
      writer.write(tx, { ...base, targetType: 'teacher_profile', targetId: TARGET }),
    ).rejects.toBeInstanceOf(TargetLabelError);
    await expect(
      writer.write(tx, { ...base, targetType: 'setting', targetId: 'k'.repeat(200) }),
    ).rejects.toBeInstanceOf(TargetLabelError);
    expect(inserts).toEqual([]);
  });
});

describe('latestStandingReasonOf over audit_logs (Q-C4 (a))', { tags: ['database'] }, () => {
  const database = openSpecDatabase();
  afterAll(() => closeDatabase(database));

  async function administrator(tx: Transaction): Promise<string> {
    const { id } = await tx.adminUser.create({
      data: {
        email: `probe-${randomUUID()}@example.invalid`,
        mfaSecretEncrypted: Buffer.from('probe'),
        displayName: 'Probe',
        isActive: true,
      },
      select: { id: true },
    });
    return id;
  }

  async function entry(
    tx: Transaction,
    adminId: string,
    action: string,
    targetType: string,
    targetId: string,
    reason: string | null,
  ): Promise<void> {
    await tx.auditLog.create({
      data: { adminId, action, targetType, targetId, targetLabel: `probe · ${targetId}`, reason },
    });
  }

  it('answers the newest standing entry on the user, with its action and reason', async () => {
    const teacher = randomUUID();
    const answer = await rolledBack(database, async (tx) => {
      const adminId = await administrator(tx);
      await entry(tx, adminId, 'teacher.suspend', 'user', teacher, 'أول');
      await entry(tx, adminId, 'teacher.reinstate', 'user', teacher, 'ثان');
      await entry(tx, adminId, 'user.viewed', 'user', teacher, null);
      await entry(tx, adminId, 'dispute.resolved', 'dispute', randomUUID(), 'حكم');
      await entry(tx, adminId, 'teacher.ban', 'user', randomUUID(), 'غيره');
      return latestStandingReasonOf(tx, teacher);
    });
    expect(answer).toEqual({ action: 'teacher.reinstate', reason: 'ثان' });
  });

  // 005:T015 of B47 (the owner's word of 2026-11-18): the fraud ban is a standing action, so the
  // teacher's standing reason reads it (`ijazahRequests.get`, T007).
  it('answers a fraud ban as the newest standing entry, with its reason', async () => {
    const teacher = randomUUID();
    const answer = await rolledBack(database, async (tx) => {
      const adminId = await administrator(tx);
      await entry(tx, adminId, 'teacher.suspend', 'user', teacher, 'أول');
      await entry(tx, adminId, 'gender.fraud_banned', 'user', teacher, 'تزوير');
      return latestStandingReasonOf(tx, teacher);
    });
    expect(answer).toEqual({ action: 'gender.fraud_banned', reason: 'تزوير' });
  });

  it('answers null for a user with no standing entry', async () => {
    const answer = await rolledBack(database, async (tx) =>
      latestStandingReasonOf(tx, randomUUID()),
    );
    expect(answer).toBeNull();
  });
});

// 006:T065 (FR-817): why a pricing act was done, from its entry: each discount's and each country's
// last act of a kind, whoever did it, other discounts' and other actions left out.
describe('pricingReasons over audit_logs (006:T065)', { tags: ['database'] }, () => {
  const START = new Date('2026-12-15T10:00:00Z');
  const database = openSpecDatabase();
  afterAll(() => closeDatabase(database));

  /** Writes entries a minute apart, and answers what the reads find, rolled back. */
  async function read<T>(
    entries: readonly (readonly [action: string, reason: string, after: object, before?: object])[],
    work: (tx: Transaction) => Promise<T>,
  ): Promise<{ readonly answer: T; readonly adminId: string }> {
    return rolledBack(database, async (tx) => {
      const { id: adminId } = await tx.adminUser.create({
        data: {
          email: `probe-${randomUUID()}@example.invalid`,
          mfaSecretEncrypted: Buffer.from('probe'),
          displayName: 'سارة',
          isActive: true,
        },
        select: { id: true },
      });
      for (const [index, [action, reason, after, before]] of entries.entries()) {
        await tx.auditLog.create({
          data: {
            adminId,
            action,
            targetType: 'admin',
            targetId: adminId,
            targetLabel: 'probe',
            reason,
            after,
            ...(before === undefined ? {} : { before }),
            occurredAt: new Date(addMinutes(START, index)),
          },
        });
      }
      return { answer: await work(tx), adminId };
    });
  }

  it('answers each discount’s making, last switch each way and end; a replacement makes one and closes the other', async () => {
    const [first, second, other] = [randomUUID(), randomUUID(), randomUUID()];
    const { answer, adminId } = await read(
      [
        ['discount.created', 'أول', { discountId: first }],
        ['discount.turned_off', 'إيقاف قديم', { discountId: first }],
        ['discount.turned_on', 'تشغيل', { discountId: first }],
        ['discount.turned_off', 'إيقاف أخير', { discountId: first }],
        ['discount.replaced', 'استبدال', { discountId: second }, { discountId: first }],
        ['discount.ended', 'إنهاء', { discountId: second }],
        ['discount.created', 'غيره', { discountId: other }],
        ['settings.updated', 'ليس خصمًا', { discountId: first }],
      ],
      (tx) => pricingReasons.ofDiscounts(tx, [first, second]),
    );
    const told = (discountId: string) =>
      answer
        .filter((one) => one.discountId === discountId)
        .map(({ act, reason }) => `${act}: ${reason}`)
        .toSorted();
    expect(told(first)).toEqual([
      'closed: استبدال',
      'made: أول',
      'turned_off: إيقاف أخير',
      'turned_on: تشغيل',
    ]);
    expect(told(second)).toEqual(['closed: إنهاء', 'made: استبدال']);
    expect(answer).toHaveLength(6);
    expect(answer).toContainEqual({
      discountId: first,
      act: 'turned_off',
      adminId,
      adminName: 'سارة',
      at: new Date('2026-12-15T10:03:00Z'),
      reason: 'إيقاف أخير',
    });
  });

  it('answers each country’s last turning on and last turning off', async () => {
    const { answer } = await read(
      [
        ['pricing_country.turned_off', 'قديم', { country: 'SA', enabled: false }],
        ['pricing_country.turned_on', 'عودة', { country: 'SA', enabled: true }],
        ['pricing_country.turned_off', 'توقف', { country: 'SA', enabled: false }],
        ['pricing_country.turned_off', 'غيرها', { country: 'TR', enabled: false }],
        ['pricing_country.user_set', 'لمستخدم', { country: 'SA' }],
      ],
      (tx) => pricingReasons.ofCountries(tx, ['SA', 'EG']),
    );
    expect(answer.map(({ enabled, reason }) => [enabled, reason]).toSorted()).toEqual([
      [false, 'توقف'],
      [true, 'عودة'],
    ]);
    expect(answer.every(({ code }) => code === 'SA')).toBe(true);
  });

  it('asks nothing for an empty page', async () => {
    const closed = {} as Transaction;
    expect(await pricingReasons.ofDiscounts(closed, [])).toEqual([]);
    expect(await pricingReasons.ofCountries(closed, [])).toEqual([]);
  });
});
