// The settings `prisma/seed.ts` plants, key to default, without a database: its own `seed()` runs on
// a recording stand-in, so the values are the seed's and never a copy. For the specs that need a
// default the migrated database of CI does not hold, which is never seeded.
import { type Queryable, seed } from '../../prisma/seed';

/** The settings the real seed inserts, read off its INSERTs on a stand-in. */
export async function seededSettings(): Promise<ReadonlyMap<string, unknown>> {
  const planted = new Map<string, unknown>();
  const recorder: Queryable = {
    query: async (text, values) => {
      if (text.includes('INSERT INTO settings') && values !== undefined) {
        planted.set(String(values[0]), JSON.parse(String(values[1])));
      }
      // The administrator's existence check answers "present", so nothing is hashed or encrypted.
      return { rows: [{}], rowCount: 1, command: '', oid: 0, fields: [] } as never;
    },
  };
  await seed(recorder, { encryptionKey: '' });
  return planted;
}
