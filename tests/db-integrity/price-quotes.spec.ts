// 006:T060 of specs/006-programme/tasks.md (SRS DEC-149; FR-805, FR-807, FR-808, FR-814; ADR 0031 D2,
// D4, D7) — the frozen quotes over the real tables: «ادفع» freezes the fee in the hold's country, the
// offer the whole programme in the assessment's, the renewal's opening the next month; a rate or a
// discount that changes afterwards moves nothing; a renewal paid from another country is priced again
// once under two taps, at its opening day's rates, its discount's use moved with it; the teacher reads
// neither the country nor the price; and an enrollment with no quote goes on as before.
//
// The rates are rows of this file's own, written by the database's clock and deleted after it, as its
// discounts are; Egypt's 50 %, shared with the teacher, is the migration's. $5 a session at 50 EGP and
// 3.75 SAR, a $3 fee: 125 EGP and 19 SAR a session.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomBytes, randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  checkedProgrammePay,
  confirmEnrollment,
  createBookingServices,
  createNearestSlots,
  createProgrammeServices,
  createRenewals,
  createTimeRequests,
} from '../../apps/api/src/modules/booking/index.js';
import { createZeroOrders } from '../../apps/api/src/jobs/confirm-enrollment.js';
import {
  checkoutOrdersAmong,
  createCheckoutServices,
  createProgrammeCharges,
  orderEventsOf,
  paidAdditionsOf,
  programmeOfferAmountsOf,
} from '../../apps/api/src/modules/payments/index.js';
import {
  createCountryDiscounts,
  createDiscountAdministration,
  createPriceTerms,
  createPricingCountries,
  createQuotes,
  giveBackDiscountUses,
  monthChargeOf,
  payableCountriesOver,
  type Quote,
  ratesInForce,
  additionOf,
  restAdditionOf,
} from '../../apps/api/src/modules/pricing/index.js';
import { ColumnCipher } from '../../apps/api/src/platform/crypto/encryption.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import { createPaymentPort } from '../../apps/api/src/platform/ports/payment/index.js';
import {
  chargedMinorOf,
  type PaymentPort,
} from '../../apps/api/src/platform/ports/payment/payment.port.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import {
  type MoneyAmount,
  timeRequestNextMonthOutput,
} from '../../packages/contracts/src/index.js';
import { piasters, sumOf, usdCents } from '../../packages/money/src/index.js';
import {
  addDays,
  addHours,
  addMinutes,
  dateColumnOf,
  localDateIn,
} from '../../packages/time/src/index.js';
import { CAIRO, confirmationWorld, THURSDAY_0900 } from './confirmation-world';
import { bindEgpView } from '../../apps/api/src/modules/catalog/index.js';
import { bindStandInEgpView, PRICING_STAND_IN } from './pricing.fixtures.js';

// 006:T058: the pounds view of the dollar prices, 50 to the dollar and undiscounted.
bindStandInEgpView();

const OPTIONS = { maxWait: 10_000, timeout: 30_000 };
/** The countries whose discounts this file writes; Egypt's is the migration's. */
const MINE = ['SA', 'AE', 'KW'];
const MALE = 'male' as RequesterGender;

const SETTINGS: Record<string, unknown> = {
  slot_hold_ttl_minutes: 10,
  // 002:T250 (SRS DEC-165): new bookings, on as seeded.
  new_bookings_enabled: 1,
  slot_hold_grace_minutes: 5,
  first_session_lead_hours: 12,
  slot_release_buffer_weeks: 0,
  enrollment_restore_window_days: 14,
  ban_restore_window_days: 14,
  idempotency_key_ttl_hours: 24,
  admin_list_page_size: 20,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 70,
  ijazah_half_release_percent: 25,
  recitation_half_release_percent: 25,
  offer_stretch_enabled: 0,
  instalment_base_piasters: 300,
  instalment_fee_factor_egypt: 3,
  instalment_fee_factor_abroad: 5,
  programme_enabled: 1,
  recitation_programme_enabled: 1,
  multiple_weekly_times_enabled: 1,
  assessment_price_egypt_usd_cents: 300,
  assessment_price_usd_cents: 300,
  assessment_duration_minutes: 30,
  recitation_assessment_price_egypt_usd_cents: 300,
  recitation_assessment_price_usd_cents: 300,
  recitation_assessment_duration_minutes: 30,
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  programme_pay_rest_hours: 48,
  assessment_not_held_answer_hours: 48,
  renewal_pay_days: 5,
  renewal_late_open_days: 7,
  programme_renew_early_days: 3,
  programme_stop_request_days: 7,
  programme_pay_reminder_hours: 12,
  weekly_times_cap_recitation: 7,
  weekly_times_cap_ijazah: 7,
  time_change_swap_enabled: 1,
  time_change_add_enabled: 1,
  time_change_remove_enabled: 1,
  next_month_section_days: 7,
  next_month_cutoff_hours: 48,
  time_request_answer_hours: 48,
  time_swap_start_hours: 24,
  time_request_count: 2,
  time_request_wait_days: 7,
  time_request_grace_minutes: 10,
  makeup_times_minimum: 0,
};
const settings: SettingsReader = {
  read: async (key, schema) => {
    if (!(key in SETTINGS)) throw new Error(`price-quotes spec: no value for ${key}`);
    return schema.parse(SETTINGS[key]);
  },
};

const lines: Record<string, unknown>[] = [];
const log = {
  info: (fields: Record<string, unknown>) => void lines.push({ ...fields }),
  warn: (fields: Record<string, unknown>) => void lines.push({ ...fields }),
};

let database: Database;
let idempotency: IdempotencyService<Transaction>;
let adminId: string;
const startedAt: { at?: Date } = {};

const countries = createPricingCountries({
  gateway: { canCharge: () => true },
  paymentMode: 'test',
});
/** Egypt's discount read as this percent, its row untouched; null: as the database holds it. */
let egyptPercent: number | null = null;
const inForce = createCountryDiscounts();
const discounts: typeof inForce = {
  ...inForce,
  discountOf: async (tx, countryCode) => {
    const found = await inForce.discountOf(tx, countryCode);
    return found === null || countryCode !== 'EG' || egyptPercent === null
      ? found
      : { ...found, percent: egyptPercent };
  },
};
const quotes = createQuotes({
  countries,
  rates: ratesInForce,
  discounts,
  settings,
  paidAdditions: paidAdditionsOf,
  log,
});

const run = <T>(work: (tx: Transaction) => Promise<T>): Promise<T> =>
  database.$transaction((tx) => work(tx as Transaction), OPTIONS);

/** Deletes this file's rates and discounts, and the quotes over them; the application may not. */
async function clean(): Promise<void> {
  const owner = new pg.Client({
    connectionString: specDatabaseUrl('DATABASE_URL_OWNER'),
    connectionTimeoutMillis: 5_000,
  });
  await owner.connect();
  try {
    const mine = 'SELECT id FROM country_discounts WHERE country_code = ANY($1)';
    await owner.query(`DELETE FROM price_quotes WHERE discount_id IN (${mine})`, [MINE]);
    await owner.query(`DELETE FROM discount_uses WHERE discount_id IN (${mine})`, [MINE]);
    await owner.query('DELETE FROM country_discounts WHERE country_code = ANY($1)', [MINE]);
    if (startedAt.at !== undefined) {
      await owner.query(
        `DELETE FROM exchange_rates
         WHERE fetched_at >= $1 AND currency = ANY($2) AND source_date = '2026-12-01'`,
        [startedAt.at, ['EGP', 'SAR', 'AED', 'KWD']],
      );
    }
  } finally {
    await owner.end();
  }
}

