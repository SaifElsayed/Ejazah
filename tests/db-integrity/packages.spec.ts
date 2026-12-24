// T018 — the teacher's packages over the real tables and locks (FR-311, FR-312, FR-314, R-218,
// PR #109's review M3; T005's rules).
//
// The service is the catalog module's, over its real store and booking's real answers to the
// `CatalogUse` port, as `main.ts` binds them. What is probed: a package is written only on one of
// the teacher's `teacher_subjects`, with at most 52 sessions (the owner's decision of 2026-11-02,
// refused by the contract through the surface before anything is written); another teacher's package id answers NOT_FOUND and leaves the
// row exactly as it was; an enrollment freezes the track and the length but not the price, which the
// enrollment's snapshot keeps for itself; and two races, each staged as `account-locks.spec.ts`
// stages its own (A holds, B is seen waiting on a lock in `pg_stat_activity`, A commits):
//
//   - an edit of the length against the package's first enrollment, inserted under the teacher's
//     account lock as T033's hold will insert it (T033's note): the edit locks the same account
//     first, so it reads the enrollment A committed and answers PACKAGE_FROZEN;
//   - a new package against a revocation of the teacher's approval, which takes no lock of its own
//     and moves the application's row before it removes the subjects: the create locks the
//     application's row after the account's, so it reads the subjects A removed and answers
//     SUBJECT_NOT_APPROVED.
//
// 006:T034 (B-FA lane k, rule d; FR-764): every new package is a programme package, so the creates
// here make one, under both creation switches on (their default); the edits of today's shape run on
// an old-style row planted directly, as existing rows are; the creation switches' own cases and races
// are the 006:T034 describe below, which replaces 006:T002's turn-on retirement and its races.
//
// The rows are committed, as in `account-locks.spec.ts`: each probe writes people of its own and
// leaves them as the other probes here leave theirs.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { usdCents } from '../../packages/money/src/index.js';

import { createCatalogUse } from '../../apps/api/src/modules/booking/index.js';
import {
  lockProgrammeSwitch,
  PackagesService,
  packagesRouter,
  packagesStore,
  revokeSubjects,
} from '../../apps/api/src/modules/catalog/index.js';
import {
  createTeacherProfileService,
  lockAccount,
  teacherProfileRouter,
} from '../../apps/api/src/modules/identity/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import type { RateLimiter } from '../../apps/api/src/platform/guards/rate-limit.guard.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { createAppContext } from '../../apps/api/src/surfaces/context.js';
import {
  createAppCallerFactory,
  createAppRouter,
  toErrorShape,
} from '../../apps/api/src/surfaces/procedures.js';
import {
  unusedBookingServices,
  unusedCatalogServices,
  unusedCertificationServices,
  unusedModerationServices,
  unusedChatServices,
  unusedCheckoutServices,
  unusedDiscoveryServices,
  unusedIdentityServices,
  unusedSessionsServices,
  unusedTeacherProfileServices,
  unusedVerificationServices,
} from '../../apps/api/src/surfaces/services.fixtures.js';
import {
  connectAsApplication,
  type Db,
  insertRow,
  makeCredential,
  makeSubject,
  makeUser,
} from './harness';
import { PRICING_STAND_IN } from './pricing.fixtures.js';

let db: Db;
let watcher: Db;
let database: Database;
let idempotency: IdempotencyService<Transaction>;

/** Booking's port as `main.ts` binds it (T026), the release buffer at its default of 0 weeks. */
const use = createCatalogUse({ settings: { read: async (_key, schema) => schema.parse(0) } });

/**
 * 006:T034 (rule d; FR-764): both creation switches, on as seeded unless a case turns one off, and
 * both assessment fees set (an active programme package needs its track's); any other setting is
 * refused, as before.
 */
const SWITCHES: Record<string, number> = {
  programme_enabled: 1,
  recitation_programme_enabled: 1,
  assessment_price_egypt_usd_cents: 1_000,
  assessment_price_usd_cents: 1_000,
  recitation_assessment_price_egypt_usd_cents: 600,
  recitation_assessment_price_usd_cents: 600,
};
const creationSettings: SettingsReader = {
  read: async (key, schema) =>
    Object.hasOwn(SWITCHES, key)
      ? schema.parse(SWITCHES[key])
      : Promise.reject(new Error('no setting in this probe')),
};

/** 006:T034 (rule d): a programme package's three prices, as the contract carries them. */
const PRICES_PLAIN = { m30_usd_cents: 400, m45_usd_cents: 560, m60_usd_cents: 700 };

/**
 * 003:T135 (SRS DEC-131): the launch subject every new package is written on, the seeded «القرآن
 * الكريم» (`prisma/seed.ts`; catalog's `LAUNCH_SUBJECT_ID`).
 */
const LAUNCH_SUBJECT = '01a1231c-0000-7000-8000-000000000101';

/** 003:T135: each teacher's approved ijazah, planted by `approvedTeacher`. */
const ijazahs = new Map<string, string>();

