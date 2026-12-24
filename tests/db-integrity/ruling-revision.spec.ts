// T059 of specs/004-sessions/tasks.md — a ruling's revision and the correction of an outcome nobody
// disputed over the real tables as the application role (SRS FR-DISPUTE-7; FR-439, FR-472, FR-495;
// research R-308, «A ruling's revision», R-323 GAP-3; contracts/kernel.md, the revision's and the
// correction's rows; the notes under T059, Q1 (a) and F2), keyed through the kernel's
// `IdempotencyService.runOn` on the call's transaction, as the administrator kind runs it.
//
//   - A revision writes the session's `status`, `settled_by_admin_id` and `admin_settled_at` and one
//     `dispute_revised` row (the outcomes before and after, the dispute in `case_id`); the ruling's
//     `resolution`, `resolution_notes`, `resolved_by_admin_id` and `resolved_at` stay as ruled after
//     two revisions, whose rows are kept in order. `notUndone` names a suspension, a ban and an
//     ended enrollment. Refused, writing nothing: the window closed, the make-up started, a dispute
//     open, a later ruling, an outage reclassification.
//   - A correction writes one `outcome_corrected` row; refused, writing nothing, in F2's cases; a
//     participant may dispute the corrected outcome inside the window.
//   - A repeated `idempotencyKey` answers the first result and writes no second event or status
//     change; the same key with another input is `CONFLICT`.
//   - No remedy is offered by either; 003:T130: the offer then owes it at once, inside the window.
//   - 004:T113 (SRS DEC-196): a ruling given after the dispute window is revised, and an outcome an
//     administrator settled after it corrected, for `ruling_revision_hours`, over payments' own
//     releases; refused once a share counting the session was marked paid or the enrollment ended.
//   - 004:T113: a make-up the system handed to a case for want of a time comes back out of it once the
//     corrected ruling owes nothing, the case dismissed where no other make-up is in it.
//   - The probe: a revision and a second dispute raised on the same session at once, both orders,
//     the first held between its locks and before its commit; no deadlock, one consistent state.
//
// Committed rows, each case a world of its own; the session's window is read by the database's
// clock, the offer's by a stand-in.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import { sessionDisputesOfSession } from '../../apps/api/src/modules/moderation/index.js';
import { releasesOf } from '../../apps/api/src/modules/payments/index.js';
import {
  createRemedyOffer,
  type EnrollmentSide,
  createRevisions,
  createSessionsServices,
  sessionsStore,
} from '../../apps/api/src/modules/sessions/index.js';
import { isDeadlock } from '../../apps/api/src/platform/db/db-errors.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import type { Logger } from '../../apps/api/src/platform/logging/logger.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { addHours } from '../../packages/time/src/index.js';
import {
  connectAsApplication,
  type Db,
  enrollmentValues,
  insertRow,
  makeAdmin,
  makeOffer,
  makeUser,
} from './harness';

// 005:T016 (rule d): the payment and cancellation pushes' port, which records nothing here.
const NO_PUSH = { record: async () => undefined };

const SETTINGS: Readonly<Record<string, number>> = {
  dispute_window_hours: 72,
  // 004:T113 (rule d): completion and a revision read it after a ruling.
  ruling_revision_hours: 24,
  idempotency_key_ttl_hours: 24,
  makeup_choice_window_days: 7,
  makeup_counter_answer_hours: 72,
  first_session_lead_hours: 24,
  // 003:T130 (rule d): the make-up-only times every offer now reads, as seeded.
  makeup_times_minimum: 2,
  makeup_time_horizon_days: 14,
  // 004:T091 (rule d): the placement at the package's end on, so today's proposals stand.
  makeup_end_placement_enabled: 1,
  slot_release_buffer_weeks: 0,
  admin_list_page_size: 50,
};
const settings: SettingsReader = {
  read: async (key, schema) => {
    if (!(key in SETTINGS)) throw new Error(`unexpected setting ${key}`);
    return schema.parse(SETTINGS[key]);
  },
};
const SILENT = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => SILENT,
} as unknown as Logger;
const OPTIONS = { maxWait: 5_000, timeout: 30_000 };

let db: Db;
let database: Database;

beforeAll(async () => {
  db = await connectAsApplication();
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 8,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  if (database !== undefined) await closeDatabase(database);
  await db?.end();
});

// ---------------------------------------------------------------------------------------------
// The paths, as `main.ts` builds them, their enrollment lock and their transaction wrapped to stop.
// ---------------------------------------------------------------------------------------------

type Path = 'revise' | 'raise';

interface Stops {
  began?: (pid: number) => void;
  locked?: () => Promise<void>;
  beforeCommit?: () => Promise<void>;
}

let stops: Record<Path, Stops> = { revise: {}, raise: {} };
const deciding = new WeakSet<object>();

