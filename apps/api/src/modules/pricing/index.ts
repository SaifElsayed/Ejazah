// PUBLIC ENTRY of the pricing module (006:T054). Other modules import this file and nothing below it (R-API-3).
// 006:T055: the exchange rates (FR-809).
export {
  createExchangeRateFetch,
  createExchangeRatesAdmin,
  type ExchangeRateFetch,
  type ExchangeRatesAdmin,
  ratesInForce,
} from './rates.service.js';
export { exchangeRatesAdminRouter } from './rates-admin.router.js';
export { pricingCountriesAdminRouter } from './countries-admin.router.js';
export { readCountryClaim } from './countries.header.js';
export {
  createPricingCountries,
  createPricingCountriesAdmin,
  type PayableCountries,
  payableCountriesOver,
  type PricingCountriesAdmin,
} from './countries.service.js';

// 006:T057: a country's discount in force and the uses of a limited one (booking takes one where a
// quote is frozen and gives it back at the enrollment's end), and the administrators' discounts.
export {
  createCountryDiscounts,
  type DiscountUseAnswer,
  type DiscountUseDependencies,
  giveBackDiscountUses,
  nothingPaid,
  type PaidAddition,
  type PaidAdditions,
  takeDiscountUse,
} from './discounts.service.js';
export {
  createDiscountAdministration,
  type DiscountAdministration,
} from './discounts-admin.service.js';
export { discountsAdminRouter } from './discounts-admin.router.js';

// What the module answers to the others, named once (006:T055 to T058).
export {
  type CountryClaim,
  type CountryDiscountInForce,
  type CountryDiscountsPort,
  EGYPT,
  type PricingCountryAnswer,
  type PricingCountryPort,
  type RatesInForcePort,
} from './pricing.ports.js';
// 006:T060: the frozen quotes, and what is read off one.
export { offerQuotesOf, quoteOf } from './quotes.repository.js';
export {
  additionOf,
  expectedShareOf,
  feeToward,
  isAsQuoted,
  monthAdditionOf,
  monthChargeOf,
  type PricedAmounts,
  type Quote,
  restAdditionOf,
  restOf,
  worthOf,
} from './quotes.rules.js';
export {
  createQuotes,
  type Quotes,
  type QuotesDependencies,
  type RenewalPayer,
} from './quotes.service.js';
// 006:T059, T060: what a student pays now, in one place.
export {
  createPriceTerms,
  type PricedUnits,
  type PriceNow,
  priceOf,
  type PriceTerms,
  type PriceTermsPort,
} from './price-terms.js';
// 006:T065 (FR-817): the reasons of the pricing acts, which admin answers from the audit.
export type { CountrySwitchReason, DiscountActReason, PricingReasonsPort } from './reasons.port.js';
// 006:T065 (FR-817): an enrollment's country and discount, for the administrators' monitor alone.
export { type EnrollmentPricing, enrollmentPricingOf } from './enrollment-pricing.repository.js';