/** 003:T135: the teacher's approved ijazah, which an ijazah-track package names. */
function ijazahOf(teacherId: string): string {
  const credentialId = ijazahs.get(teacherId);
  if (credentialId === undefined) throw new Error(`no ijazah planted for ${teacherId}`);
  return credentialId;
}

beforeAll(async () => {
  [db, watcher] = await Promise.all([connectAsApplication(), connectAsApplication()]);
  // 003:T135: the launch subject, as the seed plants it; already there on a seeded database.
  await db.query(
    `INSERT INTO subjects (id, name_ar, name_en, is_active, created_at, updated_at)
     VALUES ($1, 'القرآن الكريم', 'Qur''an', true, now(), now()) ON CONFLICT (id) DO NOTHING`,
    [LAUNCH_SUBJECT],
  );
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  idempotency = new IdempotencyService({
    store: new IdempotencyRepository(database),
    settings: { read: async (_key, schema) => schema.parse(24) },
  });
});

afterAll(async () => {
  await Promise.all([db?.end(), watcher?.end()]);
  await closeDatabase(database);
});

/** The service as `main.ts` builds it, each call in its own transaction. */
function service(): PackagesService {
  return new PackagesService({
    ...PRICING_STAND_IN,
    transactions: { run: (work) => database.$transaction(work) },
    store: packagesStore,
    use,
    idempotency,
    // 003:T113 (rule d): the probes never ask the average; 006:T034 (rule d): the creation switches.
    settings: creationSettings,
  });
}

/** The service run on `tx`, keyed by nothing: for a race's B, whose backend the watcher names. */
function serviceOn(tx: Transaction): PackagesService {
  return new PackagesService({
    ...PRICING_STAND_IN,
    transactions: { run: (work) => work(tx) },
    store: packagesStore,
    use,
    idempotency: { run: (_request, effect) => effect(tx) },
    settings: creationSettings,
  });
}

const callerFor = createAppCallerFactory(
  createAppRouter({ teacher: createAppRouter({ packages: packagesRouter }) }),
);

/** The namespace as an approved teacher's session calls it, over the real service. */
function surfaceCaller(teacherId: string) {
  const catalog = new Proxy(unusedCatalogServices, {
    get: (target, name) => (name === 'packages' ? service() : Reflect.get(target, name)),
  });
  return callerFor(
    createAppContext({
      session: {
        userId: teacherId,
        sessionId: '0199d0a0-0000-7000-8000-0000000000f9',
        gender: 'female',
        preferredLanguage: 'ar',
        role: 'teacher',
        accountStatus: 'active',
        teacher: {
          verificationStatus: 'approved',
          payoutVerified: false,
          applicationStatus: 'approved',
        },
      },
      log: createLogger({ level: 'info', destination: { write: () => undefined } }),
      rateLimiter: { check: async () => undefined } as unknown as RateLimiter,
      clientAddress: '203.0.113.9',
      services: {
        settings: { read: async () => Promise.reject(new Error('no setting in this probe')) },
        publicConfig: { supportEmail: 'support@ijazah.invalid' },
        subjects: { listActive: async () => [] },
        identity: unusedIdentityServices,
        verification: unusedVerificationServices,
        teacherProfile: unusedTeacherProfileServices,
        discovery: unusedDiscoveryServices,
        booking: unusedBookingServices,
        checkout: unusedCheckoutServices,
        sessions: unusedSessionsServices,
        chat: unusedChatServices,
        certification: unusedCertificationServices,
        moderation: unusedModerationServices,
        catalog,
      },
    }),
  );
}

const publishedCallerFor = createAppCallerFactory(
  createAppRouter({
    teacher: createAppRouter({ profile: teacherProfileRouter, packages: packagesRouter }),
  }),
);

/**
 * `teacher.profile` and `teacher.packages` over their real services, called with the session an
 * active, approved teacher with a verified payout account had when it was read: a suspension that
 * commits after the session was read reaches the services, not the caller kind.
 */
function publishedCaller(teacherId: string, gender: 'male' | 'female') {
  return publishedCallerFor(
    createAppContext({
      session: {
        userId: teacherId,
        sessionId: '0199d0a0-0000-7000-8000-0000000000fa',
        gender,
        preferredLanguage: 'ar',
        role: 'teacher',
        accountStatus: 'active',
        teacher: {
          verificationStatus: 'approved',
          payoutVerified: true,
          applicationStatus: 'approved',
        },
      },
      log: createLogger({ level: 'info', destination: { write: () => undefined } }),
      rateLimiter: { check: async () => undefined } as unknown as RateLimiter,
      clientAddress: '203.0.113.9',
      services: {
        settings: { read: async () => Promise.reject(new Error('no setting in this probe')) },
        publicConfig: { supportEmail: 'support@ijazah.invalid' },
        subjects: { listActive: async () => [] },
        identity: unusedIdentityServices,
        verification: unusedVerificationServices,
        teacherProfile: createTeacherProfileService({
          database,
          settings: { read: async () => Promise.reject(new Error('no photo in this probe')) },
          storage: { temporaryLink: async () => Promise.reject(new Error('no photo')) },
          // 002:T209: «مساراتك» is not this probe's; the publication is.
          tracksOf: async () => [],
        }),
        catalog: new Proxy(unusedCatalogServices, {
          get: (target, name) => (name === 'packages' ? service() : Reflect.get(target, name)),
        }),
        discovery: unusedDiscoveryServices,
        booking: unusedBookingServices,
        checkout: unusedCheckoutServices,
        sessions: unusedSessionsServices,
        chat: unusedChatServices,
        certification: unusedCertificationServices,
        moderation: unusedModerationServices,
      },
    }),
  );
}

