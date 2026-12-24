// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-752, FR-754; the conflict check's §2.4a,
// §2.5): recitation as a programme on the teacher's packages, each track under its own switch, fee
// and length (`recitation_programme_enabled`, `recitation_assessment_price_usd_cents`,
// `recitation_assessment_duration_minutes`), as the ijazah track under its own (006:T004):
//   - while the recitation switch is on, a new recitation package is a programme one only (its
//     three prices), today's shape `programme_switch_on`, and an old-style recitation package is not
//     reactivated; while it is off, a recitation programme package is `programme_disabled`;
//   - an active recitation programme package needs the recitation fee set (`assessment_fee_unset`);
//   - an old-style recitation package's create takes the recitation switch's own key first;
//   - 006:T034 (B-FA lane k, rule d; FR-764): the switch is «creating new recitation packages»: off, a
//     create is refused `package_creation_off`; today's shape is refused on `prices` in either state;
//     every create takes the recitation key first; the turn-on retires nothing (its case removed);
//     the availability reads no switch;
//   (`teacher.packages.setRenewal` went with the package's switch: B-FA lane r2, 2026-12-01; the
//   switch is each enrollment's, `booking/renewal-switch.service.spec.ts`.)
// Red first against the code before T028 (`git show HEAD:…`), restored and `cmp`-checked.
import type { PackageTrack } from '@ijazah/contracts';
import { describe, expect, it } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { MemoryPackages, SUBJECT, TEACHER, TX } from './packages.fixtures.js';
import { PackagesService, programmeAvailabilityOf } from './packages.service.js';
import { bindStandInEgpView, pricingStandIn } from './pricing.fixtures.js';

// 006:T058 (rule d): the availability answers the fee in EGP, at 50 to the dollar.
bindStandInEgpView();

const KEY = 'spec-packages-recitation-0001';
const PRICES = { m30_usd_cents: 300, m45_usd_cents: 400, m60_usd_cents: 500 };
const FIXED = { sessionCount: 12, sessionDurationMinutes: 45, price_piasters: 240_000 } as const;

function settingsOf(values: Record<string, unknown>): SettingsReader {
  const seeded: Record<string, unknown> = {
    programme_enabled: 0,
    assessment_price_egypt_usd_cents: 0,
    assessment_price_usd_cents: 0,
    assessment_duration_minutes: 30,
    recitation_programme_enabled: 0,
    recitation_assessment_price_egypt_usd_cents: 0,
    recitation_assessment_price_usd_cents: 0,
    recitation_assessment_duration_minutes: 30,
    ...values,
  };
  return {
    read: async (key, schema) => {
      if (!(key in seeded)) throw new Error(`no setting ${key} in this spec`);
      return schema.parse(seeded[key]);
    },
  };
}

/** The recitation switch on with a 300 EGP fee, the ijazah switch off. */
const RECITATION_ON = {
  recitation_programme_enabled: 1,
  recitation_assessment_price_egypt_usd_cents: 600,
  recitation_assessment_price_usd_cents: 600,
};

function serviceOver(memory: MemoryPackages, settings: SettingsReader) {
  const keyed: unknown[] = [];
  const service = new PackagesService({
    settings,
    transactions: { run: (work) => work(TX) },
    store: memory,
    use: memory,
    ...pricingStandIn(),
    idempotency: {
      run: async (request, effect) => {
        keyed.push(request);
        return effect(TX);
      },
    },
  });
  return { service, keyed };
}

function grantedMemory(): MemoryPackages {
  const memory = new MemoryPackages();
  memory.grant(TEACHER, SUBJECT);
  return memory;
}

async function causeOf(call: Promise<unknown>): Promise<string | undefined> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError)) throw new Error('expected a DomainError');
  return `${thrown.code}:${String(thrown.details?.[0]?.code)}`;
}

const create = (terms: Record<string, unknown>) => ({
  subjectId: SUBJECT.id,
  track: 'recitation' as PackageTrack,
  isActive: true,
  idempotencyKey: KEY,
  ...terms,
});

