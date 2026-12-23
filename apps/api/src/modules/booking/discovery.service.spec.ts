// T026 — discovery composed in booking (R-205): catalog's cards for the page (its discovery service,
// reached through the `DiscoveryCatalog` seam), then booking's nearest free slot for the teachers of
// that page and no other, both asked with the requester's gender the procedure handed in; a card
// whose teacher has no free slot keeps no `nearestSlot`. `filters` and `teacher` (T027) are catalog's
// answers as they are.
import type { DiscoveryBrowseInput } from '@ijazah/contracts';
import { describe, expect, it } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { AvailableTeachers } from './available-teachers.service.js';
import {
  type CatalogDiscoveryCard,
  type DiscoveryCatalog,
  DiscoveryService,
  type NearestSlots,
} from './discovery.service.js';

const FEMALE = 'female' as RequesterGender;
const FIRST = '0199d0a0-0000-7000-8000-0000000000d1';
const SECOND = '0199d0a0-0000-7000-8000-0000000000d2';
const SUBJECT = { id: '0199d0a0-0000-7000-8000-0000000000d3', nameAr: 'القرآن', nameEn: 'Quran' };
const PROFILE = {
  teacherId: FIRST,
  displayName: 'Teacher',
  gender: 'female' as const,
  bio: 'Bio',
  qualificationSummary: 'Ijazah',
  subjects: [SUBJECT],
  reviewCount: 0,
  packages: [],
};

function card(teacherId: string): CatalogDiscoveryCard {
  return {
    teacherId,
    displayName: 'Teacher',
    subjects: [SUBJECT],
    tracks: ['recitation'],
    bioExcerpt: 'Bio',
    reviewCount: 0,
    lowestPerSession_piasters: 12_500,
  };
}

function world() {
  const calls: unknown[][] = [];
  const catalog: DiscoveryCatalog = {
    browse: async (...args) => {
      calls.push(['catalog.browse', ...args]);
      return {
        tabs: [{ subjectId: null, count: 2 }],
        cards: [card(FIRST), card(SECOND)],
        nextCursor: 'next-page',
      };
    },
    filters: async (...args) => {
      calls.push(['catalog.filters', ...args]);
      return { riwayas: ['حفص عن عاصم'] };
    },
    teacher: async (...args) => {
      calls.push(['catalog.teacher', ...args]);
      return PROFILE;
    },
  };
  const nearest: NearestSlots = {
    of: async (...args) => {
      calls.push(['nearest', ...args]);
      return new Map([[SECOND, { startsAt: '2026-11-04T09:00:00Z', timezone: 'Africa/Cairo' }]]);
    },
  };
  // 003:T137 (FR-416): booking's «معلمون متاحون هذا الأسبوع».
  const available: AvailableTeachers = {
    of: async (...args) => {
      calls.push(['available', ...args]);
      return { teachers: [AVAILABLE_TEACHER] };
    },
  };
  return { calls, service: new DiscoveryService({ catalog, nearest, available }) };
}

const AVAILABLE_TEACHER = {
  teacherId: SECOND,
  displayName: 'Teacher',
  nearestSlot: { startsAt: '2026-11-04T09:00:00Z', timezone: 'Africa/Cairo' },
};

describe('DiscoveryService.available (003:T137, FR-416)', () => {
  it('answers booking’s available teachers, asked with the requester’s gender and nothing of catalog', async () => {
    const { calls, service } = world();
    await expect(service.available(FEMALE)).resolves.toEqual({ teachers: [AVAILABLE_TEACHER] });
    expect(calls).toEqual([['available', FEMALE]]);
  });
});

