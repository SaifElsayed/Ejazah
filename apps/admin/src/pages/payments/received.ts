// 006:T065 (FR-813, FR-817; R-MONEY-6): what a paid order brought in Egyptian pounds, as the monitor says
// it. While it is not known the published `gross_piasters` carries 0, which is never drawn: a paid order
// waits for an administrator's record, and one nobody paid has a dash. And the words of a refused
// record or correction (`payouts.recordReceived`, `payouts.correctReceived`), each by its cause.
import { type Piasters, piasters, piastersOfPoundsText, toPlainNumber } from '@ijazah/money';

import type { Locale, MessageKey, useT } from '../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../lib/client';
import { type ErrorMessage, errorMessageKey } from '../../lib/error-message';
import { formatMoney, formatMoneyAndPounds, formatPounds } from '../../lib/format';
import type { PaymentDetail, PaymentRow } from './queries';

type Translate = ReturnType<typeof useT>;
type Order = Pick<
  PaymentRow & PaymentDetail,
  | 'status'
  | 'charged'
  | 'shown'
  | 'shownRefunded'
  | 'gross_piasters'
  | 'egpAwaited'
  | 'refunded'
  | 'refunded_piasters'
>;

/** Whether an administrator has to record what the order brought. */
export function awaitsPounds({
  status,
  egpAwaited,
}: Pick<Order, 'status' | 'egpAwaited'>): boolean {
  return egpAwaited === true && (status === 'paid' || status === 'refunded');
}

/** The order's pounds: the figure, «awaiting», or a dash on an order nobody paid. */
export function poundsText(order: Order, locale: Locale, t: Translate): string {
  if (awaitsPounds(order)) return t('admin.payments.awaited.value');
  return order.egpAwaited === true
    ? t('admin.payments.dash')
    : formatPounds(piasters(order.gross_piasters), locale);
}

/**
 * 006:T067 (FR-PRICE-13): what the student was shown beside the pounds charged instead of it, said as
 * collected only once paid; undefined on an order charged in the amount shown.
 */
export function shownText(order: Order, locale: Locale, t: Translate): string | undefined {
  if (order.shown === undefined) return undefined;
  const collected = order.status === 'paid' || order.status === 'refunded';
  return t(collected ? 'admin.payments.shown.collected' : 'admin.payments.shown.toCollect', {
    shown: formatMoney(order.shown, locale),
    amount: formatPounds(piasters(order.gross_piasters), locale),
  });
}

/** What was refunded, in the currency the student reads beside its pounds; a dash for nothing. */
export function refundedText(order: Order, locale: Locale, t: Translate): string {
  if (order.refunded === undefined && order.refunded_piasters === 0)
    return t('admin.payments.dash');
  return formatMoneyAndPounds(
    order.shownRefunded ?? order.refunded,
    order.egpAwaited === true
      ? t('admin.payments.awaited.value')
      : formatPounds(piasters(order.refunded_piasters), locale),
    locale,
  );
}

/** What was charged beside its pounds, for another page's sentence. */
export function chargeText(order: Order, locale: Locale, t: Translate): string {
  return formatMoneyAndPounds(chargeRead(order), poundsText(order, locale, t), locale);
}

/** 006:T067: the amount the student reads: the one shown, else the one charged. */
export function chargeRead(order: Pick<Order, 'charged' | 'shown'>): Order['charged'] {
  return order.shown ?? order.charged;
}

/** An amount, or a dash for none. */
export function moneyOrDash(amount: Order['charged'], locale: Locale, t: Translate): string {
  return amount === undefined ? t('admin.payments.dash') : formatMoney(amount, locale);
}

/** The charge in its own currency; undefined where the order is in pounds. */
export function foreignCharge(order: Pick<Order, 'charged'>, locale: Locale): string | undefined {
  return order.charged === undefined || order.charged.currency === 'EGP'
    ? undefined
    : formatMoney(order.charged, locale);
}

/** The pounds typed as whole piasters above zero; undefined otherwise. */
export function receivedOf(typed: string): Piasters | undefined {
  const typed_piasters = piastersOfPoundsText(typed);
  return typed_piasters === null || toPlainNumber(typed_piasters) === 0
    ? undefined
    : typed_piasters;
}

const REFUSED: Readonly<Record<string, MessageKey>> = {
  in_pounds: 'admin.payments.received.refused.inPounds',
  not_paid: 'admin.payments.received.refused.notPaid',
  already_recorded: 'admin.payments.received.refused.alreadyRecorded',
  not_recorded: 'admin.payments.received.refused.notRecorded',
  reported_by_gateway: 'admin.payments.received.refused.reportedByGateway',
  changed_meanwhile: 'admin.payments.received.refused.changedMeanwhile',
  release_paid: 'admin.payments.received.refused.releasePaid',
  release_fixed: 'admin.payments.received.refused.releaseFixed',
};

/** The words of a refused record or correction. */
export function receivedFailure(error: unknown): ErrorMessage {
  switch (errorCodeOf(error)) {
    case 'NOT_FOUND':
      return { key: 'admin.payments.received.refused.notFound' };
    case 'CONFLICT': {
      const known = errorDetailsOf(error).find(({ code }) => Object.hasOwn(REFUSED, code));
      return {
        key: known === undefined ? 'admin.shared.keyReused' : (REFUSED[known.code] as MessageKey),
      };
    }
    default:
      return errorMessageKey(error, 'admin.dialogs.submitError');
  }
}
