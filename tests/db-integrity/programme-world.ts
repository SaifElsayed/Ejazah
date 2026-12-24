// Batch A1 of specs/006-programme: `pricing-world.ts` widened for the specs where two rules of the
// programme meet, with the administrator's acts, sessions' services, the catalog's and the sweep's
// steps. The administrator's acts are identity's `StandingService` and sessions' entries, bound as the
// admin module binds them.
// 006:T066 (the country batch; FR-805 to FR-815; ADR 0031 D2 to D5): the world the country batch's
// closing specs call, over the real tables and the payment stand-in. The services are built as
// `main.ts` builds them and reached through the real `appRouter`: a request carries its
// `x-pricing-country` header, read by `readCountryClaim` as the HTTP application reads it.
//
// A payment goes the whole way: the order recorded, the stand-in's signed event of it verified and
// recorded (`orderEventsOf`), and the `confirm-enrollment` job run on the payment it queues.
//
// $5 a session of 45 minutes and a $3 fee, at 50 EGP, 3.75 SAR and 0.307 KWD to the dollar: the rates
// are rows of this world's own, deleted by `close`, as a discount of its own is. Egypt's 50 % is the migration's.
import { randomBytes, randomUUID } from 'node:crypto';

import pg from 'pg';

import { confirmEnrollment, createZeroOrders } from '../../apps/api/src/jobs/confirm-enrollment.js';
import { enrollmentChatBlocks } from '../../apps/api/src/modules/chat/index.js';
import { programmeSweepOver } from '../../apps/api/src/jobs/advance-programmes.js';
import {
  createBookingServices,
  createDiscoveryServices,
  createCatalogUse,
  createEnrollmentSide,
  createProgrammeAdminReads,
  createProgrammeDecisions,
  createTimeRequests,
  terminationSubscriber,
} from '../../apps/api/src/modules/booking/index.js';
import {
  bindEgpView,
  createCatalogServices,
  createDiscoveryReads,
  revokeSubjects,
} from '../../apps/api/src/modules/catalog/index.js';
import {
  AccountConsequences,
  StandingService,
  standingStoreOver,
} from '../../apps/api/src/modules/identity/index.js';
import {
  createEnrollmentEnd,
  createSessionsServices,
  makeupTimeBookingsOf,
  sessionsStore,
} from '../../apps/api/src/modules/sessions/index.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import {
  assessmentFeeKeptOf,
  assessmentFeeReviewOf,
  assessmentFeeStandsOf,
  assessmentPaidOf,
  checkoutOrdersAmong,
  createProgrammeCharges,
  deleteProgrammeCard,
  enrollmentOrdersOf,
  expireAutomaticOrder,
  lockedAutomaticOrderStatus,
  orderStandingsOf,
  refundedOf,
  createCheckoutServices,
  createPayouts,
  orderEventsOf,
  paidAdditionsOf,
  payoutsStoreOver,
  programmeCardOf,
  programmeMonthOrdersOf,
  programmeOfferAmountsOf,
  releasesOf,
} from '../../apps/api/src/modules/payments/index.js';
import {
  createCountryDiscounts,
  createPriceTerms,
  createPricingCountries,
  createQuotes,
  payableCountriesOver,
  ratesInForce,
  readCountryClaim,
} from '../../apps/api/src/modules/pricing/index.js';
import { createNotificationWriter } from '../../apps/api/src/modules/notifications/index.js';
import { ColumnCipher } from '../../apps/api/src/platform/crypto/encryption.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import type { RateLimiter } from '../../apps/api/src/platform/guards/rate-limit.guard.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import { createPaymentPort } from '../../apps/api/src/platform/ports/payment/index.js';
import {
  type ChargedMinor,
  chargedMinorOf,
  type PaymentPort,
} from '../../apps/api/src/platform/ports/payment/payment.port.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { appRouter } from '../../apps/api/src/surfaces/app.router.js';
import { type AppServices, createAppContext } from '../../apps/api/src/surfaces/context.js';
import { createAppCallerFactory } from '../../apps/api/src/surfaces/procedures.js';
import { PRICING_COUNTRY_HEADER } from '../../packages/contracts/src/index.js';
import { addMinutes, dateColumnOf, localDateIn } from '../../packages/time/src/index.js';
import { seededSettings } from '../seed/seeded-settings.js';
import { CAIRO, confirmationWorld, type Gender, THURSDAY_0900 } from './confirmation-world.js';

