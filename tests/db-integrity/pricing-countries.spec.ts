// 006:T056 (SRS DEC-147; FR-805, FR-806, FR-808; ADR 0031 D3, D9): the pricing country over the real
// tables, as the application role: who decides it, why nothing can be paid, the refusal on the paid and
// the free assessment and on a package booked again, how a renewal is told apart, and the
// administrators' acts.
//
// Every case but the race runs in a transaction rolled back at its end: the country rows are shared,
// and one turned off would decide other suites' runs. The race commits a user with two countries, the
// last lifted (an override is never deleted).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createBookAgainServices,
  createFreeAssessmentServices,
} from '../../apps/api/src/modules/booking/index.js';
import { checkoutStepsOver } from '../../apps/api/src/modules/payments/index.js';
import {
  type CountryClaim,
  createPricingCountries,
  createPricingCountriesAdmin,
  payableCountriesOver,
} from '../../apps/api/src/modules/pricing/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { isIdempotentProcedure } from '../../packages/contracts/src/index.js';
import { type Currency, piasters, rateOfText } from '../../packages/money/src/index.js';

const REASON = 'probe reason';
const CAIRO = 'Africa/Cairo';
const NOW = new Date('2026-12-15T09:00:00Z');
const LATER = new Date('2026-12-16T09:00:00Z');

let database: Database;
let adminId: string;

beforeAll(async () => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  ({ id: adminId } = await database.adminUser.create({
    data: {
      email: `probe-admin-${randomUUID()}@example.invalid`,
      passwordHash: 'probe-hash',
      mfaSecretEncrypted: Buffer.from('probe'),
      displayName: 'Probe administrator',
      isActive: true,
    },
    select: { id: true },
  }));
});

afterAll(async () => {
  await closeDatabase(database);
});

interface Given {
  readonly mode?: 'test' | 'live';
  /** The currencies with a rate in force, and those the gateway charges. */
  readonly rated?: readonly Currency[];
  readonly charged?: readonly Currency[];
}
const THREE: readonly Currency[] = ['EGP', 'SAR', 'KWD'];

const act = () => ({ reason: REASON, idempotencyKey: randomUUID() });
const play = (code: string): CountryClaim => ({ code, source: 'play' });

function worldOn(tx: Transaction, { mode = 'live', rated = THREE, charged = THREE }: Given = {}) {
  const gateway = {
    canCharge: (currency: string) => (charged as readonly string[]).includes(currency),
  };
  const rates = {
    ratesInForce: async (_tx: Transaction, asked: readonly Currency[]) =>
      new Map(
        asked
          .filter((currency) => rated.includes(currency))
          .map((currency) => [currency, rateOfText('50')]),
      ),
  };
  const lines: Record<string, unknown>[] = [];
  const log = {
    info: (fields: Record<string, unknown>, message: string) =>
      void lines.push({ ...fields, message }),
  } as never;
  const countries = createPricingCountries({ gateway, rates, paymentMode: mode });
  const admin = createPricingCountriesAdmin({
    gateway,
    rates,
    log,
    clock: async () => NOW,
    idempotency: {
      runOn: async (on, { scope }, effect) => {
        // As the service does: a scope the contracts do not name is refused.
        if (!isIdempotentProcedure(scope)) throw new Error(`not a keyed procedure: ${scope}`);
        return { outcome: await effect(on), replayed: false };
      },
    },
  });
  return {
    lines,
    admin,
    check: payableCountriesOver(countries, log),
    countryOf: (userId: string | null, claim: CountryClaim | null = null) =>
      countries.countryOf(tx, { userId, claim }),
    set: (userId: string, code: string) =>
      admin.setForUser(tx, adminId, { targetUserId: userId, code, ...act() }),
    lift: (userId: string) => admin.liftForUser(tx, adminId, { targetUserId: userId, ...act() }),
    turn: (code: string, enabled: boolean) =>
      admin.setEnabled(tx, adminId, { code, enabled, ...act() }),
  };
}
type World = ReturnType<typeof worldOn>;

const ROLL_BACK = new Error('rolled back');

/** Runs `work` and leaves nothing behind. */
async function probe(
  work: (world: World, tx: Transaction) => Promise<void>,
  given?: Given,
): Promise<void> {
  await database
    .$transaction(
      async (tx) => {
        await work(worldOn(tx, given), tx);
        throw ROLL_BACK;
      },
      { timeout: 30_000 },
    )
    .catch((error: unknown) => {
      if (error !== ROLL_BACK) throw error;
    });
}

