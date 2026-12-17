// 006:T056 (SRS DEC-147; FR-805, FR-806, FR-817; ADR 0031 D3, D9): the pricing country of a request,
// the check the payment entries make of it, and the administrators' acts.
//
// THE COUNTRY (`createPricingCountries`): the administrator's own country for the user, else the one
// the request claims, else none; a `test` claim is none in `live` payment mode. Then payable, or the
// first cause that it is not: none, not a supported one, turned off, no rate in force, a gateway that can
// charge neither its currency nor the pound (006:T067). Nothing is stored here.
//
// THE CHECK (`payableCountriesOver`), FR-805's refusal, `CONFLICT` with the cause: `ofRequest` for what
// is priced now (a hold, a renewal's payment); `ofHold` for what was held before (the paid and the free
// assessment, a package booked again), whose country is the hold's and no longer the request's
// (FR-808). One line of ids and the cause, never the country: it may be the Play one.
//
// THE ADMINISTRATORS (`createPricingCountriesAdmin`), each act keyed on the kind's transaction. A
// user's country is set and lifted under the user's `users` row, so two acts on one user never
// interleave; a country's switch is one conditional update. ⚠️ A country turned off refuses every new
// hold, unpaid assessment and renewal's payment there at once; what runs goes on (FR-806).
import type {
  PricingCountriesListOutput,
  PricingCountriesLiftForUserInput,
  PricingCountriesRefusal,
  PricingCountriesSetEnabledInput,
  PricingCountriesSetForUserInput,
  PricingCountryItem,
  UserPricingCountry,
} from '@ijazah/contracts/admin';

import type { Currency } from '@ijazah/money';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockRows } from '../../platform/db/row-lock.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { PaymentPort } from '../../platform/ports/payment/payment.port.js';
import { readStanding } from '../identity/index.js';
import {
  countriesOf,
  type CountryDecision,
  type CountryRow,
  insertUserCountry,
  liftUserCountry,
  switchCountry,
  userCountryOf,
} from './countries.repository.js';
import type {
  CountryClaim,
  CountryRefusal,
  PricingCountryPort,
  RatesInForcePort,
} from './pricing.ports.js';
import { ratesInForce } from './rates.service.js';
import type { PricingReasonsPort } from './reasons.port.js';

/** What says whether a currency can be charged: the payment port. */
type Gateway = Pick<PaymentPort, 'canCharge'>;

/** Why nothing can be paid in `country` now, or null. */
async function refusalIn(
  tx: Transaction,
  country: Pick<CountryRow, 'currency' | 'enabled'>,
  { gateway, rates }: { readonly gateway: Gateway; readonly rates: RatesInForcePort },
): Promise<CountryRefusal | null> {
  const { currency, enabled } = country;
  if (!enabled) return 'country_off';
  // The pound's too: the teacher's share and the instalment fee are valued by it (ADR 0031 D5, D6).
  const needed = [...new Set<Currency>([currency, 'EGP'])];
  const inForce = await rates.ratesInForce(tx, needed);
  if (needed.some((one) => !inForce.has(one))) return 'rate_missing';
  // 006:T067 (SRS DEC-154; ADR 0032): or the pound, in which the order then is.
  return gateway.canCharge(currency) || gateway.canCharge('EGP') ? null : 'currency_not_chargeable';
}

export interface PricingCountriesDependencies {
  readonly gateway: Gateway;
  readonly paymentMode: 'test' | 'live';
  /** The rates in force; pricing's own unless a spec sets them. */
  readonly rates?: RatesInForcePort;
}

export function createPricingCountries({
  gateway,
  paymentMode,
  rates = ratesInForce,
}: PricingCountriesDependencies): PricingCountryPort {
  return {
    countryOf: async (tx, { userId, claim }) => {
      const set = userId === null ? null : await userCountryOf(tx, userId);
      const claimed = claim?.source === 'test' && paymentMode === 'live' ? null : claim;
      const code = set?.countryCode ?? claimed?.code;
      if (code === undefined) {
        return { payable: false, cause: 'country_unknown', country: null, currency: null };
      }
      const [country] = await countriesOf(tx, [code]);
      if (country === undefined) {
        return { payable: false, cause: 'country_unsupported', country: code, currency: null };
      }
      const cause = await refusalIn(tx, country, { gateway, rates });
      return cause === null
        ? { payable: true, country: code, currency: country.currency }
        : { payable: false, cause, country: code, currency: country.currency };
    },
  };
}

