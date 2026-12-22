// T038 of specs/004-sessions — `POST /uploads/chat` (FR-489, FR-490; R-SEC-3, R-SEC-4;
// research R-314; contracts/app-surface.md, "`chat`"; contracts/kernel.md, the row «`chat.send`,
// `POST /uploads/chat`»; the notes under T038). Written before the route, and run red first.
//
// Over real HTTP, through the upload route helper, with the in-memory storage stand-in and a store
// and an enrollment side that record what they are asked, in order:
//
//   - a party of a `confirmed` enrollment sends a file of any type (T086; FR-489, FR-490 as amended on
//     2026-12-08; ADR 0029): the fields validated before any read, the enrollment and its parties
//     read with no lock before anything is stored, the file stored under a private minted key and the
//     type its content decides, then the sender's `users` row and the enrollment locked and read
//     again before the insert (L-B); the answer the message, its attachment and its instant, never
//     the key;
//   - a JPEG or PNG is re-encoded without its metadata, in a turn of the image line it is handed,
//     after the parties are read and outside any transaction; one that cannot be read is refused
//     ATTACHMENT_REFUSED, nothing stored, one log line with exactly `{ userId, enrollmentId, cause }`,
//     never the name; a full line RATE_LIMITED, logged with its reason;
//   - while the switch `chat_attachments_enabled` is off (T089), a party's file refused CONFLICT,
//     `feature_off`, logged, nothing decoded or stored;
//   - a stranger, a nonexistent enrollment and the other gender NOT_FOUND, an ended enrollment
//     CHAT_CLOSED, nothing stored; an end committed after the file was stored, read under the
//     locks, CHAT_CLOSED and the stored file removed; a failed insert removes it too.
//
// 002:T242 (diff C G15; the owner's Q8 (a)): the stored file's own size kept and answered; under the
// optional field `idempotencyKey` a file sent again after a lost answer answers the first's message,
// nothing stored, inserted or told again, a second copy stored beside a concurrent first removed; an
// upload with no key, as an installed app sends it, is not keyed at all.
import { Writable } from 'node:stream';
import { crc32 } from 'node:zlib';

import type { INestApplication } from '@nestjs/common';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createApplication } from '../../app.module.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { RateLimiter } from '../../platform/guards/rate-limit.guard.js';
import { PHOTO_MAX_INPUT_PIXELS } from '../../platform/guards/upload.middleware.js';
import {
  IdempotencyService,
  type IdempotencyStore,
  KeyTakenError,
  type NewKey,
  type StoredKey,
} from '../../platform/idempotency/idempotency.service.js';
import type { LiveBus, LiveMessage } from '../../platform/live/live-bus.js';
import { createLogger } from '../../platform/logging/logger.js';
import { SettingError, type SettingsReader } from '../../platform/settings/settings-reader.js';
import type { UserSession } from '../../surfaces/context.js';
import {
  unusedAdminServices,
  unusedBookingServices,
  unusedCatalogServices,
  unusedCertificationServices,
  unusedModerationServices,
  unusedChatServices,
  unusedCheckoutServices,
  unusedDiscoveryServices,
  unusedIdentityServices,
  unusedSessionsServices,
  unusedTeacherProfileServices,
  unusedVerificationServices,
} from '../../surfaces/services.fixtures.js';
import { multipart, pdfBytes, storageStub } from '../../surfaces/upload-fixtures.js';
import { PhotoTurns } from '../identity/index.js';
import { CHAT_UPLOAD_PATH, createChatUploadRoute } from './chat-upload.controller.js';
import type { ChatMessageRow, NewChatAttachment } from './chat.repository.js';
import type { ChatEnrollments, ChatEnrollmentTerms } from './chat.service.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-00000000e001';
const NOWHERE = '0199d0a0-0000-7000-8000-00000000e0ff';
const STUDENT = '0199d0a0-0000-7000-8000-00000000c001';
const TEACHER = '0199d0a0-0000-7000-8000-00000000c002';
const STRANGER = '0199d0a0-0000-7000-8000-00000000c003';
const MESSAGE = '0199d0a0-0000-7000-8000-00000000f0ff';
const SENT = new Date('2026-11-11T10:00:00.000Z');

/** An 8×8 picture. */
const picture = () =>
  sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 20, g: 90, b: 60 } } });
const PNG = await picture().png().toBuffer();
/** A JPEG carrying the camera and a GPS position, as a phone's photo does. */
const JPEG_WITH_GPS = await picture()
  .jpeg()
  .withExif({
    IFD0: { Make: 'SecretCam', Model: 'SecretModel' },
    IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '30/1 2/1 0/1', GPSMapDatum: 'SecretDatum' },
  })
  .toBuffer();
