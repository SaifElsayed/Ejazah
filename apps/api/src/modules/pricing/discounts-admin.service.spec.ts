// 006:T057 (FR-810, FR-814): what the administrators' discounts refuse, the product they are shown, a
// wall clock's instants and the page, over a store in memory. The rows and two administrators at once
// are `tests/db-integrity/country-discounts.spec.ts`'.
import type { DiscountTerms } from '@ijazah/contracts/admin';
import { piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  createDiscountAdministration,
  type DiscountAdminStore,
} from './discounts-admin.service.js';
import type { DiscountedQuote, ListedDiscount, NewDiscount } from './discounts.repository.js';
import type { DiscountActReason } from './reasons.port.js';

const tx = {} as Transaction;
const NOW = new Date('2026-12-15T10:00:00Z');
const ADMIN = '0199d0a0-0000-7000-8000-00000000ad01';
const id = (n: number) => `0199d0a0-0000-7000-8000-00000000000${String(n)}`;
const settings: SettingsReader = { read: async (_key, schema) => schema.parse(2) };

const SHARED: DiscountTerms = {
  bearer: 'teacher_and_platform',
  percent: 50,
  timezone: 'Africa/Cairo',
  enabled: true,
};
const PLATFORM: DiscountTerms = {
  ...SHARED,
  bearer: 'platform',
  maxSubscriptions: 20,
  maxAddition_piasters: 700_000,
  shownMost_piasters: 14_000_000,
};

const listed = (discountId: string, row: Partial<ListedDiscount> = {}): ListedDiscount => ({
  id: discountId,
  countryCode: 'SD',
  percent: 50,
  bearer: 'teacher_and_platform',
  startsAt: NOW,
  endsAt: null,
  enabled: true,
  explained: false,
  explanationAr: null,
  explanationEn: null,
  maxSubscriptions: null,
  maxTopupPiasters: null,
  closedAt: null,
  createdAt: NOW,
  createdBy: null,
  closedBy: null,
  ...row,
});

function discountsOver(
  rows: readonly ListedDiscount[] = [],
  quotes: readonly DiscountedQuote[] = [],
  acts: readonly DiscountActReason[] = [],
) {
  const asked: (readonly string[])[] = [];
  const opened: NewDiscount[] = [];
  const lines: unknown[] = [];
  const store: DiscountAdminStore = {
    clock: async () => NOW,
    countryIsSupported: async (_tx, code) => code === 'SD',
    discountById: async (_tx, one) => rows.find((row) => row.id === one) ?? null,
    insertDiscount: async (_tx, discount) => {
      opened.push(discount);
      return id(9);
    },
    closeDiscount: async () => true,
    switchDiscount: async () => true,
    discountsPage: async (_tx, where, take) =>
      where.id === undefined ? rows.slice(0, take) : [listed(where.id)],
    liveUsesByDiscount: async () => new Map(),
    quotesByDiscount: async () => [],
    discountedQuotes: async (_tx, _ids, after, take) =>
      quotes.filter((quote) => after === undefined || quote.id > after).slice(0, take),
  };
  const discounts = createDiscountAdministration({
    settings,
    paidAdditions: async (_tx, ids) =>
      new Map(
        ids.map((one) => [
          one,
          { assessment_piasters: piasters(1_000), package_piasters: piasters(20_000) },
        ]),
      ),
    log: { info: (fields: unknown) => void lines.push(fields) },
    reasons: {
      ofCountries: async () => [],
      ofDiscounts: async (_tx, ids) => {
        asked.push(ids);
        return acts;
      },
    },
    store,
  });
  const create = (terms: DiscountTerms, countryCode = 'SD') =>
    refusalOf(discounts.create(tx, ADMIN, { countryCode, terms, reason: 'probe' }));
  return { discounts, create, opened, lines, asked };
}

/** The refusal as its path and code; `answered` where it was not refused. */
async function refusalOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
    return 'answered';
  } catch (error: unknown) {
    const [one] = (error as { details?: readonly { path: string; code: string }[] }).details ?? [];
    return one === undefined ? String(error) : `${one.path}:${one.code}`;
  }
}

describe('the most the platform would pay', () => {
  it('is the subscriptions times the addition: 20 × 7,000 EGP is 140,000 EGP', () => {
    const { discounts } = discountsOver();
    expect(discounts.preview({ maxSubscriptions: 20, maxAddition_piasters: 700_000 })).toEqual({
      most_piasters: 14_000_000,
    });
  });

  it('turns a platform’s discount on only once it was shown', async () => {
    const { create, opened, lines } = discountsOver();
    const notShown = { ...PLATFORM, shownMost_piasters: undefined };
    expect([
      await create(notShown as DiscountTerms),
      await create({ ...PLATFORM, shownMost_piasters: 700_000 } as DiscountTerms),
    ]).toEqual(['cause:most_not_shown', 'cause:most_not_shown']);
    expect(opened).toEqual([]);
    expect(lines).toContainEqual({
      adminId: ADMIN,
      countryCode: 'SD',
      reason: 'most_not_shown',
    });
    expect([
      await create({ ...notShown, enabled: false } as DiscountTerms),
      await create(PLATFORM),
    ]).toEqual(['answered', 'answered']);
  });
});