export const SETTINGS: Record<string, unknown> = {
  min_app_build: 0,
  slot_hold_ttl_minutes: 10,
  // 002:T250 (SRS DEC-165): new bookings, on as seeded.
  new_bookings_enabled: 1,
  slot_hold_grace_minutes: 5,
  first_session_lead_hours: 12,
  slot_release_buffer_weeks: 0,
  enrollment_restore_window_days: 14,
  ban_restore_window_days: 14,
  idempotency_key_ttl_hours: 24,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 70,
  ijazah_half_release_percent: 25,
  recitation_half_release_percent: 25,
  offer_stretch_enabled: 0,
  instalment_base_piasters: 300,
  instalment_fee_factor_egypt: 3,
  instalment_fee_factor_abroad: 5,
  programme_enabled: 1,
  recitation_programme_enabled: 1,
  multiple_weekly_times_enabled: 1,
  assessment_price_egypt_usd_cents: 300,
  assessment_price_usd_cents: 300,
  assessment_duration_minutes: 30,
  recitation_assessment_price_egypt_usd_cents: 300,
  recitation_assessment_price_usd_cents: 300,
  recitation_assessment_duration_minutes: 30,
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  programme_pay_rest_hours: 48,
  assessment_not_held_answer_hours: 48,
  renewal_pay_days: 5,
  renewal_late_open_days: 7,
  // Ten months can be paid now, one after the other.
  programme_renew_early_days: 400,
  programme_stop_request_days: 7,
  programme_pay_reminder_hours: 12,
  weekly_times_cap_recitation: 7,
  weekly_times_cap_ijazah: 7,
  time_change_swap_enabled: 1,
  time_change_add_enabled: 1,
  time_change_remove_enabled: 1,
  next_month_section_days: 7,
  next_month_cutoff_hours: 48,
  time_request_answer_hours: 48,
  time_swap_start_hours: 24,
  time_request_count: 2,
  time_request_wait_days: 7,
  time_request_grace_minutes: 10,
};
/** 50 EGP, 3.75 SAR and 0.307 KWD to the dollar. */
const RATES = { EGP: 5_000_000_000n, SAR: 375_000_000n, KWD: 30_700_000n } as const;
/** The day this world's rates name as the source's, by which `close` finds them. */
const SOURCE_DATE = new Date('2026-12-03T00:00:00Z');

/** The stand-in behind the port (`fake.adapter.ts`), named structurally. */
type StandInGateway = PaymentPort & {
  orderEvent(
    gatewayOrderId: string,
    type: 'paid' | 'refunded',
    options?: { readonly refunded_minor?: ChargedMinor },
  ): { readonly rawBody: Buffer; readonly headers: Record<string, string> };
};

/** A person as the server's session names them. */
export interface Person {
  readonly userId: string;
  readonly role: 'student' | 'teacher';
  readonly gender: Gender;
}

/** The user surface's caller, named so the world's type names it and never writes it out. */
export type AppCaller = ReturnType<(typeof appRouter)['createCaller']>;