/** A JPEG's leading bytes and nothing a decoder reads. */
const BROKEN_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 1)]);
/** A real PNG whose header claims one row more than the bound allows: a decompression bomb's shape. */
const PNG_OVER_THE_BOUND = (() => {
  const forged = Buffer.from(PNG);
  forged.writeUInt32BE(8192, 16);
  forged.writeUInt32BE(Math.floor(PHOTO_MAX_INPUT_PIXELS / 8192) + 1, 20);
  forged.writeUInt32BE(crc32(forged.subarray(12, 29)), 29);
  return forged;
})();
const TEXT = Buffer.from('بسم الله الرحمن الرحيم\nملاحظات الدرس\n', 'utf8');
const SVG = Buffer.from('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>', 'utf8');
const HTML = Buffer.from('<!doctype html><script>alert(1)</script>', 'utf8');
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(60)]);

/** T089: the switch's stored value. */
let attachmentsEnabled: unknown = 1;
const settings: SettingsReader = {
  read: async (key, schema) => {
    if (key === 'chat_attachments_enabled') {
      const parsed = schema.safeParse(attachmentsEnabled);
      if (!parsed.success) throw new SettingError(key, 'invalid');
      return parsed.data;
    }
    if (key === 'upload_max_bytes') return schema.parse(65_536);
    if (key === 'idempotency_key_ttl_hours') return schema.parse(24);
    if (key === 'rate_limit_upload') return schema.parse({ limit: 1000, window_seconds: 60 });
    throw new SettingError(key, 'missing');
  },
};
const rateLimiter = new RateLimiter({
  settings,
  counter: { hit: async () => 1 },
  subjectKey: Buffer.alloc(32, 4),
});

function session(userId: string, accountStatus: UserSession['accountStatus']): UserSession {
  return {
    userId,
    sessionId: `session-${userId}`,
    role: userId === TEACHER ? 'teacher' : 'student',
    gender: 'female',
    preferredLanguage: 'ar',
    accountStatus,
  };
}
const bearers: Readonly<Record<string, UserSession>> = {
  't-student': session(STUDENT, 'active'),
  't-teacher': session(TEACHER, 'active'),
  't-stranger': session(STRANGER, 'active'),
  't-suspended': session(STUDENT, 'suspended'),
};
const sessions = {
  user: async (bearer: string) => bearers[bearer] ?? null,
  admin: async () => null,
};
const administration = {
  transactions: { run: () => Promise.reject(new Error('no administrative call is expected here')) },
  auditWriter: {
    write: () => Promise.reject(new Error('no administrative call is expected here')),
  },
};
const services = {
  settings,
  publicConfig: { supportEmail: 'support@ijazah.invalid' },
  subjects: { listActive: async () => [] },
  identity: unusedIdentityServices,
  verification: unusedVerificationServices,
  catalog: unusedCatalogServices,
  teacherProfile: unusedTeacherProfileServices,
  discovery: unusedDiscoveryServices,
  booking: unusedBookingServices,
  checkout: unusedCheckoutServices,
  sessions: unusedSessionsServices,
  chat: unusedChatServices,
  certification: unusedCertificationServices,
  moderation: unusedModerationServices,
};

let lines: Record<string, unknown>[] = [];
let raw: string[] = [];
const log = createLogger({
  level: 'info',
  destination: new Writable({
    write(chunk: Buffer, _encoding, done) {
      raw.push(chunk.toString('utf8'));
      lines.push(JSON.parse(chunk.toString('utf8')) as Record<string, unknown>);
      done();
    },
  }),
});

let trace: string[] = [];
let terms = new Map<string, ChatEnrollmentTerms>();
let genders = new Map<string, 'male' | 'female'>();
let inserted: NewChatAttachment[] = [];
let underLock: (() => void) | undefined;
let insertFails = false;
/** Set by a case to hold the image line full. */
let lineFull = false;
const line = new PhotoTurns({ atOnce: 1, waitMs: 5000, waitingMax: 10 });
// The process's image line, traced: the real one, or one with no place left.
const turns: Pick<PhotoTurns, 'take'> = {
  take: async (work) => {
    trace.push('image turn');
    if (!lineFull) return line.take(work);
    const full = new PhotoTurns({ atOnce: 0, waitMs: 5000, waitingMax: 0 });
    return full.take(work);
  },
};
const storage = storageStub();
// T066: what the route's after-commit list sent, through the process's bus.
let published: LiveMessage[] = [];
const liveBus: LiveBus = {
  publish: (message) => {
    trace.push('publish');
    published.push(message);
  },
  subscribe: () => () => undefined,
};

