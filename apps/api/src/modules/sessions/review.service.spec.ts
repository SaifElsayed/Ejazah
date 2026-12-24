// T033 of specs/004-sessions/tasks.md (FR-446, FR-450, FR-477; R-SESS-6; contracts/admin-surface.md,
// `sessions.review.*`; contracts/kernel.md, «evaluation, a review or dispute resolution») —
// `createSessionReview` over a recorded store. The queue: pages of `admin_list_page_size`, oldest
// first, each session's parties named (a deleted one unnamed), a cursor while more follow. The
// telemetry: a `scheduled` session refused `CONFLICT` `not_settled`, none `NOT_FOUND`, any other
// read. The resolution: the session read with no lock, the enrollment, then (T096) the session with its
// scheduled make-ups, then its remedy locked, and the session read again; one of the two review statuses written through the one writer of an
// administrator's outcome (`review_resolved`, the database's clock), then T015's check and its line
// on the transaction; any other status refused `CONFLICT` `not_under_review` (Q2), none `NOT_FOUND`,
// each with one log line of ids and the cause and nothing written. A make-up booked before the review is
// settled with the outcome (T096). Over the real tables:
// `tests/db-integrity/session-review.spec.ts`.
import type { SessionStatus } from '@ijazah/contracts';
import type { Telemetry } from '@ijazah/contracts/admin';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { isRefusalLogged } from '../../platform/errors/logged-refusal.js';
import {
  bindToTransaction,
  type LivePublisher,
  RequestLive,
  unboundBus,
} from '../../platform/live/live-publisher.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { AdminOutcomeWrite } from './admin-outcome.service.js';
import { administratorCall } from './administrator-call.fixtures.js';
import { NO_CASE } from './makeup-withdrawal.fixtures.js';
import type { QueuedSession, TelemetrySession } from './review.repository.js';
import { createSessionReview, type SessionReviewStore } from './review.service.js';

const tx = {} as Transaction;
// T085: an administrator's call binds an after-commit list to its transaction.
bindToTransaction(tx, new RequestLive(unboundBus, { warn: () => undefined }));
const ADMIN = '0199d0a0-0000-7000-8000-0000000000a1';
const SESSION = '0199d0a0-0000-7000-8000-000000000051';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const MAKEUP = '0199d0a0-0000-7000-8000-000000000041';
const REMEDY = '0199d0a0-0000-7000-8000-0000000000c1';
const STUDENT = '0199d0a0-0000-7000-8000-0000000000b1';
const TEACHER = '0199d0a0-0000-7000-8000-0000000000b2';
const AT = new Date('2026-11-10T09:00:00Z');
const RESOLVE = { sessionId: SESSION, outcome: 'done' as const, reason: 'انقطع الاتصال' };

const settings = (pageSize: number): SettingsReader => ({
  read: async (key) => {
    expect(key).toBe('admin_list_page_size');
    return pageSize as never;
  },
});

const queued = (n: number): QueuedSession => ({
  id: `0199d0a0-0000-7000-8000-00000000005${String(n)}`,
  enrollmentId: ENROLLMENT,
  status: n % 2 === 0 ? 'under_threshold' : 'provider_outage',
  startsAt: new Date('2026-11-01T06:00:00Z'),
  endsAt: new Date('2026-11-01T07:00:00Z'),
  simultaneousSeconds: 120 * n,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
});

const telemetrySession = (status: SessionStatus): TelemetrySession => ({
  id: SESSION,
  enrollmentId: ENROLLMENT,
  localDate: '2026-11-01' as TelemetrySession['localDate'],
  startTimeLocal: '08:00:00' as TelemetrySession['startTimeLocal'],
  timezone: 'Africa/Cairo',
  startsAt: new Date('2026-11-01T06:00:00Z'),
  endsAt: new Date('2026-11-01T07:00:00Z'),
  status,
  outcomeUnderDispute: null,
  simultaneousSeconds: 0,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
});

