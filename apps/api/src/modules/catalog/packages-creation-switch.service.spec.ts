// 006:T034 of specs/006-programme (B-FA lane k; FR-764; SRS DEC-94's, DEC-110's and DEC-116's notes of
// 2026-12-01; the owner, typed in the implementing session: «… انا عايز زرارين زر بيوقف انشاء باقات مسار
// تسميع جديدة عند فتحه وزر بيوقف انشاء باقات اجازة جديدة عند فتحه …», «ايوة صح»; on the reactivation, «لا
// مينفعش يفتحها», typed in the review session 2026-12-01, which replaced his earlier «موافق عالاتنين»): the
// two switches mean «creating new packages in the track».
//   - off: `teacher.packages.create` in the track is refused CONFLICT `package_creation_off` on `track`,
//     nothing written; the other track creates as before;
//   - on: a create is a programme package; the old shape (count, length, price) is refused in either
//     state, VALIDATION_FAILED on `prices`, before any lock;
//   - every create takes its track's key first, then the account, the application and the subject, and
//     reads the switch after them;
//   - off: the teacher's own inactive package is not reactivated either: refused `package_creation_off`
//     on `isActive`, nothing written, the switch read after the account and the package; on, it is;
//   - `programmeAvailabilityOf` reads no switch: a programme package is shown and booked whatever it
//     says, while the fee is set.
// Over the store held in memory; the race against Postgres is `tests/db-integrity/packages.spec.ts`'.
// Written before the rules, run red first.
import { usdCents } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { MemoryPackages, SUBJECT, TEACHER, TX, withIjazah } from './packages.fixtures.js';
import { PackagesService, programmeAvailabilityOf } from './packages.service.js';
import { bindStandInEgpView, pricingStandIn } from './pricing.fixtures.js';

// 006:T058 (rule d): the availability answers the fee in EGP, at 50 to the dollar.
bindStandInEgpView();

const PRICES = { m30_usd_cents: 400, m45_usd_cents: 560, m60_usd_cents: 700 };

/** Both switches and both fees, each read logged as `read:<key>`. */
function settingsOf(
  values: { readonly ijazah?: 0 | 1; readonly recitation?: 0 | 1 } = {},
  log: string[] = [],
): SettingsReader {
  const stored: Record<string, unknown> = {
    programme_enabled: values.ijazah ?? 1,
    recitation_programme_enabled: values.recitation ?? 1,
    assessment_price_egypt_usd_cents: 1_000,
    assessment_price_usd_cents: 1_000,
    recitation_assessment_price_egypt_usd_cents: 600,
    recitation_assessment_price_usd_cents: 600,
    assessment_duration_minutes: 30,
    recitation_assessment_duration_minutes: 30,
    price_average_min_teachers: 3,
  };
  return {
    read: async (key, schema) => {
      if (!(key in stored)) throw new Error(`no setting ${key} in this spec`);
      log.push(`read:${key}`);
      return schema.parse(stored[key]);
    },
  };
}

function serviceOver(memory: MemoryPackages, settings: SettingsReader) {
  return new PackagesService({
    settings,
    transactions: { run: (work) => work(TX) },
    store: memory,
    use: memory,
    ...pricingStandIn(),
    idempotency: { run: async (_request, effect) => effect(TX) },
  });
}

const create = (track: 'ijazah_track' | 'recitation', change: Record<string, unknown> = {}) => ({
  subjectId: SUBJECT.id,
  track,
  // 003:T135 (rule d): an ijazah-track package names the teacher's approved ijazah.
  ...withIjazah(track),
  usdPrices: PRICES,
  isActive: true,
  idempotencyKey: `spec-creation-${track}`,
  ...change,
});

async function refusedWith(call: Promise<unknown>): Promise<unknown> {
  const thrown: unknown = await call.then(
    () => 'created instead of refused',
    (error: unknown) => error,
  );
  return thrown instanceof DomainError ? { code: thrown.code, details: thrown.details } : thrown;
}

function world(values: { readonly ijazah?: 0 | 1; readonly recitation?: 0 | 1 } = {}) {
  const memory = new MemoryPackages();
  memory.grant(TEACHER, SUBJECT);
  return { memory, service: serviceOver(memory, settingsOf(values, memory.log)) };
}

