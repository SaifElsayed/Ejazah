// 006:T065 (FR-817): why a country was turned on or off, and why a discount was made, switched or ended.
// The reason is kept in the act's audit entry alone, so the admin module answers it and `main.ts` hands
// it in (R-API-3, R-API-4, R-API-6). Each read is one query for a page.
import type { Transaction } from '../../platform/db/prisma.repository.js';

/** The last turning on, or the last turning off, of a country. */
export interface CountrySwitchReason {
  readonly code: string;
  readonly enabled: boolean;
  readonly reason: string;
}

/** The last act of its kind on a discount; a replacement makes one and closes the other. */
export interface DiscountActReason {
  readonly discountId: string;
  readonly act: 'made' | 'turned_on' | 'turned_off' | 'closed';
  readonly adminId: string;
  readonly adminName: string;
  readonly at: Date;
  readonly reason: string;
}

export interface PricingReasonsPort {
  ofCountries(tx: Transaction, codes: readonly string[]): Promise<readonly CountrySwitchReason[]>;
  ofDiscounts(
    tx: Transaction,
    discountIds: readonly string[],
  ): Promise<readonly DiscountActReason[]>;
}
