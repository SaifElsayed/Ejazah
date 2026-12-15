// 006:T015 of specs/006-programme/tasks.md (R-508, R-509; SRS DEC-110, DEC-113; Q-1 (a)) — the
// `advance-programmes` job over a stand-in sweep: every minute, with no payload; a page at a time;
// a suspended programme left out; the windows' step for an unpaid offer, the month steps for a paid
// programme; the gateway asked before the steps and the survey read again after it; a recorded
// order's gateway call made after its step resolved (its commit), never inside it; one programme's
// failure logged by its id and reported, the rest still run; and the double run (R-API-14) over a
// world whose steps read the state they move from.
import { describe, expect, it } from 'vitest';

import {
  ADVANCE_PROGRAMMES,
  advanceProgrammes,
  type ProgrammeSweep,
} from './advance-programmes.js';
import { runOnceAndTwice } from './double-run.js';
import { EVERY_MINUTE } from './expire-cancellation-requests.js';

const A = '019a4a00-0000-7000-8000-0000000000a1';
const B = '019a4a00-0000-7000-8000-0000000000a2';
const C = '019a4a00-0000-7000-8000-0000000000a3';
const PAYMENT = '019a4a00-0000-7000-8000-0000000000f1';

interface World {
  /** The month's automatic order: none, recorded and unanswered, or answered. */
  order: 'none' | 'recorded' | 'answered';
  calls: string[];
  errors: Error[];
  lines: Readonly<Record<string, unknown>>[];
  /** The info lines: the job's refusal lines, and the stand-in step's own `renewal_opened`. */
  info: Readonly<Record<string, unknown>>[];
}

function sweepOf(world: World, change: Partial<ProgrammeSweep> = {}): ProgrammeSweep {
  let inStep = false;
  return {
    page: async (after) => {
      world.calls.push(`page after ${after ?? '-'}`);
      return after === undefined
        ? [
            { enrollmentId: A, state: 'offered' },
            { enrollmentId: B, state: 'active' },
            { enrollmentId: C, state: 'paused' },
          ]
        : [];
    },
    suspended: async () => new Set([C]),
    windows: {
      step: async (enrollmentId) => {
        world.calls.push(`windows ${enrollmentId === A ? 'A' : '?'}`);
        return 'none';
      },
    },
    months: {
      survey: async () => {
        world.calls.push('survey');
        if (world.order === 'recorded') return { ask: PAYMENT, steps: ['item'] };
        return { ask: null, steps: world.order === 'none' ? ['due'] : [] };
      },
      step: async (step) => {
        inStep = true;
        world.calls.push(`step ${step}`);
        try {
          if (step !== 'due' || world.order !== 'none') return { action: 'none' };
          world.order = 'recorded';
          return {
            action: 'due',
            charge: async () => {
              world.calls.push(inStep ? 'charge INSIDE the step' : 'charge after commit');
            },
          };
        } finally {
          inStep = false;
        }
      },
    },
    inquire: async (paymentId) => {
      world.calls.push(`inquire ${paymentId === PAYMENT ? 'the order' : '?'}`);
      world.order = 'answered';
      return 'paid';
    },
    // PR #165 r1 Major 1: no renewal due unless a case says so.
    renewals: {
      due: async () => ({ due: [], next: undefined }),
      openAtEnd: async () => 'none',
      ...noReleases,
    },
    ...change,
  };
}

// PR #165 r1 Major 1 (kernel.md's renewal-at-the-end row): after the programmes, the renewals' page
// (booking's `renewalsDue`), each due row's `openAtEnd` in turn, a suspended one left out as on the
// first page, paged by the page's own cursor; one row's failure logged by its id and reported.
const R1 = '019a4a00-0000-7000-8000-0000000000b1';
const R2 = '019a4a00-0000-7000-8000-0000000000b2';

/** 006:T047 (rule d): no weekly time to give back unless a case says so. */
const noReleases = {
  releasesDue: async () => ({ due: [], next: undefined }),
  releaseEndedMonth: async () => 'renewed',
} satisfies Partial<ProgrammeSweep['renewals']>;

