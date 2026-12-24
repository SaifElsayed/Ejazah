// 006:T079 of specs/006-programme (the owner, 2026-12-23, «موافق على الكل»; SRS DEC-183; FR-706a as
// amended): the student's report of a late offer, over a recording store. The example: the assessment
// ended Monday 18:00 Cairo, so the button stands from Tuesday 18:00; pressed Tuesday 18:05, the
// administration's item opens with the report and the teacher is reminded at once; pressed again it
// answers the same instant and tells nobody. The rows, the locks and the races are
// `tests/db-integrity/late-offer.spec.ts`'.
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { LivePublisher } from '../../platform/live/live-publisher.js';
import type { AssessmentOutcome } from '../sessions/index.js';
import { type LateOfferStore, reportLateOffer } from './late-offer.service.js';
import type { ProgrammeFacts } from './programmes.repository.js';

const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ENROLLMENT = id(1);
const STUDENT = id(2);
const TEACHER = id(3);
const ITEM = id(4);
const KEY = 'late-offer-report-0001';
/** Cairo is UTC+2 in November: Monday 18:00 is 16:00Z. */
const MONDAY_END = new Date('2026-11-23T16:00:00Z');
const TUESDAY_1800 = new Date('2026-11-24T16:00:00Z');
const TUESDAY_1805 = new Date('2026-11-24T16:05:00Z');
const DELIVERED: AssessmentOutcome = { kind: 'delivered', endsAt: MONDAY_END };

interface World {
  readonly facts?: Partial<ProgrammeFacts>;
  readonly outcome?: AssessmentOutcome;
  readonly extendedAt?: Date | null;
  readonly now?: Date;
  readonly limitHours?: number;
  readonly item?: { readonly id: string; readonly reportedAt: Date | null } | null;
}

function world({
  facts,
  outcome = DELIVERED,
  extendedAt = null,
  now = TUESDAY_1805,
  limitHours = 0,
  item = null,
}: World = {}) {
  const calls: string[] = [];
  const told: unknown[] = [];
  const lines: Readonly<Record<string, unknown>>[] = [];
  const signals: unknown[] = [];
  const keyed: unknown[] = [];
  const store: LateOfferStore = {
    programmeFactsOf: async () => {
      calls.push('facts');
      return {
        enrollmentId: ENROLLMENT,
        studentUserId: STUDENT,
        teacherUserId: TEACHER,
        status: 'confirmed',
        state: 'awaiting_offer',
        offerDueAt: TUESDAY_1800,
        offerClosesAt: null,
        offerAskedAt: MONDAY_END,
        offerRemindedAt: null,
        payByAt: null,
        assessmentKind: 'paid',
        bookedAt: null,
        ...facts,
      };
    },
    keyShareTeacher: async (_tx, userId) => {
      calls.push(`key share users ${userId}`);
    },
    lockProgramme: async () => {
      calls.push('lock programmes');
    },
    lockEnrollment: async () => {
      calls.push('lock enrollments');
    },
    assessmentOutcome: async () => outcome,
    lastExtendedAt: async () => extendedAt,
    openItem: async () => item,
    insertItem: async (_tx, { kind, reportedAt }) => {
      calls.push(`insert ${kind} ${reportedAt?.toISOString() ?? 'unreported'}`);
      return ITEM;
    },
    markReported: async (_tx, requestId, at) => {
      calls.push(`report ${requestId} ${at.toISOString()}`);
    },
    markOfferPush: async (_tx, _id, push, at) => {
      calls.push(`mark ${push} ${at.toISOString()}`);
    },
  };
  const settings: Readonly<Record<string, number>> = {
    programme_offer_hours: 24,
    programme_offer_limit_hours: limitHours,
    programme_offer_quiet_days: 7,
    assessment_not_held_answer_hours: 48,
    first_session_lead_hours: 12,
  };
  const live = {
    afterCommit: (...signal: unknown[]) => {
      signals.push(signal);
    },
  } as unknown as LivePublisher;
  const report = (caller = STUDENT) =>
    reportLateOffer(caller, { enrollmentId: ENROLLMENT, idempotencyKey: KEY }, live, {
      idempotency: {
        run: async (request, effect) => {
          keyed.push(request);
          return effect({} as Transaction);
        },
      },
      settings: { read: async (key, schema) => schema.parse(settings[key]) },
      log: { info: (fields) => lines.push(fields) },
      notices: {
        record: async (_tx, notice) => {
          told.push(notice);
        },
      },
      clock: async () => now,
      store,
    });
  return { report, calls, told, lines, signals, keyed };
}

