// T028 of specs/004-sessions/tasks.md (FR-462, FR-449; the notes under T028, Q3, Q8, Q11, and its
// follow-up on the sweeps' reads) — `createRemedyAdvance().run` over a recorded store, offer and
// completion: the due sessions read in pages after the run's instant less the dispute window (the
// database's clock), each offered on its own transaction with one line after its commit; a failure
// caught on its own, logged by its id and reported, the run going on; the frozen remedies offered
// again; T015's check over the confirmed enrollments whose sessions all have an outcome, each under
// its enrollment's lock, one line per completion and none for a postponement. The rules of one offer
// are `remedy-offer.service.ts`', shown on Postgres by `tests/db-integrity/remedy-offer.spec.ts`.
import { Writable } from 'node:stream';

import { beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { createLogger, type Logger } from '../../platform/logging/logger.js';
import type { EnrollmentPage } from './enrollment-side.port.js';
import type { Offered } from './remedy-offer.service.js';
import { createRemedyAdvance, type RemedyAdvanceStore } from './remedy-offer.sweep.js';
import type { ChoiceEndOutcome } from './remedy.service.js';

const tx = {} as Transaction;
const RUN_AT = new Date('2026-11-20T10:00:00Z');
const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;

let trace: string[];
let lines: Record<string, unknown>[];
let reported: Error[];
let log: Logger;
let failOn: Set<string>;
let due: string[];
let frozen: string[];
let confirmed: string[];
let settled: Set<string>;
let completes: Set<string>;
// T032.
let counters: { remedyId: string; counterProposedAt: Date; snapshotAnswerWindowHours: number }[];
let choiceEnded: string[];
let choiceOutcomes: Map<string, ChoiceEndOutcome>;
/** T111 of specs/003-booking: what each unanswered counter's end did (default: its proposal booked). */
let answerOutcomes: Map<string, ChoiceEndOutcome>;
/** 003:T130: the remedies on the make-up times, and the sessions whose check switches them. */
let onMakeupTimes: string[];
let switching: Set<string>;

const transactions: Transactions = {
  run: async (work) => {
    trace.push('begin');
    try {
      const answer = await work(tx);
      trace.push('commit');
      return answer;
    } catch (error) {
      trace.push('rollback');
      throw error;
    }
  },
};

const store: RemedyAdvanceStore = {
  // 003:T130 (rule d): every Teacher-No-Show and Both-No-Show is due at once, no instant asked.
  dueForOffer: async (_tx, after, limit) => {
    trace.push(`due after ${after ?? '-'}`);
    return due
      .filter((sessionId) => after === undefined || sessionId > after)
      .slice(0, limit)
      .map((sessionId) => ({ sessionId }));
  },
  frozenRemedies: async (_tx, after, limit) =>
    frozen
      .filter((remedyId) => after === undefined || remedyId > after)
      .slice(0, limit)
      .map((remedyId) => ({ remedyId, sessionId: `s-${remedyId}`, studentUserId: id(900) })),
  // 003:T130: the remedies placed on the make-up times still proposed.
  makeupTimesRemedies: async (_tx, after, limit) => {
    trace.push(`makeup times after ${after ?? '-'}`);
    return onMakeupTimes
      .filter((remedyId) => after === undefined || remedyId > after)
      .slice(0, limit)
      .map((remedyId) => ({ remedyId, sessionId: `m-${remedyId}` }));
  },
  enrollmentsSettledAmong: async (_tx, ids) => ids.filter((one) => settled.has(one)),
  // T032.
  pendingCounters: async (_tx, after, limit) => {
    trace.push(`counters after ${after ?? '-'}`);
    return counters
      .filter(({ remedyId }) => after === undefined || remedyId > after)
      .slice(0, limit);
  },
  choiceWindowsEnded: async (_tx, at, after, limit) => {
    trace.push(`choice ended by ${at.toISOString()} after ${after ?? '-'}`);
    return choiceEnded.filter((one) => after === undefined || one > after).slice(0, limit);
  },
};

function offered(sessionId: string, reoffered = false): Offered {
  return {
    remedyId: `r-${sessionId}`,
    sessionId,
    enrollmentId: id(500),
    status: 'proposed',
    proposedDate: '2026-12-03',
    reoffered,
    // 003:T130 (rule d).
    teacherUserId: id(901),
    placement: 'proposal',
    fallbackReason: null,
  };
}

function advance() {
  return createRemedyAdvance({
    transactions,
    offer: {
      offer: async (_tx, sessionId) => {
        trace.push(`offer ${sessionId}`);
        if (failOn.has(sessionId)) throw new Error('probe: this offer fails');
        return offered(sessionId, sessionId.startsWith('s-'));
      },
      // 003:T130: one remedy's check, switched when the fake says so.
      recheck: async (_tx, sessionId) => {
        trace.push(`recheck ${sessionId}`);
        if (failOn.has(sessionId)) throw new Error('probe: this check fails');
        return switching.has(sessionId)
          ? {
              outcome: 'switched',
              offered: {
                ...offered(sessionId, true),
                fallbackReason: 'no_free_occurrence',
              },
            }
          : { outcome: 'kept' };
      },
    },
    completion: {
      completeIfDue: async (_tx, enrollmentId) => {
        trace.push(`complete ${enrollmentId}`);
        if (failOn.has(enrollmentId)) throw new Error('probe: this completion fails');
        return completes.has(enrollmentId);
      },
    },
    enrollments: {
      enrollmentPage: async (_tx, filter, cursor, batchSize): Promise<EnrollmentPage> => {
        expect(filter).toEqual({ status: 'confirmed' });
        const rest = confirmed.filter((one) => cursor === undefined || one < cursor);
        const items = rest.slice(0, batchSize).map((enrollmentId) => ({
          enrollmentId,
          studentUserId: id(900),
          teacherUserId: id(901),
          status: 'confirmed' as const,
          track: 'recitation' as const,
          sessionCount: 4,
          cancellationReason: null,
          slotReleasedAt: null,
          programme: false,
        }));
        const last = items.at(-1);
        return rest.length > items.length && last !== undefined
          ? { items, nextCursor: last.enrollmentId }
          : { items };
      },
      lockEnrollments: async (_tx, ids) => {
        trace.push(`lock enrollments ${ids.join(',')}`);
      },
    },
    log,
    pageSize: 2,
    report: (error) => reported.push(error),
    clock: async () => RUN_AT,
    // T032: the windows' ends, one remedy at a time (`remedy.service.ts`' own spec).
    windows: {
      endAnswerWindow: async (remedyId) => {
        trace.push(`end answer ${remedyId}`);
        if (failOn.has(remedyId)) throw new Error('probe: this hand-off fails');
        return answerOutcomes.get(remedyId) ?? 'booked';
      },
      bookAtChoiceEnd: async (remedyId) => {
        trace.push(`book ${remedyId}`);
        if (failOn.has(remedyId)) throw new Error('probe: this booking fails');
        return choiceOutcomes.get(remedyId) ?? 'booked';
      },
    },
    store,
  });
}

/** The log lines without the logger's own fields. */
const written = () =>
  lines.map(({ level, msg, time: _time, pid: _pid, hostname: _host, ...fields }) => ({
    level,
    msg,
    ...fields,
  }));

beforeEach(() => {
  trace = [];
  lines = [];
  reported = [];
  failOn = new Set();
  due = [];
  frozen = [];
  confirmed = [];
  settled = new Set();
  completes = new Set();
  counters = [];
  choiceEnded = [];
  choiceOutcomes = new Map();
  answerOutcomes = new Map();
  onMakeupTimes = [];
  switching = new Set();
  log = createLogger({
    level: 'info',
    destination: new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(JSON.parse(chunk.toString('utf8')) as Record<string, unknown>);
        done();
      },
    }),
  });
});

