// 003:T105 (SRS DEC-89): the words «تحويلات المعلمين» says, each by what the server answered: a
// release's part and state, a closing case's reason (the cases page's own words), and a refused
// «تم الصرف» by its code: `NOT_FOUND`, `CONFLICT` with `already_marked` (another key's conflict is
// the panel's reused-key words), and `RATE_LIMITED` with when to try again through T058's
// `errorMessageKey`, which keeps the generic words for any other failure. A refused «التراجع عن
// الصرف» likewise: `NOT_FOUND`, `CONFLICT` with `not_marked`, `RATE_LIMITED`.
// 006:T032 (B-FA; SRS DEC-120, FR-762): «تم الصرف» refused `cancelled` on a cancelled excused release;
// «صرف بعذر» and its cancel refused by each of their causes.
import type { ShareReleaseMilestone, ShareReleaseState } from '@ijazah/contracts';

import type { StatusTone } from '../../design/components';
import type { MessageKey } from '../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../lib/client';
import { type ErrorMessage, errorMessageKey } from '../../lib/error-message';
import { REASON } from '../cases/words';

export const PART: Readonly<Record<ShareReleaseMilestone, MessageKey>> = {
  recitation_end: 'admin.money.payouts.part.recitationEnd',
  ijazah_half: 'admin.money.payouts.part.ijazahHalf',
  ijazah_end: 'admin.money.payouts.part.ijazahEnd',
  teacher_dropout: 'admin.money.payouts.part.teacherDropout',
  student_complaint_close: 'admin.money.payouts.part.studentComplaintClose',
  // 006:T001 (B-P1, the labels the owner approved 2026-11-22): the programme's two parts.
  assessment: 'admin.money.payouts.part.assessment',
  programme_stopped: 'admin.money.payouts.part.programmeStopped',
  // 003:T125 (SRS DEC-104, Q-3 (a)): an administrator's direct end, a deletion, a gender correction.
  direct_end: 'admin.money.payouts.part.directEnd',
  // 006:T032 (SRS DEC-120; the owner's «موافق الباقي» of 2026-12-01): an excused release on a
  // recitation teacher's dropout.
  dropout_excused: 'admin.money.payouts.part.dropoutExcused',
};

export const STATE: Readonly<
  Record<ShareReleaseState, { readonly label: MessageKey; readonly tone: StatusTone }>
> = {
  held: { label: 'admin.money.payouts.state.held', tone: 'neutral' },
  due: { label: 'admin.money.payouts.state.due', tone: 'warning' },
  paid: { label: 'admin.money.payouts.state.paid', tone: 'success' },
};

/** A closing case's reason in the cases page's words; one the panel does not know, «سبب آخر». */
export function caseReasonLabel(reason: string): MessageKey {
  return Object.hasOwn(REASON, reason)
    ? REASON[reason as keyof typeof REASON]
    : 'admin.money.payouts.detail.reasonOther';
}

/** The words of a refused «تم الصرف». */
export function markFailure(error: unknown): ErrorMessage {
  switch (errorCodeOf(error)) {
    case 'NOT_FOUND':
      return { key: 'admin.money.payouts.mark.refused.notFound' };
    case 'CONFLICT':
      return { key: conflictWords(error, MARK_REFUSED) };
    default:
      return errorMessageKey(error, 'admin.dialogs.submitError');
  }
}

/** 006:T065 (FR-813): the refusal of an amount that is no longer the release's. */
export const AMOUNT_CHANGED = 'admin.money.payouts.mark.refused.amountChanged' satisfies MessageKey;

const MARK_REFUSED: Readonly<Record<string, MessageKey>> = {
  amount_changed: AMOUNT_CHANGED,
  already_marked: 'admin.money.payouts.mark.refused.alreadyMarked',
  cancelled: 'admin.money.payouts.mark.refused.cancelled',
  // 003:T120: a matter opened on its enrollment, or the teacher left the ijazah programme.
  waits_for_case: 'admin.money.payouts.mark.refused.waitsForCase',
  withdrawn: 'admin.money.payouts.mark.refused.withdrawn',
  // 004:T113: a ruling corrected since left the half with fewer than half of its sessions.
  half_not_reached: 'admin.money.payouts.mark.refused.halfNotReached',
};

/** A `CONFLICT`'s words by its cause; another key's conflict, the panel's reused-key words. */
function conflictWords(error: unknown, refused: Readonly<Record<string, MessageKey>>): MessageKey {
  const known = errorDetailsOf(error).find(({ code }) => Object.hasOwn(refused, code));
  return known === undefined ? 'admin.shared.keyReused' : (refused[known.code] as MessageKey);
}

/** 006:T032: «صرف بعذر»'s refusals (`payoutsAddExcusedInput`), each by its cause. */
const ADD_EXCUSED_REFUSED: Readonly<Record<string, MessageKey>> = {
  not_recitation: 'admin.money.payouts.excuse.refused.notRecitation',
  not_teacher_dropout: 'admin.money.payouts.excuse.refused.notTeacherDropout',
  above_cap: 'admin.money.payouts.excuse.refused.aboveCap',
  excused_live: 'admin.money.payouts.excuse.refused.excusedLive',
  amount_invalid: 'admin.money.payouts.excuse.refused.amountInvalid',
  // 006:T065 (FR-813): the cap is not known while what the sessions taken brought is not recorded.
  egp_awaited: 'admin.money.payouts.excuse.refused.egpAwaited',
};

/** 006:T032: the cancel's refusals (`payoutsCancelExcusedInput`), each by its cause. */
const CANCEL_EXCUSED_REFUSED: Readonly<Record<string, MessageKey>> = {
  not_excused: 'admin.money.payouts.cancelExcuse.refused.notExcused',
  already_marked: 'admin.money.payouts.cancelExcuse.refused.alreadyMarked',
  cancelled: 'admin.money.payouts.cancelExcuse.refused.cancelled',
};

/** The words of a refused «صرف بعذر». */
export function addExcusedFailure(error: unknown): ErrorMessage {
  switch (errorCodeOf(error)) {
    case 'NOT_FOUND':
      return { key: 'admin.money.payouts.excuse.refused.notFound' };
    case 'CONFLICT':
      return { key: conflictWords(error, ADD_EXCUSED_REFUSED) };
    default:
      return errorMessageKey(error, 'admin.dialogs.submitError');
  }
}

/** The words of a refused «إلغاء الصرف بعذر». */
export function cancelExcusedFailure(error: unknown): ErrorMessage {
  switch (errorCodeOf(error)) {
    case 'NOT_FOUND':
      return { key: 'admin.money.payouts.mark.refused.notFound' };
    case 'CONFLICT':
      return { key: conflictWords(error, CANCEL_EXCUSED_REFUSED) };
    default:
      return errorMessageKey(error, 'admin.dialogs.submitError');
  }
}

/** The words of a refused «التراجع عن الصرف». */
export function unmarkFailure(error: unknown): ErrorMessage {
  switch (errorCodeOf(error)) {
    case 'NOT_FOUND':
      return { key: 'admin.money.payouts.unmark.refused.notFound' };
    case 'CONFLICT':
      return {
        key: errorDetailsOf(error).some(({ code }) => code === 'not_marked')
          ? 'admin.money.payouts.unmark.refused.notMarked'
          : 'admin.shared.keyReused',
      };
    default:
      return errorMessageKey(error, 'admin.dialogs.submitError');
  }
}
