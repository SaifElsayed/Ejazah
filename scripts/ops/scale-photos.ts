// 002:T216 (the owner's decision 16 of 2026-12-16; closes 003:T072): the profile photos stored before
// `POST /uploads/photos` scaled them, each scaled once to the size the route stores now:
//
//   pnpm exec tsx scripts/ops/scale-photos.ts            counts, and writes nothing
//   pnpm exec tsx scripts/ops/scale-photos.ts --apply    scales; THE LARGE ORIGINALS ARE GONE FOR GOOD
//
// It reads the live accounts with a `photo_key`, PAGE at a time in id order, and scales a photo past
// `PROFILE_PHOTO_EDGE_PIXELS` through the route's own function, one at a time. The smaller file takes
// the same key, so no row changes. The person may replace the photo, or delete the account, meanwhile:
// their own path then removed the old file before this one wrote it again, so after each write the row
// is read again and a key that is no longer the person's has its file removed. A second run finds
// nothing to scale. A photo that cannot be read or written is counted and passed over.
//
// It reads the environment over `.env` as `first-admin.ts` does, reads through the application role's
// connection, writes no row, and prints counts only, never a key or a person. A hosted server has
// nothing to scale: the route scaled its first photo already.
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { config as readDotenv } from 'dotenv';
import pg from 'pg';

import { photoAtDisplaySize } from '../../apps/api/src/modules/identity/index';
import { loadConfig } from '../../apps/api/src/platform/config/config.module';
import {
  createStoragePort,
  type StoragePort,
} from '../../apps/api/src/platform/ports/storage/index';
import type { Queryable } from '../../prisma/seed';

export const USAGE = 'usage: pnpm exec tsx scripts/ops/scale-photos.ts [--apply]';

/** Where the API runs, and so where a relative `STORAGE_LOCAL_ROOT` starts. */
const API_FOLDER = join(__dirname, '..', '..', 'apps', 'api');

const PAGE = 100;
const CONNECT_TIMEOUT_MILLISECONDS = 5_000;

export interface Counts {
  /** Photos read. */
  readonly photos: number;
  /** Photos past the display size: scaled with `--apply`, only counted without it. */
  readonly large: number;
  /** Written again after the person had replaced or deleted it, so removed. */
  readonly replaced: number;
  readonly failed: number;
}

export interface Dependencies {
  readonly db: Queryable;
  readonly storage: Pick<StoragePort, 'read' | 'put' | 'remove'>;
}

interface PhotoRow {
  readonly id: string;
  readonly photo_key: string;
}

/** Whether to write, or null for anything but `--apply` alone. */
export function applyOf(args: readonly string[]): boolean | null {
  try {
    const { values } = parseArgs({
      args: [...args],
      options: { apply: { type: 'boolean' } },
      strict: true,
    });
    return values.apply === true;
  } catch {
    return null;
  }
}

/** The long decodes `sharp` does not stop in time: counted by the photo's own failure. */
const silent = { error: () => undefined };

async function page(db: Queryable, after: string | null): Promise<PhotoRow[]> {
  const { rows } = await db.query<PhotoRow>(
    `SELECT id, photo_key FROM users
      WHERE deleted_at IS NULL AND photo_key IS NOT NULL AND ($1::uuid IS NULL OR id > $1::uuid)
      ORDER BY id LIMIT $2`,
    [after, PAGE],
  );
  return rows;
}

async function stillTheirs(db: Queryable, { id, photo_key }: PhotoRow): Promise<boolean> {
  const { rows } = await db.query(
    'SELECT 1 FROM users WHERE id = $1 AND photo_key = $2 AND deleted_at IS NULL',
    [id, photo_key],
  );
  return rows.length === 1;
}

/** What one photo came to. */
async function scaleOne(
  { db, storage }: Dependencies,
  row: PhotoRow,
  apply: boolean,
): Promise<'kept' | 'large' | 'replaced'> {
  const key = row.photo_key;
  const type = key.endsWith('.png') ? 'image/png' : 'image/jpeg';
  const { body } = await storage.read(key);
  const scaled = await photoAtDisplaySize(type, Buffer.from(body), silent);
  if (scaled === null) return 'kept';
  if (!apply) return 'large';
  await storage.put(key, scaled, type);
  if (await stillTheirs(db, row)) return 'large';
  await storage.remove(key);
  return 'replaced';
}

/** Every live person's photo, one at a time; writes only when `apply`. */
export async function scalePhotos(deps: Dependencies, apply: boolean): Promise<Counts> {
  const counts = { photos: 0, large: 0, replaced: 0, failed: 0 };
  let after: string | null = null;
  for (;;) {
    const rows = await page(deps.db, after);
    for (const row of rows) {
      counts.photos += 1;
      try {
        const outcome = await scaleOne(deps, row, apply);
        if (outcome !== 'kept') counts[outcome] += 1;
      } catch {
        counts.failed += 1;
      }
    }
    const last = rows.at(-1);
    if (last === undefined || rows.length < PAGE) return counts;
    after = last.id;
  }
}

/** The run's one line. */
export function lineOf({ photos, large, replaced, failed }: Counts, apply: boolean): string {
  const done = apply
    ? `${large} scaled, ${replaced} replaced meanwhile and removed`
    : `${large} to scale; nothing was written, run again with --apply`;
  return `scale-photos: ${photos} photos read, ${done}; ${failed} failed`;
}

/** `STORAGE_LOCAL_ROOT` as the API resolves it, whatever folder the command runs in. */
export function storageRootOf(root: string): string {
  return resolve(API_FOLDER, root);
}

async function main(): Promise<number> {
  const apply = applyOf(process.argv.slice(2));
  if (apply === null) {
    process.stderr.write(`${USAGE}\n`);
    return 1;
  }
  const fromDotenv: Record<string, string> = {};
  readDotenv({ processEnv: fromDotenv, quiet: true });
  const loaded = loadConfig({ ...fromDotenv, ...process.env });
  const config = { ...loaded, STORAGE_LOCAL_ROOT: storageRootOf(loaded.STORAGE_LOCAL_ROOT) };
  const db = new pg.Client({
    connectionString: config.DATABASE_URL,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MILLISECONDS,
  });
  try {
    await db.connect();
    const counts = await scalePhotos({ db, storage: createStoragePort(config) }, apply);
    process.stdout.write(`${lineOf(counts, apply)}\n`);
    return counts.failed === 0 ? 0 : 1;
  } finally {
    await db.end().catch(() => undefined);
  }
}

// Run as a command (tsx), never when a spec imports it; tsx compiles this file as CommonJS.
if (basename(process.argv[1] ?? '') === 'scale-photos.ts') {
  void main().then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      // By its code or name only: a message may carry a connection string.
      const code = (error as { code?: unknown } | null)?.code;
      const name = error instanceof Error ? error.name : 'unknown';
      process.stderr.write(`scale-photos: failed (${typeof code === 'string' ? code : name})\n`);
      process.exitCode = 1;
    },
  );
}