// 002:T233 (diff A G7; the owner's yes, round 2, 1): «{tracks} · من {price} للحلقة» on the first-time
// home. Priced for a reader, each teacher answered is completed from catalog's profile, asked with the
// same gender and reader: its tracks, and its lowest price per session as Explore's card chooses it
// (a programme's cheapest session first; else, to a student who reads pounds, a fixed package's).
describe('DiscoveryService.available priced for the reader (002:T233)', () => {
  const READER = { userId: FIRST, claim: { code: 'SA', source: 'play' } } as const;
  // The worths by name, plain numbers of a fixture (the brands are the code's, not the answer's).
  const sar = (worth: number) => ({ price: { currency: 'SAR' as const, amount_minor: worth } });
  const programme = (lowest: number, shown: number) => ({
    packageId: SECOND,
    subject: SUBJECT,
    track: 'ijazah_track' as const,
    isProgramme: true as const,
    prices: { m30_piasters: lowest, m45_piasters: 30_000, m60_piasters: 40_000 },
    priceRange: { lowest_piasters: lowest, highest_piasters: 40_000 },
    assessmentPrice_piasters: 10_000,
    sessionPriceRange: { lowest: sar(shown), highest: sar(9_000) },
  });
  const fixed = (each: number, shown: boolean) => ({
    packageId: FIRST,
    subject: SUBJECT,
    track: 'recitation' as const,
    sessionCount: 4,
    sessionDurationMinutes: 60 as const,
    price_piasters: each * 4,
    perSession_piasters: each,
    ...(shown ? { perSession: { price: { currency: 'EGP' as const, amount_minor: each } } } : {}),
  });

  function pricedWorld(profile: (teacherId: string) => unknown) {
    const calls: unknown[][] = [];
    const catalog: DiscoveryCatalog = {
      browse: async () => ({ cards: [] }),
      filters: async () => ({ riwayas: [] }),
      teacher: async (...args) => {
        calls.push(['catalog.teacher', ...args]);
        return profile(args[1].teacherId) as Awaited<ReturnType<DiscoveryCatalog['teacher']>>;
      },
    };
    const nearest: NearestSlots = { of: async () => new Map() };
    const available: AvailableTeachers = {
      of: async (...args) => {
        calls.push(['available', ...args]);
        return { teachers: [AVAILABLE_TEACHER, { ...AVAILABLE_TEACHER, teacherId: FIRST }] };
      },
    };
    return { calls, service: new DiscoveryService({ catalog, nearest, available }) };
  }

  it('completes each teacher with its tracks and its programmes’ cheapest session, the profile asked as the student’s', async () => {
    const { calls, service } = pricedWorld((teacherId) => ({
      ...PROFILE,
      teacherId,
      tracks: ['ijazah_track', 'recitation'],
      packages: [programme(25_000, 6_000), programme(20_000, 4_500), fixed(5_000, false)],
    }));
    await expect(service.available(FEMALE, READER)).resolves.toEqual({
      teachers: [
        {
          ...AVAILABLE_TEACHER,
          tracks: ['ijazah_track', 'recitation'],
          lowestPerSession: sar(4_500),
        },
        {
          ...AVAILABLE_TEACHER,
          teacherId: FIRST,
          tracks: ['ijazah_track', 'recitation'],
          lowestPerSession: sar(4_500),
        },
      ],
    });
    expect(calls).toEqual([
      ['available', FEMALE],
      ['catalog.teacher', FEMALE, { teacherId: SECOND }, READER],
      ['catalog.teacher', FEMALE, { teacherId: FIRST }, READER],
    ]);
  });

  it('answers a fixed package’s cheapest session where it is shown in pounds, and no price where none is shown', async () => {
    const { service } = pricedWorld((teacherId) => ({
      ...PROFILE,
      teacherId,
      tracks: ['recitation'],
      packages:
        teacherId === SECOND ? [fixed(7_000, true), fixed(5_000, true)] : [fixed(5_000, false)],
    }));
    const { teachers } = await service.available(FEMALE, READER);
    expect(teachers[0]).toEqual({
      ...AVAILABLE_TEACHER,
      tracks: ['recitation'],
      lowestPerSession: { price: { currency: 'EGP', amount_minor: 5_000 } },
    });
    expect(teachers[1]).toEqual({ ...AVAILABLE_TEACHER, teacherId: FIRST, tracks: ['recitation'] });
  });

  it('keeps a teacher the profile no longer admits, with no tracks and no price; another error is thrown', async () => {
    const { service } = pricedWorld((teacherId) => {
      if (teacherId === FIRST) throw new DomainError('NOT_FOUND');
      return { ...PROFILE, teacherId, tracks: ['recitation'], packages: [] };
    });
    await expect(service.available(FEMALE, READER)).resolves.toEqual({
      teachers: [
        { ...AVAILABLE_TEACHER, tracks: ['recitation'] },
        { ...AVAILABLE_TEACHER, teacherId: FIRST },
      ],
    });
    const failing = pricedWorld(() => {
      throw new DomainError('INTERNAL');
    });
    await expect(failing.service.available(FEMALE, READER)).rejects.toThrow(DomainError);
  });
});

