// 003:T140 (SRS DEC-134; FR-390, FR-391, FR-392 as amended, Q2 (a); the notes items 21, 56) — the one
// helper the details' bar reads, and `003:` T137's hero after it (Batch R3): M the enrollment's session
// count, N the sessions that count (delivered or consumed) before the session by time, plus 1; a moved
// session a cancelled one plus a make-up; never the stored sequence number. And the details' split:
// at most 4 upcoming, the nearest first; the past newest first, 20 a load. Written against a stub,
// run red first.
import type { ListedSession, SessionStatus } from '@ijazah/contracts';
import { describe, expect, it } from '@jest/globals';

import {
  enrollmentProgress,
  PAST_PAGE,
  pastOf,
  sessionPlace,
  UPCOMING_SHOWN,
  upcomingOf,
} from './progress';

/** Saturdays from 2026-11-07. */
const SATURDAYS = [
  '2026-11-07',
  '2026-11-14',
  '2026-11-21',
  '2026-11-28',
  '2026-12-05',
  '2026-12-12',
];

/** The `n`th Saturday at 18:00 in Cairo (16:00 UTC), its stored number `sequence`. */
function session(n: number, status: SessionStatus, sequence = n): ListedSession {
  const day = SATURDAYS[n - 1] ?? '';
  return {
    sessionId: `0193a6f0-0000-7000-8000-0000000006${String(n).padStart(2, '0')}`,
    sequenceNumber: sequence,
    localDate: day,
    startTimeLocal: '18:00',
    timezone: 'Africa/Cairo',
    startsAt: `${day}T16:00:00.000Z`,
    endsAt: `${day}T16:45:00.000Z`,
    status,
    pendingCancellation: false,
    disputed: false,
  };
}

describe('the bar «{n} من {m}» (Q2 (a))', () => {
  it('places the next session after the counted ones: delivered and consumed', () => {
    const sessions = [
      session(1, 'done'),
      session(2, 'student_no_show'),
      session(3, 'done'),
      session(4, 'scheduled'),
      session(5, 'scheduled'),
    ];
    expect(sessionPlace(sessions, session(4, 'scheduled'))).toBe(4);
    expect(enrollmentProgress(sessions, 8, sessions[3])).toEqual({ n: 4, m: 8 });
  });

  it('counts the assessment as session 1 of a programme, as develop counts it', () => {
    // A programme of 24 offered sessions and its assessment: 25 in the enrollment's count.
    const sessions = [session(1, 'done'), session(2, 'scheduled')];
    expect(enrollmentProgress(sessions, 25, sessions[1])).toEqual({ n: 2, m: 25 });
  });

  it('counts a moved session as a cancelled one plus a make-up, by time, never by its stored number', () => {
    // Session 2 was postponed; its make-up, stored as number 5, was held before session 3.
    const sessions = [
      session(1, 'done'),
      session(2, 'postponed'),
      session(3, 'done', 5),
      session(4, 'scheduled', 3),
      session(5, 'scheduled', 4),
    ];
    expect(sessionPlace(sessions, sessions[3] as ListedSession)).toBe(3);
    expect(enrollmentProgress(sessions, 4, sessions[3])).toEqual({ n: 3, m: 4 });
  });

  it('places a make-up after the last session at the count, not past it', () => {
    // Four sessions, the teacher absent at 3; its make-up comes after the last.
    const sessions = [
      session(1, 'done'),
      session(2, 'done'),
      session(3, 'teacher_no_show'),
      session(4, 'done'),
      session(5, 'scheduled'),
    ];
    expect(enrollmentProgress(sessions, 4, sessions[4])).toEqual({ n: 4, m: 4 });
  });

  it('counts neither a disputed nor a cancelled session, from an older server without the flag', () => {
    const sessions = [
      session(1, 'disputed'),
      session(2, 'cancelled_by_agreement'),
      session(3, 'teacher_no_show'),
      session(4, 'scheduled'),
    ];
    expect(sessionPlace(sessions, session(4, 'scheduled'))).toBe(1);
  });

  it('with no session ahead, shows the counted ones, and nothing when none counted', () => {
    const ended = [session(1, 'done'), session(2, 'done'), session(3, 'student_no_show')];
    expect(enrollmentProgress(ended, 3, undefined)).toEqual({ n: 3, m: 3 });
    expect(enrollmentProgress([session(1, 'teacher_no_show')], 4, undefined)).toBeNull();
    expect(enrollmentProgress([], 4, undefined)).toBeNull();
  });
});

// B5 (the owner's (ب) of 2026-12-13): the server's `counts`, sessions' one rule (`progress.ts`'s
// `consumed`, a disputed session by its frozen outcome, as «remaining» counts it), decides; the status
// rule above only when the flag is absent (an older server).
describe('the server’s counts flag (B5)', () => {
  it('counts a disputed session the server counts, and not a session it does not', () => {
    const sessions = [
      { ...session(1, 'disputed'), counts: true },
      { ...session(2, 'disputed'), counts: false },
      { ...session(3, 'done'), counts: true },
      session(4, 'scheduled'),
    ];
    expect(sessionPlace(sessions, session(4, 'scheduled'))).toBe(3);
    expect(enrollmentProgress(sessions.slice(0, 3), 4, undefined)).toEqual({ n: 2, m: 4 });
  });

  it('falls back to the status rule session by session where the flag is absent', () => {
    const sessions = [
      { ...session(1, 'disputed'), counts: true },
      session(2, 'done'),
      session(3, 'disputed'),
      session(4, 'scheduled'),
    ];
    expect(sessionPlace(sessions, session(4, 'scheduled'))).toBe(3);
  });
});

describe('the upcoming and the past (the notes items 53, 56)', () => {
  const sessions = [
    session(1, 'done'),
    session(2, 'student_no_show'),
    session(3, 'postponed'),
    session(4, 'scheduled'),
    session(5, 'scheduled'),
    session(6, 'scheduled'),
  ];

  it('shows at most 4 upcoming and pages the past by 20', () => {
    expect(UPCOMING_SHOWN).toBe(4);
    expect(PAST_PAGE).toBe(20);
  });

  it('answers the scheduled sessions from the next on, the nearest first', () => {
    const shuffled = [sessions[5], sessions[3], sessions[0], sessions[4]] as ListedSession[];
    expect(upcomingOf(shuffled, sessions[3]).map(({ sessionId }) => sessionId)).toEqual(
      [sessions[3], sessions[4], sessions[5]].map((one) => one?.sessionId),
    );
    expect(upcomingOf(sessions, undefined)).toEqual([]);
  });

  it('answers every other session as past, the newest first, each with its own status', () => {
    expect(pastOf(sessions, sessions[3]).map(({ status }) => status)).toEqual([
      'postponed',
      'student_no_show',
      'done',
    ]);
    expect(pastOf(sessions, undefined)).toHaveLength(6);
  });
});