/** The payment entries' check (this file's head). */
export interface PayableCountries {
  /** The request's country, when a payment can be made in it. */
  ofRequest(
    tx: Transaction,
    who: { readonly userId: string; readonly claim: CountryClaim | null },
  ): Promise<string>;
  /** The hold's country, fixed when it was placed; null on one placed with none. */
  ofHold(
    tx: Transaction,
    hold: { readonly userId: string; readonly country: string | null },
  ): Promise<string>;
}

export function payableCountriesOver(
  countries: PricingCountryPort,
  log: Pick<Logger, 'info'>,
): PayableCountries {
  const payable = async (
    tx: Transaction,
    payer: string,
    who: Parameters<PricingCountryPort['countryOf']>[1],
  ): Promise<string> => {
    const answer = await countries.countryOf(tx, who);
    if (answer.payable) return answer.country;
    const { cause } = answer;
    log.info({ userId: payer, cause }, 'A payment was refused for its country');
    throw markRefusalLogged(
      new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] }),
    );
  };
  return {
    ofRequest: (tx, who) => payable(tx, who.userId, who),
    // Without the user: an administrator's country set since then is for what is priced afterwards.
    ofHold: (tx, { userId, country }) =>
      payable(tx, userId, {
        userId: null,
        claim: country === null ? null : { code: country, source: 'play' },
      }),
  };
}

/** An act's stored outcome, with what it replaced, for the audit entry. */
export interface PricingCountryActed<TItem> {
  readonly item: TItem;
  readonly before: string | null;
}

type Keyed<T> = Promise<{ readonly outcome: T; readonly replayed: boolean }>;

/** The administrators' `pricingCountries` services, each on the kind's transaction. */
export interface PricingCountriesAdmin {
  list(tx: Transaction): Promise<PricingCountriesListOutput>;
  setEnabled(
    tx: Transaction,
    adminId: string,
    input: PricingCountriesSetEnabledInput,
  ): Keyed<PricingCountryActed<PricingCountryItem>>;
  ofUser(tx: Transaction, userId: string): Promise<UserPricingCountry>;
  setForUser(
    tx: Transaction,
    adminId: string,
    input: PricingCountriesSetForUserInput,
  ): Keyed<PricingCountryActed<UserPricingCountry>>;
  liftForUser(
    tx: Transaction,
    adminId: string,
    input: PricingCountriesLiftForUserInput,
  ): Keyed<PricingCountryActed<UserPricingCountry>>;
}

export interface PricingCountriesAdminDependencies {
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'runOn'>;
  readonly gateway: Gateway;
  readonly log: Pick<Logger, 'info'>;
  readonly rates?: RatesInForcePort;
  /** The audit's reasons, admin's, handed in by `main.ts`; without them the list answers none. */
  readonly reasons?: PricingReasonsPort;
  /** The database's clock unless a spec sets one. */
  readonly clock?: (tx: Transaction) => Promise<Date>;
}

