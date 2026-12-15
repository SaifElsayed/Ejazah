// 006:T057 (FR-814; ADR 0031 D4; kernel.md, the discount use's row): the order of a use's steps, what
// is logged, and a use spent by a paid order, over a store in memory. The rows themselves, the waiting
// and the last use are `tests/db-integrity/country-discounts.spec.ts`'.
import { piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { DiscountRow, LiveUse } from './discounts.repository.js';
import {
  type DiscountUseStore,
  giveBackDiscountUses,
  type PaidAdditions,
  recordLateUse,
  takeDiscountUse,
} from './discounts.service.js';

const tx = {} as Transaction;
const NOW = new Date('2026-12-15T10:00:00Z');
const [A, B] = ['0199d0a0-0000-7000-8000-00000000000a', '0199d0a0-0000-7000-8000-00000000000b'];
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';

function discount(id: string, fields: Partial<DiscountRow> = {}): DiscountRow {
  return {
    id,
    countryCode: 'SD',
    percent: 50,
    bearer: 'platform',
    startsAt: new Date('2026-12-01T00:00:00Z'),
    endsAt: null,
    enabled: true,
    explained: false,
    explanationAr: null,
    explanationEn: null,
    maxSubscriptions: 1,
    maxTopupPiasters: 700_000n,
    closedAt: null,
    ...fields,
  };
}

function worldOf(
  rows: readonly DiscountRow[],
  uses: LiveUse[] = [],
  addition: { assessment: number; rest: number } = { assessment: 0, rest: 0 },
) {
  const steps: unknown[][] = [];
  const lines: unknown[] = [];
  const store: DiscountUseStore = {
    clock: async () => NOW,
    lockDiscounts: async (_tx, ids) => void steps.push(['lock', ...ids]),
    discountById: async (_tx, id) => rows.find((row) => row.id === id) ?? null,
    liveUsesOf: async (_tx, ids) => uses.filter((use) => ids.includes(use.enrollmentId)),
    countLiveUses: async (_tx, id) => {
      steps.push(['count', id]);
      return uses.filter((use) => use.discountId === id).length;
    },
    insertUse: async (_tx, use) => void steps.push(['take', use.discountId, use.enrollmentId]),
    giveUsesBack: async (_tx, ids) => void steps.push(['give back', ...ids]),
  };
  const paidAdditions: PaidAdditions = async (_tx, ids) =>
    new Map(
      ids.map((id) => [
        id,
        {
          assessment_piasters: piasters(addition.assessment),
          package_piasters: piasters(addition.rest),
        },
      ]),
    );
  const log = { info: (fields: unknown) => void lines.push(fields) };
  return { steps, lines, dependencies: { store, paidAdditions, log } };
}
const use = (discountId: string): LiveUse => ({
  id: `use-${discountId}`,
  discountId,
  enrollmentId: ENROLLMENT,
});
const ask = (discountId: string) => ({ enrollmentId: ENROLLMENT, discountId });

describe('taking a use', () => {
  it('locks the discount before it counts, then takes', async () => {
    const { steps, dependencies } = worldOf([discount(A)]);
    await expect(takeDiscountUse(tx, ask(A), dependencies)).resolves.toEqual({ applies: true });
    expect(steps).toEqual([
      ['lock', A],
      ['count', A],
      ['take', A, ENROLLMENT],
    ]);
  });

  it('locks two discounts in one call in id order, whichever is asked for', async () => {
    const { steps, dependencies } = worldOf([discount(A), discount(B)], [use(B)]);
    await takeDiscountUse(tx, ask(A), dependencies);
    expect(steps).toEqual([
      ['lock', A, B],
      ['count', A],
      ['give back', `use-${B}`],
      ['take', A, ENROLLMENT],
    ]);
  });

  it('locks, counts and writes nothing for a discount the teacher shares', async () => {
    const shared = discount(A, {
      bearer: 'teacher_and_platform',
      maxSubscriptions: null,
      maxTopupPiasters: null,
    });
    const { steps, dependencies } = worldOf([shared]);
    await expect(takeDiscountUse(tx, ask(A), dependencies)).resolves.toEqual({ applies: true });
    expect(steps).toEqual([]);
  });

  it('answers none left with one line of ids and the cause, and gives an unspent other use back', async () => {
    const other: LiveUse = { id: 'use-of-another', discountId: A, enrollmentId: 'another' };
    const { steps, lines, dependencies } = worldOf([discount(A), discount(B)], [other, use(B)]);
    await expect(takeDiscountUse(tx, ask(A), dependencies)).resolves.toEqual({
      applies: false,
      cause: 'none_left',
    });
    expect(steps).toEqual([
      ['lock', A, B],
      ['count', A],
      ['give back', `use-${B}`],
    ]);
    expect(lines).toEqual([
      { enrollmentId: ENROLLMENT, discountId: A, reason: 'none_left' },
      { enrollmentId: ENROLLMENT, discountId: B, reason: 'repriced' },
    ]);
  });

  it.each([
    ['closed', { closedAt: NOW }],
    ['off', { enabled: false }],
    ['not begun', { startsAt: new Date('2026-12-15T10:00:00.001Z') }],
    ['ended this instant', { endsAt: NOW }],
  ])('does not apply a discount %s', async (_state, fields) => {
    const { steps, dependencies } = worldOf([discount(A, fields)]);
    await expect(takeDiscountUse(tx, ask(A), dependencies)).resolves.toEqual({
      applies: false,
      cause: 'not_in_force',
    });
    expect(steps).toEqual([['lock', A]]);
  });
});

// 006:T061 (FR-814): the owner may switch this rule; `recordLateUse` is its one place.
describe('a late payment whose use was given back', () => {
  const another: LiveUse = { id: 'use-of-another', discountId: A, enrollmentId: 'another' };

  it('records its use past the limit, under the discount’s lock, with one line of ids and the cause', async () => {
    const { steps, lines, dependencies } = worldOf([discount(A)], [another]);
    await recordLateUse(tx, ask(A), dependencies);
    expect(steps).toEqual([
      ['lock', A],
      ['count', A],
      ['take', A, ENROLLMENT],
    ]);
    expect(lines).toEqual([
      { enrollmentId: ENROLLMENT, discountId: A, reason: 'late_payment_past_limit' },
    ]);
  });

  it('records it within the limit, logging nothing', async () => {
    const { steps, lines, dependencies } = worldOf([discount(A)]);
    await recordLateUse(tx, ask(A), dependencies);
    expect(steps.at(-1)).toEqual(['take', A, ENROLLMENT]);
    expect(lines).toEqual([]);
  });

  it('records it where the discount stopped since: its price was paid', async () => {
    const { steps, lines, dependencies } = worldOf([discount(A, { closedAt: NOW })]);
    await recordLateUse(tx, ask(A), dependencies);
    expect(steps.at(-1)).toEqual(['take', A, ENROLLMENT]);
    expect(lines).toEqual([
      { enrollmentId: ENROLLMENT, discountId: A, reason: 'late_payment_discount_stopped' },
    ]);
  });

  it('records none for a discount with no limit', async () => {
    const shared = discount(A, { maxSubscriptions: null, maxTopupPiasters: null });
    const { steps, dependencies } = worldOf([shared]);
    await recordLateUse(tx, ask(A), dependencies);
    expect(steps).toEqual([]);
  });

  it('switched off, keeps to the limit as a purchase does', async () => {
    const { steps, lines, dependencies } = worldOf([discount(A)], [another]);
    await recordLateUse(tx, ask(A), dependencies, 'within_limit');
    expect(steps).toEqual([
      ['lock', A],
      ['count', A],
    ]);
    expect(lines).toEqual([{ enrollmentId: ENROLLMENT, discountId: A, reason: 'none_left' }]);
  });
});

describe('giving uses back', () => {
  const back = (world: ReturnType<typeof worldOf>) =>
    giveBackDiscountUses(tx, [ENROLLMENT], 'offer_declined', world.dependencies);

  it('gives an unspent use back with no lock of the discount, and one line', async () => {
    const world = worldOf([discount(A)], [use(A)]);
    await expect(back(world)).resolves.toEqual([ENROLLMENT]);
    expect(world.steps).toEqual([['give back', `use-${A}`]]);
    expect(world.lines).toEqual([
      { enrollmentId: ENROLLMENT, discountId: A, reason: 'offer_declined' },
    ]);
  });

  it.each([
    ['its assessment', { assessment: 1, rest: 0 }],
    ['its package', { assessment: 0, rest: 1 }],
  ])('keeps a use the platform paid for on %s', async (_part, addition) => {
    const world = worldOf([discount(A)], [use(A)], addition);
    await expect(back(world)).resolves.toEqual([]);
    expect(world.steps).toEqual([]);
  });
});