const pidOf = async (tx: Transaction): Promise<number> => {
  const [row] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
  return row?.pid ?? 0;
};

/** The path's `EnrollmentSide`, its enrollment lock told, taken, then stopped where asked. */
function sideFor(path: Path): EnrollmentSide {
  const side = createEnrollmentSide({ settings });
  return {
    ...side,
    lockEnrollments: async (tx, ids) => {
      deciding.add(tx);
      stops[path].began?.(await pidOf(tx));
      await side.lockEnrollments(tx, ids);
      await stops[path].locked?.();
    },
  };
}

/** The kernel's idempotency store, its transaction stopping before its commit for `path`. */
class StoppingKeys extends IdempotencyRepository {
  readonly #path: Path;
  constructor(path: Path) {
    super(database);
    this.#path = path;
  }
  override transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
    return database.$transaction(async (tx) => {
      const value = await work(tx);
      if (deciding.has(tx)) await stops[this.#path].beforeCommit?.();
      return value;
    }, OPTIONS);
  }
}

/** One administrator call's transaction, stopping before its commit where asked. */
function adminCall<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
  return database.$transaction(async (tx) => {
    const value = await work(tx);
    if (deciding.has(tx)) await stops.revise.beforeCommit?.();
    return value;
  }, OPTIONS);
}

let revisions: ReturnType<typeof createRevisions>;
/** The participant's raise, as `main.ts` builds the sessions services. */
let raising: ReturnType<typeof createSessionsServices>;

// Built once the first `beforeAll` has opened `database` (hooks run in the order they are declared),
// never at module scope, where `database` is not assigned yet (the follow-up under T059).
beforeAll(() => {
  revisions = createRevisions({
    enrollments: sideFor('revise'),
    idempotency: new IdempotencyService<Transaction>({
      store: new IdempotencyRepository(database),
      settings,
    }),
    settings,
    log: SILENT,
    releases: { releasesOf },
  });
  raising = createSessionsServices({
    notifications: NO_PUSH,
    transactions: transactionsOver(database),
    settings,
    video: {} as never,
    enrollmentSide: sideFor('raise'),
    store: sessionsStore,
    idempotency: new IdempotencyService<Transaction>({
      store: new StoppingKeys('raise'),
      settings,
    }),
  });
});

const key = (): string => `probe-${randomUUID()}`;

// ---------------------------------------------------------------------------------------------
// The world.
// ---------------------------------------------------------------------------------------------

interface WorldOptions {
  /** Hours since the session's end, by the database's clock. */
  readonly endedHoursAgo?: number;
  readonly status?: string;
  /** The ruling; null for a session never disputed. */
  readonly resolution?: string | null;
  readonly enrollmentStatus?: 'confirmed' | 'cancelled';
  /** T113: hours since the ruling, or the administrator's settlement; at the session's end if absent. */
  readonly ruledHoursAgo?: number;
}

/**
 * An approved teacher and a student, their enrollment, and one session of an hour that ended
 * `endedHoursAgo` hours ago in `status`, an administrator's ruling `resolution` on it (or none).
 */
async function world({
  endedHoursAgo = 2,
  status = 'teacher_no_show',
  resolution = 'upheld',
  enrollmentStatus = 'confirmed',
  ruledHoursAgo = endedHoursAgo,
}: WorldOptions = {}) {
  const offer = await makeOffer(db);
  await insertRow(db, 'teacher_profiles', {
    user_id: offer.teacherId,
    bio: 'Probe',
    qualification_summary: 'Probe',
    verification_status: 'approved',
    approved_at: '2026-10-01T00:00:00Z',
    application_status: 'approved',
    application_submitted_at: '2026-09-30T00:00:00Z',
    payout_verified_at: '2026-10-01T00:00:00Z',
  });
  const studentId = await makeUser(db);
  const adminId = await makeAdmin(db);
  const enrollmentId = await insertRow(db, 'enrollments', {
    ...enrollmentValues(offer, studentId),
    status: enrollmentStatus,
    confirmed_at: '2026-10-04T07:01:00Z',
    ...(enrollmentStatus === 'cancelled' ? { cancellation_reason: 'teacher_suspended' } : {}),
  });
  const endsAt = new Date(addHours(new Date(), -endedHoursAgo));
  const startsAt = new Date(addHours(endsAt, -1));
  const ruledAt = addHours(new Date(), -ruledHoursAgo);
  const settled =
    resolution === null && ruledHoursAgo === endedHoursAgo
      ? {}
      : { settled_by_admin_id: adminId, admin_settled_at: ruledAt };
  const sessionId = await insertRow(db, 'sessions', {
    enrollment_id: enrollmentId,
    teacher_user_id: offer.teacherId,
    student_user_id: studentId,
    sequence_number: 1,
    scheduled_date_local: '2026-11-08',
    scheduled_start_time_local: '09:00:00',
    timezone: 'Africa/Cairo',
    scheduled_start_at: startsAt.toISOString(),
    scheduled_end_at: endsAt.toISOString(),
    status,
    evaluated_at: endsAt.toISOString(),
    ...settled,
  });
  const disputeId =
    resolution === null
      ? null
      : await insertRow(db, 'disputes', {
          enrollment_id: enrollmentId,
          session_id: sessionId,
          kind: 'session_dispute',
          raised_by_user_id: studentId,
          reason: 'لم يحضر المعلم',
          status: 'resolved',
          resolution,
          resolution_notes: 'الحكم الأول',
          resolved_by_admin_id: adminId,
          resolved_at: ruledAt,
        });
  return {
    offer,
    teacherId: offer.teacherId,
    studentId,
    adminId,
    enrollmentId,
    sessionId,
    disputeId: disputeId ?? '',
    endsAt,
  };
}

