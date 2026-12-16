// 006:T055 (SRS DEC-149, FR-PRICE-7; FR-809; ADR 0031 D8): where the daily exchange rates come from.
// The question names currencies and nothing else: no user, no count, not the platform.
import type { Currency, RateE8 } from '@ijazah/money';

/** One currency's reference rate for one dollar, and the day the source gives it for. */
export interface SourceRate {
  readonly currency: Currency;
  readonly rate: RateE8;
  /** A calendar date, `YYYY-MM-DD`. */
  readonly date: string;
}

export interface SourceRates {
  readonly rates: readonly SourceRate[];
  /** The currencies the answer holds in a form that is not a rate: zero, malformed or said twice. */
  readonly refused: readonly Currency[];
}

export interface ExchangeRatePort {
  /**
   * The source's latest rates of `currencies`. One it does not list is in neither list. Throws
   * `ExchangeRateSourceError` when the source gives no readable answer.
   */
  latest(currencies: readonly Currency[]): Promise<SourceRates>;
}

/** What kept the source from answering: its HTTP status, or what came in place of one. */
export type ExchangeRateFailure = number | 'timeout' | 'unreachable' | 'unreadable';

export class ExchangeRateSourceError extends Error {
  constructor(readonly failure: ExchangeRateFailure) {
    super(`The exchange rates' source gave no rates (${String(failure)}).`);
    this.name = 'ExchangeRateSourceError';
  }
}
