// 006:T054 (SRS DEC-147, DEC-148; ADR 0031 D1; FR-807): an amount of a named currency as it crosses the
// API, `packages/money`'s `Money`. A `_piasters` field stays Egyptian pounds alone (R-MONEY-1).
import { z } from 'zod';

/** The currencies a student may pay in: `packages/money`'s list, held equal to it by a spec. */
export const PAYMENT_CURRENCIES = [
  'EGP',
  'SAR',
  'AED',
  'QAR',
  'TRY',
  'MAD',
  'DZD',
  'SDG',
  'ILS',
  'KWD',
  'BHD',
  'OMR',
  'JOD',
  'LYD',
  'TND',
  'IQD',
  'LBP',
  'SYP',
  'YER',
  'IRR',
] as const;

export const paymentCurrency = z.enum(PAYMENT_CURRENCIES);

/** Whole smallest units of the currency beside it: 6.400 KWD is 6,400 and 95.00 EGP is 9,500. */
export const moneyAmount = z.object({
  currency: paymentCurrency,
  amount_minor: z.int().nonnegative(),
});
export type MoneyAmount = z.infer<typeof moneyAmount>;