type World = Awaited<ReturnType<typeof world>>;

/** What the calls left on the world's rows. */
async function left(w: World) {
  const { rows: sessions } = await db.query<{
    status: string;
    outcome: string | null;
    admin: string | null;
    settled: boolean;
  }>(
    `SELECT status::text, outcome_under_dispute::text AS outcome, settled_by_admin_id::text AS admin,
            admin_settled_at IS NOT NULL AS settled
       FROM sessions WHERE id = $1::uuid`,
    [w.sessionId],
  );
  const { rows: disputes } = await db.query<{
    status: string;
    resolution: string | null;
    notes: string | null;
    admin: string | null;
    resolved_at: Date | null;
  }>(
    `SELECT status::text, resolution::text, resolution_notes AS notes,
            resolved_by_admin_id::text AS admin, resolved_at
       FROM disputes WHERE session_id = $1::uuid ORDER BY id`,
    [w.sessionId],
  );
  const { rows: events } = await db.query<{
    kind: string;
    before: string | null;
    after: string | null;
    case_id: string | null;
  }>(
    `SELECT kind::text, outcome_before::text AS before, outcome_after::text AS after,
            case_id::text
       FROM session_events WHERE session_id = $1::uuid ORDER BY id`,
    [w.sessionId],
  );
  const { rows: remedies } = await db.query<{ n: string }>(
    'SELECT count(*)::text AS n FROM session_remedies WHERE session_id = $1::uuid',
    [w.sessionId],
  );
  return {
    session: sessions[0],
    disputes,
    events,
    remedies: Number(remedies[0]?.n ?? '0'),
  };
}

async function refusalOf(call: Promise<unknown>): Promise<DomainError> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError)) {
    throw thrown instanceof Error ? thrown : new Error('expected a DomainError');
  }
  return thrown;
}

const revise = (w: World, outcome: string, idempotencyKey = key()) =>
  adminCall((tx) =>
    revisions.reviseRuling(tx, w.adminId, {
      disputeId: w.disputeId,
      outcome: outcome as 'done',
      reason: 'مراجعة الحكم',
      idempotencyKey,
    }),
  );

const correct = (w: World, outcome: string, idempotencyKey = key()) =>
  adminCall((tx) =>
    revisions.correctOutcome(tx, w.adminId, {
      sessionId: w.sessionId,
      outcome: outcome as 'done',
      reason: 'تصحيح النتيجة',
      idempotencyKey,
    }),
  );

// ---------------------------------------------------------------------------------------------
// The revision.
// ---------------------------------------------------------------------------------------------

