// T018 — the teacher's packages (app-surface.md "`teacher.packages` — catalog"; FR-311, FR-312,
// FR-314, FR-315, R-218, PR #109's review M3).
//
// A package is created only on a subject that is one of the teacher's `teacher_subjects`
// (`SUBJECT_NOT_APPROVED`), keyed so a retry answers the first outcome; it is deactivated and
// reactivated freely; once it has an enrollment its track and length stay as they are
// (`PACKAGE_FROZEN`, asked through T020's port) while its count, price and state still change, a
// new price reaching later purchases only since an enrollment keeps its snapshot; another
// teacher's package id answers NOT_FOUND and writes nothing. The list carries `published` as the
// visibility predicate answers it through identity's entry, asked with the session's gender (the
// owner's decision of 2026-11-02), and each package its price per session from `packages/money`,
// its confirmed enrollments and whether it is frozen. Every move locks the teacher's rows before
// it reads what it decides on (T005's rule 1). Over a store held in memory; the queries and the
// locks against Postgres are `tests/db-integrity/packages.spec.ts`'s.
import { money, piasters, usdCents } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  MemoryPackages,
  OTHER_SUBJECT,
  OTHER_TEACHER,
  SUBJECT,
  TEACHER,
  TEACHER_IJAZAH,
  TX,
  withIjazah,
} from './packages.fixtures.js';
import {
  assessmentFeeNow,
  assessmentFeesOf,
  PackagesService,
  programmeAvailabilityOf,
} from './packages.service.js';
import { bindStandInEgpView, pricingStandIn } from './pricing.fixtures.js';

// 006:T058 (rule d): the availability answers the fee in EGP, at 50 to the dollar.
bindStandInEgpView();

const KEY = 'spec-packages-key-0001';
// The session's gender, the teacher's own.
const REQUESTER = 'female' as RequesterGender;

/**
 * 003:T113: the settings the average reads, `price_average_min_teachers` at the seed's 3 unless
 * told; 006:T004: the programme's switch off and the assessment's price unset, as seeded.
 */
function settingsWith(minTeachers: unknown = 3): SettingsReader {
  const seeded: Record<string, unknown> = {
    price_average_min_teachers: minTeachers,
    programme_enabled: 0,
    assessment_price_egypt_usd_cents: 0,
    assessment_price_usd_cents: 0,
    // 006:T028 (rule d; SRS DEC-116): the recitation switch, off as seeded.
    recitation_programme_enabled: 0,
  };
  return {
    read: async (key, schema) => {
      if (!(key in seeded)) throw new Error(`no setting ${key} in this spec`);
      return schema.parse(seeded[key]);
    },
  };
}

function serviceOver(memory: MemoryPackages, settings: SettingsReader = settingsWith()) {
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

const RECITATION = {
  subject: SUBJECT,
  track: 'recitation',
  sessionCount: 3,
  sessionDurationMinutes: 45,
  price_piasters: piasters(100_000),
  isActive: true,
  // 006:T002 (rule d): `PackageRow` names whether it is a programme package.
  isProgramme: false,
} as const;

const POUND_PRICING = {
  egp_rate_e8: 5_000_000_000,
  own: { currency: 'EGP', rate_e8: 5_000_000_000 },
  sharedDiscounts: [],
};

async function codeOf(call: Promise<unknown>): Promise<string> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError)) throw new Error('expected a DomainError');
  return thrown.code;
}

describe('list', () => {
  it('answers the caller’s packages only, each with its price per session, its confirmed enrollments and whether it is frozen', async () => {
    const memory = new MemoryPackages();
    const open = memory.plant(TEACHER, RECITATION);
    const sold = memory.plant(TEACHER, {
      ...RECITATION,
      subject: OTHER_SUBJECT,
      track: 'ijazah_track',
      sessionCount: 8,
      sessionDurationMinutes: 60,
      price_piasters: piasters(160_004),
      isActive: false,
    });
    memory.plant(OTHER_TEACHER, RECITATION);
    memory.enrol(sold, { total: 3, active: 2 });

    const answer = await serviceOver(memory).service.list(TEACHER, REQUESTER);

    expect(answer).toEqual({
      published: false,
      // 006:T058 (rule d): what the editor computes with, the country unknown.
      pricing: POUND_PRICING,
      packages: [
        {
          id: open,
          subject: SUBJECT,
          track: 'recitation',
          sessionCount: 3,
          sessionDurationMinutes: 45,
          price_piasters: 100_000,
          // 100 000 over 3, rounded half up by `packages/money` (R-212).
          perSession_piasters: 33_333,
          isActive: true,
          activeEnrollmentCount: 0,
          frozen: false,
        },
        {
          id: sold,
          subject: OTHER_SUBJECT,
          track: 'ijazah_track',
          sessionCount: 8,
          sessionDurationMinutes: 60,
          price_piasters: 160_004,
          // 20 000.5 rounds up.
          perSession_piasters: 20_001,
          isActive: false,
          activeEnrollmentCount: 2,
          frozen: true,
        },
      ],
    });
  });

  it('answers `published` as the predicate answers it for the teacher, asked with the session’s gender (FR-315)', async () => {
    const memory = new MemoryPackages();
    memory.plant(TEACHER, RECITATION);
    const { service } = serviceOver(memory);
    await expect(service.list(TEACHER, REQUESTER)).resolves.toMatchObject({ published: false });
    memory.publish(TEACHER, 'male');
    await expect(service.list(TEACHER, REQUESTER)).resolves.toMatchObject({ published: false });
    memory.publish(TEACHER, 'female');
    await expect(service.list(TEACHER, REQUESTER)).resolves.toMatchObject({ published: true });
    expect(memory.log.filter((entry) => entry.startsWith('isPublished'))).toEqual([
      'isPublished:female',
      'isPublished:female',
      'isPublished:female',
    ]);
  });

  it('asks the port once for every package, not once per package', async () => {
    const memory = new MemoryPackages();
    memory.plant(TEACHER, RECITATION);
    memory.plant(TEACHER, RECITATION);
    memory.plant(TEACHER, RECITATION);
    await serviceOver(memory).service.list(TEACHER, REQUESTER);
    expect(memory.log.filter((entry) => entry.startsWith('package'))).toEqual([
      'packagesOf',
      'packageEnrollmentCounts',
    ]);
  });

  it('answers an empty list for a teacher with no package', async () => {
    const memory = new MemoryPackages();
    memory.plant(OTHER_TEACHER, RECITATION);
    memory.publish(TEACHER, 'female');
    await expect(serviceOver(memory).service.list(TEACHER, REQUESTER)).resolves.toEqual({
      published: true,
      packages: [],
      // 006:T058 (rule d): what the editor computes with, the country unknown.
      pricing: POUND_PRICING,
    });
  });
});

