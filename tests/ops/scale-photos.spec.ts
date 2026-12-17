// 002:T216 (the owner's decision 16 of 2026-12-16): `scripts/ops/scale-photos.ts`, the profile photos
// stored before the route scaled them. The rows are the real database's, inside one transaction each
// case rolls back; the files are the in-memory store's, so no real photo is ever read or written.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { storageStub } from '../../apps/api/src/surfaces/upload-fixtures';
import { applyOf, lineOf, scalePhotos, storageRootOf } from '../../scripts/ops/scale-photos';
import { connectAsApplication, type Db, inRollback, makeUser } from '../db-integrity/harness';

/** What the spec asks of `sharp`, the API's dependency and not the root's. */
interface Picture {
  png(): Picture;
  jpeg(): Picture;
  toBuffer(): Promise<Buffer>;
  metadata(): Promise<{ format: string; width: number; height: number }>;
}
const sharp = createRequire(join(process.cwd(), 'apps/api/package.json'))('sharp') as (
  input: Uint8Array | { readonly create: object },
) => Picture;

const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 20, g: 90, b: 60 } } });

/** The uploads' storage stand-in, with the read the command needs. */
function photoStore() {
  const stub = storageStub();
  return {
    ...stub,
    read: (key: string) => {
      const stored = stub.stored(key);
      return stored === undefined
        ? Promise.reject(new Error('No object is stored under that key.'))
        : Promise.resolve(stored);
    },
  };
}
type PhotoStore = ReturnType<typeof photoStore>;

let db: Db;

beforeAll(async () => {
  db = await connectAsApplication();
});

afterAll(async () => {
  await db.end();
});

interface World {
  readonly storage: PhotoStore;
  readonly large: string;
  readonly small: string;
  readonly largeOwner: string;
  readonly sizes: () => Promise<Record<string, unknown>>;
}

/** Two live people, one photo past the display size and one within it, and a deleted one's. */
function inWorld(run: (world: World) => Promise<void>): Promise<void> {
  return inRollback(db, async () => {
    await db.query('UPDATE users SET photo_key = NULL WHERE photo_key IS NOT NULL');
    const storage = photoStore();
    const [large, small, gone] = ['photos/a/1.png', 'photos/b/2.jpg', 'photos/c/3.jpg'] as const;
    await storage.put(large, await picture(1_600, 800).png().toBuffer(), 'image/png');
    await storage.put(small, await picture(300, 200).jpeg().toBuffer(), 'image/jpeg');
    await storage.put(gone, await picture(900, 900).jpeg().toBuffer(), 'image/jpeg');
    const largeOwner = await makeUser(db, { photo_key: large });
    await makeUser(db, { photo_key: small });
    await makeUser(db, { photo_key: gone, deleted_at: new Date() });
    const sizeOf = async (key: string) => {
      const stored = storage.stored(key);
      if (stored === undefined) return null;
      const { format, width, height } = await sharp(stored.body).metadata();
      return `${format} ${String(width)}x${String(height)}`;
    };
    const sizes = async () => ({
      large: await sizeOf(large),
      small: await sizeOf(small),
      gone: await sizeOf(gone),
    });
    await run({ storage, large, small, largeOwner, sizes });
  });
}

/** The keys written or removed since the world's own three photos. */
const written = (storage: PhotoStore) =>
  storage.calls.slice(3).map(({ operation, args }) => `${operation} ${String(args[0])}`);

describe('scale-photos', () => {
  // PR #179's review, Minor 2: the API runs in `apps/api`, the command at the repository's root.
  it('reads a relative storage folder from where the API does, and an absolute one as it is', () => {
    expect(storageRootOf('.storage')).toBe(join(process.cwd(), 'apps', 'api', '.storage'));
    expect(storageRootOf(resolve('/var/ijazah'))).toBe(resolve('/var/ijazah'));
  });

  it('writes only when asked to, and takes no other argument', () => {
    expect(applyOf([])).toBe(false);
    expect(applyOf(['--apply'])).toBe(true);
    expect(applyOf(['--force'])).toBeNull();
    expect(applyOf(['photos'])).toBeNull();
  });

  it('counts and writes nothing without --apply', () =>
    inWorld(async ({ storage, sizes }) => {
      const before = await sizes();
      const counts = await scalePhotos({ db, storage }, false);
      expect(counts).toEqual({ photos: 2, large: 1, replaced: 0, failed: 0 });
      expect(written(storage)).toEqual([]);
      expect(await sizes()).toEqual(before);
      expect(lineOf(counts, false)).toBe(
        'scale-photos: 2 photos read, 1 to scale; nothing was written, run again with --apply; 0 failed',
      );
    }));

  it('scales the large one under its own key, and a second run scales nothing', () =>
    inWorld(async ({ storage, large, sizes }) => {
      expect(await scalePhotos({ db, storage }, true)).toEqual({
        photos: 2,
        large: 1,
        replaced: 0,
        failed: 0,
      });
      expect(await sizes()).toEqual({
        large: 'png 512x256',
        small: 'jpeg 300x200',
        gone: 'jpeg 900x900',
      });
      expect(await scalePhotos({ db, storage }, true)).toMatchObject({ photos: 2, large: 0 });
      expect(written(storage)).toEqual([`put ${large}`]);
    }));

  it('leaves no file for a photo replaced while it was being scaled', () =>
    inWorld(async ({ storage, large, largeOwner, sizes }) => {
      const replacedAsItIsWritten = {
        read: (key: string) => storage.read(key),
        remove: (key: string) => storage.remove(key),
        put: async (key: string, body: Uint8Array, type: string) => {
          // The route's own order: the row names the new key, then the old file is removed.
          await db.query('UPDATE users SET photo_key = $2 WHERE id = $1', [
            largeOwner,
            'photos/a/new.png',
          ]);
          await storage.remove(large);
          await storage.put(key, body, type);
        },
      };
      expect(await scalePhotos({ db, storage: replacedAsItIsWritten }, true)).toMatchObject({
        large: 0,
        replaced: 1,
      });
      expect((await sizes())['large']).toBeNull();
    }));

  it('passes over a photo it cannot read, and goes on', () =>
    inWorld(async ({ storage, small, sizes }) => {
      await storage.remove(small);
      expect(await scalePhotos({ db, storage }, true)).toMatchObject({ large: 1, failed: 1 });
      expect((await sizes())['large']).toBe('png 512x256');
    }));

  it('reads past one page', () =>
    inWorld(async ({ storage }) => {
      await db.query(
        `INSERT INTO users (id, email, gender, date_of_birth, display_name, preferred_language, timezone,
                            account_status, photo_key, updated_at)
         SELECT gen_random_uuid(), 'photo-' || gen_random_uuid() || '@example.invalid', 'male', '1990-01-01', 'Probe user', 'ar', 'Africa/Cairo',
                'active', 'photos/none/' || n || '.jpg', now()
           FROM generate_series(1, 150) AS n`,
      );
      expect(await scalePhotos({ db, storage }, false)).toMatchObject({ photos: 152, failed: 150 });
    }));
});
