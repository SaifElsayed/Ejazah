// 006:T055 (SRS DEC-149, FR-PRICE-7; FR-809; ADR 0031 D8): the exchange rates. Their daily fetch, the
// rate in force, the administrators' acts, and the alerts. `fetch-exchange-rates` runs the fetch.
//
// THE FETCH (`createExchangeRateFetch`), once a UTC day by the database's clock, however often the job
// runs: the source is asked outside any transaction; then, under the rates' lock, with the day read
// again, one row a currency:
//   - no rate in force: `applied`;
//   - the rate in force is one set by hand: `recorded`, and the hand-set one stands;
//   - it moved more than `exchange_rate_jump_percent` from the one in force: `waiting`, and the one in
//     force stands until an administrator decides;
//   - otherwise `applied`.
// ⚠️ Automatic: an applied rate prices every hold and renewal frozen after it. A source that does not
// answer writes nothing: the last rates stand, one line says why, and the next run asks again.
//
// THE ADMINISTRATORS (`createExchangeRatesAdmin`), each act keyed on the kind's transaction (`runOn`)
// and then under the same lock: a waiting rate accepted (it becomes the one in force) or refused (the
// last stands); a rate set by hand, which stands whatever the source says, one that moves the rate in
// force by more than `exchange_rate_jump_percent` only once confirmed (`rate_far`); a currency returned to the
// source, whose newest rate not refused takes the hand-set one's place. Only the source's last rate
// waits: an older one, or one a hand-set rate came after, is refused `rate_not_waiting`.
//
// STALE: the source's last rate is older than `exchange_rate_stale_hours`, and the rate in force is not
// hand-set. The home counts it live; the job says it once in the error log and error tracking.
//
// The lines carry ids, currencies and causes; the typed reason is the audit entry's.
import { CURRENCIES, type Currency, rateOfText, rateText } from '@ijazah/money';
import type { IdempotentProcedure } from '@ijazah/contracts';
import type {
  ExchangeRateItem,
  ExchangeRateRecord,
  ExchangeRatesDecideInput,
  ExchangeRatesListOutput,
  ExchangeRatesReturnInput,
  ExchangeRatesSetInput,
  HomeExchangeRates,
} from '@ijazah/contracts/admin';
import { addHours, calendarDateOf, wholeHoursSince } from '@ijazah/time';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { JobRuns } from '../../platform/idempotency/job-runs.repository.js';
import type { Logger } from '../../platform/logging/logger.js';
import {
  type ExchangeRatePort,
  ExchangeRateSourceError,
  type SourceRates,
} from '../../platform/ports/exchange-rate/exchange-rate.port.js';
import { movedPast, movedPercent } from '../../platform/ports/exchange-rate/rate-move.js';
import {
  exchangeRateJumpPercent,
  exchangeRateStaleHours,
} from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { RatesInForcePort } from './pricing.ports.js';
import {
  type CurrencyRates,
  currencyOfRate,
  currencyRatesOf,
  decideRate,
  insertRates,
  lastSourceRateNotRefused,
  lockRates,
  type RateDecision,
  type RateRow,
  type RateState,
  ratesInForceOf,
  retireHandSet,
} from './rates.repository.js';

/** Every currency a supported country pays in (FR-804). */
const SUPPORTED = Object.keys(CURRENCIES) as readonly Currency[];

/** The scope a currency's stale alert is kept under, the source's last rate its key. */
const STALE_SCOPE = 'exchange-rates-stale';

type RatesClock = (tx: Transaction) => Promise<Date>;

/** «The rate in force» for the prices (`pricing.ports.ts`). */
export const ratesInForce: RatesInForcePort = { ratesInForce: ratesInForceOf };

/** Whether the source's last rate waits for a decision: fetched after the one in force. */
function waits({ inForce, fromSource }: CurrencyRates): boolean {
  if (fromSource?.state !== 'waiting') return false;
  if (inForce === null) return true;
  const [source, force] = [fromSource.fetchedAt.getTime(), inForce.fetchedAt.getTime()];
  return source === force ? fromSource.id > inForce.id : source > force;
}

function isStale({ inForce, fromSource }: CurrencyRates, now: Date, hours: number): boolean {
  if (fromSource === null || inForce?.source === 'admin') return false;
  return new Date(addHours(fromSource.fetchedAt, hours)).getTime() < now.getTime();
}