async function causeOf(work: Promise<unknown>): Promise<string> {
  const error: unknown = await work.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof DomainError)) return `not a refusal: ${String(error)}`;
  return error.details?.find(({ path }) => path === 'cause')?.code ?? error.code;
}

async function makeUser(tx: Transaction): Promise<string> {
  const { id } = await tx.user.create({
    data: {
      email: `pricing-country-${randomUUID()}@example.invalid`,
      gender: 'female',
      dateOfBirth: new Date('1990-01-01T00:00:00Z'),
      displayName: 'Probe person',
      preferredLanguage: 'ar',
      timezone: CAIRO,
      accountStatus: 'active',
    },
    select: { id: true },
  });
  return id;
}

describe('the pricing country of a request (006:T056, FR-805)', () => {
  it('SA sent is SAR; nothing sent is none; no row of the user is written', () =>
    probe(async (world, tx) => {
      const student = await makeUser(tx);
      expect(await world.countryOf(student, play('SA'))).toEqual({
        payable: true,
        country: 'SA',
        currency: 'SAR',
      });
      expect(await world.countryOf(student)).toEqual({
        payable: false,
        cause: 'country_unknown',
        country: null,
        currency: null,
      });
      expect(await tx.pricingCountryOverride.count({ where: { userId: student } })).toBe(0);
    }));

  it('a country chosen by hand counts in test payment mode', () =>
    probe(
      async (world) => {
        const answer = await world.countryOf(null, { code: 'KW', source: 'test' });
        expect(answer).toEqual({ payable: true, country: 'KW', currency: 'KWD' });
      },
      { mode: 'test' },
    ));

  it('a country chosen by hand is none in live payment mode', () =>
    probe(async (world) => {
      const answer = await world.countryOf(null, { code: 'KW', source: 'test' });
      expect(answer).toMatchObject({ payable: false, cause: 'country_unknown', country: null });
    }));

  it.each<[string, string, Given, Currency | null]>([
    ['country_unsupported', 'FR', {}, null],
    ['rate_missing', 'SA', { rated: ['EGP'] }, 'SAR'],
  ])('%s, while Egypt is payable', (cause, country, given, currency) =>
    probe(async (world) => {
      expect(await world.countryOf(null, play(country))).toEqual({
        payable: false,
        cause,
        country,
        currency,
      });
      expect(await world.countryOf(null, play('EG'))).toMatchObject({ payable: true });
    }, given),
  );

  it('006:T067: with the pound’s integration alone a country is payable, with neither none is', async () => {
    await probe(
      async (world) => {
        const answer = { payable: true, country: 'SA', currency: 'SAR' };
        expect(await world.countryOf(null, play('SA'))).toEqual(answer);
      },
      { charged: ['EGP'] },
    );
    await probe(
      async (world) => {
        expect(await world.countryOf(null, play('SA'))).toEqual({
          payable: false,
          cause: 'currency_not_chargeable',
          country: 'SA',
          currency: 'SAR',
        });
      },
      { charged: ['KWD'] },
    );
  });

  it('nothing is payable while the pound has no rate: the teacher’s share is valued by it', () =>
    probe(
      async (world) => {
        expect(await world.countryOf(null, play('SA'))).toMatchObject({ cause: 'rate_missing' });
      },
      { rated: ['SAR'] },
    ));

  it('the administrator’s country wins over the one sent, for that user, until it is lifted', () =>
    probe(async (world, tx) => {
      const student = await makeUser(tx);
      await world.set(student, 'EG');
      expect(await world.countryOf(student, play('SA'))).toMatchObject({ currency: 'EGP' });
      const another = await makeUser(tx);
      expect(await world.countryOf(another, play('SA'))).toMatchObject({ currency: 'SAR' });
      await world.lift(student);
      expect(await world.countryOf(student, play('SA'))).toMatchObject({ currency: 'SAR' });
    }));
});

