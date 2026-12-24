// 006:T053 (ADR 0031 D1, D2, D5, D6, D7; SRS §3.6.4, DEC-147 to DEC-153; FR-807, FR-811 to FR-816):
// amounts in US dollars and in a student's own currency, beside `Piasters`, which stays Egyptian
// pounds alone: what the platform receives and what a teacher is owed.
//   `UsdCents`  what a teacher or an administrator types (`_usd_cents`)
//   `Money`     an amount of one named currency, in whole smallest units (`amount_minor`)
//   `RateE8`    a currency's units for one dollar × 10^8: a whole number, and not money
// Every operation is exact in `bigint`, and rounds only where its line says. Two currencies in one
// operation throw. The constructors refuse a float, a negative and an unsafe number, so a result past
// the safe range is refused and never rounded.
import { MoneyError, isPiasters, piasters, piastersOfPoundsText, poundsText } from './index.js';
import type { Piasters } from './index.js';
import { dividedUp, monthsOfRest } from './months.js';

declare const usdCentsBrand: unique symbol;
declare const minorBrand: unique symbol;
declare const rateBrand: unique symbol;

export type UsdCents = number & { readonly [usdCentsBrand]: true };
/** Whole smallest units of the currency named beside it. Alone it says nothing: see `Money`. */
export type MinorUnits = number & { readonly [minorBrand]: true };
export type RateE8 = number & { readonly [rateBrand]: true };

interface CurrencyRule {
  /** ISO 4217's decimals: an amount's smallest units are 10^decimals to one. */
  readonly decimals: 2 | 3;
  /** What a session's price, a fee and the instalment fee are rounded up to, in smallest units. */
  readonly priceStep: number;
  /** What a session of a month, and so the month, is rounded up to, in smallest units. */
  readonly payStep: number;
}

const HUNDREDTHS: CurrencyRule = { decimals: 2, priceStep: 100, payStep: 1 };
const HUNDREDTHS_WHOLE_ONLY: CurrencyRule = { decimals: 2, priceStep: 100, payStep: 100 };
const THOUSANDTHS_BY_TENTH: CurrencyRule = { decimals: 3, priceStep: 100, payStep: 10 };
const THOUSANDTHS_BY_UNIT: CurrencyRule = { decimals: 3, priceStep: 1000, payStep: 10 };
const THOUSANDTHS_WHOLE_ONLY: CurrencyRule = { decimals: 3, priceStep: 1000, payStep: 1000 };

/** ADR 0031 D1's table: constants of each currency, not settings. */
export const CURRENCIES = {
  EGP: HUNDREDTHS,
  SAR: HUNDREDTHS,
  AED: HUNDREDTHS,
  QAR: HUNDREDTHS,
  TRY: HUNDREDTHS,
  MAD: HUNDREDTHS,
  DZD: HUNDREDTHS,
  SDG: HUNDREDTHS,
  ILS: HUNDREDTHS,
  KWD: THOUSANDTHS_BY_TENTH,
  BHD: THOUSANDTHS_BY_TENTH,
  OMR: THOUSANDTHS_BY_TENTH,
  JOD: THOUSANDTHS_BY_TENTH,
  LYD: THOUSANDTHS_BY_UNIT,
  TND: THOUSANDTHS_BY_UNIT,
  IQD: THOUSANDTHS_WHOLE_ONLY,
  LBP: HUNDREDTHS_WHOLE_ONLY,
  SYP: HUNDREDTHS_WHOLE_ONLY,
  YER: HUNDREDTHS_WHOLE_ONLY,
  IRR: HUNDREDTHS_WHOLE_ONLY,
} as const satisfies Readonly<Record<string, CurrencyRule>>;

export type Currency = keyof typeof CURRENCIES;

export function isCurrency(value: string): value is Currency {
  return Object.hasOwn(CURRENCIES, value);
}

/** An amount of one currency. Built by `money` alone, which checks the number. */
export interface Money {
  readonly currency: Currency;
  readonly amount_minor: MinorUnits;
}

/** Two currencies met in one operation: a programming error, never an amount. */
export class CurrencyMismatchError extends Error {
  constructor(
    readonly expected: Currency,
    readonly received: Currency,
  ) {
    super(`Two currencies in one operation: ${expected} and ${received}`);
    this.name = 'CurrencyMismatchError';
  }
}

/** A refund that would take an order's refunded total past its charge (FR-816, DEC-82). */
export class RefundPastChargeError extends Error {
  constructor(
    readonly refunded: Money,
    readonly charged: Money,
  ) {
    super(
      `A refunded total of ${moneyText(refunded)} passes the ${moneyText(charged)} ${charged.currency} charged`,
    );
    this.name = 'RefundPastChargeError';
  }
}