async function databaseNow(): Promise<Date> {
  const [row] = await database.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  if (row === undefined) throw new Error('no clock');
  return row.now;
}

/** The currency's rate from now on. */
async function rateNow(currency: 'EGP' | 'SAR' | 'AED' | 'KWD', rateE8: bigint): Promise<void> {
  await database.exchangeRate.create({
    data: {
      currency,
      rateE8,
      source: 'provider',
      state: 'applied',
      sourceDate: new Date('2026-12-01T00:00:00Z'),
      fetchedAt: await databaseNow(),
    },
  });
}

/** 50 EGP, 3.75 SAR, 3.6725 AED and 0.307 KWD to the dollar. */
async function usualRates(): Promise<void> {
  await rateNow('EGP', 5_000_000_000n);
  await rateNow('SAR', 375_000_000n);
  await rateNow('AED', 367_250_000n);
  await rateNow('KWD', 30_700_000n);
}

beforeAll(async () => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 6,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  startedAt.at = await databaseNow();
  await clean();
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
  adminId = id;
  idempotency = new IdempotencyService<Transaction>({
    store: new IdempotencyRepository(database),
    settings,
  });
});

beforeEach(async () => {
  lines.length = 0;
  await closeDiscounts();
  await usualRates();
});

afterAll(async () => {
  await clean();
  await closeDatabase(database);
});

const { person } = confirmationWorld(() => database);
const noSignal = { afterCommit: () => undefined };

/** Ends this file's discounts, as an administrator's stop does. */
async function closeDiscounts(): Promise<void> {
  await database.countryDiscount.updateMany({
    where: { countryCode: { in: MINE }, closedAt: null },
    data: { closedAt: await databaseNow(), closedByAdminId: adminId },
  });
}

/** A discount the platform bears alone, 50 % by default, `most` subscriptions at most. */
async function limited(
  countryCode: string,
  most: number,
  percent = 50,
  ceiling = 70_000_000n,
): Promise<string> {
  const { id } = await database.countryDiscount.create({
    data: {
      countryCode,
      percent,
      bearer: 'platform',
      startsAt: new Date('2026-12-01T00:00:00Z'),
      enabled: true,
      maxSubscriptions: most,
      maxTopupPiasters: ceiling,
      createdByAdminId: adminId,
    },
    select: { id: true },
  });
  return id;
}

/** A teacher's programme package at $5 for 45 minutes, and his Monday and Thursday 09:00. */
async function teacher(track: 'recitation' | 'ijazah_track') {
  const teacherId = await person('male');
  await database.teacherProfile.create({
    data: {
      chosenTracks: ['recitation', 'ijazah_track'],
      userId: teacherId,
      bio: 'Probe',
      qualificationSummary: 'Probe',
      verificationStatus: 'approved',
      applicationStatus: 'approved',
      payoutVerifiedAt: new Date('2026-10-01T00:00:00Z'),
    },
  });
  const { id: subjectId } = await database.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      track,
      isProgramme: true,
      price30UsdCents: 400n,
      price45UsdCents: 500n,
      price60UsdCents: 600n,
      isActive: true,
    },
    select: { id: true },
  });
  const slotOf = async (dayOfWeek: number) =>
    (
      await database.availabilitySlot.create({
        data: {
          teacherUserId: teacherId,
          dayOfWeek,
          startTimeLocal: THURSDAY_0900,
          durationMinutes: 60,
          timezone: CAIRO,
          isActive: true,
        },
        select: { id: true },
      })
    ).id;
  return { teacherId, subjectId, packageId, track, slotIds: [await slotOf(4), await slotOf(1)] };
}

type Teacher = Awaited<ReturnType<typeof teacher>>;

async function enrollmentOn(
  on: Teacher,
  fields: {
    readonly sessionCount: number;
    readonly minutes: number;
    readonly purchasedAt: Date;
  },
) {
  const studentId = await person('male');
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: on.teacherId,
      packageId: on.packageId,
      slotId: on.slotIds[0]!,
      snapshotPricePiasters: 15_000n,
      snapshotSessionCount: fields.sessionCount,
      snapshotDurationMinutes: fields.minutes,
      snapshotSubjectId: on.subjectId,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: on.track,
      status: 'confirmed',
      confirmedAt: new Date(addMinutes(fields.purchasedAt, 1)),
      purchasedAt: fields.purchasedAt,
      quotedFirstSessionLocalDate: new Date('2026-11-05T00:00:00Z'),
    },
    select: { id: true },
  });
  return { studentId, enrollmentId };
}

async function session(
  on: Teacher,
  { studentId, enrollmentId }: { readonly studentId: string; readonly enrollmentId: string },
  endsAt: Date,
  sequenceNumber: number,
  programmeMonth: number | null,
): Promise<void> {
  await database.session.create({
    data: {
      enrollmentId,
      teacherUserId: on.teacherId,
      studentUserId: studentId,
      sequenceNumber,
      programmeMonth,
      scheduledDateLocal: dateColumnOf(localDateIn(endsAt, CAIRO)),
      scheduledStartTimeLocal: THURSDAY_0900,
      timezone: CAIRO,
      scheduledStartAt: new Date(addMinutes(endsAt, -30)),
      scheduledEndAt: endsAt,
      status: endsAt.getTime() < Date.now() ? 'done' : 'scheduled',
    },
  });
}

/** A programme awaiting its offer, its paid assessment quoted in `country` (null: before the batch). */
async function awaitingOffer(country: string | null, track: Teacher['track'] = 'ijazah_track') {
  const on = await teacher(track);
  const at = await databaseNow();
  const world = await enrollmentOn(on, {
    sessionCount: 1,
    minutes: 30,
    purchasedAt: new Date('2026-11-01T07:00:00Z'),
  });
  const { enrollmentId } = world;
  await database.programme.create({
    data: {
      enrollmentId,
      state: 'awaiting_offer',
      track,
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: track === 'recitation' ? null : 25,
    },
  });
  await session(on, world, new Date(addHours(at, -1)), 1, null);
  if (country !== null) {
    await run((tx) =>
      quotes.freezeFee(tx, { enrollmentId, country, unit_usd_cents: usdCents(300), at }),
    );
  }
  return { ...on, ...world };
}

/** `programme`'s services as `main.ts` binds them, payments' reads stood in. */
function programmes() {
  return createProgrammeServices({
    idempotency,
    settings,
    amounts: programmeOfferAmountsOf,
    log,
    quotes,
    paidAdditions: paidAdditionsOf,
    reads: {
      transactions: transactionsOver(database),
      payments: {
        payee: { unverifiedInLiveMode: async () => false },
        monthOrders: async () => {
          throw new Error('no month to pay here');
        },
        cardOf: async () => null,
        assessmentPaidOf: async () => piasters(7_500),
      },
    },
  });
}

const offerOf = (enrollmentId: string, sessionCount = 40) => ({
  enrollmentId,
  assessmentNotes: 'يحفظ جزء عم',
  durationMinutes: 45 as const,
  sessionCount,
  idempotencyKey: randomUUID(),
});

const offerQuote = (enrollmentId: string) => run((tx) => quotes.quoteOf(tx, enrollmentId, 'offer'));

const months = async (enrollmentId: string) => {
  const { offer, fee } = await run(async (tx) => ({
    offer: await quotes.quoteOf(tx, enrollmentId, 'offer'),
    fee: await quotes.quoteOf(tx, enrollmentId, 'assessment'),
  }));
  if (offer === null) throw new Error('no offer quote');
  return [1, 2, 10].map((month) => monthChargeOf(offer, fee, month, 1).amount_minor);
};