describe('advance-remedies: the offers (T028, FR-462, Q8, Q11)', () => {
  // 003:T130 (rule d: «ended by the run's instant less the dispute window» before it).
  it('reads the due sessions in pages, no dispute window waited for, each offered on its own transaction', async () => {
    due = [id(1), id(2), id(3)];
    const run = await advance().run();
    expect(run.offered).toEqual([`r-${id(1)}`, `r-${id(2)}`, `r-${id(3)}`]);
    expect(trace.filter((step) => step.startsWith('due'))).toEqual([
      'due after -',
      `due after ${id(2)}`,
    ]);
    expect(trace.filter((step) => step === 'begin').length).toBeGreaterThanOrEqual(3 + 2);
  });

  it('writes one info line per offer after its commit, ids and the action only', async () => {
    due = [id(1)];
    await advance().run();
    expect(written()).toEqual([
      {
        level: 'info',
        msg: 'Remedy offered',
        remedyId: `r-${id(1)}`,
        sessionId: id(1),
        enrollmentId: id(500),
        action: 'offered',
      },
    ]);
    const offerAt = trace.indexOf(`offer ${id(1)}`);
    expect(trace[offerAt + 1]).toBe('commit');
  });

  it('catches one offer’s failure on its own: rolled back, logged by its id, reported, and the next still offered', async () => {
    due = [id(1), id(2)];
    failOn = new Set([id(1)]);
    const run = await advance().run();
    expect(run.failed).toEqual([id(1)]);
    expect(run.offered).toEqual([`r-${id(2)}`]);
    expect(reported.map(({ message }) => message)).toEqual(['probe: this offer fails']);
    expect(written().filter(({ level }) => level === 'error')).toEqual([
      { level: 'error', msg: 'Remedy offer failed', sessionId: id(1) },
    ]);
    expect(trace[trace.indexOf(`offer ${id(1)}`) + 1]).toBe('rollback');
  });

  it('offers each frozen remedy again, as a re-offer', async () => {
    frozen = [id(7)];
    const run = await advance().run();
    expect(run.reoffered).toEqual([`r-s-${id(7)}`]);
    expect(written()[0]).toMatchObject({ msg: 'Remedy offered', action: 'reoffered' });
  });
});

