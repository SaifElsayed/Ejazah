// 004:T090 of specs/004-sessions (SRS DEC-132, FR-CANCEL-1 as amended; FR-515): what the database
// specs of the move request share. A student's request names one free occurrence of the teacher's
// make-up-only times (DEC-111), so a world that asks as the student gives its teacher those times
// and picks one through `sessions.cancellation.moveOptions`, as the phone does; the teacher's
// request names none. The five settings are the seeded values (`prisma/seed.ts`).
import type { SessionsCancellationMoveOptionsOutput } from '../../packages/contracts/src/index.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import type { SessionsServices } from '../../apps/api/src/modules/sessions/index.js';
import { type Db, insertRow } from './harness';

/** The move request's settings as seeded (SRS §3.14, DEC-132). */
export const MOVE_REQUEST_SEEDED = {
  move_request_enabled: 1,
  move_request_notice_hours: 12,
  // 004:T114 (SRS DEC-197).
  move_request_answer_hours: 6,
  move_request_earliest_lead_hours: 24,
  move_requests_per_week: 1,
} as const;

/** The make-up-only times' start, every day of the week, in Cairo. */
export const MAKEUP_START_LOCAL = '20:00:00';

/** The teacher's make-up-only times: `minutes` long at 20:00 in Cairo on each day of the week. */
export async function giveMakeupTimes(
  db: Db,
  teacherId: string,
  minutes = 60,
): Promise<readonly string[]> {
  const times: string[] = [];
  for (let day = 0; day < 7; day += 1) {
    times.push(
      await insertRow(db, 'makeup_times', {
        teacher_user_id: teacherId,
        day_of_week: day,
        start_time_local: MAKEUP_START_LOCAL,
        duration_minutes: minutes,
        timezone: 'Africa/Cairo',
      }),
    );
  }
  return times;
}

export type MoveOption = SessionsCancellationMoveOptionsOutput['options'][number];

const QUIET = createLogger({ level: 'fatal', destination: { write: () => undefined } });

/** The free occurrences `studentId` may move `sessionId` to now, nearest first. */
export async function freeMoveTimes(
  services: Pick<SessionsServices, 'cancellation'>,
  studentId: string,
  sessionId: string,
): Promise<readonly MoveOption[]> {
  const { options } = await services.cancellation.moveOptions(
    { userId: studentId },
    { sessionId },
    QUIET,
  );
  return options.filter(({ state }) => state === 'free');
}

/** The first free occurrence, as the input names it; fails when there is none. */
export async function firstFreeMoveTime(
  services: Pick<SessionsServices, 'cancellation'>,
  studentId: string,
  sessionId: string,
): Promise<{ readonly makeupTimeId: string; readonly localDate: string; readonly startsAt: Date }> {
  const [first] = await freeMoveTimes(services, studentId, sessionId);
  if (first === undefined) throw new Error('no free make-up time to move the session to');
  return {
    makeupTimeId: first.makeupTimeId,
    localDate: first.localDate,
    startsAt: new Date(first.startsAt),
  };
}
