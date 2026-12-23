// 006:T060 (SRS DEC-149; FR-805, FR-807, FR-808, FR-814; ADR 0031 D4, D7): a programme's frozen quotes
// on booking's side, over pricing's entry (`Quotes`), which prices, freezes and takes the discount's use.
//
// THE OFFER. Frozen when it is sent, on the offer's transaction under its enrollment's lock: in the
// country of the assessment's quote whatever the request says, or of the hold for a package booked
// again, at that day's rates and discount; a platform-borne ceiling less what the assessment added; the
// instalment fee's month beside it. An enrollment with neither, from before the country batch, or a
// package with no dollar price, is offered as before: no quote.
//
// THE RENEWAL. Opened in the country of the quote it renews, at its opening day's rates. Its read and
// its payment take the student's country, else its own quote's; a payment from another country prices it
// again (`reprice`), and is refused `SUMMARY_CHANGED` from an app that sends no total, its price having
// moved. 006:T061: one of an enrollment with no quote was paid in pounds, so it opens in Egypt; one
// opened before that, with none of its own, is paid as before.
//
// ⚠️ WHO READS WHAT. The student reads the amounts in their currency; the teacher reads an expected
// share in pounds and never the price, its currency or the country, in an answer, a log or a push.
import {
  type MoneyAmount,
  type ProgrammeOffer,
  SESSION_LENGTHS_MINUTES,
  type SessionLengthMinutes,
} from '@ijazah/contracts';
import {
  addMoney,
  money,
  moneySplitsByMonth,
  moneyTimes,
  perSession,
  piasters,
  type Piasters,
  programmeMonthCount,
} from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { type ProgrammeUsdPriceRow, usdPriceForLength } from '../catalog/index.js';
import {
  additionOf,
  type CountryClaim,
  expectedShareOf,
  feeToward,
  isAsQuoted,
  monthChargeOf,
  type PricedAmounts,
  type Quote,
  type Quotes,
  restOf,
  worthOf,
} from '../pricing/index.js';
import {
  type AssessmentKind,
  feeEnrollmentOf,
  heldCountryOf,
  type ProgrammeRates,
} from './programmes.repository.js';

/** Where an enrollment from before the country batch was priced. */
const EGYPT = 'EG';

const [SHORT, MIDDLE, LONG] = SESSION_LENGTHS_MINUTES;

export type ProgrammeQuotes = Pick<
  Quotes,
  | 'quoteOf'
  | 'freeze'
  | 'priceNow'
  | 'countryOfRenewal'
  | 'renewalNow'
  | 'reprice'
  | 'countryForEstimate'
>;

/** `enrollments`' snapshot of the total, written again where a renewal's quote is. */
export type WriteTotal = (
  tx: Transaction,
  enrollmentId: string,
  total_piasters: Piasters,
) => Promise<void>;

/**
 * The assessment's quote where the student paid it: its fee is taken off the offer (FR-748). 006:T080
 * (SRS DEC-186): its own, or the earlier enrollment's a package booked again carries.
 */
async function paidAssessmentOf(
  tx: Transaction,
  quotes: Pick<ProgrammeQuotes, 'quoteOf'>,
  programme: PricedProgramme,
): Promise<Quote | null> {
  const feeOf = feeEnrollmentOf(programme);
  return feeOf === null ? null : quotes.quoteOf(tx, feeOf, 'assessment');
}

/** 006:T073: the paid assessment has a quote: the teacher reads no fee of it, in any state. */
export async function assessmentQuoted(
  tx: Transaction,
  quotes: Pick<ProgrammeQuotes, 'quoteOf'> | undefined,
  programme: PricedProgramme,
): Promise<boolean> {
  return quotes !== undefined && (await paidAssessmentOf(tx, quotes, programme)) !== null;
}

/** An enrollment's programme as its prices read it. */
export interface PricedProgramme {
  readonly enrollmentId: string;
  readonly assessmentKind: AssessmentKind;
  /** 006:T080: the earlier enrollment whose fee it carries (`feeEnrollmentOf`). */
  readonly feeFrom?: string | null;
}

/** What an offer is frozen from. */
export interface OfferToFreeze extends PricedProgramme {
  readonly rates: Pick<ProgrammeRates, 'teacherSharePercent' | 'assessmentTeacherPercent'>;
  /** The package's dollars; none on a package from before them. */
  readonly usdPrices: ProgrammeUsdPriceRow | null | undefined;
}

