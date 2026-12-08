// T086 of specs/004-sessions: the file an enrollment's chat stores (FR-489, FR-490 as amended on
// 2026-12-08; R-SEC-3, R-SEC-4; ADR 0029). Any type is taken; its content, read by the kernel's guard,
// decides how it is kept:
//
//   - a JPEG or PNG is turned upright and re-encoded with no metadata (no EXIF, so no place or device)
//     by identity's `imageWithoutMetadata` (002:T145), in a turn of the one image line the process
//     hands every route that decodes an image (003:T081), so the process decodes one at a time. One
//     that cannot be read, or declares more pixels than `PHOTO_MAX_INPUT_PIXELS`, is refused
//     `ATTACHMENT_REFUSED`, never stored as it was sent; a full line is refused `RATE_LIMITED`;
//   - a PDF is stored as it was sent;
//   - every other file is stored as it was sent, as `application/octet-stream`, whatever its name: it
//     is served as a download, so nothing a party sends runs in a browser.
//
// The extension names the download only and is never read back: the content's own for a PDF, a JPEG
// and a PNG, else the sent name's when it is one to ten Latin letters and digits, else `bin`.
import { DomainError } from '../../platform/errors/domain-error.js';
import type { ChatFileType } from '../../platform/guards/upload.middleware.js';
import type { Logger } from '../../platform/logging/logger.js';
import { imageWithoutMetadata, type PhotoTurns } from '../identity/index.js';

/** Why a chat file was refused: the one refusal of content, a photo that cannot be cleaned. */
export type AttachmentRefusal = 'image_unreadable';

/** `ATTACHMENT_REFUSED`, with the cause the route logs; the client sees the code and message only. */
export class AttachmentRefusedError extends DomainError {
  constructor(
    readonly refusal: AttachmentRefusal,
    cause: unknown,
  ) {
    super('ATTACHMENT_REFUSED', undefined, { cause });
  }
}

/** A file as the party sent it, its type decided by its content. */
export interface SentChatFile {
  readonly type: ChatFileType;
  readonly bytes: Buffer;
  /** The name it was sent under, read for its extension alone. */
  readonly filename: string;
}

/** The file to store: its type, its bytes and its key's extension. */
export interface ChatFile {
  readonly type: ChatFileType;
  readonly bytes: Buffer;
  readonly extension: string;
}

export interface ChatFileDependencies {
  /** The process's one image line, shared with the photos and the signature routes. */
  readonly turns: Pick<PhotoTurns, 'take'>;
  readonly log: Pick<Logger, 'error'>;
}

const EXTENSION_OF = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
} as const;

/** The sent name's extension, when it is one a key may end with. */
const SENT_EXTENSION = /\.([a-z0-9]{1,10})$/;

function extensionOf({ type, filename }: SentChatFile): string {
  if (type !== 'application/octet-stream') return EXTENSION_OF[type];
  return SENT_EXTENSION.exec(filename.toLowerCase())?.[1] ?? 'bin';
}

/** The photo without its metadata, in its turn. */
async function cleaned(
  type: 'image/jpeg' | 'image/png',
  bytes: Buffer,
  { turns, log }: ChatFileDependencies,
): Promise<Buffer> {
  try {
    return await turns.take(() => imageWithoutMetadata(type, bytes, log));
  } catch (error: unknown) {
    if (error instanceof DomainError && error.code === 'VALIDATION_FAILED') {
      throw new AttachmentRefusedError('image_unreadable', error);
    }
    throw error;
  }
}

/** The file to store for the one sent; refused when it is a photo that cannot be cleaned. */
export async function chatFileOf(
  sent: SentChatFile,
  dependencies: ChatFileDependencies,
): Promise<ChatFile> {
  const { type, bytes } = sent;
  const kept =
    type === 'image/jpeg' || type === 'image/png'
      ? await cleaned(type, bytes, dependencies)
      : bytes;
  return { type, bytes: kept, extension: extensionOf(sent) };
}