describe('a discount’s dates and country', () => {
  it('reads each wall clock in its zone; with no start it starts now, with no end it is permanent', async () => {
    const { create, opened } = discountsOver();
    await create(SHARED);
    await create({
      ...SHARED,
      start: { localDate: '2027-01-10', localTime: '09:00' },
      end: { localDate: '2027-01-20', localTime: '09:00' },
    });
    expect(opened.map(({ startsAt, endsAt }) => [startsAt, endsAt])).toEqual([
      [NOW, null],
      [new Date('2027-01-10T07:00:00Z'), new Date('2027-01-20T07:00:00Z')],
    ]);
  });

  it('refuses an end not after its start, one already past, an unknown zone and an unlisted country', async () => {
    const { create, opened } = discountsOver();
    const at = (localDate: string) => ({ localDate, localTime: '09:00' });
    expect([
      await create({ ...SHARED, start: at('2027-01-10'), end: at('2027-01-10') }),
      await create({ ...SHARED, start: at('2026-12-01'), end: at('2026-12-10') }),
      await create({ ...SHARED, start: at('2027-01-10'), timezone: 'Africa/Nowhere' }),
      await create(SHARED, 'ZZ'),
    ]).toEqual([
      'terms.end:not_after_start',
      'terms.end:already_past',
      'terms.timezone:unknown',
      'countryCode:unsupported',
    ]);
    expect(opened).toEqual([]);
  });
});

describe('the list', () => {
  it('answers a page of the setting’s size and the cursor of the next', async () => {
    const { discounts } = discountsOver([listed(id(3)), listed(id(2)), listed(id(1))]);
    const page = await discounts.list(tx, {});
    expect(page.items.map(({ discountId }) => discountId)).toEqual([id(3), id(2)]);
    expect(page.nextCursor).toBe(id(2));
  });

  it('sums a cost over every quote of the discount, past one page of them', async () => {
    const platform = listed(id(3), {
      bearer: 'platform',
      maxSubscriptions: 20,
      maxTopupPiasters: 700_000n,
    });
    const quotes = [1, 2, 4].map((n) => ({
      id: id(n),
      discountId: id(3),
      enrollmentId: id(n),
      stage: n === 1 ? ('assessment' as const) : ('offer' as const),
    }));
    const page = await discountsOver([platform], quotes).discounts.list(tx, {});
    expect(page.items[0]?.cost_piasters).toBe(41_000);
  });
});

// 006:T065 (FR-817).
describe('the reasons of a discount’s acts', () => {
  const by = {
    adminId: ADMIN,
    adminName: 'سارة',
    at: new Date('2026-12-14T09:00:00Z'),
  };
  const reasonOf = (
    discountId: string,
    act: DiscountActReason['act'],
    reason: string,
  ): DiscountActReason => ({ ...by, discountId, act, reason });

  it('are the list’s, one read for the page: its making, its last switch and its end', async () => {
    const { discounts, asked } = discountsOver(
      [listed(id(3), { enabled: false, closedAt: NOW }), listed(id(2))],
      [],
      [
        reasonOf(id(3), 'made', 'أول العام'),
        reasonOf(id(3), 'turned_on', 'بداية الموسم'),
        reasonOf(id(3), 'turned_off', 'انتهى الموسم'),
        reasonOf(id(3), 'closed', 'خصم آخر مكانه'),
      ],
    );
    const { items } = await discounts.list(tx, {});
    expect(asked).toEqual([[id(3), id(2)]]);
    expect(items[0]).toMatchObject({
      createdReason: 'أول العام',
      lastSwitch: {
        adminId: ADMIN,
        displayName: 'سارة',
        enabled: false,
        switchedAt: '2026-12-14T09:00:00.000Z',
        reason: 'انتهى الموسم',
      },
      closedReason: 'خصم آخر مكانه',
    });
    // Made with the system and never touched: nothing to say, and nothing made up.
    for (const field of ['createdReason', 'lastSwitch', 'closedReason']) {
      expect(items[1]).not.toHaveProperty(field);
    }
  });

  it('are not an act’s own answer: its entry is written after it', async () => {
    const { discounts, asked } = discountsOver(
      [listed(id(3))],
      [],
      [reasonOf(id(3), 'turned_on', 'قديم')],
    );
    const ended = await discounts.end(tx, ADMIN, { discountId: id(3), reason: 'probe' });
    expect(ended).not.toHaveProperty('lastSwitch');
    expect(asked).toEqual([]);
  });
});
