// 006:T026 (B-FA; SRS DEC-115; FR-738 to FR-745; kernel.md's `bookFree` row; the conflict check's
// §2.2 and §2.6; the owner's Q-f1 (a) of 2026-12-01) over the real tables, as the application role,
// through the services `main.ts` binds: `checkout.hold` (payments', over a gateway double), then
// `booking.assessment.bookFree` (booking's, keyed through the kernel's real idempotency), on an ijazah
// programme package whose fee is 500 EGP, the offer open with count 1.
//
//   - THE FREE PATH. The enrollment confirmed with its hold converted, no `payments` row, no
//     `enrollment_events(confirmed)` row, session 1 written at the assessment's 30 minutes, the
//     programme `awaiting_offer`, `free`, on the offer, at the rates in force (70, 70, 25); the gateway
//     double never called (FR-743).
//   - THE CHAT (FR-SESS-6, FR-743). After the free booking both parties send; after a «not
//     continued» close (`offer_declined`) `chat.send` answers CHAT_CLOSED.
//   - THE LAST FREE PLACE OF THE DAY (one place left): two students of two teachers, the first
//     booking held open before its commit, the second waits on the track's open offer row (`FOR
//     UPDATE`), which serialises the free bookings (the track key before it is a cheap first wait),
//     then reads the first's: `free_cap_today`, its hold untouched. Red first against M-f6 «no
//     track key, no offer lock» and M-f7 «no account lock, no track key, no offer lock».
//   - A DOUBLE TAP: one key, the second answers the first's enrollment (red against M-f8 «the key not
//     kept»); two keys, the second waits on the student's account (the key's own row references it),
//     then reads the first's: `free_used_up`. No lock mutant reddens it, since the key's claim already
//     waits on the account; red against M-f12 «the count not reached» (the second then fails on the
//     linked hold, HOLD_EXPIRED).
//   - A BOOKING AGAINST A TURN-OFF: the turn-off held open before its commit, the booking waits on
//     the track's key, then reads no open offer: `free_off`, nothing written. Red first against M-f6,
//     M-f7 and M-f9 «no track key, the offer not read again under its row».
//   - THE FREE PATH and THE CHAT: red first against M-f10 «no free confirm».
//
// Each case ends any ijazah offer another run left open, then turns its own on; the suite removes
// every row it wrote through an OWNER connection afterwards, its offers included.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomBytes, randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createChatServices } from '../../apps/api/src/modules/chat/index.js';
import {
  createEnrollmentSide,
  createFreeAssessmentServices,
  createFreeOfferAdmin,
  endProgramme,
} from '../../apps/api/src/modules/booking/index.js';
import {
  type CheckoutServices,
  createCheckoutServices,
  payableProgrammeOrderAmong,
} from '../../apps/api/src/modules/payments/index.js';
import { generateForEnrollment } from '../../apps/api/src/modules/sessions/index.js';
import { ColumnCipher } from '../../apps/api/src/platform/crypto/encryption.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { lockRows } from '../../apps/api/src/platform/db/row-lock.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import type { LivePublisher } from '../../apps/api/src/platform/live/live-publisher.js';
import type { Logger } from '../../apps/api/src/platform/logging/logger.js';
import {
  SettingError,
  type SettingsReader,
} from '../../apps/api/src/platform/settings/settings-reader.js';
import { addMinutes } from '../../packages/time/src/index.js';
import { bindStandInEgpView } from './pricing.fixtures.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindStandInEgpView();

const CAIRO = 'Africa/Cairo';
const FEE = 50_000;

