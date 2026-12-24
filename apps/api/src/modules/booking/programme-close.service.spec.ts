// 006:T008 of specs/006-programme (R-510; FR-706b; data-model.md «State transitions»; Q-2 (a)) — the
// close hook: the programmes among the enrollments not yet closed set `closed` at the database's
// instant, their open items `withdrawn` (a `pay_blocked` item among them, FR-706b), payments'
// `deleteProgrammeCard` called for each (T013: the card deleted; asserted here), one line of ids
// and the reason each; an enrollment that is no programme, or one already closed, touches nothing.
// The rows over the real tables are `tests/db-integrity/programme-windows.spec.ts`'.
import { addSeconds } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { ChainSession } from '../sessions/index.js';
import {
  assessmentOutcomeHeld,
  claimHolds,
  closeAssessmentForRefund,
  createAssessmentEnds,
  closeProgrammes,
  feeOnCloseOf,
  feeOwedAfterRuling,
  openFeeCaseAfterRuling,
  noTimeCancelOpensAtFor,
  noTimeCancelRefusalOf,
  offerWindowClosesAtOf,
  type OfferWindowReads,
  type ProgrammeCloseStore,
  refundRequestOpenOf,
  returnFreeAssessment,
} from './programme-close.service.js';

const PROGRAMME = '0199d0a0-0000-7000-8000-00000000c0e1';
const OTHER_PROGRAMME = '0199d0a0-0000-7000-8000-00000000c0e2';
const PLAIN = '0199d0a0-0000-7000-8000-00000000c0e3';
const NOW = new Date('2026-11-25T16:00:01Z');
const tx = {} as Transaction;

function hookWorld(open: readonly string[]) {
  const calls: string[] = [];
  const lines: [Readonly<Record<string, unknown>>, string][] = [];
  const store: ProgrammeCloseStore = {
    closeProgrammeRows: async (_tx, ids, closedAt) => {
      calls.push(`close ${ids.join(',')} at ${closedAt.toISOString()}`);
      return ids.filter((id) => open.includes(id));
    },
    withdrawOpenRequests: async (_tx, ids) => {
      calls.push(`withdraw ${ids.join(',')}`);
      return ids.length;
    },
  };
  const close = (ids: readonly string[], cause = 'offer_declined') =>
    closeProgrammes(tx, ids, cause, {
      deleteProgrammeCard: async (_tx, id) => {
        calls.push(`card ${id}`);
      },
      log: { info: (fields, message) => lines.push([fields, message]) },
      clock: async () => NOW,
      store,
    });
  return { calls, lines, close };
}

describe('the close hook (006:T008, R-510, Q-2 (a))', () => {
  it('closes the programme, withdraws its open items, then deletes its card through payments’ entry', async () => {
    const { calls, close } = hookWorld([PROGRAMME]);
    await expect(close([PROGRAMME])).resolves.toStrictEqual([PROGRAMME]);
    expect(calls).toEqual([
      `close ${PROGRAMME} at ${NOW.toISOString()}`,
      `withdraw ${PROGRAMME}`,
      `card ${PROGRAMME}`,
    ]);
  });

  it('calls the card stub once per programme closed, and for no enrollment that is no programme', async () => {
    const { calls, close } = hookWorld([PROGRAMME, OTHER_PROGRAMME]);
    await close([PROGRAMME, PLAIN, OTHER_PROGRAMME]);
    expect(calls.filter((call) => call.startsWith('card'))).toEqual([
      `card ${PROGRAMME}`,
      `card ${OTHER_PROGRAMME}`,
    ]);
    expect(calls).toContain(`withdraw ${PROGRAMME},${OTHER_PROGRAMME}`);
  });

  it('writes nothing more and calls nothing when no programme closed', async () => {
    const { calls, lines, close } = hookWorld([]);
    await expect(close([PLAIN])).resolves.toStrictEqual([]);
    expect(calls).toEqual([`close ${PLAIN} at ${NOW.toISOString()}`]);
    expect(lines).toEqual([]);
  });

  it('logs one line of ids and the reason for each programme closed', async () => {
    const { lines, close } = hookWorld([PROGRAMME]);
    await close([PROGRAMME], 'teacher_suspended');
    expect(lines).toEqual([
      [{ enrollmentId: PROGRAMME, reason: 'teacher_suspended' }, 'A programme was closed'],
    ]);
  });

  // PR #165 r1 Major 1 (kernel.md's renewal-at-the-end row): the completion's transaction writes no
  // renewal; the `advance-programmes` sweep opens it in a transaction of its own. A renewal entry
  // handed in as before (the binding 581dc974 had) is never called.
  it('a completed close opens no renewal on its transaction', async () => {
    const renewed: string[] = [];
    const dependencies = {
      deleteProgrammeCard: async () => undefined,
      log: { info: () => undefined },
      clock: async () => NOW,
      store: {
        closeProgrammeRows: async (_tx: Transaction, ids: readonly string[]) => [...ids],
        withdrawOpenRequests: async () => 0,
      },
      renewal: async (_tx: Transaction, id: string) => {
        renewed.push(id);
      },
    } as Parameters<typeof closeProgrammes>[3];
    await expect(closeProgrammes(tx, [PROGRAMME], 'completed', dependencies)).resolves.toEqual([
      PROGRAMME,
    ]);
    expect(renewed).toEqual([]);
  });
});

// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-744, FR-757, FR-758; the owner's Q-d3 (a)
// of 2026-12-01): a free assessment returned automatically (`free_returned_at` and its reason, one
// info line of ids), and the close of an assessment that will not happen: a paid one's programme
// closed `assessment_not_suitable` with an `assessment_refund_request` case for the fee (the
// administrator refunds it by hand, DEC-82; no amount here, R-MONEY-6), a free one's count returned
// and the programme closed the same way (lane s's Q-s5 (a)). Written before the code, run red first.
describe('the assessment’s free return and its refund close (006:T029)', () => {
  function refundWorld(returned = false) {
    const calls: string[] = [];
    const lines: [Readonly<Record<string, unknown>>, string][] = [];
    const deps = {
      deleteProgrammeCard: async () => void calls.push('card'),
      log: {
        info: (fields: Record<string, unknown>, message: string) => lines.push([fields, message]),
      },
      clock: async () => NOW,
      store: {
        closeProgrammeRows: async (_tx: Transaction, ids: readonly string[]) => {
          calls.push(`close ${ids.join(',')}`);
          return [...ids];
        },
        withdrawOpenRequests: async () => 0,
      },
      end: {
        moveToCancelled: async (_tx: Transaction, id: string, reason: string) => {
          calls.push(`cancel ${id} ${reason}`);
          return true;
        },
        cancelRemainingSessions: async () => void calls.push('cancel sessions'),
        recordCancelled: async (_tx: Transaction, _id: string, reason: string) =>
          void calls.push(`event cancelled ${reason}`),
      },
      refund: {
        openCase: async (_tx: Transaction, id: string, reason: string) => {
          calls.push(`case ${id} ${reason}`);
          return { caseId: 'case-1', opened: true };
        },
        returnFree: async (_tx: Transaction, id: string, at: Date, reason: string) => {
          calls.push(`return ${id} ${reason} at ${at.toISOString()}`);
          return !returned;
        },
      },
    };
    return { calls, lines, deps };
  }

  it('returns a counted free assessment with its reason at the database’s instant, and logs it', async () => {
    const { calls, lines, deps } = refundWorld();
    await expect(returnFreeAssessment(tx, PROGRAMME, 'admin_cancelled', deps)).resolves.toBe(true);
    expect(calls).toEqual([`return ${PROGRAMME} admin_cancelled at ${NOW.toISOString()}`]);
    expect(lines).toEqual([
      [{ enrollmentId: PROGRAMME, reason: 'admin_cancelled' }, 'A free assessment was returned'],
    ]);
  });

  it('writes and logs nothing more for one already returned (never returned twice)', async () => {
    const { lines, deps } = refundWorld(true);
    await expect(returnFreeAssessment(tx, PROGRAMME, 'teacher_absent', deps)).resolves.toBe(false);
    expect(lines).toEqual([]);
  });

  it('closes a paid assessment assessment_not_suitable and opens its refund request case', async () => {
    const { calls, deps } = refundWorld();
    await expect(
      closeAssessmentForRefund(tx, PROGRAMME, 'paid', 'teacher_absent', deps),
    ).resolves.toEqual({ closed: true, caseId: 'case-1', returned: false });
    expect(calls).toEqual([
      `cancel ${PROGRAMME} assessment_not_suitable`,
      'cancel sessions',
      'event cancelled assessment_not_suitable',
      `close ${PROGRAMME}`,
      'card',
      `case ${PROGRAMME} assessment_refund_request`,
    ]);
  });

  it('returns a free one’s count with its reason, closes it the same way, and opens no case', async () => {
    const { calls, deps } = refundWorld();
    await expect(
      closeAssessmentForRefund(tx, PROGRAMME, 'free', 'teacher_postponed_no_time', deps),
    ).resolves.toEqual({ closed: true, returned: true });
    expect(calls[0]).toBe(`return ${PROGRAMME} teacher_postponed_no_time at ${NOW.toISOString()}`);
    expect(calls).toContain(`cancel ${PROGRAMME} assessment_not_suitable`);
    expect(calls.some((call) => call.startsWith('case'))).toBe(false);
  });
});

