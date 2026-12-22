// 002:T242 (diff C G15; the owner's Q8 (a) and Q9 (a)) — `POST /uploads/chat` over the real tables: the
// route over HTTP with the module's store, booking's `createEnrollmentSide` and the kernel's own
// idempotency, as `main.ts` binds them.
//
//   - a file's message keeps the size of the file as stored, answered with it and by `chat.list`; an
//     older message, its column NULL, answers none;
//   - a file sent again under its key after a lost answer answers the same message: one row, one stored
//     file; two at once under one key leave one row and one stored file too, whichever commits first;
//   - with no key, as an installed app sends it, two uploads are two messages.
//
// The rows are committed, each probe writing parents of its own. The connection is the application role.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import {
  type ChatServices,
  createChatServices,
  createChatUploadRoute,
} from '../../apps/api/src/modules/chat/index.js';
import { PhotoTurns } from '../../apps/api/src/modules/identity/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { RateLimiter } from '../../apps/api/src/platform/guards/rate-limit.guard.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { multipart, pdfBytes } from '../../apps/api/src/surfaces/upload-fixtures.js';
import {
  connectAsApplication,
  type Db,
  enrollmentValues,
  insertRow,
  makeOffer,
  makeUser,
} from './harness';

const SETTINGS: Readonly<Record<string, unknown>> = {
  chat_page_size: 50,
  chat_block_enabled: 1,
  chat_attachments_enabled: 1,
  upload_max_bytes: 65_536,
  rate_limit_upload: { limit: 1000, window_seconds: 60 },
  idempotency_key_ttl_hours: 24,
};
const settings: SettingsReader = {
  read: async (key, schema) => {
    if (!(key in SETTINGS)) throw new Error(`unexpected setting ${key}`);
    return schema.parse(SETTINGS[key]);
  },
};
const log = createLogger({ level: 'fatal' });

let db: Db;
let database: Database;
let chat: ChatServices;
let server: Server;
let origin: string;
/** The stored files, by key. */
const files = new Map<string, number>();
/** Called once a file is stored, before its message is written. */
let onStored: () => Promise<void> = async () => undefined;