// 006:T034 (B-FA lane k, rule d; FR-764): every new package is a programme package, so the create's
// cases make one, under the switch on and the fee set; the old shape's own cases are
// `packages-creation-switch.service.spec.ts`'.
const CREATE = {
  subjectId: SUBJECT.id,
  track: 'ijazah_track',
  // 003:T135 (rule d): an ijazah-track package names the teacher's approved ijazah.
  credentialId: TEACHER_IJAZAH.credentialId,
  usdPrices: { m30_usd_cents: 400, m45_usd_cents: 560, m60_usd_cents: 700 },
  isActive: true,
  idempotencyKey: KEY,
} as const;

/** 006:T034 (rule d): the ijazah track's creation switch on and its fee set. */
const creating = (): SettingsReader => programmeSettings({ enabled: 1, fee: 1_000 });

describe('create', () => {
  it('writes the teacher’s package on one of the teacher’s subjects and answers it, neither frozen nor enrolled', async () => {
    const memory = new MemoryPackages();
    memory.grant(TEACHER, SUBJECT);
    const answer = await serviceOver(memory, creating()).service.create(TEACHER, CREATE);

    const [written] = memory.all();
    expect(memory.all()).toHaveLength(1);
    expect(written).toMatchObject({
      teacherUserId: TEACHER,
      subject: SUBJECT,
      track: 'ijazah_track',
      isProgramme: true,
      isActive: true,
    });
    expect(answer).toEqual({
      id: written?.id,
      subject: SUBJECT,
      track: 'ijazah_track',
      isProgramme: true,
      usdPrices: CREATE.usdPrices,
      // 006:T058 (rule d): the published EGP prices, at 50 to the dollar.
      prices: EGP_PRICES,
      isActive: true,
      activeEnrollmentCount: 0,
      frozen: false,
      ijazah: { credentialId: TEACHER_IJAZAH.credentialId },
    });
  });

  it('drafts an inactive package too', async () => {
    const memory = new MemoryPackages();
    memory.grant(TEACHER, SUBJECT);
    await serviceOver(memory, creating()).service.create(TEACHER, { ...CREATE, isActive: false });
    expect(memory.all()[0]?.isActive).toBe(false);
  });

  it('refuses a subject that is not one of the teacher’s SUBJECT_NOT_APPROVED and writes nothing (FR-311)', async () => {
    const memory = new MemoryPackages();
    memory.grant(TEACHER, OTHER_SUBJECT);
    memory.grant(OTHER_TEACHER, SUBJECT);
    expect(await codeOf(serviceOver(memory, creating()).service.create(TEACHER, CREATE))).toBe(
      'SUBJECT_NOT_APPROVED',
    );
    expect(memory.all()).toEqual([]);
  });

  it('keys the write under `teacher.packages.create`, the caller’s, over the input without its key', async () => {
    const memory = new MemoryPackages();
    memory.grant(TEACHER, SUBJECT);
    const { service, keyed } = serviceOver(memory, creating());
    await service.create(TEACHER, CREATE);
    const { idempotencyKey: _key, ...input } = CREATE;
    expect(keyed).toEqual([
      { scope: 'teacher.packages.create', key: KEY, actorId: TEACHER, input },
    ]);
  });

  it('locks the teacher’s account, then the application, and only then reads the subject (T005)', async () => {
    const memory = new MemoryPackages();
    memory.grant(TEACHER, SUBJECT);
    await serviceOver(memory, creating()).service.create(TEACHER, CREATE);
    expect(memory.log).toEqual([
      // 006:T034 (FR-764): every create takes its track's switch key first.
      'lockProgrammeSwitch',
      `lockAccount:${TEACHER}`,
      `lockApplication:${TEACHER}`,
      'holdsSubject',
      'insert',
    ]);
  });
});

