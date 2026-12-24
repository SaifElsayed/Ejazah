// 003:T135 of specs/003-booking/tasks.md (SRS DEC-131; ERD §4 `packages.credential_id`, row 106;
// the owner's Q5 (a) of 2026-12-12 and F2 of 2026-12-13): a package carries no subject the teacher
// chooses, and an ijazah-track package names one of the teacher's approved ijazahs.
//
// - A new package is written on the launch subject («القرآن الكريم», DEC-131), whatever subject an
//   older client still sends, and whatever subjects the teacher holds.
// - An ijazah-track package names one of the teacher's approved ijazahs and answers it with its
//   riwaya; one naming another teacher's ijazah, or one not approved, is refused `CONFLICT`
//   `ijazah_not_approved` on `credentialId`, nothing written. The service logs nothing itself: the
//   kernel's `onError` writes the refusal's one line (T062's follow-up, `logged-refusal.ts`).
// - An ijazah-track package naming none, and a recitation package naming one, are refused as a
//   shape (`VALIDATION_FAILED` on `credentialId`), before any lock.
// - An edit never turns a package that names an ijazah into a recitation one (the database's
//   `packages_credential_track_check` would refuse it): `VALIDATION_FAILED` on `track`.
import { piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  MemoryPackages,
  OTHER_SUBJECT,
  OTHER_TEACHER,
  SUBJECT,
  TEACHER,
  TX,
} from './packages.fixtures.js';
import { PackagesService } from './packages.service.js';
import { pricingStandIn } from './pricing.fixtures.js';

const KEY = 'spec-packages-ijazah-key-0001';
const IJAZAH = {
  credentialId: '0199d0a0-0000-7000-8000-0000000000c1',
  riwaya: {
    id: '01a1231c-0000-7000-8000-000000000210',
    nameAr: 'حفص عن عاصم',
    nameEn: 'Hafs from Asim',
  },
};
const OTHER_IJAZAH = { credentialId: '0199d0a0-0000-7000-8000-0000000000c2', riwaya: null };
const PRICES = { m30_usd_cents: 400, m45_usd_cents: 560, m60_usd_cents: 700 };

/** Both tracks' creation switches as given (on by default) and their fees set. */
function settingsOf(recitationOn: 0 | 1 = 1): SettingsReader {
  const stored: Record<string, unknown> = {
    programme_enabled: 1,
    assessment_price_egypt_usd_cents: 1_000,
    assessment_price_usd_cents: 1_000,
    assessment_duration_minutes: 30,
    recitation_programme_enabled: recitationOn,
    recitation_assessment_price_egypt_usd_cents: 600,
    recitation_assessment_price_usd_cents: 600,
    price_average_min_teachers: 3,
  };
  return {
    read: async (key, schema) => {
      if (!(key in stored)) throw new Error(`no setting ${key} in this spec`);
      return schema.parse(stored[key]);
    },
  };
}

function serviceOver(memory: MemoryPackages, settings = settingsOf()): PackagesService {
  return new PackagesService({
    settings,
    transactions: { run: (work) => work(TX) },
    store: memory,
    use: memory,
    ...pricingStandIn(),
    idempotency: { run: async (_request, effect) => effect(TX) },
  });
}

function memoryWithIjazah(): MemoryPackages {
  const memory = new MemoryPackages();
  memory.grant(TEACHER, SUBJECT);
  memory.grant(OTHER_TEACHER, SUBJECT);
  memory.approveIjazah(TEACHER, IJAZAH);
  memory.approveIjazah(OTHER_TEACHER, OTHER_IJAZAH);
  return memory;
}

const IJAZAH_TRACK = {
  track: 'ijazah_track',
  usdPrices: PRICES,
  isActive: true,
  idempotencyKey: KEY,
} as const;
const RECITATION = { ...IJAZAH_TRACK, track: 'recitation' } as const;

async function refusalOf(call: Promise<unknown>): Promise<unknown> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError)) throw new Error(`not refused: ${String(thrown)}`);
  return { code: thrown.code, details: thrown.details };
}

describe('a new package’s subject (003:T135, DEC-131)', () => {
  it('is the launch subject, whatever other subject the client names and the teacher holds', async () => {
    const memory = memoryWithIjazah();
    memory.grant(TEACHER, OTHER_SUBJECT);
    const answer = await serviceOver(memory).create(TEACHER, {
      ...RECITATION,
      subjectId: OTHER_SUBJECT.id,
    });
    expect(memory.all()).toHaveLength(1);
    expect(memory.all()[0]?.subject).toEqual(SUBJECT);
    expect(answer.subject).toEqual(SUBJECT);
  });

  it('refuses a teacher who does not hold the launch subject SUBJECT_NOT_APPROVED, though holding the one named', async () => {
    const memory = new MemoryPackages();
    memory.grant(TEACHER, OTHER_SUBJECT);
    expect(
      await refusalOf(
        serviceOver(memory).create(TEACHER, { ...RECITATION, subjectId: OTHER_SUBJECT.id }),
      ),
    ).toEqual({ code: 'SUBJECT_NOT_APPROVED', details: undefined });
    expect(memory.all()).toEqual([]);
  });
});