describe('DiscoveryService.browse (R-205, FR-335)', () => {
  it("adds the nearest free slot to the page's cards, asking for the page's teachers only", async () => {
    const { calls, service } = world();
    const input: DiscoveryBrowseInput = { subjectId: SUBJECT.id, minRating: 4 };
    // 006:T059 (FR-805): priced for the reader, by the account and the request's claim.
    const reader = { userId: SECOND, claim: { code: 'SA', source: 'play' } } as const;
    await expect(service.browse(FEMALE, input, reader)).resolves.toEqual({
      tabs: [{ subjectId: null, count: 2 }],
      cards: [
        card(FIRST),
        {
          ...card(SECOND),
          nearestSlot: { startsAt: '2026-11-04T09:00:00Z', timezone: 'Africa/Cairo' },
        },
      ],
      nextCursor: 'next-page',
    });
    expect(calls).toEqual([
      ['catalog.browse', FEMALE, input, reader],
      ['nearest', FEMALE, [FIRST, SECOND]],
    ]);
  });
});

describe('DiscoveryService.filters (FR-334)', () => {
  it("answers catalog's riwayas, asked with the requester's gender", async () => {
    const { calls, service } = world();
    await expect(service.filters(FEMALE, { subjectId: SUBJECT.id })).resolves.toEqual({
      riwayas: ['حفص عن عاصم'],
    });
    expect(calls).toEqual([['catalog.filters', FEMALE, { subjectId: SUBJECT.id }]]);
  });
});

describe('DiscoveryService.teacher (T027, FR-336)', () => {
  it("answers catalog's profile, asked with the requester's gender, and reads no slot", async () => {
    const { calls, service } = world();
    const claim = { code: 'SA', source: 'play' } as const;
    await expect(service.teacher(FEMALE, { teacherId: FIRST }, SECOND, claim)).resolves.toEqual(
      PROFILE,
    );
    expect(calls).toEqual([
      ['catalog.teacher', FEMALE, { teacherId: FIRST }, { userId: SECOND, claim }],
    ]);
  });
});

