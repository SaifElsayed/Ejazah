// T104: upload content sniffing (FR-044, R-SEC-4; research R-16; contracts/kernel.md "Guards
// applied by default"). Every upload's type is decided by its leading bytes, before the file is
// written anywhere.
//
// THE DECLARATION IS DISCARDED, NOT COMPARED (research R-16). Neither function below takes a
// filename, an extension or a declared content type, so there is no code path where a client's
// claim decides anything, not even when it happens to agree with the content. An upload whose
// bytes match no known signature has no type, and a path that accepts only known types refuses it.
//
// THE SIGNATURES are the WHATWG MIME Sniffing Standard's (https://mimesniff.spec.whatwg.org/, §6.1
// "Matching an image type pattern" and the PDF pattern of §7.1), plus two image families it does
// not list and phones produce: TIFF, and the HEIF family (HEIC, AVIF), read from the brands of an
// ISO base media file's first `ftyp` box (ISO/IEC 14496-12, 23008-12). Recognising every image a
// phone can send is what lets a path tell an image by its content.
//
// THE BODY IS STREAMED. `sniffUpload` reads only the leading bytes it needs from the stream and
// hands back a body that replays them, then the rest, unchanged, so the file is never held whole
// here.
//
// THE UPLOAD KINDS (T020, FR-151, research R-109; specs/002-identity/contracts/public-pages.md
// "The uploads route"). A route names the kind of what it takes, and the kind decides the types:
// `identity` and `credential` are PDF only, `photo` JPEG and PNG. `acceptUploadOfKind` is what the
// uploads route puts in front of storage: it counts the uploader under `rate_limit_upload` first,
// reads `upload_max_bytes` through the settings reader (FR-034: never a constant, and a missing
// setting fails closed), decides the type by content as above, and hands back a body that refuses
// the file as it streams past the limit, with the kernel's one error shape (413
// `PAYLOAD_TOO_LARGE`), so an oversized file is never held or stored whole either.
import { Buffer } from 'node:buffer';
import { z } from 'zod';
import { DomainError } from '../errors/domain-error.js';
import type { RateLimiter, RateLimitKey } from './rate-limit.guard.js';
import type { SettingsReader } from '../settings/settings-reader.js';

/** The types content sniffing can recognise. */
export type SniffedType =
  | 'application/pdf'
  | 'image/avif'
  | 'image/bmp'
  | 'image/gif'
  | 'image/heic'
  | 'image/heif'
  | 'image/jpeg'
  | 'image/png'
  | 'image/tiff'
  | 'image/webp'
  | 'image/x-icon';

/**
 * How an enrollment's chat keeps a file (T086 of specs/004-sessions; R-SEC-4 as amended, ADR 0029): a
 * PDF, a JPEG and a PNG as what their content is, every other file as a download.
 */
export type ChatFileType =
  'application/pdf' | 'image/jpeg' | 'image/png' | 'application/octet-stream';

/** The types an upload kind may accept: what sniffing recognises, and the `chat` kind's. */
export type AcceptedType = SniffedType | ChatFileType;

/** An upload once its leading bytes are read: its type, or none, and the whole body to store. */
export interface SniffedUpload<TType extends AcceptedType | undefined = SniffedType | undefined> {
  readonly type: TType;
  readonly body: AsyncIterable<Uint8Array>;
}

// Enough for every signature below, the longest being an `ftyp` box with its compatible brands.
const HEAD_BYTES = 64;

/** A pattern at offset 0; `undefined` matches any byte (the WHATWG pattern mask). */
type Pattern = ReadonlyArray<number | undefined>;

const ascii = (text: string): Pattern => [...Buffer.from(text, 'latin1')];
const any = (count: number): Pattern => Array.from({ length: count }, () => undefined);