/** The world over a connection of its own; `close` deletes its rates. */
export async function programmeWorld() {
  const database: Database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 10,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  // A key this world does not name reads the seed's default, never the table: CI's is not seeded.
  const seeded = await seededSettings();
  const settings: SettingsReader = {
    read: async (key, schema) => schema.parse(key in SETTINGS ? SETTINGS[key] : seeded.get(key)),
  };
  for (const currency of ['EGP', 'SAR', 'KWD'] as const) {
    const [clock] = await database.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
    await database.exchangeRate.create({
      data: {
        currency,
        rateE8: RATES[currency],
        source: 'provider',
        state: 'applied',
        sourceDate: SOURCE_DATE,
        fetchedAt: clock!.now,
      },
    });
  }

  const log = createLogger({ level: 'fatal' });
  const discounts = createCountryDiscounts();
  bindEgpView({ database, rates: ratesInForce, discounts });
  const idempotency = new IdempotencyService<Transaction>({
    store: new IdempotencyRepository(database),
    settings,
  });
  const gateway = createPaymentPort({
    PAYMENT_GATEWAY: 'fake',
    PAYMENT_MODE: 'test',
    ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  }) as StandInGateway;
  /** The orders asked of the gateway, oldest first: the amount and its currency. */
  const orders: (readonly [number, string])[] = [];
  const payment = new Proxy(gateway, {
    get(target, name) {
      const value: unknown = Reflect.get(target, name);
      if (typeof value !== 'function') return value;
      return (...asked: unknown[]): unknown => {
        if (name === 'createCheckout') orders.push([asked[1] as number, asked[2] as string]);
        return Reflect.apply(value, target, asked);
      };
    },
  });
  const notices = { record: async () => undefined };
  const pushed: string[] = [];
  const enrollmentSide = createEnrollmentSide({
    settings,
    programmes: { deleteProgrammeCard, paidAdditions: paidAdditionsOf, log },
  });
  const catalog = createCatalogServices({
    database,
    idempotency,
    settings,
    use: createCatalogUse({ settings }),
    makeupTimeBookings: { nextBookedOf: makeupTimeBookingsOf },
    pricing: {
      rates: ratesInForce,
      countries: createPricingCountries({ gateway: payment, paymentMode: 'test' }),
      discounts,
    },
  } as never);
  const consequences = new AccountConsequences();
  consequences.subscribe(
    terminationSubscriber({
      orders: orderStandingsOf,
      log,
      deleteProgrammeCard,
      paidAdditions: paidAdditionsOf,
    }),
  );
  const standing = new StandingService({
    store: standingStoreOver(database),
    consequences,
    revokeSubjects,
    hasOpenIdentityRequest: async () => false,
    log,
    idempotency,
  } as never);
  const admin = {
    standing,
    enrollmentEnd: createEnrollmentEnd({ enrollments: enrollmentSide, idempotency, log }),
  };
  const decisions = createProgrammeDecisions({
    idempotency,
    settings,
    deleteProgrammeCard,
    paidAdditions: paidAdditionsOf,
    log,
    charges: {
      monthOrders: programmeMonthOrdersOf,
      lockOrder: lockedAutomaticOrderStatus,
      expireOrder: expireAutomaticOrder,
    },
    feeStands: assessmentFeeStandsOf,
  });
  const payee = { unverifiedInLiveMode: async () => false };

  const pricingIn = (paymentMode: 'test' | 'live') => {
    const countries = createPricingCountries({ gateway: payment, paymentMode });
    const quotes = createQuotes({
      countries,
      rates: ratesInForce,
      discounts,
      settings,
      paidAdditions: paidAdditionsOf,
      log,
    });
    return { countries, quotes };
  };

  // 005:T047: the one writer, its queue `pushed`; 005:T054: the sweep's too.
  const writer = createNotificationWriter({
    database,
    queue: {
      enqueue: async (notificationId) => {
        pushed.push(notificationId);
      },
    },
    log,
  });

  function servicesIn(paymentMode: 'test' | 'live'): AppServices {
    const { countries, quotes } = pricingIn(paymentMode);
    const booking = createBookingServices({
      database,
      settings,
      ijazahRequests: { of: async () => new Map(), awaitingName: async () => null },
      idempotency,
      log,
      programmeAmounts: programmeOfferAmountsOf,
      deleteProgrammeCard,
      paidAdditions: paidAdditionsOf,
      // 006:T080: the fee a package booked again carries, as `main.ts` binds it.
      assessmentFeeKept: assessmentFeeKeptOf,
      chatBlocks: enrollmentChatBlocks,
      offerNotices: writer,
      quotes,
      programmeOrders: checkoutOrdersAmong,
      programmeReads: {
        payee: { unverifiedInLiveMode: async () => false },
        monthOrders: programmeMonthOrdersOf,
        cardOf: programmeCardOf,
        assessmentPaidOf,
        // 006:T082: as `main.ts` binds it.
        feeReviewOf: assessmentFeeReviewOf,
      },
    });
    const checkout = createCheckoutServices({
      database,
      settings,
      idempotency,
      payment,
      cipher: new ColumnCipher(randomBytes(32).toString('base64')),
      gateway: 'fake',
      notices,
      paymentMode,
      log,
      countries: payableCountriesOver(countries, log),
      prices: { settings, countries, terms: createPriceTerms({ rates: ratesInForce, discounts }) },
      quotes,
      zeroOrders: createZeroOrders({
        settings,
        notices,
        quotes,
        log,
        address: 'https://api.example.invalid',
      }),
    });
    // The other modules' services are not reached by what these specs call.
    const sessions = createSessionsServices({
      transactions: transactionsOver(database),
      settings,
      video: {} as never,
      enrollmentSide,
      store: sessionsStore,
      idempotency,
      notifications: notices as never,
      log,
    });
    // 006:T080: a teacher's page, as `main.ts` composes it; no photograph is asked for here.
    const discovery = createDiscoveryServices({
      catalog: createDiscoveryReads({
        transactions: transactionsOver(database),
        settings,
        storage: { temporaryLink: () => Promise.reject(new Error('no file in this world')) },
        pricing: { rates: ratesInForce, countries, discounts },
      }),
      database,
      settings,
      assessmentFeeKept: assessmentFeeKeptOf,
      quotes,
    });
    return {
      booking,
      checkout,
      sessions,
      catalog,
      discovery,
      settings,
    } as unknown as AppServices;
  }
  const services = { test: servicesIn('test'), live: servicesIn('live') };

  const callerOf = createAppCallerFactory(appRouter);

  /** The user surface as `who` calls it, its requests carrying `header`; null sends none. */
  const as = (
    who: Person,
    header: string | null = null,
    mode: 'test' | 'live' = 'test',
  ): AppCaller =>
    callerOf(
      createAppContext({
        session: {
          userId: who.userId,
          sessionId: randomUUID(),
          role: who.role,
          gender: who.gender,
          preferredLanguage: 'ar',
          accountStatus: 'active',
          ...(who.role === 'teacher'
            ? {
                teacher: {
                  verificationStatus: 'approved' as const,
                  payoutVerified: true,
                  applicationStatus: 'approved' as const,
                },
              }
            : {}),
        },
        log,
        rateLimiter: { check: async () => undefined } as unknown as RateLimiter,
        clientAddress: '203.0.113.66',
        services: services[mode],
        countryClaim: readCountryClaim(header === null ? {} : { [PRICING_COUNTRY_HEADER]: header }),
      }),
    );

  const cipher = new ColumnCipher(randomBytes(32).toString('base64'));
  const charges = createProgrammeCharges({
    database,
    payment,
    cipher,
    gateway: 'fake',
    paymentMode: 'test',
    settings,
    log,
    confirmations: { enqueue: async () => undefined },
    notices,
  });
  /** A card saved at the programme's first payment. */
  const saveCard = (enrollmentId: string) =>
    database.programmeCard.create({
      data: {
        enrollmentId,
        tokenEncrypted: Uint8Array.from(
          cipher.encrypt('probe-token', 'programme_cards.token_encrypted', enrollmentId),
        ),
        last4: '4242',
        brand: 'Visa',
        consentedAt: new Date('2026-11-20T08:00:00Z'),
      },
    });
  const sweep = programmeSweepOver({
    database,
    settings,
    log,
    payee,
    deleteProgrammeCard,
    paidAdditions: paidAdditionsOf,
    quotes: pricingIn('test').quotes,
    orders: checkoutOrdersAmong,
    monthOrders: programmeMonthOrdersOf,
    charges,
    chatBlocks: enrollmentChatBlocks,
    offerNotices: writer,
  });
  const adminReads = createProgrammeAdminReads({
    settings,
    payments: {
      payee,
      monthOrders: programmeMonthOrdersOf,
      ordersOf: enrollmentOrdersOf,
      feeStands: assessmentFeeStandsOf,
      feeKept: assessmentFeeKeptOf,
      assessmentReleased: async (tx, enrollmentId) =>
        (await releasesOf(tx, [enrollmentId])).some(({ milestone }) => milestone === 'assessment'),
    },
  });
  const timeRequests = createTimeRequests({
    idempotency,
    transactions: transactionsOver(database),
    settings,
    log,
  });
  const { person: bare } = confirmationWorld(() => database);
  const person = async (gender: Gender, role: 'student' | 'teacher') => {
    const userId = await bare(gender);
    await database.userRole.create({ data: { userId, role, status: 'active' } });
    return userId;
  };
  const student = async (gender: Gender = 'male'): Promise<Person> => ({
    userId: await person(gender, 'student'),
    role: 'student',
    gender,
  });

  /** A teacher, his ijazah-track package at $5 for 45 minutes, and his Thursday 09:00. */
  async function teacher(
    gender: Gender = 'male',
    track: 'ijazah_track' | 'recitation' = 'ijazah_track',
  ) {
    const userId = await person(gender, 'teacher');
    await database.teacherProfile.create({
      data: {
        userId,
        chosenTracks: ['recitation', 'ijazah_track'],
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
    const { id: packageId } = await database.package.create({
      data: {
        teacherUserId: userId,
        subjectId,
        track,
        isProgramme: true,
        price30UsdCents: 400n,
        price45UsdCents: 500n,
        price60UsdCents: 600n,
        isActive: true,
      },
      select: { id: true },
    });
    const { id: slotId } = await database.availabilitySlot.create({
      data: {
        teacherUserId: userId,
        dayOfWeek: 4,
        startTimeLocal: THURSDAY_0900,
        durationMinutes: 60,
        timezone: CAIRO,
        isActive: true,
      },
      select: { id: true },
    });
    for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek += 1) {
      await database.makeupTime.create({
        data: {
          teacherUserId: userId,
          dayOfWeek,
          startTimeLocal: new Date('1970-01-01T20:00:00Z'),
          durationMinutes: 60,
          timezone: CAIRO,
        },
      });
    }
    const who: Person = { userId, role: 'teacher', gender };
    return { who, packageId, slotId };
  }
  type Teacher = Awaited<ReturnType<typeof teacher>>;

  /** The stand-in's signed event of the order, verified and recorded: the payments it queued. */
  async function reported(
    gatewayOrderId: string,
    type: 'paid' | 'refunded',
    options?: { readonly refunded_minor?: ChargedMinor },
  ): Promise<readonly string[]> {
    const queued: string[] = [];
    const events = orderEventsOf({
      database,
      notices,
      confirmations: {
        enqueue: async (paymentId) => {
          queued.push(paymentId);
        },
      },
      log,
      report: () => undefined,
    });
    const { rawBody, headers } = gateway.orderEvent(gatewayOrderId, type, options);
    const event = await gateway.verifyAndParseEvent(rawBody, headers);
    if (event.type !== type) throw new Error(`the stand-in reported no ${type} order`);
    const at = new Date();
    await events.record(event, { rawBody, signatureVerifiedAt: at, receivedAt: at });
    return queued;
  }

  /** The `confirm-enrollment` job on one payment. */
  const confirm = (paymentId: string) =>
    confirmEnrollment({
      database,
      settings,
      notices,
      quotes: pricingIn('test').quotes,
      log,
    }).handle({ paymentId });

  /** The gateway reports the enrollment's open order paid, and the job confirms it. */
  async function settle(enrollmentId: string): Promise<void> {
    const order = await database.payment.findFirstOrThrow({
      where: { enrollmentId, status: 'created' },
      select: { gatewayOrderId: true },
    });
    const queued = await reported(order.gatewayOrderId!, 'paid');
    const { quotes } = pricingIn('test');
    for (const paymentId of queued) {
      await confirmEnrollment({ database, settings, notices, quotes, log }).handle({ paymentId });
    }
  }

  /** The gateway reports `units` of the order refunded, in its currency. */
  async function refunded(paymentId: string, units: number): Promise<void> {
    const order = await database.payment.findUniqueOrThrow({
      where: { id: paymentId },
      select: { gatewayOrderId: true, currency: true },
    });
    await reported(order.gatewayOrderId!, 'refunded', {
      refunded_minor: chargedMinorOf(order.currency, units),
    });
  }

  async function administrator(): Promise<string> {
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

  /** The discounts of this world's own, deleted by `close` with what was priced under them. */
  const borne: string[] = [];
  /** The country's discount of 50 % the platform bears alone, until the call it answers. */
  async function borneAlone(countryCode: string): Promise<() => Promise<void>> {
    const adminId = await administrator();
    const { id } = await database.countryDiscount.create({
      data: {
        countryCode,
        percent: 50,
        bearer: 'platform',
        startsAt: new Date('2026-12-01T00:00:00Z'),
        enabled: true,
        maxSubscriptions: 10,
        maxTopupPiasters: 70_000_000n,
        createdByAdminId: adminId,
      },
      select: { id: true },
    });
    borne.push(id);
    return async () => {
      const [clock] = await database.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
      await database.countryDiscount.update({
        where: { id },
        data: { closedAt: clock!.now, closedByAdminId: adminId },
      });
    };
  }

  /** An administrator records the pounds the order brought (FR-813). */
  async function received(paymentId: string, pounds: number): Promise<void> {
    const adminId = await administrator();
    const payouts = createPayouts({
      settings,
      idempotency,
      store: payoutsStoreOver({ decrypt: () => '' }),
      log,
    });
    await database.$transaction((tx: Transaction) =>
      payouts.recordReceived(tx, adminId, {
        paymentId,
        received_piasters: pounds,
        reason: 'the gateway’s statement of the day',
        idempotencyKey: `pricing-received-${randomUUID()}`,
      }),
    );
  }

  /** The assessment held with `header`, and what `checkout.pay` sends back of its summary. */
  async function held(payer: Person, on: Teacher, header: string) {
    const { holdId, summary } = await as(payer, header).checkout.hold({
      packageId: on.packageId,
      slotId: on.slotId,
      idempotencyKey: `pricing-hold-${randomUUID()}`,
    });
    const { sessionCount, sessionDurationMinutes, track, price_piasters, price } = summary;
    return {
      holdId,
      quoted: {
        sessionCount,
        sessionDurationMinutes,
        track,
        price_piasters,
        ...(price === undefined ? {} : { price }),
      },
    };
  }

  let delivered = 0;
  /** The enrollment's assessment, held and ended an hour ago (no two at one time). */
  async function deliver(enrollmentId: string): Promise<void> {
    delivered += 1;
    const endsAt = new Date(addMinutes(new Date(), -60 - (delivered % 10) * 40));
    await database.session.updateMany({
      where: { enrollmentId },
      data: {
        scheduledDateLocal: dateColumnOf(localDateIn(endsAt, CAIRO)),
        scheduledStartAt: new Date(addMinutes(endsAt, -30)),
        scheduledEndAt: endsAt,
        status: 'done',
      },
    });
  }

  /** The assessment held from `country`, paid, confirmed and delivered: its enrollment. */
  async function assessed(payer: Person, on: Teacher, country: string): Promise<string> {
    const header = `${country};play`;
    const { holdId, quoted } = await held(payer, on, header);
    const { enrollmentId } = await as(payer, header).checkout.pay({
      holdId,
      quoted,
      idempotencyKey: `pricing-pay-${randomUUID()}`,
    });
    await settle(enrollmentId);
    await deliver(enrollmentId);
    return enrollmentId;
  }

  /** The teacher's offer of 40 sessions of 45 minutes. */
  const offer = (on: Teacher, enrollmentId: string) =>
    as(on.who).programme.offer({
      enrollmentId,
      assessmentNotes: 'يحفظ جزء عم',
      durationMinutes: 45,
      sessionCount: 40,
      idempotencyKey: `pricing-offer-${randomUUID()}`,
    });

  async function close(): Promise<void> {
    const owner = new pg.Client({
      connectionString: specDatabaseUrl('DATABASE_URL_OWNER'),
      connectionTimeoutMillis: 5_000,
    });
    await owner.connect();
    try {
      for (const table of ['price_quotes', 'discount_uses']) {
        await owner.query(`DELETE FROM ${table} WHERE discount_id = ANY($1::uuid[])`, [borne]);
      }
      await owner.query('DELETE FROM country_discounts WHERE id = ANY($1::uuid[])', [borne]);
      await owner.query('DELETE FROM exchange_rates WHERE source_date = $1', ['2026-12-03']);
    } finally {
      await owner.end();
      await closeDatabase(database);
    }
  }

  return {
    database,
    orders,
    as,
    student,
    teacher,
    held,
    deliver,
    assessed,
    offer,
    settle,
    borneAlone,
    received,
    refunded,
    reported,
    confirm,
    administrator,
    admin,
    consequences,
    pushed,
    writer,
    decisions,
    sweep,
    saveCard,
    adminReads,
    timeRequests,
    settings,
    close,
  };
}

export type ProgrammeWorld = Awaited<ReturnType<typeof programmeWorld>>;
