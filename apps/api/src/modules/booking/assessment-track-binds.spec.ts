// The owner's word of 2026-12-15 (the country batch; 006:T028, FR-752): the hold and the booking sheet
// read the assessment of the package's own track. The two process-wide bindings, `readHoldTerms` and
// `createBookingServices`' slots, once dropped the track, so a recitation package was held at the ijazah
// track's fee and length.
import { rateOfText } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { bindEgpView } from '../catalog/index.js';
import { programmeReaderOf, readHoldTerms } from './holds.service.js';

bindEgpView({
  database: {} as Transaction,
  rates: { ratesInForce: async () => new Map([['EGP', rateOfText('50')]]) },
  discounts: { discountOf: async () => null },
});

const STORED: Record<string, unknown> = {
  assessment_price_egypt_usd_cents: 300,
  assessment_price_usd_cents: 300,
  assessment_duration_minutes: 60,
  recitation_assessment_price_egypt_usd_cents: 150,
  recitation_assessment_price_usd_cents: 150,
  recitation_assessment_duration_minutes: 30,
  slot_hold_ttl_minutes: 15,
  slot_hold_grace_minutes: 2,
  first_session_lead_hours: 24,
};
const settings: SettingsReader = {
  read: async (key, schema) => {
    if (!(key in STORED)) throw new Error(`no setting ${key} in this spec`);
    return schema.parse(STORED[key]);
  },
};

describe.each([
  ['the hold’s terms', async () => (await readHoldTerms(settings, new Date(0))).programme],
  ['the booking sheet’s reader', async () => programmeReaderOf(settings)],
] as const)('%s', (_, readerOf) => {
  it.each([
    ['recitation', 7_500, 30],
    ['ijazah_track', 15_000, 60],
  ] as const)('of %s is that track’s fee and length', async (track, price, minutes) => {
    const reader = await readerOf();
    await expect(reader?.(track)).resolves.toMatchObject({
      open: true,
      assessmentPrice_piasters: price,
      assessmentDurationMinutes: minutes,
    });
  });
});