export function isUsdCents(value: number): value is UsdCents {
  return isPiasters(value);
}

/** The constructor: whole US cents, zero included (a setting's «unset»). */
export function usdCents(value: number): UsdCents {
  return whole(value, 'US cents') as UsdCents;
}

/** The constructor: `amount` whole smallest units of `currency`. */
export function money(currency: Currency, amount: number): Money {
  return { currency, amount_minor: whole(amount, `${currency}, smallest units`) as MinorUnits };
}

// The bounds are `Piasters`' own: a non-negative safe integer, `-0` read as 0.
function whole(value: number, unit: string): number {
  if (!isPiasters(value)) {
    throw new MoneyError(value, 'it must be a whole number from 0 to the largest safe one', unit);
  }
  return Object.is(value, -0) ? 0 : value;
}

function moneyOf(currency: Currency, amount: bigint): Money {
  return money(currency, Number(amount));
}

function assertSame(one: Money, other: Money): void {
  if (one.currency !== other.currency) {
    throw new CurrencyMismatchError(one.currency, other.currency);
  }
}

function assertPercent(caller: string, percent: number): void {
  if (!Number.isSafeInteger(percent) || percent < 0 || percent > 100) {
    throw new RangeError(
      `${caller}: the percent must be whole, from 0 to 100 — received ${String(percent)}`,
    );
  }
}

function assertCount(caller: string, count: number, least: number): void {
  if (!Number.isSafeInteger(count) || count < least) {
    throw new RangeError(
      `${caller}: the count must be whole and at least ${String(least)} — received ${String(count)}`,
    );
  }
}

/** Smallest units to one of `currency`: 100 or 1000. */
function unitsOf(currency: Currency): bigint {
  return 10n ** BigInt(CURRENCIES[currency].decimals);
}

function priceStepOf(currency: Currency): bigint {
  return BigInt(CURRENCIES[currency].priceStep);
}

const RATE_DECIMALS = 8;
const RATE_SCALE = 10n ** BigInt(RATE_DECIMALS);
const RATE_TEXT = /^(\d+)(?:\.(\d+))?$/;
/** Cents to the dollar, and piasters to the pound. */
const HUNDRED = 100n;

/**
 * A rate from its text, with no float on the way: «3.75» is 375,000,000. Past eight decimals it is
 * rounded half up. Zero, a sign, an exponent and an unsafe one are refused.
 */
export function rateOfText(text: string): RateE8 {
  const match = RATE_TEXT.exec(text);
  if (match === null) throw new RangeError(`Not an exchange rate: «${text}»`);
  const decimals = (match[2] ?? '').padEnd(RATE_DECIMALS + 1, '0');
  const kept = BigInt(`${match[1] ?? ''}${decimals.slice(0, RATE_DECIMALS)}`);
  return rateE8(Number(kept + (Number(decimals[RATE_DECIMALS]) >= 5 ? 1n : 0n)));
}

/** A stored rate, checked: a whole number above zero. */
export function rateE8(value: number): RateE8 {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`Not an exchange rate × 10^8: ${String(value)}`);
  }
  return value as RateE8;
}

/** A rate as it is read: «0.307», «50». */
export function rateText(rate: RateE8): string {
  const digits = String(rate).padStart(RATE_DECIMALS + 1, '0');
  const decimals = digits.slice(-RATE_DECIMALS).replace(/0+$/, '');
  return `${digits.slice(0, -RATE_DECIMALS)}${decimals === '' ? '' : `.${decimals}`}`;
}

/** Dollars typed in a field, at most two decimals, or null: `piastersOfPoundsText`'s reading. */
export function usdCentsOfText(text: string): UsdCents | null {
  const read_piasters = piastersOfPoundsText(text);
  return read_piasters === null ? null : usdCents(read_piasters);
}

/** Dollars as a field shows them to be edited: «5», «5.50». */
export function usdText(amount_usd_cents: UsdCents): string {
  return poundsText(piasters(amount_usd_cents));
}

/** An amount's digits with its currency's decimals: «6.420». A screen formats it further. */
export function moneyText({ currency, amount_minor }: Money): string {
  const { decimals } = CURRENCIES[currency];
  const digits = String(amount_minor).padStart(decimals + 1, '0');
  return `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`;
}

/** The mean of dollar prices, half up to the cent (DEC-88 as amended, FR-804). */
export function averageUsdCents(prices: readonly [UsdCents, ...UsdCents[]]): UsdCents {
  if (prices.length === 0) throw new RangeError('averageUsdCents: an empty list has no average');
  const sum = prices.reduce((total, price_usd_cents) => total + BigInt(price_usd_cents), 0n);
  return usdCents(Number(halfUp(sum, BigInt(prices.length))));
}