const snapshotOf = async (enrollmentId: string) =>
  (
    await database.enrollment.findUniqueOrThrow({
      where: { id: enrollmentId },
      select: { snapshotPricePiasters: true },
    })
  ).snapshotPricePiasters;

const liveUsesOf = (discountId: string) =>
  database.discountUse.count({ where: { discountId, givenBackAt: null } });

/** The refusal's code and cause, or `answered`. */
async function causeOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
    return 'answered';
  } catch (error: unknown) {
    const { code, details } = error as { code?: string; details?: readonly { code: string }[] };
    return code === undefined ? String(error) : `${code}:${details?.[0]?.code ?? ''}`;
  }
}

const claimOf = (code: string) => ({ code, source: 'play' as const });

describe('the offer frozen (FR-807, FR-808)', () => {
  it('a rate of 55 after the offer moves no month: 501.52 each, and the snapshot is the discounted worth', async () => {
    const { teacherId, enrollmentId } = await awaitingOffer('EG');
    const answer = await programmes().offer(teacherId, offerOf(enrollmentId), noSignal);
    // 70 % of 5,000 less the 75 paid.
    expect(answer).toEqual({
      total_piasters: 344_750,
      sessionPrice_piasters: 8_619,
      monthCount: 10,
      expectedShare_piasters: 344_750,
    });
    expect(await snapshotOf(enrollmentId)).toBe(500_000n);
    const before = await months(enrollmentId);
    expect(before).toEqual([50_152, 50_152, 50_132]);
    await rateNow('EGP', 5_500_000_000n);
    expect(await months(enrollmentId)).toEqual(before);
  });

  // 006:T062 (FR-814): the ceiling is over the assessment and the programme together.
  it('a ceiling of 1,000 EGP is spent by the assessment and the offer together, never passed', async () => {
    await closeDiscounts();
    await limited('SA', 5, 50, 100_000n);
    const { teacherId, enrollmentId } = await awaitingOffer('SA');
    const fee = await run((tx) => quotes.quoteOf(tx, enrollmentId, 'assessment'));
    if (fee === null) throw new Error('no fee quote');
    const added_piasters = additionOf(fee, 70);
    expect(added_piasters).toBeGreaterThan(0);
    await database.$executeRaw`
      INSERT INTO payments (enrollment_id, gateway, gateway_order_id, currency, charged_minor,
                            teacher_share_rate_percent, teacher_topup_piasters, kind, status,
                            expires_at, updated_at)
      VALUES (${enrollmentId}::uuid, 'fake', ${`probe-order-${randomUUID()}`}, 'SAR',
              ${fee.total.amount_minor}, 70, ${added_piasters}, 'assessment', 'paid', now(), now())`;
    await programmes().offer(teacherId, offerOf(enrollmentId), noSignal);
    const offer = await offerQuote(enrollmentId);
    if (offer === null) throw new Error('no offer quote');
    const both_piasters = sumOf([added_piasters, restAdditionOf(offer, fee, 70)]);
    expect(both_piasters).toBeLessThanOrEqual(100_000);
    // Within the riyal the price is rounded up to: 13.34 EGP, 9.34 of it the teacher's.
    expect(both_piasters).toBeGreaterThan(99_065);
  });

  it('is in the assessment’s country: 760 SAR less the 12 paid to the student, pounds to the teacher', async () => {
    const { teacherId, studentId, enrollmentId } = await awaitingOffer('SA');
    await programmes().offer(teacherId, offerOf(enrollmentId), noSignal);
    const student = await programmes().get(studentId, { enrollmentId }, MALE, claimOf('EG'));
    expect(student.offer?.price).toEqual({
      unit: { currency: 'SAR', amount_minor: 1_900 },
      total: { currency: 'SAR', amount_minor: 76_000 },
      assessmentPaid: { currency: 'SAR', amount_minor: 1_200 },
      rest: { currency: 'SAR', amount_minor: 74_800 },
      // 006:T061: what is left, 748 in full and 760 by months (10 × 76), and no fee by name.
      months: {
        count: 10,
        month: { currency: 'SAR', amount_minor: 7_600 },
        last: { currency: 'SAR', amount_minor: 7_600 },
        total: { currency: 'SAR', amount_minor: 76_000 },
      },
    });
    expect(student.offer?.expectedShare_piasters).toBeUndefined();

    const read = await programmes().get(teacherId, { enrollmentId }, MALE, claimOf('SA'));
    // 748 SAR at 3.75 and 50 is 9,973.33 EGP, of which 70 %, up to the piaster.
    expect(read.offer?.expectedShare_piasters).toBe(698_134);
    expect(read.offer?.total_piasters).toBe(698_134);
    expect(read.offer?.price).toBeUndefined();
    const seen = JSON.stringify([read, lines]);
    for (const word of ['SAR', '"SA"', '76000', '74800', '1900']) expect(seen).not.toContain(word);
  });

  it('shows the form the share of a session of each length, the fee’s part apart', async () => {
    const { teacherId, enrollmentId } = await awaitingOffer('EG');
    const { offerTerms } = await programmes().get(teacherId, { enrollmentId }, MALE);
    expect(offerTerms?.expectedShares).toEqual({
      session30_piasters: 7_000,
      session45_piasters: 8_750,
      session60_piasters: 10_500,
      assessmentPaid_piasters: 5_250,
    });
  });

  it('never names the fee the student paid to the teacher, before the offer too (PR #176 r1 Minor 7)', async () => {
    const { teacherId, studentId, enrollmentId } = await awaitingOffer('EG');
    const { assessmentPaid_piasters } = await programmes().get(teacherId, { enrollmentId }, MALE);
    expect(assessmentPaid_piasters).toBe(0);
    const own = await programmes().get(studentId, { enrollmentId }, MALE);
    expect(own.assessmentPaid_piasters).toBe(7_500);
  });

  it('stands when its discount ends after it', async () => {
    const discountId = await limited('SA', 5);
    const { teacherId, enrollmentId } = await awaitingOffer('SA');
    await programmes().offer(teacherId, offerOf(enrollmentId), noSignal);
    const before = await offerQuote(enrollmentId);
    expect(before?.discount?.discountId).toBe(discountId);
    expect(before?.total.amount_minor).toBe(40_000);
    await closeDiscounts();
    expect(await offerQuote(enrollmentId)).toEqual(before);
    expect(await liveUsesOf(discountId)).toBe(1);
  });

  it('gives the last use to one of two offers at once; the other is priced without', async () => {
    const one = await awaitingOffer('SA');
    const two = await awaitingOffer('SA');
    const discountId = await limited('SA', 1);
    await Promise.all(
      [one, two].map(({ teacherId, enrollmentId }) =>
        programmes().offer(teacherId, offerOf(enrollmentId), noSignal),
      ),
    );
    const totals = [
      (await offerQuote(one.enrollmentId))?.total.amount_minor,
      (await offerQuote(two.enrollmentId))?.total.amount_minor,
    ];
    expect(totals.toSorted()).toEqual([40_000, 76_000]);
    expect(await liveUsesOf(discountId)).toBe(1);
  });

  it('goes on in pounds as before where the assessment has no quote', async () => {
    const { teacherId, studentId, enrollmentId } = await awaitingOffer(null);
    const terms = await programmes().get(teacherId, { enrollmentId }, MALE);
    expect(terms.offerTerms?.expectedShares).toBeUndefined();
    await expect(
      programmes().offer(teacherId, offerOf(enrollmentId), noSignal),
    ).resolves.toStrictEqual({
      total_piasters: 1_000_000,
      sessionPrice_piasters: 25_000,
      monthCount: 10,
    });
    expect(await offerQuote(enrollmentId)).toBeNull();
    expect(await snapshotOf(enrollmentId)).toBe(1_000_000n);
    const read = await programmes().get(studentId, { enrollmentId }, MALE, claimOf('SA'));
    expect(read.offer?.total_piasters).toBe(1_000_000);
    expect(read.offer?.price).toBeUndefined();
  });
});

