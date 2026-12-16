// 006:T064 (SRS DEC-147; FR-805; ADR 0031 D3): the Play country on a stand-in of the native ask. The
// reads (opening, return to the front, the tap to book), the passing failures asked again, what a
// request carries, and that nothing is stored or logged.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { PRICING_COUNTRY_REFUSALS } from '@ijazah/contracts';
import { AppState, type AppStateStatus } from 'react-native';

import {
  BOOKING_WAIT_MS,
  createPlayCountry,
  PAUSES_MS,
  type PlayAnswer,
  PRICE_WAIT_MS,
} from './play-country';

const mockStore = { setItemAsync: jest.fn(), setItem: jest.fn() };
jest.mock('expo-secure-store', () => mockStore);

const of = (country: string): PlayAnswer => ({ status: 'country', country });
const failed: PlayAnswer = { status: 'failed' };
const unavailable: PlayAnswer = { status: 'unavailable' };
const noPlay: PlayAnswer = { status: 'no_play' };
/** Longer than every pause between the asks together. */
const PAUSES = PAUSES_MS[0] + PAUSES_MS[1];

let come: (status: AppStateStatus) => void;

beforeEach(() => {
  jest.useFakeTimers();
  jest.mocked(AppState.addEventListener).mockClear();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    come = listener as typeof come;
    return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** A country over Play's answers in turn, the last one repeated; an Error is a rejected ask. */
function over(...answers: (PlayAnswer | Error | Promise<PlayAnswer>)[]) {
  let turn = 0;
  const ask = jest.fn(async () => {
    const answer = answers[Math.min(turn, answers.length - 1)] as PlayAnswer;
    turn += 1;
    if (answer instanceof Error) throw answer;
    return answer;
  });
  const country = createPlayCountry(ask);
  const header = () => country.stamp(new Headers({ accept: 'x' })).get('x-pricing-country');
  return { country, ask, header };
}

const pass = (ms = 0) => jest.advanceTimersByTimeAsync(ms);

describe('the read at the opening', () => {
  it('sends the country Play answered, beside the headers already there', async () => {
    const { country, header } = over(of('SA'));
    expect(header()).toBeNull();
    country.follow();
    await country.settled();
    expect(header()).toBe('SA;play');
    expect(country.stamp(new Headers({ accept: 'x' })).get('accept')).toBe('x');
  });

  it.each([
    ['absent', noPlay],
    ['there and refusing', unavailable],
  ])('sends none where Play is %s, and asks once', async (_where, answer) => {
    const { country, ask, header } = over(answer);
    country.follow();
    await pass(PAUSES);
    expect(header()).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('waits for Play two seconds at most, and keeps an answer that comes later', async () => {
    let answer: (value: PlayAnswer) => void = () => undefined;
    const slow = new Promise<PlayAnswer>((resolve) => (answer = resolve));
    const { country, header } = over(slow);
    country.follow();
    let settled = false;
    void country.settled().then(() => (settled = true));
    await pass(PRICE_WAIT_MS - 1);
    expect(settled).toBe(false);
    await pass(1);
    expect(settled).toBe(true);
    expect(header()).toBeNull();
    const changed = jest.fn();
    country.subscribe(changed);
    answer(of('KW'));
    await pass();
    expect(header()).toBe('KW;play');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('follows once, however many clients are created', async () => {
    const { country, ask } = over(of('SA'));
    country.follow();
    await country.settled();
    country.follow();
    await pass();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(AppState.addEventListener).toHaveBeenCalledTimes(1);
  });
});

describe('a passing failure', () => {
  it('is asked again, and the country it then answers is sent', async () => {
    const { country, ask, header } = over(failed, new Error('service lost'), of('SA'));
    country.follow();
    await pass(PAUSES);
    expect(ask).toHaveBeenCalledTimes(3);
    expect(header()).toBe('SA;play');
  });

  it('is asked three times at most', async () => {
    const { country, ask, header } = over(failed);
    country.follow();
    await pass(PAUSES * 10);
    expect(ask).toHaveBeenCalledTimes(3);
    expect(header()).toBeNull();
  });

  it.each([['sa'], ['SAU'], ['']])('reads «%s» as no country', async (code) => {
    const { country, header } = over(of(code));
    country.follow();
    await pass(PAUSES);
    expect(header()).toBeNull();
  });
});

describe('the return to the front', () => {
  it('reads again, and sends the country changed while the app was behind', async () => {
    const { country, ask, header } = over(of('SA'), of('EG'));
    country.follow();
    await country.settled();
    const changed = jest.fn();
    country.subscribe(changed);
    come('background');
    await pass();
    expect(ask).toHaveBeenCalledTimes(1);
    come('active');
    await country.settled();
    expect(header()).toBe('EG;play');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['fails', failed],
    ['is refused', unavailable],
    ['finds no Play', noPlay],
  ])('keeps the country known when the new read %s', async (_how, answer) => {
    const { country, header } = over(of('SA'), answer);
    country.follow();
    await country.settled();
    come('active');
    await pass(PAUSES);
    expect(header()).toBe('SA;play');
  });
});

describe('the tap to book', () => {
  it('asks once more when there is no country, and says one was found', async () => {
    const { country, ask, header } = over(unavailable, of('SA'));
    country.follow();
    await pass();
    await expect(country.askBeforeBooking()).resolves.toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(header()).toBe('SA;play');
  });

  it('asks nothing with a country, Play’s or the trial’s', async () => {
    const { country, ask } = over(of('SA'));
    country.follow();
    await country.settled();
    await expect(country.askBeforeBooking()).resolves.toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
    const byHand = over(noPlay);
    byHand.country.chooseTrialCountry('KW');
    await expect(byHand.country.askBeforeBooking()).resolves.toBe(false);
    expect(byHand.ask).not.toHaveBeenCalled();
  });

  it('waits for a Play that does not answer five seconds at most', async () => {
    const { country } = over(new Promise<PlayAnswer>(() => undefined));
    let found: boolean | undefined;
    void country.askBeforeBooking().then((answer) => (found = answer));
    await pass(BOOKING_WAIT_MS - 1);
    expect(found).toBeUndefined();
    await pass(1);
    expect(found).toBe(false);
  });
});

describe('the line for a refusal', () => {
  it.each([
    ['install, where Play is not on the phone', noPlay, 'pricing.installFromPlay'],
    ['sign in to the store, where Play refused', unavailable, 'pricing.signInToPlay'],
    ['try again, where Play did not answer', failed, 'pricing.tryAgain'],
    ['try again, where Play answered since', of('SA'), 'pricing.tryAgain'],
  ])('of an unknown country says %s', async (_what, answer, key) => {
    const { country } = over(answer);
    country.follow();
    await pass(PAUSES);
    expect(country.refusalKey('country_unknown')).toBe(key);
  });

  it('of any other cause says the payment is not available in the country', async () => {
    const { country } = over(noPlay);
    country.follow();
    await pass();
    const others = PRICING_COUNTRY_REFUSALS.filter((cause) => cause !== 'country_unknown');
    expect(others.map((cause) => country.refusalKey(cause))).toEqual(
      others.map(() => 'pricing.unavailable'),
    );
  });
});

describe('who is told of a country', () => {
  it('is told nothing when Play answered before any price was asked for', async () => {
    const { country } = over(of('SA'));
    const changed = jest.fn();
    country.subscribe(changed);
    country.follow();
    await country.settled();
    expect(changed).not.toHaveBeenCalled();
  });
});

describe('the trial’s country', () => {
  it('is sent as a test in place of Play’s, and Play’s again without it', async () => {
    const { country, header } = over(of('SA'));
    country.follow();
    await country.settled();
    const changed = jest.fn();
    const stop = country.subscribe(changed);
    country.chooseTrialCountry('KW');
    expect(header()).toBe('KW;test');
    country.chooseTrialCountry('KW');
    expect(changed).toHaveBeenCalledTimes(1);
    country.chooseTrialCountry(null);
    expect(header()).toBe('SA;play');
    stop();
    country.chooseTrialCountry('QA');
    expect(changed).toHaveBeenCalledTimes(2);
  });
});

it('stores nothing and logs nothing, the country and Play’s failures among them', async () => {
  const said = (['log', 'info', 'warn', 'error'] as const).map((level) =>
    jest.spyOn(console, level).mockImplementation(() => undefined),
  );
  const { country, header } = over(new Error('SA refused'), of('SA'));
  country.follow();
  await pass(PAUSES);
  country.chooseTrialCountry('KW');
  expect(header()).toBe('KW;test');
  for (const spy of [...said, mockStore.setItem, mockStore.setItemAsync])
    expect(spy).not.toHaveBeenCalled();
});

describe('the app’s own, over the native module', () => {
  /** lib/play-country.ts afresh, as a build with `native` loads it. */
  function build(native: { ask: () => Promise<PlayAnswer> } | null) {
    const asked = jest.fn((_name: string) => native);
    let loaded: typeof import('./play-country') | undefined;
    jest.isolateModules(() => {
      jest.doMock('expo', () => ({ requireOptionalNativeModule: asked }));
      loaded = require('./play-country');
    });
    jest.dontMock('expo');
    if (loaded === undefined) throw new Error('not loaded');
    return { asked, ...loaded };
  }

  it('asks the module of modules/play-country', async () => {
    const { asked, playCountry } = build({ ask: async () => of('SA') });
    expect(asked).toHaveBeenCalledWith('PlayCountry');
    playCountry.follow();
    await playCountry.settled();
    expect(playCountry.stamp(new Headers()).get('x-pricing-country')).toBe('SA;play');
  });

  it('without the module has no country, and says to install from Google Play', async () => {
    const { playCountry, pricingRefusalKey } = build(null);
    playCountry.follow();
    await pass();
    expect(playCountry.stamp(new Headers()).has('x-pricing-country')).toBe(false);
    expect(pricingRefusalKey('country_unknown')).toBe('pricing.installFromPlay');
  });
});