/** The renewals' stand-in: two pages, the first with a suspended row (C), its steps recorded. */
function renewalsOf(world: World, failOn?: string): ProgrammeSweep['renewals'] {
  const name = (id: string) => (id === R1 ? 'R1' : id === R2 ? 'R2' : 'C');
  return {
    due: async (after) => {
      world.calls.push(`renewals after ${after === undefined ? '-' : name(after)}`);
      return after === undefined ? { due: [R1, C], next: C } : { due: [R2], next: undefined };
    },
    openAtEnd: async (id) => {
      world.calls.push(`openAtEnd ${name(id)}`);
      if (id === failOn) throw new Error('renewal boom');
      return 'renewal_opened';
    },
    ...noReleases,
  };
}

function jobOver(world: World, change: Partial<ProgrammeSweep> = {}, pageSize?: number) {
  return advanceProgrammes({
    sweep: sweepOf(world, change),
    log: {
      error: (fields) => world.lines.push(fields),
      info: (fields) => world.info.push(fields),
    },
    report: (error) => world.errors.push(error),
    ...(pageSize === undefined ? {} : { pageSize }),
  });
}

const fresh = (order: World['order'] = 'none'): World => ({
  order,
  calls: [],
  errors: [],
  lines: [],
  info: [],
});

/**
 * PR #165 r1, the review session's decision 3 (b): one due row (R1) whose step answers, run after
 * run, the next of `outcomes`; the step's own `renewal_opened` line written as the real step writes
 * it.
 */
function oneRowRenewals(world: World, outcomes: string[]): ProgrammeSweep['renewals'] {
  return {
    due: async () => ({ due: [R1], next: undefined }),
    openAtEnd: async (id) => {
      const outcome = outcomes.shift() ?? 'none';
      if (outcome === 'renewal_opened') {
        world.info.push({ endedEnrollmentId: id, reason: 'renewal_opened' });
      }
      return outcome;
    },
    ...noReleases,
  };
}

const refusalLine = (reason: string) => ({ endedEnrollmentId: R1, reason });

describe('advance-programmes (006:T015; R-508)', () => {
  it('runs every minute with no payload', () => {
    const job = jobOver(fresh());
    expect([job.name, job.schedule]).toEqual([ADVANCE_PROGRAMMES, EVERY_MINUTE]);
  });

  it('runs the windows’ step for an offer, the month steps for a paid programme, none for a suspended one', async () => {
    const world = fresh();
    await jobOver(world).handle({});
    expect(world.calls).toEqual([
      'page after -',
      'windows A',
      'survey',
      'step due',
      'charge after commit',
    ]);
  });

  it('red first: asks the gateway before the steps, with no step open, and reads the survey again', async () => {
    const world = fresh('recorded');
    await jobOver(world).handle({});
    expect(world.calls.slice(2)).toEqual(['survey', 'inquire the order', 'survey']);
  });

  it('the gateway’s call is made after its step resolved, never inside it', async () => {
    const world = fresh();
    await jobOver(world).handle({});
    expect(world.calls).toContain('charge after commit');
    expect(world.calls).not.toContain('charge INSIDE the step');
  });

  it('pages by the last enrollment id until a short page', async () => {
    const world = fresh();
    await jobOver(world, {}, 3).handle({});
    expect(world.calls.filter((call) => call.startsWith('page'))).toEqual([
      'page after -',
      `page after ${C}`,
    ]);
  });

  it('red first: one programme’s failure is logged by its id and reported; the next still runs', async () => {
    const world = fresh();
    await jobOver(world, {
      windows: {
        step: async () => {
          throw new Error('boom');
        },
      },
    }).handle({});
    expect(world.lines).toEqual([{ enrollmentId: A }]);
    expect(world.errors.map(({ message }) => message)).toEqual(['boom']);
    expect(world.calls).toContain('step due');
  });

  it('red first: after the programmes, runs the renewals’ step per due row, none for a suspended one, page after page', async () => {
    const world = fresh();
    await jobOver(world, { renewals: renewalsOf(world) }).handle({});
    expect(world.calls.slice(world.calls.indexOf('charge after commit') + 1)).toEqual([
      'renewals after -',
      'openAtEnd R1',
      'renewals after C',
      'openAtEnd R2',
    ]);
  });

  it('red first: one renewal’s failure is logged by its id and reported; the next still runs', async () => {
    const world = fresh();
    await jobOver(world, { renewals: renewalsOf(world, R1) }).handle({});
    expect(world.lines).toEqual([{ enrollmentId: R1 }]);
    expect(world.errors.map(({ message }) => message)).toEqual(['renewal boom']);
    expect(world.calls).toContain('openAtEnd R2');
  });

  // PR #165 r1, the review session's decision 3 (b): a refusal a later minute can clear is logged
  // once per row and reason by this worker process, then retried silently.
  it('red first: the same refused row on two runs writes one line', async () => {
    const world = fresh();
    const job = jobOver(world, { renewals: oneRowRenewals(world, ['time_taken', 'time_taken']) });
    await job.handle({});
    await job.handle({});
    expect(world.info).toEqual([refusalLine('time_taken')]);
  });

  it('red first: a reason change writes a second line, once', async () => {
    const world = fresh();
    const job = jobOver(world, {
      renewals: oneRowRenewals(world, [
        'time_taken',
        'party_suspended',
        'party_suspended',
        'package_inactive',
      ]),
    });
    for (let run = 0; run < 4; run += 1) await job.handle({});
    expect(world.info).toEqual([
      refusalLine('time_taken'),
      refusalLine('party_suspended'),
      refusalLine('package_inactive'),
    ]);
  });

  it('red first: a cleared cause still runs the step, and the renewal opens with its line', async () => {
    const world = fresh();
    const job = jobOver(world, {
      renewals: oneRowRenewals(world, ['payee_unverified', 'payee_unverified', 'renewal_opened']),
    });
    for (let run = 0; run < 3; run += 1) await job.handle({});
    expect(world.info).toEqual([
      refusalLine('payee_unverified'),
      { endedEnrollmentId: R1, reason: 'renewal_opened' },
    ]);
  });

  it('red first: a new job instance (a restart) logs the still-refused row once again', async () => {
    const world = fresh();
    const renewals = oneRowRenewals(world, ['time_taken', 'time_taken', 'time_taken']);
    const before = jobOver(world, { renewals });
    await before.handle({});
    await before.handle({});
    await jobOver(world, { renewals }).handle({});
    expect(world.info).toEqual([refusalLine('time_taken'), refusalLine('time_taken')]);
  });

  it('double run: the second run records nothing more and calls the gateway no second time (R-API-14)', async () => {
    const { once, twice } = await runOnceAndTwice({
      world: () => fresh(),
      run: async (world) => {
        // The gateway answers nothing about the recorded order: it stays unanswered.
        await jobOver(world, { inquire: async () => 'no_answer' }).handle({});
      },
      observe: (world) => ({
        order: world.order,
        charges: world.calls.filter((call) => call.startsWith('charge')).length,
      }),
    });
    expect(twice).toEqual(once);
    expect(once).toEqual({ order: 'recorded', charges: 1 });
  });
});

