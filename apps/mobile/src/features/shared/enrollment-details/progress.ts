// 003:T140 (SRS DEC-134; FR-390, FR-391, FR-392 as amended; the owner's answer to Q2 (a), 2026-12-12;
// the notes items 21, 53, 56): where an enrollment stands, as both roles' details draw it, and the one
// count `003:` T137's hero reads after it (Batch R3).
//
// THE BAR «{n} من {m}». M is the enrollment's session count (`summary.sessionCount`: on a programme
// the assessment is session 1, as develop counts it; on the recitation track the month's enrollment's
// own). N is the enrollment's sessions that count, delivered or consumed (`done`, `student_no_show`,
// SRS §3.8.3, sessions' `progress.ts`), that start before the session, plus 1: by time, so a moved
// session is a cancelled session plus a make-up, and the stored sequence number is never read. B5 (the
// owner's (ب) of 2026-12-13): a session counts as the server's `counts` says, sessions' one rule, a
// disputed session by its frozen outcome as «remaining» counts it; only where an older server sends no
// flag does the status decide, and a disputed session then does not count.
// With no session ahead, the bar reads the sessions that counted; with none either, there is no bar.
// Derived on every draw, never stored (FR-392, R-DB-4).
//
// THE LISTS. The details show at most 4 upcoming sessions, the nearest first; «كل الحلقات» shows
// them all under «القادمة», and every other session under «السابقة», the newest first, 20 a load.
// Upcoming is the server's `next` (the earliest scheduled session not yet over) and every scheduled
// session from it on, so the phone's clock decides nothing; the rest is past, each with its own status.
import type { ListedSession, SessionStatus } from '@ijazah/contracts';

/** The upcoming sessions the details show (the notes item 56; a code constant, item 53). */
export const UPCOMING_SHOWN = 4;

/** The past sessions «السابقة» adds per load (the notes item 53). */
export const PAST_PAGE = 20;

/** What the count reads of a session: its status and its start. */
export type PlacedSession = Pick<ListedSession, 'status' | 'startsAt' | 'counts'>;

/** The statuses that count without the server's flag: delivered or consumed (SRS §3.8.3). */
const COUNTED: ReadonlySet<SessionStatus> = new Set(['done', 'student_no_show']);

const startOf = (session: PlacedSession): number => Date.parse(session.startsAt);

/** Whether the session counts: the server's flag, else (an older server) its status. */
const counted = ({ counts, status }: PlacedSession): boolean => counts ?? COUNTED.has(status);

/** N: the sessions of `sessions` that count and start before `session`, plus 1. */
export function sessionPlace(sessions: readonly PlacedSession[], session: PlacedSession): number {
  const start = startOf(session);
  return sessions.filter((one) => counted(one) && startOf(one) < start).length + 1;
}

/**
 * The bar's numbers: `next`'s place of `sessionCount`, or the sessions that counted when none is
 * ahead; null when none is ahead and none counted. N never passes M.
 */
export function enrollmentProgress(
  sessions: readonly PlacedSession[],
  sessionCount: number,
  next: PlacedSession | undefined,
): { readonly n: number; readonly m: number } | null {
  const n = next === undefined ? sessions.filter(counted).length : sessionPlace(sessions, next);
  if (n === 0) return null;
  return { n: Math.min(n, sessionCount), m: sessionCount };
}

/** The scheduled sessions from `next` on, the nearest first; none without a next. */
export function upcomingOf<S extends ListedSession>(
  sessions: readonly S[],
  next: ListedSession | undefined,
): S[] {
  if (next === undefined) return [];
  const from = startOf(next);
  return sessions
    .filter((one) => one.status === 'scheduled' && startOf(one) >= from)
    .sort((a, b) => startOf(a) - startOf(b));
}

/** 002:T239: the statuses with a result (or one the administration still decides). */
const RESULTS: ReadonlySet<SessionStatus> = new Set([
  'done',
  'student_no_show',
  'teacher_no_show',
  'both_no_show',
  'under_threshold',
  'provider_outage',
  'disputed',
]);

/** 002:T239: how many of the sessions had a result; a cancelled or a postponed one had none. */
export function resultCount(sessions: readonly ListedSession[]): number {
  return sessions.filter(({ status }) => RESULTS.has(status)).length;
}

/**
 * 002:T239 (st137 to st142; te75, te76, te78): whether `session` opens its past page. Not one whose
 * remedy waits for the viewer's own act, whose page keeps it: the student's choice («موعد التعويض»),
 * the teacher's answer to a counter-proposal; nor an assessment both agreed was not held.
 */
export function hasPastPage(session: ListedSession, viewer: 'student' | 'teacher'): boolean {
  if (session.notHeldAgreed === true || !RESULTS.has(session.status)) return false;
  if (session.status === 'disputed') return true;
  const remedy = session.remedyStatus;
  return viewer === 'teacher'
    ? remedy !== 'counter_proposed'
    : remedy !== 'awaiting_choice' && remedy !== 'proposed' && remedy !== 'counter_proposed';
}

/** Every session not upcoming, the newest first. */
export function pastOf<S extends ListedSession>(
  sessions: readonly S[],
  next: ListedSession | undefined,
): S[] {
  const upcoming = new Set(upcomingOf(sessions, next).map(({ sessionId }) => sessionId));
  return sessions
    .filter(({ sessionId }) => !upcoming.has(sessionId))
    .sort((a, b) => startOf(b) - startOf(a));
}