describe('update', () => {
  it('answers another teacher’s package id NOT_FOUND and writes nothing (M3)', async () => {
    const memory = new MemoryPackages();
    const theirs = memory.plant(OTHER_TEACHER, RECITATION);
    const before = memory.held(theirs);
    const { service } = serviceOver(memory);
    for (const change of [
      { price_piasters: 1 },
      { isActive: false },
      { track: 'ijazah_track' as const, sessionDurationMinutes: 60 as const },
      {},
    ]) {
      expect(await codeOf(service.update(TEACHER, { packageId: theirs, ...change }))).toBe(
        'NOT_FOUND',
      );
    }
    expect(memory.held(theirs)).toEqual(before);
    expect(memory.log).not.toContain('change');
    expect(memory.log).not.toContain('packageHasEnrollment');
  });

  it('answers an id that names no package NOT_FOUND', async () => {
    const memory = new MemoryPackages();
    memory.plant(TEACHER, RECITATION);
    expect(
      await codeOf(
        serviceOver(memory).service.update(TEACHER, {
          packageId: '0199d0a0-0000-7000-8000-0000000000ff',
          isActive: false,
        }),
      ),
    ).toBe('NOT_FOUND');
  });

  // 003:T135 (rule d; Q-A4 (a)): a recitation package never moves onto the ijazah track, so the
  // old-style ijazah-track package is turned to recitation instead.
  it('changes every field of a package with no enrollment and answers it', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, { ...RECITATION, track: 'ijazah_track' });
    const answer = await serviceOver(memory).service.update(TEACHER, {
      packageId: id,
      track: 'recitation',
      sessionCount: 10,
      sessionDurationMinutes: 60,
      price_piasters: 250_000,
      isActive: false,
    });
    expect(answer).toEqual({
      id,
      subject: SUBJECT,
      track: 'recitation',
      sessionCount: 10,
      sessionDurationMinutes: 60,
      price_piasters: 250_000,
      perSession_piasters: 25_000,
      isActive: false,
      activeEnrollmentCount: 0,
      frozen: false,
    });
    expect(memory.held(id)).toMatchObject({ track: 'recitation', sessionDurationMinutes: 60 });
  });

  // 006:T034 (B-FA lane k, rule d; FR-764): a programme package under its creation switch on, since an
  // old-style one is no longer reactivated and the switch off refuses a reactivation.
  it('deactivates and reactivates a package, enrolled or not (FR-314)', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, { ...PROGRAMME });
    memory.enrol(id, { total: 1, active: 1 });
    const { service } = serviceOver(memory, programmeSettings({ enabled: 1, fee: 1_000 }));
    await expect(
      service.update(TEACHER, { packageId: id, isActive: false }),
    ).resolves.toMatchObject({ isActive: false, frozen: true, activeEnrollmentCount: 1 });
    await expect(service.update(TEACHER, { packageId: id, isActive: true })).resolves.toMatchObject(
      {
        isActive: true,
      },
    );
  });

  it('refuses a new track or a new length once the package has an enrollment PACKAGE_FROZEN, and writes nothing (FR-312)', async () => {
    const memory = new MemoryPackages();
    // 003:T135 (rule d; Q-A4 (a)): the old-style ijazah-track package, its track turned to recitation.
    const id = memory.plant(TEACHER, { ...RECITATION, track: 'ijazah_track' });
    // A cancelled enrollment freezes it as well: the port counts every status.
    memory.enrol(id, { total: 1, active: 0 });
    const before = memory.held(id);
    const { service } = serviceOver(memory);
    for (const change of [
      { track: 'recitation' as const },
      { sessionDurationMinutes: 60 as const },
      { track: 'recitation' as const, price_piasters: 5 },
    ]) {
      expect(await codeOf(service.update(TEACHER, { packageId: id, ...change }))).toBe(
        'PACKAGE_FROZEN',
      );
    }
    expect(memory.held(id)).toEqual(before);
    expect(memory.log).not.toContain('change');
  });

  it('takes the same track and length on a frozen package as no change', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, RECITATION);
    memory.enrol(id, { total: 2, active: 2 });
    await expect(
      serviceOver(memory).service.update(TEACHER, {
        packageId: id,
        track: 'recitation',
        sessionDurationMinutes: 45,
        price_piasters: 120_000,
      }),
    ).resolves.toMatchObject({ track: 'recitation', price_piasters: 120_000 });
  });

  it('changes a frozen package’s price, count and state: the new price is the package’s, for later purchases (FR-312)', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, RECITATION);
    memory.enrol(id, { total: 1, active: 1 });
    const answer = await serviceOver(memory).service.update(TEACHER, {
      packageId: id,
      sessionCount: 5,
      price_piasters: 150_000,
      isActive: false,
    });
    expect(answer).toMatchObject({
      sessionCount: 5,
      price_piasters: 150_000,
      perSession_piasters: 30_000,
      isActive: false,
      frozen: true,
      activeEnrollmentCount: 1,
    });
    expect(memory.held(id)).toMatchObject({ track: 'recitation', sessionDurationMinutes: 45 });
  });

  it('locks the teacher’s account before it reads the package and asks whether it is enrolled (T005)', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, RECITATION);
    await serviceOver(memory).service.update(TEACHER, {
      packageId: id,
      sessionDurationMinutes: 60,
    });
    expect(memory.log.slice(0, 3)).toEqual([
      `lockAccount:${TEACHER}`,
      'packageOf',
      'packageHasEnrollment',
    ]);
    expect(memory.log).toContain('change');
  });
});

describe("averagePrice (003:T113; SRS DEC-88, FR-PROFILE-2 as amended): the editor's average-price hint", () => {
  const PEERS = [
    OTHER_TEACHER,
    '0199d0a0-0000-7000-8000-0000000000d3',
    '0199d0a0-0000-7000-8000-0000000000d4',
  ];
  const ASKED = { track: 'recitation', sessionDurationMinutes: 45 } as const;

  /** 006:T058 (rule d): a published teacher's package on the track, its 45 minutes in US cents. */
  const at45 = (cents: number) =>
    ({
      ...PROGRAMME,
      track: 'recitation',
      usdPrices: { ...PRICES, m45_usd_cents: usdCents(cents) },
    }) as const;
  function peer(memory: MemoryPackages, teacherUserId: string, cents: number) {
    memory.publish(teacherUserId, REQUESTER);
    memory.plant(teacherUserId, at45(cents));
  }
  /** The average in US cents and, the country unknown, in EGP at 50 to the dollar. */
  // 002:T220: with the fewest teachers it asks for, in every answer.
  const averageOf = (cents: number, inPounds: number, minTeachers = 3) => ({
    minTeachers,
    averagePerSession_usd_cents: cents,
    averageEquivalent: money('EGP', inPounds),
    averagePerSession_piasters: inPounds,
  });

  it('averages the price per session of three teachers, rounded half up to the cent', async () => {
    const memory = new MemoryPackages();
    // 667, 600 and 901: 2 168 over 3 is 722.67.
    peer(memory, PEERS[0] ?? '', 667);
    peer(memory, PEERS[1] ?? '', 600);
    peer(memory, PEERS[2] ?? '', 901);
    const { service } = serviceOver(memory);

    expect(await service.averagePrice(TEACHER, REQUESTER, ASKED)).toEqual(averageOf(723, 36_150));
  });

  it('answers nothing when fewer than three teachers have one, however many packages they have', async () => {
    const memory = new MemoryPackages();
    peer(memory, PEERS[0] ?? '', 667);
    peer(memory, PEERS[0] ?? '', 600);
    peer(memory, PEERS[1] ?? '', 600);
    peer(memory, PEERS[1] ?? '', 600);
    const { service } = serviceOver(memory);

    expect(await service.averagePrice(TEACHER, REQUESTER, ASKED)).toEqual({ minTeachers: 3 });
  });

  it('reads the fewest teachers from price_average_min_teachers at each request: two are enough when it says 2', async () => {
    const memory = new MemoryPackages();
    // 667 and 600: 1 267 over 2 is 633.5, rounded half up.
    peer(memory, PEERS[0] ?? '', 667);
    peer(memory, PEERS[1] ?? '', 600);

    expect(
      await serviceOver(memory, settingsWith(2)).service.averagePrice(TEACHER, REQUESTER, ASKED),
    ).toEqual(averageOf(634, 31_700, 2));
    expect(await serviceOver(memory).service.averagePrice(TEACHER, REQUESTER, ASKED)).toEqual({
      minTeachers: 3,
    });
  });

  it("refuses a setting of 1, which would show one teacher's own price (the bound is 2, DEC-88)", async () => {
    const memory = new MemoryPackages();
    peer(memory, PEERS[0] ?? '', 667);
    await expect(
      serviceOver(memory, settingsWith(1)).service.averagePrice(TEACHER, REQUESTER, ASKED),
    ).rejects.toThrow();
  });

  it('fails closed on a setting outside 2 to 100: the read is refused', async () => {
    const memory = new MemoryPackages();
    peer(memory, PEERS[0] ?? '', 667);
    for (const bad of [0, 101, 2.5]) {
      await expect(
        serviceOver(memory, settingsWith(bad)).service.averagePrice(TEACHER, REQUESTER, ASKED),
        String(bad),
      ).rejects.toThrow();
    }
  });

  it("counts only teachers the predicate shows a student of the session's gender", async () => {
    const memory = new MemoryPackages();
    peer(memory, PEERS[0] ?? '', 667);
    peer(memory, PEERS[1] ?? '', 600);
    // The third is shown to the other gender only.
    memory.publish(PEERS[2] ?? '', 'male');
    memory.plant(PEERS[2] ?? '', at45(901));
    const { service } = serviceOver(memory);

    expect(await service.averagePrice(TEACHER, REQUESTER, ASKED)).toEqual({ minTeachers: 3 });
    expect(memory.log).toContain('visibleTeacherIds:female');
  });
});