function recordOf(row: RateRow): ExchangeRateRecord {
  return {
    rateId: row.id,
    rate: rateText(row.rate),
    source: row.source,
    sourceDate: row.sourceDate === null ? null : calendarDateOf(row.sourceDate),
    fetchedAt: row.fetchedAt.toISOString(),
    decision:
      row.decision === null
        ? null
        : {
            adminId: row.decision.adminId,
            adminName: row.decision.adminName,
            decidedAt: row.decision.at.toISOString(),
            reason: row.decision.reason,
          },
  };
}

function itemOf(rates: CurrencyRates, now: Date, staleHours: number): ExchangeRateItem {
  const { currency, inForce, fromSource, returnTo } = rates;
  return {
    currency,
    inForce: inForce === null ? null : recordOf(inForce),
    fromSource: fromSource === null ? null : recordOf(fromSource),
    returnRate: returnTo === null ? null : rateText(returnTo.rate),
    waiting:
      fromSource !== null && waits(rates)
        ? {
            ...recordOf(fromSource),
            movedPercent: inForce === null ? 0 : movedPercent(inForce.rate, fromSource.rate),
          }
        : null,
    hoursSinceFetched: fromSource === null ? null : wholeHoursSince(fromSource.fetchedAt, now),
    stale: isStale(rates, now, staleHours),
  };
}

/** A `CONFLICT` with its cause as `details.cause`. */
function refused(cause: string): DomainError {
  return new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] });
}

/** An act's stored outcome: the currency as it now is, and the rate it replaced, for the audit entry. */
export interface ExchangeRateActed {
  readonly item: ExchangeRateItem;
  readonly before: { readonly rate: string | null; readonly source: string | null };
}

type Keyed<T> = Promise<{ readonly outcome: T; readonly replayed: boolean }>;

/** The administrators' `exchangeRates` services, each on the kind's transaction. */
export interface ExchangeRatesAdmin {
  list(tx: Transaction): Promise<ExchangeRatesListOutput>;
  accept(
    tx: Transaction,
    adminId: string,
    input: ExchangeRatesDecideInput,
  ): Keyed<ExchangeRateActed>;
  refuse(
    tx: Transaction,
    adminId: string,
    input: ExchangeRatesDecideInput,
  ): Keyed<ExchangeRateActed>;
  setByHand(
    tx: Transaction,
    adminId: string,
    input: ExchangeRatesSetInput,
  ): Keyed<ExchangeRateActed>;
  returnToSource(
    tx: Transaction,
    adminId: string,
    input: ExchangeRatesReturnInput,
  ): Keyed<ExchangeRateActed>;
  /** The admin home's two counts. */
  home(tx: Transaction): Promise<HomeExchangeRates>;
}

export interface ExchangeRatesAdminDependencies {
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'runOn'>;
  readonly settings: SettingsReader;
  readonly log: Pick<Logger, 'info'>;
  /** The database's clock unless a spec sets one. */
  readonly clock?: RatesClock;
}

