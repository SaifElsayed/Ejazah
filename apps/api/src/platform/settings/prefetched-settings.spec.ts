// 002:T217: the settings of one call, read before its transaction (`prefetched-settings.ts`).
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { prefetchedSettings } from './prefetched-settings.js';
import { SettingError, type SettingsReader } from './settings-reader.js';

/** A reader over `stored`, as the admin module's: every ask is kept. */
function readerOf(stored: Record<string, unknown>): SettingsReader & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    read: async (key, schema) => {
      asked.push(key);
      if (!(key in stored)) throw new SettingError(key, 'missing');
      const parsed = schema.safeParse(stored[key]);
      if (!parsed.success) throw new SettingError(key, 'invalid');
      return parsed.data;
    },
  };
}

describe('prefetchedSettings (002:T217)', () => {
  it('reads each named key once, before, and answers it from memory through the caller’s schema', async () => {
    const live = readerOf({ a: 10, b: [1, 3] });
    const settings = await prefetchedSettings(live, ['a', 'b']);
    expect(live.asked).toEqual(['a', 'b']);
    await expect(settings.read('a', z.int().positive())).resolves.toBe(10);
    await expect(settings.read('a', z.int())).resolves.toBe(10);
    await expect(settings.read('b', z.array(z.int()))).resolves.toEqual([1, 3]);
    expect(live.asked).toEqual(['a', 'b']);
  });

  it('asks the live reader for a key it was not given', async () => {
    const live = readerOf({ a: 10, other: 5 });
    const settings = await prefetchedSettings(live, ['a']);
    await expect(settings.read('other', z.int())).resolves.toBe(5);
    expect(live.asked).toEqual(['a', 'other']);
  });

  it('throws a missing or a refused value where it is read, never before', async () => {
    const live = readerOf({ a: 'ten' });
    const settings = await prefetchedSettings(live, ['a', 'gone']);
    await expect(settings.read('a', z.int())).rejects.toMatchObject({
      key: 'a',
      problem: 'invalid',
    });
    await expect(settings.read('gone', z.int())).rejects.toMatchObject({
      key: 'gone',
      problem: 'missing',
    });
  });

  it('lets a failure that is not the setting’s stop the call', async () => {
    const down: SettingsReader = {
      read: async () => {
        throw new Error('no database');
      },
    };
    await expect(prefetchedSettings(down, ['a'])).rejects.toThrow('no database');
  });
});