// 006:T029 (B-FA; SRS DEC-118's note; FR-757's note; the owner's Q-s8 of 2026-12-01, «ب وافتراضي بعد ٣
// أيام، ومجرد ما يتفقوا على موعد خلاص ميقدرش يلغي»): the student's cancel after the teacher's
// postponement, admitted only once `assessment_no_time_cancel_days` (3) Cairo days have passed since
// it with no new time booked. Postponed Monday 2026-11-30 10:00 Cairo (08:00 UTC). Written before the
// rule, run red first; each cause on its own.
// 006:T079 (SRS DEC-183; the review of PR #187, 3): payments' `assessmentOwed` on the same sessions.
describe('the assessment’s fee as a request with no offer is closed (006:T079)', () => {
  const session = (
    status: ChainSession['status'],
    more: Partial<ChainSession> = {},
  ): ChainSession => ({
    id: PLAIN,
    sequenceNumber: 1,
    status,
    endsAt: NOW,
    makeupForSessionId: null,
    remedyStatus: null,
    ...more,
  });
  const openCase = (reason: string, status: 'open' | 'resolved' | 'dismissed' = 'open') => ({
    caseId: OTHER_PROGRAMME,
    reason,
    status,
    createdAt: NOW,
  });
  const feeOnClose = (
    chain: readonly ChainSession[],
    {
      assessmentKind = 'paid',
      stands = true,
      cases = [],
    }: {
      assessmentKind?: 'paid' | 'free' | 'none';
      stands?: boolean;
      cases?: readonly ReturnType<typeof openCase>[];
    } = {},
  ) =>
    feeOnCloseOf(tx, { enrollmentId: PROGRAMME, assessmentKind }, async () => stands, {
      chainRowsOf: async () => chain,
      casesOf: async () => [...cases],
    });

  it.each([
    ['held', [session('done')], 'returns'],
    ['the teacher absent', [session('teacher_no_show')], 'returns'],
    ['the student absent', [session('student_no_show')], 'kept'],
    [
      'the student absent from its make-up',
      [
        session('teacher_no_show', { remedyStatus: 'booked' }),
        session('student_no_show', {
          id: OTHER_PROGRAMME,
          sequenceNumber: 2,
          makeupForSessionId: PLAIN,
        }),
      ],
      'kept',
    ],
    [
      'under dispute, recorded as the student absent',
      [session('disputed', { outcomeUnderDispute: 'student_no_show' })],
      'awaits_ruling',
    ],
    [
      'under dispute, recorded as held',
      [session('disputed', { outcomeUnderDispute: 'done' })],
      'awaits_ruling',
    ],
    ['under dispute before its evaluation', [session('disputed')], 'awaits_ruling'],
  ] as const)('%s: %s', async (_name, chain, fee) => {
    expect(await feeOnClose(chain)).toBe(fee);
  });

  it.each([
    ['closed for want of an offer, the fee owed back', true, 'returns', true],
    ['the fee still kept', true, 'kept', false],
    ['a case already open on it', true, 'asked_back', false],
    ['none paid, or refunded whole', true, null, false],
    ['still running, or closed otherwise', false, 'returns', false],
  ] as const)(
    'after a ruling that the student did not miss it, %s: the case opens, %s',
    async (_name, closed, fee, opens) => {
      const opened: string[] = [];
      const lines: unknown[] = [];
      const answer = await openFeeCaseAfterRuling(tx, PROGRAMME, {
        log: { info: (fields) => lines.push(fields) },
        store: {
          closedForNoOffer: async () => closed,
          programmeFactsOf: async () => ({ assessmentKind: 'paid' }) as never,
          feeOwed: async () => fee === 'returns',
          casesOf: async () => [openCase('assessment_refund_request', 'dismissed')],
          openCase: async (_tx, enrollmentId, reason) => {
            opened.push(`${enrollmentId} ${reason}`);
            return { caseId: OTHER_PROGRAMME, opened: true };
          },
        },
      });
      expect(answer).toBe(opens);
      expect(opened).toEqual(opens ? [`${PROGRAMME} assessment_refund_request`] : []);
      expect(lines).toHaveLength(opens ? 1 : 0);
    },
  );

  // 006:T082 (PR #188's first review, finding 1): the teacher's dropout, its case closed at nothing.
  it.each([
    ['its case closed and the fee owed back', true, 'returns', undefined, true],
    ['its case closed, the fee already refunded whole', true, null, undefined, false],
    ['its case still open, or no such dropout', false, 'returns', undefined, false],
    // PR #188's second review, finding 1: that case showed the fee while the teacher was recorded absent.
    ['the ruling dismissing a make-up’s case', true, 'returns', { onlyNoOffer: true }, false],
  ] as const)(
    'after a ruling on an enrollment the teacher’s dropout ended, %s',
    async (_name, left, fee, options, opens) => {
      const opened: string[] = [];
      const answer = await openFeeCaseAfterRuling(tx, PROGRAMME, {
        log: { info: () => undefined },
        ...options,
        feeLeftByDropout: async (_tx, enrollmentId) => left && enrollmentId === PROGRAMME,
        store: {
          closedForNoOffer: async () => false,
          programmeFactsOf: async () => ({ assessmentKind: 'paid' }) as never,
          feeOwed: async () => fee === 'returns',
          casesOf: async () => [],
          openCase: async (_tx, enrollmentId, reason) => {
            opened.push(`${enrollmentId} ${reason}`);
            return { caseId: OTHER_PROGRAMME, opened: true };
          },
        },
      });
      expect(answer).toBe(opens);
      expect(opened).toEqual(opens ? [`${PROGRAMME} assessment_refund_request`] : []);
    },
  );

  // PR #187's third review, finding 1: the review of an outage asks once, whatever was decided since.
  it.each([
    ['never asked for', [], true],
    ['only a case of another matter', [openCase('teacher_suspended', 'dismissed')], true],
    ['asked for, the case dismissed', [openCase('assessment_refund_request', 'dismissed')], false],
  ])('after a review, the fee %s: the case opens, %s', async (_name, cases, opens) => {
    const opened: string[] = [];
    const answer = await openFeeCaseAfterRuling(tx, PROGRAMME, {
      log: { info: () => undefined },
      onlyFirst: true,
      store: {
        closedForNoOffer: async () => true,
        programmeFactsOf: async () => ({ assessmentKind: 'paid' }) as never,
        feeOwed: async (_tx, _facts, _feeStands, { everyCase }) => everyCase,
        casesOf: async () => cases,
        openCase: async (_tx, _enrollmentId, reason) => {
          opened.push(reason);
          return { caseId: OTHER_PROGRAMME, opened: true };
        },
      },
    });
    expect(answer).toBe(opens);
    expect(opened).toEqual(opens ? ['assessment_refund_request'] : []);
  });

  // PR #188's third review, finding 1: a ruling beside another objection on the same assessment.
  const disputed = (outcomeUnderDispute?: ChainSession['outcomeUnderDispute']) =>
    session('disputed', {
      remedyStatus: 'booked',
      ...(outcomeUnderDispute === undefined ? {} : { outcomeUnderDispute }),
    });
  const makeup = (status: ChainSession['status']) =>
    session(status, { id: OTHER_PROGRAMME, sequenceNumber: 2, makeupForSessionId: PLAIN });
  it.each([
    ['held, no other open', [session('done')], [], true],
    ['the student absent', [session('student_no_show')], [], false],
    [
      'its make-up held, the assessment recorded as the teacher absent and disputed',
      [disputed('teacher_no_show'), makeup('done')],
      [],
      true,
    ],
    [
      'its make-up held, the assessment disputed before its evaluation',
      [disputed(), makeup('done')],
      [],
      true,
    ],
    // Won, that ruling asks for the fee itself; lost, the fee is kept.
    [
      'its make-up held, the assessment recorded as the student absent and disputed',
      [disputed('student_no_show'), makeup('done')],
      [],
      false,
    ],
    [
      'its make-up missed by the student, the assessment still disputed',
      [disputed('teacher_no_show'), makeup('student_no_show')],
      [],
      false,
    ],
    [
      'a case already open on it',
      [disputed('teacher_no_show'), makeup('done')],
      [openCase('assessment_refund_request')],
      false,
    ],
  ])('the fee owed back after a ruling: %s', async (_name, chain, cases, owed) => {
    expect(
      await feeOwedAfterRuling(
        tx,
        { enrollmentId: PROGRAMME, assessmentKind: 'paid' },
        async () => true,
        { chainRowsOf: async () => chain, casesOf: async () => cases },
      ),
    ).toBe(owed);
  });

  it('nothing to give back where none was paid, or all of it was refunded', async () => {
    expect(await feeOnClose([session('done')], { assessmentKind: 'free' })).toBeNull();
    expect(await feeOnClose([], { assessmentKind: 'none' })).toBeNull();
    expect(await feeOnClose([session('done')], { stands: false })).toBeNull();
  });

  it.each(['assessment_refund_request', 'no_free_makeup_time', 'refund_choice'])(
    'an open %s case decides it; closed, or of another matter, the fee is asked for',
    async (reason) => {
      const chain = [session('teacher_no_show', { remedyStatus: 'refund_case' })];
      expect(await feeOnClose(chain, { cases: [openCase(reason)] })).toBe('asked_back');
      expect(await feeOnClose(chain, { cases: [openCase(reason, 'dismissed')] })).toBe('returns');
      expect(await feeOnClose(chain, { cases: [openCase('teacher_suspended')] })).toBe('returns');
    },
  );
});