function halfUp(value: bigint, by: bigint): bigint {
  return (value * 2n + by) / (by * 2n);
}

/** Cents × rate × smallest units, over this: the amount in smallest units. */
const USD_DIVISOR = HUNDRED * RATE_SCALE;

function converted(amount_usd_cents: UsdCents, currency: Currency, rate: RateE8): bigint {
  return BigInt(amount_usd_cents) * BigInt(rate) * unitsOf(currency);
}

/** A typed price or fee in `currency`, rounded up to its price step (ADR 0031 D2, 1). */
export function listPrice(amount_usd_cents: UsdCents, currency: Currency, rate: RateE8): Money {
  return moneyOf(
    currency,
    dividedUp(converted(amount_usd_cents, currency, rate), USD_DIVISOR, priceStepOf(currency)),
  );
}

/** A typed price's equivalent, for the one who types it: half up to the smallest unit, no step. */
export function approximateMoney(
  amount_usd_cents: UsdCents,
  currency: Currency,
  rate: RateE8,
): Money {
  return moneyOf(currency, halfUp(converted(amount_usd_cents, currency, rate), USD_DIVISOR));
}

/** An amount less a country's discount, rounded up to the price step (ADR 0031 D2, 2). */
export function discounted(amount: Money, percent: number): Money {
  assertPercent('discounted', percent);
  return moneyOf(
    amount.currency,
    dividedUp(
      BigInt(amount.amount_minor) * BigInt(100 - percent),
      HUNDRED,
      priceStepOf(amount.currency),
    ),
  );
}

/** A session's price × the sessions: the total (ADR 0031 D2, 3). */
export function moneyTimes(amount: Money, count: number): Money {
  assertCount('moneyTimes', count, 1);
  return moneyOf(amount.currency, BigInt(amount.amount_minor) * BigInt(count));
}

export function addMoney(one: Money, other: Money): Money {
  assertSame(one, other);
  return moneyOf(one.currency, BigInt(one.amount_minor) + BigInt(other.amount_minor));
}

/** `from` less `part`: the rest after the fee as paid. Below nothing is refused. */
export function subtractMoney(from: Money, part: Money): Money {
  assertSame(from, part);
  return moneyOf(from.currency, BigInt(from.amount_minor) - BigInt(part.amount_minor));
}

function restMonths(rest: Money, sessionCount: number, weeklyTimes: number) {
  const { payStep } = CURRENCIES[rest.currency];
  return monthsOfRest(rest.amount_minor, sessionCount, weeklyTimes, payStep);
}

/** `programmeSplitsByMonth` in the order's currency: whether a rest can be paid by months. */
export function moneySplitsByMonth(
  rest: Money,
  sessionCount: number,
  weeklyTimes: number,
): boolean {
  return restMonths(rest, sessionCount, weeklyTimes).last > 0n;
}

/**
 * `programmeMonthAmount` in the order's currency (ADR 0031 D2, 4; FR-748, FR-807): a session of the
 * rest rounded up to the pay step, × the month's sessions, the last month the remainder. The month's
 * instalment fee is not in it.
 */
export function moneyMonthAmount(
  rest: Money,
  sessionCount: number,
  month: number,
  weeklyTimes: number,
): Money {
  const { monthCount, full, last } = restMonths(rest, sessionCount, weeklyTimes);
  if (!Number.isSafeInteger(month) || month < 1 || month > monthCount) {
    throw new RangeError(
      `moneyMonthAmount: the month must be whole, from 1 to ${String(monthCount)} — received ${String(month)}`,
    );
  }
  if (last <= 0n) {
    throw new RangeError('moneyMonthAmount: the months before the last take the whole rest');
  }
  return moneyOf(rest.currency, month < monthCount ? full : last);
}

export interface InstalmentFeeTerms {
  readonly base_piasters: Piasters;
  readonly months: number;
  readonly factor: number;
  readonly currency: Currency;
  readonly rate: RateE8;
  readonly egpRate: RateE8;
}

/**
 * The platform's instalment fee (ADR 0031 D5, FR-811): the base × the months × the country's factor,
 * converted and rounded up to the price step; then a month's part, rounded up to the pay step and the
 * same in each, so the parts may add up to a little more than `total`.
 */