describe('the check of the payment entries (006:T056, FR-805, FR-808)', () => {
  const message = 'A payment was refused for its country';

  it('answers the country, or refuses with its cause in one line that never names it', () =>
    probe(async (world, tx) => {
      const student = await makeUser(tx);
      expect(await world.check.ofRequest(tx, { userId: student, claim: play('SA') })).toBe('SA');
      await world.turn('SA', false);
      world.lines.length = 0;
      const refused = world.check.ofRequest(tx, { userId: student, claim: play('SA') });
      expect(await causeOf(refused)).toBe('country_off');
      const none = world.check.ofRequest(tx, { userId: student, claim: null });
      expect(await causeOf(none)).toBe('country_unknown');
      expect(world.lines).toEqual([
        { userId: student, cause: 'country_off', message },
        { userId: student, cause: 'country_unknown', message },
      ]);
    }));

  it('a hold keeps the country it was placed in, whatever an administrator set since', () =>
    probe(async (world, tx) => {
      const student = await makeUser(tx);
      await world.set(student, 'EG');
      const held = { userId: student, country: 'SA' };
      expect(await world.check.ofHold(tx, held)).toBe('SA');
      await world.turn('SA', false);
      expect(await causeOf(world.check.ofHold(tx, held))).toBe('country_off');
      expect(await causeOf(world.check.ofHold(tx, { ...held, country: null }))).toBe(
        'country_unknown',
      );
    }));
});

/** A student's live hold on a teacher's inactive programme package, placed in `countryCode`. */
async function holdIn(tx: Transaction, countryCode: string | null) {
  const studentUserId = await makeUser(tx);
  const teacherUserId = await makeUser(tx);
  const { id: subjectId } = await tx.subject.create({
    data: { nameAr: 'مادة', nameEn: `Probe ${randomUUID()}`, isActive: true },
    select: { id: true },
  });
  const { id: packageId } = await tx.package.create({
    data: {
      teacherUserId,
      subjectId,
      track: 'ijazah_track',
      isProgramme: true,
      isActive: false,
      price30UsdCents: 500n,
      price45UsdCents: 600n,
      price60UsdCents: 700n,
    },
    select: { id: true },
  });
  const { id: slotId } = await tx.availabilitySlot.create({
    data: {
      teacherUserId,
      dayOfWeek: 1,
      startTimeLocal: new Date('1970-01-01T18:00:00Z'),
      durationMinutes: 60,
      timezone: CAIRO,
      isActive: true,
    },
    select: { id: true },
  });
  const { id: holdId } = await tx.slotHold.create({
    data: {
      slotId,
      studentUserId,
      packageId,
      sessionCount: 1,
      expiresAt: new Date('2199-01-01T00:00:00Z'),
      countryCode,
    },
    select: { id: true },
  });
  return { studentUserId, teacherUserId, subjectId, packageId, slotId, holdId };
}
type Held = Awaited<ReturnType<typeof holdIn>>;

const SETTINGS: Record<string, unknown> = {
  slot_hold_ttl_minutes: 10,
  // 002:T250 (SRS DEC-165): new bookings, on as seeded.
  new_bookings_enabled: 1,
  slot_hold_grace_minutes: 5,
  first_session_lead_hours: 24,
  slot_release_buffer_weeks: 0,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 100,
  ijazah_half_release_percent: 25,
};
/** What an entry reads before the hold's check is above; anything after it, any whole number. */
const settings: SettingsReader = {
  read: async (key, schema) => schema.parse(SETTINGS[key] ?? 1),
};
const QUOTED = {
  price_piasters: 0,
  sessionCount: 1,
  sessionDurationMinutes: 30,
  track: 'ijazah_track',
} as const;

/** The checkout's steps as the process builds them, over the probe's own transaction. */
const stepsOf = (tx: Transaction, world: World) =>
  checkoutStepsOver(
    tx as unknown as Database,
    {} as never,
    { record: async () => undefined } as never,
    undefined,
    undefined,
    world.check,
  );

describe('the hold (006:T056, FR-805)', () => {
  it('is refused for the country the request claims, before the package is read', () =>
    probe(async (world, tx) => {
      const student = await makeUser(tx);
      await world.turn('SA', false);
      const hold = (countryClaim: CountryClaim | null) =>
        stepsOf(tx, world).placeHold(
          tx,
          { userId: student, gender: 'female' as RequesterGender, countryClaim },
          { packageId: randomUUID(), slotIds: [randomUUID()] },
          {} as never,
        );
      expect(await causeOf(hold(null))).toBe('country_unknown');
      expect(await causeOf(hold(play('SA')))).toBe('country_off');
    }));
});