describe('a new recitation package under the recitation switch (FR-752)', () => {
  it('on: a recitation programme package with its three prices, its switch off', async () => {
    const memory = grantedMemory();
    const answer = await serviceOver(memory, settingsOf(RECITATION_ON)).service.create(
      TEACHER,
      create({ usdPrices: PRICES }) as never,
    );
    expect(answer).toMatchObject({
      track: 'recitation',
      isProgramme: true,
      usdPrices: PRICES,
      isActive: true,
    });
  });

  it('on: today’s shape is refused on prices (006:T034), nothing written', async () => {
    const memory = grantedMemory();
    const call = serviceOver(memory, settingsOf(RECITATION_ON)).service.create(
      TEACHER,
      create(FIXED) as never,
    );
    expect(await causeOf(call)).toBe('VALIDATION_FAILED:custom');
    expect(memory.all()).toHaveLength(0);
  });

  it('off: a recitation programme package is refused package_creation_off (006:T034)', async () => {
    const memory = grantedMemory();
    const call = serviceOver(memory, settingsOf({})).service.create(
      TEACHER,
      create({ usdPrices: PRICES }) as never,
    );
    expect(await causeOf(call)).toBe('CONFLICT:package_creation_off');
  });

  it('on with the recitation fee unset: an active one is refused assessment_fee_unset, a draft made', async () => {
    const memory = grantedMemory();
    const settings = settingsOf({
      recitation_programme_enabled: 1,
      assessment_price_egypt_usd_cents: 1_000,
      assessment_price_usd_cents: 1_000,
    });
    const { service } = serviceOver(memory, settings);
    expect(await causeOf(service.create(TEACHER, create({ usdPrices: PRICES }) as never))).toBe(
      'CONFLICT:assessment_fee_unset',
    );
    await expect(
      service.create(TEACHER, create({ usdPrices: PRICES, isActive: false }) as never),
    ).resolves.toMatchObject({ isActive: false, track: 'recitation' });
  });

  it('a recitation package takes the recitation switch’s own key before the account (006:T034)', async () => {
    const memory = grantedMemory();
    await serviceOver(memory, settingsOf(RECITATION_ON)).service.create(
      TEACHER,
      create({ usdPrices: PRICES }) as never,
    );
    expect(memory.log.slice(0, 2)).toEqual([
      'lockProgrammeSwitch:recitation',
      `lockAccount:${TEACHER}`,
    ]);
  });
});

describe('an old-style recitation package’s reactivation (FR-752, DEC-110’s rule)', () => {
  it('is refused programme_switch_on while the recitation switch is on, nothing written', async () => {
    const memory = grantedMemory();
    const id = memory.plant(TEACHER, {
      subject: SUBJECT,
      track: 'recitation',
      isProgramme: false,
      ...FIXED,
      price_piasters: 240_000 as never,
      isActive: false,
    });
    const call = serviceOver(memory, settingsOf(RECITATION_ON)).service.update(TEACHER, {
      packageId: id,
      isActive: true,
    });
    expect(await causeOf(call)).toBe('CONFLICT:programme_switch_on');
    expect(memory.held(id).isActive).toBe(false);
  });
});

describe('the programme’s availability per track (FR-752)', () => {
  // 006:T034 (rule d; FR-764): each track's own fee and length, and no switch.
  it('reads the recitation track’s own fee and length, and no switch', async () => {
    const settings = settingsOf({
      ...RECITATION_ON,
      recitation_assessment_duration_minutes: 45,
      assessment_price_egypt_usd_cents: 1_000,
      assessment_price_usd_cents: 1_000,
    });
    expect(await programmeAvailabilityOf(settings, 'recitation')).toEqual({
      open: true,
      assessmentPrice_piasters: 30_000,
      assessmentFees: { egypt_usd_cents: 600, abroad_usd_cents: 600 },
      assessmentDurationMinutes: 45,
    });
    expect(await programmeAvailabilityOf(settings, 'ijazah_track')).toEqual({
      open: true,
      assessmentPrice_piasters: 50_000,
      assessmentFees: { egypt_usd_cents: 1_000, abroad_usd_cents: 1_000 },
      assessmentDurationMinutes: 30,
    });
  });
});
