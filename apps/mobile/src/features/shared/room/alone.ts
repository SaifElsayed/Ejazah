// 004:T109 (SRS DEC-189; FR-SESS-17 as amended): what the room tells a party who is alone in it, both
// roles alike: until when to stay for their attendance to count when the other never joins, that it has
// been counted, or that it cannot be, for one who came after the join window. Nothing is decided here:
// `sessions.get`'s `attendance` is the evaluation's own rules over what is recorded so far
// (`attendance.rules.ts`), and «counted» is said only from it. The phone adds one thing the record may
// not hold yet, that it is in the room since `since`. Nothing once the two have met, nor for one who
// was gone at the moment to stay until and came back. The threshold two together are measured by is
// not said (the owner, 2026-12-23).
import type { SessionsGetOutput } from '@ijazah/contracts';
import { secondsUntil } from '@ijazah/time/calendar';
import { useEffect, useRef, useState } from 'react';

type Attendance = NonNullable<SessionsGetOutput['attendance']>;

export type AloneLine =
  /** Stay until this instant. */
  | { readonly kind: 'stay'; readonly until: string }
  | { readonly kind: 'counted' }
  /** They came after this instant, the join window's end. */
  | { readonly kind: 'late'; readonly entryUntil: string };

const MS_PER_SECOND = 1_000;
/** How often the session is read again once the moment has come, until the server says «counted». */
const REREAD_MS = 30_000;

/** The room was joined by the join window's end, as the record says or as this phone knows. */
const inTime = ({ enteredInTime, entryUntil }: Attendance, since: number): boolean =>
  enteredInTime || since <= new Date(entryUntil).getTime();

/** The line at `now` for a party alone in the room since `since` (both in milliseconds). */
export function aloneLineAt(
  attendance: Attendance,
  since: number,
  now: number,
): AloneLine | undefined {
  const { entryUntil, stayUntil, stayed, met } = attendance;
  if (met) return undefined;
  if (stayed) return { kind: 'counted' };
  if (!inTime(attendance, since)) return { kind: 'late', entryUntil };
  return secondsUntil(stayUntil, new Date(now)) > 0
    ? { kind: 'stay', until: stayUntil }
    : undefined;
}

/**
 * The room's line for a party alone in it, and the session read again when the moment to stay until
 * comes. Nothing before the room is joined, while the counterparty is there, nor after they left until
 * the session has been read again, which says whether the two have met.
 */
export function useAloneLine({
  attendance,
  readAt,
  reread,
  joined,
  counterpartyPresent,
}: {
  readonly attendance: Attendance | undefined;
  /** When the session was read (the query's `dataUpdatedAt`). */
  readonly readAt: number;
  readonly reread: () => unknown;
  readonly joined: boolean;
  readonly counterpartyPresent: boolean;
}): AloneLine | undefined {
  const [now, setNow] = useState(() => Date.now());
  const [since, setSince] = useState<number>();
  const [company, setCompany] = useState<{ readonly here: boolean; readonly leftAt: number }>({
    here: false,
    leftAt: 0,
  });
  // Set while drawing, so no line of the moment before is drawn first.
  if (joined && since === undefined) setSince(Date.now());
  if (company.here !== counterpartyPresent) {
    setCompany({ here: counterpartyPresent, leftAt: counterpartyPresent ? 0 : Date.now() });
  }
  const alone =
    attendance !== undefined &&
    since !== undefined &&
    joined &&
    !counterpartyPresent &&
    readAt > company.leftAt;
  const { stayUntil, stayed, met } = attendance ?? {};
  const counting = alone && stayed !== true && met !== true && inTime(attendance, since);
  const read = useRef(reread);
  useEffect(() => {
    read.current = reread;
  });
  useEffect(() => {
    if (!counting || stayUntil === undefined) return undefined;
    let timer: ReturnType<typeof setTimeout>;
    const next = (first: boolean) => {
      const at = Date.now();
      const seconds = secondsUntil(stayUntil, new Date(at));
      setNow(at);
      if (seconds === 0 && !first) read.current();
      timer = setTimeout(() => next(false), seconds === 0 ? REREAD_MS : seconds * MS_PER_SECOND);
    };
    next(true);
    return () => clearTimeout(timer);
  }, [counting, stayUntil]);
  return alone ? aloneLineAt(attendance, since, now) : undefined;
}