// 006:T002 (SRS DEC-110, FR-PROFILE-3 as amended; spec.md FR-701's note; the note under T002,
// Q-3 (a)(a)): while `programme_enabled` is on, an old-style ijazah-track package (one made before
// the programme, `is_programme = false`) is not reactivated: CONFLICT with the detail code
// `programme_switch_on`, nothing written. The switch is read after the account's lock, the lock
// the switch's turn-on takes on that teacher too (`retirePreProgrammeIjazahPackages`). Deactivating
// it, any other edit of it, and reactivating a recitation or a programme package stay as today;
// with the switch off the teacher reactivates by hand (DEC-110).
describe('update while the programme’s switch is on (006:T002, DEC-110)', () => {
  const OLD_IJAZAH = {
    ...RECITATION,
    track: 'ijazah_track',
    sessionCount: 8,
    sessionDurationMinutes: 60,
    isActive: false,
  } as const;

  /** The switch at on (1) or off (0), each read logged in the store's log, in order. */
  function switchAt(memory: MemoryPackages, value: 0 | 1): SettingsReader {
    return {
      read: async (key, schema) => {
        // 006:T028 (rule d; SRS DEC-116): the recitation switch is read for a recitation package,
        // off here.
        if (key === 'recitation_programme_enabled') {
          memory.log.push('read:recitation_programme_enabled');
          return schema.parse(0);
        }
        if (key !== 'programme_enabled') throw new Error(`no setting ${key} in this spec`);
        memory.log.push('read:programme_enabled');
        return schema.parse(value);
      },
    };
  }

  async function refusalOf(call: Promise<unknown>): Promise<unknown> {
    return call.then(
      () => undefined,
      (error: unknown) => error,
    );
  }

  it('refuses reactivating an old-style ijazah package CONFLICT programme_switch_on, and writes nothing', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, OLD_IJAZAH);
    const before = memory.held(id);
    const thrown = await refusalOf(
      serviceOver(memory, switchAt(memory, 1)).service.update(TEACHER, {
        packageId: id,
        isActive: true,
      }),
    );
    expect(thrown).toBeInstanceOf(DomainError);
    expect(thrown).toMatchObject({
      code: 'CONFLICT',
      details: [{ path: 'isActive', code: 'programme_switch_on' }],
    });
    expect(memory.held(id)).toEqual(before);
    expect(memory.log).not.toContain('change');
  });

  it('refuses it with the price changed beside it too, writing neither', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, OLD_IJAZAH);
    const before = memory.held(id);
    const thrown = await refusalOf(
      serviceOver(memory, switchAt(memory, 1)).service.update(TEACHER, {
        packageId: id,
        isActive: true,
        price_piasters: 1_000,
      }),
    );
    expect(thrown).toMatchObject({ details: [{ code: 'programme_switch_on' }] });
    expect(memory.held(id)).toEqual(before);
  });

  it('reads the switch after the account’s lock and the package’s read', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, OLD_IJAZAH);
    await refusalOf(
      serviceOver(memory, switchAt(memory, 1)).service.update(TEACHER, {
        packageId: id,
        isActive: true,
      }),
    );
    expect(memory.log.slice(0, 5)).toEqual([
      // 006:T004 (the owner's «موافق على التلاتة (أ)»): a reactivation takes the switch's key first;
      // 006:T028 (rule d): both tracks' keys, the ijazah track's first.
      'lockProgrammeSwitch',
      'lockProgrammeSwitch:recitation',
      `lockAccount:${TEACHER}`,
      'packageOf',
      'read:programme_enabled',
    ]);
  });

  // 006:T034 (B-FA lane k, rule d; FR-764; the owner's «لا مينفعش يفتحها», 2026-12-01): the switch off
  // refuses a reactivation too; DEC-110's «by hand» reactivation is gone.
  it('refuses reactivating it while the switch is off too, package_creation_off (006:T034)', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, OLD_IJAZAH);
    const thrown = await refusalOf(
      serviceOver(memory, switchAt(memory, 0)).service.update(TEACHER, {
        packageId: id,
        isActive: true,
      }),
    );
    expect(thrown).toMatchObject({
      code: 'CONFLICT',
      details: [{ path: 'isActive', code: 'package_creation_off' }],
    });
    expect(memory.held(id).isActive).toBe(false);
  });

  // PR #156 r1 nit: the rule reads the package the edit leaves, not the one it found.
  // 006:T028 (rule d; SRS DEC-116): the recitation switch is read, off here; the ijazah one is not.
  // 006:T034 (rule d; FR-764): an old-style recitation package is refused under the recitation switch
  // (off here) and never reads the ijazah one.
  it('refuses activating an old-style ijazah package turned to recitation in the same edit, reading no ijazah switch', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, OLD_IJAZAH);
    const thrown = await refusalOf(
      serviceOver(memory, switchAt(memory, 1)).service.update(TEACHER, {
        packageId: id,
        track: 'recitation',
        isActive: true,
      }),
    );
    expect(thrown).toMatchObject({ code: 'CONFLICT' });
    expect(memory.held(id).isActive).toBe(false);
    expect(memory.log).not.toContain('read:programme_enabled');
  });

  it('refuses reactivating an old-style recitation package, reading no ijazah switch', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, { ...RECITATION, isActive: false });
    const thrown = await refusalOf(
      serviceOver(memory, switchAt(memory, 1)).service.update(TEACHER, {
        packageId: id,
        isActive: true,
      }),
    );
    expect(thrown).toMatchObject({ code: 'CONFLICT' });
    expect(memory.log).not.toContain('read:programme_enabled');
  });

  it('reactivates a programme package while the switch is on', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, { ...PROGRAMME, isActive: false });
    // 006:T004 (Q-5 (a)): its activation reads the assessment's price too, set here.
    await expect(
      serviceOver(memory, programmeSettings({ enabled: 1, fee: 1_000 })).service.update(TEACHER, {
        packageId: id,
        isActive: true,
      }),
    ).resolves.toMatchObject({ isActive: true });
  });

  it('lets an old-style ijazah package be deactivated or re-priced while the switch is on', async () => {
    const memory = new MemoryPackages();
    const active = memory.plant(TEACHER, { ...OLD_IJAZAH, isActive: true });
    const inactive = memory.plant(TEACHER, OLD_IJAZAH);
    const { service } = serviceOver(memory, switchAt(memory, 1));
    await expect(
      service.update(TEACHER, { packageId: active, isActive: false }),
    ).resolves.toMatchObject({ isActive: false });
    await expect(
      service.update(TEACHER, { packageId: inactive, price_piasters: 120_000 }),
    ).resolves.toMatchObject({ isActive: false, price_piasters: 120_000 });
    // An active one asked to stay active is no reactivation.
    const stays = memory.plant(TEACHER, { ...OLD_IJAZAH, isActive: true });
    await expect(
      service.update(TEACHER, { packageId: stays, isActive: true }),
    ).resolves.toMatchObject({ isActive: true });
  });
});