describe('advance-remedies: T015’s completion check (FR-449, Q3 (a))', () => {
  it('checks each confirmed enrollment whose sessions all have an outcome, under its enrollment’s lock, one line per completion', async () => {
    confirmed = [id(30), id(20), id(10)];
    settled = new Set([id(30), id(10)]);
    completes = new Set([id(30)]);
    const run = await advance().run();
    expect(run.completed).toEqual([id(30)]);
    expect(trace.filter((step) => step.startsWith('lock') || step.startsWith('complete'))).toEqual([
      `lock enrollments ${id(30)}`,
      `complete ${id(30)}`,
      `lock enrollments ${id(10)}`,
      `complete ${id(10)}`,
    ]);
    expect(written()).toEqual([
      { level: 'info', msg: 'Enrollment completed', enrollmentId: id(30) },
    ]);
  });

  it('catches one completion’s failure on its own, logged by its id and reported', async () => {
    confirmed = [id(20), id(10)];
    settled = new Set([id(20), id(10)]);
    completes = new Set([id(10)]);
    failOn = new Set([id(20)]);
    const run = await advance().run();
    expect(run.failed).toEqual([id(20)]);
    expect(run.completed).toEqual([id(10)]);
    expect(written().filter(({ level }) => level === 'error')).toEqual([
      { level: 'error', msg: 'Enrollment completion failed', enrollmentId: id(20) },
    ]);
  });
});