describe('the cancel after the teacher’s postponement with no new time (006:T029, Q-s8)', () => {
  const POSTPONED = new Date('2026-11-30T08:00:00Z');
  const facts = (
    now: string,
    change: Partial<Parameters<typeof noTimeCancelRefusalOf>[0]> = {},
  ) => ({
    teacherPostponedAt: POSTPONED,
    newTimeBooked: false,
    now: new Date(now),
    days: 3,
    ...change,
  });

  it('refuses it on the second Cairo day: no_time_wait_not_passed', () => {
    expect(noTimeCancelRefusalOf(facts('2026-12-02T21:59:59Z'))).toBe('no_time_wait_not_passed');
  });

  it('admits it from the third Cairo day’s start (Thursday 00:00 Cairo)', () => {
    expect(noTimeCancelRefusalOf(facts('2026-12-02T22:00:00Z'))).toBeNull();
  });

  it('refuses it once a new time is booked, whatever the days: new_time_booked', () => {
    expect(noTimeCancelRefusalOf(facts('2026-12-10T10:00:00Z', { newTimeBooked: true }))).toBe(
      'new_time_booked',
    );
  });

  it('refuses it with no teacher’s postponement: not_teacher_postponed', () => {
    expect(noTimeCancelRefusalOf(facts('2026-12-10T10:00:00Z', { teacherPostponedAt: null }))).toBe(
      'not_teacher_postponed',
    );
  });
});