const tx = {} as Transaction;
const transactions: Transactions = {
  run: async (work) => {
    trace.push('begin');
    try {
      const answer = await work(tx);
      trace.push('commit');
      return answer;
    } catch (error) {
      trace.push('rollback');
      throw error;
    }
  },
};
const enrollments: ChatEnrollments = {
  enrollmentFor: async (_tx, id) => {
    trace.push(`read enrollment ${id}`);
    return terms.get(id) ?? null;
  },
  lockEnrollments: async (_tx, ids) => {
    trace.push(`lock enrollments ${[...ids].join(',')}`);
    underLock?.();
  },
};
// R3 T094: the standing blocks a case plants on the chat.
let standingBlocks: { id: string; blockerUserId: string }[] = [];
const store = {
  partiesOf: async (_tx: Transaction, userIds: readonly string[]) => {
    trace.push(`read parties ${[...userIds].join(',')}`);
    return new Map(
      userIds.flatMap((id) => {
        const gender = genders.get(id);
        return gender === undefined ? [] : [[id, { gender }] as const];
      }),
    );
  },
  lockSender: async (_tx: Transaction, userId: string) => {
    trace.push(`lock users ${userId}`);
  },
  // R3 T094 (rule d): the chat's blocks, none unless a case plants one.
  lockParties: async () => undefined,
  standingBlocksOf: async () => standingBlocks,
  insertAttachment: async (_tx: Transaction, row: NewChatAttachment) => {
    trace.push(`insert attachment by ${row.senderUserId}`);
    if (insertFails) throw new Error('the insert failed');
    inserted.push(row);
    lastRow = {
      id: MESSAGE,
      senderUserId: row.senderUserId,
      body: null,
      attachmentFilename: row.attachmentFilename,
      attachmentMime: row.attachmentMime,
      attachmentSizeBytes: row.attachmentSizeBytes,
      sentAt: row.sentAt,
      purgedAt: null,
    };
    return lastRow;
  },
  // 002:T242: a replay reads the message its key stored.
  messageById: async (_tx: Transaction, messageId: string) => {
    trace.push(`read message ${messageId}`);
    return lastRow;
  },
};
let lastRow: ChatMessageRow | null = null;

/** 002:T242: the kernel's own service over keys held in memory, in the traced transactions. */
let keys = new Map<string, StoredKey>();
/** A twin of the same request that commits while this one stores its file. */
let twin: (() => void) | undefined;
const keyOf = (scope: string, actorId: string, key: string) => `${scope} ${actorId} ${key}`;
const keyStore: IdempotencyStore<Transaction> = {
  transaction: async (work) => {
    const before = new Map(keys);
    try {
      return await transactions.run(work);
    } catch (error) {
      // The claim rolls back with everything else, unless a twin committed it.
      if (!(error instanceof KeyTakenError)) keys = before;
      throw error;
    }
  },
  find: async (_tx, scope, actorId, key) => keys.get(keyOf(scope, actorId, key)) ?? null,
  claim: async (_tx, key: NewKey) => {
    const at = keyOf(key.scope, key.actorId, key.key);
    twin?.();
    if (keys.has(at)) throw new KeyTakenError();
    keys.set(at, { ...key, id: at, status: 'in_progress', response: null });
    return at;
  },
  claimUnlessTaken: () => Promise.reject(new Error('not on the caller’s transaction here')),
  complete: async (_tx, id, response) => {
    const row = keys.get(id);
    if (row !== undefined) keys.set(id, { ...row, status: 'completed', response });
  },
  remove: async (_tx, id) => {
    keys.delete(id);
  },
  removeExpired: async () => 0,
};

let application: INestApplication;
let origin: string;

beforeAll(async () => {
  application = await createApplication({
    log,
    readiness: { databaseReachable: async () => {} },
    securityHeaders: { allowedOrigins: [], mode: 'test' },
    maxRequestBodyBytes: 1024,
    administration,
    rateLimiter,
    sessions,
    services,
    adminServices: unusedAdminServices,
    routes: {
      [CHAT_UPLOAD_PATH]: createChatUploadRoute({
        sessions: sessions.user,
        guard: { settings, rateLimiter },
        log,
        live: liveBus,
        storage,
        transactions,
        enrollments,
        turns,
        store,
        idempotency: new IdempotencyService({ store: keyStore, settings }),
        clock: async () => {
          trace.push('clock');
          return SENT;
        },
      }),
    },
  });
  await application.listen(0, '127.0.0.1');
  origin = (await application.getUrl()).replace('[::1]', '127.0.0.1');
});

afterAll(async () => {
  await application.close();
});

beforeEach(() => {
  trace = [];
  terms = new Map([
    [
      ENROLLMENT,
      { id: ENROLLMENT, status: 'confirmed', studentUserId: STUDENT, teacherUserId: TEACHER },
    ],
  ]);
  genders = new Map([
    [STUDENT, 'female'],
    [TEACHER, 'female'],
    [STRANGER, 'female'],
  ]);
  inserted = [];
  underLock = undefined;
  insertFails = false;
  lineFull = false;
  attachmentsEnabled = 1;
  published = [];
  storage.calls.length = 0;
  lastRow = null;
  keys = new Map();
  twin = undefined;
  lines = [];
  raw = [];
});

interface Sent {
  readonly bearer?: string;
  readonly enrollmentId?: string;
  readonly filename?: string;
  /** 002:T242. */
  readonly idempotencyKey?: string;
  readonly bytes: Buffer;
}