/**
 * A committed approved teacher holding `subjectId` by an approved credential's grant; `values` adds
 * columns of the account and of the profile. 003:T135 (rule d): the teacher holds the launch subject
 * too (unless `launch` is false) and one approved ijazah (`ijazahOf`).
 */
async function approvedTeacher(
  subjectId: string,
  gender: 'male' | 'female',
  values: {
    readonly user?: Readonly<Record<string, unknown>>;
    readonly profile?: Readonly<Record<string, unknown>>;
    readonly launch?: false;
  } = {},
): Promise<string> {
  const userId = await makeUser(db, { gender, ...values.user });
  const documentId = await insertRow(db, 'verification_documents', {
    user_id: userId,
    document_type: 'national_id',
    storage_key_encrypted: Buffer.from('probe'),
  });
  await insertRow(db, 'teacher_profiles', {
    user_id: userId,
    bio: '',
    qualification_summary: 'إجازة في حفص',
    verification_status: 'approved',
    application_status: 'approved',
    application_submitted_at: '2026-10-18T09:00:00Z',
    identity_document_id: documentId,
    identity_document_type: 'national_id',
    ...values.profile,
  });
  await insertRow(db, 'teacher_subjects', { teacher_user_id: userId, subject_id: subjectId });
  if (values.launch !== false && subjectId !== LAUNCH_SUBJECT) {
    await insertRow(db, 'teacher_subjects', {
      teacher_user_id: userId,
      subject_id: LAUNCH_SUBJECT,
    });
  }
  ijazahs.set(
    userId,
    await makeCredential(db, { teacherId: userId, subjectId: LAUNCH_SUBJECT, status: 'approved' }),
  );
  return userId;
}

let sequence = 0;
/** A fresh idempotency key. */
function key(): string {
  sequence += 1;
  return `probe-packages-${String(Date.now())}-${String(sequence)}`;
}

/** Today's shape, refused on `prices` since 006:T034 (rule d). */
function creation(subjectId: string) {
  return {
    subjectId,
    track: 'recitation' as const,
    sessionCount: 4,
    sessionDurationMinutes: 60 as const,
    price_piasters: 100_000,
    isActive: true,
    idempotencyKey: key(),
  };
}

/** 006:T034 (rule d; FR-764): a programme package's create, the one shape a create takes. */
function programmeCreation(subjectId: string, track: 'recitation' | 'ijazah_track' = 'recitation') {
  return { subjectId, track, usdPrices: PRICES_PLAIN, isActive: true, idempotencyKey: key() };
}

/** 006:T034 (rule d): a committed old-style package of today's shape, as an existing row is. */
function oldStyle(teacherId: string, subjectId: string): Promise<string> {
  return insertRow(db, 'packages', {
    teacher_user_id: teacherId,
    subject_id: subjectId,
    track: 'recitation',
    is_active: true,
    session_count: 4,
    session_duration_minutes: 60,
    price_piasters: 100_000,
  });
}

/** The package's row as stored, every column. */
async function rowOf(packageId: string): Promise<Record<string, unknown> | undefined> {
  const { rows } = await db.query<Record<string, unknown>>('SELECT * FROM packages WHERE id = $1', [
    packageId,
  ]);
  return rows[0];
}

async function packagesOfTeacher(teacherId: string): Promise<number> {
  const { rows } = await db.query<{ count: string }>(
    'SELECT count(*)::text AS count FROM packages WHERE teacher_user_id = $1',
    [teacherId],
  );
  return Number(rows[0]?.count ?? '0');
}

/** A committed weekly slot of the teacher. */
function slotOf(teacherId: string): Promise<string> {
  return insertRow(db, 'availability_slots', {
    teacher_user_id: teacherId,
    day_of_week: 0,
    start_time_local: '09:00:00',
    duration_minutes: 60,
    timezone: 'Africa/Cairo',
    is_active: true,
  });
}