const signatures: ReadonlyArray<readonly [Pattern, SniffedType]> = [
  [ascii('%PDF-'), 'application/pdf'],
  [[0x00, 0x00, 0x01, 0x00], 'image/x-icon'],
  [[0x00, 0x00, 0x02, 0x00], 'image/x-icon'],
  [ascii('BM'), 'image/bmp'],
  [ascii('GIF87a'), 'image/gif'],
  [ascii('GIF89a'), 'image/gif'],
  [[...ascii('RIFF'), ...any(4), ...ascii('WEBPVP')], 'image/webp'],
  [[0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a], 'image/png'],
  [[0xff, 0xd8, 0xff], 'image/jpeg'],
  [[...ascii('II'), 0x2a, 0x00], 'image/tiff'],
  [[...ascii('MM'), 0x00, 0x2a], 'image/tiff'],
];

function matches(head: Uint8Array, pattern: Pattern): boolean {
  return (
    head.byteLength >= pattern.length &&
    pattern.every((expected, index) => expected === undefined || head[index] === expected)
  );
}

const avifBrands = new Set(['avif', 'avis']);
const heicBrands = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs']);
const heifBrands = new Set(['mif1', 'msf1']);

/** The image type an ISO base media file's `ftyp` brands name, if any. */
function isoImageType(head: Uint8Array): SniffedType | undefined {
  const bytes = Buffer.from(head.buffer, head.byteOffset, head.byteLength);
  if (bytes.byteLength < 12 || bytes.toString('latin1', 4, 8) !== 'ftyp') return undefined;
  const boxEnd = Math.min(bytes.readUInt32BE(0), bytes.byteLength);
  // The major brand, then the compatible brands after the four-byte minor version.
  const brands = [bytes.toString('latin1', 8, 12)];
  for (let offset = 16; offset + 4 <= boxEnd; offset += 4) {
    brands.push(bytes.toString('latin1', offset, offset + 4));
  }
  if (brands.some((brand) => avifBrands.has(brand))) return 'image/avif';
  if (brands.some((brand) => heicBrands.has(brand))) return 'image/heic';
  if (brands.some((brand) => heifBrands.has(brand))) return 'image/heif';
  return undefined;
}

/** The type the leading bytes of a file show, or `undefined` when they match no signature. */
export function sniffContentType(head: Uint8Array): SniffedType | undefined {
  for (const [pattern, type] of signatures) {
    if (matches(head, pattern)) return type;
  }
  return isoImageType(head);
}

async function* replay(
  head: readonly Uint8Array[],
  rest: AsyncIterator<Uint8Array> | undefined,
): AsyncIterable<Uint8Array> {
  yield* head;
  if (rest === undefined) return;
  for (let next = await rest.next(); next.done !== true; next = await rest.next()) {
    yield next.value;
  }
}

/** Reads the leading bytes of `body` and decides its type; the body handed back is the whole file. */
export async function sniffUpload(body: AsyncIterable<Uint8Array>): Promise<SniffedUpload> {
  const source = body[Symbol.asyncIterator]();
  const head: Uint8Array[] = [];
  let length = 0;
  let ended = false;
  while (length < HEAD_BYTES) {
    const next = await source.next();
    if (next.done === true) {
      ended = true;
      break;
    }
    head.push(next.value);
    length += next.value.byteLength;
  }
  const leading = Buffer.concat(head).subarray(0, HEAD_BYTES);
  return { type: sniffContentType(leading), body: replay(head, ended ? undefined : source) };
}

/**
 * The kinds of upload, and the sniffed types each admits (FR-151). T038 of specs/004-sessions adds
 * `chat`, which since its T086 refuses no type (`acceptChatUpload` below): its list is the types it
 * keeps as what they are.
 * T003 of specs/005-certification adds `signature`, the teacher's signature (FR-601, R-411): a PNG or a
 * JPEG by its content, as the photo is, whatever its name (R-SEC-4).
 */
export type UploadKind = 'identity' | 'credential' | 'photo' | 'chat' | 'signature';

export const uploadKinds: Readonly<Record<UploadKind, readonly SniffedType[]>> = {
  identity: ['application/pdf'],
  credential: ['application/pdf'],
  photo: ['image/jpeg', 'image/png'],
  chat: ['application/pdf', 'image/jpeg', 'image/png'],
  signature: ['image/jpeg', 'image/png'],
};

