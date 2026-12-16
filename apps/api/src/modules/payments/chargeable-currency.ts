// 006:T061 (FR-805; ADR 0031 D9): the last check before an order is created: the gateway holds an
// integration for its currency. The country's own check refuses one it does not serve before this; a
// running programme, whose currency is frozen, meets it here once its integration is gone.
import type { Currency } from '@ijazah/money';

import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { PaymentPort } from '../../platform/ports/payment/payment.port.js';

const CAUSE = 'currency_not_chargeable';

/** Refuses `CONFLICT` with its cause where the gateway cannot charge; the line names no currency. */
export function requireChargeable(
  payment: Partial<Pick<PaymentPort, 'canCharge'>>,
  currency: Currency,
  enrollmentId: string,
  log: Pick<Logger, 'info'> | undefined,
): void {
  if (payment.canCharge === undefined || payment.canCharge(currency)) return;
  log?.info({ enrollmentId, cause: CAUSE }, 'A payment was refused for its currency');
  throw markRefusalLogged(
    new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: CAUSE }] }),
  );
}
