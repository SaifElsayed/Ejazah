// 006:T063 (SRS DEC-151; FR-816; ERD §15 rules 61 and 119): an order's refunded total, kept in the
// order's own currency with its part in pounds beside it. Pure; the amounts are `packages/money`'s.
import {
  addMoney,
  type Currency,
  isCurrency,
  type Money,
  money,
  type Piasters,
  piasters,
  refundedPiasters,
  shareOffRefund,
  subtractMoney,
} from '@ijazah/money';

const POUNDS: Currency = 'EGP';

/** An order's currency as `packages/money` knows it. */
export function orderCurrencyOf(value: string): Currency {
  if (!isCurrency(value)) throw new Error(`An order holds an unsupported currency: ${value}`);
  return value;
}

/** An order's columns its refund is read from. */
export interface RefundColumns {
  readonly currency: string;
  readonly chargedMinor: bigint;
  readonly instalmentFeeMinor: bigint;
  readonly grossPiasters: bigint | null;
  readonly refundedMinor: bigint;
  readonly refundedPiasters: bigint;
}

/** What was charged, the instalment fee in it, and the refunded total, in the order's currency. */
export interface OrderMoney {
  readonly charged: Money;
  readonly instalmentFee: Money;
  readonly refunded: Money;
}

/**
 * The order's amounts in its own currency. An order in pounds refunded before both columns moved
 * together holds its total in the pounds' one alone: the larger is the total, and its next refund
 * writes both (`applyRefund`).
 */
export function orderMoneyOf(row: RefundColumns): OrderMoney {
  const currency = orderCurrencyOf(row.currency);
  const levelled =
    currency === POUNDS && row.refundedPiasters > row.refundedMinor
      ? row.refundedPiasters
      : row.refundedMinor;
  return {
    charged: money(currency, Number(row.chargedMinor)),
    instalmentFee: money(currency, Number(row.instalmentFeeMinor)),
    refunded: money(currency, Number(levelled)),
  };
}

/** A refund recorded on an order, as the teacher's share reads it. */
export interface OrderRefund {
  /** The part of `price` refunded; what passes it is the instalment fee's, which no share holds. */
  readonly refunded: Money;
  /** The order's price, without the instalment fee. */
  readonly price: Money;
  /** The whole refund in pounds; null while what the order brought is not known. */
  readonly refunded_piasters: Piasters | null;
}

/** The order's refund, or null for none. */
export function refundOf(
  { charged, instalmentFee, refunded }: OrderMoney,
  received_piasters: Piasters | null,
): OrderRefund | null {
  if (refunded.amount_minor === 0) return null;
  const price = subtractMoney(charged, instalmentFee);
  return {
    refunded: refunded.amount_minor > price.amount_minor ? price : refunded,
    price,
    refunded_piasters: poundsOf(refunded, charged, received_piasters),
  };
}

/** A part of what was charged, in pounds: the same part of what the order brought. */
export function poundsOf(
  part: Money,
  charged: Money,
  received_piasters: Piasters | null,
): Piasters | null {
  return received_piasters === null ? null : refundedPiasters(received_piasters, part, charged);
}

/**
 * FR-816: what the refund takes off an amount the teacher has on the order, his share or the
 * platform's addition: the proportion it bears to the price.
 */
export function takenOffBy(refund: OrderRefund | null, amount_piasters: Piasters): Piasters {
  return refund === null
    ? piasters(0)
    : shareOffRefund(amount_piasters, refund.refunded, refund.price);
}

/** The sum of amounts in `currency`. */
export function sumOfMoney(amounts: readonly Money[], currency: Currency): Money {
  return amounts.reduce(addMoney, money(currency, 0));
}
