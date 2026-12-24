// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-755; kernel.md's row «the assessment's
// postponement»; the coordinator's must-fix of 2026-12-01: the postponement's `assessments` side bound
// and proved over the real tables). A programme awaiting its offer has its assessment (session 1)
// postponed once per party, the 4-week interval not applying, the party's instant written on the
// programme (`student_postponed_at` / `teacher_postponed_at`) under the programme's lock:
//   - the teacher's postponement writes `teacher_postponed_at`;
//   - the teacher's second, on the make-up, is refused `assessment_postponed_once` (not the
//     interval), nothing written;
//   - the student may still postpone once;
//   - THE RACE (two postponements by one party at once, each with its own key): one; the second
//     waits on the locks the first holds and is refused `assessment_postponed_once`.
//   - 006:T029 amended (B-FA lane k): the owner's change of 2026-12-01, the last describe below.
// The service's rows are committed, each case with a world of its own; every connection is the
// application role.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomBytes, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';

import { addMinutes, addSeconds } from '../../packages/time/src/index.js';
import {
  createEnrollmentSide,
  createProgrammeServices,
  createProgrammeWindows,
} from '../../apps/api/src/modules/booking/index.js';
import {
  checkoutOrdersAmong,
  programmeOfferAmountsOf,
} from '../../apps/api/src/modules/payments/index.js';
import {
  createSessionsServices,
  type SessionsServices,
  sessionsStore,
} from '../../apps/api/src/modules/sessions/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { lockRows } from '../../apps/api/src/platform/db/row-lock.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import type { LivePublisher } from '../../apps/api/src/platform/live/live-publisher.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import { createVideoPort } from '../../apps/api/src/platform/ports/video/index.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import {
  connectAsApplication,
  type Db,
  enrollmentValues,
  insertRow,
  makeOffer,
  makeUser,
} from './harness';
import { bindStandInEgpView } from './pricing.fixtures.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindStandInEgpView();

const NO_PUSH = { record: async () => undefined };

let db: Db;
let database: Database;
let services: SessionsServices;

/** The seeded values (`prisma/seed.ts`), read through a fixed reader. */
const SEEDED: Record<string, unknown> = {
  early_join_lead_minutes: 15,
  // 004:T109: `sessions.get` says who is counted alone, by the attendance settings.
  join_window_minutes: 10,
  attendance_wait_minutes: 5,
  minimum_connection_seconds: 60,
  attendance_threshold_pct: 70,
  video_empty_timeout_seconds: 300,
  video_departure_timeout_seconds: 20,
  idempotency_key_ttl_hours: 24,
  first_session_lead_hours: 24,
  makeup_times_minimum: 2,
  makeup_time_horizon_days: 14,
  // 004:T091 (rule d): the placement at the package's end on, so today's proposals stand.
  makeup_end_placement_enabled: 1,
  dispute_window_hours: 72,
  makeup_choice_window_days: 7,
  makeup_counter_answer_hours: 72,
  postponement_notice_hours: 12,
  postponement_interval_weeks: 4,
  assessment_reschedule_days: 7,
  assessment_not_held_claim_hours: 48,
  assessment_not_held_answer_hours: 48,
  // B-FA lane x (rule d; Q-p2): `sessions.get`'s cancel instant reads the cancel's own days.
  assessment_no_time_cancel_days: 3,
  // 006:T029 amended (B-FA lane k; FR-756's note): the «agreed» answer reads the offer's window.
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  admin_list_page_size: 50,
  repeated_absence_flag_count: 5,
};
const settings: SettingsReader = { read: async (key, schema) => schema.parse(SEEDED[key]) };
/** 006:T079 (SRS DEC-183): an administrator limits the offer's time to 24 hours; it is open otherwise. */
const LIMIT = 'programme_offer_limit_hours';
const log = createLogger({ level: 'fatal' });
const noLive: LivePublisher = { afterCommit: () => undefined };