function upload({
  bearer = 't-student',
  enrollmentId = ENROLLMENT,
  filename,
  idempotencyKey,
  bytes,
}: Sent) {
  const payload = multipart([
    { name: 'enrollmentId', value: enrollmentId },
    ...(filename === undefined ? [] : [{ name: 'filename', value: filename }]),
    ...(idempotencyKey === undefined ? [] : [{ name: 'idempotencyKey', value: idempotencyKey }]),
    // The part's own name and declared type say nothing: the content decides (R-SEC-4).
    { name: 'file', filename: 'upload.bin', type: 'application/pdf', bytes },
  ]);
  return fetch(`${origin}${CHAT_UPLOAD_PATH}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${bearer}`, 'content-type': payload.contentType },
    body: new Uint8Array(payload.body),
  });
}

/** The chat route's refusal lines, without the logger's own fields. */
function documentRefusals(): Record<string, unknown>[] {
  return lines
    .filter((line) => line['msg'] === 'A chat document was refused')
    .map(
      ({
        msg: _msg,
        level: _level,
        time: _time,
        pid: _pid,
        hostname: _host,
        correlationId: _correlation,
        clientAddress: _client,
        ...rest
      }) => rest,
    );
}

const stored = () => storage.calls.filter(({ operation }) => operation === 'put');
const removed = () => storage.calls.filter(({ operation }) => operation === 'remove');

describe('POST /uploads/chat: accepted (FR-489)', () => {
  it('stores a PDF under a private minted key, inserts its message under the locks, and answers no key', async () => {
    const response = await upload({ filename: 'تجويد.pdf', bytes: pdfBytes() });
    expect(response.status).toBe(201);
    const answer = (await response.json()) as Record<string, unknown>;
    expect(answer).toEqual({
      messageId: MESSAGE,
      attachment: {
        filename: 'تجويد.pdf',
        mime: 'application/pdf',
        size: pdfBytes().byteLength,
      },
      sentAt: SENT.toISOString(),
    });
    const [put] = stored();
    const key = String(put?.args[0]);
    expect(key).toMatch(/^chat\/[0-9a-f-]{36}\.pdf$/);
    expect(put?.args[2]).toBe('application/pdf');
    expect(JSON.stringify(answer)).not.toContain(key);
    expect(inserted).toEqual([
      {
        enrollmentId: ENROLLMENT,
        senderUserId: STUDENT,
        attachmentKey: key,
        attachmentFilename: 'تجويد.pdf',
        attachmentMime: 'application/pdf',
        attachmentSizeBytes: pdfBytes().byteLength,
        sentAt: SENT,
      },
    ]);
    expect(trace).toEqual([
      'begin',
      `read enrollment ${ENROLLMENT}`,
      `read parties ${STUDENT},${TEACHER}`,
      'commit',
      'begin',
      `read enrollment ${ENROLLMENT}`,
      `lock users ${STUDENT}`,
      `lock enrollments ${ENROLLMENT}`,
      `read enrollment ${ENROLLMENT}`,
      `read parties ${STUDENT},${TEACHER}`,
      'clock',
      `insert attachment by ${STUDENT}`,
      'commit',
      // T066: the two parties' events, sent once the handler resolved.
      'publish',
      'publish',
    ]);
  });

  // T086 (FR-489 as amended): any type, the key's extension the content's for a PDF, a JPEG and a PNG,
  // else the sent name's, which names the download only.
  it.each([
    ['text', TEXT, 'ملاحظات.txt', 'txt'],
    ['an SVG', SVG, 'drawing.svg', 'svg'],
    ['an SVG named as a JPEG', SVG, 'photo.jpg', 'jpg'],
    ['an HTML page', HTML, 'page.html', 'html'],
    ['an HTML page named as a PDF', HTML, 'lesson.pdf', 'pdf'],
    ['a Word file, its extension in upper case', ZIP, 'واجب.DOCX', 'docx'],
    ['a file whose name has no extension', ZIP, 'readme', 'bin'],
    ['a file whose name ends in a dot', ZIP, 'readme.', 'bin'],
    ['a file whose extension is not letters and digits', ZIP, 'ملف.صوت', 'bin'],
    ['a file whose extension is over ten characters', ZIP, 'a.abcdefghijk', 'bin'],
  ])(
    'stores %s as application/octet-stream, whatever its name, as it was sent',
    async (_name, bytes, filename, extension) => {
      const response = await upload({ bearer: 't-teacher', filename, bytes });
      expect(response.status).toBe(201);
      await expect(response.json()).resolves.toMatchObject({
        attachment: { filename, mime: 'application/octet-stream' },
      });
      const [put] = stored();
      expect(String(put?.args[0])).toMatch(new RegExp(`^chat/[0-9a-f-]{36}\\.${extension}$`));
      expect(Buffer.from(put?.args[1] as Uint8Array).equals(bytes)).toBe(true);
      expect(put?.args[2]).toBe('application/octet-stream');
      expect(inserted[0]).toMatchObject({
        senderUserId: TEACHER,
        attachmentFilename: filename,
        attachmentMime: 'application/octet-stream',
      });
      expect(trace).not.toContain('image turn');
    },
  );
});

