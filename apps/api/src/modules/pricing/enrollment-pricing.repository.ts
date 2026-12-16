// 006:T065 (ERD §7.1 `price_quotes`; FR-817): the country and the discount an enrollment was priced
// with, for the administrators' monitor: its package's frozen quote, else its assessment's. An
// enrollment with no quote is absent: one from before the country batch, or not priced yet. No amount is
// read. ⚠️ The country is the student's and the administrators' alone (FR-808): no user surface reads
// this.
import type { DiscountBearer } from '@ijazah/contracts/admin';

import type { Transaction } from '../../platform/db/prisma.repository.js';

export interface EnrollmentPricing {
  readonly country: string;
  readonly discount: { readonly percent: number; readonly bearer: DiscountBearer } | null;
}

/** One query for the enrollments asked, at most two quotes each (§15 rule 118). */
export async function enrollmentPricingOf(
  tx: Pick<Transaction, 'priceQuote'>,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, EnrollmentPricing>> {
  const rows = await tx.priceQuote.findMany({
    where: { enrollmentId: { in: [...enrollmentIds] } },
    select: {
      enrollmentId: true,
      stage: true,
      countryCode: true,
      discountPercent: true,
      discountBearer: true,
    },
  });
  const priced = new Map<string, EnrollmentPricing>();
  for (const { enrollmentId, stage, countryCode, discountPercent, discountBearer } of rows) {
    if (stage === 'assessment' && priced.has(enrollmentId)) continue;
    priced.set(enrollmentId, {
      country: countryCode,
      // Set together or not at all (rule 118).
      discount:
        discountPercent === null || discountBearer === null
          ? null
          : { percent: discountPercent, bearer: discountBearer },
    });
  }
  return priced;
}