/**
 * The `chat` kind's decision on `body` (T086 of specs/004-sessions; FR-489, FR-490 as amended on
 * 2026-12-08; R-SEC-4, ADR 0029): no type is refused. A PDF, a JPEG and a PNG are kept as what their
 * content is; every other file, text and an SVG among them, as `application/octet-stream`.
 */
async function acceptChatUpload(
  body: AsyncIterable<Uint8Array>,
): Promise<SniffedUpload<ChatFileType>> {
  const upload = await sniffUpload(body);
  switch (upload.type) {
    case 'application/pdf':
    case 'image/jpeg':
    case 'image/png':
      return { type: upload.type, body: upload.body };
    default:
      return { type: 'application/octet-stream', body: upload.body };
  }
}

/**
 * The most pixels (width × height) a profile photo may declare before it is decoded (T145; the
 * owner's decision of 2026-11-02). The photos route turns and re-encodes the photo to drop its
 * metadata, and turning it a quarter holds the whole image decoded (3 bytes a pixel for a JPEG,
 * 4 for a PNG with alpha, 8 at 16 bits) beside the buffers `sharp` decodes and encodes through.
 * `upload_max_bytes` (10 MiB) does not bound that, since a small file can declare any size (a
 * one-colour PNG compresses a thousandfold), and `sharp`'s own default (0x3FFF², 268 million
 * pixels) would let one upload hold gigabytes. 8192 × 6144 is the largest 4:3 frame of the 50 MP
 * sensors phones ship and admits every default output (12 MP, 24 MP on recent iPhones) and the
 * full-resolution modes (48 MP iPhone, 50 MP Android). One photo at the bound, measured on PR
 * #117's review, takes about 318 MB to process as an upright JPEG, about 435 MB as a JPEG with
 * Orientation 6 and about 551 MB as a 16-bit PNG with Orientation 6; hence one at a time
 * (`PHOTOS_PROCESSED_AT_ONCE`, T073). A 108 or 200 MP original is refused, and its JPEG is
 * usually over 10 MiB already at a camera's quality. Here, in the kernel, as the kinds are: a
 * constant in module code is refused by the magic-number gate (FR-034).
 */
export const PHOTO_MAX_INPUT_PIXELS = 8192 * 6144;

/**
 * The long edge, in pixels, a profile photo is stored at (002:T216, the owner's decision 16 of
 * 2026-12-16): the largest it is shown at on a dense screen. A smaller photo is never enlarged.
 */
export const PROFILE_PHOTO_EDGE_PIXELS = 512;

/**
 * How many photos one process decodes together (T073; the owner's decision of 2026-11-02): one,
 * since one at the bound costs up to about 551 MB (above). The rest wait their turn in order.
 */
export const PHOTOS_PROCESSED_AT_ONCE = 1;

/**
 * How long a photo may wait for its turn before it is refused with `RATE_LIMITED` (T073). One at
 * the bound takes about a second to process on a developer's machine (measured at 0.5 to 1.1 s),
 * so 30 seconds lets a line of a dozen or more through on a slower server, and leaves the phone's
 * upload timeout (`UPLOAD_TIMEOUT_MS`, 120 s, with the upload itself in it) room to read the
 * refusal rather than abort. A constant beside the bound, as the bound is, not a `settings` row:
 * both are what one process can hold, set with the server's memory, not a rule of the platform.
 */
export const PHOTO_TURN_WAIT_MS = 30_000;

/**
 * How long one image may be processed (T081; the owner's decision of 2026-12-08): `sharp` is asked to
 * stop it there, so a decode that does not end gives its turn back, and one still running is logged
 * (`onPhotoOverTime`). 50 MP photos measured 0.3 to 2.5 s, one core among them, so ten seconds refuse
 * no real photo on a slower server. `.timeout` is checked while the output is written: a photo its
 * EXIF turns is decoded before that, so it does not stop every decode (the note under T081).
 * A constant, not a `settings` row: it protects the process, and a lower value would refuse photos.
 */
export const PHOTO_PROCESSING_TIMEOUT_SECONDS = 10;

