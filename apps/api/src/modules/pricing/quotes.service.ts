// 006:T060 (SRS DEC-149; FR-805, FR-807, FR-808, FR-811, FR-814; ADR 0031 D3, D4, D7): the frozen
// quotes. What a student pays is computed by `price-terms.ts` alone; this file decides when it is
// frozen, with which discount, and what a renewal is priced at.
//
// FREEZING (`freeze`), on the transaction that books, offers or opens, its enrollment held or just
// inserted: the country's terms now; its discount, a limited one only with a use taken in the same
// transaction (`takeDiscountUse`, which has the last word), and the price computed again without it on
// a refusal; then the one row of the stage. Where the new quote names no discount, an unspent use of
// the enrollment is given back.
//
// ⚠️ A QUOTE STANDS. Nothing here rewrites one but `reprice`, for a renewal not yet paid whose student
// pays from another country: the dollars, the opening day's rates and the discount that was in force on
// it, the old use given back and the new one taken together. The caller holds the enrollment, so of two
// taps the second finds the country already changed.
//
// A RENEWAL'S COUNTRY (`countryOfRenewal`): the administrator's for the user, else the request's, else
// the one its quote was priced in, refused where nothing can be paid there (FR-805). A line carries ids
// and the cause, never the country.
import { instalmentFeeOf, money, type Piasters, piasters, type UsdCents } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { Logger } from '../../platform/logging/logger.js';
import {
  assessmentTeacherSharePercent,
  instalmentBasePiasters,
  instalmentFeeFactor,
} from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { countriesOf } from './countries.repository.js';
import { countLiveUses, liveUsesOf, type QuoteStage } from './discounts.repository.js';
import {
  createCountryDiscounts,
  giveBackDiscountUses,
  type PaidAdditions,
  recordLateUse,
  takeDiscountUse,
} from './discounts.service.js';
import { createPriceTerms, priceOf, type PriceTerms } from './price-terms.js';
import {
  type CountryClaim,
  type CountryDiscountsPort,
  type CountryRefusal,
  EGYPT,
  type PricingCountryPort,
  type RatesInForcePort,
} from './pricing.ports.js';
import { insertQuote, quoteOf, rateAt, rewriteQuote } from './quotes.repository.js';
import { type PricedAmounts, type Quote, totalWithin } from './quotes.rules.js';

const ASSESSMENT_TEACHER_SHARE_SETTING = 'assessment_teacher_share_percent';
const INSTALMENT_BASE_SETTING = 'instalment_base_piasters';
const INSTALMENT_FACTOR_SETTINGS = {
  egypt: 'instalment_fee_factor_egypt',
  abroad: 'instalment_fee_factor_abroad',
} as const;

/** What is priced: the dollars of a session and how many, or a fee and 1. */
export interface Asked {
  readonly country: string;
  readonly unit_usd_cents: UsdCents;
  readonly count: number;
  readonly ratePercent: number;
  /** What the assessment's discount already had the platform add (FR-814's ceiling). */
  readonly added_piasters?: Piasters;
  /** 006:T062: the assessment as paid, where one was: the ceiling is over it and the rest. */
  readonly paid?: PricedAmounts | null;
  /** The enrollment priced: the use it holds already is its own. */
  readonly enrollmentId?: string;
}

/** What a quote is frozen from. */
export interface ToFreeze extends Asked {
  readonly enrollmentId: string;
  readonly stage: QuoteStage;
  readonly at: Date;
  /** The plan's months; none on recitation and on an assessment, which carry no instalment fee. */
  readonly months?: number | null;
}

/** Whose renewal, and the country its request claims. */
export interface RenewalPayer {
  readonly userId: string;
  readonly claim: CountryClaim | null;
}

/** A renewal's quote, and the teacher's rate its ceiling is measured by. */
export interface RenewalQuoted {
  readonly quote: Quote;
  readonly ratePercent: number;
}