const SETTINGS: Record<string, unknown> = {
  slot_hold_ttl_minutes: 10,
  // 002:T250 (SRS DEC-165): new bookings, on as seeded.
  new_bookings_enabled: 1,
  slot_hold_grace_minutes: 5,
  first_session_lead_hours: 24,
  slot_release_buffer_weeks: 0,
  idempotency_key_ttl_hours: 24,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 70,
  ijazah_half_release_percent: 25,
  programme_enabled: 1,
  assessment_price_egypt_usd_cents: FEE / 50,
  assessment_price_usd_cents: FEE / 50,
  assessment_duration_minutes: 30,
  recitation_assessment_price_egypt_usd_cents: 0,
  recitation_assessment_price_usd_cents: 0,
  free_assessment_count_ijazah: 1,
  free_assessment_every_days_ijazah: 0,
  free_assessment_daily_cap_ijazah: 0,
  free_assessment_count_recitation: 1,
  free_assessment_every_days_recitation: 0,
  free_assessment_daily_cap_recitation: 0,
  chat_page_size: 50,
  // 006:T039 (rule d): the weekly times' switch and caps, which a booking of two times reads.
  multiple_weekly_times_enabled: 1,
  weekly_times_cap_ijazah: 7,
  weekly_times_cap_recitation: 7,
  document_link_ttl_seconds: 300,
};
const settings: SettingsReader = {
  async read(key, schema) {
    if (!Object.hasOwn(SETTINGS, key)) throw new SettingError(key, 'missing');
    return schema.parse(SETTINGS[key]);
  },
};

const quiet = { info: () => undefined } as unknown as Logger;
const noLive = { afterCommit: () => undefined } as unknown as LivePublisher;
const NO_PUSH = { record: async () => undefined };

let database: Database;
let idempotency: IdempotencyService<Transaction>;
let checkout: CheckoutServices;
/** Every call the gateway double received: none is expected on the free path. */
const gatewayCalls: string[] = [];
const users: string[] = [];
const subjects: string[] = [];
const offers: string[] = [];

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 8,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  idempotency = new IdempotencyService<Transaction>({
    store: new IdempotencyRepository(database),
    settings,
  });
  checkout = createCheckoutServices({
    notices: NO_PUSH,
    database,
    settings,
    idempotency,
    payment: {
      createCheckout: async () => {
        gatewayCalls.push('createCheckout');
        throw new Error('the free path called the gateway');
      },
      cancelCheckout: async () => {
        gatewayCalls.push('cancelCheckout');
        throw new Error('the free path called the gateway');
      },
    },
    cipher: new ColumnCipher(randomBytes(32).toString('base64')),
    gateway: 'fake',
    paymentMode: 'test',
  });
});

afterAll(async () => {
  await closeDatabase(database);
  if (users.length === 0) return;
  const owner = new pg.Client({
    connectionString: specDatabaseUrl('DATABASE_URL_OWNER'),
    connectionTimeoutMillis: 5_000,
  });
  await owner.connect();
  try {
    await owner.query('BEGIN');
    const enrollments =
      'SELECT id FROM "enrollments" WHERE teacher_user_id = ANY($1) OR student_user_id = ANY($1)';
    await owner.query(`DELETE FROM "chat_messages" WHERE enrollment_id IN (${enrollments})`, [
      users,
    ]);
    await owner.query(`DELETE FROM "session_events" WHERE enrollment_id IN (${enrollments})`, [
      users,
    ]);
    await owner.query(`DELETE FROM "sessions" WHERE enrollment_id IN (${enrollments})`, [users]);
    await owner.query(`DELETE FROM "enrollment_events" WHERE enrollment_id IN (${enrollments})`, [
      users,
    ]);
    await owner.query(`DELETE FROM "programmes" WHERE enrollment_id IN (${enrollments})`, [users]);
    await owner.query(`DELETE FROM "enrollment_slots" WHERE enrollment_id IN (${enrollments})`, [
      users,
    ]);
    await owner.query(
      'DELETE FROM "slot_holds" WHERE student_user_id = ANY($1) OR slot_id IN (SELECT id FROM "availability_slots" WHERE teacher_user_id = ANY($1))',
      [users],
    );
    await owner.query(
      'DELETE FROM "enrollments" WHERE teacher_user_id = ANY($1) OR student_user_id = ANY($1)',
      [users],
    );
    await owner.query('DELETE FROM "idempotency_keys" WHERE actor_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "free_assessment_offers" WHERE id = ANY($1)', [offers]);
    await owner.query('DELETE FROM "availability_slots" WHERE teacher_user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "packages" WHERE teacher_user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "teacher_profiles" WHERE user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "subjects" WHERE id = ANY($1)', [subjects]);
    await owner.query('DELETE FROM "users" WHERE id = ANY($1)', [users]);
    await owner.query('COMMIT');
  } finally {
    await owner.end();
  }
});