// 006:T002 (Q-3 (a)(a), DEC-110): the switch's turn-on deactivates every old-style ijazah package,
// on the change's transaction: the owners' accounts locked first, in one call, then the one update;
// the count answered for the audit entry and the log line. The query's filter is
// `tests/db-integrity/packages.spec.ts`'s.
// 006:T002's `retirePreProgrammeIjazahPackages` cases are removed with it (006:T034, B-FA lane k, rule
// d; FR-764; SRS DEC-110's note: a switch's turn-on deactivates nothing).

// 006:T004 (R-503, FR-704; Q-5 (a)): a programme package, its three session prices and none of the
// old three, answered as the contract's programme member.
const PRICES = {
  m30_usd_cents: usdCents(400),
  m45_usd_cents: usdCents(560),
  m60_usd_cents: usdCents(700),
} as const;
const PROGRAMME = {
  subject: SUBJECT,
  track: 'ijazah_track',
  isProgramme: true,
  usdPrices: PRICES,
  oldPrices: null,
  isActive: true,
} as const;
const EGP_PRICES = { m30_piasters: 20_000, m45_piasters: 28_000, m60_piasters: 35_000 };
const PLAIN_PRICES = { m30_usd_cents: 400, m45_usd_cents: 560, m60_usd_cents: 700 };

describe('programme packages (006:T004)', () => {
  it('lists a programme package with its three prices, enrolled and frozen as any other', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, PROGRAMME);
    memory.enrol(id, { total: 2, active: 1 });
    await expect(serviceOver(memory).service.list(TEACHER, REQUESTER)).resolves.toEqual({
      published: false,
      packages: [
        {
          id,
          subject: SUBJECT,
          track: 'ijazah_track',
          isProgramme: true,
          usdPrices: PLAIN_PRICES,
          prices: EGP_PRICES,
          // 006:T058 (rule d): the country is unknown, so the pound.
          equivalents: {
            m30: money('EGP', 20_000),
            m45: money('EGP', 28_000),
            m60: money('EGP', 35_000),
          },
          isActive: true,
          activeEnrollmentCount: 1,
          frozen: true,
        },
      ],
      pricing: POUND_PRICING,
    });
  });

  it('creates a programme package with its three prices and no count, length or total', async () => {
    const memory = new MemoryPackages();
    memory.grant(TEACHER, SUBJECT);
    const answer = await serviceOver(
      memory,
      programmeSettings({ enabled: 1, fee: 1_000 }),
    ).service.create(TEACHER, {
      subjectId: SUBJECT.id,
      track: 'ijazah_track',
      ...withIjazah('ijazah_track'),
      usdPrices: PLAIN_PRICES,
      isActive: true,
      idempotencyKey: KEY,
    });
    const [written] = memory.all();
    // 003:T135 (rule d): naming the teacher's ijazah.
    expect(written).toStrictEqual({
      ...PROGRAMME,
      ijazah: TEACHER_IJAZAH,
      id: written?.id,
      teacherUserId: TEACHER,
    });
    expect(answer).toEqual({
      ijazah: { credentialId: TEACHER_IJAZAH.credentialId },
      id: written?.id,
      subject: SUBJECT,
      track: 'ijazah_track',
      isProgramme: true,
      usdPrices: PLAIN_PRICES,
      prices: EGP_PRICES,
      isActive: true,
      activeEnrollmentCount: 0,
      frozen: false,
    });
  });
});

/**
 * 006:T004: the programme's settings: the switch, the assessment's price (0 unset) and length,
 * each read logged as `read:<key>`; `price_average_min_teachers` at 3.
 */
function programmeSettings(
  values: { readonly enabled: 0 | 1; readonly fee: number; readonly length?: number },
  log: string[] = [],
): SettingsReader {
  const stored: Record<string, unknown> = {
    programme_enabled: values.enabled,
    assessment_price_egypt_usd_cents: values.fee,
    assessment_price_usd_cents: values.fee,
    assessment_duration_minutes: values.length ?? 30,
    price_average_min_teachers: 3,
    // 006:T028 (rule d; SRS DEC-116): the recitation track's own switch and fee, off and unset.
    recitation_programme_enabled: 0,
    recitation_assessment_price_egypt_usd_cents: 0,
    recitation_assessment_price_usd_cents: 0,
  };
  return {
    read: async (key, schema) => {
      if (!(key in stored)) throw new Error(`no setting ${key} in this spec`);
      log.push(`read:${key}`);
      return schema.parse(stored[key]);
    },
  };
}

