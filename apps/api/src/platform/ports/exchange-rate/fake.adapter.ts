// 006:T055: the exchange rates' stand-in. It answers the rates it holds for today, with no network;
// a spec sets its answer, or fails it (`failNext`). EGP, SAR and KWD are ADR 0031 D2's.
import { type Currency, rateOfText } from '@ijazah/money';
import { calendarDateOf } from '@ijazah/time';

import { StandIn } from '../stand-in.js';
import type { ExchangeRatePort, SourceRates } from './exchange-rate.port.js';

const RATES: Readonly<Record<Currency, string>> = {
  EGP: '50',
  SAR: '3.75',
  AED: '3.6725',
  QAR: '3.64',
  TRY: '42',
  MAD: '9.2',
  DZD: '130',
  SDG: '600',
  ILS: '3.3',
  KWD: '0.307',
  BHD: '0.376',
  OMR: '0.3845',
  JOD: '0.709',
  LYD: '5.45',
  TND: '2.9',
  IQD: '1310',
  LBP: '89500',
  SYP: '11000',
  YER: '239',
  IRR: '1200000',
};

export class FakeExchangeRateAdapter extends StandIn<ExchangeRatePort> implements ExchangeRatePort {
  #answer: SourceRates | undefined;

  latest(currencies: readonly Currency[]): Promise<SourceRates> {
    const failure = this.attempt('latest', [currencies]);
    if (failure !== undefined) return Promise.reject(failure);
    if (this.#answer !== undefined) return Promise.resolve(this.#answer);
    const date = calendarDateOf(new Date());
    return Promise.resolve({
      rates: currencies.map((currency) => ({ currency, rate: rateOfText(RATES[currency]), date })),
      refused: [],
    });
  }

  /** What every later call answers. */
  answerWith(answer: SourceRates): void {
    this.#answer = answer;
  }
}