/** The columns of one enrollment on the package by a fresh student, in `status`. */
async function enrollmentData(
  on: { teacherId: string; subjectId: string; packageId: string; slotId: string },
  status: 'pending_payment' | 'confirmed',
) {
  const studentId = await makeUser(db);
  return {
    studentUserId: studentId,
    teacherUserId: on.teacherId,
    packageId: on.packageId,
    slotId: on.slotId,
    snapshotPricePiasters: 100_000n,
    snapshotSessionCount: 4,
    snapshotDurationMinutes: 60,
    snapshotSubjectId: on.subjectId,
    snapshotSlotTimezone: 'Africa/Cairo',
    status,
    ...(status === 'confirmed' ? { confirmedAt: new Date('2026-10-04T07:01:00Z') } : {}),
    purchasedAt: new Date('2026-10-04T07:00:00Z'),
    quotedFirstSessionLocalDate: new Date('2026-10-11T00:00:00Z'),
  };
}

async function codeOf(call: Promise<unknown>): Promise<string> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError)) throw thrown;
  return thrown.code;
}

/** Resolves once backend `pid` waits on a lock; fails after about two seconds. */
async function seenWaiting(pid: number): Promise<void> {
  for (let look = 0; look < 100; look += 1) {
    const { rows } = await watcher.query<{ waiting: boolean }>(
      `SELECT wait_event_type = 'Lock' AS waiting FROM pg_stat_activity WHERE pid = $1`,
      [pid],
    );
    if (rows[0]?.waiting === true) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`backend ${String(pid)} never waited on a lock`);
}

const OPTIONS = { maxWait: 5_000, timeout: 15_000 };

/**
 * A runs `first` and stays open; B runs `second` and is seen waiting; A commits. Answers how B
 * ended: its value, or what it threw.
 */
async function race<T>(
  first: (tx: Transaction) => Promise<unknown>,
  second: (tx: Transaction) => Promise<T>,
  // 006:T034 (rule d): what A does last, after B is seen waiting and before A commits.
  atCommit: () => void = () => undefined,
): Promise<{ readonly value: T } | { readonly thrown: unknown }> {
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let ran = (): void => undefined;
  const firstRan = new Promise<void>((resolve) => {
    ran = resolve;
  });
  const a = database.$transaction(async (tx) => {
    await first(tx);
    ran();
    await released;
    atCommit();
  }, OPTIONS);
  await Promise.race([firstRan, a]);
  let pidOfB = (_pid: number): void => undefined;
  const bStarted = new Promise<number>((resolve) => {
    pidOfB = resolve;
  });
  const b = database
    .$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      pidOfB(row?.pid ?? 0);
      return second(tx);
    }, OPTIONS)
    .then(
      (value) => ({ value }),
      (thrown: unknown) => ({ thrown }),
    );
  try {
    await seenWaiting(await bStarted);
  } finally {
    release();
    await a;
  }
  return b;
}

function refusalOf(outcome: { readonly value: unknown } | { readonly thrown: unknown }): string {
  if (!('thrown' in outcome)) return 'no refusal';
  return outcome.thrown instanceof DomainError ? outcome.thrown.code : String(outcome.thrown);
}

describe('create and list (T018, FR-311)', () => {
  // 006:T034 (rule d; FR-764): a programme package, its three prices.
  // 003:T135 (rule d; DEC-131): on the launch subject, whatever subject the client names.
  it('writes a package on the launch subject, keyed, and lists it with its prices', async () => {
    const subjectId = await makeSubject(db);
    const teacherId = await approvedTeacher(subjectId, 'female');
    const input = programmeCreation(subjectId);
    const created = await service().create(teacherId, input);
    // A retry with the same key answers the first outcome and writes no second row.
    await expect(service().create(teacherId, input)).resolves.toEqual(created);
    expect(await packagesOfTeacher(teacherId)).toBe(1);
    expect(await rowOf(created.id)).toMatchObject({
      teacher_user_id: teacherId,
      subject_id: LAUNCH_SUBJECT,
      credential_id: null,
      track: 'recitation',
      is_programme: true,
      price_30_usd_cents: '400',
      is_active: true,
    });
    await expect(service().list(teacherId, 'female' as RequesterGender)).resolves.toEqual({
      published: false,
      // 006:T058 (rule d): the country unknown, so the equivalents and the own rate are the pound's.
      packages: [
        {
          ...created,
          activeEnrollmentCount: 0,
          frozen: false,
          equivalents: {
            m30: { amount_minor: 20_000, currency: 'EGP' },
            m45: { amount_minor: 28_000, currency: 'EGP' },
            m60: { amount_minor: 35_000, currency: 'EGP' },
          },
        },
      ],
      pricing: {
        egp_rate_e8: 5_000_000_000,
        own: { currency: 'EGP', rate_e8: 5_000_000_000 },
        sharedDiscounts: [],
      },
    });
  });

  it('refuses a create of 53 sessions through the surface VALIDATION_FAILED and writes nothing (the owner’s decision of 2026-11-02)', async () => {
    const subjectId = await makeSubject(db);
    const teacherId = await approvedTeacher(subjectId, 'female');
    const caller = surfaceCaller(teacherId);
    const thrown: unknown = await caller.teacher.packages
      .create({ ...creation(subjectId), sessionCount: 53 })
      .catch((error: unknown) => error);
    expect(toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body.code).toBe(
      'VALIDATION_FAILED',
    );
    expect(await packagesOfTeacher(teacherId)).toBe(0);
    // 006:T034 (rule d; FR-764): today's shape is refused whatever its count; a programme package is
    // written.
    const fiftyTwo: unknown = await caller.teacher.packages
      .create({ ...creation(subjectId), sessionCount: 52 })
      .catch((error: unknown) => error);
    expect(toErrorShape(fiftyTwo as Parameters<typeof toErrorShape>[0]).body.code).toBe(
      'VALIDATION_FAILED',
    );
    await expect(
      caller.teacher.packages.create(programmeCreation(subjectId)),
    ).resolves.toMatchObject({ isProgramme: true });
    expect(await packagesOfTeacher(teacherId)).toBe(1);
  });

  // 003:T135 (rule d; DEC-131): the subject held is the launch subject, whatever the client names.
  it('refuses a teacher who does not hold the launch subject SUBJECT_NOT_APPROVED and writes nothing', async () => {
    const held = await makeSubject(db);
    const teacherId = await approvedTeacher(held, 'male', { launch: false });
    expect(await codeOf(service().create(teacherId, programmeCreation(held)))).toBe(
      'SUBJECT_NOT_APPROVED',
    );
    expect(await packagesOfTeacher(teacherId)).toBe(0);
  });
});