describe('programmeAvailabilityOf (006:T004, Q-5 (a)): whether a programme package may be shown and booked', () => {
  // 006:T034 (B-FA lane k, rule d; FR-764): the switch is creation's now and is not read here.
  it('is open while the fee is above 0, with the fee and the assessment’s length, the switch unread', async () => {
    for (const enabled of [1, 0] as const) {
      const log: string[] = [];
      await expect(
        programmeAvailabilityOf(programmeSettings({ enabled, fee: 1_000, length: 45 }, log)),
      ).resolves.toStrictEqual({
        open: true,
        assessmentPrice_piasters: piasters(50_000),
        assessmentFees: { egypt_usd_cents: 1_000, abroad_usd_cents: 1_000 },
        assessmentDurationMinutes: 45,
      });
      expect(log).toEqual([
        'read:assessment_price_egypt_usd_cents',
        'read:assessment_price_usd_cents',
        'read:assessment_duration_minutes',
      ]);
    }
  });

  it('is closed `assessment_fee_unset` while the fee is 0', async () => {
    await expect(
      programmeAvailabilityOf(programmeSettings({ enabled: 1, fee: 0 })),
    ).resolves.toStrictEqual({ open: false, refusal: 'assessment_fee_unset' });
  });
});

/** The refusal's code and details, or what else the call ended with. */
async function refusedWith(call: Promise<unknown>): Promise<unknown> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  return thrown instanceof DomainError ? { code: thrown.code, details: thrown.details } : thrown;
}

const conflict = (path: string, code: string) => ({ code: 'CONFLICT', details: [{ path, code }] });
const shape = (path: string) => ({
  code: 'VALIDATION_FAILED',
  details: [{ path, code: 'custom' }],
});

const PROGRAMME_CREATE = {
  subjectId: SUBJECT.id,
  track: 'ijazah_track',
  // 003:T135 (rule d).
  credentialId: TEACHER_IJAZAH.credentialId,
  usdPrices: PLAIN_PRICES,
  isActive: true,
  idempotencyKey: KEY,
} as const;

/** 003:T135 (rule d): `PROGRAMME_CREATE` on the recitation track, naming no ijazah. */
const { credentialId: _ijazah, ...PROGRAMME_FIELDS } = PROGRAMME_CREATE;
const RECITATION_CREATE = { ...PROGRAMME_FIELDS, track: 'recitation' } as const;

// 006:T004 (Q-B2 settled, SRS DEC-110; Q-5 (a)): a programme package is created or activated only
// while the assessment's price is above 0; a draft is allowed. 006:T034 (B-FA lane k, rule d;
// FR-764): the switch is «creating new packages»: off refuses a create `package_creation_off`, and the
// old shape is refused on `prices` in either state.
describe('create under the programme’s switch (006:T004)', () => {
  it('refuses an active programme package while the assessment’s price is 0, assessment_fee_unset, writing nothing', async () => {
    const memory = new MemoryPackages();
    memory.grant(TEACHER, SUBJECT);
    const { service } = serviceOver(memory, programmeSettings({ enabled: 1, fee: 0 }));
    expect(await refusedWith(service.create(TEACHER, PROGRAMME_CREATE))).toEqual(
      conflict('isActive', 'assessment_fee_unset'),
    );
    expect(memory.all()).toEqual([]);
  });

  it('drafts a programme package while the assessment’s price is 0', async () => {
    const memory = new MemoryPackages();
    memory.grant(TEACHER, SUBJECT);
    const { service } = serviceOver(memory, programmeSettings({ enabled: 1, fee: 0 }));
    await expect(
      service.create(TEACHER, { ...PROGRAMME_CREATE, isActive: false }),
    ).resolves.toMatchObject({ isProgramme: true, isActive: false });
  });

  it('refuses a programme package while the switch is off, package_creation_off, writing nothing', async () => {
    const memory = new MemoryPackages();
    memory.grant(TEACHER, SUBJECT);
    const { service } = serviceOver(memory, programmeSettings({ enabled: 0, fee: 1_000 }));
    for (const isActive of [true, false]) {
      expect(await refusedWith(service.create(TEACHER, { ...PROGRAMME_CREATE, isActive }))).toEqual(
        conflict('track', 'package_creation_off'),
      );
    }
    expect(memory.all()).toEqual([]);
  });

  it('refuses the old shape on prices whatever the switch, writing nothing', async () => {
    const OLD = {
      subjectId: SUBJECT.id,
      track: 'ijazah_track',
      sessionCount: 4,
      sessionDurationMinutes: 30,
      price_piasters: 90_000,
      isActive: true,
      idempotencyKey: KEY,
    } as const;
    for (const enabled of [1, 0] as const) {
      const memory = new MemoryPackages();
      memory.grant(TEACHER, SUBJECT);
      const { service } = serviceOver(memory, programmeSettings({ enabled, fee: 1_000 }));
      expect(await refusedWith(service.create(TEACHER, OLD))).toEqual(shape('prices'));
      expect(memory.all()).toEqual([]);
    }
  });

  // 006:T028 (rule d; SRS DEC-116): a recitation package reads its own track's switch only.
  // 006:T034 (rule d): the track's key first, as every create takes it.
  it('reads the switch after the locks and the subject, and the recitation switch only for a recitation package', async () => {
    const memory = new MemoryPackages();
    memory.grant(TEACHER, SUBJECT);
    const settings = programmeSettings({ enabled: 1, fee: 1_000 }, memory.log);
    await serviceOver(memory, settings).service.create(TEACHER, PROGRAMME_CREATE);
    expect(memory.log).toEqual([
      'lockProgrammeSwitch',
      `lockAccount:${TEACHER}`,
      `lockApplication:${TEACHER}`,
      'holdsSubject',
      'read:programme_enabled',
      'read:assessment_price_egypt_usd_cents',
      'read:assessment_price_usd_cents',
      'insert',
    ]);
    const log: string[] = [];
    const recitation = new MemoryPackages();
    recitation.grant(TEACHER, SUBJECT);
    // The recitation track's creation is off in these settings: its own switch read, then refused.
    expect(
      await refusedWith(
        serviceOver(recitation, programmeSettings({ enabled: 1, fee: 0 }, log)).service.create(
          TEACHER,
          RECITATION_CREATE,
        ),
      ),
    ).toEqual(conflict('track', 'package_creation_off'));
    expect(log).toEqual(['read:recitation_programme_enabled']);
  });

  // Q-D1 (a) (the owner, 2026-11-22): the switch's key before any row lock. 006:T034 (rule d;
  // FR-764): every create takes it, the switch read under it, so a switch-off never crosses a create.
  it('takes the switch’s key first, before the locks, and reads the switch after them', async () => {
    const memory = new MemoryPackages();
    memory.grant(TEACHER, SUBJECT);
    const settings = programmeSettings({ enabled: 0, fee: 0 }, memory.log);
    expect(
      await refusedWith(serviceOver(memory, settings).service.create(TEACHER, CREATE)),
    ).toEqual(conflict('track', 'package_creation_off'));
    expect(memory.log).toEqual([
      'lockProgrammeSwitch',
      `lockAccount:${TEACHER}`,
      `lockApplication:${TEACHER}`,
      'holdsSubject',
      'read:programme_enabled',
    ]);
  });

  // 006:T028 (rule d; SRS DEC-116): a recitation package takes its own track's key
  // (`packages-recitation.service.spec.ts`), never the ijazah track's.
  it('takes no ijazah switch key for a recitation package', async () => {
    const memory = new MemoryPackages();
    memory.grant(TEACHER, SUBJECT);
    // The recitation creation is off in these settings: refused, after its own key.
    await refusedWith(
      serviceOver(memory, programmeSettings({ enabled: 1, fee: 1_000 })).service.create(TEACHER, {
        ...RECITATION_CREATE,
      }),
    );
    expect(memory.log[0]).toBe('lockProgrammeSwitch:recitation');
    expect(memory.log).not.toContain('lockProgrammeSwitch');
  });
});