export interface Quotes {
  quoteOf(tx: Transaction, enrollmentId: string, stage: QuoteStage): Promise<Quote | null>;
  /** What it costs now; nothing is taken or written. */
  priceNow(tx: Transaction, asked: Asked): Promise<PricedAmounts>;
  /** An assessment's fee now, in the hold's country. */
  feeNow(tx: Transaction, asked: Pick<Asked, 'country' | 'unit_usd_cents'>): Promise<PricedAmounts>;
  freeze(tx: Transaction, asked: ToFreeze): Promise<Quote>;
  freezeFee(
    tx: Transaction,
    asked: Pick<ToFreeze, 'country' | 'unit_usd_cents' | 'enrollmentId' | 'at'>,
  ): Promise<Quote>;
  /** The country of a renewal's payment, or the refusal (this file's head). */
  countryOfRenewal(tx: Transaction, payer: RenewalPayer, quote: Quote): Promise<string>;
  /** The renewal as the student would pay it now: its quote, or repriced, nothing written. */
  renewalNow(tx: Transaction, payer: RenewalPayer, renewal: RenewalQuoted): Promise<PricedAmounts>;
  /** The renewal's quote for `country`, rewritten where it was another's. */
  reprice(tx: Transaction, renewal: RenewalQuoted, country: string): Promise<Quote>;
  /**
   * The country of an estimate that freezes nothing: the user's where something can be paid there, else
   * `fallback`.
   */
  countryForEstimate(
    tx: Transaction,
    payer: RenewalPayer,
    fallback: string | null,
  ): Promise<string | null>;
  /** The use of a late-paid enrollment's discount recorded again (`recordLateUse`). */
  retakeUse(tx: Transaction, enrollmentId: string): Promise<void>;
}

export interface QuotesDependencies {
  readonly countries: PricingCountryPort;
  readonly rates: RatesInForcePort;
  readonly discounts: Pick<CountryDiscountsPort, 'discountOf'>;
  readonly settings: SettingsReader;
  readonly paidAdditions: PaidAdditions;
  readonly log: Pick<Logger, 'info'>;
}

function refusal(
  log: Pick<Logger, 'info'>,
  ids: Readonly<Record<string, string>>,
  cause: CountryRefusal,
): DomainError {
  log.info({ ...ids, cause }, 'A price was refused for its country');
  return markRefusalLogged(
    new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] }),
  );
}

/** A discount is named on a quote only where it took something off it. */
function pricedOf(terms: PriceTerms, asked: Asked): PricedAmounts {
  const { paid = null, added_piasters = piasters(0), ratePercent } = asked;
  const { discount } = terms;
  const ceiling = discount?.bearer === 'platform' ? discount.maxTopupPiasters : null;
  if (paid === null || discount === null || ceiling === null || paid.currency !== terms.currency) {
    return amountsOf(terms, asked);
  }
  const open = amountsOf({ ...terms, discount: { ...discount, maxTopupPiasters: null } }, asked);
  const left = ceiling - BigInt(added_piasters);
  const left_piasters = piasters(Number(left > 0n ? left : 0n));
  return { ...open, total: totalWithin(left_piasters, open, paid, ratePercent) };
}

function amountsOf(terms: PriceTerms, asked: Asked): PricedAmounts {
  const { country, currency, rate, egpRate, discount } = terms;
  return {
    country,
    currency,
    rate,
    egpRate,
    discount:
      discount === null
        ? null
        : {
            discountId: discount.discountId,
            percent: discount.percent,
            bearer: discount.bearer,
          },
    ...priceOf(terms, asked),
  };
}