describe('POST /uploads/chat: a photo (T086; FR-490 as amended, R-SEC-4)', () => {
  it.each([
    ['a JPEG', JPEG_WITH_GPS, 'image/jpeg', 'jpg', 'صورة.jpg'],
    ['a JPEG named as text', JPEG_WITH_GPS, 'image/jpeg', 'jpg', 'notes.txt'],
    ['a PNG', PNG, 'image/png', 'png', 'صورة.png'],
  ])('stores %s under its own type and extension', async (_name, bytes, mime, extension, name) => {
    const response = await upload({ filename: name, bytes });
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({ attachment: { filename: name, mime } });
    const [put] = stored();
    expect(String(put?.args[0])).toMatch(new RegExp(`^chat/[0-9a-f-]{36}\\.${extension}$`));
    expect(put?.args[2]).toBe(mime);
    expect(inserted[0]?.attachmentMime).toBe(mime);
  });

  it('stores a JPEG carrying GPS and the camera with no EXIF at all', async () => {
    expect(JPEG_WITH_GPS.includes('SecretDatum')).toBe(true);
    const response = await upload({ filename: 'صورة.jpg', bytes: JPEG_WITH_GPS });
    expect(response.status).toBe(201);
    await response.arrayBuffer();
    const kept = Buffer.from(stored()[0]?.args[1] as Uint8Array);
    const metadata = await sharp(kept).metadata();
    expect(metadata).toMatchObject({ format: 'jpeg', width: 8, height: 8 });
    expect(metadata.exif).toBeUndefined();
    for (const marker of ['Exif\0\0', 'SecretCam', 'SecretModel', 'SecretDatum']) {
      expect(kept.includes(marker), marker).toBe(false);
    }
  });

  it('keeps its size: only a profile photo is scaled (002:T216)', async () => {
    const large = await sharp({
      create: { width: 2_000, height: 1_000, channels: 3, background: { r: 20, g: 90, b: 60 } },
    })
      .png()
      .toBuffer();
    const response = await upload({ filename: 'صورة.png', bytes: large });
    expect(response.status).toBe(201);
    await response.arrayBuffer();
    const kept = Buffer.from(stored()[0]?.args[1] as Uint8Array);
    expect(await sharp(kept).metadata()).toMatchObject({ width: 2_000, height: 1_000 });
  });

  it('cleans it in a turn of the image line, after the parties are read and outside any transaction', async () => {
    await (await upload({ filename: 'a.jpg', bytes: JPEG_WITH_GPS })).arrayBuffer();
    expect(trace.slice(0, 6)).toEqual([
      'begin',
      `read enrollment ${ENROLLMENT}`,
      `read parties ${STUDENT},${TEACHER}`,
      'commit',
      'image turn',
      'begin',
    ]);
  });

  it('takes no turn of the image line for a stranger', async () => {
    const response = await upload({
      bearer: 't-stranger',
      filename: 'a.jpg',
      bytes: JPEG_WITH_GPS,
    });
    expect(response.status).toBe(404);
    await response.arrayBuffer();
    expect(trace).not.toContain('image turn');
  });

  it.each([
    ['cannot be read', BROKEN_JPEG],
    ['passes fifty megapixels', PNG_OVER_THE_BOUND],
  ])(
    'refuses one that %s ATTACHMENT_REFUSED, nothing stored, one line with exactly the ids and the cause',
    async (_name, bytes) => {
      const response = await upload({ filename: 'اسم-سري.jpg', bytes });
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: { code: 'ATTACHMENT_REFUSED', message: 'This file cannot be sent in the chat.' },
      });
      expect(stored()).toEqual([]);
      expect(inserted).toEqual([]);
      expect(documentRefusals()).toEqual([
        { userId: STUDENT, enrollmentId: ENROLLMENT, cause: 'image_unreadable' },
      ]);
      expect(raw.join('')).not.toContain('اسم-سري');
    },
  );

  it('answers RATE_LIMITED when the image line is full, nothing stored, its reason logged', async () => {
    lineFull = true;
    const response = await upload({ filename: 'a.jpg', bytes: JPEG_WITH_GPS });
    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'RATE_LIMITED' } });
    expect(stored()).toEqual([]);
    expect(documentRefusals()).toEqual([
      {
        userId: STUDENT,
        enrollmentId: ENROLLMENT,
        errorCode: 'RATE_LIMITED',
        reason: 'line_full',
      },
    ]);
  });
});