// 006:T004 (the owner's «موافق على التلاتة (أ)», 2026-11-22): an edit whose input could give an
// old-style ijazah-track package (its track turned to `ijazah_track` without prices, or `isActive`
// set) takes the switch's key before the account's lock, as a create does; any other edit none.
describe('update and the switch’s key (006:T004)', () => {
  it('takes the switch’s key first, before the account, for a turn to the ijazah track without prices', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, RECITATION);
    // 003:T135 (rule d; Q-A4 (a)): the turn is refused once the package is read; the keys first all the same.
    await serviceOver(memory)
      .service.update(TEACHER, { packageId: id, track: 'ijazah_track' })
      .catch(() => undefined);
    expect(memory.log.slice(0, 2)).toEqual(['lockProgrammeSwitch', `lockAccount:${TEACHER}`]);
  });

  it('takes it first for a reactivation', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, { ...RECITATION, track: 'ijazah_track', isActive: false });
    // 006:T034 (rule d): refused under the switch off; the keys are taken first all the same.
    await serviceOver(memory)
      .service.update(TEACHER, { packageId: id, isActive: true })
      .catch(() => undefined);
    // 006:T028 (rule d): a reactivation takes both tracks' keys, the ijazah track's first.
    expect(memory.log.slice(0, 3)).toEqual([
      'lockProgrammeSwitch',
      'lockProgrammeSwitch:recitation',
      `lockAccount:${TEACHER}`,
    ]);
  });

  it('takes none for a price, a deactivation, a count or a turn with prices', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, RECITATION);
    const { service } = serviceOver(memory, programmeSettings({ enabled: 1, fee: 1_000 }));
    await service.update(TEACHER, { packageId: id, price_piasters: 90_000 });
    await service.update(TEACHER, { packageId: id, sessionCount: 5 });
    await service.update(TEACHER, { packageId: id, isActive: false });
    // 003:T135 (rule d; Q-A4 (a)): the turn is refused, after taking no key.
    await service
      .update(TEACHER, {
        packageId: id,
        track: 'ijazah_track',
        usdPrices: PLAIN_PRICES,
        isActive: false,
      })
      .catch(() => undefined);
    expect(memory.log).not.toContain('lockProgrammeSwitch');
  });
});

describe('update of a programme package and to one (006:T004)', () => {
  const OPEN = { enabled: 1, fee: 1_000 } as const;
  const NEW_PRICES = { m30_usd_cents: 420, m45_usd_cents: 580, m60_usd_cents: 720 };

  it('changes a programme package’s three prices', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, PROGRAMME);
    await expect(
      serviceOver(memory, programmeSettings(OPEN)).service.update(TEACHER, {
        packageId: id,
        usdPrices: NEW_PRICES,
      }),
    ).resolves.toMatchObject({ isProgramme: true, usdPrices: NEW_PRICES });
  });

  it('refuses activating a programme package while the assessment’s price is 0, assessment_fee_unset, writing nothing', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, { ...PROGRAMME, isActive: false });
    const { service } = serviceOver(memory, programmeSettings({ enabled: 1, fee: 0 }));
    expect(await refusedWith(service.update(TEACHER, { packageId: id, isActive: true }))).toEqual(
      conflict('isActive', 'assessment_fee_unset'),
    );
    expect(memory.held(id).isActive).toBe(false);
    expect(memory.log).not.toContain('change');
  });

  it('re-prices or deactivates an active programme package while the price is 0: no activation', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, PROGRAMME);
    const { service } = serviceOver(memory, programmeSettings({ enabled: 1, fee: 0 }));
    await expect(
      service.update(TEACHER, { packageId: id, usdPrices: NEW_PRICES, isActive: true }),
    ).resolves.toMatchObject({ isActive: true, usdPrices: NEW_PRICES });
    await expect(
      service.update(TEACHER, { packageId: id, isActive: false }),
    ).resolves.toMatchObject({ isActive: false });
  });

  it('refuses a count, a length, a total or another track on a programme package, writing nothing', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, PROGRAMME);
    const { service } = serviceOver(memory, programmeSettings(OPEN));
    expect(await refusedWith(service.update(TEACHER, { packageId: id, sessionCount: 4 }))).toEqual(
      shape('sessionCount'),
    );
    expect(
      await refusedWith(service.update(TEACHER, { packageId: id, sessionDurationMinutes: 45 })),
    ).toEqual(shape('sessionDurationMinutes'));
    expect(
      await refusedWith(service.update(TEACHER, { packageId: id, price_piasters: 90_000 })),
    ).toEqual(shape('price_piasters'));
    expect(
      await refusedWith(service.update(TEACHER, { packageId: id, track: 'recitation' })),
    ).toEqual(shape('track'));
    expect(memory.log).not.toContain('change');
  });

  it('refuses three prices on a package with a count, its track unchanged, writing nothing', async () => {
    const memory = new MemoryPackages();
    const id = memory.plant(TEACHER, { ...RECITATION, track: 'ijazah_track' });
    const { service } = serviceOver(memory, programmeSettings(OPEN));
    expect(
      await refusedWith(service.update(TEACHER, { packageId: id, usdPrices: NEW_PRICES })),
    ).toEqual(shape('usdPrices'));
    expect(memory.log).not.toContain('change');
  });

  // 003:T135 (rule d; the owner's Q-A4 (a), 2026-12-14): a recitation package never moves onto the
  // ijazah track, which names an ijazah, so 006:T028's turn of a recitation package to a programme
  // package is refused under every switch and price, before the freeze, and writes nothing.
  it('refuses turning a recitation package onto the ijazah track, with prices or without, switch on or off, enrolled or not', async () => {
    for (const values of [OPEN, { enabled: 0, fee: 1_000 }, { enabled: 1, fee: 0 }] as const) {
      const memory = new MemoryPackages();
      const id = memory.plant(TEACHER, RECITATION);
      const enrolled = memory.plant(TEACHER, RECITATION);
      memory.enrol(enrolled, { total: 1, active: 1 });
      const { service } = serviceOver(memory, programmeSettings(values));
      for (const packageId of [id, enrolled]) {
        for (const turn of [
          {},
          { usdPrices: NEW_PRICES },
          { usdPrices: NEW_PRICES, isActive: false },
        ]) {
          expect(
            await refusedWith(
              service.update(TEACHER, { packageId, track: 'ijazah_track', ...turn }),
            ),
          ).toEqual(shape('track'));
        }
      }
      expect(memory.held(id)).toMatchObject({ track: 'recitation', isProgramme: false });
      expect(memory.log).not.toContain('change');
    }
  });
});

