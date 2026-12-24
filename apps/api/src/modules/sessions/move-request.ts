// 004:T090 of specs/004-sessions/tasks.md (SRS DEC-132, FR-CANCEL-1 as amended; spec.md FR-456 and
// FR-515 as amended; the notes items 3ب, 3ج, 5, 6, 8, 50ب5; the owner's decisions of 2026-12-09 to
// 2026-12-13, R3 (b) and R4 (a)): the move request's pure rules, each one function read by
// `cancellation.service.ts` under its locks at the database's clock.
//
// THE NOTICE. A request is sent at least `move_request_notice_hours` (12) before the session: one
// sent at the session's start less the notice is admitted, one a millisecond later refused.
//
// THE TIME TO ANSWER (004:T114, SRS DEC-197). The notice is also when the request lapses, so the
// sending takes `move_request_answer_hours` (6) on top of it: the other party has at least that long.
// An earlier new time brings the lapse forward (the notice before it), so on the sending it starts no
// earlier than the later of the lead below and the notice plus the answering time. The student's pick
// on accepting the teacher's request is answered at once, and keeps the lead alone.
//
// THE TIMES (FR-515). The new time is one free occurrence of the teacher's make-up-only times
// (`makeup-options.ts`, DEC-111), read from the moment it is picked (the sending, on the student's
// request; the acceptance, on the teacher's) to the make-up horizon as a make-up's: that moment plus
// `first_session_lead_hours` plus `makeup_time_horizon_days`. An occurrence at or after the session's
// start is a later time, bounded by the window only; one before it is an earlier time and starts at
// least `move_request_earliest_lead_hours` (24) after the picking and not before the end of the
// enrollment's previous session.
//
// THE WEEK (R4 (a)). A party's requests on one enrollment are counted over a rolling 7 days before
// the new one, from the sending, whatever became of them; (004:T114, DEC-197) one that lapsed with no
// answer is not counted, whether or not the sweep has written it `expired` yet.
//
// THE SETTINGS (SRS §3.14, DEC-132): the keys below, each read at its decision (R-MONEY-12).
import { addDays, addHours, addWeeks } from '@ijazah/time';
import { z } from 'zod';

import { programmeEnabled } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';

/** The move request turned on (0 or 1, on): off, a new request is refused `feature_off`. */
export const MOVE_REQUEST_ENABLED_SETTING = 'move_request_enabled';
/** Beside the answering time, the latest a request is sent before its session, and the lapse before the earlier time (hours). */
export const MOVE_REQUEST_NOTICE_SETTING = 'move_request_notice_hours';
/** 004:T114: the least time the other party has to answer (hours; 0 sends until the lapse). */
export const MOVE_REQUEST_ANSWER_SETTING = 'move_request_answer_hours';
/** The hours after the picking before an earlier new time may start. */
export const MOVE_REQUEST_EARLIEST_LEAD_SETTING = 'move_request_earliest_lead_hours';
/** The requests a party sends per enrollment in a rolling week. */
export const MOVE_REQUESTS_PER_WEEK_SETTING = 'move_requests_per_week';

/** The read-site schemas: whole hours and a whole count, each at least one (the registry bounds). */
export const moveRequestHours = z.int().positive();
export const moveRequestsPerWeek = z.int().positive();

/** T114: the notice and the time to answer, which the sending takes together. */
export interface SendingHours {
  readonly noticeHours: number;
  readonly answerHours: number;
}

/**
 * Whether a request may be sent at `at`: at or before the session's start less the notice and (T114)
 * the time to answer.
 */
export function sendableAt(sessionStartsAt: Date, at: Date, hours: SendingHours): boolean {
  const before = hours.noticeHours + hours.answerHours;
  return at.getTime() <= new Date(addHours(sessionStartsAt, -before)).getTime();
}

/** T114: the lead of an earlier new time named on the sending (this file's head, THE TIME TO ANSWER). */
export function sendingLeadHours(
  hours: SendingHours & { readonly earliestLeadHours: number },
): number {
  return Math.max(hours.earliestLeadHours, hours.noticeHours + hours.answerHours);
}

/** The window the new times are read in: from the picking to the lead plus the horizon after it. */
export function moveWindowOf(
  pickedAt: Date,
  hours: { readonly makeupLeadHours: number; readonly horizonDays: number },
): { readonly from: Date; readonly to: Date } {
  return {
    from: pickedAt,
    to: new Date(addDays(new Date(addHours(pickedAt, hours.makeupLeadHours)), hours.horizonDays)),
  };
}

/** Whether an occurrence starting at `startsAt` may be the new time (this file's head, THE TIMES). */
export function movable(
  startsAt: Date,
  bounds: {
    readonly pickedAt: Date;
    readonly sessionStartsAt: Date;
    readonly previousEndsAt: Date | null;
    readonly earliestLeadHours: number;
  },
): boolean {
  if (startsAt.getTime() >= bounds.sessionStartsAt.getTime()) return true;
  if (
    startsAt.getTime() < new Date(addHours(bounds.pickedAt, bounds.earliestLeadHours)).getTime()
  ) {
    return false;
  }
  return bounds.previousEndsAt === null || startsAt.getTime() >= bounds.previousEndsAt.getTime();
}

/** The start of the rolling week a party's requests are counted over at `at` (R4 (a)). */
export function weekOpensAt(at: Date): Date {
  // The days a party's requests are counted over: one week (R4 (a)).
  return new Date(addWeeks(at, -1));
}

/** T114: a party's request as the week's count reads it. */
export interface WeekRequest {
  readonly status: 'pending' | 'accepted' | 'declined' | 'expired' | 'withdrawn';
  readonly createdAt: Date;
  /** Its lapse, `moveRequestLapsesAt`. */
  readonly lapsesAt: Date;
}

/**
 * T114 (DEC-197): when the party may send another request, null for now: the counted ones (every one
 * but a lapse with no answer) at `perWeek` leave the rolling week one by one, seven days after each.
 */
export function nextRequestAt(
  requests: readonly WeekRequest[],
  at: Date,
  perWeek: number,
): Date | null {
  const counted = requests
    .filter(
      ({ status, lapsesAt }) =>
        status !== 'expired' && !(status === 'pending' && lapsesAt.getTime() <= at.getTime()),
    )
    .map(({ createdAt }) => createdAt)
    .sort((a, b) => b.getTime() - a.getTime());
  const leaving = counted[perWeek - 1];
  return leaving === undefined ? null : new Date(addWeeks(leaving, 1));
}

/** Whether the move request is turned on (`move_request_enabled` 1); a missing row fails closed. */
export async function moveRequestOn(settings: SettingsReader): Promise<boolean> {
  return (await settings.read(MOVE_REQUEST_ENABLED_SETTING, programmeEnabled)) === 1;
}