/**
 * The most uploads that wait for a turn (T081; the owner's decision of 2026-12-08): each holds its
 * whole file in memory while it waits, ten of `upload_max_bytes` (10 MiB) about 100 MB; the next is
 * refused at once with `RATE_LIMITED`. A constant, not a `settings` row: what one process can hold.
 */
export const PHOTO_TURNS_WAITING_MAX = 10;

const SECOND_MS = 1000;

/**
 * Calls `over` once, the moment an image begun now passes `PHOTO_PROCESSING_TIMEOUT_SECONDS`, unless
 * what it answers is called first (T081). It only tells: it stops nothing and gives no turn back,
 * since a decode still running may still hold its memory (T073).
 */
export function onPhotoOverTime(over: () => void): () => void {
  const timer = setTimeout(over, PHOTO_PROCESSING_TIMEOUT_SECONDS * SECOND_MS);
  return () => clearTimeout(timer);
}

/** The settings key of the largest file accepted (SRS §3.14, NFR-SEC-9). */
export const UPLOAD_MAX_BYTES_SETTING = 'upload_max_bytes';

/** The settings key of the per-user upload limit (contracts/README.md "Rate limits"). */
export const UPLOAD_RATE_LIMIT = 'rate_limit_upload' satisfies RateLimitKey;

/** The `upload_max_bytes` setting's schema: whole bytes, at least one. */
export const uploadMaxBytes = z.int().positive();

/** What the kinds' guard reads its limits from. */
export interface UploadGuard {
  readonly settings: SettingsReader;
  readonly rateLimiter: RateLimiter;
}

export interface UploadOfKind {
  readonly kind: UploadKind;
  /** The uploader, as the server resolved it; the subject of the per-user limit. */
  readonly uploaderId: string;
  readonly body: AsyncIterable<Uint8Array>;
  /** The request's declared length, when it has one: refused before a byte is read if over. */
  readonly declaredLength?: number;
}

function tooLarge(): DomainError {
  return new DomainError('PAYLOAD_TOO_LARGE', 'The file is larger than allowed.');
}

/** `body` up to `limit` bytes; the chunk that crosses it is refused and nothing after it is read. */
async function* within(body: AsyncIterable<Uint8Array>, limit: number): AsyncIterable<Uint8Array> {
  let total = 0;
  for await (const chunk of body) {
    total += chunk.byteLength;
    if (total > limit) throw tooLarge();
    yield chunk;
  }
}

/**
 * The upload a route of `kind` accepts: counted, bounded by the setting, typed by content. The
 * body handed back is the whole file, refused as it streams once it passes the limit.
 */
export async function acceptUploadOfKind(
  { settings, rateLimiter }: UploadGuard,
  { kind, uploaderId, body, declaredLength }: UploadOfKind,
): Promise<SniffedUpload<AcceptedType>> {
  // The uploader the route authenticated, as a user (T062); the route's fixed name as the procedure.
  await rateLimiter.check(
    UPLOAD_RATE_LIMIT,
    { kind: 'user', userId: uploaderId },
    `uploads.${kind}`,
  );
  const limit = await settings.read(UPLOAD_MAX_BYTES_SETTING, uploadMaxBytes);
  if (declaredLength !== undefined && declaredLength > limit) throw tooLarge();
  // T086 of specs/004-sessions: the chat kind admits any type (above); every other kind admits the
  // sniffed types its list names and nothing else.
  const upload =
    kind === 'chat' ? await acceptChatUpload(body) : await acceptUpload(body, uploadKinds[kind]);
  return { type: upload.type, body: within(upload.body, limit) };
}

/** The upload, when its content is one of `accepted`; otherwise refused as a validation failure. */
export async function acceptUpload<TType extends SniffedType>(
  body: AsyncIterable<Uint8Array>,
  accepted: readonly TType[],
): Promise<SniffedUpload<TType>> {
  const upload = await sniffUpload(body);
  const type = upload.type;
  if (type === undefined || !(accepted as readonly SniffedType[]).includes(type)) {
    throw new DomainError('VALIDATION_FAILED', 'This type of file is not accepted.');
  }
  return { type: type as TType, body: upload.body };
}
