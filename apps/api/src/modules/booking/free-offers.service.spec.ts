// 006:T025 (B-FA; SRS DEC-115; FR-735 to FR-737, FR-759, FR-760; the owner's Q-1 (a), Q-2 (c),
// Q-12 (a), Q-14 (a), and his answers to lane f's Q-f4 and Q-f5 of 2026-12-01): the free offers'
// services over a store in memory. The switch under the track's key, its two refusals and the end
// date's bound; the list's pages; the correction of one allowance; the end at the end date, its
// audit row by the offer's `started_by` and its double run. Worked example (the conflict check's):
// the ijazah track's fee 500 EGP, recitation's unset; count 1, every 1 day, daily cap 10 (ijazah)
// and 20 (recitation). Each case red first, on its own assertion. The race of two turn-ons is
// `tests/db-integrity/free-offers.spec.ts`'.
import { rateOfText } from '@ijazah/money';
import type { PackageTrack } from '@ijazah/contracts';
import { describe, expect, it } from 'vitest';

import type { AuditRecord } from '../../platform/audit/audit-writer.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { FreeOfferRow, FreeProgrammeRow, FreeReturnReason } from './free-offers.repository.js';
import {
  createFreeOfferAdmin,
  createFreeOfferEnds,
  type FreeOfferStore,
} from './free-offers.service.js';
import { bindEgpView } from '../catalog/index.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindEgpView({
  database: {} as Transaction,
  rates: { ratesInForce: async () => new Map([['EGP', rateOfText('50')]]) },
  discounts: { discountOf: async () => null },
});

const ADMIN = '0199d0a0-0000-7000-8000-00000000ad01';
const OTHER_ADMIN = '0199d0a0-0000-7000-8000-00000000ad02';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const KEY = 'free-offer-key-0001';
const TX = {} as Transaction;
const NOW = new Date('2026-12-01T08:00:00Z');

const SETTINGS: Record<string, unknown> = {
  assessment_price_egypt_usd_cents: 1_000,
  assessment_price_usd_cents: 1_000,
  recitation_assessment_price_egypt_usd_cents: 0,
  recitation_assessment_price_usd_cents: 0,
  free_assessment_count_ijazah: 1,
  free_assessment_every_days_ijazah: 1,
  free_assessment_daily_cap_ijazah: 10,
  free_assessment_count_recitation: 1,
  free_assessment_every_days_recitation: 1,
  free_assessment_daily_cap_recitation: 20,
  admin_list_page_size: 2,
};

const settingsWith = (changed: Record<string, unknown> = {}): SettingsReader => ({
  read: async (key, schema) => schema.parse({ ...SETTINGS, ...changed }[key]),
});
const settings = settingsWith();