// T089 (SRS §3.14, DEC-129; ERD changelog row 104): «off = hide in the app + the server refuses».
// R3 T094 (SRS FR-SESS-22; FR-518): while a block stands on the chat, either party's file is refused
// FORBIDDEN chat_blocked before anything is decoded or stored, one line, nothing written.
describe('POST /uploads/chat: while a block stands on the chat (R3 T094)', () => {
  it.each([
    ['the blocked party', STUDENT, TEACHER],
    ['the blocker', STUDENT, STUDENT],
  ])(
    'refuses %s FORBIDDEN chat_blocked, nothing decoded or stored, one line',
    async (_name, sender, blocker) => {
      standingBlocks = [{ id: '0199d0a0-0000-7000-8000-00000000b001', blockerUserId: blocker }];
      try {
        const response = await upload({ filename: 'a.pdf', bytes: pdfBytes() });
        expect(response.status).toBe(403);
        await expect(response.json()).resolves.toMatchObject({
          error: { code: 'FORBIDDEN', details: [{ path: 'cause', code: 'chat_blocked' }] },
        });
        expect(stored()).toEqual([]);
        expect(inserted).toEqual([]);
        expect(trace).not.toContain('image turn');
        const refusals = lines.filter((line) => line['msg'] === 'A chat call was refused');
        expect(refusals).toHaveLength(1);
        expect(refusals[0]).toMatchObject({
          userId: sender,
          enrollmentId: ENROLLMENT,
          errorCode: 'FORBIDDEN',
          reason: 'chat_blocked',
        });
      } finally {
        standingBlocks = [];
      }
    },
  );
});

describe('POST /uploads/chat: while chat_attachments_enabled is off (T089)', () => {
  it.each([
    ['a document', pdfBytes()],
    ['a photo', JPEG_WITH_GPS],
  ])('refuses %s feature_off, logged, nothing decoded or stored', async (_name, bytes) => {
    attachmentsEnabled = 0;
    const response = await upload({ filename: 'اسم-سري.pdf', bytes });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'CONFLICT', details: [{ path: 'cause', code: 'feature_off' }] },
    });
    expect(stored()).toEqual([]);
    expect(inserted).toEqual([]);
    expect(trace).not.toContain('image turn');
    const refusals = lines.filter((line) => line['msg'] === 'A chat call was refused');
    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toMatchObject({
      userId: STUDENT,
      enrollmentId: ENROLLMENT,
      errorCode: 'CONFLICT',
      reason: 'feature_off',
    });
    expect(raw.join('')).not.toContain('اسم-سري');
  });

  it('still answers a stranger NOT_FOUND', async () => {
    attachmentsEnabled = 0;
    const response = await upload({
      bearer: 't-stranger',
      filename: 'a.pdf',
      bytes: pdfBytes(),
    });
    expect(response.status).toBe(404);
    await response.arrayBuffer();
  });

  it('fails closed on a switch that is neither 0 nor 1, nothing stored', async () => {
    attachmentsEnabled = 2;
    const response = await upload({ filename: 'a.pdf', bytes: pdfBytes() });
    expect(response.status).toBe(500);
    await response.arrayBuffer();
    expect(stored()).toEqual([]);
  });
});

describe('POST /uploads/chat: refused before anything is stored', () => {
  it.each([
    ['no name', {}],
    ['a name that is a path', { filename: '../a.pdf' }],
    ['an enrollment that is not an id', { enrollmentId: 'mine', filename: 'a.pdf' }],
  ] as const satisfies readonly (readonly [string, Omit<Sent, 'bytes'>])[])(
    'refuses %s VALIDATION_FAILED before any read',
    async (_name, fields) => {
      const response = await upload({ ...fields, bytes: pdfBytes() });
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: 'VALIDATION_FAILED' },
      });
      expect(trace).toEqual([]);
      expect(stored()).toEqual([]);
    },
  );

  it.each([
    ['a stranger', 't-stranger', ENROLLMENT],
    ['a nonexistent enrollment', 't-student', NOWHERE],
  ])('%s answers NOT_FOUND with no field, nothing stored', async (_name, bearer, enrollmentId) => {
    const response = await upload({ bearer, enrollmentId, filename: 'a.pdf', bytes: pdfBytes() });
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: { code: 'NOT_FOUND', message: 'Not found.' },
    });
    expect(stored()).toEqual([]);
    expect(trace.some((step) => step.startsWith('lock'))).toBe(false);
  });

  it.each([
    ['the student', 't-student', TEACHER],
    ['the teacher', 't-teacher', STUDENT],
  ])(
    '%s whose counterparty is of the other gender answers NOT_FOUND, nothing stored',
    async (_name, bearer, other) => {
      genders.set(other, 'male');
      const response = await upload({ bearer, filename: 'a.pdf', bytes: pdfBytes() });
      expect(response.status).toBe(404);
      await response.arrayBuffer();
      expect(stored()).toEqual([]);
    },
  );

  it.each(['pending_payment', 'completed', 'terminated_no_show', 'cancelled'] as const)(
    'a party on an enrollment %s answers CHAT_CLOSED, nothing stored',
    async (status) => {
      terms.set(ENROLLMENT, { ...(terms.get(ENROLLMENT) as ChatEnrollmentTerms), status });
      const response = await upload({ filename: 'a.pdf', bytes: pdfBytes() });
      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toMatchObject({ error: { code: 'CHAT_CLOSED' } });
      expect(stored()).toEqual([]);
    },
  );

  it('refuses a suspended account ACCOUNT_RESTRICTED before the body is read', async () => {
    const response = await upload({ bearer: 't-suspended', filename: 'a.pdf', bytes: pdfBytes() });
    expect(response.status).toBe(403);
    await response.arrayBuffer();
    expect(trace).toEqual([]);
  });
});

