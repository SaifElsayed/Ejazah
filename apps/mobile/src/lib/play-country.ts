// 006:T064 (SRS DEC-147; FR-805; ADR 0031 D3): the Google Play country on the phone, by the local
// module `modules/play-country`, and the header it travels in. Kept in this process's memory only:
// never stored, never in a log, an error or a crash report.
//
// THE READS. One at the app's opening and one at each return to the front (`follow`), and one more at
// the tap to book while there is no country (`askBeforeBooking`). A read asks Play at most three times,
// and again only after a passing failure (`failed`). A country already known stays until a read answers
// another. Requests that show or take a price wait for the read under way, at most two seconds from its
// start (`settled`); the rest of the app never waits, and an answer that comes later is still kept.
//
// NO COUNTRY. The app says why it has none by the last read: Google Play is not on the phone, it is
// there and refuses (signed out of the store), or it did not answer. The server decides what can be paid (an administrator's own country for the
// user wins over this one), so the request to book is sent either way and `pricingRefusalKey` words the
// refusal.
//
// THE TRIAL'S COUNTRY. A country chosen by hand in the account (`useTrialCountry`), sent as `test`,
// which a server in `live` payment mode reads as none.
import { PRICING_COUNTRY_HEADER, type PricingCountryRefusal } from '@ijazah/contracts';
import { requireOptionalNativeModule } from 'expo';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import type { MessageKey } from '../i18n';

/** What one ask of the native module answers (PlayCountryModule.kt says when). */
export interface PlayAnswer {
  readonly status: 'country' | 'no_play' | 'unavailable' | 'failed';
  readonly country?: string;
}

/** How long a request that shows a price waits for the read under way, from the read's start. */
export const PRICE_WAIT_MS = 2_000;
/** How long the tap to book waits for Play. */
export const BOOKING_WAIT_MS = 5_000;
/** The pause before the second ask and the third. */
export const PAUSES_MS = [300, 700] as const;

const COUNTRY = /^[A-Z]{2}$/;

const native = requireOptionalNativeModule<{ ask(): Promise<PlayAnswer> }>('PlayCountry');

/** The country of this process, its reads and who is told of a change. */
export function createPlayCountry(ask: () => Promise<PlayAnswer>) {
  let known: string | null = null;
  let trial: string | null = null;
  let last: PlayAnswer['status'] = 'failed';
  /** Prices were asked for with no country, so a country found later changes them. */
  let pricedWithout = false;
  let following = false;
  let reading: { readonly done: Promise<void>; readonly forPrices: Promise<void> } | null = null;
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((listener) => listener());

  async function readPlay(): Promise<void> {
    let answer = await askOnce(ask);
    for (const pause of PAUSES_MS) {
      if (answer.status !== 'failed') break;
      await new Promise<void>((resolve) => setTimeout(resolve, pause));
      answer = await askOnce(ask);
    }
    last = answer.status;
    if (answer.country === undefined || answer.country === known) return;
    const changed = known !== null || pricedWithout;
    known = answer.country;
    if (changed) tell();
  }

  /** The read under way, or a new one. */
  function read() {
    if (reading !== null) return reading;
    const done = readPlay().finally(() => {
      reading = null;
    });
    reading = { done, forPrices: within(done, PRICE_WAIT_MS) };
    return reading;
  }

  const country = {
    /** Reads Play now and at each return to the front; once per process. */
    follow(): void {
      if (following) return;
      following = true;
      void read();
      AppState.addEventListener('change', (status) => {
        if (status === 'active') void read();
      });
    },
    /** Settles with the read under way, or two seconds after its start; at once with none. */
    async settled(): Promise<void> {
      await reading?.forPrices;
      if (known === null && trial === null) pricedWithout = true;
    },
    /** `headers` with the country, or without the header when there is none. */
    stamp(headers: Headers): Headers {
      const stamped = new Headers(headers);
      if (trial !== null) stamped.set(PRICING_COUNTRY_HEADER, `${trial};test`);
      else if (known !== null) stamped.set(PRICING_COUNTRY_HEADER, `${known};play`);
      return stamped;
    },
    /**
     * At the tap to book, before the hold is sent: asks Play once more when there is no country.
     * True when that found one, so the prices on the screen are to be read again.
     */
    async askBeforeBooking(): Promise<boolean> {
      if (trial !== null || known !== null) return false;
      await within(read().done, BOOKING_WAIT_MS);
      return known !== null;
    },
    /** The line for a refusal's cause, or the cause a price came with. */
    refusalKey(cause: PricingCountryRefusal): MessageKey {
      if (cause !== 'country_unknown') return 'pricing.unavailable';
      if (known !== null) return 'pricing.tryAgain';
      if (last === 'no_play') return 'pricing.installFromPlay';
      return last === 'unavailable' ? 'pricing.signInToPlay' : 'pricing.tryAgain';
    },
    trialCountry: (): string | null => trial,
    /** Chooses the trial's country by hand; null goes back to Play's. */
    chooseTrialCountry(code: string | null): void {
      if (code === trial) return;
      trial = code;
      tell();
    },
    /** Calls `listener` when prices already asked for are another country's. Returns how to stop. */
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return country;
}

export type PlayCountry = ReturnType<typeof createPlayCountry>;

/** One ask, its answer checked: a country that is not two capital letters is no answer. */
async function askOnce(ask: () => Promise<PlayAnswer>): Promise<PlayAnswer> {
  try {
    const { status, country } = await ask();
    if (status !== 'country') return { status };
    return country !== undefined && COUNTRY.test(country)
      ? { status, country }
      : { status: 'unavailable' };
  } catch {
    // Its cause is the platform's; nothing of it is kept or logged.
    return { status: 'failed' };
  }
}

/** Settles with `work`, or after `limitMs` if that comes first. */
function within(work: Promise<void>, limitMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, limitMs);
    void work.then(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** The app's own. A build without the module (iOS, an older build) has no Google Play to ask. */
export const playCountry: PlayCountry = createPlayCountry(() =>
  native === null ? Promise.resolve({ status: 'no_play' }) : native.ask(),
);

/** The line for why nothing can be paid, in this app's words. */
export const pricingRefusalKey = (cause: PricingCountryRefusal): MessageKey =>
  playCountry.refusalKey(cause);

/** The trial's country chosen by hand, or null. */
export function useTrialCountry(): string | null {
  return useSyncExternalStore(playCountry.subscribe, playCountry.trialCountry);
}
