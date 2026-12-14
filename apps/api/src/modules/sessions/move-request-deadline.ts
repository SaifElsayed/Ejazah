// 004:T090 of specs/004-sessions/tasks.md (SRS DEC-132, FR-CANCEL-3 and FR-CANCEL-4 as amended;
// spec.md FR-458 as amended; the notes items 9, 3ج and 50ب5, «الطلب بيسقط قبل أبكر الموعدين بـ 12
// ساعة»): the move request's lapse, the one function every reader of it calls. A pending request
// lapses `move_request_notice_hours` before the earlier of the session's time and the requested time
// (none yet on the teacher's request, so the session's), and is read as lapsed from that instant
// whether or not `expire-cancellation-requests` has written it: an answer at or after it is refused
// `CANCELLATION_EXPIRED`, the session stays where it is and its held time is freed.
//
// Its readers: `cancellation.service.ts` (the answer's refusal, `sessions.get`'s `answerBy`, the
// request's `expiresAt`), `cancellation-expiry.service.ts` (the sweep), `makeup-options.ts` (a held
// time lapsed holds nothing) and, at the integration of R3, both homes' «مطلوب منك» rows (lane D).
// Computed when read and never stored (R-DB-4); instant arithmetic is `packages/time`'s (R-TIME-1).
import { addHours } from '@ijazah/time';

/**
 * The instant a pending move request lapses: `noticeHours` before the earlier of `sessionStartsAt`
 * and `requestedStartsAt` (null while no time is chosen, the teacher's request). Pure.
 */
export function moveRequestLapsesAt(
  sessionStartsAt: Date,
  requestedStartsAt: Date | null,
  noticeHours: number,
): Date {
  const earlier =
    requestedStartsAt !== null && requestedStartsAt.getTime() < sessionStartsAt.getTime()
      ? requestedStartsAt
      : sessionStartsAt;
  return new Date(addHours(earlier, -noticeHours));
}