describe('POST /uploads/chat: refused under the locks, the stored file removed', () => {
  it('an end committed before the lock answers CHAT_CLOSED and removes the file', async () => {
    underLock = () =>
      terms.set(ENROLLMENT, {
        ...(terms.get(ENROLLMENT) as ChatEnrollmentTerms),
        status: 'completed',
      });
    const response = await upload({ filename: 'a.pdf', bytes: pdfBytes() });
    expect(response.status).toBe(409);
    await response.arrayBuffer();
    expect(inserted).toEqual([]);
    expect(removed().map(({ args }) => args[0])).toEqual(stored().map(({ args }) => args[0]));
    expect(removed()).toHaveLength(1);
  });

  it('a gender corrected before the lock answers NOT_FOUND and removes the file', async () => {
    underLock = () => genders.set(TEACHER, 'male');
    const response = await upload({ filename: 'a.pdf', bytes: pdfBytes() });
    expect(response.status).toBe(404);
    await response.arrayBuffer();
    expect(removed()).toHaveLength(1);
  });

  it('a failed insert removes the stored file', async () => {
    insertFails = true;
    const response = await upload({ filename: 'a.pdf', bytes: pdfBytes() });
    expect(response.status).toBe(500);
    await response.arrayBuffer();
    expect(removed().map(({ args }) => args[0])).toEqual(stored().map(({ args }) => args[0]));
  });
});

// T066 of specs/004-sessions — the chat document's live event (FR-427, FR-496; research R-324,
// items 4 to 6; the note under T066, Q3 (a)): one `chat` event to each of the enrollment's two
// parties, read under the insert's locks, `mine` computed for each recipient, added through the
// upload's own after-commit list (`AcceptedUpload.live`) inside the insert's transaction and sent by
// the route once the handler resolves, nothing when it throws; never the document's name in a log.
describe('POST /uploads/chat: the live event (T066)', () => {
  const document = (mine: boolean) => ({
    type: 'chat',
    enrollmentId: ENROLLMENT,
    message: {
      messageId: MESSAGE,
      mine,
      attachment: {
        filename: 'تجويد.pdf',
        mime: 'application/pdf',
        size: pdfBytes().byteLength,
      },
      sentAt: SENT.toISOString(),
      purged: false,
    },
  });

  it.each([
    ['the student', 't-student', STUDENT, TEACHER],
    ['the teacher', 't-teacher', TEACHER, STUDENT],
  ])(
    'a document from %s reaches both parties once, after the commit, mine for the sender only',
    async (_name, bearer, sender, other) => {
      const response = await upload({ bearer, filename: 'تجويد.pdf', bytes: pdfBytes() });
      expect(response.status).toBe(201);
      await response.arrayBuffer();
      expect(published).toEqual([
        { to: [sender], event: document(true) },
        { to: [other], event: document(false) },
      ]);
      expect(trace.indexOf('publish')).toBeGreaterThan(trace.lastIndexOf('commit'));
    },
  );

  it.each([
    [
      'an end committed before the lock (CHAT_CLOSED)',
      () => {
        underLock = () =>
          terms.set(ENROLLMENT, {
            ...(terms.get(ENROLLMENT) as ChatEnrollmentTerms),
            status: 'completed',
          });
      },
    ],
    [
      'a gender corrected before the lock (NOT_FOUND)',
      () => {
        underLock = () => genders.set(TEACHER, 'male');
      },
    ],
    [
      'a failed insert',
      () => {
        insertFails = true;
      },
    ],
    [
      'a stranger',
      () =>
        terms.set(ENROLLMENT, {
          ...(terms.get(ENROLLMENT) as ChatEnrollmentTerms),
          studentUserId: STRANGER,
        }),
    ],
  ])('sends nothing on %s', async (_name, arrange) => {
    arrange();
    const response = await upload({ filename: 'تجويد.pdf', bytes: pdfBytes() });
    expect(response.status).toBeGreaterThanOrEqual(400);
    await response.arrayBuffer();
    expect(published).toEqual([]);
  });

  it('writes the document’s name in no log line', async () => {
    const response = await upload({ filename: 'اسم-سري.pdf', bytes: pdfBytes() });
    await response.arrayBuffer();
    insertFails = true;
    const failed = await upload({ filename: 'اسم-سري.pdf', bytes: pdfBytes() });
    await failed.arrayBuffer();
    expect(raw.length).toBeGreaterThan(0);
    expect(raw.join('')).not.toContain('اسم-سري');
  });
});