beforeAll(async () => {
  db = await connectAsApplication();
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 6,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  const transactions = transactionsOver(database);
  const enrollments = createEnrollmentSide({ settings });
  const idempotency = new IdempotencyService({
    store: new IdempotencyRepository(database),
    settings,
  });
  chat = createChatServices({
    transactions,
    idempotency,
    settings,
    enrollments,
    storage: { temporaryLink: async () => 'https://files.invalid/x' },
  });
  const route = createChatUploadRoute({
    // The bearer is the sender's own id: who uploads is this spec's to say.
    sessions: async (bearer) => ({
      userId: bearer,
      sessionId: `session-${bearer}`,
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
    log,
    storage: {
      put: async (key, bytes) => {
        files.set(key, bytes.byteLength);
        await onStored();
      },
      remove: async (key) => {
        files.delete(key);
      },
    },
    transactions,
    enrollments,
    turns: new PhotoTurns({ atOnce: 1, waitMs: 5000, waitingMax: 10 }),
    idempotency,
  });
  server = createServer(route);
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((closed) => server?.close(closed));
  await db?.end();
  if (database !== undefined) await closeDatabase(database);
});

beforeEach(() => {
  files.clear();
  onStored = async () => undefined;
});

/** A confirmed enrollment of two male parties. */
async function chatWorld(): Promise<{ enrollmentId: string; studentId: string }> {
  const offer = await makeOffer(db);
  const studentId = await makeUser(db, { gender: 'male' });
  const enrollmentId = await insertRow(db, 'enrollments', {
    ...enrollmentValues(offer, studentId),
    status: 'confirmed',
    confirmed_at: '2026-10-04T07:05:00Z',
  });
  return { enrollmentId, studentId };
}

function upload(
  { enrollmentId, studentId }: { enrollmentId: string; studentId: string },
  idempotencyKey?: string,
) {
  const payload = multipart([
    { name: 'enrollmentId', value: enrollmentId },
    { name: 'filename', value: 'الدرس.pdf' },
    ...(idempotencyKey === undefined ? [] : [{ name: 'idempotencyKey', value: idempotencyKey }]),
    { name: 'file', filename: 'upload.bin', type: 'application/pdf', bytes: pdfBytes() },
  ]);
  return fetch(origin, {
    method: 'POST',
    headers: { authorization: `Bearer ${studentId}`, 'content-type': payload.contentType },
    body: new Uint8Array(payload.body),
  });
}

const rowsOf = async (enrollmentId: string) =>
  (
    await db.query<{ id: string; attachment_key: string; attachment_size_bytes: number | null }>(
      `SELECT id, attachment_key, attachment_size_bytes
         FROM chat_messages WHERE enrollment_id = $1 ORDER BY id`,
      [enrollmentId],
    )
  ).rows;

describe('the document’s size (002:T242)', () => {
  it('is kept from the stored file and answered; an older message answers none', async () => {
    const world = await chatWorld();
    await insertRow(db, 'chat_messages', {
      enrollment_id: world.enrollmentId,
      sender_user_id: world.studentId,
      attachment_key: `chat/${world.enrollmentId}/old.pdf`,
      attachment_filename: 'قديم.pdf',
      attachment_mime: 'application/pdf',
      sent_at: '2026-10-05T07:00:00Z',
    });
    const response = await upload(world, randomUUID());
    expect(response.status).toBe(201);
    const size = pdfBytes().byteLength;
    const document = { filename: 'الدرس.pdf', mime: 'application/pdf', size };
    expect(await response.json()).toMatchObject({ attachment: document });
    expect((await rowsOf(world.enrollmentId)).map((row) => row.attachment_size_bytes)).toEqual([
      null,
      size,
    ]);
    const listed = await chat.list(
      { userId: world.studentId },
      { enrollmentId: world.enrollmentId },
      log,
    );
    expect(listed.messages.map(({ attachment }) => attachment)).toEqual([
      document,
      { filename: 'قديم.pdf', mime: 'application/pdf' },
    ]);
  });
});

describe('sent again under its key (002:T242)', () => {
  it('leaves one message and one stored file, and answers the first’s', async () => {
    const world = await chatWorld();
    const key = randomUUID();
    const first = await (await upload(world, key)).json();
    const again = await upload(world, key);
    expect(again.status).toBe(201);
    expect(await again.json()).toEqual(first);
    const rows = await rowsOf(world.enrollmentId);
    expect(rows).toHaveLength(1);
    expect([...files.keys()]).toEqual([rows[0]?.attachment_key]);
  });

  it('two at once leave one message and one stored file', async () => {
    const world = await chatWorld();
    const key = randomUUID();
    // Both have stored their file before either writes its message.
    let waiting = 0;
    let open = () => undefined as void;
    const both = new Promise<void>((resolve) => (open = resolve));
    onStored = async () => {
      waiting += 1;
      if (waiting === 2) open();
      await both;
    };
    const answers = await Promise.all([upload(world, key), upload(world, key)]);
    expect(answers.map(({ status }) => status)).toEqual([201, 201]);
    const [one, other] = await Promise.all(answers.map((answer) => answer.json()));
    expect(other).toEqual(one);
    const rows = await rowsOf(world.enrollmentId);
    expect(rows).toHaveLength(1);
    expect([...files.keys()]).toEqual([rows[0]?.attachment_key]);
  });

  it('with no key, two uploads are two messages, as an installed app’s are', async () => {
    const world = await chatWorld();
    for (let sent = 0; sent < 2; sent += 1) expect((await upload(world)).status).toBe(201);
    expect(await rowsOf(world.enrollmentId)).toHaveLength(2);
    expect(files.size).toBe(2);
  });
});