/** A recitation month of `times` a week, its sessions ended a minute ago, quoted in `country`. */
async function endedMonth(country: string | null, times = 1) {
  const on = await teacher('recitation');
  const at = await databaseNow();
  const world = await enrollmentOn(on, {
    sessionCount: 4 * times + 1,
    minutes: 45,
    purchasedAt: new Date('2026-08-01T07:00:00Z'),
  });
  const { enrollmentId } = world;
  if (times > 1) {
    await database.enrollmentSlot.createMany({
      data: on.slotIds.map((slotId, index) => ({
        enrollmentId,
        slotId,
        dayOfWeek: index === 0 ? 4 : 1,
        position: index + 1,
      })),
    });
  }
  await database.programme.create({
    data: {
      enrollmentId,
      track: 'recitation',
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: null,
      assessmentNotes: 'يحفظ جزء عم',
      offeredAt: new Date('2026-08-02T07:00:00Z'),
      payByAt: new Date('2026-08-05T07:00:00Z'),
      paymentPlan: 'in_full',
      renewalEnabled: true,
      state: 'active',
    },
  });
  if (country !== null) {
    await run((tx) =>
      quotes.freeze(tx, {
        enrollmentId,
        stage: 'offer',
        country,
        unit_usd_cents: usdCents(500),
        count: 4 * times,
        ratePercent: 70,
        at,
      }),
    );
  }
  return { ...on, ...world };
}

type Month = Awaited<ReturnType<typeof endedMonth>>;

/** The month's renewal as the sweep opens it; its enrollment. */
async function renewed(month: Month, priced = true): Promise<string> {
  const at = await databaseNow();
  await session(month, month, new Date(addMinutes(at, -1)), 5, 1);
  await database.enrollment.update({
    where: { id: month.enrollmentId },
    data: { status: 'completed' },
  });
  await database.programme.update({
    where: { enrollmentId: month.enrollmentId },
    data: { state: 'closed', closedAt: at },
  });
  await database.enrollmentEvent.create({
    data: { enrollmentId: month.enrollmentId, kind: 'completed', occurredAt: at },
  });
  await run((tx) =>
    createRenewals({
      settings,
      log,
      payee: { unverifiedInLiveMode: async () => false },
      ...(priced ? { quotes } : {}),
    }).openAtEnd(tx, month.enrollmentId),
  );
  const { id } = await database.enrollment.findFirstOrThrow({
    where: { studentUserId: month.studentId, programme: { assessmentKind: 'none' } },
    select: { id: true },
  });
  return id;
}

/** `programme.pay`'s check, in a transaction of its own. */
const tap = (
  { studentId }: Pick<Month, 'studentId'>,
  enrollmentId: string,
  country: string | null,
  quotedTotal?: MoneyAmount,
) =>
  run((tx) =>
    checkedProgrammePay(
      tx,
      {
        studentUserId: studentId,
        enrollmentId,
        plan: 'in_full',
        countryClaim: country === null ? null : claimOf(country),
        ...(quotedTotal === undefined ? {} : { quotedTotal }),
      },
      { orders: checkoutOrdersAmong, log, countries: payableCountriesOver(countries, log), quotes },
    ),
  );

const SAR_76: MoneyAmount = { currency: 'SAR', amount_minor: 7_600 };

/** The renewal's total as `programme.get` shows it to the student in `country`. */
async function totalIn(month: Month, renewal: string, country: string): Promise<MoneyAmount> {
  const asked = { enrollmentId: renewal };
  const read = await programmes().get(month.studentId, asked, MALE, claimOf(country));
  if (read.offer?.price === undefined) throw new Error('the renewal has no price');
  return read.offer.price.total;
}

describe('the renewal’s quote (FR-805, FR-807)', () => {
  it('opens in the renewed quote’s country, and one who moved reads and pays the new one at the opening day’s rate', async () => {
    const month = await endedMonth('EG');
    const renewal = await renewed(month);
    expect((await offerQuote(renewal))?.country).toBe('EG');
    expect(await snapshotOf(renewal)).toBe(50_000n);
    // Since the opening: $5 at 4.75 would be 24 SAR.
    await rateNow('SAR', 475_000_000n);
    const read = await programmes().get(
      month.studentId,
      { enrollmentId: renewal },
      MALE,
      claimOf('SA'),
    );
    expect(read.offer?.price?.total).toEqual({ currency: 'SAR', amount_minor: 7_600 });
    expect((await offerQuote(renewal))?.country).toBe('EG');

    const target = await tap(month, renewal, 'SA', SAR_76);
    const quote = await offerQuote(renewal);
    expect(quote).toMatchObject({ country: 'SA', currency: 'SAR', discount: null });
    expect(quote?.total.amount_minor).toBe(7_600);
    // 76 SAR at 3.75 and 50.
    expect(target.total_piasters).toBe(101_333);
    expect(await snapshotOf(renewal)).toBe(101_333n);
    // The ended month keeps its own.
    expect((await offerQuote(month.enrollmentId))?.country).toBe('EG');
    expect(JSON.stringify(lines)).not.toMatch(/"(SA|EG|SAR|EGP)"/);
  });

  it('with no country sent is its quote’s, and refused country_off where that is off', async () => {
    const month = await endedMonth('KW');
    const renewal = await renewed(month);
    const before = await offerQuote(renewal);
    await expect(tap(month, renewal, null)).resolves.toMatchObject({ enrollmentId: renewal });
    expect(await offerQuote(renewal)).toEqual(before);
    await database.pricingCountry.update({ where: { code: 'KW' }, data: { enabled: false } });
    try {
      expect(await causeOf(tap(month, renewal, null))).toBe('CONFLICT:country_off');
    } finally {
      await database.pricingCountry.update({ where: { code: 'KW' }, data: { enabled: true } });
    }
  });

  it('refuses a total the student did not see, the quote left as it was', async () => {
    const month = await endedMonth('EG');
    const renewal = await renewed(month);
    expect(
      await causeOf(tap(month, renewal, 'SA', { currency: 'EGP', amount_minor: 50_000 })),
    ).toBe('SUMMARY_CHANGED:SAR 7600');
    expect((await offerQuote(renewal))?.country).toBe('EG');
    // 006:T061 (the owner's decision 3): an app that sends no total has not shown the new price.
    expect(await causeOf(tap(month, renewal, 'SA'))).toBe('SUMMARY_CHANGED:SAR 7600');
    expect((await offerQuote(renewal))?.country).toBe('EG');
    expect(await causeOf(tap(month, renewal, 'SA', SAR_76))).toBe('answered');
    // Priced there already, nothing has moved.
    expect(await causeOf(tap(month, renewal, 'SA'))).toBe('answered');
  });

  it('repriced under two taps gives the old country’s use back and takes the new one’s once', async () => {
    const old = await limited('AE', 5);
    const month = await endedMonth('AE');
    const renewal = await renewed(month);
    const next = await limitedSince(renewal, 'SA', 5);
    // The month's own use, and its renewal's.
    expect(await liveUsesOf(old)).toBe(2);
    const seen = await totalIn(month, renewal, 'SA');
    await Promise.all([tap(month, renewal, 'SA', seen), tap(month, renewal, 'SA', seen)]);
    expect((await offerQuote(renewal))?.discount?.discountId).toBe(next);
    expect(await liveUsesOf(old)).toBe(1);
    expect(await database.discountUse.count({ where: { discountId: next } })).toBe(1);
    expect(lines.filter(({ reason }) => reason === 'renewal_repriced')).toHaveLength(1);
  });

  it('has no discount where the new country’s last use is gone, its old use given back', async () => {
    const old = await limited('AE', 5);
    const month = await endedMonth('AE');
    const taken = await awaitingOffer(null);
    const renewal = await renewed(month);
    const next = await limitedSince(renewal, 'SA', 1);
    await database.discountUse.create({
      data: { discountId: next, enrollmentId: taken.enrollmentId, takenAt: new Date() },
    });
    await tap(month, renewal, 'SA', SAR_76);
    const quote = await offerQuote(renewal);
    expect(quote?.discount).toBeNull();
    expect(quote?.total.amount_minor).toBe(7_600);
    expect(await liveUsesOf(old)).toBe(1);
    expect(await liveUsesOf(next)).toBe(1);
  });

  it('006:T061: opens in Egypt where the renewed enrollment has no quote, and is paid with no country sent', async () => {
    const month = await endedMonth(null);
    const renewal = await renewed(month);
    expect(await offerQuote(renewal)).toMatchObject({ country: 'EG', currency: 'EGP' });
    expect(await snapshotOf(renewal)).toBe(50_000n);
    expect((await tap(month, renewal, null)).total_piasters).toBe(50_000);
  });

  it('a renewal opened before that, with no quote of its own, is paid as before', async () => {
    const month = await endedMonth(null);
    const renewal = await renewed(month, false);
    expect(await offerQuote(renewal)).toBeNull();
    const target = await tap(month, renewal, 'EG');
    expect(target.total_piasters).toBe(100_000);
    expect(await causeOf(tap(month, renewal, null))).toBe('CONFLICT:country_unknown');
  });
});