// 006:T004 (SRS DEC-88 as amended, FR-704a): on the ijazah track the average is taken per length,
// a programme package counted by its price of that length, beside the other packages of that length.
describe('averagePrice over programme packages (006:T004)', () => {
  it('counts each programme package by its price of the asked length', async () => {
    const memory = new MemoryPackages();
    const peers = [
      OTHER_TEACHER,
      '0199d0a0-0000-7000-8000-0000000000d3',
      '0199d0a0-0000-7000-8000-0000000000d4',
    ];
    for (const peer of peers) memory.publish(peer, REQUESTER);
    memory.plant(peers[0] ?? '', PROGRAMME);
    memory.plant(peers[1] ?? '', {
      ...PROGRAMME,
      usdPrices: { ...PRICES, m45_usd_cents: usdCents(602) },
    });
    memory.plant(peers[2] ?? '', {
      ...PROGRAMME,
      usdPrices: { ...PRICES, m45_usd_cents: usdCents(600) },
    });
    const { service } = serviceOver(memory, programmeSettings({ enabled: 1, fee: 1_000 }));
    // 560, 602 and 600: 1 762 over 3 is 587.33; 293.50 EGP at 50.
    await expect(
      service.averagePrice(TEACHER, REQUESTER, {
        track: 'ijazah_track',
        sessionDurationMinutes: 45,
      }),
    ).resolves.toEqual({
      averagePerSession_usd_cents: 587,
      averageEquivalent: money('EGP', 29_350),
      averagePerSession_piasters: 29_350,
      minTeachers: 3,
    });
  });
});

// 006:T025 and T026 (B-FA; SRS DEC-115, DEC-116; Q-12 (a)): each track's fees from its own keys. 006:T085
// (SRS DEC-204): Egypt's and every other country's, none while either is unset.
describe('the track’s own assessment fees (006:T025, T026, T085)', () => {
  const settingsOf = (changed: Record<string, number> = {}): SettingsReader => {
    const fees: Record<string, number> = {
      assessment_price_egypt_usd_cents: 300,
      assessment_price_usd_cents: 1_000,
      recitation_assessment_price_egypt_usd_cents: 200,
      recitation_assessment_price_usd_cents: 600,
      ...changed,
    };
    return { read: async (key, schema) => schema.parse(fees[key]) };
  };

  it.each([
    ['ijazah_track', 300, 1_000],
    ['recitation', 200, 600],
  ] as const)(
    '%s: Egypt’s in Egypt alone, the other’s everywhere else',
    async (track, egypt, abroad) => {
      await expect(assessmentFeesOf(settingsOf(), track)).resolves.toEqual({
        egypt_usd_cents: egypt,
        abroad_usd_cents: abroad,
      });
      const now = (country: string | null) => assessmentFeeNow(settingsOf(), track, country);
      await expect(now('EG')).resolves.toBe(egypt);
      await expect(now('SA')).resolves.toBe(abroad);
      // No country known, or one that is not supported: the dollars shown are the others'.
      await expect(now(null)).resolves.toBe(abroad);
      await expect(now('XX')).resolves.toBe(abroad);
    },
  );

  it('a programme’s pounds, which a hold with no country is read at, are of Egypt’s fee', async () => {
    const settings = settingsOf({ assessment_duration_minutes: 30 });
    await expect(programmeAvailabilityOf(settings, 'ijazah_track')).resolves.toStrictEqual({
      open: true,
      assessmentPrice_piasters: piasters(15_000),
      assessmentFees: { egypt_usd_cents: 300, abroad_usd_cents: 1_000 },
      assessmentDurationMinutes: 30,
    });
  });

  it.each(['assessment_price_egypt_usd_cents', 'assessment_price_usd_cents'])(
    '%s at 0 closes the track in every country, and leaves the other track',
    async (key) => {
      const settings = settingsOf({ [key]: 0 });
      await expect(assessmentFeesOf(settings, 'ijazah_track')).resolves.toBeNull();
      await expect(assessmentFeeNow(settings, 'ijazah_track', 'EG')).resolves.toBe(0);
      await expect(assessmentFeeNow(settings, 'ijazah_track', 'SA')).resolves.toBe(0);
      await expect(assessmentFeesOf(settings, 'recitation')).resolves.not.toBeNull();
      await expect(programmeAvailabilityOf(settings, 'ijazah_track')).resolves.toStrictEqual({
        open: false,
        refusal: 'assessment_fee_unset',
      });
    },
  );
});