// 006:T047 (14) (SRS FR-BOOK-10 as amended 2026-12-12): after the renewals, the ended months whose
// weekly time is not released, page after page, a suspended one left out, one failure caught.
describe('006:T047 the sweep gives back the ended months’ weekly times, after the renewals', () => {
  const releasing = (world: World, failOn?: string): ProgrammeSweep['renewals'] => {
    const name = (id: string) => (id === R1 ? 'R1' : id === R2 ? 'R2' : 'C');
    return {
      ...renewalsOf(world),
      releasesDue: async (after) => {
        world.calls.push(`releases after ${after === undefined ? '-' : name(after)}`);
        return after === undefined ? { due: [R1, C], next: C } : { due: [R2], next: undefined };
      },
      releaseEndedMonth: async (id) => {
        world.calls.push(`release ${name(id)}`);
        if (id === failOn) throw new Error('release boom');
        return id === R1 ? 'slot_released' : 'may_still_open';
      },
    };
  };

  it('runs each page after the last renewal, none for a suspended one, and logs nothing of its own', async () => {
    const world = fresh();
    await jobOver(world, { renewals: releasing(world) }).handle({});
    expect(world.calls.slice(world.calls.indexOf('openAtEnd R2') + 1)).toEqual([
      'releases after -',
      'release R1',
      'releases after C',
      'release R2',
    ]);
    expect(world.info).toEqual([]);
  });

  it('one release’s failure is logged by its id and reported; the next still runs', async () => {
    const world = fresh();
    await jobOver(world, { renewals: releasing(world, R1) }).handle({});
    expect(world.lines).toEqual([{ enrollmentId: R1 }]);
    expect(world.errors.map(({ message }) => message)).toEqual(['release boom']);
    expect(world.calls).toContain('release R2');
  });
});
