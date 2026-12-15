// 006:T065 (FR-805, FR-809, FR-810, FR-817): the pricing page's reads and acts over the client, through
// TanStack Query (research R-113). Each read is audited on the server (`pricing_countries.listed`,
// `exchange_rates.listed`, `discounts.listed`, `pricing_country.user_read`, `discounts.previewed`), so
// a page is kept a little while. An act reads again what it can change: a rate decides whether a
// country can be paid in and what the home counts, so its acts read the countries and the home too. A
// refused act reads again as well: another administrator may have been first.
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { useAdmin } from '../../lib/admin-context';
import type { AdminClient } from '../../lib/client';
import { HOME } from '../home/queries';

type Api = AdminClient['api'];
export type CountryActInput = Parameters<Api['pricingCountries']['setEnabled']['mutate']>[0];
export type RateDecision = Parameters<Api['exchangeRates']['accept']['mutate']>[0];
export type RateByHand = Parameters<Api['exchangeRates']['setByHand']['mutate']>[0];
export type RateReturn = Parameters<Api['exchangeRates']['returnToSource']['mutate']>[0];
export type DiscountCreate = Parameters<Api['discounts']['create']['mutate']>[0];
export type DiscountReplace = Parameters<Api['discounts']['replace']['mutate']>[0];
export type DiscountEnd = Parameters<Api['discounts']['end']['mutate']>[0];
export type DiscountSwitch = Parameters<Api['discounts']['switch']['mutate']>[0];
export type DiscountLimits = Parameters<Api['discounts']['preview']['query']>[0];
export type UserCountrySet = Parameters<Api['pricingCountries']['setForUser']['mutate']>[0];
export type UserCountryLift = Parameters<Api['pricingCountries']['liftForUser']['mutate']>[0];

const COUNTRIES = ['pricing', 'countries'] as const;
const RATES = ['pricing', 'rates'] as const;
const DISCOUNTS = ['pricing', 'discounts'] as const;
const USER_COUNTRY = ['pricing', 'userCountry'] as const;
/** How long a read stays fresh: going back to a part does not read it again at once. */
const FRESH_MS = 30_000;

export function usePricingCountries() {
  const { client } = useAdmin();
  return useQuery({
    queryKey: COUNTRIES,
    queryFn: () => client.api.pricingCountries.list.query({}),
    staleTime: FRESH_MS,
  });
}

export function useExchangeRates() {
  const { client } = useAdmin();
  return useQuery({
    queryKey: RATES,
    queryFn: () => client.api.exchangeRates.list.query({}),
    staleTime: FRESH_MS,
  });
}

export function useDiscountsPage(cursor: string | undefined) {
  const { client } = useAdmin();
  return useQuery({
    queryKey: [...DISCOUNTS, 'list', cursor ?? null],
    queryFn: () => client.api.discounts.list.query(cursor === undefined ? {} : { cursor }),
    staleTime: FRESH_MS,
  });
}

/**
 * «أقصى ما ستدفعه الإدارة», as the server works it out, for the limits given; asked afresh each time
 * it is shown, since the discount is turned on by sending it back. `null`: nothing to ask.
 */
export function useDiscountMost(limits: DiscountLimits | null) {
  const { client } = useAdmin();
  return useQuery({
    queryKey: [...DISCOUNTS, 'most', limits],
    queryFn: async () => {
      if (limits === null) throw new Error('No limits to ask about');
      return client.api.discounts.preview.query(limits);
    },
    enabled: limits !== null,
    gcTime: 0,
  });
}

export function useUserCountry(userId: string) {
  const { client } = useAdmin();
  return useQuery({
    queryKey: [...USER_COUNTRY, userId],
    queryFn: () => client.api.pricingCountries.ofUser.query({ targetUserId: userId }),
    staleTime: FRESH_MS,
  });
}

export function usePricingActions() {
  const { client } = useAdmin();
  const queries = useQueryClient();
  const reread = async <T>(write: Promise<T>, keys: readonly (readonly string[])[]): Promise<T> => {
    try {
      return await write;
    } finally {
      for (const queryKey of keys) void queries.invalidateQueries({ queryKey });
    }
  };
  const { pricingCountries, exchangeRates, discounts } = client.api;
  const afterRate = [RATES, COUNTRIES, HOME] as const;
  return {
    setCountry: (input: CountryActInput) =>
      reread(pricingCountries.setEnabled.mutate(input), [COUNTRIES]),
    setUserCountry: (input: UserCountrySet) =>
      reread(pricingCountries.setForUser.mutate(input), [USER_COUNTRY]),
    liftUserCountry: (input: UserCountryLift) =>
      reread(pricingCountries.liftForUser.mutate(input), [USER_COUNTRY]),
    acceptRate: (input: RateDecision) => reread(exchangeRates.accept.mutate(input), afterRate),
    refuseRate: (input: RateDecision) => reread(exchangeRates.refuse.mutate(input), afterRate),
    setRate: (input: RateByHand) => reread(exchangeRates.setByHand.mutate(input), afterRate),
    returnRate: (input: RateReturn) =>
      reread(exchangeRates.returnToSource.mutate(input), afterRate),
    createDiscount: (input: DiscountCreate) => reread(discounts.create.mutate(input), [DISCOUNTS]),
    replaceDiscount: (input: DiscountReplace) =>
      reread(discounts.replace.mutate(input), [DISCOUNTS]),
    endDiscount: (input: DiscountEnd) => reread(discounts.end.mutate(input), [DISCOUNTS]),
    switchDiscount: (input: DiscountSwitch) => reread(discounts.switch.mutate(input), [DISCOUNTS]),
  };
}
