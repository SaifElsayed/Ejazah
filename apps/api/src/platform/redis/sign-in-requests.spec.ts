// 002:T285 (SRS DEC-190; FR-135 as amended): the store a sign-in waits in. What it asks of Redis, over
// a scripted client; the rules it keeps, over the in-memory stand-in identity's specs use. The same
// rules run over a real Redis in `tests/db-integrity/sign-in-requests.spec.ts`.
import { describe, expect, it, vi } from 'vitest';

import { MemorySignInRequests, signInRequestRules } from './__fixtures__/sign-in-requests.js';
import {
  RedisSignInRequests,
  REQUEST_SLACK_MS,
  type SignInRequestCommands,
} from './sign-in-requests.js';

const USER = '0199d0a0-0000-7000-8000-0000000285a1';
const REQUEST = '0199d0a0-0000-7000-8000-0000000285b1';
const ONE = '0199d0a0-0000-7000-8000-0000000285c1';
const TWO = '0199d0a0-0000-7000-8000-0000000285c2';
const THREE = '0199d0a0-0000-7000-8000-0000000285c3';
const HASH = 'a'.repeat(64);
const ENDS = 1_800_000_060_000;
const ASK = {
  requestId: REQUEST,
  userId: USER,
  attemptHash: HASH,
  sessionIds: [ONE, TWO],
  liveIds: [ONE, TWO, THREE],
  endsAt: ENDS,
};

function scripted(answers: Partial<Record<'eval' | 'get' | 'hgetall', unknown>>) {
  const commands = {
    eval: vi.fn(async (..._sent: unknown[]) => answers.eval),
    get: vi.fn(async () => answers.get ?? null),
    hgetall: vi.fn(async () => answers.hgetall ?? {}),
    disconnect: vi.fn(),
  };
  return {
    commands,
    requests: new RedisSignInRequests(commands as unknown as SignInRequestCommands),
  };
}

describe('RedisSignInRequests over a scripted client', () => {
  it('puts a request up under the account, and the way to it under the key’s hash, past its end by the stay', async () => {
    const { commands, requests } = scripted({ eval: 0 });
    expect(await requests.ask(ASK)).toEqual({ replaced: false });
    const [, keys, ...sent] = commands.eval.mock.calls[0] ?? [];
    expect(keys).toBe(2);
    expect(sent).toEqual([
      `ijazah:sign-in-request:of:${USER}`,
      `ijazah:sign-in-request:attempt:${HASH}`,
      REQUEST,
      USER,
      HASH,
      `${ONE},${TWO}`,
      `${ONE},${TWO},${THREE}`,
      ENDS,
      ENDS + REQUEST_SLACK_MS,
    ]);
  });

  it('refuses an ask with nobody to ask, or with no instant for its end, sending nothing', async () => {
    const { commands, requests } = scripted({ eval: 0 });
    await expect(requests.ask({ ...ASK, sessionIds: [] })).rejects.toThrow(RangeError);
    await expect(requests.ask({ ...ASK, endsAt: Number.NaN })).rejects.toThrow(RangeError);
    expect(commands.eval).not.toHaveBeenCalled();
  });

  it('reads nothing where the account holds no request, or a broken one', async () => {
    expect(await scripted({}).requests.ofUser(USER)).toBeNull();
    const broken = scripted({ hgetall: { requestId: REQUEST, status: 'waiting' } });
    expect(await broken.requests.ofUser(USER)).toBeNull();
    expect(await scripted({}).requests.ofAttempt(HASH)).toBeNull();
  });

  it('closes its client', () => {
    const { commands, requests } = scripted({});
    requests.close();
    expect(commands.disconnect).toHaveBeenCalledTimes(1);
  });

  it('stays one minute past its end (R-MONEY-12: a fixed number, not a setting)', () => {
    expect(REQUEST_SLACK_MS).toBe(60_000);
  });
});

describe('the store’s rules, in memory', () => {
  signInRequestRules(async () => {
    let now = 1_800_000_000_000;
    return {
      requests: new MemorySignInRequests(() => now),
      now: () => now,
      past: async (instant) => {
        now = Math.max(now, instant);
      },
    };
  });
});