export function createQuotes({
  countries,
  rates,
  discounts,
  settings,
  paidAdditions,
  log,
}: QuotesDependencies): Quotes {
  const uses = { paidAdditions, log };

  /**
   * The discount in force on a renewal's opening day (ADR 0031 D4); a limited one only while it still
   * is, since a use can be taken of no other.
   */
  const discountsOfDay = (openedAt: Date): Pick<CountryDiscountsPort, 'discountOf'> => ({
    discountOf: async (tx, country) => {
      const then = await createCountryDiscounts(() => Promise.resolve(openedAt)).discountOf(
        tx,
        country,
      );
      if (then === null || then.maxSubscriptions === null) return then;
      const current = await discounts.discountOf(tx, country);
      return current?.discountId === then.discountId ? then : null;
    },
  });

  /** A country's terms: now, or of the opening's day for a renewal. */
  const termsOf = async (
    tx: Transaction,
    country: string,
    of: {
      readonly enrollmentId?: string | undefined;
      /** Whether the last use is judged here; where one is taken next, taking it decides. */
      readonly counted: boolean;
      readonly openedAt?: Date;
    },
  ): Promise<PriceTerms> => {
    const { enrollmentId, counted, openedAt } = of;
    const ids = enrollmentId === undefined ? {} : { enrollmentId };
    const [row] = await countriesOf(tx, [country]);
    if (row === undefined) throw refusal(log, ids, 'country_unsupported');
    const terms = await createPriceTerms({
      rates:
        openedAt === undefined
          ? rates
          : {
              ratesInForce: async (on, currencies) => {
                const found = new Map(await rates.ratesInForce(on, currencies));
                for (const currency of currencies) {
                  const then = await rateAt(on, currency, openedAt);
                  if (then !== null) found.set(currency, then);
                }
                return found;
              },
            },
      discounts: openedAt === undefined ? discounts : discountsOfDay(openedAt),
      usesTaken: async (on, discountId) => {
        if (!counted) return 0;
        const taken = await countLiveUses(on, discountId);
        const own = enrollmentId === undefined ? [] : await liveUsesOf(on, [enrollmentId]);
        return taken - own.filter((use) => use.discountId === discountId).length;
      },
    }).termsOf(tx, { country, currency: row.currency });
    if (terms === null) throw refusal(log, ids, 'rate_missing');
    return terms;
  };

  /** The price with the discount's use taken, or without the discount (this file's head). */
  const priceTaking = async (
    tx: Transaction,
    terms: PriceTerms,
    asked: Asked & { readonly enrollmentId: string },
  ): Promise<PricedAmounts> => {
    const { enrollmentId } = asked;
    if (terms.discount === null || terms.discount.maxSubscriptions === null) {
      await giveBackDiscountUses(tx, [enrollmentId], 'repriced', uses);
      return pricedOf(terms, asked);
    }
    const { discountId } = terms.discount;
    const answer = await takeDiscountUse(tx, { enrollmentId, discountId }, uses);
    return pricedOf(answer.applies ? terms : { ...terms, discount: null }, asked);
  };

  const feeMonthOf = async (priced: PricedAmounts, months: number | null) => {
    const { country, currency, rate, egpRate, total } = priced;
    if (months === null || total.amount_minor === 0) return money(currency, 0);
    const factorSetting =
      country === EGYPT ? INSTALMENT_FACTOR_SETTINGS.egypt : INSTALMENT_FACTOR_SETTINGS.abroad;
    return instalmentFeeOf({
      base_piasters: piasters(await settings.read(INSTALMENT_BASE_SETTING, instalmentBasePiasters)),
      months,
      factor: await settings.read(factorSetting, instalmentFeeFactor),
      currency,
      rate,
      egpRate,
    }).month;
  };

  const assessmentPercent = () =>
    settings.read(ASSESSMENT_TEACHER_SHARE_SETTING, assessmentTeacherSharePercent);

  const priceNow: Quotes['priceNow'] = async (tx, asked) =>
    pricedOf(
      await termsOf(tx, asked.country, { enrollmentId: asked.enrollmentId, counted: true }),
      asked,
    );

  const freeze: Quotes['freeze'] = async (tx, asked) => {
    const { enrollmentId, stage, at, months = null } = asked;
    const terms = await termsOf(tx, asked.country, { enrollmentId, counted: false });
    const priced = await priceTaking(tx, terms, asked);
    const quote: Quote = {
      ...priced,
      enrollmentId,
      stage,
      unit_usd_cents: asked.unit_usd_cents,
      unitCount: asked.count,
      instalmentFeeMonth: await feeMonthOf(priced, months),
      frozenAt: at,
    };
    await insertQuote(tx, quote);
    return quote;
  };

  const askedAgain = ({ quote, ratePercent }: RenewalQuoted, country: string) => ({
    country,
    unit_usd_cents: quote.unit_usd_cents,
    count: quote.unitCount,
    ratePercent,
    enrollmentId: quote.enrollmentId,
  });

  /** The answer for a renewal, its quote's country where the request names none. */
  const answerOfRenewal = async (tx: Transaction, payer: RenewalPayer, country: string) => {
    const answer = await countries.countryOf(tx, payer);
    if (answer.payable || answer.cause !== 'country_unknown') return answer;
    return countries.countryOf(tx, { userId: null, claim: { code: country, source: 'play' } });
  };

  return {
    quoteOf,
    priceNow,
    feeNow: async (tx, asked) =>
      priceNow(tx, { ...asked, count: 1, ratePercent: await assessmentPercent() }),
    freeze,
    freezeFee: async (tx, asked) =>
      freeze(tx, {
        ...asked,
        stage: 'assessment',
        count: 1,
        ratePercent: await assessmentPercent(),
      }),

    countryOfRenewal: async (tx, payer, quote) => {
      const answer = await answerOfRenewal(tx, payer, quote.country);
      if (answer.payable) return answer.country;
      throw refusal(log, { userId: payer.userId, enrollmentId: quote.enrollmentId }, answer.cause);
    },

    renewalNow: async (tx, payer, renewal) => {
      const { quote } = renewal;
      const answer = await answerOfRenewal(tx, payer, quote.country);
      // Nothing can be paid there: the quote as it stands, and the payment says why it is refused.
      if (!answer.payable || answer.country === quote.country) return quote;
      const terms = await termsOf(tx, answer.country, {
        enrollmentId: quote.enrollmentId,
        counted: true,
        openedAt: quote.frozenAt,
      });
      return pricedOf(terms, askedAgain(renewal, answer.country));
    },

    reprice: async (tx, renewal, country) => {
      const { quote } = renewal;
      if (country === quote.country) return quote;
      const terms = await termsOf(tx, country, {
        enrollmentId: quote.enrollmentId,
        counted: false,
        openedAt: quote.frozenAt,
      });
      const priced = await priceTaking(tx, terms, askedAgain(renewal, country));
      // A renewal is a recitation month, which carries no instalment fee (FR-811).
      const repriced: Quote = {
        ...quote,
        ...priced,
        instalmentFeeMonth: money(priced.currency, 0),
      };
      await rewriteQuote(tx, repriced);
      log.info(
        { enrollmentId: quote.enrollmentId, reason: 'renewal_repriced' },
        'A renewal was priced again for its student’s country',
      );
      return repriced;
    },

    countryForEstimate: async (tx, payer, fallback) => {
      const answer = await countries.countryOf(tx, payer);
      return answer.payable ? answer.country : fallback;
    },

    retakeUse: async (tx, enrollmentId) => {
      const named =
        (await quoteOf(tx, enrollmentId, 'offer')) ??
        (await quoteOf(tx, enrollmentId, 'assessment'));
      if (named?.discount == null) return;
      const { discountId } = named.discount;
      // Still held: nothing was given back.
      if ((await liveUsesOf(tx, [enrollmentId])).length > 0) return;
      await recordLateUse(tx, { enrollmentId, discountId }, uses);
    },
  };
}