/** What the offer form's numbers and the offer itself are priced from, or null: as before. */
interface OfferPricing {
  readonly country: string;
  readonly paid: Quote | null;
  readonly usdPrices: ProgrammeUsdPriceRow;
  readonly ratePercent: number;
  readonly added_piasters: Piasters;
}

async function offerPricingOf(
  tx: Transaction,
  quotes: ProgrammeQuotes,
  programme: OfferToFreeze,
  countryOfHold: typeof heldCountryOf,
): Promise<OfferPricing | null> {
  const { enrollmentId, assessmentKind, rates, usdPrices } = programme;
  if (usdPrices == null) return null;
  const assessment = await quotes.quoteOf(tx, enrollmentId, 'assessment');
  // An assessment with no quote was booked before the country batch: its programme goes on in pounds.
  const country =
    assessment?.country ??
    (assessmentKind === 'none' ? await countryOfHold(tx, enrollmentId) : null);
  if (country === null) return null;
  const paid =
    assessmentKind === 'paid' ? assessment : await paidAssessmentOf(tx, quotes, programme);
  return {
    country,
    paid,
    usdPrices,
    ratePercent: rates.teacherSharePercent,
    added_piasters: paid === null ? piasters(0) : additionOf(paid, rates.assessmentTeacherPercent),
  };
}

/** The offer frozen, and the teacher's expected share of it. */
export interface FrozenOfferQuote {
  readonly total_piasters: Piasters;
  readonly expectedShare_piasters: Piasters;
}

/** Freezes the offer (this file's head, THE OFFER); null for one offered as before. */
export async function freezeOffer(
  tx: Transaction,
  quotes: ProgrammeQuotes | undefined,
  offer: OfferToFreeze & {
    readonly minutes: SessionLengthMinutes;
    readonly sessionCount: number;
    /** The plan's months; null on recitation. */
    readonly months: number | null;
    readonly at: Date;
  },
  countryOfHold: typeof heldCountryOf = heldCountryOf,
): Promise<FrozenOfferQuote | null> {
  if (quotes === undefined) return null;
  const pricing = await offerPricingOf(tx, quotes, offer, countryOfHold);
  if (pricing === null) return null;
  const { country, paid, ratePercent, added_piasters } = pricing;
  const quote = await quotes.freeze(tx, {
    enrollmentId: offer.enrollmentId,
    stage: 'offer',
    country,
    unit_usd_cents: usdPriceForLength(pricing.usdPrices, offer.minutes),
    count: offer.sessionCount,
    ratePercent,
    added_piasters,
    paid,
    months: offer.months,
    at: offer.at,
  });
  return {
    total_piasters: worthOf(quote),
    expectedShare_piasters: expectedShareOf(quote, feeToward(quote, paid), ratePercent),
  };
}

/** The offer form's numbers (FR-808): the share of one session of each length, and the fee's part. */
export interface OfferShares {
  readonly session30_piasters: Piasters;
  readonly session45_piasters: Piasters;
  readonly session60_piasters: Piasters;
  readonly assessmentPaid_piasters: Piasters;
}

/** What the teacher would expect of an offer now; null for one offered as before. */
export async function offerSharesOf(
  tx: Transaction,
  quotes: ProgrammeQuotes | undefined,
  programme: OfferToFreeze,
  countryOfHold: typeof heldCountryOf = heldCountryOf,
): Promise<OfferShares | null> {
  if (quotes === undefined) return null;
  const pricing = await offerPricingOf(tx, quotes, programme, countryOfHold);
  if (pricing === null) return null;
  const { country, paid, usdPrices, ratePercent, added_piasters } = pricing;
  const shareAt = async (minutes: SessionLengthMinutes): Promise<Piasters> =>
    expectedShareOf(
      await quotes.priceNow(tx, {
        country,
        unit_usd_cents: usdPriceForLength(usdPrices, minutes),
        count: 1,
        ratePercent,
        added_piasters,
        enrollmentId: programme.enrollmentId,
      }),
      null,
      ratePercent,
    );
  return {
    // One query at a time on the one transaction.
    session30_piasters: await shareAt(SHORT),
    session45_piasters: await shareAt(MIDDLE),
    session60_piasters: await shareAt(LONG),
    assessmentPaid_piasters: paid === null ? piasters(0) : expectedShareOf(paid, null, ratePercent),
  };
}

