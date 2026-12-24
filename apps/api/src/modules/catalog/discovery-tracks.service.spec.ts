// 003:T135 (SRS DEC-131; FR-332 to FR-335 as amended; the owner's Q-A2 (a), 2026-12-14) and 003:T136
// (FR-ISNAD-5): Explore by track over a recording store. مسار الحفظ is a teacher's when chosen;
// مسار الإجازة when the teacher holds an approved ijazah, chosen or not (a recitation teacher whose
// later ijazah is approved gains it; one who chose both and whose ijazah was rejected shows on
// مسار الحفظ only). The tabs count the visible teachers after the predicate; a query matches the
// name only; the riwaya filter is the seeded list's; a card carries the photo, the riwayat and the
// tracks and no subject; the profile answers the tracks and the approved ijazahs' chains, read only
// after the predicate answered the teacher. The rows themselves are probed in `tests/adversarial`.
import { piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { VisibleTeacher } from '../identity/index.js';
import type { ApprovedIjazahRow, Offering } from './discovery.repository.js';
import { DiscoveryService, type DiscoveryStore } from './discovery.service.js';

const TX = {} as Transaction;
const PACKAGE_IJAZAH = '0199d0a0-0000-7000-8000-00000000c009';
const MALE = 'male' as RequesterGender;
const SUBJECT = {
  id: '01a1231c-0000-7000-8000-000000000101',
  nameAr: 'القرآن الكريم',
  nameEn: 'Quran',
};

const A = '0199d0a0-0000-7000-8000-0000000000a1';
const B = '0199d0a0-0000-7000-8000-0000000000b1';
const C = '0199d0a0-0000-7000-8000-0000000000c1';
const D = '0199d0a0-0000-7000-8000-0000000000d1';
/** Excluded by the predicate (the other gender, say). */
const X = '0199d0a0-0000-7000-8000-0000000000f1';

const QALUN = {
  id: '01a1231c-0000-7000-8000-000000000201',
  nameAr: 'قالون عن نافع',
  nameEn: "Qalun from Nafi'",
  sortOrder: 1,
};
const WARSH = {
  id: '01a1231c-0000-7000-8000-000000000202',
  nameAr: 'ورش عن نافع',
  nameEn: "Warsh from Nafi'",
  sortOrder: 2,
};
const HAFS = {
  id: '01a1231c-0000-7000-8000-000000000210',
  nameAr: 'حفص عن عاصم',
  nameEn: 'Hafs from Asim',
  sortOrder: 10,
};
const summary = ({ id, nameAr, nameEn }: typeof HAFS) => ({ id, nameAr, nameEn });

const offer = (teacherUserId: string, track: Offering['track']): Offering => ({
  teacherUserId,
  subjectId: SUBJECT.id,
  track,
  isProgramme: false,
});

const OFFERINGS: Offering[] = [
  offer(A, 'recitation'),
  offer(A, 'ijazah_track'),
  offer(B, 'recitation'),
  offer(B, 'ijazah_track'),
  offer(C, 'recitation'),
  offer(C, 'ijazah_track'),
  offer(D, 'recitation'),
  offer(D, 'ijazah_track'),
  offer(X, 'recitation'),
  offer(X, 'ijazah_track'),
];

const CHOSEN = new Map<string, ('recitation' | 'ijazah_track')[]>([
  [A, ['recitation', 'ijazah_track']],
  // Both chosen, every ijazah rejected: مسار الحفظ only (the owner's acceptance case).
  [B, ['recitation', 'ijazah_track']],
  // مسار الحفظ alone, a later ijazah approved: both.
  [C, ['recitation']],
  // مسار الإجازة alone: never listed on مسار الحفظ.
  [D, ['ijazah_track']],
  [X, ['recitation', 'ijazah_track']],
]);

const APPROVED: ApprovedIjazahRow[] = [
  { teacherUserId: A, credentialId: '0199d0a0-0000-7000-8000-00000000a001', riwaya: HAFS },
  { teacherUserId: C, credentialId: '0199d0a0-0000-7000-8000-00000000c001', riwaya: WARSH },
  { teacherUserId: C, credentialId: '0199d0a0-0000-7000-8000-00000000c002', riwaya: WARSH },
  { teacherUserId: D, credentialId: '0199d0a0-0000-7000-8000-00000000d001', riwaya: HAFS },
  // An old row the administration has not linked to the list yet: it opens the track, no value.
  { teacherUserId: D, credentialId: '0199d0a0-0000-7000-8000-00000000d002', riwaya: null },
  { teacherUserId: X, credentialId: '0199d0a0-0000-7000-8000-00000000f001', riwaya: QALUN },
];

function teacher(id: string): VisibleTeacher {
  return {
    id,
    displayName: `معلم ${id.slice(-2)}`,
    gender: 'male',
    photoKey: id === B ? null : `photos/${id}.webp`,
    bio: 'نبذة',
    qualificationSummary: 'إجازة',
    yearsTeaching: null,
    averageRating: null,
    reviewCount: 0,
  };
}

function world() {
  const asked: { readonly candidateIds: readonly string[] }[] = [];
  const calls: string[] = [];
  const visible = (ids: readonly string[]) => ids.filter((id) => id !== X).map(teacher);
  const store: DiscoveryStore = {
    offerings: async () => OFFERINGS,
    riwayas: async () => [],
    subjectsOf: async (_tx, ids) =>
      ids.map((teacherUserId) => ({ teacherUserId, subject: SUBJECT })),
    packagesOf: async (_tx, ids) =>
      ids.map((teacherUserId) => ({
        teacherUserId,
        track: 'recitation' as const,
        isProgramme: false as const,
        sessionCount: 4,
        sessionDurationMinutes: 30 as const,
        price_piasters: piasters(80_000),
      })),
    profilePackagesOf: async (_tx, teacherId) =>
      (['recitation', 'ijazah_track'] as const).map((track, index) => ({
        id: `${teacherId.slice(0, -2)}9${String(index)}`,
        subject: SUBJECT,
        track,
        isProgramme: false as const,
        sessionCount: 4,
        sessionDurationMinutes: 30 as const,
        price_piasters: piasters(80_000),
        // 003:T135: an ijazah-track package names an approved ijazah, its riwaya when listed.
        ijazah:
          track === 'ijazah_track'
            ? { credentialId: PACKAGE_IJAZAH, riwaya: teacherId === C ? summary(WARSH) : null }
            : null,
      })),
    activeSubjects: async () => [SUBJECT],
    fold: async (_tx, texts) => [...texts],
    visibleTeachers: async (_tx, _requester, { teacherIds }) => {
      calls.push(`visibleTeachers:${teacherIds.join(',')}`);
      return visible(teacherIds);
    },
    visibleTeacherPage: async (_tx, _requester, query) => {
      asked.push(query);
      return visible(query.candidateIds);
    },
    chosenTracksOf: async (_tx, ids) =>
      new Map(ids.flatMap((id) => (CHOSEN.has(id) ? [[id, CHOSEN.get(id) ?? []] as const] : []))),
    approvedIjazahsOf: async (_tx, ids) =>
      APPROVED.filter(({ teacherUserId }) => ids.includes(teacherUserId)),
    approvedChainsOf: async (_tx, teacherId) => {
      calls.push(`approvedChainsOf:${teacherId}`);
      return teacherId === C
        ? [
            {
              credentialId: '0199d0a0-0000-7000-8000-00000000c001',
              riwaya: WARSH,
              riwayaText: 'ورش عن نافع',
              tariq: 'الأزرق',
              chain: [
                { position: 1, names: ['رسول الله ﷺ'] },
                { position: 2, names: ['جبريل', 'أبي بن كعب'] },
              ],
            },
          ]
        : [];
    },
  };
  const service = new DiscoveryService({
    settings: {
      async read(key, schema) {
        const values: Record<string, unknown> = {
          discovery_page_size: 20,
          programme_enabled: 1,
          assessment_price_egypt_usd_cents: 1_000,
          assessment_price_usd_cents: 1_000,
          // 006:T059 (rule d): each track's own fee.
          recitation_assessment_price_egypt_usd_cents: 1_000,
          recitation_assessment_price_usd_cents: 1_000,
          assessment_duration_minutes: 30,
          document_link_ttl_seconds: 300,
        };
        return schema.parse(values[key]);
      },
    },
    storage: {
      temporaryLink: async (key, seconds) => `https://files.invalid/${key}?s=${String(seconds)}`,
    },
    store,
  });
  return { asked, calls, service };
}

const sorted = (ids: readonly string[]) => [...ids].sort();

describe('Explore by track (003:T135, Q-A2 (a))', () => {
  it('counts each track tab after the predicate: مسار الحفظ when chosen, مسار الإجازة with an approved ijazah', async () => {
    const { service } = world();
    const { trackTabs } = await service.browse(TX, MALE, {});
    expect(trackTabs).toEqual([
      { track: null, count: 4 },
      { track: 'ijazah_track', count: 3 },
      { track: 'recitation', count: 3 },
    ]);
  });

  it('hands identity the candidates of the track the student chose, by the same rule', async () => {
    const { asked, service } = world();
    await service.browse(TX, MALE, { track: 'ijazah_track' });
    await service.browse(TX, MALE, { track: 'recitation' });
    expect(sorted(asked[0]?.candidateIds ?? [])).toEqual(sorted([A, C, D, X]));
    expect(sorted(asked[1]?.candidateIds ?? [])).toEqual(sorted([A, B, C, X]));
  });

  it("answers each card its tracks, the photo, the listed riwayat once each in the list's order, and no subject", async () => {
    const { service } = world();
    const { cards } = await service.browse(TX, MALE, {});
    const byId = new Map(cards.map((card) => [card.teacherId, card]));
    expect(byId.get(A)).toMatchObject({
      tracks: ['recitation', 'ijazah_track'],
      riwayat: [summary(HAFS)],
      photoUrl: `https://files.invalid/photos/${A}.webp?s=300`,
      subjects: [],
    });
    expect(byId.get(B)).toMatchObject({ tracks: ['recitation'], riwayat: [] });
    expect(byId.get(B)).not.toHaveProperty('photoUrl');
    expect(byId.get(C)).toMatchObject({
      tracks: ['recitation', 'ijazah_track'],
      riwayat: [summary(WARSH)],
    });
    expect(byId.get(D)).toMatchObject({ tracks: ['ijazah_track'], riwayat: [summary(HAFS)] });
  });

  it('matches a query against the name only: no subject is matched', async () => {
    const { asked, service } = world();
    await service.browse(TX, MALE, { query: 'القرآن' });
    expect(asked[0]).toMatchObject({ namePrefix: 'القرآن' });
    expect(asked[0]).not.toHaveProperty('alsoMatched');
  });

  it('narrows by a riwaya of the list to the teachers with an approved ijazah in it', async () => {
    const { asked, service } = world();
    await service.browse(TX, MALE, { riwayaId: WARSH.id });
    await service.browse(TX, MALE, { riwayaId: HAFS.id, track: 'recitation' });
    expect(asked[0]?.candidateIds).toEqual([C]);
    expect(asked[1]?.candidateIds).toEqual([A]);
  });

  it("offers the visible teachers' listed riwayat in the list's order, an excluded teacher's never", async () => {
    const { service } = world();
    await expect(service.filters(TX, MALE, {})).resolves.toMatchObject({
      riwayat: [summary(WARSH), summary(HAFS)],
    });
    await expect(service.filters(TX, MALE, { track: 'recitation' })).resolves.toMatchObject({
      riwayat: [summary(WARSH), summary(HAFS)],
    });
    const { service: other } = world();
    const answer = await other.filters(TX, MALE, { track: 'ijazah_track' });
    expect(answer.riwayat?.map(({ id }) => id)).not.toContain(QALUN.id);
  });
});

describe("the teacher's page: tracks and the approved ijazahs' chains (003:T135, 003:T136)", () => {
  it('answers the tracks and each approved ijazah with its riwaya, tariq and chain', async () => {
    const { service } = world();
    const answer = await service.teacher(TX, MALE, { teacherId: C });
    expect(answer.tracks).toEqual(['recitation', 'ijazah_track']);
    expect(answer.ijazahs).toEqual([
      {
        credentialId: '0199d0a0-0000-7000-8000-00000000c001',
        riwaya: summary(WARSH),
        riwayaText: 'ورش عن نافع',
        tariq: 'الأزرق',
        chain: [
          { position: 1, names: ['رسول الله ﷺ'] },
          { position: 2, names: ['جبريل', 'أبي بن كعب'] },
        ],
      },
    ]);
  });

  it('answers an ijazah-track package its ijazah and riwaya, an unlisted one its id only, a recitation one none', async () => {
    const { service } = world();
    const withRiwaya = await service.teacher(TX, MALE, { teacherId: C });
    expect(withRiwaya.packages.map((pkg) => [pkg.track, pkg.ijazah])).toEqual([
      ['recitation', undefined],
      ['ijazah_track', { credentialId: PACKAGE_IJAZAH, riwaya: summary(WARSH) }],
    ]);
    expect('ijazah' in (withRiwaya.packages[0] ?? {})).toBe(false);
    const unlisted = await service.teacher(TX, MALE, { teacherId: A });
    expect(unlisted.packages.map((pkg) => pkg.ijazah)).toEqual([
      undefined,
      { credentialId: PACKAGE_IJAZAH },
    ]);
  });

  it('refuses a teacher the predicate does not answer NOT_FOUND before any chain is read', async () => {
    const { calls, service } = world();
    await expect(service.teacher(TX, MALE, { teacherId: X })).rejects.toBeInstanceOf(DomainError);
    expect(calls.filter((call) => call.startsWith('approvedChainsOf'))).toEqual([]);
  });
});