const TELEMETRY = { sessionId: SESSION } as Telemetry;

interface World {
  readonly first?: SessionStatus | null;
  readonly again?: SessionStatus | null;
  readonly queue?: readonly QueuedSession[];
  readonly pageSize?: number;
  readonly completes?: boolean;
  /** T096: the make-up booked before the review, and its start; its remedy is `booked`. */
  readonly makeupStartsAt?: Date;
}

function world({
  first = 'under_threshold',
  again = first,
  queue = [],
  pageSize = 2,
  completes = false,
  makeupStartsAt,
}: World = {}) {
  const journal: string[] = [];
  const logged: { fields: Record<string, unknown>; message: string }[] = [];
  const written: AdminOutcomeWrite[] = [];
  const makeups =
    makeupStartsAt === undefined
      ? []
      : [{ id: MAKEUP, status: 'scheduled', scheduledStartAt: makeupStartsAt }];
  let reads = 0;
  const row = (status: SessionStatus | null) =>
    status === null
      ? null
      : {
          id: SESSION,
          enrollmentId: ENROLLMENT,
          status,
          outcomeUnderDispute: null,
          studentUserId: STUDENT,
          teacherUserId: TEACHER,
        };
  const store: SessionReviewStore = {
    queuedSessions: async (_tx, after, limit) => {
      journal.push(`queue after ${after ?? '-'} limit ${String(limit)}`);
      return queue.slice(0, limit);
    },
    namesOf: async (_tx, ids) => {
      journal.push(`names ${ids.join(',')}`);
      return new Map([[STUDENT, 'آمال']]);
    },
    telemetrySession: async () => (first === null ? null : telemetrySession(first)),
    sessionToResolve: async (_tx, sessionId) => {
      expect(sessionId).toBe(SESSION);
      reads += 1;
      journal.push(reads === 1 ? 'read' : 'read again');
      return row(reads === 1 ? first : again);
    },
    lockSessions: async (_tx, ids) => {
      journal.push(`lock sessions ${ids.join(',')}`);
    },
    writeOutcome: async (_tx, write) => {
      journal.push(`write ${write.from}->${write.outcome} ${write.event.kind}`);
      written.push(write);
    },
    makeupsOf: async () => makeups,
    lockRemedyOfSession: async (_tx, sessionId) => {
      journal.push(`lock remedy of ${sessionId}`);
    },
    withdrawal: {
      makeupsOf: async () => makeups,
      remedyStateOf: async () =>
        makeupStartsAt === undefined ? null : { id: REMEDY, status: 'booked', caseId: null },
      withdrawMakeup: async (_tx, id) => {
        journal.push(`withdraw ${id}`);
        return true;
      },
      holdRemedy: async () => {
        throw new Error('a settlement holds no remedy');
      },
      lapseRemedy: async (_tx, id) => {
        journal.push(`lapse ${id}`);
        return true;
      },
      latestLapseKindOf: async () => null,
      reviveLapsedRemedy: async () => {
        throw new Error('no remedy lapsed');
      },
      recordEvents: async (_tx, events) => {
        journal.push(...events.map(({ kind, sessionId }) => `event ${kind} ${sessionId ?? ''}`));
      },
      ...NO_CASE,
    },
  };
  const service = createSessionReview({
    enrollments: {
      lockEnrollments: async (_tx, ids) => {
        journal.push(`lock enrollments ${ids.join(',')}`);
      },
    },
    completion: {
      completeIfDue: async (_tx, enrollmentId) => {
        journal.push(`completion ${enrollmentId}`);
        return completes;
      },
    },
    telemetry: {
      of: async (_tx, session) => {
        journal.push(`telemetry ${session.id}`);
        return TELEMETRY;
      },
    },
    settings: settings(pageSize),
    log: {
      info: (...args: unknown[]) => {
        logged.push({ fields: args[0] as Record<string, unknown>, message: args[1] as string });
      },
      warn: (...args: unknown[]) => {
        logged.push({ fields: args[0] as Record<string, unknown>, message: args[1] as string });
      },
    } as unknown as Parameters<typeof createSessionReview>[0]['log'],
    clock: async () => AT,
    store,
  });
  return { service, journal, logged, written };
}

