// 006:T061 (FR-805; ADR 0031 D9): the last check before an order is created: the gateway holds an
// integration for its currency. 006:T067 (ADR 0032): or for the pound, in which the order then is already
// (`chargeOf`), so what is refused here has neither. The country's own check refuses one it does not serve before this; a
// running programme, whose currency is frozen, meets it here once its integration is gone: the student's
// payment is refused, and the sweep's automatic charge writes nothing, so its later steps, the pause of
// an unpaid month among them, still run (PR #176 r1 Minor 1).
import type { Currency } from '@ijazah/money';

import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { PaymentPort } from '../../platform/ports/payment/payment.port.js';

const CAUSE = 'currency_not_chargeable';

/** 006:T067: the port's answer as `chargeOf` asks it; undefined where none is bound. */
export function canChargeOf(
  payment: Partial<Pick<PaymentPort, 'canCharge'>>,
): ((currency: Currency) => boolean) | undefined {
  return payment.canCharge === undefined
    ? undefined
    : (currency) => payment.canCharge?.(currency) ?? true;
}

type Gateway = Partial<Pick<PaymentPort, 'canCharge'>>;

/** Each gateway's programmes already said; the process has one gateway. */
const said = new WeakMap<Gateway, Set<string>>();

/**
 * Whether the gateway can charge an automatic month; where it cannot, one line with the cause, which
 * names no currency: 006:T073, once for a programme and a process, the sweep asking every minute.
 */
export function isChargeable(
  payment: Gateway,
  currency: Currency,
  enrollmentId: string,
  log: Pick<Logger, 'info'> | undefined,
): boolean {
  if (payment.canCharge === undefined || payment.canCharge(currency)) return true;
  const enrollments = said.get(payment) ?? new Set<string>();
  said.set(payment, enrollments);
  if (!enrollments.has(enrollmentId)) sayRefused(enrollmentId, log);
  enrollments.add(enrollmentId);
  return false;
}

function sayRefused(enrollmentId: string, log: Pick<Logger, 'info'> | undefined): void {
  log?.info({ enrollmentId, cause: CAUSE }, 'A payment was refused for its currency');
}

/**
 * 006:T073: whether an order shown in a currency can be charged at all, in it or in pounds (ADR 0032),
 * for the read that tells a paused student why. `main.ts` hands it to booking.
 */
export function chargeableCurrencyOf(payment: Gateway): (currency: Currency) => boolean {
  const canCharge = canChargeOf(payment);
  return (currency) => canCharge === undefined || canCharge(currency) || canCharge('EGP');
}

/** Refuses `CONFLICT` with its cause where the gateway cannot charge, each refusal its own line. */
export function requireChargeable(
  payment: Gateway,
  currency: Currency,
  enrollmentId: string,
  log: Pick<Logger, 'info'> | undefined,
): void {
  if (payment.canCharge === undefined || payment.canCharge(currency)) return;
  sayRefused(enrollmentId, log);
  throw markRefusalLogged(
    new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: CAUSE }] }),
  );
}
