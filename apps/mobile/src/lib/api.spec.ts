// The API's origin, from the build's environment (T034). T152 (the full review of 2026-10-24, W21):
// a release build refuses one that is not https, so no token leaves the phone in the clear even on a
// platform that would let it; a development build talks to the machine on the local network.
import { afterEach, describe, expect, it } from '@jest/globals';

import { apiOrigin, apiUrl } from './api';

const build = globalThis as unknown as { __DEV__: boolean };

afterEach(() => {
  build.__DEV__ = true;
});

describe('a build without the API’s origin (T154)', () => {
  it.each([undefined, ''])('names the missing variable (%p)', (origin) => {
    // An `undefined` argument takes the default, the build's own variable, so it is taken away.
    const held = process.env['EXPO_PUBLIC_API_URL'];
    delete process.env['EXPO_PUBLIC_API_URL'];
    try {
      expect(() => apiOrigin(origin)).toThrow('EXPO_PUBLIC_API_URL is not set');
      expect(() => apiUrl(origin)).toThrow('EXPO_PUBLIC_API_URL is not set');
    } finally {
      if (held !== undefined) process.env['EXPO_PUBLIC_API_URL'] = held;
    }
  });
});

describe('the API’s origin in a release build (T152)', () => {
  it.each(['http://api.test', 'ws://api.test', 'api.test', 'httpss://api.test'])(
    'refuses %s',
    (origin) => {
      build.__DEV__ = false;
      expect(() => apiOrigin(origin)).toThrow(/https/);
      expect(() => apiUrl(origin)).toThrow(/https/);
    },
  );

  it('takes an https one, its scheme in any case', () => {
    build.__DEV__ = false;
    expect(apiOrigin('https://api.test/')).toBe('https://api.test');
    expect(apiUrl('HTTPS://api.test')).toBe('HTTPS://api.test/trpc');
  });

  it('takes a local http one in a development build', () => {
    expect(apiOrigin('http://192.168.1.10:3000')).toBe('http://192.168.1.10:3000');
  });
});