async function person(): Promise<string> {
  const { id } = await database.user.create({
    data: {
      email: `free-booking-${randomUUID()}@example.invalid`,
      gender: 'female',
      dateOfBirth: new Date('1990-01-01T00:00:00Z'),
      displayName: 'Probe person',
      preferredLanguage: 'ar',
      timezone: CAIRO,
      accountStatus: 'active',
    },
    select: { id: true },
  });
  users.push(id);
  return id;
}

async function admin(): Promise<string> {
  const { id } = await database.adminUser.create({
    data: {
      email: `probe-admin-${randomUUID()}@example.invalid`,
      passwordHash: 'probe-hash',
      mfaSecretEncrypted: Buffer.from('probe'),
      displayName: 'Probe administrator',
      isActive: true,
    },
    select: { id: true },
  });
  return id;
}

interface Teacher {
  readonly teacherId: string;
  readonly packageId: string;
  /** Two weekly times, Thursday and Sunday 09:00 Cairo, 60 minutes (006:T039: or the days asked). */
  readonly slotIds: readonly [string, string];
}

/** An approved, payable teacher with an ijazah programme package and two weekly times. */
async function teacher(days: readonly [number, number] = [4, 0]): Promise<Teacher> {
  const teacherId = await person();
  await database.teacherProfile.create({
    data: {
      chosenTracks: ['recitation', 'ijazah_track'],
      userId: teacherId,
      bio: 'Probe',
      qualificationSummary: 'Probe',
      verificationStatus: 'approved',
      applicationStatus: 'approved',
      payoutVerifiedAt: new Date('2026-10-01T00:00:00Z'),
    },
  });
  const { id: subjectId } = await database.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  subjects.push(subjectId);
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      track: 'ijazah_track',
      isProgramme: true,
      price30UsdCents: 500n,
      price45UsdCents: 600n,
      price60UsdCents: 700n,
      isActive: true,
    },
    select: { id: true },
  });
  const slot = async (dayOfWeek: number) =>
    (
      await database.availabilitySlot.create({
        data: {
          teacherUserId: teacherId,
          dayOfWeek,
          startTimeLocal: new Date('1970-01-01T09:00:00Z'),
          durationMinutes: 60,
          timezone: CAIRO,
          isActive: true,
        },
        select: { id: true },
      })
    ).id;
  return { teacherId, packageId, slotIds: [await slot(days[0]), await slot(days[1])] };
}

const studentOf = (id: string) => ({ userId: id, gender: 'female' as RequesterGender });

/** The student's hold of the slot, and what the checkout showed, as the phone sends it back. */
async function hold(student: string, on: Teacher, slot = 0) {
  const held = await checkout.hold(studentOf(student), {
    packageId: on.packageId,
    slotId: on.slotIds[slot === 0 ? 0 : 1],
    idempotencyKey: `free-hold-${randomUUID()}`,
  });
  const { price_piasters, sessionCount, sessionDurationMinutes, track } = held.summary;
  return {
    holdId: held.holdId,
    quoted: { price_piasters, sessionCount, sessionDurationMinutes, track },
  };
}

/** Ends any open ijazah offer, then turns a new one on (period none); its id. */
async function freshOffer(): Promise<string> {
  const adminId = await admin();
  await database.freeAssessmentOffer.updateMany({
    where: { track: 'ijazah_track', endedAt: null },
    data: { endedAt: new Date(), endedBy: adminId, endReason: 'admin' },
  });
  const started = await database.$transaction((tx: Transaction) =>
    createFreeOfferAdmin({ idempotency, settings, log: quiet }).start(tx, adminId, {
      track: 'ijazah_track',
      confirmation: 'تشغيل',
      period: { mode: 'none' },
      idempotencyKey: `free-offer-${randomUUID()}`,
    }),
  );
  offers.push(started.outcome.offer.offerId);
  return started.outcome.offer.offerId;
}