describe('for 24 hours after the ruling, past the dispute window (004:T113)', () => {
  /** The teacher's half of a programme, due as the session's dispute window closed. */
  const half = (w: World, extra: Readonly<Record<string, unknown>> = {}) =>
    insertRow(db, 'teacher_share_releases', {
      enrollment_id: w.enrollmentId,
      teacher_user_id: w.teacherId,
      milestone: 'ijazah_half',
      amount_piasters: 38_500,
      due_at: addHours(w.endsAt, 72),
      ...extra,
    });
  const paid = (w: World) => ({
    marked_at: new Date().toISOString(),
    marked_by_admin_id: w.adminId,
  });

  it('revises a ruling 23 hours old on a session of 100 hours ago, and says until when', async () => {
    const w = await world({ endedHoursAgo: 100, ruledHoursAgo: 23 });
    await half(w);
    const until = await database.$transaction(async (tx) => {
      const [dispute] = await sessionDisputesOfSession(tx, w.sessionId);
      if (dispute === undefined) throw new Error('no dispute');
      const view = await revisions.revisionView(tx, dispute);
      return { ruledAt: dispute.resolvedAt ?? new Date(0), view };
    });
    expect(until.view).toMatchObject({
      revisable: true,
      revisableUntil: new Date(addHours(until.ruledAt, 24)),
    });
    expect((await revise(w, 'done')).outcome.previousStatus).toBe('teacher_no_show');
    expect((await left(w)).session?.status).toBe('done');
  });

  it('corrects an outcome an administrator settled as late, nobody having disputed it', async () => {
    const w = await world({ endedHoursAgo: 100, ruledHoursAgo: 23, resolution: null });
    expect((await correct(w, 'done')).outcome.sessionStatus).toBe('done');
  });

  it.each<[string, WorldOptions, boolean, string]>([
    ['24 hours after the ruling', { ruledHoursAgo: 24 }, false, 'window_closed'],
    ['once the share counting it was paid', {}, true, 'share_released'],
    ['once the enrollment ended', { enrollmentStatus: 'cancelled' }, false, 'enrollment_ended'],
  ])('refuses it %s, writing nothing', async (_name, options, isPaid, cause) => {
    const w = await world({ endedHoursAgo: 100, ruledHoursAgo: 23, ...options });
    await half(w, isPaid ? paid(w) : {});
    const refused = await refusalOf(revise(w, 'done'));
    expect(refused.code).toBe('RULING_FINAL');
    expect(refused.details).toEqual([{ path: 'cause', code: cause }]);
    const after = await left(w);
    expect(after.session?.status).toBe('teacher_no_show');
    expect(after.events).toEqual([]);
  });
});

