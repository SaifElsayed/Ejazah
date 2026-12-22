// 002:T247 (batch DC-B; SRS DEC-118 as amended; the owner's answers of 2026-12-19 and 2026-12-22; the
// notes of T247): the instant a «did not happen» claim's answer closes, the one function every reader
// of it calls: the claim, the answer, `sessions.get` and the home (`waitingClaimOf`), the outcome
// booking holds for the claim (`claimHolds`) and the new time's hold (`makeup-options.ts`).
//
// The answer closes `assessment_not_held_answer_hours` (48) after the claim, and for a claim asking
// for a new time `first_session_lead_hours` (12) before that time when that is earlier: the hours the
// assessment's postponement already asks of a new time, so an agreement never books one nearer. From
// the close the claim is lapsed and its time held by nobody, with nothing written. The example: a
// claim Monday 20:00 asking for Wednesday 20:00 closes Wednesday 08:00, not 20:00.
import { addHours, type LocalDate, type LocalTime, resolveLocalDateTime } from '@ijazah/time';
import { z } from 'zod';

import type { SettingsReader } from '../../platform/settings/settings-reader.js';

/** The new time a claim asks for, as the programme's columns hold it. */
export interface RedoTime {
  readonly makeupTimeId: string;
  readonly localDate: LocalDate;
  /** `HH:MM:SS`, as its column holds it. */
  readonly startTimeLocal: LocalTime;
  readonly timezone: string;
}

/** The two settings the close reads, in hours. */
export interface NotHeldAnswerHours {
  /** `assessment_not_held_answer_hours`: after the claim. */
  readonly answer: number;
  /** `first_session_lead_hours`: before the new time. */
  readonly lead: number;
}

/** The instant the new time starts, resolved in its own zone (R-TIME-2). */
export function redoStartsAt({ localDate, startTimeLocal, timezone }: RedoTime): Date {
  return new Date(
    resolveLocalDateTime({ localDate, localTime: startTimeLocal, timezone }).startsAt,
  );
}

/** The instant from which a claim made at `claimAt` can no longer be answered (this file's head). */
export function answerClosesAtOf(
  claimAt: Date,
  requested: RedoTime | null | undefined,
  hours: NotHeldAnswerHours,
): Date {
  const window = new Date(addHours(claimAt, hours.answer));
  if (requested === null || requested === undefined) return window;
  const beforeTime = new Date(addHours(redoStartsAt(requested), -hours.lead));
  return beforeTime.getTime() < window.getTime() ? beforeTime : window;
}

/** Hours after the claim the other party may answer it (SRS §3.14, 48). */
export const NOT_HELD_ANSWER_SETTING = 'assessment_not_held_answer_hours';
/** Hours before the new time the answer closes (SRS §3.14, 12; a first session's lead). */
export const NOT_HELD_ANSWER_LEAD_SETTING = 'first_session_lead_hours';

/** The read-site schemas: whole hours, at least 1 and at least 0 (the registry bounds both). */
const windowHours = z.int().positive();
const leadHours = z.int().nonnegative();

/** The close's two settings, as the claim, the answer and every read of the claim read them. */
export async function readAnswerHours(settings: SettingsReader): Promise<NotHeldAnswerHours> {
  const [answer, lead] = await Promise.all([
    settings.read(NOT_HELD_ANSWER_SETTING, windowHours),
    settings.read(NOT_HELD_ANSWER_LEAD_SETTING, leadHours),
  ]);
  return { answer, lead };
}
