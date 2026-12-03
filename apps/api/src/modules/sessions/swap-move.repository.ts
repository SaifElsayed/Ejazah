// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-123; FR-775, FR-776; ADR 0028 D4;
// owner-decisions §C1 12 to 14): the mid-subscription swap's reads and writes over sessions' own
// table, for booking's time requests (`booking/time-requests.service.ts`), on the caller's
// transaction. Booking plans the move (`time-requests.rules.ts`); this file reads what the plan
// needs and writes the moves it decides.
//
// THE READ. Every session of the enrollment, any status (the plan keeps only `scheduled` ones on the
// replaced time; the rest place the month's anchor and the busy days), with its stored local date
// and start (ADR 0009 D1: the asked date, never where a DST gap moved it) and its instants. One
// statement over `sessions_enrollment_id_idx`, bounded by the enrollment's sessions; no lock: the
// caller locks the sessions it moves (`lockRows`, kernel.md's T041 row) and reads them again.
//
// THE MOVE. A moved session keeps its row, its id, its sequence number and its month: only its
// asked local date and start and the instants resolved from them change (ADR 0009 D2's cached
// exception, written with the date it is derived from), and only while it is still `scheduled`.
// The zone is the enrollment's and never changes (the new time is in the kept times' zone,
// `weekly_times_mixed_zones`). The database's exclusions (ERD §15 rule 19) refuse a move over
// another session of the student or the teacher, at the statement; the caller names that refusal
// (`isExclusionViolation`) and rolls back.
import {
  calendarDateOf,
  dateColumnOf,
  type LocalDate,
  type LocalTime,
  localTimeOf,
  timeColumnOf,
} from '@ijazah/time';

import { lockRows } from '../../platform/db/row-lock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';

/** A session of the enrollment as the swap's plan reads it. */
export interface SwapSession {
  readonly id: string;
  /** The programme's month, null on the assessment and on any other enrollment's session. */
  readonly programmeMonth: number | null;
  readonly sequenceNumber: number;
  /** The asked local date and start, in the enrollment's zone (ADR 0009 D1). */
  readonly dateLocal: LocalDate;
  readonly startTimeLocal: LocalTime;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly status: string;
  /** A make-up (`makeup_for_session_id` set), never moved by a swap. */
  readonly isMakeup: boolean;
  /** When generation wrote it: a swap accepted after it walks the month's anchor back. */
  readonly createdAt: Date;
}

/** One session's new place: its asked date and start, and the instants resolved from them. */
export interface SwapSessionMove {
  readonly sessionId: string;
  readonly dateLocal: LocalDate;
  readonly startTimeLocal: LocalTime;
  readonly startsAt: Date;
  readonly endsAt: Date;
}

/** Every session of the enrollment, in sequence order (this file's head, THE READ). */
export async function swapSessionsOf(
  tx: Pick<Transaction, 'session'>,
  enrollmentId: string,
): Promise<readonly SwapSession[]> {
  const rows = await tx.session.findMany({
    where: { enrollmentId },
    orderBy: [{ sequenceNumber: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      programmeMonth: true,
      sequenceNumber: true,
      scheduledDateLocal: true,
      scheduledStartTimeLocal: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      status: true,
      makeupForSessionId: true,
      createdAt: true,
    },
  });
  return rows.map((row) => ({
    id: row.id,
    programmeMonth: row.programmeMonth,
    sequenceNumber: row.sequenceNumber,
    dateLocal: calendarDateOf(row.scheduledDateLocal),
    startTimeLocal: localTimeOf(row.scheduledStartTimeLocal),
    startsAt: row.scheduledStartAt,
    endsAt: row.scheduledEndAt,
    status: row.status,
    isMakeup: row.makeupForSessionId !== null,
    createdAt: row.createdAt,
  }));
}

/** The sessions a swap moves, locked in one call in id order (kernel.md's T041 row). */
export async function lockSwapSessions(
  tx: Transaction,
  sessionIds: readonly string[],
): Promise<void> {
  if (sessionIds.length === 0) return;
  await lockRows(tx, 'sessions', [...sessionIds].sort());
}

/**
 * Moves each session still `scheduled` to its new asked date, start and instants (this file's head,
 * THE MOVE), one statement per session, the moves being few (four a month at most per time); how
 * many moved. An overlap is the database's refusal, thrown as it is for the caller to name.
 */
export async function moveSwapSessions(
  tx: Pick<Transaction, 'session'>,
  moves: readonly SwapSessionMove[],
): Promise<number> {
  let moved = 0;
  // One at a time on the one transaction: each statement is checked by the exclusions on its own.
  for (const move of moves) {
    const { count } = await tx.session.updateMany({
      where: { id: move.sessionId, status: 'scheduled' },
      data: {
        scheduledDateLocal: dateColumnOf(move.dateLocal),
        scheduledStartTimeLocal: timeColumnOf(move.startTimeLocal),
        scheduledStartAt: move.startsAt,
        scheduledEndAt: move.endsAt,
      },
    });
    moved += count;
  }
  return moved;
}