describe.each([
  ['ijazah_track', { ijazah: 0 }, 'recitation'],
  ['recitation', { recitation: 0 }, 'ijazah_track'],
] as const)('the %s track’s creation switch off (006:T034, FR-764)', (track, off, other) => {
  it('refuses a create in the track package_creation_off, writing nothing', async () => {
    const { memory, service } = world(off);
    for (const isActive of [true, false]) {
      expect(
        await refusedWith(service.create(TEACHER, create(track, { isActive }) as never)),
      ).toEqual({ code: 'CONFLICT', details: [{ path: 'track', code: 'package_creation_off' }] });
    }
    expect(memory.all()).toEqual([]);
  });

  it('leaves the other track creating as before', async () => {
    const { service } = world(off);
    await expect(service.create(TEACHER, create(other) as never)).resolves.toMatchObject({
      track: other,
      isProgramme: true,
    });
  });

  const inactive = (memory: MemoryPackages) =>
    memory.plant(TEACHER, {
      subject: SUBJECT,
      track,
      isProgramme: true,
      usdPrices: {
        m30_usd_cents: usdCents(400),
        m45_usd_cents: usdCents(560),
        m60_usd_cents: usdCents(700),
      },
      oldPrices: null,
      isActive: false,
    });

  it('refuses reactivating the teacher’s own inactive package package_creation_off, nothing written', async () => {
    const { memory, service } = world(off);
    const id = inactive(memory);
    expect(await refusedWith(service.update(TEACHER, { packageId: id, isActive: true }))).toEqual({
      code: 'CONFLICT',
      details: [{ path: 'isActive', code: 'package_creation_off' }],
    });
    expect(memory.held(id).isActive).toBe(false);
    expect(memory.log).not.toContain('change');
  });

  it('reactivates it while the switch is on, the switch read after the account and the package', async () => {
    const { memory, service } = world();
    const id = inactive(memory);
    await expect(service.update(TEACHER, { packageId: id, isActive: true })).resolves.toMatchObject(
      {
        isActive: true,
      },
    );
    const read = memory.log.indexOf(
      `read:${track === 'recitation' ? 'recitation_programme_enabled' : 'programme_enabled'}`,
    );
    expect(read).toBeGreaterThan(memory.log.indexOf(`lockAccount:${TEACHER}`));
    expect(read).toBeGreaterThan(memory.log.indexOf('packageOf'));
  });

  it('still deactivates or re-prices a package while it is off', async () => {
    const { memory, service } = world(off);
    const id = memory.plant(TEACHER, {
      subject: SUBJECT,
      track,
      isProgramme: true,
      usdPrices: {
        m30_usd_cents: usdCents(400),
        m45_usd_cents: usdCents(560),
        m60_usd_cents: usdCents(700),
      },
      oldPrices: null,
      isActive: true,
    });
    await expect(
      service.update(TEACHER, { packageId: id, usdPrices: { ...PRICES, m30_usd_cents: 420 } }),
    ).resolves.toMatchObject({ isActive: true });
    await expect(
      service.update(TEACHER, { packageId: id, isActive: false }),
    ).resolves.toMatchObject({ isActive: false });
  });
});

describe('a create while the switch is on (006:T034, FR-764)', () => {
  it.each(['ijazah_track', 'recitation'] as const)(
    'makes a %s programme package',
    async (track) => {
      const { memory, service } = world();
      await expect(service.create(TEACHER, create(track) as never)).resolves.toMatchObject({
        track,
        isProgramme: true,
        usdPrices: PRICES,
      });
      expect(memory.all()).toHaveLength(1);
    },
  );

  it.each([
    ['on', {}],
    ['off', { ijazah: 0, recitation: 0 }],
  ] as const)(
    'refuses the old shape while the switches are %s, before any lock, writing nothing',
    async (_state, values) => {
      for (const track of ['ijazah_track', 'recitation'] as const) {
        const { memory, service } = world(values);
        const old = {
          subjectId: SUBJECT.id,
          track,
          sessionCount: 4,
          sessionDurationMinutes: 30 as const,
          price_piasters: 90_000,
          isActive: true,
          idempotencyKey: 'spec-creation-old',
        };
        expect(await refusedWith(service.create(TEACHER, old))).toEqual({
          code: 'VALIDATION_FAILED',
          details: [{ path: 'prices', code: 'custom' }],
        });
        expect(memory.all()).toEqual([]);
        expect(memory.log).toEqual([]);
      }
    },
  );

  it.each([
    ['ijazah_track', 'lockProgrammeSwitch', 'programme_enabled', 'assessment_price'],
    [
      'recitation',
      'lockProgrammeSwitch:recitation',
      'recitation_programme_enabled',
      'recitation_assessment_price',
    ],
  ] as const)(
    'takes the %s key first, then the account, the application and the subject, and reads the switch after them',
    async (track, key, switchKey, feeKey) => {
      const { memory, service } = world();
      await service.create(TEACHER, create(track) as never);
      expect(memory.log).toEqual([
        key,
        `lockAccount:${TEACHER}`,
        `lockApplication:${TEACHER}`,
        'holdsSubject',
        `read:${switchKey}`,
        `read:${feeKey}_egypt_usd_cents`,
        `read:${feeKey}_usd_cents`,
        'insert',
      ]);
    },
  );
});

describe('programmeAvailabilityOf reads no creation switch (006:T034, FR-764)', () => {
  it.each(['ijazah_track', 'recitation'] as const)(
    'opens the %s track while its switch is off, the fee set',
    async (track) => {
      const log: string[] = [];
      const availability = await programmeAvailabilityOf(
        settingsOf({ ijazah: 0, recitation: 0 }, log),
        track,
      );
      expect(availability.open).toBe(true);
      expect(log.some((read) => read.endsWith('programme_enabled'))).toBe(false);
    },
  );
});