export function instalmentFeeOf(terms: InstalmentFeeTerms): {
  readonly total: Money;
  readonly month: Money;
} {
  const { base_piasters, months, factor, currency, rate, egpRate } = terms;
  assertCount('instalmentFeeOf', months, 1);
  assertCount('instalmentFeeOf', factor, 0);
  const whole_piasters = BigInt(base_piasters) * BigInt(months) * BigInt(factor);
  const total = dividedUp(
    whole_piasters * BigInt(rate) * unitsOf(currency),
    HUNDRED * BigInt(egpRate),
    priceStepOf(currency),
  );
  return {
    total: moneyOf(currency, total),
    month: moneyOf(
      currency,
      dividedUp(total, BigInt(months), BigInt(CURRENCIES[currency].payStep)),
    ),
  };
}

/**
 * The teacher's share of what an order brought in pounds (ADR 0031 D6, FR-812): the rate of it, less
 * the part that is the instalment fee, rounded up to the piaster as `teacherShare` is.
 */
export function shareOfReceived(
  received_piasters: Piasters,
  charged: Money,
  instalmentFee: Money,
  ratePercent: number,
): Piasters {
  assertPercent('shareOfReceived', ratePercent);
  const price = BigInt(subtractMoney(charged, instalmentFee).amount_minor);
  if (price === 0n) return piasters(0);
  return piasters(
    Number(
      dividedUp(
        BigInt(received_piasters) * price * BigInt(ratePercent),
        BigInt(charged.amount_minor) * HUNDRED,
      ),
    ),
  );
}

/** The same part in the order's own currency, sent to the gateway as the split, up to the pay step. */
export function splitOf(charged: Money, instalmentFee: Money, ratePercent: number): Money {
  assertPercent('splitOf', ratePercent);
  const price = subtractMoney(charged, instalmentFee);
  return moneyOf(
    price.currency,
    dividedUp(
      BigInt(price.amount_minor) * BigInt(ratePercent),
      HUNDRED,
      BigInt(CURRENCIES[price.currency].payStep),
    ),
  );
}

/** An amount's value in pounds at two frozen rates, as a fraction: its piasters are `top ÷ bottom`. */
function inPiasters(amount: Money, rate: RateE8, egpRate: RateE8) {
  return {
    top: BigInt(amount.amount_minor) * BigInt(egpRate) * HUNDRED,
    bottom: unitsOf(amount.currency) * BigInt(rate),
  };
}

/** An amount's value in pounds at two frozen rates, half up; pounds at the pound's rate are themselves. */
export function piastersOfMoney(amount: Money, rate: RateE8, egpRate: RateE8): Piasters {
  const { top, bottom } = inPiasters(amount, rate, egpRate);
  return piasters(Number(halfUp(top, bottom)));
}

/**
 * 006:T080: an amount paid in one currency as part of a price in another, at each one's frozen rate,
 * up to the price step of the second: in the payer's favour. The same currency's amount is itself.
 */
export function exchanged(
  amount: Money,
  rate: RateE8,
  to: { readonly currency: Currency; readonly rate: RateE8 },
): Money {
  if (amount.currency === to.currency) return amount;
  return moneyOf(
    to.currency,
    dividedUp(
      BigInt(amount.amount_minor) * BigInt(to.rate) * unitsOf(to.currency),
      unitsOf(amount.currency) * BigInt(rate),
      priceStepOf(to.currency),
    ),
  );
}

/**
 * What the platform adds to a teacher's share under a discount it bears alone (ADR 0031 D7, FR-814):
 * the rate of the discount's amount (`list` less `paid`) in pounds at the frozen rates, up to the
 * piaster.
 */
export function platformAddition(
  list: Money,
  paid: Money,
  ratePercent: number,
  rate: RateE8,
  egpRate: RateE8,
): Piasters {
  assertPercent('platformAddition', ratePercent);
  const { top, bottom } = inPiasters(subtractMoney(list, paid), rate, egpRate);
  return piasters(Number(dividedUp(top * BigInt(ratePercent), bottom * HUNDRED)));
}

export interface PlatformAdditionMonth {
  readonly listRest: Money;
  readonly rest: Money;
  readonly sessionCount: number;
  readonly month: number;
  readonly weeklyTimes: number;
  readonly ratePercent: number;
  readonly rate: RateE8;
  readonly egpRate: RateE8;
}

/**
 * One month's part of the programme's addition: that of its own list and paid amounts, never past
 * what the months before it left, and the last month all that is left. So the months add up to exactly
 * `platformAddition(listRest, rest)`, the figure the discount's ceiling was checked on.
 */
