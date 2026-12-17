// T024: `POST /uploads/photos` (public-pages.md "The uploads route"; decision 46, R-API-6). The
// profile photo of either role is the identity module's: behind the user bearer, admitting the
// standings the profile editor admits (not suspended, not banned, FR-137), a JPEG or PNG decided
// by content through T020's guard is stored through the storage port under a server-minted key,
// `users.photo_key` is written through this module's own repository, the photo it replaces is
// removed from storage, and the answer is a signed link living `document_link_ttl_seconds`, the
// same link `account.me` answers as `photoUrl`. The key is plain in its column: a photo is not an
// identity document (R-DB-8 names the document key), and the column is served only through a
// signed link (R-SEC-3).
//
// T145 (the owner's decision of 2026-11-02): the photo is stored without its metadata, since its
// EXIF can carry where it was taken and the device. `sharp` turns it upright by its EXIF
// orientation first (`rotate()` with no angle), then re-encodes it in its own type, JPEG as JPEG
// and PNG as PNG; asked for no metadata, it writes none (no EXIF, XMP, IPTC, ICC, nor a PNG's text
// chunks). Its header is read first, and a photo declaring more than `PHOTO_MAX_INPUT_PIXELS` is
// refused before a pixel is decoded; the decoder carries the same bound. A file `sharp` cannot
// read is refused as the kinds guard refuses a type, `VALIDATION_FAILED`. Either refusal comes
// before `storage.put`, so nothing is stored and the previous photo stays.
//
// T073 (PR #117's review; the owner's decision of 2026-11-02): one photo at the bound holds up to
// about 551 MB while it is processed, so the route processes `PHOTOS_PROCESSED_AT_ONCE` (one)
// at a time through `PhotoTurns`, from reading the header to the re-encoded bytes; a request
// waiting longer than `PHOTO_TURN_WAIT_MS` for its turn is refused with `RATE_LIMITED`, before
// anything is stored. `sharp`'s operation cache is off for the process, set here, the one place
// that uses `sharp`: a photo is processed once, so a cached one only holds memory.
//
// T081 (PR #119's review; the owner's decisions of 2026-12-08): `sharp` is asked to stop an image at
// `PHOTO_PROCESSING_TIMEOUT_SECONDS`, refused `VALIDATION_FAILED` as an unreadable one is, and its
// turn given back. An image still running then writes one error line of its size and type, though
// `sharp` may never stop it (the note under T081); the turn stays with it, since it may still hold its
// memory. A refused upload writes one info line: the uploader, the code, and which of the line's and
// the time's refusals it was (`imageRefusalFields`).
//
// T216 (the owner's decision 16 of 2026-12-16; night review N7): the photo is scaled, in that same
// turn, to `PROFILE_PHOTO_EDGE_PIXELS` on its long edge, its shape kept and never enlarged; the chat's
// documents and the teacher's signature share the strip and keep their size. A photo whose key could
// not be written is removed from storage again, since no row would ever name it.
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { DomainError } from '../../platform/errors/domain-error.js';
import {
  onPhotoOverTime,
  PHOTO_MAX_INPUT_PIXELS,
  PHOTO_PROCESSING_TIMEOUT_SECONDS,
  PHOTO_TURN_WAIT_MS,
  PHOTO_TURNS_WAITING_MAX,
  PHOTOS_PROCESSED_AT_ONCE,
  PROFILE_PHOTO_EDGE_PIXELS,
  type SniffedType,
} from '../../platform/guards/upload.middleware.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { StoragePort } from '../../platform/ports/storage/storage.port.js';
import { DOCUMENT_LINK_TTL_SETTING, documentLinkTtl } from '../../platform/settings/keys.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { NodeHandler } from '../../platform/web/route.js';
import {
  type RefusedUpload,
  uploadRoute,
  type UploadRouteDependencies,
} from '../../surfaces/upload-route.js';
import { imageRefusalFields, ImageRefusedError, PhotoTurns } from './photo-turns.js';

sharp.cache(false);

/** Where the photos route is served (public-pages.md). */
export const PHOTOS_UPLOAD_PATH = '/uploads/photos';

/** What the route asks of the identity repository. */
export interface PhotoWriter {
  /** Sets the user's photo key; answers the key it replaced, when there was one. */
  replacePhotoKey(userId: string, key: string): Promise<string | null>;
}

export interface PhotoUploadDependencies extends UploadRouteDependencies {
  readonly storage: Pick<StoragePort, 'put' | 'remove' | 'temporaryLink'>;
  readonly settings: SettingsReader;
  readonly users: PhotoWriter;
  /** The turns the photos are processed in; the route builds its own, one at a time, by default. */
  readonly turns?: PhotoTurns;
}

/** libvips' words for a pipeline `sharp`'s `.timeout` stopped (`sharp`, `src/common.cc`). */
const STOPPED_ON_TIME = /\btimeout: \d+% complete/;

