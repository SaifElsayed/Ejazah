// PUBLIC ENTRY of the pricing module (006:T054). Other modules import this file and nothing below it (R-API-3).
export {};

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
export type { CountryDiscountInForce, CountryDiscountsPort } from './pricing.ports.js';