describe('an ijazah-track package names the teacher’s approved ijazah (003:T135)', () => {
  it('writes it and answers the ijazah with its riwaya', async () => {
    const memory = memoryWithIjazah();
    const answer = await serviceOver(memory).create(TEACHER, {
      ...IJAZAH_TRACK,
      credentialId: IJAZAH.credentialId,
    });
    expect(answer.ijazah).toEqual(IJAZAH);
    expect(memory.all()[0]?.ijazah).toEqual(IJAZAH);
    expect(memory.log.slice(0, 3)).toEqual([
      'lockProgrammeSwitch',
      `lockAccount:${TEACHER}`,
      `lockApplication:${TEACHER}`,
    ]);
  });

  it('answers an ijazah with no listed riwaya without one', async () => {
    const memory = memoryWithIjazah();
    const answer = await serviceOver(memory).create(OTHER_TEACHER, {
      ...IJAZAH_TRACK,
      credentialId: OTHER_IJAZAH.credentialId,
    });
    expect(answer.ijazah).toEqual({ credentialId: OTHER_IJAZAH.credentialId });
  });

  it('refuses another teacher’s ijazah CONFLICT ijazah_not_approved and writes nothing', async () => {
    const memory = memoryWithIjazah();
    expect(
      await refusalOf(
        serviceOver(memory).create(TEACHER, {
          ...IJAZAH_TRACK,
          credentialId: OTHER_IJAZAH.credentialId,
        }),
      ),
    ).toEqual({
      code: 'CONFLICT',
      details: [{ path: 'credentialId', code: 'ijazah_not_approved' }],
    });
    expect(memory.all()).toEqual([]);
  });

  it('refuses an id that is no approved ijazah CONFLICT ijazah_not_approved and writes nothing', async () => {
    const memory = memoryWithIjazah();
    expect(
      await refusalOf(
        serviceOver(memory).create(TEACHER, {
          ...IJAZAH_TRACK,
          credentialId: '0199d0a0-0000-7000-8000-0000000000c9',
        }),
      ),
    ).toEqual({
      code: 'CONFLICT',
      details: [{ path: 'credentialId', code: 'ijazah_not_approved' }],
    });
    expect(memory.all()).toEqual([]);
  });

  it('refuses an ijazah-track package naming no ijazah, before any lock', async () => {
    const memory = memoryWithIjazah();
    expect(await refusalOf(serviceOver(memory).create(TEACHER, IJAZAH_TRACK))).toEqual({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'credentialId', code: 'custom' }],
    });
    expect(memory.log).toEqual([]);
    expect(memory.all()).toEqual([]);
  });

  it('refuses a recitation package naming an ijazah, before any lock', async () => {
    const memory = memoryWithIjazah();
    expect(
      await refusalOf(
        serviceOver(memory).create(TEACHER, { ...RECITATION, credentialId: IJAZAH.credentialId }),
      ),
    ).toEqual({ code: 'VALIDATION_FAILED', details: [{ path: 'credentialId', code: 'custom' }] });
    expect(memory.log).toEqual([]);
    expect(memory.all()).toEqual([]);
  });
});

describe('an edit of a package that names an ijazah (003:T135)', () => {
  // An old-style package, which an edit may otherwise turn to recitation while that track's
  // programme switch is off (006:T028); the control below is the same edit of one naming none.
  const oldStyle = (ijazah: typeof IJAZAH | null) => ({
    subject: SUBJECT,
    track: 'ijazah_track' as const,
    isProgramme: false as const,
    sessionCount: 8,
    sessionDurationMinutes: 30 as const,
    price_piasters: piasters(80_000),
    isActive: true,
    ijazah,
  });

  it('never turns it into a recitation package', async () => {
    const memory = memoryWithIjazah();
    const id = memory.plant(TEACHER, oldStyle(IJAZAH));
    expect(
      await refusalOf(
        serviceOver(memory, settingsOf(0)).update(TEACHER, { packageId: id, track: 'recitation' }),
      ),
    ).toEqual({ code: 'VALIDATION_FAILED', details: [{ path: 'track', code: 'custom' }] });
    expect(memory.held(id).track).toBe('ijazah_track');
  });

  // 003:T135 (the owner's Q-A4 (a), 2026-12-14): an ijazah-track package names an ijazah, which a
  // recitation package has none of, so a recitation package never moves onto the ijazah track.
  it('never turns a recitation package onto the ijazah track, with prices or without, writing nothing', async () => {
    const memory = memoryWithIjazah();
    const id = memory.plant(TEACHER, { ...oldStyle(null), track: 'recitation' });
    const service = serviceOver(memory, settingsOf(0));
    for (const edit of [{}, { usdPrices: PRICES }]) {
      expect(
        await refusalOf(service.update(TEACHER, { packageId: id, track: 'ijazah_track', ...edit })),
      ).toEqual({ code: 'VALIDATION_FAILED', details: [{ path: 'track', code: 'custom' }] });
    }
    expect(memory.held(id)).toMatchObject({ track: 'recitation', isProgramme: false });
  });

  it('still turns a package naming none into a recitation one (the control)', async () => {
    const memory = memoryWithIjazah();
    const id = memory.plant(TEACHER, oldStyle(null));
    await expect(
      serviceOver(memory, settingsOf(0)).update(TEACHER, { packageId: id, track: 'recitation' }),
    ).resolves.toMatchObject({ track: 'recitation' });
  });
});
