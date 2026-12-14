// 004:T093 (SRS DEC-144; FR-SESS-21 as amended; 004 FR-517): the room's top line, from the session's
// scheduled end and `room_end_warning_minutes` (`platform.publicConfig`): the minutes left, a part of
// a minute counted as a minute, until the last `room_end_warning_minutes`, then the warning with its
// minutes and seconds, because the room closes at its end. No warning while the setting is unread,
// nor at 0. Read every second from the phone's clock by `secondsUntil` (R-TIME-1); the timer stops at
// the end.
import { secondsUntil } from '@ijazah/time/calendar';
import { useEffect, useState } from 'react';

const TICK_MS = 1_000;
const SECONDS_PER_MINUTE = 60;

export type RemainingLine =
  | { readonly kind: 'minutes'; readonly minutes: number }
  | { readonly kind: 'warning'; readonly seconds: number };

/** The top line at `now`, for a session ending at `endsAt`. */
export function remainingLineAt(
  endsAt: string,
  now: Date,
  warningMinutes: number | undefined,
): RemainingLine {
  const seconds = secondsUntil(endsAt, now);
  if (warningMinutes !== undefined && warningMinutes > 0) {
    if (seconds <= warningMinutes * SECONDS_PER_MINUTE) return { kind: 'warning', seconds };
  }
  return { kind: 'minutes', minutes: Math.ceil(seconds / SECONDS_PER_MINUTE) };
}

/** The top line, drawn again every second until the end; nothing before the session is read. */
export function useRemaining(
  endsAt: string | undefined,
  warningMinutes: number | undefined,
): RemainingLine | undefined {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (endsAt === undefined) return undefined;
    setNow(new Date());
    if (secondsUntil(endsAt, new Date()) === 0) return undefined;
    const timer = setInterval(() => {
      const at = new Date();
      setNow(at);
      if (secondsUntil(endsAt, at) === 0) clearInterval(timer);
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [endsAt]);
  return endsAt === undefined ? undefined : remainingLineAt(endsAt, now, warningMinutes);
}