async function refusalOf(call: Promise<unknown>): Promise<DomainError> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError)) throw new Error('expected a DomainError');
  expect(isRefusalLogged(thrown), `${thrown.code} marked «logged»`).toBe(true);
  return thrown;
}

describe('sessions.review.list (FR-477)', () => {
  it('answers a page of the setting, parties named, a deleted one unnamed, and a cursor while more follow', async () => {
    const { service, journal } = world({ queue: [queued(1), queued(2), queued(3)], pageSize: 2 });
    const page = await service.list(tx, ADMIN, {});
    expect(journal).toEqual(['queue after - limit 3', `names ${STUDENT},${TEACHER}`]);
    expect(page.items.map(({ sessionId }) => sessionId)).toEqual([queued(1).id, queued(2).id]);
    expect(page.nextCursor).toBe(queued(2).id);
    expect(page.items[0]).toEqual({
      sessionId: queued(1).id,
      enrollmentId: ENROLLMENT,
      status: 'provider_outage',
      startsAt: '2026-11-01T06:00:00.000Z',
      endsAt: '2026-11-01T07:00:00.000Z',
      simultaneousSeconds: 120,
      parties: {
        student: { userId: STUDENT, displayName: 'آمال', deleted: false },
        teacher: { userId: TEACHER, displayName: null, deleted: true },
      },
    });
  });

  it('answers no cursor on the last page and reads after the cursor given', async () => {
    const { service, journal } = world({ queue: [queued(3)], pageSize: 2 });
    const page = await service.list(tx, ADMIN, { cursor: queued(2).id });
    expect(journal[0]).toBe(`queue after ${queued(2).id} limit 3`);
    expect(page.nextCursor).toBeUndefined();
    expect(page.items).toHaveLength(1);
  });
});

describe('sessions.review.get (GAP-2)', () => {
  it.each<SessionStatus>([
    'under_threshold',
    'provider_outage',
    'done',
    'teacher_no_show',
    'disputed',
    'cancelled_by_admin',
    'cancelled_by_agreement',
  ])('reads the telemetry of a %s session', async (status) => {
    const { service, journal, logged } = world({ first: status });
    expect(await service.get(tx, ADMIN, { sessionId: SESSION })).toBe(TELEMETRY);
    expect(journal).toEqual([`telemetry ${SESSION}`]);
    expect(logged).toEqual([]);
  });

  it('refuses a scheduled session CONFLICT not_settled, with one line', async () => {
    const { service, journal, logged } = world({ first: 'scheduled' });
    const refused = await refusalOf(service.get(tx, ADMIN, { sessionId: SESSION }));
    expect(refused.code).toBe('CONFLICT');
    expect(refused.details).toEqual([{ path: 'cause', code: 'not_settled' }]);
    expect(journal).toEqual([]);
    expect(logged).toEqual([
      {
        fields: {
          adminId: ADMIN,
          sessionId: SESSION,
          enrollmentId: ENROLLMENT,
          errorCode: 'CONFLICT',
          cause: 'not_settled',
        },
        message: 'A session review call was refused',
      },
    ]);
  });

  it('refuses a session that does not exist NOT_FOUND, with one line', async () => {
    const { service, logged } = world({ first: null });
    expect((await refusalOf(service.get(tx, ADMIN, { sessionId: SESSION }))).code).toBe(
      'NOT_FOUND',
    );
    expect(logged).toEqual([
      {
        fields: { adminId: ADMIN, sessionId: SESSION, errorCode: 'NOT_FOUND', cause: 'not_found' },
        message: 'A session review call was refused',
      },
    ]);
  });
});