export function createPricingCountriesAdmin({
  idempotency,
  gateway,
  log,
  rates = ratesInForce,
  reasons,
  clock = clockTimestamp,
}: PricingCountriesAdminDependencies): PricingCountriesAdmin {
  const itemOf = async (tx: Transaction, row: CountryRow): Promise<PricingCountryItem> => ({
    code: row.code,
    currency: row.currency,
    enabled: row.enabled,
    refusal: await refusalIn(tx, row, { gateway, rates }),
    lastChange:
      row.updatedByAdminId === null
        ? null
        : {
            adminId: row.updatedByAdminId,
            adminName: row.updatedByAdmin?.displayName ?? '',
            changedAt: row.updatedAt.toISOString(),
          },
  });

  const ofUser = async (tx: Transaction, userId: string): Promise<UserPricingCountry> => {
    const set = await userCountryOf(tx, userId);
    return {
      userId,
      country:
        set === null
          ? null
          : {
              code: set.countryCode,
              adminId: set.setByAdminId,
              adminName: set.setByAdmin.displayName,
              setAt: set.setAt.toISOString(),
              reason: set.reason,
            },
    };
  };

  const refused = (
    fields: Readonly<Record<string, unknown>>,
    cause: PricingCountriesRefusal,
  ): DomainError => {
    log.info({ ...fields, cause }, 'A pricing country act was refused');
    return markRefusalLogged(
      new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] }),
    );
  };

  const keyed = <TItem>(
    tx: Transaction,
    scope: Parameters<PricingCountriesAdminDependencies['idempotency']['runOn']>[1]['scope'],
    adminId: string,
    {
      idempotencyKey,
      ...input
    }: { readonly idempotencyKey: string } & Record<string, string | boolean>,
    effect: (on: Transaction) => Promise<PricingCountryActed<TItem>>,
  ): Keyed<PricingCountryActed<TItem>> =>
    idempotency.runOn<PricingCountryActed<TItem> & Record<string, never>>(
      tx,
      { scope, key: idempotencyKey, actorId: adminId, input },
      async (on) => (await effect(on)) as never,
    );

  /** Changes a user's country under the user's account row, and answers it as it then is. */
  const changeUser = async (
    tx: Transaction,
    { adminId, action, userId }: { adminId: string; action: string; userId: string },
    reason: string,
    change: (
      set: { readonly id: string; readonly countryCode: string } | null,
      decision: CountryDecision,
    ) => Promise<void>,
  ): Promise<PricingCountryActed<UserPricingCountry>> => {
    await lockRows(tx, 'users', [userId]);
    if ((await readStanding(tx, userId)) === null) throw new DomainError('NOT_FOUND');
    const set = await userCountryOf(tx, userId);
    await change(set, { adminId, at: await clock(tx), reason });
    log.info({ adminId, action, userId }, 'An administrator changed a user’s pricing country');
    return { item: await ofUser(tx, userId), before: set?.countryCode ?? null };
  };

  return {
    list: async (tx) => {
      const items: PricingCountryItem[] = [];
      const rows = await countriesOf(tx);
      const switches = await reasons?.ofCountries(
        tx,
        rows.map(({ code }) => code),
      );
      // One query at a time on the one transaction; twenty countries.
      for (const row of rows) {
        const item = await itemOf(tx, row);
        const why = switches?.find(
          ({ code, enabled }) => code === row.code && enabled === row.enabled,
        );
        items.push(
          item.lastChange === null || why === undefined
            ? item
            : { ...item, lastChange: { ...item.lastChange, reason: why.reason } },
        );
      }
      return { items };
    },

    setEnabled: (tx, adminId, input) =>
      keyed(tx, 'pricingCountries.setEnabled', adminId, input, async (on) => {
        const { code, enabled } = input;
        const fields = { adminId, action: enabled ? 'turned_on' : 'turned_off', country: code };
        const changed = await switchCountry(on, code, enabled, { adminId, at: await clock(on) });
        const [row] = await countriesOf(on, [code]);
        if (row === undefined) throw refused(fields, 'country_unsupported');
        if (!changed) throw refused(fields, 'country_unchanged');
        log.info(fields, 'An administrator turned a pricing country on or off');
        return { item: await itemOf(on, row), before: enabled ? 'off' : 'on' };
      }),

    ofUser: async (tx, userId) => {
      if ((await readStanding(tx, userId)) === null) throw new DomainError('NOT_FOUND');
      return ofUser(tx, userId);
    },

    setForUser: (tx, adminId, input) =>
      keyed(tx, 'pricingCountries.setForUser', adminId, input, (on) => {
        const { targetUserId: userId, code, reason } = input;
        const fields = { adminId, action: 'set_for_user', userId };
        return changeUser(on, fields, reason, async (set, decision) => {
          if ((await countriesOf(on, [code])).length === 0) {
            throw refused(fields, 'country_unsupported');
          }
          if (set?.countryCode === code) throw refused(fields, 'country_unchanged');
          if (set !== null) await liftUserCountry(on, set.id, decision);
          await insertUserCountry(on, { userId, countryCode: code }, decision);
        });
      }),

    liftForUser: (tx, adminId, input) =>
      keyed(tx, 'pricingCountries.liftForUser', adminId, input, (on) => {
        const { targetUserId: userId, reason } = input;
        const fields = { adminId, action: 'lifted_for_user', userId };
        return changeUser(on, fields, reason, async (set, decision) => {
          if (set === null) throw refused(fields, 'user_country_not_set');
          await liftUserCountry(on, set.id, decision);
        });
      }),
  };
}