/** A limited discount, in force since before the renewal opened. */
async function limitedSince(renewal: string, country: string, most: number): Promise<string> {
  const quote = (await offerQuote(renewal)) as Quote;
  const id = await limited(country, most);
  const row = await database.countryDiscount.findUniqueOrThrow({
    where: { id },
    select: { startsAt: true },
  });
  expect(row.startsAt.getTime()).toBeLessThan(quote.frozenAt.getTime());
  return id;
}

describe('the next month beside the times (FR-808)', () => {
  it('reads 1,000 EGP to the student, 152 SAR to one in Saudi Arabia, and 700 EGP as the teacher’s share', async () => {
    const month = await endedMonth('EG', 2);
    const at = await databaseNow();
    await session(month, month, new Date(addDays(at, 4)), 9, 1);
    const requests = createTimeRequests({
      idempotency,
      transactions: transactionsOver(database),
      settings,
      log,
      quotes,
    });
    const input = { enrollmentId: month.enrollmentId };
    const egypt = await requests.nextMonth(month.studentId, input, claimOf('EG'));
    expect(egypt.next).toEqual({
      sessionCount: 8,
      sessionPrice_piasters: 12_500,
      total_piasters: 100_000,
      unit: { currency: 'EGP', amount_minor: 12_500 },
      total: { currency: 'EGP', amount_minor: 100_000 },
    });
    expect(egypt.current?.total).toEqual({ currency: 'EGP', amount_minor: 100_000 });

    const saudi = await requests.nextMonth(month.studentId, input, claimOf('SA'));
    expect(saudi.next?.total).toEqual({ currency: 'SAR', amount_minor: 15_200 });

    const share = await requests.nextMonth(month.teacherId, input, claimOf('SA'));
    expect(share.next).toEqual({
      sessionCount: 8,
      sessionPrice_piasters: 8_750,
      total_piasters: 70_000,
      expectedShare_piasters: 70_000,
    });
    expect(share.current).toMatchObject({ total_piasters: 70_000, expectedShare_piasters: 70_000 });
  });

  // PR #176 r2's follow-up 1 (batch A1): the contract's own parser admits the 0.
  it.each([
    // 152 SAR at 100 EGP for 7.50 SAR is 2,026.67 EGP, 70 % of it.
    ['the platform alone', 'platform', 141_867],
    ['both by the rate', 'teacher_and_platform', 0],
  ] as const)(
    'reads 0 to the student at a discount of 100 % borne by %s, and the teacher their share',
    async (_name, bearer, share) => {
      const month = await endedMonth('SA', 2);
      await session(month, month, new Date(addDays(await databaseNow(), 4)), 9, 1);
      await database.countryDiscount.create({
        data: {
          countryCode: 'SA',
          percent: 100,
          bearer,
          startsAt: new Date('2026-12-01T00:00:00Z'),
          enabled: true,
          ...(bearer === 'platform' ? { maxSubscriptions: 5, maxTopupPiasters: 70_000_000n } : {}),
          createdByAdminId: adminId,
        },
      });
      const requests = createTimeRequests({
        idempotency,
        transactions: transactionsOver(database),
        settings,
        log,
        quotes,
      });
      const input = { enrollmentId: month.enrollmentId };
      const nextOf = async (userId: string) =>
        timeRequestNextMonthOutput.parse(await requests.nextMonth(userId, input, claimOf('SA')))
          .next;
      expect(await nextOf(month.studentId)).toEqual({
        sessionCount: 8,
        sessionPrice_piasters: 0,
        total_piasters: 0,
        unit: { currency: 'SAR', amount_minor: 0 },
        total: { currency: 'SAR', amount_minor: 0 },
      });
      expect(await nextOf(month.teacherId)).toEqual({
        sessionCount: 8,
        sessionPrice_piasters: Math.floor(share / 8),
        total_piasters: share,
        expectedShare_piasters: share,
      });
    },
  );

  it('reads as before on an enrollment with no quote', async () => {
    const month = await endedMonth(null, 2);
    await session(month, month, new Date(addDays(await databaseNow(), 4)), 9, 1);
    const { next } = await createTimeRequests({
      idempotency,
      transactions: transactionsOver(database),
      settings,
      log,
      quotes,
    }).nextMonth(month.studentId, { enrollmentId: month.enrollmentId }, claimOf('SA'));
    expect(next).toEqual({
      sessionCount: 8,
      sessionPrice_piasters: 25_000,
      total_piasters: 200_000,
    });
  });
});

