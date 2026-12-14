// T045 of specs/004-sessions (FR-488 to FR-491; contracts/app-surface.md, `chat`): the words a failed
// send or file says. The chat's own refusals in its own words: `CHAT_CLOSED` (the enrollment has
// ended, or is not confirmed), and T087's: a file over the limit (the phone's check or the server's
// `PAYLOAD_TOO_LARGE`), `ATTACHMENT_REFUSED` (a JPEG or PNG the server could not read), the
// attachments switch off (`CONFLICT`, cause `feature_off`) and the camera refused; every other
// failure through `genericErrorKey`, so a `RATE_LIMITED` answer reads «طلبات كثيرة…» (T065, the
// owner's decision of 2026-11-06).
// R3 T094 (FR-518): a message refused while a block stands (`FORBIDDEN`, cause `chat_blocked`) in the
// neutral words the blocked party sees, which never tell of a block.
import { errorCodeOf, errorDetailsOf } from '../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../lib/error-message';
import { CameraRefused } from '../../../lib/files';

/** A picked file over `uploadMaxBytes`. */
export class FileTooLarge extends Error {}

/** R3 T094: the refusal of a message while a block stands on the chat. */
export function isChatBlocked(error: unknown): boolean {
  return (
    errorCodeOf(error) === 'FORBIDDEN' &&
    errorDetailsOf(error).some((detail) => detail.code === 'chat_blocked')
  );
}

export function chatErrorMessage(error: unknown): ErrorMessage {
  const code = errorCodeOf(error);
  if (code === 'CHAT_CLOSED') return { key: 'chat.thread.closed' };
  if (isChatBlocked(error)) return { key: 'chat.block.unavailable' };
  if (code === 'PAYLOAD_TOO_LARGE' || error instanceof FileTooLarge) {
    return { key: 'chat.thread.tooLarge' };
  }
  if (
    code === 'CONFLICT' &&
    errorDetailsOf(error).some((detail) => detail.code === 'feature_off')
  ) {
    return { key: 'chat.thread.attachmentsOff' };
  }
  if (error instanceof CameraRefused) return { key: 'common.state.cameraRefused' };
  if (code === 'ATTACHMENT_REFUSED') return { key: 'chat.thread.refused' };
  return genericErrorKey(error, 'common.state.actionError');
}