beforeAll(async () => {
  db = await connectAsApplication();
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 6,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  services = createSessionsServices({
    notifications: NO_PUSH,
    transactions: transactionsOver(database),
    settings,
    video: createVideoPort({
      VIDEO_PROVIDER: 'fake',
      ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    }),
    enrollmentSide: createEnrollmentSide({ settings }),
    store: sessionsStore,
    idempotency: new IdempotencyService<Transaction>({
      store: new IdempotencyRepository(database),
      settings,
    }),
  });
});

afterAll(async () => {
  await db?.end();
  if (database !== undefined) await closeDatabase(database);
});

const DAY = 24 * 60 * 60;

/**
 * An approved male teacher and a male student with a confirmed ijazah-track enrollment whose
 * programme awaits its offer, its session 1 (the assessment) two days from now.
 */
async function world(heldHoursAgo?: number) {
  const offer = await makeOffer(db);
  await insertRow(db, 'user_roles', {
    user_id: offer.teacherId,
    role: 'teacher',
    status: 'active',
  });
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
  const studentId = await makeUser(db, { gender: 'male' });
  const enrollmentId = await insertRow(db, 'enrollments', {
    ...enrollmentValues(offer, studentId),
    snapshot_track: 'ijazah_track',
    snapshot_session_count: 1,
    status: 'confirmed',
    confirmed_at: '2026-10-04T07:05:00Z',
  });
  await db.query(
    `INSERT INTO programmes (enrollment_id, state, track, teacher_share_percent,
                             assessment_teacher_percent, half_release_percent, updated_at)
     VALUES ($1, 'awaiting_offer', 'ijazah_track', 70, 70, 25, now())`,
    [enrollmentId],
  );
  const session = async (
    sequence: number,
    startsInSeconds: number,
    makeupFor?: string,
    status = 'scheduled',
  ) => {
    const startsAt = new Date(addSeconds(new Date(), startsInSeconds));
    return insertRow(db, 'sessions', {
      enrollment_id: enrollmentId,
      teacher_user_id: offer.teacherId,
      student_user_id: studentId,
      sequence_number: sequence,
      scheduled_date_local: '2026-12-03',
      scheduled_start_time_local: '09:00:00',
      timezone: 'Africa/Cairo',
      scheduled_start_at: startsAt.toISOString(),
      scheduled_end_at: new Date(addMinutes(startsAt, 30)).toISOString(),
      status,
      ...(makeupFor === undefined ? {} : { makeup_for_session_id: makeupFor }),
    });
  };
  // 006:T029: a held assessment, ended `heldHoursAgo` hours ago, for the «did not happen» cases.
  const assessment =
    heldHoursAgo === undefined
      ? await session(1, 2 * DAY)
      : await session(1, -heldHoursAgo * 60 * 60 - 30 * 60, undefined, 'done');
  return { enrollmentId, studentId, teacherId: offer.teacherId, assessment, session };
}

/** 002:T247 (F2): on the nearest time the sheet offers. */
async function postpone(enrollmentId: string, userId: string): Promise<unknown> {
  const { times } = await services.assessmentPostponeOptions({ userId }, { enrollmentId }, log);
  const [time] = times;
  return services.postpone(
    { userId },
    {
      enrollmentId,
      reason: 'سفر طارئ',
      // A refusal before the time's (the party's second) is asked with any time.
      makeupTimeId: time?.makeupTimeId ?? randomUUID(),
      localDate: time?.localDate ?? '2026-12-03',
      idempotencyKey: `probe-${randomUUID()}`,
    },
    log,
    noLive,
  );
}

/** 002:T247 (F2): the teacher's make-up times three and five days from now, 60 minutes at 20:00. */
async function keepTimes(teacherId: string): Promise<void> {
  for (const days of [3, 5]) {
    await db.query(
      `INSERT INTO makeup_times (id, teacher_user_id, day_of_week, start_time_local,
                                 duration_minutes, timezone, updated_at)
       SELECT gen_random_uuid(), $1,
              extract(dow FROM (now() AT TIME ZONE 'Africa/Cairo')::date + $2::int)::int,
              '20:00:00', 60, 'Africa/Cairo', now()`,
      [teacherId, days],
    );
  }
}