const amountOf = ({ currency, amount_minor }: MoneyAmount): MoneyAmount => ({
  currency,
  amount_minor,
});

/** An offer's amounts in the student's currency (the contract's `programmeOffer.price`). */
export type StudentOfferPrice = NonNullable<ProgrammeOffer['price']>;

/** The renewal's payer, and the teacher's rate its ceiling is measured by. */
export interface RenewalAsked {
  readonly userId: string;
  readonly claim: CountryClaim | null;
}

/** A programme whose offer is read. */
export interface OfferedProgramme extends PricedProgramme {
  readonly teacherSharePercent: number;
  readonly sessionCount: number;
  /** Its renewal is still to pay: read in the student's country (this file's head, THE RENEWAL). */
  readonly openRenewal: boolean;
  /** Its weekly times where it may be paid by months; null where it may not. */
  readonly monthlyTimes: number | null;
}

/** The quoted offer by months (FR-811), each month's fee inside it; null where it does not split. */
function monthsOf(
  quote: Quote,
  paid: PricedAmounts | null,
  weeklyTimes: number,
): StudentOfferPrice['months'] | null {
  if (!moneySplitsByMonth(restOf(quote, paid), quote.unitCount, weeklyTimes)) return null;
  const count = programmeMonthCount(quote.unitCount, weeklyTimes);
  const chargeOf = (month: number) => monthChargeOf(quote, paid, month, weeklyTimes);
  return {
    count,
    month: amountOf(chargeOf(1)),
    last: amountOf(chargeOf(count)),
    // What is left to pay (the owner, 2026-12-16): the months shown beside it add up to it.
    total: amountOf(addMoney(restOf(quote, paid), moneyTimes(quote.instalmentFeeMonth, count))),
  };
}

/** The offer's amounts as the student reads them; null for one offered as before. */
export async function studentOfferOf(
  tx: Transaction,
  quotes: ProgrammeQuotes | undefined,
  programme: OfferedProgramme,
  payer: RenewalAsked,
): Promise<{ readonly price: StudentOfferPrice; readonly total_piasters: Piasters } | null> {
  const quote = (await quotes?.quoteOf(tx, programme.enrollmentId, 'offer')) ?? null;
  if (quotes === undefined || quote === null) return null;
  const { teacherSharePercent: ratePercent } = programme;
  const shown: PricedAmounts = programme.openRenewal
    ? await quotes.renewalNow(tx, payer, { quote, ratePercent })
    : quote;
  const paid = feeToward(shown, await paidAssessmentOf(tx, quotes, programme));
  const { monthlyTimes, openRenewal } = programme;
  const months = monthlyTimes === null || openRenewal ? null : monthsOf(quote, paid, monthlyTimes);
  return {
    total_piasters: worthOf(shown),
    price: {
      unit: amountOf(shown.unit),
      total: amountOf(shown.total),
      assessmentPaid: amountOf(paid?.total ?? money(shown.currency, 0)),
      rest: amountOf(restOf(shown, paid)),
      ...(months == null ? {} : { months }),
    },
  };
}

/** The teacher's expected share of the offer, whole and a session's; null for one as before. */
export async function teacherOfferOf(
  tx: Transaction,
  quotes: ProgrammeQuotes | undefined,
  programme: OfferedProgramme,
): Promise<{
  readonly expectedShare_piasters: Piasters;
  readonly sessionShare_piasters: Piasters;
} | null> {
  const quote = (await quotes?.quoteOf(tx, programme.enrollmentId, 'offer')) ?? null;
  if (quotes === undefined || quote === null) return null;
  const expectedShare_piasters = expectedShareOf(
    quote,
    feeToward(quote, await paidAssessmentOf(tx, quotes, programme)),
    programme.teacherSharePercent,
  );
  return {
    expectedShare_piasters,
    sessionShare_piasters: perSession(expectedShare_piasters, programme.sessionCount),
  };
}

/**
 * A renewal opened, frozen in the country of the quote it renews, Egypt's where that enrollment has
 * none; the total's worth, or null for a package with no dollar price.
 */
