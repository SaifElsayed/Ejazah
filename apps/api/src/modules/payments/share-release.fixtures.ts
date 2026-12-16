// 006:T063: orders and refunds in pounds with no instalment fee, for the specs of the cases, the
// releases and the payouts.
import { money, type Piasters, piasters } from '@ijazah/money';

import type { OrderMoney, OrderRefund } from './order-refund.js';

/** The refunded total of an order whose price is `paid_piasters`; null for none. */
export function refundInPounds(
  refunded_piasters: Piasters,
  paid_piasters: Piasters,
): OrderRefund | null {
  if (refunded_piasters === 0) return null;
  return {
    refunded: money('EGP', refunded_piasters),
    price: money('EGP', paid_piasters),
    refunded_piasters,
  };
}

/** A case's order in pounds: what it brought, the teacher's share and its refunded total. */
export function orderInPounds(
  paid_piasters: Piasters,
  share_piasters: Piasters,
  refunded_piasters: Piasters = piasters(0),
): OrderMoney & Record<'paid_piasters' | 'share_piasters' | 'topup_piasters', Piasters> {
  return {
    charged: money('EGP', paid_piasters),
    instalmentFee: money('EGP', 0),
    refunded: money('EGP', refunded_piasters),
    paid_piasters,
    share_piasters,
    topup_piasters: piasters(0),
  };
}