function id(n: number): string {
  return `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
}

interface Memory {
  readonly store: FreeOfferStore;
  readonly offers: FreeOfferRow[];
  readonly programmes: Map<string, FreeProgrammeRow>;
  readonly calls: string[];
  clock: Date;
}

function memory(): Memory {
  const offers: FreeOfferRow[] = [];
  const programmes = new Map<string, FreeProgrammeRow>();
  const calls: string[] = [];
  let next = 100;
  const mem: Memory = {
    offers,
    programmes,
    calls,
    clock: NOW,
    store: {
      lockTrack: async (_tx, track) => void calls.push(`key:${track}`),
      lockOffer: async (_tx, offerId) => void calls.push(`offer:${offerId}`),
      lockProgramme: async (_tx, enrollmentId) => void calls.push(`programme:${enrollmentId}`),
      clock: async () => mem.clock,
      openOfferOf: async (_tx, track) => {
        calls.push(`read:${track}`);
        return offers.find((one) => one.track === track && one.endedAt === null) ?? null;
      },
      insertOffer: async (_tx, offer) => {
        const row: FreeOfferRow = {
          id: id((next += 1)),
          ...offer,
          endedAt: null,
          endedBy: null,
          endReason: null,
        };
        offers.push(row);
        calls.push('insert');
        return row;
      },
      endOffer: async (_tx, offerId, end) => {
        const at = offers.findIndex((one) => one.id === offerId && one.endedAt === null);
        if (at < 0) return false;
        const row = offers[at];
        if (row === undefined) return false;
        offers[at] = {
          ...row,
          endedAt: end.at,
          endReason: end.reason,
          endedBy: end.reason === 'admin' ? end.by : null,
        };
        calls.push(`end:${offerId}`);
        return true;
      },
      offersPage: async (_tx, cursor, size) =>
        offers
          .toSorted((a, b) => (a.id < b.id ? 1 : -1))
          .filter((one) => cursor === undefined || one.id < cursor)
          .slice(0, size + 1),
      offersDueToEnd: async (_tx, at) =>
        offers
          .filter((one) => one.endedAt === null && one.endsAt !== null && one.endsAt <= at)
          .map(({ id: offerId, track }) => ({ id: offerId, track })),
      freeProgrammeOf: async (_tx, enrollmentId) => programmes.get(enrollmentId) ?? null,
      returnFree: async (_tx, enrollmentId, at) => {
        const row = programmes.get(enrollmentId);
        if (row?.assessmentKind !== 'free' || row.freeReturnedAt !== null) return false;
        programmes.set(enrollmentId, {
          ...row,
          freeReturnedAt: at,
          freeReturnReason: 'admin_returned',
        });
        return true;
      },
      countFreeAgain: async (_tx, enrollmentId) => {
        const row = programmes.get(enrollmentId);
        if (row?.assessmentKind !== 'free' || row.freeReturnedAt === null) return false;
        programmes.set(enrollmentId, { ...row, freeReturnedAt: null, freeReturnReason: null });
        return true;
      },
    },
  };
  return mem;
}

/** The kernel's `runOn`, standing in: the effect on the call's transaction, never a replay. */
const idempotency = {
  runOn: async <T>(
    tx: Transaction,
    _request: unknown,
    effect: (keyed: Transaction) => Promise<T>,
  ) => ({
    outcome: await effect(tx),
    replayed: false,
  }),
} as never;

function admin(mem: Memory, lines: unknown[] = [], changed: Record<string, unknown> = {}) {
  return createFreeOfferAdmin({
    idempotency,
    settings: settingsWith(changed),
    log: { info: (fields: unknown) => void lines.push(fields) },
    store: mem.store,
  });
}

function openOffer(
  mem: Memory,
  track: PackageTrack,
  fields: Partial<FreeOfferRow> = {},
): FreeOfferRow {
  const row: FreeOfferRow = {
    id: id(mem.offers.length + 1),
    track,
    startedAt: new Date('2026-11-25T08:00:00Z'),
    startedBy: OTHER_ADMIN,
    endsAt: null,
    endedAt: null,
    endedBy: null,
    endReason: null,
    periodMode: 'none',
    periodDays: null,
    startedWith: { count: 1, everyDays: 1, dailyCap: 10 },
    ...fields,
  };
  mem.offers.push(row);
  return row;
}

async function causeOf(call: Promise<unknown>): Promise<string | undefined> {
  const thrown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError)) throw new Error('expected a DomainError');
  return thrown.details?.find(({ path }) => path === 'cause')?.code ?? thrown.code;
}

const START = {
  track: 'ijazah_track',
  confirmation: 'تشغيل',
  period: { mode: 'days_from_signup', days: 7 },
  idempotencyKey: KEY,
} as const;

describe('freeOffers.start (FR-735, FR-736)', () => {
  it('writes a new offer under the track’s key, at the database’s clock, with the period, the end date and the numbers in force', async () => {
    const mem = memory();
    // The last Cairo day 20/12: the offer ends at its end, 21/12 00:00 Cairo (22:00Z).
    const { outcome } = await admin(mem).start(TX, ADMIN, { ...START, endsOn: '2026-12-20' });

    expect(mem.calls.slice(0, 2)).toEqual(['key:ijazah_track', 'read:ijazah_track']);
    expect(outcome.offer).toMatchObject({
      track: 'ijazah_track',
      startedAt: NOW.toISOString(),
      startedBy: ADMIN,
      endsAt: '2026-12-20T22:00:00.000Z',
      endedAt: null,
      periodMode: 'days_from_signup',
      periodDays: 7,
      startedWith: { count: 1, everyDays: 1, dailyCap: 10 },
    });
    expect(outcome.inForce).toEqual({ count: 1, everyDays: 1, dailyCap: 10 });
  });

  it('stores no days for the period «none»', async () => {
    const mem = memory();
    const { outcome } = await admin(mem).start(TX, ADMIN, { ...START, period: { mode: 'none' } });
    expect(outcome.offer.periodDays).toBeNull();
  });

  it('refuses free_offer_open while the track has an open offer, writing nothing, with one line of ids', async () => {
    const mem = memory();
    const open = openOffer(mem, 'ijazah_track');
    const lines: unknown[] = [];
    expect(await causeOf(admin(mem, lines).start(TX, ADMIN, START))).toBe('free_offer_open');
    expect(mem.offers).toHaveLength(1);
    expect(lines).toEqual([
      { adminId: ADMIN, track: 'ijazah_track', offerId: open.id, cause: 'free_offer_open' },
    ]);
  });

  it('refuses assessment_fee_unset while the track’s fee is 0 (recitation, unset)', async () => {
    const mem = memory();
    expect(await causeOf(admin(mem).start(TX, ADMIN, { ...START, track: 'recitation' }))).toBe(
      'assessment_fee_unset',
    );
    expect(mem.offers).toEqual([]);
  });

  // 006:T085 (SRS DEC-204): a track has two fees, and is unset while either is.
  it.each(['assessment_price_egypt_usd_cents', 'assessment_price_usd_cents'])(
    'refuses assessment_fee_unset while %s alone is 0',
    async (key) => {
      const mem = memory();
      expect(await causeOf(admin(mem, [], { [key]: 0 }).start(TX, ADMIN, START))).toBe(
        'assessment_fee_unset',
      );
      expect(mem.offers).toEqual([]);
    },
  );

  it('refuses an end date whose day ended before the turn-on, VALIDATION_FAILED on endsOn', async () => {
    const mem = memory();
    expect(await causeOf(admin(mem).start(TX, ADMIN, { ...START, endsOn: '2026-11-30' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(mem.offers).toEqual([]);
  });
});

describe('freeOffers.end (FR-736)', () => {
  it('ends the open offer by the administrator, after the track’s key and the offer’s row', async () => {
    const mem = memory();
    const open = openOffer(mem, 'recitation');
    const { outcome } = await admin(mem).end(TX, ADMIN, {
      track: 'recitation',
      confirmation: 'إيقاف',
      idempotencyKey: KEY,
    });

    expect(mem.calls).toEqual([
      'key:recitation',
      'read:recitation',
      `offer:${open.id}`,
      `end:${open.id}`,
    ]);
    expect(outcome.offer).toMatchObject({
      offerId: open.id,
      endedAt: NOW.toISOString(),
      endedBy: ADMIN,
      endReason: 'admin',
    });
    expect(outcome.inForce).toEqual({ count: 1, everyDays: 1, dailyCap: 20 });
  });

  it('refuses free_offer_not_open with no open offer, writing nothing', async () => {
    const mem = memory();
    expect(
      await causeOf(
        admin(mem).end(TX, ADMIN, {
          track: 'recitation',
          confirmation: 'إيقاف',
          idempotencyKey: KEY,
        }),
      ),
    ).toBe('free_offer_not_open');
    expect(mem.calls.filter((call) => call.startsWith('end:'))).toEqual([]);
  });
});

describe('freeOffers.list (FR-759)', () => {
  it('pages the offers newest first in pages of admin_list_page_size, a cursor while more follow', async () => {
    const mem = memory();
    const [a, b, c] = [
      openOffer(mem, 'recitation', { endedAt: NOW, endReason: 'end_date' }),
      openOffer(mem, 'recitation', { endedAt: NOW, endedBy: ADMIN, endReason: 'admin' }),
      openOffer(mem, 'ijazah_track'),
    ];
    const first = await admin(mem).list(TX, {});
    expect(first.items.map(({ offerId }) => offerId)).toEqual([c?.id, b?.id]);
    expect(first.nextCursor).toBe(b?.id);
    const second = await admin(mem).list(TX, { cursor: first.nextCursor });
    expect(second.items.map(({ offerId }) => offerId)).toEqual([a?.id]);
    expect(second.nextCursor).toBeUndefined();
  });
});

describe('freeOffers.returnAllowance and .countAgain (Q-14 (a); Q-f5 (b))', () => {
  function plantFree(mem: Memory, returned: { at: Date; reason: FreeReturnReason } | null) {
    mem.programmes.set(ENROLLMENT, {
      enrollmentId: ENROLLMENT,
      track: 'recitation',
      assessmentKind: 'free',
      freeOfferId: id(1),
      freeReturnedAt: returned?.at ?? null,
      freeReturnReason: returned?.reason ?? null,
    });
  }
  const input = { enrollmentId: ENROLLMENT, reason: 'the teacher left early', idempotencyKey: KEY };

  it('returns a counted one as admin_returned at the database’s clock, under the track’s key and the programme’s row', async () => {
    const mem = memory();
    plantFree(mem, null);
    const { outcome } = await admin(mem).returnAllowance(TX, ADMIN, input);

    expect(mem.calls).toEqual(['key:recitation', `programme:${ENROLLMENT}`]);
    expect(mem.programmes.get(ENROLLMENT)).toMatchObject({
      freeReturnedAt: NOW,
      freeReturnReason: 'admin_returned',
    });
    expect(outcome).toEqual({
      answer: { returnedAt: NOW.toISOString() },
      before: { freeReturnedAt: null, freeReturnReason: null },
      after: { freeReturnedAt: NOW.toISOString(), freeReturnReason: 'admin_returned' },
    });
  });

  it('refuses already_returned on one returned', async () => {
    const mem = memory();
    plantFree(mem, { at: NOW, reason: 'teacher_cancelled' });
    expect(await causeOf(admin(mem).returnAllowance(TX, ADMIN, input))).toBe('already_returned');
  });

  it('counts a returned one again, both columns cleared', async () => {
    const mem = memory();
    plantFree(mem, { at: NOW, reason: 'teacher_cancelled' });
    const { outcome } = await admin(mem).countAgain(TX, ADMIN, input);
    expect(mem.programmes.get(ENROLLMENT)).toMatchObject({
      freeReturnedAt: null,
      freeReturnReason: null,
    });
    expect(outcome.before).toEqual({
      freeReturnedAt: NOW.toISOString(),
      freeReturnReason: 'teacher_cancelled',
    });
  });

  it('refuses not_returned on one counted', async () => {
    const mem = memory();
    plantFree(mem, null);
    expect(await causeOf(admin(mem).countAgain(TX, ADMIN, input))).toBe('not_returned');
  });

  it('answers NOT_FOUND for a programme whose assessment was paid', async () => {
    const mem = memory();
    mem.programmes.set(ENROLLMENT, {
      enrollmentId: ENROLLMENT,
      track: 'ijazah_track',
      assessmentKind: 'paid',
      freeOfferId: null,
      freeReturnedAt: null,
      freeReturnReason: null,
    });
    expect(await causeOf(admin(mem).returnAllowance(TX, ADMIN, input))).toBe('NOT_FOUND');
  });
});

describe('the end at the end date (FR-737; the owner’s change to Q-f4)', () => {
  function ends(mem: Memory, written: AuditRecord[], lines: unknown[]) {
    return createFreeOfferEnds({
      transactions: { run: (work) => work(TX) },
      audit: { write: async (_tx, record) => void written.push(record) },
      log: { info: (fields: unknown) => void lines.push(fields) },
      store: mem.store,
    });
  }

  it('ends an offer whose end date passed, end_date and no administrator, one audit row by its started_by and one line', async () => {
    const mem = memory();
    const due = openOffer(mem, 'recitation', { endsAt: new Date('2026-12-01T07:59:00Z') });
    const written: AuditRecord[] = [];
    const lines: unknown[] = [];
    await expect(ends(mem, written, lines).endDue()).resolves.toBe(1);

    expect(mem.offers[0]).toMatchObject({ endedAt: NOW, endedBy: null, endReason: 'end_date' });
    expect(written).toEqual([
      {
        adminId: OTHER_ADMIN,
        action: 'free_offer.ended_on_date',
        targetType: 'admin',
        targetId: OTHER_ADMIN,
        after: {
          offerId: due.id,
          track: 'recitation',
          endsAt: '2026-12-01T07:59:00.000Z',
          endedAt: NOW.toISOString(),
          endReason: 'end_date',
        },
      },
    ]);
    expect(lines).toEqual([
      {
        offerId: due.id,
        track: 'recitation',
        endsAt: '2026-12-01T07:59:00.000Z',
        action: 'free_offer_ended_by_date',
      },
    ]);
  });

  it('run twice, ends it once and writes one audit row (R-API-14)', async () => {
    const mem = memory();
    openOffer(mem, 'ijazah_track', { endsAt: new Date('2026-12-01T07:00:00Z') });
    const written: AuditRecord[] = [];
    const job = ends(mem, written, []);
    await job.endDue();
    await expect(job.endDue()).resolves.toBe(0);
    expect(written).toHaveLength(1);
  });

  it('leaves an offer whose end date has not passed', async () => {
    const mem = memory();
    openOffer(mem, 'ijazah_track', { endsAt: new Date('2026-12-01T09:00:00Z') });
    const written: AuditRecord[] = [];
    await expect(ends(mem, written, []).endDue()).resolves.toBe(0);
    expect(mem.offers[0]?.endedAt).toBeNull();
    expect(written).toEqual([]);
  });
});

// B-FA lane x (T031; Q-a2, the owner's «موافق», 2026-12-01): the list names the administrators who
// started and ended each offer, as the page's read hands them (the relation's display names), so the
// row reads «انتهى في تاريخ النهاية الذي حدده <name>». Written before the fields, run red first.
describe('freeOffers.list names the administrators (B-FA lane x, Q-a2)', () => {
  it('answers the starter’s name', async () => {
    const mem = memory();
    openOffer(mem, 'recitation', { startedByName: 'سعيد' } as Partial<FreeOfferRow>);
    const [item] = (await admin(mem).list(TX, {})).items;
    expect(item?.startedByName).toBe('سعيد');
  });

  it('answers the ender’s name, and null where no administrator ended it', async () => {
    const mem = memory();
    openOffer(mem, 'recitation', {
      endedAt: NOW,
      endedBy: ADMIN,
      endReason: 'admin',
      startedByName: 'سعيد',
      endedByName: 'منى',
    } as Partial<FreeOfferRow>);
    openOffer(mem, 'ijazah_track', {
      endedAt: NOW,
      endReason: 'end_date',
      startedByName: 'سعيد',
      endedByName: null,
    } as Partial<FreeOfferRow>);
    const items = (await admin(mem).list(TX, {})).items;
    expect(items.map(({ endedByName }) => endedByName)).toEqual([null, 'منى']);
  });
});