export async function freezeRenewal(
  tx: Transaction,
  quotes: ProgrammeQuotes | undefined,
  renewal: {
    readonly renewedEnrollmentId: string;
    readonly enrollmentId: string;
    readonly usdPrices: ProgrammeUsdPriceRow | null | undefined;
    readonly minutes: SessionLengthMinutes;
    readonly sessionCount: number;
    readonly ratePercent: number;
    readonly at: Date;
  },
): Promise<Piasters | null> {
  const { usdPrices } = renewal;
  if (quotes === undefined || usdPrices == null) return null;
  const renewed = await quotes.quoteOf(tx, renewal.renewedEnrollmentId, 'offer');
  return worthOf(
    await quotes.freeze(tx, {
      enrollmentId: renewal.enrollmentId,
      stage: 'offer',
      country: renewed?.country ?? EGYPT,
      unit_usd_cents: usdPriceForLength(usdPrices, renewal.minutes),
      count: renewal.sessionCount,
      ratePercent: renewal.ratePercent,
      at: renewal.at,
    }),
  );
}

/**
 * A renewal's payment (this file's head, THE RENEWAL), under its enrollment's lock: its quote for the
 * student's country, rewritten with the snapshot where it was another's (`repriced`). Null with no quote.
 */
export async function renewalToPay(
  tx: Transaction,
  quotes: ProgrammeQuotes | undefined,
  payer: RenewalAsked,
  renewal: { readonly enrollmentId: string; readonly ratePercent: number },
  writeTotal: WriteTotal,
): Promise<{ readonly quote: Quote; readonly repriced: boolean } | null> {
  const quote = (await quotes?.quoteOf(tx, renewal.enrollmentId, 'offer')) ?? null;
  if (quotes === undefined || quote === null) return null;
  const country = await quotes.countryOfRenewal(tx, payer, quote);
  if (country === quote.country) return { quote, repriced: false };
  const repriced = await quotes.reprice(tx, { quote, ratePercent: renewal.ratePercent }, country);
  await writeTotal(tx, renewal.enrollmentId, worthOf(repriced));
  return { quote: repriced, repriced: true };
}

/** `SUMMARY_CHANGED` where the total is not the one the student saw; none sent is none seen. */
export function requireSeenTotal(quote: PricedAmounts, seen: MoneyAmount | undefined): void {
  if (seen !== undefined) {
    const price = money(seen.currency, seen.amount_minor);
    if (isAsQuoted(quote, { price, price_piasters: worthOf(quote) })) return;
  }
  const { currency, amount_minor } = quote.total;
  throw new DomainError('SUMMARY_CHANGED', undefined, {
    details: [{ path: 'summary.price', code: `${currency} ${String(amount_minor)}` }],
  });
}

/** The next month beside a change of times (FR-778): the ended month's amounts and the next's. */
export interface NextMonthAsked {
  readonly enrollmentId: string;
  readonly studentUserId: string;
  /** The country the student's own request claims; none for the teacher's. */
  readonly claim: CountryClaim | null;
  readonly usdPrices: ProgrammeUsdPriceRow | null | undefined;
  readonly minutes: SessionLengthMinutes;
  readonly nextCount: number;
  /** The month's own rate, and the one a renewal opened now would take. */
  readonly currentRatePercent: number;
  readonly nextRatePercent: number;
}

/** One side of it: the amounts, and the teacher's share of them. */
export interface NextMonthSide {
  readonly priced: PricedAmounts;
  readonly expectedShare_piasters: Piasters;
}

/**
 * The frozen month and an estimate of the next in the student's country, else the quote's, freezing
 * nothing; null for an enrollment with no quote, whose renewal has none either.
 */
export async function nextMonthOf(
  tx: Transaction,
  quotes: ProgrammeQuotes | undefined,
  asked: NextMonthAsked,
): Promise<{ readonly current: NextMonthSide; readonly next: NextMonthSide } | null> {
  const { usdPrices } = asked;
  if (quotes === undefined || usdPrices == null) return null;
  const quote = await quotes.quoteOf(tx, asked.enrollmentId, 'offer');
  if (quote === null) return null;
  const payer = { userId: asked.studentUserId, claim: asked.claim };
  const next = await quotes.priceNow(tx, {
    country: (await quotes.countryForEstimate(tx, payer, quote.country)) ?? quote.country,
    unit_usd_cents: usdPriceForLength(usdPrices, asked.minutes),
    count: asked.nextCount,
    ratePercent: asked.nextRatePercent,
  });
  const side = (priced: PricedAmounts, ratePercent: number): NextMonthSide => ({
    priced,
    expectedShare_piasters: expectedShareOf(priced, null, ratePercent),
  });
  return {
    current: side(quote, asked.currentRatePercent),
    next: side(next, asked.nextRatePercent),
  };
}
