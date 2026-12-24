// Batch A1 of specs/006-programme: `programme-world.ts` on the seed's values where it sets its own,
// with the free assessment and «احجز مجددًا».
import { randomUUID } from 'node:crypto';

import { createPaymentPort } from '../../apps/api/src/platform/ports/payment/index.js';
import {
  createBookAgainServices,
  createFreeAssessmentServices,
  createFreeOfferAdmin,
} from '../../apps/api/src/modules/booking/index.js';
import {
  assessmentFeeKeptOf,
  paidAdditionsOf,
  payableProgrammeOrderAmong,
} from '../../apps/api/src/modules/payments/index.js';
import {
  createCountryDiscounts,
  createPricingCountries,
  createQuotes,
  payableCountriesOver,
  ratesInForce,
} from '../../apps/api/src/modules/pricing/index.js';
import { generateForEnrollment } from '../../apps/api/src/modules/sessions/index.js';
import type { Transaction } from '../../apps/api/src/platform/db/prisma.repository.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import type { ProgrammeTeacher } from './programme-acts.js';
import { programmeWorld, SETTINGS } from './programme-world.js';
import type { ProgrammeWorld, Person } from './programme-world.js';

/** The seed's defaults (`prisma/seed.ts`); the two fees stay set, as they must before any booking. */
Object.assign(SETTINGS, {
  offer_stretch_enabled: 1,
  programme_pay_rest_hours: 72,
  programme_renew_early_days: 3,
  // Not the seed's 10: the platform's day is shared with every run on this database.
  free_assessment_daily_cap_ijazah: 1000,
});

export const seamKey = () => `programme-seams-${randomUUID()}`;

/** The world, with a free offer open on each track until `close`. */
export async function seedWorld() {
  const world = await programmeWorld();
  const log = createLogger({ level: 'fatal' });
  const idempotency = new IdempotencyService<Transaction>({
    store: new IdempotencyRepository(world.database),
    settings: world.settings,
  });
  const countries = createPricingCountries({
    gateway: createPaymentPort({
      PAYMENT_GATEWAY: 'fake',
      PAYMENT_MODE: 'test',
      ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    }),
    paymentMode: 'test',
  } as never);
  const quotes = createQuotes({
    countries,
    rates: ratesInForce,
    discounts: createCountryDiscounts(),
    settings: world.settings,
    paidAdditions: paidAdditionsOf,
    log,
  } as never);
  const free = createFreeAssessmentServices({
    database: world.database,
    idempotency,
    settings: world.settings,
    log,
    generate: (
      ...[tx, schedule, confirmedAt, leadHours]: Parameters<typeof generateForEnrollment>
    ) =>
      generateForEnrollment(tx, schedule, confirmedAt, leadHours, {
        count: 1,
        firstSequenceNumber: 1,
      }),
    programmeOrders: payableProgrammeOrderAmong,
    countries: payableCountriesOver(countries, log),
    quotes,
  } as never);

  const opened: string[] = [];
  let by = '';
  /** The track's free offer turned on by an administrator, once. */
  async function freeOffer(track: 'ijazah_track' | 'recitation', adminId: string) {
    if (opened.length > 0) return;
    await world.database.freeAssessmentOffer.updateMany({
      where: { track, endedAt: null },
      data: { endedAt: new Date(), endedBy: adminId, endReason: 'admin' },
    });
    const started = await world.database.$transaction((tx: Transaction) =>
      createFreeOfferAdmin({ idempotency, settings: world.settings, log } as never).start(
        tx,
        adminId,
        {
          track,
          confirmation: 'تشغيل',
          period: { mode: 'none' },
          idempotencyKey: seamKey(),
        } as never,
      ),
    );
    by = adminId;
    opened.push(started.outcome.offer.offerId);
  }

  const again = createBookAgainServices({
    database: world.database,
    idempotency,
    settings: world.settings,
    log,
    programmeOrders: payableProgrammeOrderAmong,
    countries: payableCountriesOver(countries, log),
    quotes,
    // 006:T080: as `main.ts` binds it.
    feeKept: assessmentFeeKeptOf,
  } as never);
  /** «احجز مجددًا» from Egypt, with no assessment: its enrollment. */
  async function bookAgain(s: Person, on: ProgrammeTeacher): Promise<string> {
    const { holdId, quoted } = await world.held(s, on as never, 'EG;play');
    const { enrollmentId } = await again.bookAgain(
      { userId: s.userId, gender: s.gender } as never,
      { holdId, quoted, idempotencyKey: seamKey() } as never,
    );
    return enrollmentId;
  }

  /** The free assessment booked from Egypt: its enrollment. */
  async function bookFree(s: Person, on: ProgrammeTeacher): Promise<string> {
    const { holdId, quoted } = await world.held(s, on as never, 'EG;play');
    const { enrollmentId } = await free.bookFree(
      { userId: s.userId, gender: s.gender } as never,
      { holdId, quoted, idempotencyKey: seamKey() } as never,
    );
    return enrollmentId;
  }

  return {
    ...world,
    freeOffer,
    bookFree,
    bookAgain,
    close: async () => {
      if (opened.length > 0)
        await world.database.freeAssessmentOffer.updateMany({
          where: { id: { in: opened }, endedAt: null },
          data: { endedAt: new Date(), endedBy: by, endReason: 'admin' },
        });
      await world.close();
    },
  };
}
export type SeedWorld = Awaited<ReturnType<typeof seedWorld>> & ProgrammeWorld;