// 006:T029 (B-FA; SRS DEC-118's note; FR-757's and FR-758's notes; the owner's Q-s5.2 (a), Q-s8; lane
// s's Q-s4 (a)): `programme.noSuitableTime` and `programme.requestRefund`, keyed, over a recorded
// store: the programme read with no lock, then `programmes` and `enrollments`, read again; the
// refusals in order, each writing nothing and logging one line; the close through
// `closeAssessmentForRefund`. Written before the service, run red first.
describe('the student’s assessment ends (006:T029)', () => {
  const STUDENT = '0199d0a0-0000-7000-8000-00000000c002';
  const TEACHER = '0199d0a0-0000-7000-8000-00000000c001';
  const POSTPONED = new Date('2026-11-30T08:00:00Z');

  function endsWorld(
    change: {
      kind?: 'paid' | 'free';
      teacherPostponedAt?: Date | null;
      newTimeBooked?: boolean;
      absentTwice?: boolean;
      state?: 'awaiting_offer' | 'closed';
      now?: Date;
    } = {},
  ) {
    const calls: string[] = [];
    const lines: Record<string, unknown>[] = [];
    const ends = createAssessmentEnds({
      idempotency: {
        run: async <T>(_request: unknown, effect: (on: Transaction) => Promise<T>) => {
          calls.push('begin');
          try {
            const out = await effect(tx);
            calls.push('commit');
            return out;
          } catch (error) {
            calls.push('rollback');
            throw error;
          }
        },
      },
      settings: { read: async (_key, schema) => schema.parse(3) },
      log: { info: (fields: Record<string, unknown>) => void lines.push(fields) },
      deleteProgrammeCard: async () => undefined,
      clock: async () => change.now ?? new Date('2026-12-03T10:00:00Z'),
      store: {
        programmeFactsOf: async () => {
          calls.push('read programme');
          return {
            studentUserId: STUDENT,
            teacherUserId: TEACHER,
            status: 'confirmed' as const,
          };
        },
        lockProgramme: async () => void calls.push('lock programmes'),
        lockEnrollment: async () => void calls.push('lock enrollments'),
        assessmentOf: async () => ({
          state: change.state ?? ('awaiting_offer' as const),
          kind: change.kind ?? ('paid' as const),
          studentPostponedAt: null,
          teacherPostponedAt:
            change.teacherPostponedAt === undefined ? POSTPONED : change.teacherPostponedAt,
          claim: null,
        }),
        chainFacts: async () => ({
          newTimeBooked: change.newTimeBooked ?? false,
          teacherAbsentTwice: change.absentTwice ?? false,
        }),
      },
      close: async (_tx, id, kind, reason) => {
        calls.push(`close ${id} ${kind} ${reason}`);
        return kind === 'paid'
          ? { closed: true, caseId: 'case-1', returned: false }
          : { closed: true, returned: true };
      },
    });
    const live = { afterCommit: () => undefined };
    const input = { enrollmentId: PROGRAMME, idempotencyKey: 'end-key-0001' };
    return { calls, lines, ends, live, input };
  }

  const causeOf = async (call: Promise<unknown>) => {
    const error = await call.then(
      () => null,
      (caught: unknown) => caught,
    );
    return (error as { details?: { path: string; code: string }[] } | null)?.details?.find(
      ({ path }) => path === 'cause',
    )?.code;
  };

  it('noSuitableTime: closes a paid one with its case, under the programme’s then the enrollment’s lock', async () => {
    const w = endsWorld();
    await expect(w.ends.noSuitableTime(STUDENT, w.input, w.live)).resolves.toEqual({
      closed: true,
      refund: 'case_opened',
    });
    expect(w.calls).toEqual([
      'begin',
      'read programme',
      'lock programmes',
      'lock enrollments',
      'read programme',
      `close ${PROGRAMME} paid teacher_postponed_no_time`,
      'commit',
    ]);
  });

  it('noSuitableTime: returns a free one', async () => {
    const w = endsWorld({ kind: 'free' });
    await expect(w.ends.noSuitableTime(STUDENT, w.input, w.live)).resolves.toEqual({
      closed: true,
      refund: 'free_returned',
    });
  });

  it('noSuitableTime: each refusal on its own, nothing closed, one line', async () => {
    const cases = [
      [{ teacherPostponedAt: null }, 'not_teacher_postponed'],
      [{ newTimeBooked: true }, 'new_time_booked'],
      [{ now: new Date('2026-12-02T21:59:59Z') }, 'no_time_wait_not_passed'],
      [{ state: 'closed' }, 'closed'],
    ] as const;
    for (const [change, cause] of cases) {
      const w = endsWorld(change);
      expect(await causeOf(w.ends.noSuitableTime(STUDENT, w.input, w.live)), cause).toBe(cause);
      expect(w.calls.some((call) => call.startsWith('close'))).toBe(false);
      expect(w.lines).toHaveLength(1);
    }
  });

  it('requestRefund: refused not_absent_twice before the second absence; closes after it', async () => {
    const before = endsWorld();
    expect(await causeOf(before.ends.requestRefund(STUDENT, before.input, before.live))).toBe(
      'not_absent_twice',
    );
    const after = endsWorld({ absentTwice: true, kind: 'free' });
    await expect(after.ends.requestRefund(STUDENT, after.input, after.live)).resolves.toEqual({
      closed: true,
      refund: 'free_returned',
    });
    expect(after.calls).toContain(`close ${PROGRAMME} free teacher_absent`);
  });

  it('answers NOT_FOUND to anyone but the programme’s student', async () => {
    const w = endsWorld();
    const error: unknown = await w.ends
      .noSuitableTime(TEACHER, w.input, w.live)
      .catch((caught: unknown) => caught);
    expect((error as { code?: string }).code).toBe('NOT_FOUND');
  });
});

