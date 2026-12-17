// 002:T217 (decision 15, M14): the settings a read needs, read before its transaction opens, so the
// call never holds one connection while it waits for another. `prefetchedSettings` reads the keys at
// once and answers a reader for that one call: a key it holds is parsed from memory by the caller's
// schema, any other goes to the live reader. Nothing outlives the call, so a change made in the panel
// still applies from the next read.
//
// A key that is missing, or refused by the caller's schema, throws `SettingError` where it is read,
// as the live reader does: a read that never asks for it is not stopped by it. Any other failure (no
// database) is the prefetch's own and throws at once.
import { z } from 'zod';

import { SettingError, type SettingsReader } from './settings-reader.js';

const asStored = z.json();

export async function prefetchedSettings(
  reader: SettingsReader,
  keys: readonly string[],
): Promise<SettingsReader> {
  const held = new Map(
    await Promise.all(
      keys.map(async (key): Promise<[string, unknown]> => {
        try {
          return [key, await reader.read(key, asStored)];
        } catch (error: unknown) {
          if (error instanceof SettingError) return [key, error];
          throw error;
        }
      }),
    ),
  );
  const { changedAt } = reader;
  return {
    read: async (key, schema) => {
      if (!held.has(key)) return reader.read(key, schema);
      const value = held.get(key);
      if (value instanceof SettingError) throw value;
      const parsed = schema.safeParse(value);
      if (!parsed.success) throw new SettingError(key, 'invalid');
      return parsed.data;
    },
    ...(changedAt === undefined ? {} : { changedAt: (key) => changedAt.call(reader, key) }),
  };
}