export function createExchangeRatesAdmin({
  idempotency,
  settings,
  log,
  clock = clockTimestamp,
}: ExchangeRatesAdminDependencies): ExchangeRatesAdmin {
  const staleHours = () => settings.read('exchange_rate_stale_hours', exchangeRateStaleHours);
  const jumpPercent = () => settings.read('exchange_rate_jump_percent', exchangeRateJumpPercent);

  const items = async (tx: Transaction, currencies: readonly Currency[]) => {
    const hours = await staleHours();
    const now = await clock(tx);
    return (await currencyRatesOf(tx, currencies)).map((rates) => itemOf(rates, now, hours));
  };

  /** Runs `decide` on `currency` under the rates' lock, and answers the currency as it then is. */
  const act = async (
    tx: Transaction,
    { adminId, action, currency }: { adminId: string; action: string; currency: Currency },
    reason: string,
    decide: (rates: CurrencyRates, decision: RateDecision) => Promise<void>,
  ): Promise<ExchangeRateActed> => {
    await lockRates(tx);
    const [rates] = await currencyRatesOf(tx, [currency]);
    if (rates === undefined) throw new Error(`No rates answered for ${currency}`);
    await decide(rates, { adminId, at: await clock(tx), reason });
    const [item] = await items(tx, [currency]);
    if (item === undefined) throw new Error(`No rates answered for ${currency}`);
    log.info(
      { adminId, action, currency, rateId: item.inForce?.rateId },
      'An administrator decided an exchange rate',
    );
    return {
      item,
      before: {
        rate: rates.inForce === null ? null : rateText(rates.inForce.rate),
        source: rates.inForce?.source ?? null,
      },
    };
  };

  const refuse = (fields: Record<string, unknown>, cause: string): never => {
    log.info({ ...fields, cause }, 'An exchange rate act was refused');
    throw refused(cause);
  };

  const keyed = <TInput extends { readonly idempotencyKey: string }>(
    tx: Transaction,
    scope: IdempotentProcedure,
    adminId: string,
    { idempotencyKey, ...input }: TInput,
    effect: (on: Transaction) => Promise<ExchangeRateActed>,
  ): Keyed<ExchangeRateActed> =>
    idempotency.runOn<ExchangeRateActed & Record<string, never>>(
      tx,
      { scope, key: idempotencyKey, actorId: adminId, input },
      async (on) => (await effect(on)) as never,
    );

  const decideWaiting = (
    tx: Transaction,
    adminId: string,
    input: ExchangeRatesDecideInput,
    { scope, action, state }: { scope: IdempotentProcedure; action: string; state: RateState },
  ): Keyed<ExchangeRateActed> =>
    keyed(tx, scope, adminId, input, async (on) => {
      const { rateId, reason } = input;
      const currency = await currencyOfRate(on, rateId);
      if (currency === null) throw new DomainError('NOT_FOUND');
      return act(on, { adminId, action, currency }, reason, async (rates, decision) => {
        if (rates.fromSource?.id !== rateId || !waits(rates)) {
          refuse({ adminId, action, currency, rateId }, 'rate_not_waiting');
        }
        await decideRate(on, rateId, state, decision);
      });
    });

  return {
    list: async (tx) => ({ items: await items(tx, SUPPORTED) }),

    accept: (tx, adminId, input) =>
      decideWaiting(tx, adminId, input, {
        scope: 'exchangeRates.accept',
        action: 'accepted',
        state: 'applied',
      }),

    refuse: (tx, adminId, input) =>
      decideWaiting(tx, adminId, input, {
        scope: 'exchangeRates.refuse',
        action: 'refused',
        state: 'refused',
      }),

    setByHand: (tx, adminId, input) =>
      keyed(tx, 'exchangeRates.setByHand', adminId, input, (on) => {
        const { currency, reason } = input;
        let rate: RateRow['rate'];
        try {
          rate = rateOfText(input.rate);
        } catch {
          throw new DomainError('VALIDATION_FAILED', undefined, {
            details: [{ path: 'rate', code: 'not_a_rate' }],
          });
        }
        const fields = { adminId, action: 'set_by_hand', currency };
        return act(on, fields, reason, async ({ inForce }, decision) => {
          if (inForce !== null && input.farConfirmed !== true) {
            const percent = await jumpPercent();
            if (movedPast(inForce.rate, rate, percent)) refuse(fields, 'rate_far');
          }
          await insertRates(on, [
            {
              currency,
              rate,
              source: 'admin',
              state: 'applied',
              sourceDate: null,
              fetchedAt: decision.at,
              decision,
            },
          ]);
        });
      }),

    returnToSource: (tx, adminId, input) =>
      keyed(tx, 'exchangeRates.returnToSource', adminId, input, (on) => {
        const { currency, reason } = input;
        const fields = { adminId, action: 'returned_to_source', currency };
        return act(on, fields, reason, async ({ inForce }, decision) => {
          if (inForce?.source !== 'admin') refuse(fields, 'rate_not_set_by_hand');
          const source = await lastSourceRateNotRefused(on, currency);
          if (source === null) return refuse(fields, 'no_source_rate');
          await retireHandSet(on, currency);
          await decideRate(on, source, 'applied', decision);
        });
      }),

    home: async (tx) => {
      const all = await items(tx, SUPPORTED);
      const stale = all.filter((item) => item.stale);
      return {
        waiting: all.filter((item) => item.waiting !== null).length,
        stale: stale.length,
        ...(stale.length === 0
          ? {}
          : {
              oldestStaleHours: Math.max(...stale.map((item) => item.hoursSinceFetched ?? 0)),
            }),
      };
    },
  };
}

/** The scheduled run (this file's head). */
export interface ExchangeRateFetch {
  run(): Promise<void>;
}