// 006:T029 (B-FA; SRS DEC-118; FR-756; the owner's Q-13 (a); the coordinator's Q-s10 (a) of
// 2026-12-01): a «did not happen» claim holds the offer's 24 h only while it waits for its answer and
// for at most `assessment_not_held_answer_hours` (48) from the claim. The example: a claim on Tuesday
// 18:00 Cairo, unanswered, still holds on Thursday 17:59 and no longer from Thursday 18:00; an answered
// claim stops holding at its answer. Written before the rule, run red first.
describe('a claim holds the offer only while it waits (006:T029, Q-s10 (a))', () => {
  const CLAIMED = new Date('2026-12-01T16:00:00Z');
  const claim = (answer: 'agreed' | 'refused' | null) => ({
    by: 'student' as const,
    at: CLAIMED,
    reason: 'لم تتم',
    sessionId: PROGRAMME,
    answer,
    answeredAt: answer === null ? null : new Date('2026-12-02T09:00:00Z'),
  });

  it('holds on Thursday 17:59 Cairo, unanswered', () => {
    expect(
      claimHolds(claim(null), new Date('2026-12-03T15:59:59Z'), { answer: 48, lead: 12 }),
    ).toBe(true);
  });

  it('no longer holds from Thursday 18:00 Cairo, unanswered', () => {
    expect(
      claimHolds(claim(null), new Date('2026-12-03T16:00:00Z'), { answer: 48, lead: 12 }),
    ).toBe(false);
  });

  it('stops holding at the answer, whichever it is, and never holds with no claim', () => {
    expect(
      claimHolds(claim('refused'), new Date('2026-12-02T10:00:00Z'), { answer: 48, lead: 12 }),
    ).toBe(false);
    expect(
      claimHolds(claim('agreed'), new Date('2026-12-02T10:00:00Z'), { answer: 48, lead: 12 }),
    ).toBe(false);
    expect(claimHolds(null, new Date('2026-12-02T10:00:00Z'), { answer: 48, lead: 12 })).toBe(
      false,
    );
  });

  // 002:T247 (DC-B): a claim asking for Thursday 08:00 Cairo stops holding Wednesday 20:00, 12 hours
  // before it, though its 48 hours run to Thursday 18:00.
  it('stops holding 12 hours before the new time it asks for, when that is earlier', () => {
    const asking = {
      ...claim(null)!,
      requested: {
        makeupTimeId: PROGRAMME,
        localDate: '2026-12-03',
        startTimeLocal: '08:00:00',
        timezone: 'Africa/Cairo',
      },
    };
    expect(claimHolds(asking, new Date('2026-12-02T17:59:59Z'), { answer: 48, lead: 12 })).toBe(
      true,
    );
    expect(claimHolds(asking, new Date('2026-12-02T18:00:00Z'), { answer: 48, lead: 12 })).toBe(
      false,
    );
  });

  it('reads the outcome waiting while the claim holds, and as sessions say once it no longer does', async () => {
    const delivered = { kind: 'delivered' as const, endsAt: new Date('2026-12-01T15:30:00Z') };
    const outcomeAt = (now: string) =>
      assessmentOutcomeHeld(
        tx,
        PROGRAMME,
        { answer: 48, lead: 12 },
        {
          claimOf: async () => claim(null),
          clock: async () => new Date(now),
          outcome: async (_tx, _id, context) =>
            context?.claimWaiting === true ? { kind: 'waiting' } : delivered,
        },
      );
    expect(await outcomeAt('2026-12-03T15:59:59Z')).toEqual({ kind: 'waiting' });
    expect(await outcomeAt('2026-12-03T16:00:00Z')).toEqual(delivered);
  });

  // 006:T029 amended (B-FA lane k; SRS DEC-118's note of 2026-12-01; FR-756's note): sessions decides
  // whether a waiting claim holds by its session's status (a `done` one holds nothing), so the reader
  // hands it the claim's session. Red first.
  it('hands sessions the waiting claim’s session, so a claim on a done session holds nothing', async () => {
    const contexts: unknown[] = [];
    await assessmentOutcomeHeld(
      tx,
      PROGRAMME,
      { answer: 48, lead: 12 },
      {
        claimOf: async () => claim(null),
        clock: async () => new Date('2026-12-02T10:00:00Z'),
        outcome: async (_tx, _id, context) => {
          contexts.push(context);
          return { kind: 'waiting' };
        },
      },
    );
    expect(contexts).toEqual([{ claimWaiting: true, claimSessionId: PROGRAMME }]);
  });
});