// 003:T135 of specs/003-booking/tasks.md (ERD §4 `packages.credential_id`, row 106; Q5 (a), F2):
// an ijazah-track package names one of the teacher's approved ijazahs, read by the insert under the
// teacher's account lock; another teacher's ijazah, or the teacher's own not approved, is refused
// `CONFLICT` `ijazah_not_approved` with nothing written.
describe('the ijazah an ijazah-track package names (003:T135)', () => {
  const ijazahCreation = (credentialId: string) => ({
    ...programmeCreation(LAUNCH_SUBJECT, 'ijazah_track'),
    credentialId,
  });

  it('writes the teacher’s approved ijazah on the package and answers it', async () => {
    const teacherId = await approvedTeacher(LAUNCH_SUBJECT, 'female');
    const created = await service().create(teacherId, ijazahCreation(ijazahOf(teacherId)));
    expect(created.ijazah).toEqual({ credentialId: ijazahOf(teacherId) });
    expect(await rowOf(created.id)).toMatchObject({
      credential_id: ijazahOf(teacherId),
      track: 'ijazah_track',
    });
  });

  it('refuses another teacher’s approved ijazah CONFLICT ijazah_not_approved, nothing written', async () => {
    const teacherId = await approvedTeacher(LAUNCH_SUBJECT, 'male');
    const other = await approvedTeacher(LAUNCH_SUBJECT, 'male');
    const thrown = await service()
      .create(teacherId, ijazahCreation(ijazahOf(other)))
      .catch((error: unknown) => error);
    expect(thrown).toBeInstanceOf(DomainError);
    expect((thrown as DomainError).code).toBe('CONFLICT');
    expect((thrown as DomainError).details).toEqual([
      { path: 'credentialId', code: 'ijazah_not_approved' },
    ]);
    expect(await packagesOfTeacher(teacherId)).toBe(0);
  });

  it('refuses the teacher’s own ijazah not approved CONFLICT ijazah_not_approved, nothing written', async () => {
    const teacherId = await approvedTeacher(LAUNCH_SUBJECT, 'female');
    const pending = await makeCredential(db, { teacherId, subjectId: LAUNCH_SUBJECT });
    const thrown = await service()
      .create(teacherId, ijazahCreation(pending))
      .catch((error: unknown) => error);
    expect((thrown as DomainError).details).toEqual([
      { path: 'credentialId', code: 'ijazah_not_approved' },
    ]);
    expect(await packagesOfTeacher(teacherId)).toBe(0);
  });
});

describe('published, the visibility predicate’s answer (the owner’s decision of 2026-11-02)', () => {
  const VERIFIED = {
    payout_configured_at: '2026-10-20T09:00:00Z',
    payout_verified_at: '2026-10-21T09:00:00Z',
  };

  it('an active, approved teacher with a verified payout account is published in the profile and in the packages', async () => {
    for (const gender of ['female', 'male'] as const) {
      const subjectId = await makeSubject(db);
      const teacherId = await approvedTeacher(subjectId, gender, { profile: VERIFIED });
      const caller = publishedCaller(teacherId, gender);
      await expect(caller.teacher.profile.get()).resolves.toMatchObject({ published: true });
      await expect(caller.teacher.packages.list()).resolves.toMatchObject({ published: true });
    }
  });

  it('a suspended teacher is published in neither, though the payout account is verified', async () => {
    for (const gender of ['female', 'male'] as const) {
      const subjectId = await makeSubject(db);
      const teacherId = await approvedTeacher(subjectId, gender, {
        user: { account_status: 'suspended' },
        profile: VERIFIED,
      });
      const caller = publishedCaller(teacherId, gender);
      await expect(caller.teacher.profile.get()).resolves.toMatchObject({ published: false });
      await expect(caller.teacher.packages.list()).resolves.toMatchObject({ published: false });
    }
  });
});

