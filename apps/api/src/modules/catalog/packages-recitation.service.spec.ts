// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-752, FR-754; the conflict check's §2.4a,
// §2.5): recitation as a programme on the teacher's packages, each track under its own switch, fee
// and length (`recitation_programme_enabled`, `recitation_assessment_price_piasters`,
// `recitation_assessment_duration_minutes`), as the ijazah track under its own (006:T004):
//   - while the recitation switch is on, a new recitation package is a programme one only (its
//     three prices), today's shape `programme_switch_on`, and an old-style recitation package is not
//     reactivated; while it is off, a recitation programme package is `programme_disabled`;
//   - an active recitation programme package needs the recitation fee set (`assessment_fee_unset`);
//   - an old-style recitation package's create takes the recitation switch's own key first;
//   - the switch's turn-on retires the old recitation packages (`retirePreProgrammeIjazahPackages`
//     for the track: the owners' accounts locked in one call, then one update; no row deleted);
//   (`teacher.packages.setRenewal` went with the package's switch: B-FA lane r2, 2026-12-01; the
//   switch is each enrollment's, `booking/renewal-switch.service.spec.ts`.)
// Red first against the code before T028 (`git show HEAD:…`), restored and `cmp`-checked.
import type { PackageTrack } from '@ijazah/contracts';
import { describe, expect, it } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { MemoryPackages, OTHER_TEACHER, SUBJECT, TEACHER, TX } from './packages.fixtures.js';
import {
  PackagesService,
  programmeAvailabilityOf,
  retirePreProgrammeIjazahPackages,
} from './packages.service.js';

const KEY = 'spec-packages-recitation-0001';
const PRICES = { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 };
const FIXED = { sessionCount: 12, sessionDurationMinutes: 45, price_piasters: 240_000 } as const;

function settingsOf(values: Record<string, unknown>): SettingsReader {
  const seeded: Record<string, unknown> = {
    programme_enabled: 0,
    assessment_price_piasters: 0,
    assessment_duration_minutes: 30,
    recitation_programme_enabled: 0,
    recitation_assessment_price_piasters: 0,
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
  recitation_assessment_price_piasters: 30_000,
};

function serviceOver(memory: MemoryPackages, settings: SettingsReader) {
  const keyed: unknown[] = [];
  const service = new PackagesService({
    settings,
    transactions: { run: (work) => work(TX) },
    store: memory,
    use: memory,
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
      create({ prices: PRICES }) as never,
    );
    expect(answer).toMatchObject({
      track: 'recitation',
      isProgramme: true,
      prices: PRICES,
      isActive: true,
    });
  });

  it('on: today’s shape is refused programme_switch_on, nothing written', async () => {
    const memory = grantedMemory();
    const call = serviceOver(memory, settingsOf(RECITATION_ON)).service.create(
      TEACHER,
      create(FIXED) as never,
    );
    expect(await causeOf(call)).toBe('CONFLICT:programme_switch_on');
    expect(memory.all()).toHaveLength(0);
  });

  it('off: a recitation programme package is refused programme_disabled', async () => {
    const memory = grantedMemory();
    const call = serviceOver(memory, settingsOf({})).service.create(
      TEACHER,
      create({ prices: PRICES }) as never,
    );
    expect(await causeOf(call)).toBe('CONFLICT:programme_disabled');
  });

  it('on with the recitation fee unset: an active one is refused assessment_fee_unset, a draft made', async () => {
    const memory = grantedMemory();
    const settings = settingsOf({
      recitation_programme_enabled: 1,
      assessment_price_piasters: 50_000,
    });
    const { service } = serviceOver(memory, settings);
    expect(await causeOf(service.create(TEACHER, create({ prices: PRICES }) as never))).toBe(
      'CONFLICT:assessment_fee_unset',
    );
    await expect(
      service.create(TEACHER, create({ prices: PRICES, isActive: false }) as never),
    ).resolves.toMatchObject({ isActive: false, track: 'recitation' });
  });

  it('an old-style recitation package takes the recitation switch’s own key before the account', async () => {
    const memory = grantedMemory();
    await serviceOver(memory, settingsOf({})).service.create(TEACHER, create(FIXED) as never);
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

describe('the recitation switch’s turn-on (FR-752)', () => {
  it('locks the old recitation packages’ owners in one call, then deactivates them; the ijazah ones untouched', async () => {
    const memory = grantedMemory();
    const old = {
      subject: SUBJECT,
      isProgramme: false as const,
      ...FIXED,
      price_piasters: 240_000 as never,
    };
    const recitation = memory.plant(TEACHER, { ...old, track: 'recitation', isActive: true });
    const other = memory.plant(OTHER_TEACHER, { ...old, track: 'recitation', isActive: true });
    const ijazah = memory.plant(TEACHER, { ...old, track: 'ijazah_track', isActive: true });
    expect(await retirePreProgrammeIjazahPackages(memory, TX, 'recitation')).toBe(2);
    expect(memory.log).toEqual([
      'preProgrammeIjazahOwners:recitation',
      `lockAccounts:${[TEACHER, OTHER_TEACHER].sort().join(',')}`,
      'deactivatePreProgrammeIjazah:recitation',
    ]);
    expect([recitation, other, ijazah].map((id) => memory.held(id).isActive)).toEqual([
      false,
      false,
      true,
    ]);
  });
});

describe('the programme’s availability per track (FR-752)', () => {
  it('reads the recitation track’s own switch, fee and length', async () => {
    const settings = settingsOf({
      ...RECITATION_ON,
      recitation_assessment_duration_minutes: 45,
      assessment_price_piasters: 50_000,
    });
    expect(await programmeAvailabilityOf(settings, 'recitation')).toEqual({
      open: true,
      assessmentPrice_piasters: 30_000,
      assessmentDurationMinutes: 45,
    });
    expect(await programmeAvailabilityOf(settings, 'ijazah_track')).toEqual({
      open: false,
      refusal: 'programme_disabled',
    });
  });
});
