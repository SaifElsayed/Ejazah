// 006:T060 (ADR 0031 D4): orders are created in Egyptian pounds until 006:T061, so a price frozen in
// another currency is refused before the gateway, and again where the order is recorded: never charged
// its worth in pounds by accident. T061 replaces this with the quote's own amount.
import type { Currency } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { Logger } from '../../platform/logging/logger.js';
import { quoteOf } from '../pricing/index.js';

const CHARGED_CURRENCY = 'EGP';
const CAUSE = 'currency_not_chargeable';

/** Refuses `CONFLICT` with its cause for an amount that is not in pounds; the line names no currency. */
export function requireChargeable(
  currency: Currency | undefined,
  enrollmentId: string | null,
  log: Pick<Logger, 'info'> | undefined,
): void {
  if (currency === undefined || currency === CHARGED_CURRENCY) return;
  log?.info({ enrollmentId, cause: CAUSE }, 'A payment was refused for its currency');
  throw markRefusalLogged(
    new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: CAUSE }] }),
  );
}

/** The currency an order of `kind` is priced in by its quote; undefined with none (pounds, as before). */
export async function quotedCurrencyOf(
  tx: Transaction,
  enrollmentId: string,
  kind: 'package' | 'assessment' | 'rest_in_full' | 'instalment',
): Promise<Currency | undefined> {
  if (kind === 'package') return undefined;
  const stage = kind === 'assessment' ? 'assessment' : 'offer';
  return (await quoteOf(tx, enrollmentId, stage))?.currency;
}
