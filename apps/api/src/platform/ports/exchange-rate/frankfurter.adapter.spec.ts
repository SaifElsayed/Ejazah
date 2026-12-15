// 006:T055 (FR-809; SRS DEC-149; ADR 0031 D8): Frankfurter behind the exchange rates port, over a
// stand-in for `fetch`: no case calls the service. The answers below are written from the API's
// documented shape, not recorded from it.
import { describe, expect, it } from 'vitest';
import { rateText } from '@ijazah/money';

import { ExchangeRateSourceError } from './exchange-rate.port.js';
import { FrankfurterAdapter } from './frankfurter.adapter.js';

const DAY = '2026-12-15';

function entry(quote: string, rate: string, { base = 'USD', date = DAY } = {}): string {
  return `{"date":"${date}","base":"${base}","quote":"${quote}","rate":${rate}}`;
}

function answering(body: string, init: ResponseInit = { status: 200 }) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const adapter = new FrankfurterAdapter({
    fetch: async (input, requestInit) => {
      calls.push({ url: String(input), init: requestInit });
      return new Response(body, init);
    },
  });
  return { adapter, calls };
}

const read = async (body: string) => {
  const { rates, refused } = await answering(body).adapter.latest(['EGP', 'SAR', 'KWD']);
  return {
    rates: rates.map(({ currency, rate, date }) => [currency, rateText(rate), date]),
    refused,
  };
};

async function failureOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    if (error instanceof ExchangeRateSourceError) return error.failure;
    throw error;
  }
  throw new Error('expected a failure');
}

describe('Frankfurter’s rates (006:T055)', () => {
  it('asks by the dollar alone: no identifier, no body, no name of the platform', async () => {
    const { adapter, calls } = answering('[]');
    await adapter.latest(['EGP']);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://api.frankfurter.dev/v2/rates?base=usd');
    expect(calls[0]?.init?.headers).toEqual({ accept: 'application/json' });
    expect(calls[0]?.init?.body).toBeUndefined();
  });

  it('reads each currency asked for, with its day', async () => {
    const body = `[${entry('EGP', '50.12')},${entry('SAR', '3.75')},${entry('KWD', '0.307')}]`;
    expect(await read(body)).toEqual({
      rates: [
        ['EGP', '50.12', DAY],
        ['SAR', '3.75', DAY],
        ['KWD', '0.307', DAY],
      ],
      refused: [],
    });
  });

  it('takes the rate from the text of the answer: digits a float would lose are kept', async () => {
    // As a float the number below prints 90071992.54740992.
    expect((await read(`[${entry('EGP', '90071992.54740991')}]`)).rates).toEqual([
      ['EGP', '90071992.54740991', DAY],
    ]);
  });

  it('passes over a currency nobody asked for and one it does not know', async () => {
    expect(
      await read(`[${entry('EUR', '0.9')},${entry('TRY', '42')},${entry('SAR', '3.75')}]`),
    ).toEqual({ rates: [['SAR', '3.75', DAY]], refused: [] });
  });

  it.each([
    ['zero', entry('EGP', '0')],
    ['signed', entry('EGP', '-50')],
    ['in exponent form', entry('EGP', '5e1')],
    ['a string', entry('EGP', '"50"')],
    ['null', entry('EGP', 'null')],
    ['of another base', entry('EGP', '50', { base: 'EUR' })],
    ['without a calendar date', entry('EGP', '50', { date: 'today' })],
    ['named twice', `${entry('EGP', '50')},${entry('EGP', '51')}`],
  ])('refuses a rate %s on its own, and the others stand', async (_name, egp) => {
    expect(await read(`[${egp},${entry('SAR', '3.75')}]`)).toEqual({
      rates: [['SAR', '3.75', DAY]],
      refused: ['EGP'],
    });
  });

  it.each([
    ['not JSON', '<html>'],
    ['an object', '{"rates":{"EGP":50}}'],
    ['a list of something else', '[1,2]'],
  ])('fails `unreadable` on an answer that is %s', async (_name, body) => {
    expect(await failureOf(answering(body).adapter.latest(['EGP']))).toBe('unreadable');
  });

  it('fails with the status alone on a refusal, never the answer', async () => {
    const work = answering('secret words', { status: 503 }).adapter.latest(['EGP']);
    const error: unknown = await work.catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(ExchangeRateSourceError);
    expect((error as ExchangeRateSourceError).failure).toBe(503);
    expect(String(error)).not.toContain('secret');
  });

  it('fails `unreachable` when the request fails, and `timeout` when it outlasts the limit', async () => {
    const down = new FrankfurterAdapter({ fetch: () => Promise.reject(new TypeError('no route')) });
    expect(await failureOf(down.latest(['EGP']))).toBe('unreachable');
    const slow = new FrankfurterAdapter({
      timeoutMs: 5,
      fetch: (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error));
        }),
    });
    expect(await failureOf(slow.latest(['EGP']))).toBe('timeout');
  });
});