// B-FA lane x (T030; Q-p4, the owner's «موافق», 2026-12-01): the profile's programme package carries
// `bookAgainOpen`, `booking.programme.bookAgain`'s own pair check (`heldAnAssessment`) for the asking
// student and the profile's teacher. 006:T046 (B-MW; SRS DEC-127; FR-791, FR-793; the owner's A1 and
// A3): per track. The ijazah package is open only on an ijazah-track assessment of the pair and while
// `ijazah_book_again_enabled` is on; the recitation one by FR-761's rule (any track's assessment) and
// `book_again_enabled`; neither switch reads the other; no read where no programme package of the
// track is shown or its switch is off. Rewritten for T046 before the code (red first).
describe('DiscoveryService.teacher’s bookAgainOpen, per track (B-FA lane x, Q-p4; 006:T046)', () => {
  type Track = 'recitation' | 'ijazah_track';
  const STUDENT = '0199d0a0-0000-7000-8000-0000000000d9';
  const PRICES = { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 };
  const programmePackage = (track: Track, n: number) => ({
    packageId: `0199d0a0-0000-7000-8000-00000000${String(n).padStart(4, '0')}`,
    subject: SUBJECT,
    track,
    isProgramme: true as const,
    prices: PRICES,
    priceRange: { lowest_piasters: 15_000, highest_piasters: 25_000 },
    assessmentPrice_piasters: 30_000,
  });
  const fixed = {
    packageId: '0199d0a0-0000-7000-8000-0000000000f1',
    subject: SUBJECT,
    track: 'recitation' as const,
    sessionCount: 8,
    sessionDurationMinutes: 45 as const,
    price_piasters: 160_000,
    perSession_piasters: 20_000,
  };
  const profileWith = (packages: unknown[]) => ({ ...PROFILE, packages });
  const BOTH: Readonly<Record<Track, boolean>> = { recitation: true, ijazah_track: true };
  /** `held` and `switches` per track; both on unless a case says otherwise. */
  function bookAgainWorld(
    packages: unknown[],
    held: Readonly<Record<Track, boolean>> = BOTH,
    switches: Readonly<Record<Track, boolean>> = BOTH,
    carriedFee?: (...of: [string, string, Track]) => Promise<unknown>,
  ) {
    const asked: unknown[][] = [];
    const catalog: DiscoveryCatalog = {
      browse: async () => ({ cards: [] }),
      filters: async () => ({ riwayas: [] }),
      teacher: async () =>
        profileWith(packages) as Awaited<ReturnType<DiscoveryCatalog['teacher']>>,
    };
    const nearest: NearestSlots = { of: async () => new Map() };
    const service = new DiscoveryService({
      catalog,
      nearest,
      bookAgain: {
        heldWith: async (studentUserId: string, teacherUserId: string, track: Track) => {
          asked.push([studentUserId, teacherUserId, track]);
          return held[track];
        },
        switchOn: async (track: Track) => switches[track],
        ...(carriedFee === undefined ? {} : { carriedFee }),
      },
    } as ConstructorParameters<typeof DiscoveryService>[0]);
    const read = async () =>
      (
        await (
          service.teacher as (
            requester: RequesterGender,
            input: { teacherId: string },
            studentUserId: string,
          ) => ReturnType<DiscoveryService['teacher']>
        )(FEMALE, { teacherId: FIRST }, STUDENT)
      ).packages as Record<string, unknown>[];
    const open = async () => (await read()).map(({ bookAgainOpen }) => bookAgainOpen);
    return { asked, read, open };
  }
  const NONE: Readonly<Record<Track, boolean>> = { recitation: false, ijazah_track: false };

  it('is true on each track’s programme package when the pair held an assessment on it', async () => {
    const { open } = bookAgainWorld([
      programmePackage('ijazah_track', 2),
      programmePackage('recitation', 1),
    ]);
    expect(await open()).toEqual([true, true]);
  });

  it('asks the pair check once per track shown, for the asking student and the profile’s teacher', async () => {
    const { read, asked } = bookAgainWorld([
      programmePackage('recitation', 1),
      programmePackage('ijazah_track', 2),
      programmePackage('recitation', 3),
    ]);
    await read();
    expect(asked).toEqual([
      [STUDENT, FIRST, 'recitation'],
      [STUDENT, FIRST, 'ijazah_track'],
    ]);
  });

  it('is false on both with no earlier assessment of the pair', async () => {
    const { open } = bookAgainWorld(
      [programmePackage('ijazah_track', 2), programmePackage('recitation', 1)],
      NONE,
    );
    expect(await open()).toEqual([false, false]);
  });

  it('is false on the ijazah package after a recitation-only assessment, true on the recitation one (A1)', async () => {
    const { open } = bookAgainWorld(
      [programmePackage('ijazah_track', 2), programmePackage('recitation', 1)],
      { recitation: true, ijazah_track: false },
    );
    expect(await open()).toEqual([false, true]);
  });

  it('is false on the ijazah package alone while ijazah_book_again_enabled is off, its pair not asked (A3)', async () => {
    const { open, asked } = bookAgainWorld(
      [programmePackage('ijazah_track', 2), programmePackage('recitation', 1)],
      BOTH,
      { recitation: true, ijazah_track: false },
    );
    expect(await open()).toEqual([false, true]);
    expect(asked).toEqual([[STUDENT, FIRST, 'recitation']]);
  });

  // 006:T033 (FR-763): `book_again_enabled` off hides the recitation button only (006:T046).
  it('is false on the recitation package alone while book_again_enabled is off, its pair not asked', async () => {
    const { open, asked } = bookAgainWorld(
      [programmePackage('ijazah_track', 2), programmePackage('recitation', 1)],
      BOTH,
      { recitation: false, ijazah_track: true },
    );
    expect(await open()).toEqual([true, false]);
    expect(asked).toEqual([[STUDENT, FIRST, 'ijazah_track']]);
  });

  // 006:T080 (SRS DEC-186).
  it('names the fee an earlier assessment left on its track’s package alone, where booking again is open', async () => {
    const FEE = { currency: 'EGP', amount_minor: 50_000 };
    const asked: unknown[][] = [];
    const feeOn =
      (track: Track) =>
      async (...of: [string, string, Track]) => {
        asked.push(of);
        return of[2] === track ? FEE : null;
      };
    const packages = [programmePackage('ijazah_track', 2), programmePackage('recitation', 1)];
    const [ijazah, recitation] = await bookAgainWorld(
      packages,
      BOTH,
      BOTH,
      feeOn('recitation'),
    ).read();
    expect(ijazah).not.toHaveProperty('carriedFee');
    expect(recitation).toMatchObject({ bookAgainOpen: true, carriedFee: FEE });
    expect(asked).toEqual([
      [STUDENT, FIRST, 'ijazah_track'],
      [STUDENT, FIRST, 'recitation'],
    ]);
    // Never where he cannot book again, and never asked for.
    const closed = await bookAgainWorld(packages, NONE, BOTH, feeOn('recitation')).read();
    expect(closed.some((one) => 'carriedFee' in one)).toBe(false);
    expect(asked).toHaveLength(2);
  });

  it('leaves a fixed package as it is and reads nothing with no programme package', async () => {
    const { read, asked } = bookAgainWorld([fixed]);
    const packages = await read();
    expect(packages[0]).not.toHaveProperty('bookAgainOpen');
    expect(asked).toEqual([]);
  });
});