describe('update (T018, FR-312, FR-314, M3)', () => {
  it('answers another teacher’s package id NOT_FOUND and leaves the row exactly as it was', async () => {
    const subjectId = await makeSubject(db);
    const owner = await approvedTeacher(subjectId, 'female');
    const intruder = await approvedTeacher(subjectId, 'female');
    const id = await oldStyle(owner, subjectId);
    const before = await rowOf(id);
    for (const change of [
      { price_piasters: 1 },
      { isActive: false },
      { track: 'ijazah_track' as const, sessionDurationMinutes: 30 as const, sessionCount: 9 },
    ]) {
      expect(await codeOf(service().update(intruder, { packageId: id, ...change }))).toBe(
        'NOT_FOUND',
      );
    }
    expect(await rowOf(id)).toEqual(before);
  });

  it('freezes the track and the length once enrolled; the price, the count and the state still change, and the enrollment keeps its snapshot', async () => {
    const subjectId = await makeSubject(db);
    const teacherId = await approvedTeacher(subjectId, 'male');
    const packageId = await oldStyle(teacherId, subjectId);
    const on = { teacherId, subjectId, packageId, slotId: await slotOf(teacherId) };
    const enrolled = await database.enrollment.create({
      data: await enrollmentData(on, 'pending_payment'),
      select: { id: true },
    });
    await database.enrollment.create({ data: await enrollmentData(on, 'confirmed') });

    expect(
      await codeOf(service().update(teacherId, { packageId, sessionDurationMinutes: 30 })),
    ).toBe('PACKAGE_FROZEN');
    // 003:T135 (rule d; the owner's Q-A4 (a), 2026-12-14): a recitation package never moves onto the
    // ijazah track, enrolled or not, so the turn is refused before the freeze is read.
    expect(await codeOf(service().update(teacherId, { packageId, track: 'ijazah_track' }))).toBe(
      'VALIDATION_FAILED',
    );
    await expect(
      service().update(teacherId, {
        packageId,
        price_piasters: 140_000,
        sessionCount: 7,
        isActive: false,
      }),
    ).resolves.toMatchObject({
      price_piasters: 140_000,
      perSession_piasters: 20_000,
      sessionCount: 7,
      isActive: false,
      track: 'recitation',
      sessionDurationMinutes: 60,
      activeEnrollmentCount: 1,
      frozen: true,
    });
    const { rows } = await db.query<{ snapshot_price_piasters: string }>(
      'SELECT snapshot_price_piasters FROM enrollments WHERE id = $1',
      [enrolled.id],
    );
    expect(rows[0]?.snapshot_price_piasters).toBe('100000');
  });
});

describe('the locks (T005’s rules)', () => {
  it('an edit of the length waits for the first enrollment inserted under the teacher’s account lock, then answers PACKAGE_FROZEN', async () => {
    const subjectId = await makeSubject(db);
    const teacherId = await approvedTeacher(subjectId, 'female');
    const packageId = await oldStyle(teacherId, subjectId);
    const on = { teacherId, subjectId, packageId, slotId: await slotOf(teacherId) };
    const data = await enrollmentData(on, 'pending_payment');
    const before = await rowOf(packageId);

    const outcome = await race(
      async (tx) => {
        await lockAccount(tx, teacherId);
        await tx.enrollment.create({ data });
      },
      (tx) => serviceOn(tx).update(teacherId, { packageId, sessionDurationMinutes: 30 }),
    );

    expect(refusalOf(outcome)).toBe('PACKAGE_FROZEN');
    expect(await rowOf(packageId)).toEqual(before);
  });

  it('a new package waits for a revocation moving the application, then answers SUBJECT_NOT_APPROVED', async () => {
    const subjectId = await makeSubject(db);
    const teacherId = await approvedTeacher(subjectId, 'male');

    const outcome = await race(
      async (tx) => {
        await tx.teacherProfile.updateMany({
          where: { userId: teacherId, verificationStatus: 'approved' },
          data: { verificationStatus: 'revoked', applicationStatus: 'rejected' },
        });
        await revokeSubjects(tx, teacherId);
      },
      (tx) => serviceOn(tx).create(teacherId, programmeCreation(subjectId)),
    );

    expect(refusalOf(outcome)).toBe('SUBJECT_NOT_APPROVED');
    expect(await packagesOfTeacher(teacherId)).toBe(0);
  });
});

