// 006:T059 (SRS DEC-148; FR-805, FR-807; ADR 0031 D2, D3): the prices one student reads, on discovery
// and the teacher's page. Where the student can pay, their own currency by pricing's one computation
// (`priceOf`) and no dollar; where not, dollars with no discount, and the cause.
//
// THE DISCOUNT. The price before it, and its text, only where an administrator explains it; else
// nothing in the answer says there is one.
//
// THE PUBLISHED `_piasters` FIELDS stay filled: the amount's worth in pounds. They are above zero by
// contract, so where the discount is the whole price they carry the price before it, as an app that
// knows no currency must not read a price the server would never take from it. With no rate for the
// pound their worth is unknown, and the read is refused `rate_missing`, never guessed.
//
// ONE ORDER. What is cheapest is decided on the dollars (`rangeOf`), the same in every country.
import type { PackageTrack, StudentPrice, StudentPricing } from '@ijazah/contracts';
import {
  listPrice,
  type Money,
  type Piasters,
  piastersOfMoney,
  type UsdCents,
} from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { assessmentTeacherSharePercent } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  type CountryClaim,
  type CountryDiscountsPort,
  createPriceTerms,
  type PriceNow,
  priceOf,
  type PriceTerms,
  type PricingCountryPort,
  type RatesInForcePort,
} from '../pricing/index.js';
import { assessmentFeeNow, assessmentFeesOf } from './packages.service.js';

/** The student who reads: their account, for an administrator's country, and the request's claim. */
export interface PricedReader {
  readonly userId: string;
  readonly claim: CountryClaim | null;
}

/** Pricing's ports a student's prices are read by; `usesTaken` pricing's own unless a spec stands in. */
export interface StudentPricingPorts {
  readonly rates: RatesInForcePort;
  readonly countries: PricingCountryPort;
  readonly discounts: Pick<CountryDiscountsPort, 'discountOf'>;
  readonly usesTaken?: (tx: Transaction, discountId: string) => Promise<number>;
}

export const ASSESSMENT_TEACHER_SHARE_SETTING = 'assessment_teacher_share_percent';

/** What one assessment of `track` costs at `terms` now, by its own track's fee in that country. */
export async function assessmentPriceNow(
  settings: SettingsReader,
  terms: PriceTerms,
  track: PackageTrack,
): Promise<PriceNow> {
  const [unit_usd_cents, ratePercent] = await Promise.all([
    assessmentFeeNow(settings, track, terms.country),
    settings.read(ASSESSMENT_TEACHER_SHARE_SETTING, assessmentTeacherSharePercent),
  ]);
  return priceOf(terms, { unit_usd_cents, count: 1, ratePercent });
}

/** An amount's worth in pounds for a published field, the price before the discount where it is 0. */
export function publishedWorth(amount: Money, before: Money, terms: PriceTerms): Piasters {
  return piastersOfMoney(amount.amount_minor === 0 ? before : amount, terms.rate, terms.egpRate);
}

/** A price as the answer carries it, and the published field's pounds beside it. */
export interface ShownPrice {
  readonly shown: StudentPrice;
  readonly worth_piasters: Piasters;
}

/** One read's prices. */
export interface StudentPrices {
  readonly pricing: StudentPricing;
  sessionPrice(amount_usd_cents: UsdCents): ShownPrice;
  assessmentPrice(track: PackageTrack): Promise<ShownPrice>;
}

function rateMissing(): never {
  throw new DomainError('CONFLICT', undefined, {
    details: [{ path: 'price', code: 'rate_missing' }],
  });
}

