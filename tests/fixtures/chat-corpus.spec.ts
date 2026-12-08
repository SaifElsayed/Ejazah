// T086 of specs/004-sessions — the chat corpus (SC-408; FR-489, FR-490 as amended on 2026-12-08;
// R-SEC-4; ADR 0029): every file is taken, and kept under the type its content decides, whatever its
// name; each JPEG and PNG among them without its metadata. Until that day it was T038's test of
// R-SEC-5, the ban on images, which ADR 0029 supersedes. Each file goes as the route takes it: its
// type decided as it streams, then made the file the chat stores (`chatFileOf`).
//
// The corpus is `tests/fixtures/chat-corpus/`, what each file is stored as in `corpus.json`: a PDF, a
// JPEG carrying a GPS position and a PNG carrying a text chunk, each also under another type's name;
// every other image type the sniffer names; an SVG and an HTML page, each also under another name;
// text, text with a binary byte, a ZIP container and a video. A file not in the manifest, or a
// manifest line with no file, fails the spec; so does an image type the sniffer names that no corpus
// file is (checked at compile time too).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { type ChatFile, chatFileOf } from '../../apps/api/src/modules/chat/index.js';
import { PhotoTurns } from '../../apps/api/src/modules/identity/index.js';
import {
  acceptUploadOfKind,
  type ChatFileType,
  type SniffedType,
  sniffContentType,
  type UploadGuard,
} from '../../apps/api/src/platform/guards/upload.middleware.js';
import type { RateLimiter } from '../../apps/api/src/platform/guards/rate-limit.guard.js';

const CORPUS = join(__dirname, 'chat-corpus');
const MANIFEST = 'corpus.json';
const NOT_FILES = new Set([MANIFEST, '.gitattributes']);

type Expected = Pick<ChatFile, 'type' | 'extension'>;

const manifest = JSON.parse(readFileSync(join(CORPUS, MANIFEST), 'utf8')) as Record<
  string,
  Expected
>;

/** Every image type the sniffer names; a type it gains and this list lacks fails the typecheck. */
const IMAGE_TYPES = [
  'image/avif',
  'image/bmp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/jpeg',
  'image/png',
  'image/tiff',
  'image/webp',
  'image/x-icon',
] as const satisfies readonly Exclude<SniffedType, 'application/pdf'>[];
type Unlisted = Exclude<Exclude<SniffedType, 'application/pdf'>, (typeof IMAGE_TYPES)[number]>;
const everyImageListed: [Unlisted] extends [never] ? true : never = true;

/** What the corpus's JPEG and PNG carry of where they were taken. */
const METADATA = 'CorpusDatum';

const guard: UploadGuard = {
  settings: {
    read: async (_key, schema) => schema.parse(1_048_576),
  },
  rateLimiter: { check: async () => undefined } as unknown as RateLimiter,
};
const turns = new PhotoTurns({ atOnce: 1, waitMs: 5000, waitingMax: 10 });

const bytesOf = (name: string): Buffer => readFileSync(join(CORPUS, name));

/** The file as the route takes it: its type decided as it streams, then made the one it stores. */
async function storedOf(name: string): Promise<ChatFile> {
  const data = bytesOf(name);
  const upload = await acceptUploadOfKind(guard, {
    kind: 'chat',
    uploaderId: '0199d0a0-0000-7000-8000-000000000001',
    body: (async function* () {
      for (let start = 0; start < data.byteLength; start += 16) {
        yield data.subarray(start, start + 16);
      }
    })(),
  });
  const received: Uint8Array[] = [];
  for await (const chunk of upload.body) received.push(chunk);
  return chatFileOf(
    // The guard admits for the chat kind only its own types.
    { type: upload.type as ChatFileType, bytes: Buffer.concat(received), filename: name },
    { turns, log: { error: () => undefined } },
  );
}

const files = readdirSync(CORPUS).filter((name) => !NOT_FILES.has(name));

describe('the chat corpus (T086, R-SEC-4, SC-408)', () => {
  it('lists every file of the corpus, and nothing else', () => {
    expect(everyImageListed).toBe(true);
    expect([...files].sort()).toEqual(Object.keys(manifest).sort());
  });

  it('holds a file of every image type the sniffer names', () => {
    const sniffed = new Set(files.map((name) => sniffContentType(bytesOf(name).subarray(0, 64))));
    for (const type of IMAGE_TYPES) expect(sniffed, type).toContain(type);
  });

  it('takes every file, each kept under the type its content decides', async () => {
    const outcomes: Record<string, Expected> = {};
    for (const name of files) {
      const { type, extension } = await storedOf(name);
      outcomes[name] = { type, extension };
    }
    expect(outcomes).toEqual(manifest);
  });

  it('stores a JPEG and a PNG without their metadata, and every other file as it was sent', async () => {
    let cleaned = 0;
    for (const name of files) {
      const { type, bytes } = await storedOf(name);
      if (type === 'image/jpeg' || type === 'image/png') {
        expect(bytesOf(name).includes(METADATA), name).toBe(true);
        expect(bytes.includes(METADATA), name).toBe(false);
        cleaned += 1;
      } else {
        expect(bytes.equals(bytesOf(name)), name).toBe(true);
      }
    }
    expect(cleaned).toBe(4);
  });
});