// 006:T034 of specs/006-programme (B-FA lane k; FR-764; SRS DEC-94's second note; the owner's «ايوة
// صح» and «لا مينفعش يفتحها», 2026-12-01; kernel.md's 006:T004 row): the two switches mean «creating
// new packages in the track», over the real tables and locks. 006:T002's turn-on retirement and its
// races are removed with it (a turn-on deactivates nothing). Off:
//   - a create in the track is refused `package_creation_off`, nothing written; the other track
//     creates as before;
//   - a reactivation of the teacher's own inactive package is refused the same, nothing written; on,
//     it is reactivated;
//   - an active package stays listed and active.
// THE RACES, staged as above (A holds, B is seen waiting on a lock, A commits). A is a switch-off as
// `settings.update` makes it: the track's advisory key taken, then the value written (here the
// settings stand-in turned to 0), then the commit. B, a create or a reactivation, takes the key
// before the account and reads the switch after it, so it waits on A and then reads the switch off:
// refused, nothing written. Red under M-k5 (the create's read moved before the key) and M-k6 (the
// reactivation's read moved before the keys).
describe('the creation switches (006:T034, FR-764)', () => {
  const programmeCreation = (subjectId: string, track: 'recitation' | 'ijazah_track') => ({
    subjectId,
    track,
    usdPrices: PRICES_PLAIN,
    isActive: true,
    idempotencyKey: key(),
  });

  /** A committed inactive programme package of the teacher in `track`. */
  const inactiveProgramme = (
    teacherId: string,
    subjectId: string,
    track: 'recitation' | 'ijazah_track',
  ) =>
    insertRow(db, 'packages', {
      teacher_user_id: teacherId,
      subject_id: subjectId,
      track,
      is_programme: true,
      price_30_usd_cents: 400,
      price_45_usd_cents: 560,
      price_60_usd_cents: 700,
      is_active: false,
    });

  const switchedOff = async <T>(key: string, work: () => Promise<T>): Promise<T> => {
    SWITCHES[key] = 0;
    try {
      return await work();
    } finally {
      SWITCHES[key] = 1;
    }
  };

  it('off: a create in the track is refused package_creation_off, nothing written; the other track creates', async () => {
    const subjectId = await makeSubject(db);
    const teacherId = await approvedTeacher(subjectId, 'female');
    await switchedOff('recitation_programme_enabled', async () => {
      const thrown: unknown = await service()
        .create(teacherId, programmeCreation(subjectId, 'recitation'))
        .catch((error: unknown) => error);
      expect((thrown as DomainError).details).toEqual([
        { path: 'track', code: 'package_creation_off' },
      ]);
      expect(await packagesOfTeacher(teacherId)).toBe(0);
      await expect(
        service().create(teacherId, {
          ...programmeCreation(subjectId, 'ijazah_track'),
          credentialId: ijazahOf(teacherId),
        }),
      ).resolves.toMatchObject({ track: 'ijazah_track', isProgramme: true });
    });
    expect(await packagesOfTeacher(teacherId)).toBe(1);
  });

  it('on: a create is a programme package; the old shape is refused in either state', async () => {
    const subjectId = await makeSubject(db);
    const teacherId = await approvedTeacher(subjectId, 'male');
    const created = await service().create(teacherId, programmeCreation(subjectId, 'recitation'));
    expect(await rowOf(created.id)).toMatchObject({ is_programme: true, track: 'recitation' });
    for (const value of [1, 0] as const) {
      SWITCHES['recitation_programme_enabled'] = value;
      try {
        expect(await codeOf(service().create(teacherId, creation(subjectId)))).toBe(
          'VALIDATION_FAILED',
        );
      } finally {
        SWITCHES['recitation_programme_enabled'] = 1;
      }
    }
    expect(await packagesOfTeacher(teacherId)).toBe(1);
  });

  it('off: a reactivation is refused package_creation_off, nothing written; on, it is reactivated', async () => {
    const subjectId = await makeSubject(db);
    const teacherId = await approvedTeacher(subjectId, 'female');
    const packageId = await inactiveProgramme(teacherId, subjectId, 'recitation');
    const before = await rowOf(packageId);
    await switchedOff('recitation_programme_enabled', async () => {
      const thrown: unknown = await service()
        .update(teacherId, { packageId, isActive: true })
        .catch((error: unknown) => error);
      expect((thrown as DomainError).details).toEqual([
        { path: 'isActive', code: 'package_creation_off' },
      ]);
    });
    expect(await rowOf(packageId)).toEqual(before);
    await expect(service().update(teacherId, { packageId, isActive: true })).resolves.toMatchObject(
      { isActive: true },
    );
  });

  it('off: an active package stays listed and active', async () => {
    const subjectId = await makeSubject(db);
    const teacherId = await approvedTeacher(subjectId, 'male');
    const created = await service().create(teacherId, {
      ...programmeCreation(subjectId, 'ijazah_track'),
      credentialId: ijazahOf(teacherId),
    });
    await switchedOff('programme_enabled', async () => {
      await expect(service().list(teacherId, 'male' as RequesterGender)).resolves.toMatchObject({
        packages: [{ id: created.id, isActive: true }],
      });
    });
  });

  it('THE RACE: a create against a switch-off waits on the key, then answers package_creation_off', async () => {
    const subjectId = await makeSubject(db);
    const teacherId = await approvedTeacher(subjectId, 'female');
    try {
      const outcome = await race(
        async (tx) => {
          await lockProgrammeSwitch(tx, 'recitation');
        },
        (tx) => serviceOn(tx).create(teacherId, programmeCreation(subjectId, 'recitation')),
        // The switch-off's value, written under the key and committed with it.
        () => {
          SWITCHES['recitation_programme_enabled'] = 0;
        },
      );
      expect(refusalOf(outcome)).toBe('CONFLICT');
      expect((outcome as { thrown: DomainError }).thrown.details).toEqual([
        { path: 'track', code: 'package_creation_off' },
      ]);
    } finally {
      SWITCHES['recitation_programme_enabled'] = 1;
    }
    expect(await packagesOfTeacher(teacherId)).toBe(0);
  });

  it('THE RACE: a reactivation against a switch-off waits on the key, then answers package_creation_off', async () => {
    const subjectId = await makeSubject(db);
    const teacherId = await approvedTeacher(subjectId, 'male');
    const packageId = await inactiveProgramme(teacherId, subjectId, 'ijazah_track');
    const before = await rowOf(packageId);
    try {
      const outcome = await race(
        async (tx) => {
          await lockProgrammeSwitch(tx, 'ijazah_track');
        },
        (tx) => serviceOn(tx).update(teacherId, { packageId, isActive: true }),
        // The switch-off's value, written under the key and committed with it.
        () => {
          SWITCHES['programme_enabled'] = 0;
        },
      );
      expect(refusalOf(outcome)).toBe('CONFLICT');
      expect((outcome as { thrown: DomainError }).thrown.details).toEqual([
        { path: 'isActive', code: 'package_creation_off' },
      ]);
    } finally {
      SWITCHES['programme_enabled'] = 1;
    }
    expect(await rowOf(packageId)).toEqual(before);
  });
});