describe('sessions.review.resolve (R-SESS-6, FR-450)', () => {
  it.each<SessionStatus>(['under_threshold', 'provider_outage'])(
    'locks the enrollment then the session, reads again, writes the outcome of a %s session, then checks completion',
    async (status) => {
      const { service, journal, written, logged } = world({ first: status });
      // 002:T219: the status it found, for the audit entry.
      expect(await service.resolve(tx, ADMIN, RESOLVE)).toEqual({
        answer: { sessionId: SESSION, status: 'done' },
        previousStatus: status,
      });
      expect(journal).toEqual([
        'read',
        `lock enrollments ${ENROLLMENT}`,
        `lock sessions ${SESSION}`,
        `lock remedy of ${SESSION}`,
        'read again',
        `write ${status}->done review_resolved`,
        `completion ${ENROLLMENT}`,
      ]);
      expect(written).toEqual([
        {
          sessionId: SESSION,
          enrollmentId: ENROLLMENT,
          from: status,
          outcome: 'done',
          adminId: ADMIN,
          at: AT,
          event: { kind: 'review_resolved' },
        },
      ]);
      // The resolution's line names ids and the outcome, never the reason.
      expect(logged).toEqual([
        {
          fields: { adminId: ADMIN, sessionId: SESSION, enrollmentId: ENROLLMENT, outcome: 'done' },
          message: 'A session under review was resolved',
        },
      ]);
    },
  );

  // T096 (V4; FR-MAKEUP-1): a lesson that reached the review with its make-up booked.
  describe('with a make-up booked before the review (T096)', () => {
    const LATER = new Date('2026-11-12T09:00:00Z');
    /** A call's transaction, what its after-commit list was told recorded. */
    const told = () => {
      const signals: unknown[] = [];
      const called = {} as Transaction;
      bindToTransaction(called, {
        afterCommit: (userIds: readonly string[], event: unknown) =>
          void signals.push([[...userIds], event]),
        afterCommitDo: () => undefined,
      } as unknown as LivePublisher);
      return { called, signals };
    };

    it.each(['done', 'student_no_show'] as const)(
      'settled %s: the make-up locked with the session, withdrawn and the remedy lapsed, both parties told',
      async (outcome) => {
        const { service, journal, logged } = world({
          first: 'provider_outage',
          makeupStartsAt: LATER,
        });
        const { called, signals } = told();
        await service.resolve(called, ADMIN, { ...RESOLVE, outcome });
        expect(journal).toEqual([
          'read',
          `lock enrollments ${ENROLLMENT}`,
          `lock sessions ${MAKEUP},${SESSION}`,
          `lock remedy of ${SESSION}`,
          'read again',
          `write provider_outage->${outcome} review_resolved`,
          `withdraw ${MAKEUP}`,
          `event makeup_withdrawn ${MAKEUP}`,
          `lapse ${REMEDY}`,
          `event remedy_lapsed_by_ruling ${SESSION}`,
          `completion ${ENROLLMENT}`,
        ]);
        expect(logged[0]).toEqual({
          fields: { sessionId: SESSION, makeupSessionId: MAKEUP, action: 'makeup_withdrawn' },
          message: 'A ruling withdrew the make-up',
        });
        const both = [STUDENT, TEACHER];
        expect(signals).toEqual([
          [both, { type: 'session', sessionId: SESSION, enrollmentId: ENROLLMENT }],
          [both, { type: 'session', sessionId: MAKEUP, enrollmentId: ENROLLMENT }],
          [both, { type: 'enrollment', enrollmentId: ENROLLMENT }],
        ]);
      },
    );

    it.each([
      ['an absence of the teacher’s', 'teacher_no_show', LATER],
      ['an absence of both', 'both_no_show', LATER],
      ['«تمت» after the make-up started', 'done', AT],
    ] as const)('settled %s: the make-up stays, nobody told', async (_name, outcome, startsAt) => {
      const { service, journal } = world({ first: 'provider_outage', makeupStartsAt: startsAt });
      const { called, signals } = told();
      await service.resolve(called, ADMIN, { ...RESOLVE, outcome });
      expect(journal.filter((line) => /^(withdraw|lapse|event)/.test(line))).toEqual([]);
      expect(signals).toEqual([]);
    });
  });

  // T085: the line is written once the call's transaction has committed, and never after a rollback.
  describe('the check completes the enrollment (T085)', () => {
    const COMPLETED = { fields: { enrollmentId: ENROLLMENT }, message: 'Enrollment completed' };
    const completedLines = (logged: readonly { readonly message: string }[]) =>
      logged.filter(({ message }) => message === COMPLETED.message);

    it('committed: one completion line, not before the commit', async () => {
      const { service, logged } = world({ completes: true });
      await administratorCall(async (called) => {
        await service.resolve(called, ADMIN, { ...RESOLVE, outcome: 'teacher_no_show' });
        expect(completedLines(logged)).toEqual([]);
      });
      expect(completedLines(logged)).toEqual([COMPLETED]);
    });

    it('committed with the completion not due: no completion line', async () => {
      const { service, journal, logged } = world({ completes: false });
      await administratorCall((called) => service.resolve(called, ADMIN, RESOLVE));
      expect(journal).toContain(`completion ${ENROLLMENT}`);
      expect(completedLines(logged)).toEqual([]);
    });

    it.each(['the audit write', 'the commit'] as const)(
      'rolled back by %s after the check: no completion line',
      async (fails) => {
        const { service, journal, logged } = world({ completes: true });
        await expect(
          administratorCall((called) => service.resolve(called, ADMIN, RESOLVE), fails),
        ).rejects.toThrow();
        expect(journal).toContain(`completion ${ENROLLMENT}`);
        expect(completedLines(logged)).toEqual([]);
      },
    );

    it('on a transaction no caller bound an after-commit list to: refused, nothing read or written', async () => {
      const { service, journal } = world({ completes: true });
      await expect(service.resolve({} as Transaction, ADMIN, RESOLVE)).rejects.toThrow(
        'after-commit list',
      );
      expect(journal).toEqual([]);
    });
  });

  it.each<SessionStatus>([
    'scheduled',
    'done',
    'student_no_show',
    'teacher_no_show',
    'both_no_show',
    'disputed',
    'cancelled_by_admin',
    'cancelled_by_agreement',
  ])(
    'refuses a %s session CONFLICT not_under_review under the locks, writing nothing',
    async (status) => {
      const { service, journal, written, logged } = world({
        first: 'under_threshold',
        again: status,
      });
      const refused = await refusalOf(service.resolve(tx, ADMIN, RESOLVE));
      expect(refused.code).toBe('CONFLICT');
      expect(refused.details).toEqual([{ path: 'cause', code: 'not_under_review' }]);
      expect(journal).toEqual([
        'read',
        `lock enrollments ${ENROLLMENT}`,
        `lock sessions ${SESSION}`,
        `lock remedy of ${SESSION}`,
        'read again',
      ]);
      expect(written).toEqual([]);
      expect(logged).toEqual([
        {
          fields: {
            adminId: ADMIN,
            sessionId: SESSION,
            enrollmentId: ENROLLMENT,
            errorCode: 'CONFLICT',
            cause: 'not_under_review',
          },
          message: 'A session review call was refused',
        },
      ]);
    },
  );

  it('refuses a session that does not exist NOT_FOUND before any lock, writing nothing', async () => {
    const { service, journal, written, logged } = world({ first: null });
    expect((await refusalOf(service.resolve(tx, ADMIN, RESOLVE))).code).toBe('NOT_FOUND');
    expect(journal).toEqual(['read']);
    expect(written).toEqual([]);
    expect(logged).toHaveLength(1);
  });
});