async function causeOf(call: Promise<unknown>): Promise<string | undefined> {
  try {
    await call;
  } catch (error) {
    if (error instanceof DomainError) {
      return error.details?.find(({ path }) => path === 'cause')?.code ?? error.code;
    }
    throw error;
  }
  return undefined;
}

async function postponedAt(enrollmentId: string) {
  const { rows } = await db.query<{ student: Date | null; teacher: Date | null }>(
    `SELECT student_postponed_at AS student, teacher_postponed_at AS teacher
       FROM programmes WHERE enrollment_id = $1`,
    [enrollmentId],
  );
  return rows[0];
}

describe('the assessment’s postponement over the real tables (006:T029, FR-755)', () => {
  it('writes the teacher’s postponement on the programme', async () => {
    const w = await world();
    await keepTimes(w.teacherId);
    await postpone(w.enrollmentId, w.teacherId);
    const marked = await postponedAt(w.enrollmentId);
    expect(marked?.teacher).toBeInstanceOf(Date);
    expect(marked?.student).toBeNull();
  });

  it('refuses the teacher’s second, on the make-up, assessment_postponed_once; the student’s once is admitted', async () => {
    const w = await world();
    await keepTimes(w.teacherId);
    // The make-up is booked with it, on the nearest time.
    await postpone(w.enrollmentId, w.teacherId);
    const before = await postponedAt(w.enrollmentId);
    expect(await causeOf(postpone(w.enrollmentId, w.teacherId))).toBe('assessment_postponed_once');
    expect(await postponedAt(w.enrollmentId)).toEqual(before);
    await postpone(w.enrollmentId, w.studentId);
    expect((await postponedAt(w.enrollmentId))?.student).toBeInstanceOf(Date);
  });

  it('two postponements by one party at once leave one; the other is assessment_postponed_once', async () => {
    const w = await world();
    await keepTimes(w.teacherId);
    const outcomes = await Promise.allSettled([
      postpone(w.enrollmentId, w.teacherId),
      postpone(w.enrollmentId, w.teacherId),
    ]);
    const answered = outcomes.filter(({ status }) => status === 'fulfilled');
    expect(answered).toHaveLength(1);
    const refused = outcomes.find(
      (outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected',
    );
    const error = refused?.reason as DomainError;
    expect(error.details?.find(({ path }) => path === 'cause')?.code).toBe(
      'assessment_postponed_once',
    );
  });
});

// 006:T029 (SRS DEC-118; FR-756; kernel.md's row «الجلسة لم تتم»): the claim over the real tables, and
// THE RACE of a claim against a dispute's raising: both take the session's row, so either the claim
// commits first (and the dispute then opens beside it) or the dispute does and the claim is refused
// `not_held_dispute_open`; never a claim written over an open dispute. Written before the side was
// bound, run red under M-s6 (the claim reads no dispute).
describe('«الجلسة لم تتم» over the real tables (006:T029, FR-756)', () => {
  const claim = (sessionId: string, userId: string) =>
    services.assessmentNotHeld.claim(
      { userId },
      { sessionId, reason: 'المعلم لم يدخل', idempotencyKey: `probe-${randomUUID()}` },
      log,
      noLive,
    );
  const raise = (sessionId: string, userId: string) =>
    services.raiseDispute(
      { userId },
      { sessionId, reason: 'لم تتم الجلسة', idempotencyKey: `probe-${randomUUID()}` },
      log,
      noLive,
    );
  const claimOf = async (enrollmentId: string) =>
    (
      await db.query<{ by: string | null; answer: string | null }>(
        'SELECT not_held_by::text AS by, not_held_answer::text AS answer FROM programmes WHERE enrollment_id = $1',
        [enrollmentId],
      )
    ).rows[0];

  it('refuses a claim while the session’s dispute is open, writing nothing', async () => {
    const w = await world(2);
    await raise(w.assessment, w.studentId);
    expect(await causeOf(claim(w.assessment, w.studentId))).toBe('not_held_dispute_open');
    expect(await claimOf(w.enrollmentId)).toEqual({ by: null, answer: null });
  });

  it('writes the claim, and the teacher’s agreement cancels the session by agreement and offers its make-up', async () => {
    const w = await world(2);
    await claim(w.assessment, w.studentId);
    expect(await claimOf(w.enrollmentId)).toEqual({ by: 'student', answer: null });
    await services.assessmentNotHeld.answer(
      { userId: w.teacherId },
      { sessionId: w.assessment, answer: 'agreed', idempotencyKey: `probe-${randomUUID()}` },
      log,
      noLive,
    );
    expect(await claimOf(w.enrollmentId)).toEqual({ by: 'student', answer: 'agreed' });
    const { rows } = await db.query<{ status: string; remedies: string }>(
      `SELECT s.status::text AS status, count(r.id)::text AS remedies
         FROM sessions s LEFT JOIN session_remedies r ON r.session_id = s.id
        WHERE s.id = $1 GROUP BY s.status`,
      [w.assessment],
    );
    expect(rows).toEqual([{ status: 'cancelled_by_agreement', remedies: '1' }]);
    const got = await services.get({ userId: w.studentId }, { sessionId: w.assessment }, log);
    expect(got.notHeldAgreed?.by).toBe('student');
  });

  it('a claim against a dispute’s raising at once: never a claim over an open dispute', async () => {
    const w = await world(2);
    const [claimed, raised] = await Promise.allSettled([
      claim(w.assessment, w.studentId),
      raise(w.assessment, w.studentId),
    ]);
    expect(raised.status).toBe('fulfilled');
    if (claimed.status === 'rejected') {
      const error = claimed.reason as DomainError;
      expect(error.details?.find(({ path }) => path === 'cause')?.code).toBe(
        'not_held_dispute_open',
      );
      expect(await claimOf(w.enrollmentId)).toEqual({ by: null, answer: null });
    } else {
      expect(await claimOf(w.enrollmentId)).toEqual({ by: 'student', answer: null });
    }
  });
});

// 006:T029 amended of specs/006-programme (B-FA lane k; SRS DEC-118's note of 2026-12-01, the owner's
// «موافق على كله»; the review session's rule and its additions 5 and 6; FR-756's note; kernel.md's
// row) over the real tables, through the services `main.ts` binds (`programme.offer`, the claim and
// its answer, the windows' step):
//   - a claim on a `done` session holds nothing: the offer is sent while it waits;
//   - a claim on `student_no_show` holds as before: the offer refused `assessment_not_delivered`;
//   - an agreement after the offer is refused `not_held_offer_sent`, nothing written; a refusal is
//     still taken; a claim and an answer after the offer's 24 h passed with none sent are refused
//     `not_held_window_passed`, and the claim's `answerBy` never goes past them (review 3, L2-3);
//   - an agreement before the offer restarts the offer's clock from the make-up's outcome: the 24 h
//     left from the first session never raise the `no_offer` item while the make-up waits;
//   - THE RACE «agree» against «send the offer» at once: exactly one wins on the programme's row, in
//     either order, and the loser writes nothing.
// Red first: old code (the claim held on `done`, no stage read) and M-k4 (the stage not read).
describe('«الجلسة لم تتم» after the owner’s change (006:T029 amended, FR-756’s note)', () => {
  const OFFER_SETTINGS: Record<string, unknown> = {
    ...SEEDED,
    programme_pay_rest_hours: 48,
  };
  const offerSettings: SettingsReader = {
    read: async (key, schema) => schema.parse(key === LIMIT ? SEEDED[LIMIT] : OFFER_SETTINGS[key]),
  };
  const programmes = () =>
    createProgrammeServices({
      idempotency: new IdempotencyService<Transaction>({
        store: new IdempotencyRepository(database),
        settings: offerSettings,
      }),
      settings: offerSettings,
      amounts: programmeOfferAmountsOf,
      log: { info: () => undefined },
    });
  const offer = (enrollmentId: string, teacherId: string) =>
    programmes().offer(
      teacherId,
      {
        enrollmentId,
        assessmentNotes: 'يحفظ جزء عم',
        durationMinutes: 60,
        sessionCount: 40,
        idempotencyKey: `probe-offer-${randomUUID()}`,
      },
      noLive,
    );
  const claimBy = (sessionId: string, userId: string) =>
    services.assessmentNotHeld.claim(
      { userId },
      { sessionId, reason: 'لم تتم الجلسة', idempotencyKey: `probe-${randomUUID()}` },
      log,
      noLive,
    );
  const answerBy = (sessionId: string, userId: string, answer: 'agreed' | 'refused') =>
    services.assessmentNotHeld.answer(
      { userId },
      { sessionId, answer, idempotencyKey: `probe-${randomUUID()}` },
      log,
      noLive,
    );
  const stateOf = async (w: { enrollmentId: string; assessment: string }) => {
    const { rows } = await db.query<{ state: string; answer: string | null; status: string }>(
      `SELECT p.state::text AS state, p.not_held_answer::text AS answer, s.status::text AS status
         FROM programmes p JOIN sessions s ON s.id = $2
        WHERE p.enrollment_id = $1`,
      [w.enrollmentId, w.assessment],
    );
    return rows[0];
  };

  /** A world whose package is an ijazah programme one (the offer's prices), session 1 held. */
  async function offerWorld(heldHoursAgo: number, status: 'done' | 'student_no_show' = 'done') {
    const w = await world(heldHoursAgo);
    await db.query(
      `UPDATE packages
          SET is_programme = true, track = 'ijazah_track', session_count = NULL,
              session_duration_minutes = NULL, price_piasters = NULL,
              price_30_usd_cents = 400, price_45_usd_cents = 600, price_60_usd_cents = 800
        WHERE id = (SELECT package_id FROM enrollments WHERE id = $1)`,
      [w.enrollmentId],
    );
    if (status !== 'done') {
      await db.query(`UPDATE sessions SET status = $2::session_status WHERE id = $1`, [
        w.assessment,
        status,
      ]);
    }
    return w;
  }

  it('a claim on a done session holds nothing: the offer is sent while it waits', async () => {
    const w = await offerWorld(2);
    await claimBy(w.assessment, w.studentId);
    await expect(offer(w.enrollmentId, w.teacherId)).resolves.toBeDefined();
    expect(await stateOf(w)).toEqual({ state: 'offered', answer: null, status: 'done' });
  });

  it('a claim on student_no_show holds as before: the offer refused assessment_not_delivered', async () => {
    const w = await offerWorld(2, 'student_no_show');
    await claimBy(w.assessment, w.teacherId);
    expect(await causeOf(offer(w.enrollmentId, w.teacherId))).toBe('assessment_not_delivered');
    expect(await stateOf(w)).toEqual({
      state: 'awaiting_offer',
      answer: null,
      status: 'student_no_show',
    });
  });

  it('refuses an agreement after the offer not_held_offer_sent, nothing written; a refusal is still taken', async () => {
    const w = await offerWorld(2);
    await claimBy(w.assessment, w.studentId);
    await offer(w.enrollmentId, w.teacherId);
    expect(await causeOf(answerBy(w.assessment, w.teacherId, 'agreed'))).toBe(
      'not_held_offer_sent',
    );
    expect(await stateOf(w)).toEqual({ state: 'offered', answer: null, status: 'done' });
    await answerBy(w.assessment, w.teacherId, 'refused');
    expect(await stateOf(w)).toEqual({ state: 'offered', answer: 'refused', status: 'done' });
  });

  it('ends the claim and its answer with the offer’s limit of 24 h: neither taken after them, nothing written', async () => {
    SEEDED[LIMIT] = 24;
    onTestFinished(() => {
      SEEDED[LIMIT] = 0;
    });
    const late = await offerWorld(25);
    expect(await causeOf(claimBy(late.assessment, late.studentId))).toBe('not_held_window_passed');

    const w = await offerWorld(23);
    const endsAt = async () =>
      (
        await db.query<{ ends: Date }>(
          'SELECT scheduled_end_at AS ends FROM sessions WHERE id = $1',
          [w.assessment],
        )
      ).rows[0]!.ends;
    const { answerBy: until } = await claimBy(w.assessment, w.studentId);
    expect(until).toBe(new Date(addMinutes(await endsAt(), 24 * 60)).toISOString());
    // Two hours later: the 24 h passed, no offer sent.
    await db.query(
      `UPDATE sessions SET scheduled_start_at = scheduled_start_at - interval '2 hours',
                           scheduled_end_at = scheduled_end_at - interval '2 hours' WHERE id = $1`,
      [w.assessment],
    );
    for (const answer of ['agreed', 'refused'] as const) {
      expect(await causeOf(answerBy(w.assessment, w.teacherId, answer))).toBe(
        'not_held_window_passed',
      );
    }
    expect(await stateOf(w)).toEqual({ state: 'awaiting_offer', answer: null, status: 'done' });
  });

  it('an agreement before the offer: the offer then refused while the make-up waits (the agreement first)', async () => {
    const w = await offerWorld(2);
    await claimBy(w.assessment, w.studentId);
    await answerBy(w.assessment, w.teacherId, 'agreed');
    expect(await causeOf(offer(w.enrollmentId, w.teacherId))).toBe('assessment_not_delivered');
    expect(await stateOf(w)).toEqual({
      state: 'awaiting_offer',
      answer: 'agreed',
      status: 'cancelled_by_agreement',
    });
  });

  it('restarts the offer’s clock from the make-up’s outcome: nothing lapses after the first 24 h, the 24 h run from the make-up', async () => {
    // Claimed and agreed 22 h after the session's end (Monday 19:30, the claim Monday 20:00, the
    // agreement Tuesday 17:30): the first 24 h would end two hours later.
    const w = await offerWorld(22);
    await claimBy(w.assessment, w.studentId);
    await answerBy(w.assessment, w.teacherId, 'agreed');
    const [{ now }] = (await db.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows as [
      { now: Date },
    ];
    let at = new Date(now);
    const windows = createProgrammeWindows({
      transactions: transactionsOver(database),
      settings: offerSettings,
      payee: { unverifiedInLiveMode: async () => false },
      deleteProgrammeCard: async () => undefined,
      orders: checkoutOrdersAmong,
      log: { info: () => undefined },
      clock: async () => at,
    });
    const dueOf = async () =>
      (
        await db.query<{ due: Date | null }>(
          'SELECT offer_due_at AS due FROM programmes WHERE enrollment_id = $1',
          [w.enrollmentId],
        )
      ).rows[0]?.due ?? null;
    // Tuesday 20:00 and after: past the first 24 h, nothing raised, no deadline while the make-up waits.
    at = new Date(addMinutes(now, 3 * 60));
    expect(await windows.step(w.enrollmentId)).toBe('none');
    at = new Date(addMinutes(now, 48 * 60));
    expect(await windows.step(w.enrollmentId)).toBe('none');
    expect(await dueOf()).toBeNull();
    // Thursday: the make-up held; its outcome's 24 h run.
    const makeup = await w.session(2, 72 * 60 * 60 - 30 * 60, w.assessment, 'done');
    const makeupEnds = (
      await db.query<{ ends: Date }>(
        'SELECT scheduled_end_at AS ends FROM sessions WHERE id = $1',
        [makeup],
      )
    ).rows[0]!.ends;
    at = new Date(addMinutes(makeupEnds, 23 * 60));
    expect(await windows.step(w.enrollmentId)).toBe('none');
    expect((await dueOf())?.getTime()).toBe(new Date(addMinutes(makeupEnds, 24 * 60)).getTime());
    at = new Date(addMinutes(makeupEnds, 25 * 60));
    expect(await windows.step(w.enrollmentId)).toBe('none');
    // 006:T079: open, the item comes by itself after the quiet days, from the make-up's end as well.
    at = new Date(addMinutes(makeupEnds, 7 * 24 * 60 + 60));
    expect(await windows.step(w.enrollmentId)).toBe('no_offer_raised');
  });

  it('THE RACE «agree» against «send the offer» at once: exactly one wins, the other writes nothing', async () => {
    const w = await offerWorld(2);
    await claimBy(w.assessment, w.studentId);
    const [agreed, offered] = await Promise.allSettled([
      answerBy(w.assessment, w.teacherId, 'agreed'),
      offer(w.enrollmentId, w.teacherId),
    ]);
    expect([agreed.status, offered.status].filter((s) => s === 'fulfilled')).toHaveLength(1);
    const causeOfSettled = (settled: PromiseSettledResult<unknown>) =>
      settled.status === 'rejected'
        ? (settled.reason as DomainError).details?.find(({ path }) => path === 'cause')?.code
        : undefined;
    if (agreed.status === 'fulfilled') {
      expect(causeOfSettled(offered)).toBe('assessment_not_delivered');
      expect(await stateOf(w)).toEqual({
        state: 'awaiting_offer',
        answer: 'agreed',
        status: 'cancelled_by_agreement',
      });
    } else {
      expect(causeOfSettled(agreed)).toBe('not_held_offer_sent');
      expect(await stateOf(w)).toEqual({ state: 'offered', answer: null, status: 'done' });
    }
  });

  /**
   * Both orders made certain: the programme's row held by a third transaction while the first call
   * reaches it and the second queues behind the first, then let go.
   */
  async function inOrder(
    first: () => Promise<unknown>,
    second: () => Promise<unknown>,
    w: {
      enrollmentId: string;
    },
  ) {
    let letGo: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    let held: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      held = resolve;
    });
    const holder = database.$transaction(
      async (tx) => {
        await lockRows(tx, 'programmes', [w.enrollmentId]);
        held();
        await gate;
      },
      { timeout: 30_000 },
    );
    await holding;
    const firstCall = first().then(
      () => 'answered',
      (error: unknown) => error,
    );
    await new Promise((resolve) => setTimeout(resolve, 400));
    const secondCall = second().then(
      () => 'answered',
      (error: unknown) => error,
    );
    await new Promise((resolve) => setTimeout(resolve, 400));
    letGo();
    await holder;
    const causeOf_ = (outcome: unknown) =>
      outcome instanceof DomainError
        ? (outcome.details?.find(({ path }) => path === 'cause')?.code ?? outcome.code)
        : outcome;
    return [causeOf_(await firstCall), causeOf_(await secondCall)];
  }

  it('THE RACE, the offer first: the agreement waiting behind it is refused not_held_offer_sent', async () => {
    const w = await offerWorld(2);
    await claimBy(w.assessment, w.studentId);
    expect(
      await inOrder(
        () => offer(w.enrollmentId, w.teacherId),
        () => answerBy(w.assessment, w.teacherId, 'agreed'),
        w,
      ),
    ).toEqual(['answered', 'not_held_offer_sent']);
    expect(await stateOf(w)).toEqual({ state: 'offered', answer: null, status: 'done' });
  });

  it('THE RACE, the agreement first: the offer waiting behind it is refused while the make-up waits', async () => {
    const w = await offerWorld(2);
    await claimBy(w.assessment, w.studentId);
    expect(
      await inOrder(
        () => answerBy(w.assessment, w.teacherId, 'agreed'),
        () => offer(w.enrollmentId, w.teacherId),
        w,
      ),
    ).toEqual(['answered', 'assessment_not_delivered']);
    expect(await stateOf(w)).toEqual({
      state: 'awaiting_offer',
      answer: 'agreed',
      status: 'cancelled_by_agreement',
    });
  });
});