export function platformAdditionOfMonth(terms: PlatformAdditionMonth): Piasters {
  const { listRest, rest, sessionCount, month, weeklyTimes, ratePercent, rate, egpRate } = terms;
  const { monthCount } = restMonths(rest, sessionCount, weeklyTimes);
  const ofMonth = (number: number): bigint =>
    BigInt(
      platformAddition(
        moneyMonthAmount(listRest, sessionCount, number, weeklyTimes),
        moneyMonthAmount(rest, sessionCount, number, weeklyTimes),
        ratePercent,
        rate,
        egpRate,
      ),
    );
  // Read before the arithmetic, so a month outside the plan is refused and not priced.
  moneyMonthAmount(rest, sessionCount, month, weeklyTimes);
  const all = BigInt(platformAddition(listRest, rest, ratePercent, rate, egpRate));
  // Every month before the last is the same amount.
  const before = month === 1 ? 0n : ofMonth(1) * BigInt(month - 1);
  const left = all > before ? all - before : 0n;
  // The last month is never priced on its own: rounded to the pay step, its list amount can be less
  // than its paid one, which is no addition at all (PR #176 r1 Minor 3).
  if (month === monthCount) return piasters(Number(left));
  const own = ofMonth(month);
  return piasters(Number(own > left ? left : own));
}

/**
 * What the student pays under a platform-borne discount whose addition may not pass
 * `ceiling_piasters` (ADR 0031 D7): `reduced`, or, where that would pass it, the list total less the
 * largest discount the ceiling allows, rounded up to the price step and never past the list total.
 */
export function cappedTotal(
  list: Money,
  reduced: Money,
  ceiling_piasters: Piasters,
  ratePercent: number,
  rate: RateE8,
  egpRate: RateE8,
): Money {
  const added_piasters = platformAddition(list, reduced, ratePercent, rate, egpRate);
  if (added_piasters <= ceiling_piasters) return reduced;
  const { currency } = list;
  // The addition's own line turned round: discount = ceiling ÷ the rate, in the list's currency.
  const most =
    (BigInt(ceiling_piasters) * unitsOf(currency) * BigInt(rate)) /
    (BigInt(ratePercent) * BigInt(egpRate));
  const total = dividedUp(BigInt(list.amount_minor) - most, 1n, priceStepOf(currency));
  const listed = BigInt(list.amount_minor);
  return moneyOf(currency, total < listed ? total : listed);
}

function assertWithin(refunded: Money, charged: Money): void {
  assertSame(charged, refunded);
  if (refunded.amount_minor > charged.amount_minor) {
    throw new RefundPastChargeError(refunded, charged);
  }
}

/** `refundedTotal` in the order's currency: the total after one more refund, never past the charge. */
export function refundedMoney(total: Money, refund: Money, charged: Money): Money {
  const sum = addMoney(total, refund);
  assertWithin(sum, charged);
  return sum;
}

/** `part ÷ charged` of an amount in pounds, half up; a whole refund is the whole amount. */
function partOf(amount_piasters: Piasters, part: Money, charged: Money): Piasters {
  assertWithin(part, charged);
  if (charged.amount_minor === 0) return piasters(0);
  return piasters(
    Number(
      halfUp(BigInt(amount_piasters) * BigInt(part.amount_minor), BigInt(charged.amount_minor)),
    ),
  );
}

/** The pounds a refunded total stands for, of what the payment brought (ERD `refunded_piasters`). */
export function refundedPiasters(
  received_piasters: Piasters,
  refunded: Money,
  charged: Money,
): Piasters {
  return partOf(received_piasters, refunded, charged);
}

/**
 * What a refund takes off a teacher's share (FR-816): the proportion it bears to the order's price.
 * Both are passed without the instalment fee, which no share holds.
 */
export function shareOffRefund(share_piasters: Piasters, refunded: Money, price: Money): Piasters {
  return partOf(share_piasters, refunded, price);
}

/**
 * 006:T067 (FR-PRICE-13; ADR 0032 D5): a part of an order charged in pounds as the student reads it: the
 * same part of the amount he was shown, half up; a whole refund is the whole amount.
 */
export function shownPart(shown: Money, part: Money, charged: Money): Money {
  assertWithin(part, charged);
  if (charged.amount_minor === 0) return money(shown.currency, 0);
  return money(
    shown.currency,
    Number(
      halfUp(BigInt(shown.amount_minor) * BigInt(part.amount_minor), BigInt(charged.amount_minor)),
    ),
  );
}

/** 006:T062 (FR-814): the rate at which the platform's addition is what the discount took off. */
export const WHOLE_PERCENT = 100;

/**
 * 006:T062 (FR-813): more pounds than any order brings, ten thousand million: what an order whose pounds
 * are not known yet is tried with, so an amount that rests on it shows by changing.
 */
export const MORE_THAN_ANY_ORDER_PIASTERS = 1e12;
