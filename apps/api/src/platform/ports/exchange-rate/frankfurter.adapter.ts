// 006:T055 (FR-809; SRS DEC-149; ADR 0031 D8): Frankfurter's daily reference rates behind the port,
// selected by `EXCHANGE_RATE_PROVIDER=frankfurter`. It asks for no key.
//
// THE REQUEST names the dollar and nothing else (the ADR’s own URL): no identifier, no body,
// no name of the platform.
//
// THE ANSWER is read strictly, as the second version of the API gives it: an array of
// `{ date, base, quote, rate }`, one per currency. A rate is taken from the response's own text
// (`JSON.parse`'s source of the number), never from the float the parser makes of it (R-MONEY-1). An
// answer that is no such array is `unreadable`. An entry of another base, with no calendar date, with
// a rate that is zero, signed, in exponent form or not a number, or of a currency named twice, is
// refused on its own, and the others stand. A currency nobody asked for is passed over.
//
// The request runs under `EXCHANGE_RATE_REQUEST_TIMEOUT_MS`. A failure carries a status or a word,
// never the source's answer.
import { type Currency, isCurrency, type RateE8, rateOfText } from '@ijazah/money';
import { z } from 'zod';

import {
  type ExchangeRatePort,
  ExchangeRateSourceError,
  type SourceRate,
  type SourceRates,
} from './exchange-rate.port.js';

const RATES_URL = 'https://api.frankfurter.dev/v2/rates';
const BASE = 'USD';

/**
 * How long the request waits before it is aborted: a transport number of the kernel, not a setting
 * (R-MONEY-12's exception), as the push port's is.
 */
export const EXCHANGE_RATE_REQUEST_TIMEOUT_MS = 10_000;

/** A number as the response spelled it. */
interface Spelled {
  readonly spelled: string;
}

const answerSchema = z.array(z.object({ quote: z.string() }).loose());
const entrySchema = z.object({
  base: z
    .string()
    .transform((value) => value.toUpperCase())
    .pipe(z.literal(BASE)),
  date: z.iso.date(),
  rate: z.object({ spelled: z.string() }),
});

/** `JSON.parse` with each number under `rate` kept as its text. */
function parseKeepingRates(text: string): unknown {
  const keep = (key: string, value: unknown, context: { readonly source?: string }): unknown =>
    key === 'rate' && typeof value === 'number' && context.source !== undefined
      ? ({ spelled: context.source } satisfies Spelled)
      : value;
  return JSON.parse(text, keep as (key: string, value: unknown) => unknown) as unknown;
}

function rateOrNull(text: string): RateE8 | null {
  try {
    return rateOfText(text);
  } catch {
    return null;
  }
}

/** The answer's rates of `currencies`; throws `unreadable` (the head). */
export function readFrankfurterRates(text: string, currencies: readonly Currency[]): SourceRates {
  let body: unknown;
  try {
    body = parseKeepingRates(text);
  } catch {
    throw new ExchangeRateSourceError('unreadable');
  }
  const answer = answerSchema.safeParse(body);
  if (!answer.success) throw new ExchangeRateSourceError('unreadable');

  const rates = new Map<Currency, SourceRate>();
  const refused = new Set<Currency>();
  const seen = new Set<Currency>();
  for (const entry of answer.data) {
    const currency = entry.quote.toUpperCase();
    if (!isCurrency(currency) || !currencies.includes(currency)) continue;
    const parsed = entrySchema.safeParse(entry);
    const rate = parsed.success ? rateOrNull(parsed.data.rate.spelled) : null;
    if (!parsed.success || rate === null || seen.has(currency)) refused.add(currency);
    else rates.set(currency, { currency, rate, date: parsed.data.date });
    seen.add(currency);
  }
  return {
    rates: [...rates.values()].filter(({ currency }) => !refused.has(currency)),
    refused: [...refused],
  };
}

export class FrankfurterAdapter implements ExchangeRatePort {
  readonly #fetch: typeof fetch;
  readonly #timeoutMs: number;

  constructor(options: { readonly fetch?: typeof fetch; readonly timeoutMs?: number } = {}) {
    // Called as a plain function, never as a method of this adapter.
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init));
    this.#timeoutMs = options.timeoutMs ?? EXCHANGE_RATE_REQUEST_TIMEOUT_MS;
  }

  async latest(currencies: readonly Currency[]): Promise<SourceRates> {
    return readFrankfurterRates(await this.#text(), currencies);
  }

  async #text(): Promise<string> {
    try {
      const response = await this.#fetch(`${RATES_URL}?base=${BASE.toLowerCase()}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new ExchangeRateSourceError(response.status);
      }
      return await response.text();
    } catch (error: unknown) {
      if (error instanceof ExchangeRateSourceError) throw error;
      const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
      throw new ExchangeRateSourceError(timedOut ? 'timeout' : 'unreachable');
    }
  }
}