// ---------------------------------------------------------------------------------------------
// B-FA lane x (T030; Q-p2, Q-p3, the owner's «موافق», 2026-12-01; the review session's condition
// «one rule, one place»): the phone's two read fields are computed by the rule the student's ends
// enforce, never a second copy, and agree with them at the boundary. The example: the teacher
// postponed Monday 2026-11-30 10:00 Cairo, 3 days: the cancel is admitted from Thursday 2026-12-03
// 00:00 Cairo (2026-12-02T22:00Z), refused one second before. The refund: once absent refused, twice
// admitted. Written before the reads, run red first.
describe('the read fields agree with the student’s ends (B-FA lane x, Q-p2, Q-p3)', () => {
  const STUDENT = '0199d0a0-0000-7000-8000-00000000c002';
  const TEACHER = '0199d0a0-0000-7000-8000-00000000c001';
  const POSTPONED = new Date('2026-11-30T08:00:00Z');
  const OPENS = new Date('2026-12-02T22:00:00Z');

  function world(
    change: {
      teacherPostponedAt?: Date | null;
      newTimeBooked?: boolean;
      absentTwice?: boolean;
      state?: 'awaiting_offer' | 'closed';
      kind?: 'paid' | 'free' | 'none';
      now?: Date;
    } = {},
  ) {
    const store = {
      programmeFactsOf: async () => ({
        studentUserId: STUDENT,
        teacherUserId: TEACHER,
        status: 'confirmed',
      }),
      lockProgramme: async () => undefined,
      lockEnrollment: async () => undefined,
      assessmentOf: async () => ({
        state: change.state ?? ('awaiting_offer' as const),
        kind: change.kind ?? ('paid' as const),
        studentPostponedAt: null,
        teacherPostponedAt:
          change.teacherPostponedAt === undefined ? POSTPONED : change.teacherPostponedAt,
        claim: null,
      }),
      chainFacts: async () => ({
        newTimeBooked: change.newTimeBooked ?? false,
        teacherAbsentTwice: change.absentTwice ?? false,
      }),
    };
    const ends = createAssessmentEnds({
      idempotency: { run: async (_request, effect) => effect(tx) },
      settings: { read: async (_key, schema) => schema.parse(3) },
      log: { info: () => undefined },
      deleteProgrammeCard: async () => undefined,
      clock: async () => change.now ?? OPENS,
      store,
      close: async (_tx, _id, kind) =>
        kind === 'paid'
          ? { closed: true, caseId: 'case-1', returned: false }
          : { closed: true, returned: true },
    });
    const input = { enrollmentId: PROGRAMME, idempotencyKey: 'end-key-0002' };
    const live = { afterCommit: () => undefined };
    const cause = async (call: Promise<unknown>) =>
      (
        (await call.then(
          () => null,
          (caught: unknown) => caught,
        )) as { details?: { path: string; code: string }[] } | null
      )?.details?.find(({ path }) => path === 'cause')?.code ?? 'admitted';
    return {
      opensAt: () => noTimeCancelOpensAtFor(tx, PROGRAMME, 3, store),
      refundOpen: () => refundRequestOpenOf(tx, PROGRAMME, store),
      cancel: () => cause(ends.noSuitableTime(STUDENT, input, live)),
      refund: () => cause(ends.requestRefund(STUDENT, input, live)),
    };
  }

  it('the cancel’s instant: Thursday 00:00 Cairo after a Monday postponement', async () => {
    expect(await world().opensAt()).toEqual(OPENS);
  });

  it('day 2 (one second before it): the instant is still ahead, and the procedure refuses no_time_wait_not_passed', async () => {
    const now = new Date(addSeconds(OPENS, -1));
    const w = world({ now });
    expect(await w.opensAt()).toEqual(new Date(addSeconds(now, 1)));
    expect(await w.cancel()).toBe('no_time_wait_not_passed');
  });

  it('day 3 (at it): the instant is now, and the procedure admits the cancel', async () => {
    const w = world({ now: OPENS });
    expect((await w.opensAt())?.getTime()).toBe(OPENS.getTime());
    expect(await w.cancel()).toBe('admitted');
  });

  it('no teacher’s postponement: no instant, and the procedure refuses not_teacher_postponed', async () => {
    const w = world({ teacherPostponedAt: null });
    expect(await w.opensAt()).toBeNull();
    expect(await w.cancel()).toBe('not_teacher_postponed');
  });

  it('a new time booked: no instant, and the procedure refuses new_time_booked', async () => {
    const w = world({ newTimeBooked: true });
    expect(await w.opensAt()).toBeNull();
    expect(await w.cancel()).toBe('new_time_booked');
  });

  it('a programme past its offer: no instant, and the procedure refuses closed', async () => {
    const w = world({ state: 'closed' });
    expect(await w.opensAt()).toBeNull();
    expect(await w.cancel()).toBe('closed');
  });

  it('the teacher absent once: refundRequestOpen false, the procedure refuses not_absent_twice', async () => {
    const w = world();
    expect(await w.refundOpen()).toBe(false);
    expect(await w.refund()).toBe('not_absent_twice');
  });

  it('the teacher absent twice: refundRequestOpen true, the procedure admits it', async () => {
    const w = world({ absentTwice: true });
    expect(await w.refundOpen()).toBe(true);
    expect(await w.refund()).toBe('admitted');
  });

  it('absent twice on a programme with no assessment: false, and the procedure refuses closed', async () => {
    const w = world({ absentTwice: true, kind: 'none' });
    expect(await w.refundOpen()).toBe(false);
    expect(await w.refund()).toBe('closed');
  });
});