describe('each entry on a hold reads the hold’s country (006:T056, FR-805, FR-808)', () => {
  const studentOf = ({ studentUserId }: Held) => ({
    userId: studentUserId,
    gender: 'female' as RequesterGender,
  });
  const asked = ({ holdId }: Held) => ({ holdId, quoted: QUOTED, idempotencyKey: randomUUID() });
  /** The services over the probe's own transaction, so they read its rows. */
  const over = (tx: Transaction, world: World) =>
    ({
      database: tx,
      idempotency: {
        run: async (_request: unknown, work: (on: Transaction) => unknown) => work(tx),
      },
      settings,
      log: { info: () => undefined },
      programmeOrders: async () => null,
      generate: () => Promise.reject(new Error('generated nothing')),
      countries: world.check,
    }) as unknown as Parameters<typeof createFreeAssessmentServices>[0];
  const entries: Record<string, (tx: Transaction, world: World, held: Held) => Promise<unknown>> = {
    'the paid assessment': (tx, world, { studentUserId, holdId }) =>
      stepsOf(tx, world).payTarget(
        tx,
        { studentUserId, holdId, at: NOW },
        { ...QUOTED, price_piasters: piasters(0) },
      ),
    'the free assessment': (tx, world, held) =>
      createFreeAssessmentServices(over(tx, world)).bookFree(studentOf(held), asked(held) as never),
    'a package booked again': (tx, world, held) =>
      createBookAgainServices(over(tx, world)).bookAgain(studentOf(held), asked(held) as never),
  };

  it.each(Object.keys(entries))('%s', (name) =>
    probe(async (world, tx) => {
      const enter = entries[name] as (typeof entries)[string];
      expect(await causeOf(enter(tx, world, await holdIn(tx, null)))).toBe('country_unknown');
      const held = await holdIn(tx, 'SA');
      // Payable, the entry goes on to the package, which is inactive.
      expect(await causeOf(enter(tx, world, held))).toBe('SUMMARY_CHANGED');
      await world.turn('SA', false);
      expect(await causeOf(enter(tx, world, held))).toBe('country_off');
    }),
  );
});

describe('the first payment of a programme (006:T056, FR-805, FR-806)', () => {
  it('a renewal’s is refused where the country is off; an offer after an assessment and a package booked again are paid', () =>
    probe(async (world, tx) => {
      const held = await holdIn(tx, 'SA');
      await tx.slotHold.update({ where: { id: held.holdId }, data: { releasedAt: NOW } });
      const pay = async (
        assessmentKind: 'none' | 'paid',
        offeredAt: Date,
        countryClaim: CountryClaim | null = play('SA'),
      ) => {
        const { id } = await tx.enrollment.create({
          data: {
            studentUserId: held.studentUserId,
            teacherUserId: held.teacherUserId,
            packageId: held.packageId,
            slotId: held.slotId,
            snapshotPricePiasters: 20_000n,
            snapshotSessionCount: 4,
            snapshotDurationMinutes: 30,
            snapshotSubjectId: held.subjectId,
            snapshotSlotTimezone: CAIRO,
            snapshotTrack: 'recitation',
            status: 'confirmed',
            confirmedAt: NOW,
            purchasedAt: NOW,
            quotedFirstSessionLocalDate: new Date('2026-12-21T00:00:00Z'),
          },
          select: { id: true },
        });
        await tx.programme.create({
          data: {
            enrollmentId: id,
            state: 'offered',
            assessmentKind,
            track: 'recitation',
            assessmentNotes: 'probe notes',
            offeredAt,
            payByAt: new Date('2199-01-01T00:00:00Z'),
            teacherSharePercent: 70,
            assessmentTeacherPercent: 100,
            halfReleasePercent: null,
          },
        });
        return causeOf(
          stepsOf(tx, world).programmePayTarget(
            tx,
            { studentUserId: held.studentUserId, enrollmentId: id, plan: 'in_full', countryClaim },
            { orders: async () => new Map(), log: { info: () => undefined } as never },
          ),
        );
      };
      const paid = 'not a refusal: undefined';
      expect(await pay('none', NOW)).toBe(paid);
      await world.turn('SA', false);
      expect(await pay('none', NOW)).toBe('country_off');
      expect(await pay('none', NOW, null)).toBe('country_unknown');
      expect(await pay('paid', NOW)).toBe(paid);
      expect(await pay('none', LATER)).toBe(paid);
    }));
});

