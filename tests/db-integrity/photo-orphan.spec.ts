// 002:T216 (night review, N7): a profile photo is stored before its key is written, so a write that
// fails left a file no row names, which no purge ever removes. The row's write runs here on the real
// database: an account that is gone refuses it, as an outage does.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createPhotoUploadRoute,
  PHOTOS_UPLOAD_PATH,
} from '../../apps/api/src/modules/identity/index';
import { closeDatabase, openDatabase } from '../../apps/api/src/platform/db/prisma.repository';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures';
import { RateLimiter } from '../../apps/api/src/platform/guards/rate-limit.guard';
import { createLogger } from '../../apps/api/src/platform/logging/logger';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader';
import { multipart } from '../../apps/api/src/surfaces/upload-fixtures';

/** No account holds this id. */
const NOBODY = '0199d0a0-0000-7000-8000-0000000216ff';
const VALUES: Record<string, unknown> = {
  upload_max_bytes: 65_536,
  rate_limit_upload: { limit: 100, window_seconds: 60 },
  document_link_ttl_seconds: 300,
};
const settings: SettingsReader = { read: async (key, schema) => schema.parse(VALUES[key]) };
/** A 1×1 PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
  poolMax: 2,
  statementTimeoutMs: 5_000,
  idleInTransactionTimeoutMs: 5_000,
});
const stored = new Set<string>();
const put: string[] = [];
const lines: string[] = [];
let storageAway = false;
let server: Server;
let origin: string;

beforeAll(async () => {
  const route = createPhotoUploadRoute({
    database,
    sessions: async () => ({
      userId: NOBODY,
      sessionId: 's',
      role: 'student',
      gender: 'male',
      preferredLanguage: 'ar',
      accountStatus: 'active',
    }),
    guard: {
      settings,
      rateLimiter: new RateLimiter({
        settings,
        counter: { hit: async () => 1 },
        subjectKey: Buffer.alloc(32, 4),
      }),
    },
    log: createLogger({
      level: 'warn',
      destination: { write: (line: string) => void lines.push(line) },
    }),
    storage: {
      put: async (key) => {
        put.push(key);
        stored.add(key);
      },
      remove: async (key) => {
        if (storageAway) throw new Error('the storage went away');
        stored.delete(key);
      },
      temporaryLink: async (key) => `https://files.invalid/${key}`,
    },
    settings,
  });
  server = createServer((request, response) => {
    request.url = '/';
    void route(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await closeDatabase(database);
});

async function upload(): Promise<number> {
  const { body, contentType } = multipart([
    { name: 'file', filename: 'me.png', type: 'image/png', bytes: PNG },
  ]);
  const response = await fetch(`${origin}${PHOTOS_UPLOAD_PATH}`, {
    method: 'POST',
    headers: { authorization: 'Bearer t', 'content-type': contentType },
    body: new Uint8Array(body),
  });
  await response.body?.cancel();
  return response.status;
}

describe('a photo whose key could not be written (002:T216)', () => {
  it('leaves no file behind, and answers the write’s own refusal', async () => {
    expect(await upload()).toBe(404);
    expect(put).toHaveLength(1);
    expect([...stored]).toEqual([]);
  });

  it('answers the same when the file cannot be removed, one warning naming the person alone', async () => {
    storageAway = true;
    expect(await upload()).toBe(404);
    const warnings = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(warnings).toMatchObject([
      { userId: NOBODY, msg: 'A refused photo could not be removed from storage' },
    ]);
    expect(lines.join('')).not.toContain(put[1]);
  });
});