async function refusalOf(answer: Promise<unknown>): Promise<string> {
  const error: unknown = await answer.then(
    () => new Error('answered instead of refused'),
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(DomainError);
  const { code, details } = error as DomainError;
  return details?.[0]?.code === undefined ? code : `${code} ${details[0].code}`;
}

describe('programme.reportLateOffer (006:T079)', () => {
  it('opens the administration’s item with the report and reminds the teacher at once', async () => {
    const { report, calls, told, signals, keyed } = world();
    await expect(report()).resolves.toEqual({ reportedAt: TUESDAY_1805.toISOString() });
    // kernel.md: the teacher's row first, `FOR KEY SHARE`, then the programme and the enrollment.
    expect(calls).toEqual([
      'facts',
      `key share users ${TEACHER}`,
      'lock programmes',
      'lock enrollments',
      'facts',
      `insert no_offer ${TUESDAY_1805.toISOString()}`,
      `mark remind ${TUESDAY_1805.toISOString()}`,
    ]);
    expect(told).toEqual([
      { userId: TEACHER, type: 'programme_offer_late', payload: { enrollmentId: ENROLLMENT } },
    ]);
    expect(signals).toEqual([
      [[STUDENT, TEACHER], { type: 'enrollment', enrollmentId: ENROLLMENT }],
    ]);
    expect(keyed).toEqual([
      {
        scope: 'programme.reportLateOffer',
        key: KEY,
        actorId: STUDENT,
        input: { enrollmentId: ENROLLMENT },
      },
    ]);
  });

  it('writes the report on the item the sweep had opened, and reminds the teacher again', async () => {
    const { report, calls, told } = world({ item: { id: ITEM, reportedAt: null } });
    await report();
    expect(calls).toContain(`report ${ITEM} ${TUESDAY_1805.toISOString()}`);
    expect(calls.some((call) => call.startsWith('insert'))).toBe(false);
    expect(told).toHaveLength(1);
  });

  it('answers the first report’s instant on a second press, writing and telling nothing', async () => {
    const first = new Date('2026-11-24T16:01:00Z');
    const { report, calls, told, signals } = world({ item: { id: ITEM, reportedAt: first } });
    await expect(report()).resolves.toEqual({ reportedAt: first.toISOString() });
    expect(calls.filter((call) => /^(insert|report|mark)/.test(call))).toEqual([]);
    expect(told).toEqual([]);
    expect(signals).toEqual([]);
  });

  it('is refused too_early until the 24 hours have passed, at their end included', async () => {
    const { report, calls, lines } = world({ now: TUESDAY_1800 });
    expect(await refusalOf(report())).toBe('CONFLICT too_early');
    expect(calls.some((call) => call.startsWith('insert'))).toBe(false);
    expect(lines).toEqual([
      { studentUserId: STUDENT, enrollmentId: ENROLLMENT, reason: 'too_early' },
    ]);
    // An extension by the administration counts its 24 hours from the decision.
    const extended = world({ extendedAt: new Date('2026-11-24T16:01:00Z') });
    expect(await refusalOf(extended.report())).toBe('CONFLICT too_early');
  });

  it('is refused once the offer is sent, or the enrollment is no longer confirmed', async () => {
    for (const facts of [{ state: 'offered' }, { status: 'cancelled' }] as const) {
      const { report } = world({ facts });
      expect(await refusalOf(report())).toBe('CONFLICT not_awaiting_offer');
    }
  });

  it('is refused while the assessment is to be held again, or ended held by nobody', async () => {
    for (const outcome of [{ kind: 'waiting' }, { kind: 'ended', endsAt: MONDAY_END }] as const) {
      const { report } = world({ outcome });
      expect(await refusalOf(report())).toBe('CONFLICT assessment_not_delivered');
    }
  });

  it('is NOT_FOUND to anybody but the programme’s student, its teacher included', async () => {
    const { report, calls } = world();
    expect(await refusalOf(report(TEACHER))).toBe('NOT_FOUND');
    expect(calls).toEqual(['facts']);
  });

  it('opens the item without reminding the teacher once the offer’s limit has passed', async () => {
    const { report, calls, told } = world({ limitHours: 24 });
    await report();
    expect(calls.some((call) => call.startsWith('insert no_offer'))).toBe(true);
    expect(told).toEqual([]);
  });

  it('counts a programme with no assessment from its booking', async () => {
    const facts = { assessmentKind: 'none', bookedAt: MONDAY_END } as const;
    const { report } = world({ facts, outcome: { kind: 'waiting' } });
    await expect(report()).resolves.toEqual({ reportedAt: TUESDAY_1805.toISOString() });
  });
});