describe('POST /uploads/chat: the size (002:T242)', () => {
  it('keeps the size of the file as it is stored, a photo’s after its metadata went', async () => {
    const response = await upload({ filename: 'صورة.jpg', bytes: JPEG_WITH_GPS });
    const answer = (await response.json()) as { attachment: { size: number } };
    const kept = (stored()[0]?.args[1] as Uint8Array).byteLength;
    expect(kept).not.toBe(JPEG_WITH_GPS.byteLength);
    expect(inserted[0]?.attachmentSizeBytes).toBe(kept);
    expect(answer.attachment.size).toBe(kept);
  });
});

describe('POST /uploads/chat: sent again under its key (002:T242)', () => {
  const KEY = '0199d0a0-0000-7000-8000-0000000000a1';
  const again = { filename: 'تجويد.pdf', bytes: pdfBytes(), idempotencyKey: KEY };

  it('answers the first’s message, and stores, inserts and tells nothing again', async () => {
    const first = await upload(again);
    expect(first.status).toBe(201);
    const answer = await first.json();
    // The enrollment ended meanwhile: the message went, and says so.
    terms.set(ENROLLMENT, {
      ...(terms.get(ENROLLMENT) as ChatEnrollmentTerms),
      status: 'completed',
    });
    const second = await upload(again);
    expect(second.status).toBe(201);
    expect(await second.json()).toEqual(answer);
    expect(inserted).toHaveLength(1);
    expect(stored()).toHaveLength(1);
    expect(removed()).toEqual([]);
    expect(published).toHaveLength(2);
  });

  it('removes the copy it stored beside a first that committed meanwhile, and answers the first’s', async () => {
    const answered = await (await upload(again)).json();
    const [committed] = [...keys.values()];
    keys = new Map();
    twin = () => {
      if (committed !== undefined) keys.set(committed.id, committed);
    };
    const response = await upload(again);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(answered);
    expect(inserted).toHaveLength(1);
    expect(stored()).toHaveLength(2);
    expect(removed().map(({ args }) => args[0])).toEqual([stored()[1]?.args[0]]);
    expect(published).toHaveLength(2);
  });

  it('is free again after a failure, its file removed', async () => {
    insertFails = true;
    expect((await upload(again)).status).toBe(500);
    insertFails = false;
    expect((await upload(again)).status).toBe(201);
    expect(inserted).toHaveLength(1);
    expect(stored()).toHaveLength(2);
    expect(removed()).toHaveLength(1);
  });

  it.each([
    ['another file', { bytes: Buffer.concat([pdfBytes(), Buffer.from('\n%')]) }],
    ['another name', { filename: 'غيره.pdf' }],
  ])('refuses the key with %s CONFLICT, nothing stored', async (_name, other) => {
    await (await upload(again)).arrayBuffer();
    const response = await upload({ ...again, ...other });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'CONFLICT' } });
    expect(stored()).toHaveLength(1);
    expect(inserted).toHaveLength(1);
  });

  it('is the sender’s own: the other party’s same key is another upload', async () => {
    await (await upload(again)).arrayBuffer();
    expect((await upload({ ...again, bearer: 't-teacher' })).status).toBe(201);
    expect(inserted.map(({ senderUserId }) => senderUserId)).toEqual([STUDENT, TEACHER]);
  });

  it('answers NOT_FOUND for a message purged since, logged with its ids', async () => {
    await (await upload(again)).arrayBuffer();
    if (lastRow !== null) lastRow = { ...lastRow, attachmentFilename: null, purgedAt: SENT };
    lines = [];
    const response = await upload(again);
    expect(response.status).toBe(404);
    await response.arrayBuffer();
    expect(stored()).toHaveLength(1);
    expect(lines.filter((line) => line['msg'] === 'A chat call was refused')).toEqual([
      expect.objectContaining({ messageId: MESSAGE, userId: STUDENT, reason: 'purged' }),
    ]);
  });

  it('refuses a malformed key VALIDATION_FAILED, naming the field, before any read', async () => {
    const response = await upload({ ...again, idempotencyKey: 'short' });
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'VALIDATION_FAILED', details: [{ path: 'idempotencyKey' }] },
    });
    expect(trace).toEqual([]);
  });

  it('with no key, as an installed app sends it, is not keyed: two uploads, two messages', async () => {
    const { idempotencyKey: _none, ...plain } = again;
    await (await upload(plain)).arrayBuffer();
    await (await upload(plain)).arrayBuffer();
    expect(inserted).toHaveLength(2);
    expect(stored()).toHaveLength(2);
    expect(keys.size).toBe(0);
  });
});