describe('disputes.revise over the real tables (FR-472)', () => {
  it('writes the session’s outcome and one dispute_revised row twice, the ruling unchanged, the rows in order', async () => {
    const w = await world();
    const before = await left(w);
    expect(await revise(w, 'done')).toEqual({
      outcome: {
        disputeId: w.disputeId,
        sessionStatus: 'done',
        previousStatus: 'teacher_no_show',
        notUndone: [],
      },
      replayed: false,
    });
    await revise(w, 'both_no_show');
    const after = await left(w);
    expect(after.session).toEqual({
      status: 'both_no_show',
      outcome: null,
      admin: w.adminId,
      settled: true,
    });
    expect(after.disputes).toEqual(before.disputes);
    expect(after.events).toEqual([
      { kind: 'dispute_revised', before: 'teacher_no_show', after: 'done', case_id: w.disputeId },
      { kind: 'dispute_revised', before: 'done', after: 'both_no_show', case_id: w.disputeId },
    ]);
    expect(after.remedies).toBe(0);
  });

  it.each([
    ['a suspension', { resolution: 'party_suspended' }, ['party_suspended']],
    ['a ban', { resolution: 'party_banned' }, ['party_banned']],
    ['an ended enrollment', { enrollmentStatus: 'cancelled' as const }, ['enrollment_ended']],
  ] as const)(
    'names %s in notUndone and changes nothing of it',
    async (_name, options, notUndone) => {
      const w = await world(options);
      const { outcome } = await revise(w, 'done');
      expect(outcome.notUndone).toEqual(notUndone);
      const { rows } = await db.query<{ status: string }>(
        'SELECT status::text FROM enrollments WHERE id = $1::uuid',
        [w.enrollmentId],
      );
      expect(rows[0]?.status).toBe(
        'enrollmentStatus' in options ? options.enrollmentStatus : 'confirmed',
      );
    },
  );

  it('answers a repeated key with the first result, writing no second event or status change; another input is CONFLICT', async () => {
    const w = await world();
    const sent = key();
    const first = await revise(w, 'done', sent);
    const again = await revise(w, 'done', sent);
    expect(again).toEqual({ outcome: first.outcome, replayed: true });
    const refused = await refusalOf(revise(w, 'both_no_show', sent));
    expect(refused.code).toBe('CONFLICT');
    const after = await left(w);
    expect(after.session?.status).toBe('done');
    expect(after.events.map(({ kind }) => kind)).toEqual(['dispute_revised']);
  });

  it.each<[string, WorldOptions, (w: World) => Promise<void>, string, string | undefined]>([
    [
      'the window closed',
      { endedHoursAgo: 73 },
      async () => undefined,
      'RULING_FINAL',
      'window_closed',
    ],
    [
      // 003:T131 (SRS DEC-111, FR-DISPUTE-7 as amended, Q-8d (a); rule d: «a remedy existing»,
      // `remedy_offered`, before it): final from the make-up session's own start, never the offer.
      'the make-up started',
      {},
      async (w) => {
        await insertRow(db, 'session_remedies', {
          session_id: w.sessionId,
          kind: 'makeup',
          status: 'booked',
          offered_at: new Date(addHours(w.endsAt, 1)).toISOString(),
          choice_closes_at: new Date(addHours(new Date(), 168)).toISOString(),
          decided_at: new Date(addHours(w.endsAt, 1)).toISOString(),
          snapshot_answer_window_hours: 72,
          snapshot_first_session_lead_hours: 24,
          proposed_date: '2040-01-01',
        });
        await insertRow(db, 'sessions', {
          enrollment_id: w.enrollmentId,
          teacher_user_id: w.teacherId,
          student_user_id: w.studentId,
          sequence_number: 2,
          makeup_for_session_id: w.sessionId,
          scheduled_date_local: '2026-11-09',
          scheduled_start_time_local: '09:00:00',
          timezone: 'Africa/Cairo',
          scheduled_start_at: new Date(addHours(new Date(), -1)).toISOString(),
          scheduled_end_at: new Date().toISOString(),
          status: 'scheduled',
        });
      },
      'RULING_FINAL',
      'makeup_started',
    ],
    [
      'a second dispute open',
      {},
      async (w) => {
        await db.query(
          `UPDATE sessions SET status = 'disputed', outcome_under_dispute = status WHERE id = $1::uuid`,
          [w.sessionId],
        );
        await insertRow(db, 'disputes', {
          enrollment_id: w.enrollmentId,
          session_id: w.sessionId,
          kind: 'session_dispute',
          raised_by_user_id: w.teacherId,
          reason: 'نزاع ثان',
          status: 'open',
        });
      },
      'DISPUTE_OPEN',
      undefined,
    ],
    [
      'a later ruling',
      {},
      async (w) => {
        await insertRow(db, 'disputes', {
          enrollment_id: w.enrollmentId,
          session_id: w.sessionId,
          kind: 'session_dispute',
          raised_by_user_id: w.teacherId,
          reason: 'نزاع ثان',
          status: 'resolved',
          resolution: 'upheld',
          resolution_notes: 'الحكم الثاني',
          resolved_by_admin_id: w.adminId,
          resolved_at: new Date().toISOString(),
        });
      },
      'RULING_SUPERSEDED',
      undefined,
    ],
    [
      'an outage reclassification',
      {},
      async (w) => {
        await db.query(`UPDATE sessions SET status = 'provider_outage' WHERE id = $1::uuid`, [
          w.sessionId,
        ]);
      },
      'SESSION_UNDER_REVIEW',
      undefined,
    ],
  ])('refuses %s, writing nothing', async (_name, options, arrange, code, cause) => {
    const w = await world(options);
    await arrange(w);
    const before = await left(w);
    const refused = await refusalOf(revise(w, 'done'));
    expect(refused.code).toBe(code);
    expect(refused.details).toEqual(
      cause === undefined ? undefined : [{ path: 'cause', code: cause }],
    );
    expect(await left(w)).toEqual(before);
  });

  // 003:T130 (SRS DEC-111, FR-MAKEUP-1 as amended; rule d: «offers no remedy before the window's
  // close after a revision» before it): the revision offers nothing itself; the offer then owes it at
  // once, inside the window.
  it('offers no remedy in the revision, and the remedy at once after it, inside the window', async () => {
    const w = await world({ status: 'done' });
    await revise(w, 'teacher_no_show');
    expect((await left(w)).remedies).toBe(0);
    const enrollments = createEnrollmentSide({ settings });
    const offerAt = (at: Date) =>
      database.$transaction((tx) =>
        createRemedyOffer({ enrollments, settings, clock: async () => at }).offer(tx, w.sessionId),
      );
    expect(await offerAt(new Date(addHours(w.endsAt, 3)))).not.toBeNull();
    expect((await left(w)).remedies).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------
// 003:T131, PR #164 r1 Major 1 (SRS DEC-111, FR-MAKEUP-1 «what is owed follows the final outcome»,
// FR-DISPUTE-7 as amended): a remedy a ruling lapsed comes back `held` once a later ruling owes it,
// and the next offer proposes it again; an end's or a deletion's later lapse is never revived.
// ---------------------------------------------------------------------------------------------

/** The session's remedy row as the revival and the offer leave it. */
async function remedyOf(w: World) {
  const { rows } = await db.query<{
    status: string;
    offered_at: Date;
    decided: boolean;
  }>(
    `SELECT status::text, offered_at, decided_at IS NOT NULL AS decided
       FROM session_remedies WHERE session_id = $1::uuid`,
    [w.sessionId],
  );
  return rows[0];
}

describe('a remedy a ruling lapsed, then owed again by a later revision (PR #164 r1 Major 1)', () => {
  const offerer = () => {
    const enrollments = createEnrollmentSide({ settings });
    return (w: World, at: Date) =>
      database.$transaction((tx) =>
        createRemedyOffer({ enrollments, settings, clock: async () => at }).offer(tx, w.sessionId),
      );
  };

  it('is held again, then proposed by the next offer with a new offered_at', async () => {
    const w = await world({ status: 'teacher_no_show' });
    const offerAt = offerer();
    expect(await offerAt(w, new Date(addHours(w.endsAt, 1)))).not.toBeNull();
    const first = await remedyOf(w);
    await revise(w, 'done');
    expect(await remedyOf(w)).toMatchObject({ status: 'lapsed', decided: true });
    await revise(w, 'teacher_no_show');
    expect(await remedyOf(w)).toMatchObject({ status: 'held', decided: false });
    expect(await offerAt(w, new Date(addHours(w.endsAt, 2)))).not.toBeNull();
    const after = await remedyOf(w);
    expect(after?.status).toBe('proposed');
    expect(after?.offered_at.getTime()).toBeGreaterThan(first?.offered_at.getTime() ?? Infinity);
    const kinds = (await left(w)).events.map(({ kind }) => kind);
    expect(kinds.filter((kind) => kind.startsWith('remedy_'))).toEqual([
      'remedy_offered',
      'remedy_lapsed_by_ruling',
      'remedy_offered',
    ]);
  });

  it('stays lapsed when its latest lapse is an end’s or a deletion’s, a ruling’s lapse before it', async () => {
    const w = await world({ status: 'teacher_no_show' });
    const offerAt = offerer();
    expect(await offerAt(w, new Date(addHours(w.endsAt, 1)))).not.toBeNull();
    await revise(w, 'done');
    await revise(w, 'teacher_no_show');
    expect(await offerAt(w, new Date(addHours(w.endsAt, 2)))).not.toBeNull();
    // An enrollment's end, as `remaining-sessions.service.ts` lapses an open remedy: the row
    // `lapsed`, one `remedy_lapsed` event after the ruling's.
    await db.query(
      `UPDATE session_remedies SET status = 'lapsed', decided_at = clock_timestamp()
        WHERE session_id = $1::uuid`,
      [w.sessionId],
    );
    await insertRow(db, 'session_events', {
      enrollment_id: w.enrollmentId,
      session_id: w.sessionId,
      kind: 'remedy_lapsed',
      occurred_at: new Date(addHours(new Date(), 1)).toISOString(),
    });
    await revise(w, 'both_no_show');
    expect(await remedyOf(w)).toMatchObject({ status: 'lapsed', decided: true });
  });
});

// ---------------------------------------------------------------------------------------------
// 004:T113 (SRS DEC-196; PR #188's first review, finding 3): the make-up went to the system's own case,
// no make-up time being free, and the ruling is then corrected to one that owes nothing.
// ---------------------------------------------------------------------------------------------

describe('a make-up in the system’s case, once a corrected ruling owes nothing (004:T113)', () => {
  /** The offer with the placement at the package's end off, so a make-up with no time goes to a case. */
  const offerInto = (sessionId: string, at: Date) => {
    const own: SettingsReader = {
      read: (name, schema) =>
        name === 'makeup_end_placement_enabled'
          ? Promise.resolve(schema.parse(0))
          : name === 'makeup_past_horizon_days'
            ? Promise.resolve(schema.parse(14))
            : settings.read(name, schema),
    };
    return database.$transaction((tx) =>
      createRemedyOffer({
        enrollments: createEnrollmentSide({ settings: own }),
        settings: own,
        clock: async () => at,
      }).offer(tx, sessionId),
    );
  };
  const casesOf = (w: World) =>
    database.dispute.findMany({
      where: { enrollmentId: w.enrollmentId, kind: 'compensation_case' },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        reason: true,
        status: true,
        resolution: true,
        resolutionNotes: true,
        resolvedByAdminId: true,
      },
    });
  const remedies = (w: World) =>
    database.sessionRemedy.findMany({
      where: { session: { enrollmentId: w.enrollmentId } },
      orderBy: { sessionId: 'asc' },
      select: { sessionId: true, status: true, caseId: true },
    });
  const OPEN = { reason: 'no_free_makeup_time', status: 'open', resolvedByAdminId: null };
  const dismissed = (w: World, note: string) => ({
    reason: 'no_free_makeup_time',
    status: 'dismissed',
    resolution: null,
    resolutionNotes: note,
    resolvedByAdminId: w.adminId,
  });

  it.each([
    ['a revision', {}, revise, 'مراجعة الحكم'],
    ['a correction', { resolution: null }, correct, 'تصحيح النتيجة'],
  ] as const)(
    '%s dismisses it and lapses the remedy; owed again, the make-up is offered again',
    async (_name, options, change, note) => {
      const w = await world(options);
      await offerInto(w.sessionId, new Date(addHours(w.endsAt, 1)));
      const [opened] = await casesOf(w);
      expect(opened).toMatchObject(OPEN);
      expect(await remedies(w)).toEqual([
        { sessionId: w.sessionId, status: 'refund_case', caseId: opened?.id },
      ]);

      await change(w, 'done');
      expect(await casesOf(w)).toEqual([{ id: opened?.id, ...dismissed(w, note) }]);
      expect(await remedies(w)).toEqual([
        { sessionId: w.sessionId, status: 'lapsed', caseId: null },
      ]);

      await change(w, 'teacher_no_show');
      expect(await remedies(w)).toEqual([{ sessionId: w.sessionId, status: 'held', caseId: null }]);
      await offerInto(w.sessionId, new Date(addHours(w.endsAt, 2)));
      expect(await casesOf(w)).toMatchObject([{ status: 'dismissed' }, OPEN]);
    },
  );

  it('stays open for another make-up that is in it', async () => {
    const w = await world();
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO sessions (enrollment_id, teacher_user_id, student_user_id, sequence_number,
                             scheduled_date_local, scheduled_start_time_local, timezone,
                             scheduled_start_at, scheduled_end_at, status, evaluated_at, updated_at)
       SELECT enrollment_id, teacher_user_id, student_user_id, 2, '2026-11-09',
              scheduled_start_time_local, timezone, scheduled_start_at - interval '3 hours',
              scheduled_end_at - interval '3 hours', 'teacher_no_show', evaluated_at, now()
         FROM sessions WHERE id = $1::uuid RETURNING id::text`,
      [w.sessionId],
    );
    const other = rows[0]?.id ?? '';
    for (const id of [w.sessionId, other]) {
      await offerInto(id, new Date(addHours(w.endsAt, 1)));
    }
    const [shared] = await casesOf(w);
    await revise(w, 'done');
    expect(await casesOf(w)).toMatchObject([{ id: shared?.id, ...OPEN }]);
    expect(await remedies(w)).toEqual(
      expect.arrayContaining([
        { sessionId: w.sessionId, status: 'lapsed', caseId: null },
        { sessionId: other, status: 'refund_case', caseId: shared?.id },
      ]),
    );
  });
});

// ---------------------------------------------------------------------------------------------
// The correction.
// ---------------------------------------------------------------------------------------------

describe('sessions.review.revise over the real tables (FR-439)', () => {
  it('writes the outcome and one outcome_corrected row; a participant then disputes it inside the window', async () => {
    const w = await world({ resolution: null, status: 'done' });
    expect(await correct(w, 'teacher_no_show')).toEqual({
      outcome: { sessionId: w.sessionId, sessionStatus: 'teacher_no_show', previousStatus: 'done' },
      replayed: false,
    });
    expect(await left(w)).toEqual({
      session: { status: 'teacher_no_show', outcome: null, admin: w.adminId, settled: true },
      disputes: [],
      events: [
        { kind: 'outcome_corrected', before: 'done', after: 'teacher_no_show', case_id: null },
      ],
      remedies: 0,
    });
    const raised = await raising.raiseDispute(
      { userId: w.studentId },
      { sessionId: w.sessionId, reason: 'النتيجة خاطئة', idempotencyKey: key() },
      SILENT,
    );
    expect(raised.status).toBe('open');
    expect((await left(w)).session).toMatchObject({
      status: 'disputed',
      outcome: 'teacher_no_show',
    });
  });

  it('answers a repeated key with the first result, writing nothing; another input is CONFLICT', async () => {
    const w = await world({ resolution: null, status: 'done' });
    const sent = key();
    const first = await correct(w, 'both_no_show', sent);
    expect(await correct(w, 'both_no_show', sent)).toEqual({
      outcome: first.outcome,
      replayed: true,
    });
    expect((await refusalOf(correct(w, 'student_no_show', sent))).code).toBe('CONFLICT');
    expect((await left(w)).events.map(({ kind }) => kind)).toEqual(['outcome_corrected']);
  });

  it.each<[string, WorldOptions, string, string | undefined]>([
    ['a scheduled session', { resolution: null, status: 'scheduled' }, 'CONFLICT', 'not_settled'],
    [
      'a session under review',
      { resolution: null, status: 'under_threshold' },
      'SESSION_UNDER_REVIEW',
      undefined,
    ],
    [
      'the window closed',
      { resolution: null, status: 'done', endedHoursAgo: 73 },
      'RULING_FINAL',
      'window_closed',
    ],
    ['a ruled session', { status: 'done' }, 'CONFLICT', 'ruled'],
  ])('refuses %s, writing nothing', async (_name, options, code, cause) => {
    const w = await world(options);
    const before = await left(w);
    const refused = await refusalOf(correct(w, 'both_no_show'));
    expect(refused.code).toBe(code);
    expect(refused.details?.[0]).toEqual(
      cause === undefined ? undefined : { path: 'cause', code: cause },
    );
    if (cause === 'ruled')
      expect(refused.details?.[1]).toEqual({ path: 'disputeId', code: w.disputeId });
    expect(await left(w)).toEqual(before);
  });

  // 003:T130 (rule d: «offers no remedy before the window's close after a correction» before it).
  it('offers no remedy in the correction, and the remedy at once after it, inside the window', async () => {
    const w = await world({ resolution: null, status: 'done' });
    await correct(w, 'teacher_no_show');
    expect((await left(w)).remedies).toBe(0);
    const enrollments = createEnrollmentSide({ settings });
    const offerAt = (at: Date) =>
      database.$transaction((tx) =>
        createRemedyOffer({ enrollments, settings, clock: async () => at }).offer(tx, w.sessionId),
      );
    expect(await offerAt(new Date(addHours(w.endsAt, 3)))).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// The probe: a revision and a second dispute raised at once.
// ---------------------------------------------------------------------------------------------

async function seenWaiting(pid: number): Promise<void> {
  for (let look = 0; look < 200; look += 1) {
    const { rows } = await db.query<{ waiting: boolean }>(
      `SELECT wait_event_type = 'Lock' AS waiting FROM pg_stat_activity WHERE pid = $1`,
      [pid],
    );
    if (rows[0]?.waiting === true) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`backend ${String(pid)} never waited on a lock`);
}

function signal<T>(): { readonly give: (value: T) => void; readonly given: Promise<T> } {
  let give = (_value: T): void => undefined;
  const given = new Promise<T>((resolve) => {
    give = resolve;
  });
  return { give, given };
}

const STAGINGS = [
  { name: 'between its locks', stop: 'locked' as const },
  { name: 'before its commit', stop: 'beforeCommit' as const },
];

/** Runs `first` to its stop, then `second` until it is seen waiting, then lets both end. */
async function race(
  stop: 'locked' | 'beforeCommit',
  first: { readonly path: Path; readonly go: () => Promise<unknown> },
  second: { readonly path: Path; readonly go: () => Promise<unknown> },
): Promise<[PromiseSettledResult<unknown>, PromiseSettledResult<unknown>]> {
  const held = signal<void>();
  const opened = signal<void>();
  stops[first.path] = {
    [stop]: async () => {
      held.give();
      await opened.given;
    },
  };
  const firstRun = first.go();
  let secondRun: Promise<unknown> | undefined;
  try {
    await Promise.race([held.given, firstRun]);
    const began = signal<number>();
    stops[second.path] = { began: began.give };
    secondRun = second.go();
    await seenWaiting(
      await Promise.race([
        began.given,
        secondRun.then(
          () => -1,
          () => -1,
        ),
      ]),
    );
  } finally {
    opened.give();
  }
  const settled = await Promise.allSettled([firstRun, secondRun]);
  stops = { revise: {}, raise: {} };
  for (const outcome of settled) {
    if (outcome.status === 'rejected') expect(isDeadlock(outcome.reason)).toBe(false);
  }
  return settled as [PromiseSettledResult<unknown>, PromiseSettledResult<unknown>];
}

function codeOf(result: PromiseSettledResult<unknown>): string {
  if (result.status === 'fulfilled') return 'answered';
  if (result.reason instanceof DomainError) return result.reason.code;
  throw result.reason;
}

describe.each(STAGINGS)(
  'a revision and a second dispute raised on the same session at once, the first held $name',
  ({ stop }) => {
    const raise = (w: World) => () =>
      raising.raiseDispute(
        { userId: w.studentId },
        { sessionId: w.sessionId, reason: 'نزاع ثان', idempotencyKey: key() },
        SILENT,
      );

    it('the revision first: no deadlock, the revised outcome then disputed', async () => {
      const w = await world();
      const [revised, raised] = await race(
        stop,
        { path: 'revise', go: () => revise(w, 'done') },
        { path: 'raise', go: raise(w) },
      );
      expect(codeOf(revised)).toBe('answered');
      expect(codeOf(raised)).toBe('answered');
      const after = await left(w);
      expect(after.session).toMatchObject({ status: 'disputed', outcome: 'done' });
      expect(after.events.map(({ kind }) => kind)).toEqual(['dispute_revised', 'dispute_raised']);
      expect(after.disputes.map(({ status }) => status)).toEqual(['resolved', 'open']);
    });

    it('the raise first: no deadlock, the revision refused DISPUTE_OPEN, writing nothing', async () => {
      const w = await world();
      const [raised, revised] = await race(
        stop,
        { path: 'raise', go: raise(w) },
        { path: 'revise', go: () => revise(w, 'done') },
      );
      expect(codeOf(raised)).toBe('answered');
      expect(codeOf(revised)).toBe('DISPUTE_OPEN');
      const after = await left(w);
      expect(after.session).toMatchObject({ status: 'disputed', outcome: 'teacher_no_show' });
      expect(after.events.map(({ kind }) => kind)).toEqual(['dispute_raised']);
    });
  },
);
