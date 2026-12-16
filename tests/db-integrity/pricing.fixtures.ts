// 006:T058 (FR-804): pricing's three ports standing in for the database and adversarial specs: 50 EGP
// to the dollar, no country known and no discount. So a package or a fee planted in US cents reads in
// EGP at fifty times its cents ($4, 400 cents, is 20 000 piasters), which is what the specs expect.
import { bindEgpView, type PackagePricingPorts } from '../../apps/api/src/modules/catalog/index.js';
import type { CountryDiscountsPort } from '../../apps/api/src/modules/pricing/index.js';
import type { Transaction } from '../../apps/api/src/platform/db/prisma.repository.js';
import { rateOfText } from '../../packages/money/src/index.js';

const discounts: CountryDiscountsPort = {
  discountOf: async () => null,
  sharedDiscounts: async () => [],
};

export const PRICING_STAND_IN: PackagePricingPorts & {
  readonly discounts: CountryDiscountsPort;
} = {
  rates: {
    ratesInForce: async (_tx, currencies) =>
      new Map(currencies.includes('EGP') ? [['EGP', rateOfText('50')]] : []),
  },
  countries: {
    countryOf: async () => ({
      payable: false,
      cause: 'country_unknown',
      country: null,
      currency: null,
    }),
  },
  discounts,
};

/** Binds the EGP view as `main.ts` and `worker.ts` do; the stand-ins query nothing. */
export function bindStandInEgpView(): void {
  bindEgpView({ database: {} as Transaction, rates: PRICING_STAND_IN.rates, discounts });
}