// 006:T029 amended (B-FA lane k; SRS DEC-118's note of 2026-12-01, the owner's «موافق على كله»; the
// review session's rule; FR-756's note; review 3, L2-3): the awaited offer's window, by
// `programme.offer`'s own rules, which a «did not happen» claim and its answer close with. The
// example: the assessment ended Monday 2026-11-30 19:00 Cairo (17:00Z), the offer's 24 h to Tuesday
// 19:00 Cairo (a limit since 006:T079, none while its time is open); sent, active, paused or closed no window runs; while the outcome waits it has no
// deadline; a later `no_offer` extension moves it.
describe('the awaited offer’s window (006:T029 amended, FR-756’s note)', () => {
  const ENDED = new Date('2026-11-30T17:00:00Z');
  const DUE = new Date('2026-12-01T17:00:00Z');
  // 006:T079 (SRS DEC-183): the offer's limit, 24 hours here.
  const HOURS = { limitHours: 24, answerHours: { answer: 48, lead: 12 } };
  type Facts = NonNullable<Awaited<ReturnType<OfferWindowReads['programmeFactsOf']>>>;
  const facts = (state: Facts['state']): Facts =>
    ({
      enrollmentId: PROGRAMME,
      studentUserId: OTHER_PROGRAMME,
      teacherUserId: OTHER_PROGRAMME,
      status: 'confirmed',
      state,
      offerDueAt: null,
      offerClosesAt: null,
      offerAskedAt: null,
      offerRemindedAt: null,
      payByAt: null,
      assessmentKind: 'paid',
      bookedAt: new Date('2026-11-20T10:00:00Z'),
    }) as Facts;
  const closesAt = (
    change: {
      readonly state?: Facts['state'] | null;
      readonly outcome?: 'delivered' | 'waiting';
      readonly extendedAt?: Date | null;
    } = {},
    hours: Parameters<typeof offerWindowClosesAtOf>[2] = HOURS,
  ) =>
    offerWindowClosesAtOf(tx, PROGRAMME, hours, {
      programmeFactsOf: async () =>
        change.state === null ? null : facts(change.state ?? 'awaiting_offer'),
      lastExtendedAt: async () => change.extendedAt ?? null,
      outcome: async () =>
        (change.outcome ?? 'delivered') === 'delivered'
          ? { kind: 'delivered', endsAt: ENDED }
          : { kind: 'waiting' },
    });

  it('closes at the offer’s deadline', async () => {
    expect(await closesAt()).toEqual(DUE);
  });

  // 006:T079: a claim then closes by its own hours alone.
  it('is none while the offer’s time is open', async () => {
    expect(await closesAt({}, { ...HOURS, limitHours: 0 })).toBeNull();
  });

  it('is none once the offer is sent, the programme active, paused or closed', async () => {
    for (const state of ['offered', 'active', 'paused', 'closed'] as const) {
      expect(await closesAt({ state })).toBeNull();
    }
  });

  it('is none for an enrollment that is no programme', async () => {
    expect(await closesAt({ state: null })).toBeNull();
  });

  it('is none while the outcome waits (a claim on student_no_show, a make-up pending)', async () => {
    expect(await closesAt({ outcome: 'waiting' })).toBeNull();
  });

  it('closes at an extension’s own 24 h', async () => {
    const extendedAt = new Date('2026-12-02T09:00:00Z');
    expect(await closesAt({ extendedAt })).toEqual(new Date('2026-12-03T09:00:00Z'));
  });
});