describe('the administrators’ acts (006:T056, FR-806, FR-817)', () => {
  it('lists the twenty countries, why nothing can be paid there, and who changed them', () =>
    probe(async (world, tx) => {
      await world.turn('SA', false);
      const { items } = await world.admin.list(tx);
      expect(items).toHaveLength(20);
      expect(items.find(({ code }) => code === 'SA')).toEqual({
        code: 'SA',
        currency: 'SAR',
        enabled: false,
        refusal: 'country_off',
        lastChange: { adminId, adminName: 'Probe administrator', changedAt: NOW.toISOString() },
      });
      expect(items.find(({ code }) => code === 'MA')).toMatchObject({ refusal: 'rate_missing' });
      expect(items.find(({ code }) => code === 'EG')).toMatchObject({ refusal: null });
    }));

  it('turns a country off and on, and refuses a change that changes nothing or an unknown country', () =>
    probe(async (world) => {
      const off = await world.turn('SA', false);
      expect(off.outcome).toMatchObject({ item: { code: 'SA', enabled: false }, before: 'on' });
      expect(await causeOf(world.turn('SA', false))).toBe('country_unchanged');
      const on = await world.turn('SA', true);
      expect(on.outcome).toMatchObject({ item: { enabled: true, refusal: null }, before: 'off' });
      expect(await causeOf(world.turn('FR', false))).toBe('country_unsupported');
    }));

  it('sets a user’s country, replaces it, and lifts it, each kept with who and why', () =>
    probe(async (world, tx) => {
      const student = await makeUser(tx);
      const none = { userId: student, country: null };
      const set = (code: string) => ({
        userId: student,
        country: {
          code,
          adminId,
          adminName: 'Probe administrator',
          setAt: NOW.toISOString(),
          reason: REASON,
        },
      });
      expect(await world.admin.ofUser(tx, student)).toEqual(none);
      expect((await world.set(student, 'EG')).outcome).toEqual({ item: set('EG'), before: null });
      expect((await world.set(student, 'SA')).outcome).toEqual({ item: set('SA'), before: 'EG' });
      expect((await world.lift(student)).outcome).toEqual({ item: none, before: 'SA' });
      const rows = await tx.pricingCountryOverride.findMany({
        where: { userId: student },
        orderBy: { countryCode: 'asc' },
        select: { countryCode: true, liftedAt: true, liftedByAdminId: true, liftReason: true },
      });
      const lifted = { liftedAt: NOW, liftedByAdminId: adminId, liftReason: REASON };
      expect(rows).toEqual([
        { countryCode: 'EG', ...lifted },
        { countryCode: 'SA', ...lifted },
      ]);
    }));

  it('refuses the same country again, one not supported, lifting none, and an unknown user', () =>
    probe(async (world, tx) => {
      const student = await makeUser(tx);
      expect(await causeOf(world.lift(student))).toBe('user_country_not_set');
      expect(await causeOf(world.set(student, 'FR'))).toBe('country_unsupported');
      await world.set(student, 'EG');
      expect(await causeOf(world.set(student, 'EG'))).toBe('country_unchanged');
      const unknown = randomUUID();
      expect(await causeOf(world.set(unknown, 'EG'))).toBe('NOT_FOUND');
      expect(await causeOf(world.lift(unknown))).toBe('NOT_FOUND');
      expect(await causeOf(world.admin.ofUser(tx, unknown))).toBe('NOT_FOUND');
    }));

  it('two administrators on one user: the second waits, then replaces the first’s', async () => {
    const student = await database.$transaction((tx) => makeUser(tx));
    const done: string[] = [];
    let commit = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      commit = resolve;
    });
    let locked = (): void => undefined;
    const firstSet = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const first = database.$transaction(
      async (tx) => {
        await worldOn(tx).set(student, 'EG');
        locked();
        await held;
        done.push('first');
      },
      { timeout: 30_000 },
    );
    await firstSet;
    const second = database.$transaction(
      async (tx) => {
        const answer = await worldOn(tx).set(student, 'SA');
        done.push('second');
        return answer;
      },
      { timeout: 30_000 },
    );
    const outcome = second.then(
      ({ outcome: { before } }) => before,
      (error: unknown) => String(error),
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    commit();
    await first;
    expect(await outcome).toBe('EG');
    expect(done).toEqual(['first', 'second']);
    await database.$transaction((tx) => worldOn(tx).lift(student));
  });
});
