// 002:T285 (SRS DEC-190; FR-135 as amended): the store's rules
// (`platform/redis/__fixtures__/sign-in-requests.ts`) over a real Redis: its scripts, their atomicity
// and what lapses by itself. Every key is under ids of this run's own and lapses within minutes.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { setTimeout as after } from 'node:timers/promises';

import { afterAll, describe } from 'vitest';

import { signInRequestRules } from '../../apps/api/src/platform/redis/__fixtures__/sign-in-requests';
import {
  createRedisSignInRequests,
  type RedisSignInRequests,
} from '../../apps/api/src/platform/redis/sign-in-requests';

/** Redis lets a key lapse at its instant; a moment more, so the read is after it. */
const MOMENT_MS = 60;

function redisUrl(): string {
  const url = process.env.REDIS_URL;
  if (url === undefined || url === '') throw new Error('REDIS_URL is not set in the environment');
  return url;
}

describe('the store’s rules, over a real Redis', () => {
  const opened: RedisSignInRequests[] = [];
  afterAll(() => {
    for (const requests of opened) requests.close();
  });

  signInRequestRules(async () => {
    const requests = createRedisSignInRequests({
      redisUrl: redisUrl(),
      onError: () => undefined,
    });
    opened.push(requests);
    return {
      requests,
      now: Date.now,
      past: async (instant) => {
        while (Date.now() <= instant) await after(MOMENT_MS);
      },
    };
  });
});
