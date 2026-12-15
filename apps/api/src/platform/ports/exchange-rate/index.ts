// 006:T055: the exchange rates port's entry. `EXCHANGE_RATE_PROVIDER` in the loaded configuration
// picks the adapter (FR-056): `fake`, the stand-in, everywhere but a hosted server, which refuses it.
import type { Config } from '../../config/config.module.js';
import type { ExchangeRatePort } from './exchange-rate.port.js';
import { FakeExchangeRateAdapter } from './fake.adapter.js';
import { FrankfurterAdapter } from './frankfurter.adapter.js';

export type ExchangeRateConfig = Pick<Config, 'EXCHANGE_RATE_PROVIDER'>;

export function createExchangeRatePort(config: ExchangeRateConfig): ExchangeRatePort {
  switch (config.EXCHANGE_RATE_PROVIDER) {
    case 'fake':
      return new FakeExchangeRateAdapter();
    case 'frankfurter':
      return new FrankfurterAdapter();
  }
}