function inCurrency(settings: SettingsReader, terms: PriceTerms): StudentPrices {
  const explanation = terms.discount?.explanation ?? null;
  const shownOf = (amount: Money, before: Money): ShownPrice => ({
    shown:
      explanation === null || before.amount_minor === amount.amount_minor
        ? { price: amount }
        : { price: amount, before },
    worth_piasters: publishedWorth(amount, before, terms),
  });
  return {
    pricing: { payable: true, ...(explanation === null ? {} : { explanation }) },
    sessionPrice: (unit_usd_cents) => {
      // One session's own price: a ceiling is of a subscription's total, whose count is the offer's.
      const { unit, listUnit } = priceOf(terms, { unit_usd_cents, count: 1, ratePercent: 0 });
      return shownOf(unit, listUnit);
    },
    assessmentPrice: async (track) => {
      const { total, listTotal } = await assessmentPriceNow(settings, terms, track);
      return shownOf(total, listTotal);
    },
  };
}

/** The prices `reader` reads now (this file's head). With no ports bound the read is refused. */
export async function studentPricesOf(
  tx: Transaction,
  reader: PricedReader | undefined,
  settings: SettingsReader,
  ports: StudentPricingPorts | undefined,
): Promise<StudentPrices> {
  if (ports === undefined) return rateMissing();
  const country = await ports.countries.countryOf(tx, {
    userId: reader?.userId ?? null,
    claim: reader?.claim ?? null,
  });
  if (country.payable) {
    const terms = await createPriceTerms(ports).termsOf(tx, country);
    return terms === null ? rateMissing() : inCurrency(settings, terms);
  }
  const egpRate = (await ports.rates.ratesInForce(tx, ['EGP'])).get('EGP');
  if (egpRate === undefined) return rateMissing();
  const inDollars = (price_usd_cents: UsdCents): ShownPrice => ({
    shown: { price_usd_cents },
    worth_piasters: piastersOfMoney(listPrice(price_usd_cents, 'EGP', egpRate), egpRate, egpRate),
  });
  return {
    pricing: { payable: false, cause: country.cause },
    sessionPrice: inDollars,
    assessmentPrice: async (track) =>
      inDollars(await assessmentFeeNow(settings, track, country.country)),
  };
}

/**
 * 006:T075 (T067's app side): whether `reader` reads pounds, a payable country whose currency is the
 * pound. A package of the shape before is priced and charged in pounds alone, so only that student is
 * answered its price; no rate is read. With no ports bound, none.
 */
export async function readsPoundsOf(
  tx: Transaction,
  reader: PricedReader | undefined,
  ports: Pick<StudentPricingPorts, 'countries'> | undefined,
): Promise<boolean> {
  if (ports === undefined) return false;
  const country = await ports.countries.countryOf(tx, {
    userId: reader?.userId ?? null,
    claim: reader?.claim ?? null,
  });
  return country.payable && country.currency === 'EGP';
}

/** The lowest and the highest of the dollars: compared, never computed. */
export function rangeOf(prices: readonly [UsdCents, ...UsdCents[]]): {
  readonly lowest_usd_cents: UsdCents;
  readonly highest_usd_cents: UsdCents;
} {
  const [first_usd_cents, ...rest] = prices;
  return rest.reduce(
    ({ lowest_usd_cents, highest_usd_cents }, next_usd_cents) => ({
      lowest_usd_cents: next_usd_cents < lowest_usd_cents ? next_usd_cents : lowest_usd_cents,
      highest_usd_cents: next_usd_cents > highest_usd_cents ? next_usd_cents : highest_usd_cents,
    }),
    { lowest_usd_cents: first_usd_cents, highest_usd_cents: first_usd_cents },
  );
}

/** The tracks whose own assessment fees are set now; another shows no programme package. */
export async function openTracksOf(settings: SettingsReader): Promise<ReadonlySet<PackageTrack>> {
  const [ijazah, recitation] = await Promise.all([
    assessmentFeesOf(settings, 'ijazah_track'),
    assessmentFeesOf(settings, 'recitation'),
  ]);
  return new Set<PackageTrack>([
    ...(ijazah === null ? [] : (['ijazah_track'] as const)),
    ...(recitation === null ? [] : (['recitation'] as const)),
  ]);
}