export interface ExchangeRateFetchDependencies {
  readonly transactions: Transactions;
  readonly source: ExchangeRatePort;
  readonly settings: SettingsReader;
  /** The kernel's record of the alerts said (`jobRunsOver`). */
  readonly runs: JobRuns;
  /** How long an alert said is remembered, in hours: past it a rate still stale is said again. */
  readonly alertKeptHours: number;
  readonly log: Pick<Logger, 'info' | 'warn' | 'error'>;
  readonly report: (error: Error) => void;
  /** The database's clock unless a spec sets one. */
  readonly clock?: RatesClock;
}

export function createExchangeRateFetch({
  transactions,
  source,
  settings,
  runs,
  alertKeptHours,
  log,
  report,
  clock = clockTimestamp,
}: ExchangeRateFetchDependencies): ExchangeRateFetch {
  const read = async (tx: Transaction): Promise<readonly [Date, readonly CurrencyRates[]]> => [
    await clock(tx),
    await currencyRatesOf(tx, SUPPORTED),
  ];

  const fetchedOn = (now: Date, rates: readonly CurrencyRates[]): boolean =>
    rates.some(
      ({ fromSource }) =>
        fromSource !== null && calendarDateOf(fromSource.fetchedAt) === calendarDateOf(now),
    );

  const ask = async (): Promise<SourceRates | null> => {
    try {
      return await source.latest(SUPPORTED);
    } catch (error: unknown) {
      if (!(error instanceof ExchangeRateSourceError)) throw error;
      log.warn(
        { cause: error.failure },
        'The exchange rates’ source did not answer; the last stand',
      );
      return null;
    }
  };

  const stateOf = (inForce: RateRow | null, rate: RateRow['rate'], percent: number): RateState => {
    if (inForce === null) return 'applied';
    if (inForce.source === 'admin') return 'recorded';
    return movedPast(inForce.rate, rate, percent) ? 'waiting' : 'applied';
  };

  const store = async (answer: SourceRates): Promise<void> => {
    const stored = await transactions.run(async (tx) => {
      await lockRates(tx);
      const [now, rates] = await read(tx);
      if (fetchedOn(now, rates)) return null;
      const percent = await settings.read('exchange_rate_jump_percent', exchangeRateJumpPercent);
      const inForce = new Map(rates.map((found) => [found.currency, found.inForce]));
      const rows = answer.rates.map(({ currency, rate, date }) => ({
        currency,
        rate,
        source: 'provider' as const,
        state: stateOf(inForce.get(currency) ?? null, rate, percent),
        sourceDate: new Date(date),
        fetchedAt: now,
        decision: null,
      }));
      await insertRates(tx, rows);
      return rows;
    });
    if (stored === null) return;
    const inState = (state: RateState) =>
      stored.filter((row) => row.state === state).map(({ currency }) => currency);
    log.info(
      {
        applied: inState('applied'),
        waiting: inState('waiting'),
        recorded: inState('recorded'),
      },
      'The day’s exchange rates were stored',
    );
    const given = new Set<Currency>(stored.map(({ currency }) => currency));
    const missing = SUPPORTED.filter((currency) => !given.has(currency));
    if (missing.length > 0) {
      log.warn(
        { missing, refused: answer.refused },
        'The exchange rates’ source gave no usable rate of some currencies; their last stand',
      );
    }
  };

  const sayStale = async (): Promise<void> => {
    const hours = await settings.read('exchange_rate_stale_hours', exchangeRateStaleHours);
    const [now, rates] = await transactions.run(read);
    const unsaid: { currency: Currency; rateId: string }[] = [];
    for (const found of rates) {
      if (found.fromSource === null || !isStale(found, now, hours)) continue;
      const { currency, fromSource } = found;
      const said = await runs.lastKey(`${STALE_SCOPE}:${currency}`, now);
      if (said !== fromSource.id) unsaid.push({ currency, rateId: fromSource.id });
    }
    if (unsaid.length === 0) return;
    const currencies = unsaid.map(({ currency }) => currency);
    log.error({ currencies, hours }, 'Exchange rates are stale');
    report(new Error(`Exchange rates are stale: ${currencies.join(', ')}`));
    for (const { currency, rateId } of unsaid) {
      await runs.record({
        scope: `${STALE_SCOPE}:${currency}`,
        key: rateId,
        expiresAt: new Date(addHours(now, alertKeptHours)),
      });
    }
  };

  return {
    run: async () => {
      const [now, rates] = await transactions.run(read);
      if (!fetchedOn(now, rates)) {
        const answer = await ask();
        if (answer !== null) await store(answer);
      }
      await sayStale();
    },
  };
}
