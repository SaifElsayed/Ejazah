// T059 of specs/004-sessions/tasks.md (SRS FR-DISPUTE-7; FR-439, FR-472; research R-308, R-323
// GAP-3; contracts/kernel.md, the revision's and the correction's rows; the notes under T059, Q1 (a)
// and F2) — `createRevisions` over a recorded store and a recorded idempotency service. Each call is
// keyed through `runOn` on the call's transaction before any lock, its input hashed without the
// key; a replay answers the stored result and runs nothing. The revision locks the enrollment, the
// session, then the dispute, reads them again, and writes the session's outcome only, with one
// `dispute_revised` row naming the dispute; `notUndone` names a `party_*` ruling and an enrollment
// no longer confirmed. The correction locks the enrollment then the session and writes one
// `outcome_corrected` row. Each refusal is logged once and writes nothing. Over the real tables:
// `tests/db-integrity/ruling-revision.spec.ts`.
import type { SessionStatus } from '@ijazah/contracts';
import { addHours } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { isRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { EnrollmentCase, SessionDisputeRow } from '../moderation/index.js';
import type { AdminOutcomeWrite } from './admin-outcome.service.js';
import { createRevisions, type RevisionStore } from './revision.service.js';
import type { ReleasedShare } from './ruling-revision.port.js';

const tx = {} as Transaction;
const ADMIN = '0199d0a0-0000-7000-8000-0000000000a1';
const SESSION = '0199d0a0-0000-7000-8000-000000000051';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const DISPUTE = '0199d0a0-0000-7000-8000-0000000000d1';
const LATER = '0199d0a0-0000-7000-8000-0000000000d2';
const KEY = 'spec-revise-key-0001';
const END = new Date('2026-11-08T10:00:00Z');
const INSIDE = new Date('2026-11-09T10:00:00Z');
const PAST = new Date('2026-11-11T10:00:00Z');
/** 003:T131: a make-up of the session, and two of its starts: before INSIDE and after it. */
const MAKEUP = '0199d0a0-0000-7000-8000-000000000059';
const REMEDY = '0199d0a0-0000-7000-8000-0000000000c1';
const STARTED = new Date('2026-11-09T09:00:00Z');
const LATER_START = new Date('2026-11-10T18:00:00Z');
const PARTY_STUDENT = '0199d0a0-0000-7000-8000-0000000000b1';
const PARTY_TEACHER = '0199d0a0-0000-7000-8000-0000000000b2';
const REVISE = {
  disputeId: DISPUTE,
  outcome: 'done' as const,
  reason: 'خطأ في الحكم',
  idempotencyKey: KEY,
};
const CORRECT = {
  sessionId: SESSION,
  outcome: 'both_no_show' as const,
  reason: 'خطأ',
  idempotencyKey: KEY,
};

const disputeRow = (
  id: string,
  status: SessionDisputeRow['status'],
  resolution: SessionDisputeRow['resolution'] = status === 'resolved' ? 'upheld' : null,
): SessionDisputeRow => ({
  id,
  enrollmentId: ENROLLMENT,
  sessionId: SESSION,
  raisedByUserId: null,
  reason: 'سبب',
  status,
  createdAt: new Date('2026-11-08T11:00:00Z'),
  resolution,
  resolutionNotes: status === 'resolved' ? 'ملاحظة' : null,
  resolvedAt: status === 'resolved' ? new Date('2026-11-08T12:00:00Z') : null,
});

/** 004:T113: a ruling given two days after the session's dispute window. */
const LATE_RULING = new Date('2026-11-13T12:00:00Z');
const lateRow = { ...disputeRow(DISPUTE, 'resolved'), resolvedAt: LATE_RULING };

interface World {
  readonly status?: SessionStatus;
  readonly disputes?: readonly SessionDisputeRow[];
  /** 003:T131 (rule d: `hasRemedy` before it): the session's make-up's own start. */
  readonly makeupStartsAt?: Date | null;
  /** 003:T131: the session's make-ups and its remedy, as the withdrawal reads them. */
  readonly makeups?: readonly { id: string; status: string; scheduledStartAt: Date }[];
  readonly remedy?: {
    id: string;
    status: 'booked' | 'proposed' | 'held' | 'lapsed' | 'refund_case';
    caseId?: string;
  } | null;
  /** 004:T113: the enrollment's compensation cases, and how many other remedies its case holds. */
  readonly cases?: readonly EnrollmentCase[];
  readonly othersInCase?: number;
  /** PR #164 r1 Major 1: the kind of the session's latest lapse event. */
  readonly lastLapse?: 'remedy_lapsed' | 'remedy_lapsed_by_ruling' | null;
  readonly now?: Date;
  readonly enrollmentStatus?: 'confirmed' | 'cancelled';
  readonly replay?: unknown;
  readonly session?: boolean;
  /** 004:T113: the enrollment's releases; undefined where payments' port is not handed in. */
  readonly releases?: readonly ReleasedShare[];
  readonly adminSettledAt?: Date | null;
}

function world({
  status = 'teacher_no_show',
  disputes = [disputeRow(DISPUTE, 'resolved')],
  makeupStartsAt = null,
  makeups = [],
  remedy = null,
  lastLapse = null,
  cases = [],
  othersInCase = 0,
  now = INSIDE,
  enrollmentStatus = 'confirmed',
  replay,
  session = true,
  releases,
  adminSettledAt = null,
}: World = {}) {
  const journal: string[] = [];
  const logged: { fields: Record<string, unknown>; message: string }[] = [];
  const written: AdminOutcomeWrite[] = [];
  const store: RevisionStore = {
    disputeOf: async (_tx, id) => disputes.find((row) => row.id === id) ?? null,
    disputesOfSession: async () => disputes,
    sessionToRevise: async () =>
      session
        ? {
            id: SESSION,
            enrollmentId: ENROLLMENT,
            status,
            scheduledEndAt: END,
            makeupStartsAt,
            // Round 2 (Q-s2-3 (a); rule d): the session's two parties, told of a withdrawal.
            studentUserId: PARTY_STUDENT,
            teacherUserId: PARTY_TEACHER,
          }
        : null,
    revisionsOf: async () => [],
    adminSettledAtOf: async () => adminSettledAt,
    lockSessions: async (_tx, ids) => {
      journal.push(`lock sessions ${ids.join(',')}`);
    },
    lockDispute: async (_tx, id) => {
      journal.push(`lock disputes ${id}`);
    },
    // 003:T131.
    makeupsOf: async () => makeups,
    lockRemedyOfSession: async (_tx, sessionId) => {
      journal.push(`lock remedies of ${sessionId}`);
    },
    withdrawal: {
      makeupsOf: async () => makeups,
      remedyStateOf: async () => (remedy === null ? null : { caseId: null, ...remedy }),
      withdrawMakeup: async (_tx, id) => {
        journal.push(`withdraw ${id}`);
        return true;
      },
      holdRemedy: async (_tx, id) => {
        journal.push(`hold ${id}`);
        return true;
      },
      lapseRemedy: async (_tx, id, from) => {
        journal.push(`lapse ${id} from ${from.join('|')}`);
        return true;
      },
      latestLapseKindOf: async () => lastLapse,
      reviveLapsedRemedy: async (_tx, id) => {
        journal.push(`revive ${id}`);
        return true;
      },
      recordEvents: async (_tx, events) => {
        journal.push(
          `events ${events.map(({ kind, sessionId }) => `${kind}:${sessionId ?? ''}`).join(',')}`,
        );
      },
      casesOf: async () => cases,
      remediesOfCase: async () => othersInCase,
      closeCase: async (_tx, caseId, { status: closed, resolution, note, adminId }) => {
        journal.push(`close case ${caseId} ${closed} ${resolution} ${adminId} ${note}`);
        return now;
      },
    },
    writeOutcome: async (_tx, write) => {
      journal.push(`write ${write.from}->${write.outcome} ${write.event.kind}`);
      written.push(write);
    },
  };
  const settings: SettingsReader = {
    read: async (key) => {
      if (releases !== undefined && key === 'ruling_revision_hours') return 24 as never;
      expect(key).toBe('dispute_window_hours');
      return 72 as never;
    },
  };
  const service = createRevisions({
    enrollments: {
      lockEnrollments: async (_tx, ids) => {
        journal.push(`lock enrollments ${ids.join(',')}`);
      },
      // 006:T079: booking's half, asked once the outcome is written.
      openFeeCaseAfterRuling: async (_tx, id) => {
        journal.push(`fee case ${id}`);
        return true;
      },
      enrollmentFor: async () =>
        ({ status: enrollmentStatus }) as Awaited<
          ReturnType<Parameters<typeof createRevisions>[0]['enrollments']['enrollmentFor']>
        >,
    },
    idempotency: {
      runOn: async (keyedTx, request, effect) => {
        journal.push(`key ${request.scope} ${request.actorId} ${JSON.stringify(request.input)}`);
        expect(request.key).toBe(KEY);
        if (replay !== undefined) return { outcome: replay as never, replayed: true };
        return { outcome: await effect(keyedTx), replayed: false };
      },
    },
    settings,
    log: {
      info: (...args: unknown[]) => {
        logged.push({ fields: args[0] as Record<string, unknown>, message: args[1] as string });
      },
      warn: (...args: unknown[]) => {
        logged.push({ fields: args[0] as Record<string, unknown>, message: args[1] as string });
      },
    } as unknown as Parameters<typeof createRevisions>[0]['log'],
    clock: async () => now,
    store,
    ...(releases === undefined
      ? {}
      : {
          releases: {
            releasesOf: async (_tx, ids) => {
              expect(ids).toEqual([ENROLLMENT]);
              return releases;
            },
          },
        }),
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

const REVISE_KEY = `key disputes.revise ${ADMIN} ${JSON.stringify({ disputeId: DISPUTE, outcome: 'done', reason: REVISE.reason })}`;
const REVISE_LOCKS = [
  `lock enrollments ${ENROLLMENT}`,
  `lock sessions ${SESSION}`,
  // 003:T131 (rule d): the session's remedy after it, before the dispute.
  `lock remedies of ${SESSION}`,
  `lock disputes ${DISPUTE}`,
];

describe('disputes.revise (FR-472)', () => {
  it('keys first, locks the enrollment, the session and the dispute, then writes the outcome and one dispute_revised row', async () => {
    const { service, journal, written, logged } = world();
    expect(await service.reviseRuling(tx, ADMIN, REVISE)).toEqual({
      outcome: {
        disputeId: DISPUTE,
        sessionStatus: 'done',
        previousStatus: 'teacher_no_show',
        notUndone: [],
      },
      replayed: false,
    });
    expect(journal).toEqual([
      REVISE_KEY,
      ...REVISE_LOCKS,
      'write teacher_no_show->done dispute_revised',
    ]);
    expect(written[0]).toEqual({
      sessionId: SESSION,
      enrollmentId: ENROLLMENT,
      from: 'teacher_no_show',
      outcome: 'done',
      adminId: ADMIN,
      at: INSIDE,
      event: { kind: 'dispute_revised', disputeId: DISPUTE, outcomeBefore: 'teacher_no_show' },
    });
    expect(logged).toEqual([
      {
        fields: {
          adminId: ADMIN,
          disputeId: DISPUTE,
          sessionId: SESSION,
          enrollmentId: ENROLLMENT,
          previousStatus: 'teacher_no_show',
          sessionStatus: 'done',
        },
        message: 'A dispute ruling was revised',
      },
    ]);
  });

  it.each(['party_suspended', 'party_banned'] as const)(
    'names a %s ruling and an ended enrollment in notUndone, undoing neither',
    async (resolution) => {
      const { service, journal } = world({
        disputes: [disputeRow(DISPUTE, 'resolved', resolution)],
        enrollmentStatus: 'cancelled',
      });
      const { outcome } = await service.reviseRuling(tx, ADMIN, REVISE);
      expect(outcome.notUndone).toEqual([resolution, 'enrollment_ended']);
      expect(journal.filter((line) => line.startsWith('standing'))).toEqual([]);
    },
  );

  it('answers a replay from the key’s row, running nothing', async () => {
    const stored = {
      disputeId: DISPUTE,
      sessionStatus: 'done',
      previousStatus: 'done',
      notUndone: [],
    };
    const { service, journal, written } = world({ replay: stored });
    expect(await service.reviseRuling(tx, ADMIN, REVISE)).toEqual({
      outcome: stored,
      replayed: true,
    });
    expect(journal).toEqual([REVISE_KEY]);
    expect(written).toEqual([]);
  });

  it.each<[string, World, string, string | undefined]>([
    [
      'an outage reclassification',
      { status: 'provider_outage' },
      'SESSION_UNDER_REVIEW',
      undefined,
    ],
    [
      'this dispute open',
      { status: 'disputed', disputes: [disputeRow(DISPUTE, 'open')] },
      'DISPUTE_OPEN',
      undefined,
    ],
    [
      'another dispute open',
      {
        status: 'disputed',
        disputes: [disputeRow(DISPUTE, 'resolved'), disputeRow(LATER, 'open')],
      },
      'DISPUTE_OPEN',
      undefined,
    ],
    ['the window closed', { now: PAST }, 'RULING_FINAL', 'window_closed'],
    // 003:T131 (rule d: «a remedy existing», `remedy_offered`, before it).
    ['the make-up started', { makeupStartsAt: STARTED }, 'RULING_FINAL', 'makeup_started'],
    [
      'a later ruling',
      { disputes: [disputeRow(DISPUTE, 'resolved'), disputeRow(LATER, 'resolved')] },
      'RULING_SUPERSEDED',
      undefined,
    ],
  ])(
    'refuses %s, under the locks, writing nothing, logged once',
    async (_name, given, code, cause) => {
      const { service, journal, written, logged } = world(given);
      const refused = await refusalOf(service.reviseRuling(tx, ADMIN, REVISE));
      expect(refused.code).toBe(code);
      expect(refused.details).toEqual(
        cause === undefined ? undefined : [{ path: 'cause', code: cause }],
      );
      expect(journal).toEqual([REVISE_KEY, ...REVISE_LOCKS]);
      expect(written).toEqual([]);
      expect(logged).toEqual([
        {
          fields: {
            adminId: ADMIN,
            disputeId: DISPUTE,
            sessionId: SESSION,
            enrollmentId: ENROLLMENT,
            errorCode: code,
            ...(cause === undefined ? {} : { cause }),
          },
          message: 'A ruling revision was refused',
        },
      ]);
    },
  );

  it('refuses no session dispute NOT_FOUND before any lock', async () => {
    const { service, journal, logged } = world({ disputes: [] });
    expect((await refusalOf(service.reviseRuling(tx, ADMIN, REVISE))).code).toBe('NOT_FOUND');
    expect(journal).toEqual([REVISE_KEY]);
    expect(logged).toHaveLength(1);
  });
});

const CORRECT_KEY = `key sessions.review.revise ${ADMIN} ${JSON.stringify({ sessionId: SESSION, outcome: 'both_no_show', reason: CORRECT.reason })}`;
const CORRECT_LOCKS = [
  `lock enrollments ${ENROLLMENT}`,
  `lock sessions ${SESSION}`,
  // 003:T131 (rule d).
  `lock remedies of ${SESSION}`,
];

describe('sessions.review.revise (FR-439)', () => {
  it('keys first, locks the enrollment then the session, then writes the outcome and one outcome_corrected row', async () => {
    const { service, journal, written } = world({ status: 'done', disputes: [] });
    expect(await service.correctOutcome(tx, ADMIN, CORRECT)).toEqual({
      outcome: { sessionId: SESSION, sessionStatus: 'both_no_show', previousStatus: 'done' },
      replayed: false,
    });
    expect(journal).toEqual([
      CORRECT_KEY,
      ...CORRECT_LOCKS,
      'write done->both_no_show outcome_corrected',
    ]);
    expect(written[0]?.event).toEqual({ kind: 'outcome_corrected', outcomeBefore: 'done' });
    expect(written[0]?.at).toEqual(INSIDE);
  });

  it('answers a replay from the key’s row, running nothing', async () => {
    const stored = { sessionId: SESSION, sessionStatus: 'both_no_show', previousStatus: 'done' };
    const { service, journal, written } = world({ replay: stored, disputes: [] });
    expect(await service.correctOutcome(tx, ADMIN, CORRECT)).toEqual({
      outcome: stored,
      replayed: true,
    });
    expect(journal).toEqual([CORRECT_KEY]);
    expect(written).toEqual([]);
  });

  it.each<[string, World, string, readonly { path: string; code: string }[] | undefined]>([
    [
      'a scheduled session',
      { status: 'scheduled', disputes: [] },
      'CONFLICT',
      [{ path: 'cause', code: 'not_settled' }],
    ],
    [
      'a cancelled session',
      { status: 'cancelled_by_admin', disputes: [] },
      'CONFLICT',
      [{ path: 'cause', code: 'not_settled' }],
    ],
    [
      'a session under review',
      { status: 'under_threshold', disputes: [] },
      'SESSION_UNDER_REVIEW',
      undefined,
    ],
    [
      'a disputed session',
      { status: 'disputed', disputes: [disputeRow(DISPUTE, 'open')] },
      'DISPUTE_OPEN',
      undefined,
    ],
    [
      'the window closed',
      { status: 'done', disputes: [], now: PAST },
      'RULING_FINAL',
      [{ path: 'cause', code: 'window_closed' }],
    ],
    [
      // 003:T131 (rule d: «a remedy existing», `remedy_offered`, before it).
      'the make-up started',
      { status: 'done', disputes: [], makeupStartsAt: STARTED },
      'RULING_FINAL',
      [{ path: 'cause', code: 'makeup_started' }],
    ],
    [
      'a resolved dispute, naming it',
      { status: 'done', disputes: [disputeRow(DISPUTE, 'resolved')] },
      'CONFLICT',
      [
        { path: 'cause', code: 'ruled' },
        { path: 'disputeId', code: DISPUTE },
      ],
    ],
  ])(
    'refuses %s, under the locks, writing nothing, logged once',
    async (_name, given, code, details) => {
      const { service, journal, written, logged } = world(given);
      const refused = await refusalOf(service.correctOutcome(tx, ADMIN, CORRECT));
      expect(refused.code).toBe(code);
      expect(refused.details).toEqual(details);
      expect(journal).toEqual([CORRECT_KEY, ...CORRECT_LOCKS]);
      expect(written).toEqual([]);
      expect(logged).toHaveLength(1);
      expect(logged[0]?.message).toBe('An outcome correction was refused');
    },
  );

  it('refuses a session that does not exist NOT_FOUND before any lock', async () => {
    const { service, journal } = world({ session: false });
    expect((await refusalOf(service.correctOutcome(tx, ADMIN, CORRECT))).code).toBe('NOT_FOUND');
    expect(journal).toEqual([CORRECT_KEY]);
  });
});

// 004:T113 (SRS DEC-196): the procedure and the panel's button by one function.
describe('a ruling corrected for 24 hours, however late it was given (004:T113)', () => {
  const after = (hours: number) => new Date(addHours(LATE_RULING, hours));
  const paid = { dueAt: LATE_RULING, markedAt: LATE_RULING };
  const revised = async (of: World) => {
    const { service, written } = world({ disputes: [lateRow], ...of });
    const view = await service.revisionView(tx, lateRow);
    const refused = await service.reviseRuling(tx, ADMIN, REVISE).then(
      () => undefined,
      (error: DomainError) => error.details?.[0]?.code,
    );
    expect(view.revisable).toBe(refused === undefined);
    expect(written).toHaveLength(refused === undefined ? 1 : 0);
    return refused ?? view.revisableUntil;
  };

  it('is revised, and says until when, until 24 hours after the ruling', async () => {
    expect(await revised({ now: after(1), releases: [] })).toEqual(after(24));
    expect(await revised({ now: after(24), releases: [] })).toBe('window_closed');
  });

  it('is refused once the enrollment runs no longer, or a share counting the session was paid', async () => {
    const now = after(1);
    expect(await revised({ now, releases: [], enrollmentStatus: 'cancelled' })).toBe(
      'enrollment_ended',
    );
    expect(await revised({ now, releases: [paid] })).toBe('share_released');
    // Written and not paid yet, or due before this session's window closed: neither counts.
    expect(await revised({ now, releases: [{ ...paid, markedAt: null }] })).toEqual(after(24));
    expect(await revised({ now, releases: [{ ...paid, dueAt: END }] })).toEqual(after(24));
  });

  it('keeps the dispute window alone where the releases cannot be asked', async () => {
    expect(await revised({ now: after(1) })).toBe('window_closed');
  });

  it('corrects an outcome an administrator settled, for as long, by its last settlement', async () => {
    const corrected = async (now: Date, adminSettledAt: Date | null) => {
      const { service } = world({ disputes: [], now, adminSettledAt, releases: [] });
      return service.correctOutcome(tx, ADMIN, CORRECT).then(
        () => 'corrected',
        (error: DomainError) => error.details?.[0]?.code,
      );
    };
    expect(await corrected(after(23), LATE_RULING)).toBe('corrected');
    expect(await corrected(after(24), LATE_RULING)).toBe('window_closed');
    // One the evaluation settled, no administrator: the dispute window alone.
    expect(await corrected(after(1), null)).toBe('window_closed');
  });
});

describe('disputes.get’s revisable (T059)', () => {
  it('reads the one rule with no lock: revisable inside the window, not past it', async () => {
    const inside = world();
    expect(await inside.service.revisionView(tx, disputeRow(DISPUTE, 'resolved'))).toEqual({
      revisable: true,
      revisableUntil: PAST,
      revisions: [],
    });
    expect(inside.journal).toEqual([]);
    const past = world({ now: PAST });
    expect((await past.service.revisionView(tx, disputeRow(DISPUTE, 'resolved'))).revisable).toBe(
      false,
    );
  });
});

// 003:T131 of specs/003-booking (SRS DEC-111, FR-DISPUTE-7 as amended; the owner's Q-8d (a) of
// 2026-11-29): a revision or a correction admitted before the make-up's start; one that leaves nothing
// owed withdraws the make-up that has not started and lapses the remedy; one that still owes leaves it.
describe('a revision or a correction before the make-up starts (003:T131, Q-8d)', () => {
  const booked = { id: REMEDY, status: 'booked' as const };
  const scheduled = { id: MAKEUP, status: 'scheduled', scheduledStartAt: LATER_START };

  it('locks the scheduled make-up with the session in one call, id order, then the remedy', async () => {
    const { service, journal } = world({
      makeupStartsAt: LATER_START,
      makeups: [scheduled],
      remedy: booked,
    });
    await service.reviseRuling(tx, ADMIN, REVISE);
    expect(journal.slice(1, 5)).toEqual([
      `lock enrollments ${ENROLLMENT}`,
      `lock sessions ${[SESSION, MAKEUP].sort().join(',')}`,
      `lock remedies of ${SESSION}`,
      `lock disputes ${DISPUTE}`,
    ]);
  });

  it('a revision to done withdraws the make-up not yet started and lapses the remedy, one warn line', async () => {
    const { service, journal, logged } = world({
      makeupStartsAt: LATER_START,
      makeups: [scheduled],
      remedy: booked,
    });
    await service.reviseRuling(tx, ADMIN, REVISE);
    expect(journal.slice(-4)).toEqual([
      `withdraw ${MAKEUP}`,
      `events makeup_withdrawn:${MAKEUP}`,
      `lapse ${REMEDY} from awaiting_choice|proposed|counter_proposed|frozen|held|booked`,
      `events remedy_lapsed_by_ruling:${SESSION}`,
    ]);
    expect(logged).toContainEqual({
      fields: { sessionId: SESSION, makeupSessionId: MAKEUP, action: 'makeup_withdrawn' },
      message: 'A ruling withdrew the make-up',
    });
  });

  // The owner's «موافق» on Q-s2-3 (a), 2026-11-29 (Q-10 (a)): a ruling's withdrawal tells both
  // parties on the live channel after the commit, queued inside the keyed effect.
  it('tells both parties of the withdrawal, the session, the make-up and the enrollment', async () => {
    const { service } = world({
      makeupStartsAt: LATER_START,
      makeups: [scheduled],
      remedy: booked,
    });
    const signals: { to: readonly string[]; event: unknown }[] = [];
    const live = {
      afterCommit: (to: readonly string[], event: unknown) => void signals.push({ to, event }),
    };
    await service.reviseRuling(tx, ADMIN, REVISE, live as never);
    const both = [PARTY_STUDENT, PARTY_TEACHER];
    expect(signals).toEqual([
      { to: both, event: { type: 'session', sessionId: SESSION, enrollmentId: ENROLLMENT } },
      { to: both, event: { type: 'session', sessionId: MAKEUP, enrollmentId: ENROLLMENT } },
      { to: both, event: { type: 'enrollment', enrollmentId: ENROLLMENT } },
    ]);
  });

  it('tells no one when nothing is withdrawn, and a correction’s withdrawal both', async () => {
    const none = world({ remedy: { id: REMEDY, status: 'proposed' } });
    const signals: unknown[] = [];
    const live = {
      afterCommit: (_to: readonly string[], event: unknown) => void signals.push(event),
    };
    await none.service.reviseRuling(tx, ADMIN, REVISE, live as never);
    expect(signals).toEqual([]);
    const corrected = world({
      status: 'teacher_no_show',
      disputes: [],
      makeupStartsAt: LATER_START,
      makeups: [scheduled],
      remedy: booked,
    });
    await corrected.service.correctOutcome(
      tx,
      ADMIN,
      { ...CORRECT, outcome: 'done' },
      live as never,
    );
    expect(signals).toHaveLength(3);
  });

  it('a correction that still owes leaves the make-up booked', async () => {
    const { service, journal } = world({
      status: 'done',
      disputes: [],
      makeupStartsAt: LATER_START,
      makeups: [scheduled],
      remedy: booked,
    });
    await service.correctOutcome(tx, ADMIN, CORRECT);
    expect(journal.filter((line) => /^(withdraw|lapse|hold)/.test(line))).toEqual([]);
  });

  it('a revision to done lapses an open remedy with no make-up, what is owed following the outcome', async () => {
    const { service, journal } = world({ remedy: { id: REMEDY, status: 'proposed' } });
    await service.reviseRuling(tx, ADMIN, REVISE);
    expect(journal.filter((line) => /^(withdraw|lapse)/.test(line))).toEqual([
      `lapse ${REMEDY} from awaiting_choice|proposed|counter_proposed|frozen|held|booked`,
    ]);
  });
});

// 003:T131 (the owner's «أ» of 2026-11-29 on the lapse cause; ERD changelog row 85): a correction's
// lapse names the ruling's kind too, as a revision's and a resolution's.
describe('a correction that leaves nothing owed (003:T131)', () => {
  it('lapses the remedy with remedy_lapsed_by_ruling, never an end’s remedy_lapsed', async () => {
    const { service, journal } = world({
      status: 'teacher_no_show',
      disputes: [],
      remedy: { id: REMEDY, status: 'proposed' },
    });
    await service.correctOutcome(tx, ADMIN, { ...CORRECT, outcome: 'done' });
    expect(journal.filter((line) => line.startsWith('events'))).toEqual([
      `events remedy_lapsed_by_ruling:${SESSION}`,
    ]);
  });
});

// 004:T113 (SRS DEC-196; PR #188's first review, finding 3): the make-up went to a case the system opened
// for want of a time, then the ruling is corrected to one that owes nothing.
describe('a make-up in a case the system opened, once nothing is owed (004:T113)', () => {
  const CASE = '0199d0a0-0000-7000-8000-0000000000f1';
  const caseOf = (reason: string, status: EnrollmentCase['status'] = 'open'): EnrollmentCase => ({
    caseId: CASE,
    reason,
    status,
    createdAt: new Date('2026-11-08T13:00:00Z'),
  });
  const inCase = { id: REMEDY, status: 'refund_case' as const, caseId: CASE };
  const moves = (journal: readonly string[]) =>
    journal.filter((line) => /^(lapse|events remedy|close case)/.test(line));
  const LAPSED = [`lapse ${REMEDY} from refund_case`, `events remedy_lapsed_by_ruling:${SESSION}`];
  const dismissed = (note: string) => `close case ${CASE} dismissed null ${ADMIN} ${note}`;

  it.each(['no_free_makeup_time', 'makeup_refused'])(
    'a revision lapses the remedy and dismisses the %s case with its own reason, one info line',
    async (reason) => {
      const { service, journal, logged } = world({ remedy: inCase, cases: [caseOf(reason)] });
      await service.reviseRuling(tx, ADMIN, REVISE);
      expect(moves(journal)).toEqual([...LAPSED, dismissed(REVISE.reason)]);
      // PR #188's second review, finding 1: that case may have been the one to decide the assessment's fee.
      expect(journal).toContain(`fee case ${ENROLLMENT}`);
      expect(logged).toContainEqual({
        fields: { caseId: CASE, sessionId: SESSION, action: 'case_dismissed_by_ruling' },
        message: 'A ruling dismissed the case of a make-up no longer owed',
      });
    },
  );

  it('a correction does the same', async () => {
    const { service, journal } = world({
      disputes: [],
      remedy: inCase,
      cases: [caseOf('no_free_makeup_time')],
    });
    await service.correctOutcome(tx, ADMIN, { ...CORRECT, outcome: 'done' });
    expect(moves(journal)).toEqual([...LAPSED, dismissed(CORRECT.reason)]);
    expect(journal).toContain(`fee case ${ENROLLMENT}`);
  });

  it('the case stays open while another make-up is in it', async () => {
    const { service, journal } = world({
      remedy: inCase,
      cases: [caseOf('no_free_makeup_time')],
      othersInCase: 1,
    });
    await service.reviseRuling(tx, ADMIN, REVISE);
    expect(moves(journal)).toEqual(LAPSED);
    expect(journal).not.toContain(`fee case ${ENROLLMENT}`);
  });

  it.each([
    ['already decided', caseOf('no_free_makeup_time', 'resolved'), REVISE],
    ['opened by an administrator', caseOf('admin_opened_for_student'), REVISE],
    [
      'whose session is still owed',
      caseOf('no_free_makeup_time'),
      { ...REVISE, outcome: 'both_no_show' as const },
    ],
  ] as const)('a case %s is left as it is, the remedy with it', async (_name, one, input) => {
    const { service, journal } = world({ remedy: inCase, cases: [one] });
    await service.reviseRuling(tx, ADMIN, input);
    expect(moves(journal)).toEqual([]);
  });
});

// PR #164 r1 Major 1 (FR-MAKEUP-1: what is owed follows the final outcome; FR-DISPUTE-7 as amended):
// a revision or a correction owing the session again brings back a remedy an earlier ruling lapsed,
// `held` for the sweep's offer; an end's or a deletion's lapse is never revived.
describe('a revision or a correction owing again after a ruling’s lapse (PR #164 r1 Major 1)', () => {
  const lapsed = { id: REMEDY, status: 'lapsed' as const };
  const moves = (journal: readonly string[]) =>
    journal.filter((line) => /^(withdraw|lapse|revive|hold|events remedy)/.test(line));

  it('a revision to teacher_no_show revives a remedy a ruling lapsed, held for the sweep, one info line', async () => {
    const { service, journal, logged } = world({
      status: 'done',
      remedy: lapsed,
      lastLapse: 'remedy_lapsed_by_ruling',
    });
    await service.reviseRuling(tx, ADMIN, { ...REVISE, outcome: 'teacher_no_show' });
    expect(moves(journal)).toEqual([`revive ${REMEDY}`]);
    expect(logged).toContainEqual({
      fields: { remedyId: REMEDY, sessionId: SESSION, action: 'revived_by_ruling' },
      message: 'A ruling revived the remedy',
    });
  });

  it('a correction to both_no_show revives a remedy a ruling lapsed, held for the sweep, one info line', async () => {
    const { service, journal, logged } = world({
      status: 'done',
      disputes: [],
      remedy: lapsed,
      lastLapse: 'remedy_lapsed_by_ruling',
    });
    await service.correctOutcome(tx, ADMIN, CORRECT);
    expect(moves(journal)).toEqual([`revive ${REMEDY}`]);
    expect(logged).toContainEqual({
      fields: { remedyId: REMEDY, sessionId: SESSION, action: 'revived_by_ruling' },
      message: 'A ruling revived the remedy',
    });
  });

  it.each(['remedy_lapsed', null] as const)(
    'leaves lapsed a remedy whose latest lapse is %s (an end or a deletion), revision and correction',
    async (lastLapse) => {
      const revised = world({ status: 'done', remedy: lapsed, lastLapse });
      await revised.service.reviseRuling(tx, ADMIN, { ...REVISE, outcome: 'teacher_no_show' });
      expect(moves(revised.journal)).toEqual([]);
      const corrected = world({ status: 'done', disputes: [], remedy: lapsed, lastLapse });
      await corrected.service.correctOutcome(tx, ADMIN, CORRECT);
      expect(moves(corrected.journal)).toEqual([]);
    },
  );

  // 004:T113 (SRS DEC-196): a whole choice window from the ruling, a revision's and a correction's.
  it('holds a proposed remedy for a whole new choice window, revision and correction', async () => {
    const remedy = { id: REMEDY, status: 'proposed' as const };
    const revised = world({ status: 'both_no_show', remedy });
    await revised.service.reviseRuling(tx, ADMIN, { ...REVISE, outcome: 'teacher_no_show' });
    expect(moves(revised.journal)).toEqual([`hold ${REMEDY}`]);
    const corrected = world({ status: 'teacher_no_show', disputes: [], remedy });
    await corrected.service.correctOutcome(tx, ADMIN, CORRECT);
    expect(moves(corrected.journal)).toEqual([`hold ${REMEDY}`]);
  });
});

// 006:T079 (SRS DEC-183): a missed assessment said not missed after all may owe its fee; booking decides.
describe('the assessment’s fee after a revision or a correction (006:T079)', () => {
  const feeLines = (journal: readonly string[]) =>
    journal.filter((line) => line.startsWith('fee case'));

  it('asks booking once where the outcome moves off the student’s absence', async () => {
    const revised = world({ status: 'student_no_show' });
    await revised.service.reviseRuling(tx, ADMIN, { ...REVISE, outcome: 'done' });
    expect(feeLines(revised.journal)).toEqual([`fee case ${ENROLLMENT}`]);
    const corrected = world({ status: 'student_no_show', disputes: [] });
    await corrected.service.correctOutcome(tx, ADMIN, { ...CORRECT, outcome: 'teacher_no_show' });
    expect(feeLines(corrected.journal)).toEqual([`fee case ${ENROLLMENT}`]);
  });

  it('asks nothing where the absence is new', async () => {
    const { service, journal } = world({ status: 'done' });
    await service.reviseRuling(tx, ADMIN, { ...REVISE, outcome: 'student_no_show' });
    expect(feeLines(journal)).toEqual([]);
  });
});