// B-FA lane k, second run (006:T029; the owner's «أيوة الاتنين» on lane p's Q-p10 (a), 2026-12-01; the
// review session's specs): `sessions.get`'s `notHeldClaimOpen` over the real tables agrees with the
// claim at each boundary: read, then claim, and the claim is admitted exactly where the read was true.
// Red first (the field absent before it).
describe('sessions.get’s notHeldClaimOpen agrees with the claim (006:T029, Q-p10 (a))', () => {
  const openOf = async (sessionId: string, userId: string) =>
    (await services.get({ userId }, { sessionId }, log)).notHeldClaimOpen;
  const admitted = (sessionId: string, userId: string) =>
    services.assessmentNotHeld
      .claim(
        { userId },
        { sessionId, reason: 'لم تتم الجلسة', idempotencyKey: `probe-${randomUUID()}` },
        log,
        noLive,
      )
      .then(
        () => true,
        (error: unknown) => {
          if (error instanceof DomainError) return false;
          throw error;
        },
      );

  // 006:T079 (SRS DEC-183): while the offer's time is open, the claim's own 48 hours are its end.
  it('is true to the claim’s own 48 h while the offer’s time is open, and the claim is admitted', async () => {
    for (const [hoursAgo, taken] of [
      [47, true],
      [48, false],
    ] as const) {
      const w = await world(hoursAgo);
      expect(await openOf(w.assessment, w.studentId)).toBe(taken);
      expect(await admitted(w.assessment, w.studentId)).toBe(taken);
    }
  });

  // Review 3, L2-3: the offer's limit of 24 h ends before the claim's 48.
  it('is true inside the offer’s 24 h and the claim is admitted; false from the 24th hour and the claim refused', async () => {
    SEEDED[LIMIT] = 24;
    onTestFinished(() => {
      SEEDED[LIMIT] = 0;
    });
    const inside = await world(23);
    expect(await openOf(inside.assessment, inside.studentId)).toBe(true);
    expect(await admitted(inside.assessment, inside.studentId)).toBe(true);
    const past = await world(24);
    expect(await openOf(past.assessment, past.studentId)).toBe(false);
    expect(await admitted(past.assessment, past.studentId)).toBe(false);
  });

  it('is false to both parties while a claim waits, after a refused one and after an agreed one', async () => {
    for (const answer of [null, 'refused', 'agreed'] as const) {
      const w = await world(2);
      await admitted(w.assessment, w.studentId);
      if (answer !== null) {
        await services.assessmentNotHeld.answer(
          { userId: w.teacherId },
          { sessionId: w.assessment, answer, idempotencyKey: `probe-${randomUUID()}` },
          log,
          noLive,
        );
      }
      for (const party of [w.studentId, w.teacherId]) {
        expect(await openOf(w.assessment, party)).toBe(false);
        expect(await admitted(w.assessment, party)).toBe(false);
      }
    }
  });

  it('is false once the offer is sent, and the claim is refused', async () => {
    const w = await world(2);
    await db.query(
      `UPDATE programmes SET state = 'offered', assessment_notes = 'يحفظ جزء عم',
              offered_at = now(), pay_by_at = now() + interval '48 hours',
              month_count = 10
        WHERE enrollment_id = $1`,
      [w.enrollmentId],
    );
    expect(await openOf(w.assessment, w.studentId)).toBe(false);
    expect(await admitted(w.assessment, w.studentId)).toBe(false);
  });
});
