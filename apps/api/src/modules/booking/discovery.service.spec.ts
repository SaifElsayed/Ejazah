// T026 — discovery composed in booking (R-205): catalog's cards for the page (its discovery service,
// reached through the `DiscoveryCatalog` seam), then booking's nearest free slot for the teachers of
// that page and no other, both asked with the requester's gender the procedure handed in; a card
// whose teacher has no free slot keeps no `nearestSlot`. `filters` and `teacher` (T027) are catalog's
// answers as they are.
import type { DiscoveryBrowseInput } from '@ijazah/contracts';
import { describe, expect, it } from 'vitest';

import type { RequesterGender } from '../../platform/guards/requester-gender.js';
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
  return { calls, service: new DiscoveryService({ catalog, nearest }) };
}

describe('DiscoveryService.browse (R-205, FR-335)', () => {
  it("adds the nearest free slot to the page's cards, asking for the page's teachers only", async () => {
    const { calls, service } = world();
    const input: DiscoveryBrowseInput = { subjectId: SUBJECT.id, minRating: 4 };
    await expect(service.browse(FEMALE, input)).resolves.toEqual({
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
      ['catalog.browse', FEMALE, input],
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
    await expect(service.teacher(FEMALE, { teacherId: FIRST }, SECOND)).resolves.toEqual(PROFILE);
    expect(calls).toEqual([['catalog.teacher', FEMALE, { teacherId: FIRST }]]);
  });
});

// B-FA lane x (T030; Q-p4, the owner's «موافق», 2026-12-01): the profile's recitation programme
// package carries `bookAgainOpen`, `booking.programme.bookAgain`'s own pair check
// (`heldAnAssessment`) for the asking student and the profile's teacher; an ijazah programme package
// false (bookAgain refuses it `assessment_needed`); no read where no recitation programme package
// is shown. Written before the field, run red first.
describe('DiscoveryService.teacher’s bookAgainOpen (B-FA lane x, Q-p4)', () => {
  const STUDENT = '0199d0a0-0000-7000-8000-0000000000d9';
  const PRICES = { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 };
  const programmePackage = (track: 'recitation' | 'ijazah_track', n: number) => ({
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
  // 006:T033 (B-FA lane k; FR-763): `switchOn`, the switch `book_again_enabled`, on unless a case
  // turns it off.
  function bookAgainWorld(packages: unknown[], held: boolean, switchOn = true) {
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
        heldWith: async (studentUserId: string, teacherUserId: string) => {
          asked.push([studentUserId, teacherUserId]);
          return held;
        },
        switchOn: async () => switchOn,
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
    return { asked, read };
  }

  it('is true on a recitation programme package of a teacher who held an assessment with the student', async () => {
    const { read } = bookAgainWorld([programmePackage('recitation', 1)], true);
    expect((await read())[0]?.bookAgainOpen).toBe(true);
  });

  it('asks the pair check for the asking student and the profile’s teacher', async () => {
    const { read, asked } = bookAgainWorld([programmePackage('recitation', 1)], true);
    await read();
    expect(asked).toEqual([[STUDENT, FIRST]]);
  });

  it('is false on it with no earlier assessment of the pair', async () => {
    const { read } = bookAgainWorld([programmePackage('recitation', 1)], false);
    expect((await read())[0]?.bookAgainOpen).toBe(false);
  });

  it('is false on an ijazah programme package, held or not', async () => {
    const { read } = bookAgainWorld(
      [programmePackage('ijazah_track', 2), programmePackage('recitation', 1)],
      true,
    );
    expect((await read()).map(({ bookAgainOpen }) => bookAgainOpen)).toEqual([false, true]);
  });

  // 006:T033 (B-FA lane k; FR-763; the owner's «موافق على كله», 2026-12-01): `book_again_enabled`
  // off hides the button: false whatever the pair, and the pair check is not asked. Red first.
  it('is false on it while book_again_enabled is off, the pair check not asked (006:T033)', async () => {
    const { read, asked } = bookAgainWorld([programmePackage('recitation', 1)], true, false);
    expect((await read())[0]?.bookAgainOpen).toBe(false);
    expect(asked).toEqual([]);
  });

  it('leaves a fixed package as it is and reads nothing with no recitation programme package', async () => {
    const { read, asked } = bookAgainWorld([fixed, programmePackage('ijazah_track', 2)], true);
    const packages = await read();
    expect(packages[0]).not.toHaveProperty('bookAgainOpen');
    expect(packages[1]?.bookAgainOpen).toBe(false);
    expect(asked).toEqual([]);
  });
});