function unreadable(cause: unknown): DomainError {
  const message = 'The image cannot be read.';
  if (cause instanceof Error && STOPPED_ON_TIME.test(cause.message)) {
    return new ImageRefusedError('VALIDATION_FAILED', message, 'processing_timed_out', { cause });
  }
  return new DomainError('VALIDATION_FAILED', message, { cause });
}

/**
 * The photo upright, re-encoded in its own type, with no metadata (T145), its long edge at most
 * `edge` when one is given (T216). Past its time, one error line of its size and type, written once
 * and only written (T081).
 */
export async function withoutMetadata(
  type: SniffedType,
  bytes: Buffer,
  log: Pick<Logger, 'error'>,
  edge?: number,
): Promise<Buffer> {
  const ended = onPhotoOverTime(() => {
    log.error(
      { bytes: bytes.byteLength, type, reason: 'processing_over_time' },
      'An image is still being processed past its time limit',
    );
  });
  try {
    return await stripped(type, bytes, edge);
  } finally {
    ended();
  }
}

/**
 * A stored photo scaled to its display size as the route now stores one, or null when it is already
 * within it (T216): for `scripts/ops/scale-photos.ts`, the photos stored before.
 */
export async function photoAtDisplaySize(
  type: SniffedType,
  bytes: Buffer,
  log: Pick<Logger, 'error'>,
): Promise<Buffer | null> {
  const { width, height } = await sizeOf(bytes);
  return Math.max(width, height) <= PROFILE_PHOTO_EDGE_PIXELS
    ? null
    : withoutMetadata(type, bytes, log, PROFILE_PHOTO_EDGE_PIXELS);
}

async function sizeOf(bytes: Buffer): Promise<{ readonly width: number; readonly height: number }> {
  return sharp(bytes)
    .metadata()
    .catch((error: unknown) => {
      throw unreadable(error);
    });
}

async function stripped(type: SniffedType, bytes: Buffer, edge?: number): Promise<Buffer> {
  const { width, height } = await sizeOf(bytes);
  if (width * height > PHOTO_MAX_INPUT_PIXELS) {
    throw new DomainError('VALIDATION_FAILED', 'The image has more pixels than allowed.');
  }
  const upright = sharp(bytes, { limitInputPixels: PHOTO_MAX_INPUT_PIXELS })
    .timeout({ seconds: PHOTO_PROCESSING_TIMEOUT_SECONDS })
    .rotate();
  const sized =
    edge === undefined
      ? upright
      : upright.resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true });
  return (type === 'image/png' ? sized.png() : sized.jpeg()).toBuffer().catch((error: unknown) => {
    throw unreadable(error);
  });
}

/** One line per refused upload: the uploader, the code and its reason (T081). */
function logRefusal(error: unknown, { uploader, log }: RefusedUpload): void {
  log.info({ userId: uploader.userId, ...imageRefusalFields(error) }, 'A photo upload was refused');
}

export function photoUploadRoute({
  storage,
  settings,
  users,
  turns = new PhotoTurns({
    atOnce: PHOTOS_PROCESSED_AT_ONCE,
    waitMs: PHOTO_TURN_WAIT_MS,
    waitingMax: PHOTO_TURNS_WAITING_MAX,
  }),
  ...dependencies
}: PhotoUploadDependencies): NodeHandler {
  const { log } = dependencies;
  return uploadRoute(dependencies, {
    kindOf: () => 'photo' as const,
    refuses: ['suspended', 'banned'],
    refused: logRefusal,
    handle: async ({ uploader, type, bytes }) => {
      const stored = await turns.take(() =>
        withoutMetadata(type, bytes, log, PROFILE_PHOTO_EDGE_PIXELS),
      );
      const extension = type === 'image/png' ? 'png' : 'jpg';
      const key = `photos/${uploader.userId}/${randomUUID()}.${extension}`;
      await storage.put(key, stored, type);
      let previous: string | null;
      try {
        previous = await users.replacePhotoKey(uploader.userId, key);
      } catch (error: unknown) {
        await storage.remove(key).catch(() => {
          // An orphan file: named by its owner alone, never its key (R-SEC-2).
          log.warn(
            { userId: uploader.userId },
            'A refused photo could not be removed from storage',
          );
        });
        throw error;
      }
      if (previous !== null && previous !== key) {
        await storage.remove(previous).catch((error: unknown) => {
          // T150: no row names the file any more, so the account's deletion never erases it; named
          // by its owner alone, never its key (R-SEC-2).
          log.warn(
            { userId: uploader.userId, reason: error instanceof Error ? error.name : 'unknown' },
            'A replaced photo could not be removed from storage',
          );
        });
      }
      const ttl = await settings.read(DOCUMENT_LINK_TTL_SETTING, documentLinkTtl);
      return { photoUrl: await storage.temporaryLink(key, ttl) };
    },
  });
}
