// 003:T130 and 003:T131 of specs/003-booking (SRS DEC-111, FR-MAKEUP-1, FR-MAKEUP-3, FR-MAKEUP-4,
// FR-DISPUTE-1 as amended; B-MK's conflict check §2.2, the owner's Q-2 to Q-6, Q-8, Q-9, Q-11 (a) of
// 2026-11-29): the contract of a remedy placed on the teacher's make-up-only times. Every change is
// additive (R-API-9): a session `makeup_withdrawn`, a remedy `held`, where a remedy is placed and why
// it fell back, the student's options and the booking at once, keyed.
import { describe, expect, it } from 'vitest';

import { remedyMonitor, timelineEventKind } from './admin/sessions.js';
import { listedRemedyStatus, sessionStatus } from './enrollments.js';
import { idempotentProcedures } from './idempotent-procedures.js';
import {
  makeupOption,
  remedyFallbackReason,
  remedyPlacement,
  remedyView,
  sessionsRemedyBookInput,
  sessionsRemedyBookOutput,
  sessionsRemedyMakeupOptionsInput,
  sessionsRemedyMakeupOptionsOutput,
} from './sessions.js';

const id = '0192f0c4-7a3e-7c00-8000-000000000001';
const other = '0192f0c4-7a3e-7c00-8000-000000000002';

const remedy = {
  status: 'proposed',
  kind: 'makeup',
  offeredAt: '2026-11-30T16:50:00.000Z',
  choiceClosesAt: '2026-12-07T16:50:00.000Z',
  canChooseRefund: false,
} as const;

describe('the withdrawn make-up and the held remedy (003:T131, Q-8a)', () => {
  it('adds makeup_withdrawn at the end of the session statuses', () => {
    expect(sessionStatus.options.at(-1)).toBe('makeup_withdrawn');
    expect(sessionStatus.options).toHaveLength(12);
  });

  it('shows a held remedy to the parties, on the lists and to the administrator', () => {
    expect(remedyView.safeParse({ ...remedy, status: 'held' }).success).toBe(true);
    expect(listedRemedyStatus.options).toContain('held');
    expect(remedyMonitor.shape.status.options).toContain('held');
    expect(timelineEventKind.options).toContain('makeup_withdrawn');
    // The owner's «أ» of 2026-11-29 (ERD changelog row 85): a ruling's lapse, apart from an end's.
    expect(timelineEventKind.options.at(-1)).toBe('remedy_lapsed_by_ruling');
    expect(timelineEventKind.options).toContain('remedy_lapsed');
  });

  it('still never shows a lapsed remedy to the parties', () => {
    expect(remedyView.safeParse({ ...remedy, status: 'lapsed' }).success).toBe(false);
  });
});

describe('where a remedy is placed (003:T130, Q-9 (a))', () => {
  it('names the placement and the fallback reason by the ERD enums', () => {
    expect(remedyPlacement.options).toEqual(['makeup_times', 'proposal']);
    // 004:T091 (B2 (a)): `teacher_absent_none_free`, at the end, additively (R-API-9).
    expect(remedyFallbackReason.options).toEqual([
      'no_free_occurrence',
      'too_few_times',
      'teacher_absent_none_free',
    ]);
  });

  it('carries both on the parties’ view, optional, and refuses another value', () => {
    expect(remedyView.parse(remedy)).toEqual(remedy);
    const placed = { ...remedy, placement: 'proposal', fallbackReason: 'too_few_times' } as const;
    expect(remedyView.parse(placed)).toEqual(placed);
    expect(remedyView.safeParse({ ...remedy, placement: 'weekly' }).success).toBe(false);
    expect(remedyView.safeParse({ ...remedy, fallbackReason: 'none' }).success).toBe(false);
  });

  it('carries both on the administrator’s remedy', () => {
    const monitored = {
      remedyId: id,
      kind: 'makeup',
      status: 'held',
      offeredAt: '2026-11-30T16:50:00.000Z',
      choiceClosesAt: '2026-12-07T16:50:00.000Z',
      placement: 'makeup_times',
    } as const;
    expect(remedyMonitor.parse(monitored)).toEqual(monitored);
    expect(
      remedyMonitor.parse({
        ...monitored,
        placement: 'proposal',
        fallbackReason: 'no_free_occurrence',
      }).fallbackReason,
    ).toBe('no_free_occurrence');
  });
});

describe('sessions.remedy.makeupOptions (003:T130, Q-2, Q-3, Q-6 (a))', () => {
  const option = {
    makeupTimeId: id,
    localDate: '2026-12-02',
    startTimeLocal: '20:00',
    timezone: 'Africa/Cairo',
    startsAt: '2026-12-02T18:00:00.000Z',
    durationMinutes: 60,
    state: 'free',
  } as const;

  it('takes the session only', () => {
    expect(sessionsRemedyMakeupOptionsInput.parse({ sessionId: id })).toEqual({ sessionId: id });
    expect(sessionsRemedyMakeupOptionsInput.safeParse({}).success).toBe(false);
  });

  it('answers occurrences free, taken or busy, a busy one saying whether with another teacher', () => {
    const busy = { ...option, state: 'busy', withOtherTeacher: true } as const;
    const taken = { ...option, state: 'taken' } as const;
    const answer = { options: [option, taken, busy] };
    expect(sessionsRemedyMakeupOptionsOutput.parse(answer)).toEqual(answer);
    expect(makeupOption.safeParse({ ...option, state: 'hidden' }).success).toBe(false);
    expect(makeupOption.safeParse({ ...option, durationMinutes: 50 }).success).toBe(false);
  });
});

describe('sessions.remedy.book (003:T130, keyed)', () => {
  it('names a make-up time and a local date, with the client’s key, never an instant', () => {
    const input = {
      sessionId: id,
      makeupTimeId: other,
      localDate: '2026-12-02',
      idempotencyKey: '0192f0c4-7a3e-7c00-8000-0000000000aa',
    };
    expect(sessionsRemedyBookInput.parse(input)).toEqual(input);
    const { idempotencyKey: _key, ...unkeyed } = input;
    expect(sessionsRemedyBookInput.safeParse(unkeyed).success).toBe(false);
    expect(
      sessionsRemedyBookInput.safeParse({ ...input, localDate: '2026-12-02T18:00:00.000Z' })
        .success,
    ).toBe(false);
  });

  it('answers the make-up booked', () => {
    expect(sessionsRemedyBookOutput.parse({ makeupSessionId: id })).toEqual({
      makeupSessionId: id,
    });
  });

  it('is a keyed procedure', () => {
    expect(idempotentProcedures).toContain('sessions.remedy.book');
  });
});