// T032 of specs/004-sessions/tasks.md (FR-465, FR-466, FR-467; research R-311, "Windows ending"; D1;
// H5; A3; the follow-up under T028 on the sweeps' reads): the windows' ends, read in pages, each
// remedy on its own, its failure caught on its own, logged by its id and reported, the run going on.
describe('advance-remedies: the windows’ ends (T032)', () => {
  /** Proposed 2026-11-17T10:00Z with A = 72 h: its answer window closes at the run's instant. */
  const AT_THE_RUN = new Date('2026-11-17T10:00:00Z');

  // T111 of specs/003-booking (DEC-84): an unanswered counter is released and its proposal booked,
  // never handed to a case.
  it('ends each pending counter whose answer window has closed by the run’s instant (D1), its proposal booked, a later one left; read in pages', async () => {
    counters = [
      { remedyId: id(41), counterProposedAt: AT_THE_RUN, snapshotAnswerWindowHours: 72 },
      { remedyId: id(42), counterProposedAt: AT_THE_RUN, snapshotAnswerWindowHours: 73 },
      {
        remedyId: id(43),
        counterProposedAt: new Date('2026-11-01T10:00:00Z'),
        snapshotAnswerWindowHours: 1,
      },
    ];
    const run = await advance().run();
    expect(run.booked).toEqual([id(41), id(43)]);
    expect(run.handedOff).toEqual([]);
    expect(
      trace.filter((step) => step.startsWith('counters') || step.startsWith('end answer')),
    ).toEqual([
      'counters after -',
      `end answer ${id(41)}`,
      `counters after ${id(42)}`,
      `end answer ${id(43)}`,
    ]);
  });

  it('counts what each unanswered counter’s end did: booked in booked, refused or deadlocked in retried, nothing in handedOff (T111)', async () => {
    counters = [44, 45, 46, 47].map((n) => ({
      remedyId: id(n),
      counterProposedAt: AT_THE_RUN,
      snapshotAnswerWindowHours: 72,
    }));
    answerOutcomes = new Map<string, ChoiceEndOutcome>([
      [id(45), 'refused'],
      [id(46), 'deadlocked'],
      [id(47), 'not_due'],
    ]);
    const run = await advance().run();
    expect(run.booked).toEqual([id(44)]);
    expect(run.retried).toEqual([id(45), id(46)]);
    expect(run.handedOff).toEqual([]);
    expect(run.failed).toEqual([]);
  });

  it('books, retries or hands over each remedy whose choice window has closed by the run’s instant, read in pages', async () => {
    choiceEnded = [id(51), id(52), id(53), id(54)];
    choiceOutcomes = new Map<string, ChoiceEndOutcome>([
      [id(52), 'refused'],
      [id(53), 'handed_off'],
      [id(54), 'deadlocked'],
    ]);
    const run = await advance().run();
    expect(run.booked).toEqual([id(51)]);
    expect(run.handedOff).toEqual([id(53)]);
    expect(run.retried).toEqual([id(52), id(54)]);
    expect(trace.filter((step) => step.startsWith('choice ended'))).toEqual([
      'choice ended by 2026-11-20T10:00:00.000Z after -',
      `choice ended by 2026-11-20T10:00:00.000Z after ${id(52)}`,
      `choice ended by 2026-11-20T10:00:00.000Z after ${id(54)}`,
    ]);
  });

  it('catches one remedy’s failure on its own: logged by its id, reported, the next still advanced', async () => {
    counters = [{ remedyId: id(61), counterProposedAt: AT_THE_RUN, snapshotAnswerWindowHours: 72 }];
    choiceEnded = [id(62), id(63)];
    failOn = new Set([id(61), id(62)]);
    const run = await advance().run();
    expect(run.failed).toEqual([id(61), id(62)]);
    expect(run.booked).toEqual([id(63)]);
    expect(reported.map(({ message }) => message)).toEqual([
      'probe: this hand-off fails',
      'probe: this booking fails',
    ]);
    expect(written().filter(({ level }) => level === 'error')).toEqual([
      { level: 'error', msg: 'Remedy answer window end failed', remedyId: id(61) },
      { level: 'error', msg: 'Remedy choice window end failed', remedyId: id(62) },
    ]);
  });

  it('ends the windows after the offers and before the completion check, so a make-up booked this run holds its enrollment open', async () => {
    due = [id(1)];
    choiceEnded = [id(71)];
    confirmed = [id(72)];
    settled = new Set([id(72)]);
    await advance().run();
    const order = ['offer', 'book', 'complete'].map((step) =>
      trace.findIndex((one) => one.startsWith(step)),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

// 003:T130 of specs/003-booking (SRS DEC-111, FR-MAKEUP-3 as amended; Q-4 (a)): each remedy placed on
// the make-up times is checked on its own transaction, after the re-offers and before the windows'
// ends; one switched to the proposal writes the fallback's one warn line after its commit.
describe('advance-remedies: the make-up times check (003:T130)', () => {
  it('checks each make-up times remedy in pages, one warn line per switch, ids and the reason only', async () => {
    onMakeupTimes = [id(81), id(82), id(83)];
    switching = new Set([`m-${id(82)}`]);
    const run = await advance().run();
    expect(run.switched).toEqual([id(82)]);
    expect(trace.filter((step) => step.startsWith('makeup times'))).toEqual([
      'makeup times after -',
      `makeup times after ${id(82)}`,
    ]);
    expect(written().filter(({ level }) => level === 'warn')).toEqual([
      {
        level: 'warn',
        msg: 'A remedy fell back from the make-up times to the proposal',
        remedyId: `r-m-${id(82)}`,
        sessionId: `m-${id(82)}`,
        enrollmentId: id(500),
        teacherUserId: id(901),
        reason: 'no_free_occurrence',
      },
    ]);
  });

  it('catches one check’s failure on its own, logged by its id and reported, the next still checked', async () => {
    onMakeupTimes = [id(84), id(85)];
    failOn = new Set([`m-${id(84)}`]);
    const run = await advance().run();
    expect(run.failed).toEqual([id(84)]);
    expect(trace).toContain(`recheck m-${id(85)}`);
    expect(written().filter(({ level }) => level === 'error')).toEqual([
      { level: 'error', msg: 'Remedy placement check failed', remedyId: id(84) },
    ]);
    expect(reported).toHaveLength(1);
  });

  it('checks after the re-offers and before the windows’ ends', async () => {
    frozen = [id(86)];
    onMakeupTimes = [id(87)];
    choiceEnded = [id(88)];
    await advance().run();
    const order = ['offer s-', 'recheck', 'book'].map((step) =>
      trace.findIndex((one) => one.startsWith(step)),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});