describe('«ادفع» on the assessment (FR-807, FR-814)', () => {
  const orders: unknown[][] = [];
  const checkout = () =>
    createCheckoutServices({
      notices: { record: async () => undefined },
      database,
      settings,
      idempotency,
      payment: {
        createCheckout: async (...asked: unknown[]) => {
          orders.push(asked);
          return {
            gatewayOrderId: `probe-order-${randomUUID()}`,
            checkoutUrl: 'https://pay.example.invalid/x',
            expiresAt: new Date(addMinutes(await databaseNow(), 10)),
          };
        },
        cancelCheckout: async () => undefined,
      } as never,
      cipher: new ColumnCipher(randomBytes(32).toString('base64')),
      gateway: 'fake',
      paymentMode: 'test',
      log,
      countries: payableCountriesOver(countries, log),
      prices: {
        settings,
        countries,
        terms: createPriceTerms({ rates: ratesInForce, discounts }),
      },
      quotes,
      // 006:T061: the confirm job's own step, as the composition root binds it.
      zeroOrders: createZeroOrders({
        settings,
        notices: { record: async () => undefined },
        quotes,
        log,
        address: 'https://api.example.invalid',
      }),
    });

  /** A hold of the ijazah assessment placed from `country`, and what its summary quoted. */
  async function held(country: string) {
    const on = await teacher('ijazah_track');
    const student = {
      userId: await person('male'),
      gender: MALE,
      countryClaim: claimOf(country),
    };
    const { holdId, summary } = await checkout().hold(student, {
      packageId: on.packageId,
      slotId: on.slotIds[0]!,
      idempotencyKey: `quote-hold-${randomUUID()}`,
    });
    const { sessionCount, sessionDurationMinutes, track } = summary;
    return { student, holdId, summary, quoted: { sessionCount, sessionDurationMinutes, track } };
  }

  it('freezes 75 EGP in Egypt, and the order is of it', async () => {
    orders.length = 0;
    const { student, holdId, quoted } = await held('EG');
    const price = { currency: 'EGP' as const, amount_minor: 7_500 };
    const { enrollmentId } = await checkout().pay(student, {
      holdId,
      quoted: { ...quoted, price_piasters: 7_500, price },
      idempotencyKey: `quote-pay-${randomUUID()}`,
    });
    const fee = await run((tx) => quotes.quoteOf(tx, enrollmentId, 'assessment'));
    expect(fee).toMatchObject({ country: 'EG', stage: 'assessment', total: price });
    expect(await snapshotOf(enrollmentId)).toBe(7_500n);
    expect(orders.map((asked) => asked.slice(1, 3))).toEqual([[7_500, 'EGP']]);
  });

  // 006:T085 (SRS DEC-204): $3 in Egypt, whose 50 % stands, and $10 in every other country.
  it.each([
    ['EG', 300, { currency: 'EGP', amount_minor: 7_500 }, 7_500],
    ['SA', 1_000, { currency: 'SAR', amount_minor: 3_800 }, 50_667],
    ['KW', 1_000, { currency: 'KWD', amount_minor: 3_100 }, 50_489],
  ] as const)(
    'one hold in %s is quoted, charged and frozen at its own country’s fee',
    async (country, unit_usd_cents, price, price_piasters) => {
      const before = { ...SETTINGS };
      Object.assign(SETTINGS, {
        assessment_price_egypt_usd_cents: 300,
        assessment_price_usd_cents: 1_000,
      });
      orders.length = 0;
      try {
        const { student, holdId, quoted, summary } = await held(country);
        expect(summary).toMatchObject({ price, price_piasters });
        const pay = (seen: MoneyAmount) =>
          checkout().pay(student, {
            holdId,
            quoted: { ...quoted, price_piasters, price: seen },
            idempotencyKey: `quote-pay-${randomUUID()}`,
          });
        // The other fee, were it sent as the one seen, is refused and nothing is ordered.
        const other = { ...price, amount_minor: price.amount_minor + 100 };
        expect(await causeOf(pay(other))).toMatch(/^SUMMARY_CHANGED/);
        expect(orders).toEqual([]);
        const { enrollmentId } = await pay(price);
        expect(orders.map((asked) => asked.slice(1, 3))).toEqual([
          [price.amount_minor, price.currency],
        ]);
        expect(await run((tx) => quotes.quoteOf(tx, enrollmentId, 'assessment'))).toMatchObject({
          country,
          unit_usd_cents,
          total: price,
        });
        // A fee changed afterwards leaves what was paid as it was.
        Object.assign(SETTINGS, {
          assessment_price_egypt_usd_cents: 900,
          assessment_price_usd_cents: 900,
        });
        expect(await run((tx) => quotes.quoteOf(tx, enrollmentId, 'assessment'))).toMatchObject({
          unit_usd_cents,
          total: price,
        });
      } finally {
        Object.assign(SETTINGS, before);
      }
    },
  );

  it.each([
    ['Egypt’s', { assessment_price_egypt_usd_cents: 0 }],
    ['the other countries’', { assessment_price_usd_cents: 0 }],
  ])('no assessment is held in any country while %s fee alone is unset', async (_, unset) => {
    const before = { ...SETTINGS };
    Object.assign(SETTINGS, unset);
    try {
      for (const country of ['EG', 'SA']) {
        expect(await causeOf(held(country))).toMatch(/assessment_fee_unset/);
      }
    } finally {
      Object.assign(SETTINGS, before);
    }
  });

  // The owner's «أ» of 2026-12-15: each track's own fee and length, from the times offered to the order.
  it.each([
    ['the ijazah track dearer and longer', { fee: 800, minutes: 60 }],
    ['the ijazah track’s fee unset', { fee: 0, minutes: 60 }],
  ])('a recitation package is its own track’s throughout: %s', async (_, ijazah) => {
    const before = { ...SETTINGS };
    Object.assign(SETTINGS, {
      assessment_price_egypt_usd_cents: ijazah.fee,
      assessment_price_usd_cents: ijazah.fee,
      assessment_duration_minutes: ijazah.minutes,
    });
    orders.length = 0;
    try {
      const on = await teacher('recitation');
      // Shorter than the ijazah track's assessment, long enough for the recitation's 30 minutes.
      await database.availabilitySlot.updateMany({
        where: { id: { in: on.slotIds } },
        data: { durationMinutes: 45 },
      });
      const student = {
        userId: await person('male'),
        gender: MALE,
        countryClaim: claimOf('EG'),
      };
      const booking = createBookingServices({ database, settings } as unknown as Parameters<
        typeof createBookingServices
      >[0]);
      const offered = await booking.slots(student, { packageId: on.packageId });
      expect(offered.slots.map(({ slotId }) => slotId).sort()).toEqual([...on.slotIds].sort());
      const discovery = createNearestSlots({ database, settings });
      expect((await discovery.of(MALE, [on.teacherId])).size).toBe(1);
      const { holdId, summary } = await checkout().hold(student, {
        packageId: on.packageId,
        slotId: on.slotIds[0]!,
        idempotencyKey: `quote-hold-${randomUUID()}`,
      });
      const price = { currency: 'EGP' as const, amount_minor: 7_500 };
      expect(summary).toMatchObject({ sessionDurationMinutes: 30, price_piasters: 7_500, price });
      const { sessionCount, sessionDurationMinutes, track } = summary;
      const { enrollmentId } = await checkout().pay(student, {
        holdId,
        quoted: { sessionCount, sessionDurationMinutes, track, price_piasters: 7_500, price },
        idempotencyKey: `quote-pay-${randomUUID()}`,
      });
      expect(orders.map((asked) => asked.slice(1, 3))).toEqual([[7_500, 'EGP']]);
      expect(await run((tx) => quotes.quoteOf(tx, enrollmentId, 'assessment'))).toMatchObject({
        total: price,
      });
    } finally {
      Object.assign(SETTINGS, before);
    }
  });

  it('shows the new amount first where the rate moved since the hold, writing nothing', async () => {
    const { student, holdId, quoted } = await held('EG');
    await rateNow('EGP', 5_500_000_000n);
    const pay = checkout().pay(student, {
      holdId,
      quoted: {
        ...quoted,
        price_piasters: 7_500,
        price: { currency: 'EGP', amount_minor: 7_500 },
      },
      idempotencyKey: `quote-pay-${randomUUID()}`,
    });
    expect(await causeOf(pay)).toBe('SUMMARY_CHANGED:8300');
    expect(await database.enrollment.count({ where: { studentUserId: student.userId } })).toBe(0);
  });

  it('006:T061: freezes 12 SAR in Saudi Arabia, and the order is of it, the pounds left unknown', async () => {
    orders.length = 0;
    const { student, holdId, quoted } = await held('SA');
    const { enrollmentId } = await checkout().pay(student, {
      holdId,
      quoted: {
        ...quoted,
        price_piasters: 16_000,
        price: { currency: 'SAR', amount_minor: 1_200 },
      },
      idempotencyKey: `quote-pay-${randomUUID()}`,
    });
    expect(orders.map((asked) => asked.slice(1, 3))).toEqual([[1_200, 'SAR']]);
    expect(await ordersOf(enrollmentId)).toEqual([
      {
        kind: 'assessment',
        status: 'created',
        currency: 'SAR',
        charged: 1_200,
        fee: 0,
        share: 840,
        pounds: null,
        poundsShare: null,
      },
    ]);
  });

  /** An enrollment's orders, oldest first, by their amounts. */
  const ordersOf = (enrollmentId: string) =>
    database.$queryRaw<Readonly<Record<string, unknown>>[]>`
      SELECT kind::text AS kind, status::text AS status, currency::text AS currency,
             charged_minor::int AS charged, instalment_fee_minor::int AS fee,
             teacher_share_minor::int AS share, gross_piasters::int AS pounds,
             teacher_share_piasters::int AS "poundsShare"
        FROM payments
       WHERE enrollment_id = ${enrollmentId}::uuid
       ORDER BY id`;

  /** An offer of 40 sessions on an assessment paid in `country`, its student ready to pay it. */
  async function offered(country: string) {
    const world = await awaitingOffer(country);
    await programmes().offer(world.teacherId, offerOf(world.enrollmentId), noSignal);
    const student = {
      userId: world.studentId,
      gender: MALE,
      countryClaim: claimOf(country),
    };
    return { ...world, student };
  }
  const payment = (enrollmentId: string, plan: 'in_full' | 'monthly') => ({
    enrollmentId,
    plan,
    saveCard: false,
    idempotencyKey: `quote-rest-${randomUUID()}`,
  });

  it.each([
    ['EG', 'EGP', 50_152n, 900n],
    ['SA', 'SAR', 7_600n, 120n],
  ])(
    '006:T061: %s: the first month is charged with its fee, off the quote alone',
    async (country, currency, charged, fee) => {
      const { enrollmentId, student } = await offered(country);
      // Neither a rate nor a fee that changes after the offer reaches it.
      const before = { ...SETTINGS };
      Object.assign(SETTINGS, { instalment_base_piasters: 900 });
      await rateNow(country === 'EG' ? 'EGP' : 'SAR', 900_000_000n);
      orders.length = 0;
      try {
        await checkout().programmePay(student, payment(enrollmentId, 'monthly'), log);
      } finally {
        Object.assign(SETTINGS, before);
      }
      expect(orders.map((asked) => asked.slice(1, 3))).toEqual([[Number(charged), currency]]);
      expect(await ordersOf(enrollmentId)).toEqual([
        expect.objectContaining({
          kind: 'instalment',
          currency,
          charged: Number(charged),
          fee: Number(fee),
        }),
      ]);
    },
  );

  it('006:T061: the automatic charge and its retry take the same month, in its currency', async () => {
    const { enrollmentId, teacherId } = await offered('SA');
    const cipher = new ColumnCipher(randomBytes(32).toString('base64'));
    await database.programmeCard.create({
      data: {
        enrollmentId,
        tokenEncrypted: Uint8Array.from(
          cipher.encrypt('placeholder-card-token', 'programme_cards.token_encrypted', enrollmentId),
        ),
        last4: '4242',
        brand: 'Visa',
        consentedAt: new Date(),
      },
    });
    const charged: unknown[][] = [];
    const charges = createProgrammeCharges({
      database,
      payment: {
        chargeSavedCard: async (...asked: unknown[]) => {
          charged.push(asked);
          throw new Error('no answer');
        },
      } as never,
      cipher,
      gateway: 'fake',
      paymentMode: 'test',
      settings,
      log: log as never,
      confirmations: { enqueue: async () => undefined },
      notices: { record: async () => undefined },
      report: () => undefined,
    });
    for (const [instalmentMonth, attempt] of [
      [2, 0],
      [2, 1],
      [10, 0],
    ] as const) {
      const answer = await run((tx) =>
        charges.record(tx, {
          enrollmentId,
          teacherUserId: teacherId,
          instalmentMonth,
          attempt,
          // The pounds of the snapshot, which no longer price a month.
          offerTotal_piasters: piasters(1_013_333),
          offerSessionCount: 40,
          weeklyTimes: 1,
          assessmentKind: 'paid',
          rates: { teacherSharePercent: 70, assessmentTeacherPercent: 70, halfReleasePercent: 25 },
        }),
      );
      expect(answer.outcome).toBe('recorded');
      if (answer.outcome === 'recorded') await answer.charge().catch(() => undefined);
      await database.payment.updateMany({
        where: { enrollmentId, status: 'created' },
        data: { status: 'expired' },
      });
    }
    expect(charged).toHaveLength(3);
    for (const asked of charged) {
      expect(asked).toEqual(expect.arrayContaining([7_600, 'SAR']));
    }
    const written = await ordersOf(enrollmentId);
    expect(written).toHaveLength(3);
    for (const order of written) {
      expect(order).toMatchObject({
        currency: 'SAR',
        charged: 7_600,
        fee: 120,
        // 70 % of 74.80.
        share: 5_236,
        pounds: null,
      });
    }
  });

  // The coordinator's case 2: the order's own currency and charge, never the quote as it is now.
  it('006:T061: an order expired in SAR and paid late is taken as it was, its renewal since priced in EGP', async () => {
    const month = await endedMonth('SA');
    const renewal = await renewed(month);
    const student = { userId: month.studentId, gender: MALE };
    const asked = { ...payment(renewal, 'in_full'), quotedTotal: SAR_76 };
    await checkout().programmePay({ ...student, countryClaim: claimOf('SA') }, asked, log);
    const order = await database.payment.findFirstOrThrow({
      where: { enrollmentId: renewal },
      select: { id: true, gatewayOrderId: true, chargedMinor: true, currency: true },
    });
    expect(order).toMatchObject({ chargedMinor: 7_600n, currency: 'SAR' });
    await database.payment.update({
      where: { id: order.id },
      data: { status: 'expired', expiresAt: new Date(addMinutes(await databaseNow(), -1)) },
    });
    await tap(month, renewal, 'EG', { currency: 'EGP', amount_minor: 50_000 });
    expect((await offerQuote(renewal))?.currency).toBe('EGP');

    const paid: string[] = [];
    const events = orderEventsOf({
      database,
      notices: { record: async () => undefined } as never,
      confirmations: { enqueue: async (paymentId) => void paid.push(paymentId) },
      log: log as never,
      report: () => undefined,
    });
    const gateway = createPaymentPort({
      PAYMENT_GATEWAY: 'fake',
      PAYMENT_MODE: 'test',
      ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    }) as PaymentPort & {
      orderEvent(id: string, type: 'paid'): { rawBody: Buffer; headers: Record<string, string> };
    };
    /** The stand-in's signed event of an order of this amount, told of the expired order. */
    const event = async (currency: 'SAR' | 'EGP', charged: number) => {
      const made = await gateway.createCheckout(
        renewal,
        chargedMinorOf(currency, charged),
        currency,
        new Date(addMinutes(await databaseNow(), 10)),
      );
      const { rawBody, headers } = gateway.orderEvent(made.gatewayOrderId, 'paid');
      const read = await gateway.verifyAndParseEvent(rawBody, headers);
      if (read?.type !== 'paid') throw new Error('not a paid event');
      return events.record(
        { ...read, gatewayOrderId: order.gatewayOrderId! },
        { rawBody, signatureVerifiedAt: new Date(), receivedAt: new Date() },
      );
    };
    expect(await causeOf(event('EGP', 50_000))).toBe('VALIDATION_FAILED:');
    expect(paid).toEqual([]);
    await expect(event('SAR', 7_600)).resolves.toBe('moved');
    expect(paid).toEqual([order.id]);
  });

  describe('006:T061 (FR-815; ADR 0031 D7): a discount of 100 %', () => {
    it('the assessment under two taps: no gateway, one paid order of 0, one enrollment confirmed with its session', async () => {
      const discountId = await limited('SA', 5, 100);
      orders.length = 0;
      const { student, holdId, quoted } = await held('SA');
      const price = { currency: 'SAR' as const, amount_minor: 0 };
      const input = () => ({
        holdId,
        quoted: { ...quoted, price_piasters: 0, price },
        idempotencyKey: `quote-pay-${randomUUID()}`,
      });
      const taps = await Promise.allSettled([
        checkout().pay(student, input()),
        checkout().pay(student, input()),
      ]);
      expect(orders).toEqual([]);
      expect(taps.filter(({ status }) => status === 'fulfilled')).toEqual([
        {
          status: 'fulfilled',
          value: expect.objectContaining({
            paid: true,
            checkoutUrl: 'https://api.example.invalid',
          }),
        },
      ]);
      const [enrollment, ...others] = await database.enrollment.findMany({
        where: { studentUserId: student.userId },
        select: { id: true, status: true, sessions: { select: { id: true } } },
      });
      expect(others).toEqual([]);
      expect(enrollment?.status).toBe('confirmed');
      expect(enrollment?.sessions).toHaveLength(1);
      expect(await ordersOf(enrollment!.id)).toEqual([
        {
          kind: 'assessment',
          status: 'paid',
          currency: 'SAR',
          charged: 0,
          fee: 0,
          share: 0,
          pounds: 0,
          poundsShare: 0,
        },
      ]);
      expect(await liveUsesOf(discountId)).toBe(1);
    });

    // PR #176 r1 Major 1: the view of the prices as Egypt pays them sits under every country's path.
    it('in Egypt, stops no other country, and the Egyptian student gets the paid order of 0', async () => {
      egyptPercent = 100;
      bindEgpView({ database, rates: PRICING_STAND_IN.rates, discounts });
      orders.length = 0;
      try {
        const payOf = async (country: string, price: MoneyAmount) => {
          const { student, holdId, quoted } = await held(country);
          const pounds_piasters = price.currency === 'EGP' ? price.amount_minor : 0;
          const { enrollmentId } = await checkout().pay(student, {
            holdId,
            quoted: { ...quoted, price_piasters: pounds_piasters, price },
            idempotencyKey: `quote-pay-${randomUUID()}`,
          });
          return ordersOf(enrollmentId);
        };
        await payOf('SA', { currency: 'SAR', amount_minor: 1_200 });
        expect(orders.map((asked) => asked.slice(1, 3))).toEqual([[1_200, 'SAR']]);
        const free = await payOf('EG', { currency: 'EGP', amount_minor: 0 });
        expect(free).toEqual([
          expect.objectContaining({ status: 'paid', currency: 'EGP', charged: 0, share: 0 }),
        ]);
        expect(orders).toHaveLength(1);
        const { teacherId, enrollmentId } = await awaitingOffer('SA');
        await programmes().offer(teacherId, offerOf(enrollmentId), noSignal);
        expect((await offerQuote(enrollmentId))?.total).toEqual({
          currency: 'SAR',
          amount_minor: 76_000,
        });
      } finally {
        egyptPercent = null;
        bindStandInEgpView();
      }
    });

    it('the rest in full under two taps: one paid order of 0, the 40 sessions; by month it is refused', async () => {
      await limited('SA', 5, 100);
      const { enrollmentId, student } = await offered('SA');
      orders.length = 0;
      const monthly = checkout().programmePay(student, payment(enrollmentId, 'monthly'), log);
      expect(await causeOf(monthly)).toBe('CONFLICT:in_full_only');
      const taps = await Promise.allSettled(
        [1, 2].map(() => checkout().programmePay(student, payment(enrollmentId, 'in_full'), log)),
      );
      expect(orders).toEqual([]);
      expect(taps.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
      expect(await ordersOf(enrollmentId)).toEqual([
        expect.objectContaining({ kind: 'rest_in_full', status: 'paid', charged: 0 }),
      ]);
      expect(
        await database.programme.findUnique({ where: { enrollmentId }, select: { state: true } }),
      ).toEqual({ state: 'active' });
      expect(await database.session.count({ where: { enrollmentId } })).toBe(41);
    });
  });

  /**
   * An assessment of a discounted fee ended before its payment, its use given back, then paid late: its
   * confirmation, to run once the spec has changed what it wants in between.
   */
  async function paidLate() {
    const { enrollmentId, studentId, packageId, slotIds } = await awaitingOffer('SA');
    await database.programme.deleteMany({ where: { enrollmentId } }).catch(() => undefined);
    await database.enrollment.update({
      where: { id: enrollmentId },
      data: { status: 'cancelled', cancellationReason: 'payment_expired', confirmedAt: null },
    });
    await run((tx) =>
      giveBackDiscountUses(tx, [enrollmentId], 'payment_expired', {
        paidAdditions: paidAdditionsOf,
        log,
      }),
    );
    await database.slotHold.create({
      data: {
        slotId: slotIds[0]!,
        packageId,
        sessionCount: 1,
        studentUserId: studentId,
        enrollmentId,
        expiresAt: new Date(addMinutes(await databaseNow(), 10)),
      },
    });
    const confirm = async () => {
      const [order] = await database.$queryRaw<{ id: string }[]>`
        INSERT INTO payments (enrollment_id, kind, gateway, gateway_order_id, currency, charged_minor,
                              teacher_topup_piasters, status, expires_at, updated_at)
        VALUES (${enrollmentId}::uuid, 'assessment', 'fake', ${`probe-${randomUUID()}`}, 'SAR', 600,
                2800, 'paid', now(), now())
        RETURNING id::text AS id`;
      const at = await databaseNow();
      const notices = { record: async () => undefined };
      return run((tx) =>
        confirmEnrollment(tx, { enrollmentId, paymentId: order!.id, at }, notices, quotes),
      );
    };
    return { enrollmentId, confirm };
  }

  it('a late payment that restores the enrollment takes its discount’s use again', async () => {
    const discountId = await limited('SA', 5);
    const { confirm } = await paidLate();
    expect(await liveUsesOf(discountId)).toBe(0);
    await expect(confirm()).resolves.toBe('confirmed');
    expect(await liveUsesOf(discountId)).toBe(1);
  });

  // 006:T061 (FR-814): never refused, its use past the limit; no purchase after it gets one.
  it('a late payment past the discount’s limit is confirmed and counted: 2 of 1, with its cost', async () => {
    const discountId = await limited('SA', 1);
    const { enrollmentId, confirm } = await paidLate();
    const second = await awaitingOffer('SA');
    expect(await liveUsesOf(discountId)).toBe(1);
    lines.length = 0;
    await expect(confirm()).resolves.toBe('confirmed');
    expect(lines).toEqual([{ enrollmentId, discountId, reason: 'late_payment_past_limit' }]);

    const panel = createDiscountAdministration({
      settings,
      paidAdditions: paidAdditionsOf,
      log,
    });
    const { items } = await run((tx) => panel.list(tx, { countryCode: 'SA' }));
    const item = items.find((row) => row.discountId === discountId);
    expect(item?.limits).toMatchObject({ maxSubscriptions: 1, usesTaken: 2 });
    expect(item?.cost_piasters).toBe(2_800);

    const third = await awaitingOffer('SA');
    expect(
      (await run((tx) => quotes.quoteOf(tx, third.enrollmentId, 'assessment')))?.discount,
    ).toBeNull();
    expect(second.enrollmentId).not.toBe(third.enrollmentId);
    expect(await liveUsesOf(discountId)).toBe(2);
  });
});