describe('a programme package’s row against rule 73 (006:T004)', () => {
  const PRICES = {
    m30_usd_cents: usdCents(400),
    m45_usd_cents: usdCents(560),
    m60_usd_cents: usdCents(700),
  };
  const PROGRAMME_COLUMNS = {
    is_programme: true,
    track: 'ijazah_track',
    session_count: null,
    session_duration_minutes: null,
    price_piasters: null,
  };

  it('inserts a programme package with its three prices and the old three NULL', async () => {
    const subjectId = await makeSubject(db);
    const teacherId = await approvedTeacher(subjectId, 'female');
    const written = await database.$transaction(
      (tx) =>
        packagesStore.insert(tx, {
          teacherUserId: teacherId,
          subjectId,
          // 003:T135 (R3, 20261214110000_package_credential): no ijazah named by this probe.
          credentialId: null,
          track: 'ijazah_track',
          isProgramme: true,
          usdPrices: PRICES,
          isActive: true,
        }),
      OPTIONS,
    );
    // 003:T135: null only when the package names an ijazah the teacher does not hold; none here.
    if (written === null) throw new Error('the programme package was not written');
    expect(written).toMatchObject({ isProgramme: true, usdPrices: PRICES, isActive: true });
    expect(await rowOf(written.id)).toMatchObject({
      ...PROGRAMME_COLUMNS,
      price_30_usd_cents: '400',
      price_45_usd_cents: '560',
      price_60_usd_cents: '700',
    });
  });

  it('turns a recitation package into a programme one, then changes its prices', async () => {
    const subjectId = await makeSubject(db);
    const teacherId = await approvedTeacher(subjectId, 'male');
    const packageId = await insertRow(db, 'packages', {
      teacher_user_id: teacherId,
      subject_id: subjectId,
      track: 'recitation',
      is_active: true,
      session_count: 8,
      session_duration_minutes: 60,
      price_piasters: 240_000,
    });
    await database.$transaction(
      (tx) =>
        packagesStore.change(tx, teacherId, packageId, {
          track: 'ijazah_track',
          isProgramme: true,
          usdPrices: PRICES,
        }),
      OPTIONS,
    );
    expect(await rowOf(packageId)).toMatchObject({
      ...PROGRAMME_COLUMNS,
      price_30_usd_cents: '400',
      price_45_usd_cents: '560',
      price_60_usd_cents: '700',
    });
    await database.$transaction(
      (tx) =>
        packagesStore.change(tx, teacherId, packageId, {
          usdPrices: { ...PRICES, m45_usd_cents: usdCents(600) },
        }),
      OPTIONS,
    );
    expect(await rowOf(packageId)).toMatchObject({
      ...PROGRAMME_COLUMNS,
      price_45_usd_cents: '600',
    });
  });
});