/** The free booking's services as `main.ts` binds them, over `run`, which a case may hold open. */
function freeServices(
  run: IdempotencyService<Transaction>['run'] = idempotency.run.bind(idempotency),
) {
  return createFreeAssessmentServices({
    database,
    idempotency: { run },
    settings,
    log: quiet,
    generate: (tx, schedule, confirmedAt, leadHours) =>
      generateForEnrollment(tx, schedule, confirmedAt, leadHours, {
        count: 1,
        firstSequenceNumber: 1,
      }),
    programmeOrders: payableProgrammeOrderAmong,
  });
}

/**
 * A `run` that holds its transaction open after its effect, before the commit, until `release`;
 * `ran` resolves once the effect is done (its locks taken and its rows written, uncommitted).
 */
function heldRun(): {
  readonly run: IdempotencyService<Transaction>['run'];
  readonly ran: Promise<void>;
  readonly release: () => void;
} {
  let ranNow = () => undefined as void;
  let release = () => undefined as void;
  const ran = new Promise<void>((resolve) => {
    ranNow = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const run: IdempotencyService<Transaction>['run'] = (request, effect, replay) =>
    idempotency.run(
      request,
      async (tx) => {
        const out = await effect(tx);
        ranNow();
        await gate;
        return out;
      },
      replay,
    );
  return { run, ran, release };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits for the held run's effect, or for its call to settle first (a refusal never holds). */
async function whenRan(
  held: { readonly ran: Promise<void> },
  call: Promise<unknown>,
): Promise<void> {
  await Promise.race([
    held.ran,
    call.then(
      () => undefined,
      () => undefined,
    ),
  ]);
}

/** The ijazah track's free bookings made this Cairo day and not returned, other runs' included. */
async function bookedToday(): Promise<number> {
  const [row] = await database.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n
      FROM programmes p JOIN enrollments e ON e.id = p.enrollment_id
     WHERE p.assessment_kind = 'free' AND p.track = 'ijazah_track' AND p.free_returned_at IS NULL
       AND (e.confirmed_at AT TIME ZONE 'Africa/Cairo')::date
         = (clock_timestamp() AT TIME ZONE 'Africa/Cairo')::date`;
  return row?.n ?? 0;
}

async function causeOf(call: Promise<unknown>): Promise<string> {
  const thrown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError)) return `not a refusal: ${String(thrown)}`;
  return thrown.details?.find(({ path }) => path === 'cause')?.code ?? thrown.code;
}

describe('the free path (FR-743): no order, no gateway, the programme free on its offer', () => {
  it('confirms the hold into the enrollment with session 1 and the programme, and calls no gateway', async () => {
    const offerId = await freshOffer();
    const on = await teacher();
    const student = await person();
    const { holdId, quoted } = await hold(student, on);
    expect(quoted).toMatchObject({
      price_piasters: FEE,
      sessionCount: 1,
      sessionDurationMinutes: 30,
    });

    const { enrollmentId } = await freeServices().bookFree(studentOf(student), {
      holdId,
      quoted,
      idempotencyKey: `free-book-${randomUUID()}`,
    });

    const enrollment = await database.enrollment.findUniqueOrThrow({
      where: { id: enrollmentId },
      select: { status: true, confirmedAt: true, snapshotSessionCount: true },
    });
    expect(enrollment).toMatchObject({ status: 'confirmed', snapshotSessionCount: 1 });
    expect(enrollment.confirmedAt).not.toBeNull();
    expect(
      await database.slotHold.findUniqueOrThrow({
        where: { id: holdId },
        select: { enrollmentId: true, releaseReason: true },
      }),
    ).toEqual({ enrollmentId, releaseReason: 'converted' });
    expect(
      await database.programme.findUniqueOrThrow({
        where: { enrollmentId },
        select: {
          state: true,
          assessmentKind: true,
          freeOfferId: true,
          freeReturnedAt: true,
          teacherSharePercent: true,
          assessmentTeacherPercent: true,
          halfReleasePercent: true,
          track: true,
          // B-FA lane r2 (006:T028 amended; the owner's «يبقى شغال ديفولت»): the switch starts on.
          renewalEnabled: true,
        },
      }),
    ).toEqual({
      renewalEnabled: true,
      state: 'awaiting_offer',
      assessmentKind: 'free',
      freeOfferId: offerId,
      freeReturnedAt: null,
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: 25,
      track: 'ijazah_track',
    });
    const sessions = await database.session.findMany({
      where: { enrollmentId },
      select: { sequenceNumber: true, scheduledStartAt: true, scheduledEndAt: true },
    });
    expect(sessions.map(({ sequenceNumber }) => sequenceNumber)).toEqual([1]);
    const [only] = sessions;
    if (only === undefined) throw new Error('no session 1');
    expect(only.scheduledEndAt).toEqual(new Date(addMinutes(only.scheduledStartAt, 30)));
    expect(await database.payment.count({ where: { enrollmentId } })).toBe(0);
    expect(
      await database.enrollmentEvent.count({ where: { enrollmentId, kind: 'confirmed' } }),
    ).toBe(0);
    expect(gatewayCalls).toEqual([]);
  });
});

describe('the chat after a free booking (FR-SESS-6, FR-743)', () => {
  it('lets both parties send, and answers CHAT_CLOSED after a «not continued» close', async () => {
    await freshOffer();
    const on = await teacher();
    const student = await person();
    const { holdId, quoted } = await hold(student, on);
    const { enrollmentId } = await freeServices().bookFree(studentOf(student), {
      holdId,
      quoted,
      idempotencyKey: `free-book-${randomUUID()}`,
    });
    const chat = createChatServices({
      transactions: { run: (work) => database.$transaction(work) },
      idempotency,
      settings,
      enrollments: createEnrollmentSide({ settings }),
      storage: { temporaryLink: async () => 'https://storage.example.invalid/x' },
    });
    const send = (userId: string) =>
      chat.send(
        { userId },
        { enrollmentId, body: 'السلام عليكم', idempotencyKey: `free-chat-${randomUUID()}` },
        quiet,
        noLive,
      );

    await expect(send(student)).resolves.toBeDefined();
    await expect(send(on.teacherId)).resolves.toBeDefined();

    await database.$transaction(async (tx: Transaction) => {
      await lockRows(tx, 'programmes', [enrollmentId]);
      await lockRows(tx, 'enrollments', [enrollmentId]);
      await endProgramme(tx, enrollmentId, 'offer_declined', {
        log: quiet,
        deleteProgrammeCard: async () => undefined,
      });
    });

    expect(await causeOf(send(student))).toBe('CHAT_CLOSED');
    expect(await causeOf(send(on.teacherId))).toBe('CHAT_CLOSED');
  });
});

describe('the last free place of the day (daily cap 1; kernel.md’s bookFree row)', () => {
  it('books the first and refuses the second free_cap_today, the second waiting on the track’s key', async () => {
    // One place left today: the cap is what this day already holds plus one.
    SETTINGS['free_assessment_daily_cap_ijazah'] = (await bookedToday()) + 1;
    try {
      await freshOffer();
      // Two teachers, so no account is shared and only the track's key orders the two.
      const [onA, onB] = [await teacher(), await teacher()];
      const [first, second] = [await person(), await person()];
      const [a, b] = [await hold(first, onA), await hold(second, onB)];
      const held = heldRun();

      const booking = freeServices(held.run).bookFree(studentOf(first), {
        ...a,
        idempotencyKey: `free-book-${randomUUID()}`,
      });
      await whenRan(held, booking);
      const refusal = causeOf(
        freeServices().bookFree(studentOf(second), {
          ...b,
          idempotencyKey: `free-book-${randomUUID()}`,
        }),
      );
      await pause(500);
      held.release();

      await expect(booking).resolves.toMatchObject({ enrollmentId: expect.any(String) });
      expect(await refusal).toBe('free_cap_today');
      expect(
        await database.slotHold.findUniqueOrThrow({
          where: { id: b.holdId },
          select: { enrollmentId: true, releasedAt: true },
        }),
      ).toEqual({ enrollmentId: null, releasedAt: null });
    } finally {
      SETTINGS['free_assessment_daily_cap_ijazah'] = 0;
    }
  });
});

describe('a double tap (count 1)', () => {
  it('with one key: the second answers the first’s enrollment', async () => {
    await freshOffer();
    const on = await teacher();
    const student = await person();
    const { holdId, quoted } = await hold(student, on);
    const idempotencyKey = `free-book-${randomUUID()}`;
    const held = heldRun();

    const first = freeServices(held.run).bookFree(studentOf(student), {
      holdId,
      quoted,
      idempotencyKey,
    });
    await whenRan(held, first);
    const second = freeServices().bookFree(studentOf(student), { holdId, quoted, idempotencyKey });
    await pause(500);
    held.release();

    const [one, two] = await Promise.all([first, second]);
    expect(two).toEqual(one);
    expect(await database.enrollment.count({ where: { studentUserId: student } })).toBe(1);
  });

  it('with two keys: the second waits on the account, then is refused free_used_up', async () => {
    await freshOffer();
    const on = await teacher();
    const student = await person();
    const { holdId, quoted } = await hold(student, on);
    const held = heldRun();

    const first = freeServices(held.run).bookFree(studentOf(student), {
      holdId,
      quoted,
      idempotencyKey: `free-book-${randomUUID()}`,
    });
    await whenRan(held, first);
    const second = causeOf(
      freeServices().bookFree(studentOf(student), {
        holdId,
        quoted,
        idempotencyKey: `free-book-${randomUUID()}`,
      }),
    );
    await pause(500);
    held.release();

    await expect(first).resolves.toMatchObject({ enrollmentId: expect.any(String) });
    expect(await second).toBe('free_used_up');
    expect(await database.enrollment.count({ where: { studentUserId: student } })).toBe(1);
  });
});

describe('a free booking while new bookings are off (002:T250, SRS DEC-165)', () => {
  it('is refused feature_off, the offer still open: nothing written', async () => {
    const offerId = await freshOffer();
    const on = await teacher();
    const student = await person();
    const { holdId, quoted } = await hold(student, on);
    SETTINGS['new_bookings_enabled'] = 0;
    try {
      await expect(
        freeServices().bookFree(studentOf(student), {
          holdId,
          quoted,
          idempotencyKey: `free-book-${randomUUID()}`,
        }),
      ).rejects.toMatchObject({
        code: 'CONFLICT',
        details: [
          { path: 'cause', code: 'feature_off' },
          { path: 'switch', code: 'new_bookings' },
        ],
      });
    } finally {
      SETTINGS['new_bookings_enabled'] = 1;
    }
    expect(await database.enrollment.count({ where: { studentUserId: student } })).toBe(0);
    expect(await database.programme.count({ where: { freeOfferId: offerId } })).toBe(0);
  });
});

describe('a booking against a turn-off (kernel.md’s bookFree and freeOffers rows)', () => {
  it('the turn-off first: the booking waits on the track’s key, then is refused free_off, nothing written', async () => {
    const offerId = await freshOffer();
    const on = await teacher();
    const student = await person();
    const { holdId, quoted } = await hold(student, on);
    const adminId = await admin();
    let ended = () => undefined as void;
    let release = () => undefined as void;
    const endedNow = new Promise<void>((resolve) => {
      ended = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const offersAdmin = createFreeOfferAdmin({
      settings,
      log: quiet,
      idempotency: {
        runOn: async <T>(
          tx: Transaction,
          _request: unknown,
          effect: (on: Transaction) => Promise<T>,
        ) => {
          const outcome = await effect(tx);
          ended();
          await gate;
          return { outcome, replayed: false };
        },
      },
    });

    const turnOff = database.$transaction(
      (tx: Transaction) =>
        offersAdmin.end(tx, adminId, {
          track: 'ijazah_track',
          confirmation: 'إيقاف',
          idempotencyKey: `free-off-${randomUUID()}`,
        }),
      { timeout: 30_000 },
    );
    await endedNow;
    const booking = causeOf(
      freeServices().bookFree(studentOf(student), {
        holdId,
        quoted,
        idempotencyKey: `free-book-${randomUUID()}`,
      }),
    );
    await pause(500);
    release();

    await expect(turnOff).resolves.toMatchObject({ outcome: { offer: { offerId } } });
    expect(await booking).toBe('free_off');
    expect(await database.enrollment.count({ where: { studentUserId: student } })).toBe(0);
    expect(await database.programme.count({ where: { freeOfferId: offerId } })).toBe(0);
  });
});

// 006:T039 (B-MW lane c1; SRS DEC-121; FR-768, FR-770; ADR 0028 D1, D2): a free assessment booked
// on two weekly times converts both holds, writes both times in the order their first sessions
// fall, and generates session 1 on the earliest time after the lead, not on the first time asked.
// The lead's day is today's in Cairo (its first time at least six days on); the other's is three
// days on, whatever the hour. Red first against the old `bookFree`, which generated on the hold's.
describe('a free booking of two weekly times (006:T039)', () => {
  it('converts both holds, writes both times, and generates session 1 on the earliest time', async () => {
    await freshOffer();
    const [today] = await database.$queryRaw<{ dow: number }[]>`
      SELECT extract(dow FROM clock_timestamp() AT TIME ZONE 'Africa/Cairo')::int AS dow`;
    const later = today?.dow ?? 0;
    const earlier = (later + 3) % 7;
    const on = await teacher([later, earlier]);
    const [laterSlot, earlierSlot] = on.slotIds;
    const student = await person();
    const held = await checkout.hold(studentOf(student), {
      packageId: on.packageId,
      slotIds: [laterSlot, earlierSlot],
      idempotencyKey: `free-hold-${randomUUID()}`,
    });
    const { price_piasters, sessionCount, sessionDurationMinutes, track } = held.summary;

    const { enrollmentId } = await freeServices().bookFree(studentOf(student), {
      holdId: held.holdId,
      quoted: { price_piasters, sessionCount, sessionDurationMinutes, track },
      idempotencyKey: `free-book-${randomUUID()}`,
    });

    expect(
      await database.slotHold.findMany({
        where: { groupId: held.holdId },
        orderBy: { slotId: 'asc' },
        select: { slotId: true, enrollmentId: true, releaseReason: true },
      }),
    ).toEqual(
      [laterSlot, earlierSlot]
        .toSorted()
        .map((slotId) => ({ slotId, enrollmentId, releaseReason: 'converted' })),
    );
    expect(
      await database.enrollmentSlot.findMany({
        where: { enrollmentId },
        orderBy: { position: 'asc' },
        select: { slotId: true, dayOfWeek: true, position: true, replacedAt: true },
      }),
    ).toEqual([
      { slotId: earlierSlot, dayOfWeek: earlier, position: 1, replacedAt: null },
      { slotId: laterSlot, dayOfWeek: later, position: 2, replacedAt: null },
    ]);
    expect(
      await database.enrollment.findUniqueOrThrow({
        where: { id: enrollmentId },
        select: { slotId: true },
      }),
    ).toEqual({ slotId: earlierSlot });
    const sessions = await database.$queryRaw<{ sequence_number: number; dow: number }[]>`
      SELECT sequence_number,
             extract(dow FROM scheduled_start_at AT TIME ZONE 'Africa/Cairo')::int AS dow
        FROM sessions WHERE enrollment_id = ${enrollmentId}::uuid`;
    expect(sessions).toEqual([{ sequence_number: 1, dow: earlier }]);
  });
});
