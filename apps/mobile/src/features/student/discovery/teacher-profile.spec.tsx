// T030 (FR-336, screens.md §4): the teacher's profile as a student sees it, in both languages. It
// shows the name, the gender, the photo when one is set, the bio, the qualification, the subjects,
// the rating line or the no-reviews line, and each active package with its track, the session
// length, the total and the price per session drawn in pounds from piasters (no remedy line: T200,
// it is said once, at checkout). It never shows a riwaya, a tariq or a chain (Phase 4's, FR-ISNAD-5). An
// excluded teacher (`NOT_FOUND`, R-GENDER-2) is one unknown-teacher state with no hint of why. Each
// case waits for the loaded content itself, never for a frame drawn while loading (PR #117). T044:
// a package is chosen on the page, the first one until another is pressed, and the action bar opens
// the booking sheet for it (screens.md §4 and §5).
// 003:T136 (FR-336 as amended; the notes items 31, 36, 50ي; frames «صفحة المعلم», «صفحة المعلمة»,
// «السند»): no gender badge, no subjects, no rating and no «لا تقييمات بعد»; the tracks the teacher
// is listed on; a «السند» section, one row per approved ijazah with a chain, «عرض السند كاملًا ·
// {n} جيلًا» (the teacher's own line counted), opening a sheet with the chain: the riwaya and its
// tariq first, the generations from the Prophet ﷺ, the middle folded under «عرض {n} جيلًا آخر» until
// pressed, and the teacher's line last in the accent tone.
import type { DiscoveryTeacherOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { piasters } from '@ijazah/money';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import {
  colour,
  inBothDirections,
  nodesOf,
  renderIn,
  styleOf,
  unmarked,
} from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { formatPounds } from '../../../lib/formatters';
import { apiError, fakeApi, newBookingsOff } from '../../shared/__tests__/api-double';
import { TeacherProfile } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
// 005:T021: the report's idempotency key.
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `report-key-${++mockKey}` }));

const mockNavigate = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
  },
  useLocalSearchParams: () => mockParams,
}));

type Direction = 'rtl' | 'ltr';

const TEACHER_ID = '0193a6f0-0000-7000-8000-0000000000d1';
const QURAN = {
  id: '0193a6f0-0000-7000-8000-0000000000a1',
  nameAr: 'حفظ القرآن',
  nameEn: 'Quran memorization',
};
const TAJWEED = {
  id: '0193a6f0-0000-7000-8000-0000000000a2',
  nameAr: 'التجويد',
  nameEn: 'Tajweed',
};
const PHOTO = 'https://files.ijazah.test/photos/ahmed.jpg?signature=1';

const recitation = {
  packageId: '0193a6f0-0000-7000-8000-0000000000b1',
  subject: QURAN,
  track: 'recitation',
  sessionCount: 8,
  sessionDurationMinutes: 45,
  price_piasters: 120_000,
  perSession_piasters: 15_000,
} as const;
const ijazahTrack = {
  packageId: '0193a6f0-0000-7000-8000-0000000000b2',
  subject: TAJWEED,
  track: 'ijazah_track',
  sessionCount: 12,
  sessionDurationMinutes: 60,
  price_piasters: 216_000,
  perSession_piasters: 18_000,
  // 003:T135: the approved ijazah it names, by its riwaya of the list.
  ijazah: {
    credentialId: '0193a6f0-0000-7000-8000-0000000000e1',
    riwaya: {
      id: '01a1231c-0000-7000-8000-000000000210',
      nameAr: 'حفص عن عاصم',
      nameEn: 'Hafs from Asim',
    },
  },
} as const;
/** A price with piasters: 1,000.50 pounds over three sessions, 333.50 each. */
const withPiasters = {
  packageId: '0193a6f0-0000-7000-8000-0000000000b3',
  subject: QURAN,
  track: 'recitation',
  sessionCount: 3,
  sessionDurationMinutes: 30,
  price_piasters: 100_050,
  perSession_piasters: 33_350,
} as const;

const full: DiscoveryTeacherOutput = {
  teacherId: TEACHER_ID,
  displayName: 'الشيخ أحمد المصري',
  gender: 'male',
  photoUrl: PHOTO,
  bio: 'أدرّس الحفظ والمراجعة للكبار منذ اثني عشر عامًا.',
  qualificationSummary: 'إجازة في القراءات، واثنا عشر عامًا من التدريس',
  subjects: [QURAN, TAJWEED],
  // Drawn «5.0», to one decimal as the card draws it (T070; PR #118's review, nit 5).
  rating: 4.96,
  reviewCount: 86,
  packages: [recitation, ijazahTrack],
  // 003:T136: the tracks it is listed on.
  tracks: ['ijazah_track', 'recitation'],
};

/** 003:T136: a chain of `count` generations, the Prophet ﷺ first, two names in the second. */
const chainOf = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    position: index + 1,
    names:
      index === 0
        ? ['رسول الله ﷺ']
        : index === 1
          ? ['عثمان بن عفان', 'علي بن أبي طالب']
          : [`جيل ${String(index + 1)}`],
  }));
const HAFS = {
  id: '01a1231c-0000-7000-8000-000000000210',
  nameAr: 'حفص عن عاصم',
  nameEn: 'Hafs from Asim',
};
const WARSH = {
  id: '01a1231c-0000-7000-8000-000000000220',
  nameAr: 'ورش عن نافع',
  nameEn: 'Warsh from Nafi',
};
/** An approved ijazah of 12 generations: 13 lines with the teacher's, 6 + 4 shown, 3 folded. */
const hafsIjazah = {
  credentialId: '0193a6f0-0000-7000-8000-0000000000e1',
  riwaya: HAFS,
  riwayaText: 'حفص',
  tariq: 'الشاطبية',
  chain: chainOf(12),
};

const bare: DiscoveryTeacherOutput = {
  teacherId: TEACHER_ID,
  displayName: 'عمر حسن',
  gender: 'male',
  bio: 'أعلّم التجويد للمبتدئين.',
  qualificationSummary: 'إجازة في التجويد',
  subjects: [TAJWEED],
  reviewCount: 0,
  packages: [ijazahTrack],
};

const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
/**
 * 003:T135 (FR-358 as amended; rule d): a package is named by its track, «إجازة برواية …» on the
 * ijazah track when it names an ijazah of the list; never by its subject.
 */
const packageName = (
  direction: Direction,
  item: { readonly track: string; readonly ijazah?: { readonly riwaya?: typeof QURAN } },
) =>
  item.ijazah?.riwaya !== undefined
    ? said(direction, 'common.format.ijazahIn', { riwaya: named(direction, item.ijazah.riwaya) })
    : said(
        direction,
        item.track === 'recitation'
          ? 'student.discovery.tabs.recitation'
          : 'student.discovery.tabs.ijazahTrack',
      );
const named = (direction: Direction, subject: typeof QURAN) =>
  direction === 'rtl' ? subject.nameAr : subject.nameEn;
const pounds = (direction: Direction, amount: number) =>
  formatPounds(piasters(amount), localeOf(direction));

/** The words of every text the screen draws, the direction marks aside (T109). */
const wordsOf = (rendered: Awaited<ReturnType<typeof renderIn>>) =>
  nodesOf(rendered)
    .filter((node) => node.type === 'Text')
    .map((node) =>
      unmarked((node.children ?? []).filter((child) => typeof child === 'string').join('')),
    );

/** The image sources the screen draws. */
const imagesOf = (rendered: Awaited<ReturnType<typeof renderIn>>) =>
  nodesOf(rendered)
    .filter((node) => node.type === 'Image')
    .map((node) => (node.props['source'] as { uri?: string } | undefined)?.uri);

let queries: QueryClient;
const profile = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <TeacherProfile />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.api.discovery.teacher.query.mockResolvedValue(full);
  mockNavigate.mockReset();
  mockParams = { teacherId: TEACHER_ID };
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => onlineManager.setOnline(true));

// 006:T059 (FR-805, FR-807): what the page says of the student's country above the packages.
describe('the student’s country on the teacher’s page (006:T059)', () => {
  const answered = (pricing: DiscoveryTeacherOutput['pricing']) =>
    mockApi.api.discovery.teacher.query.mockResolvedValue({ ...full, pricing });

  it('says the discount’s own text where the server explains it, in each language', async () => {
    answered({ payable: true, explanation: { ar: 'خصم لأهل البلد', en: 'For your country' } });
    await inBothDirections(profile, async (_rendered, direction) => {
      const text = direction === 'rtl' ? 'خصم لأهل البلد' : 'For your country';
      expect(await screen.findByText(text)).toBeTruthy();
    });
  });

  it.each([
    ['country_unknown', 'pricing.tryAgain'],
    ['country_off', 'pricing.unavailable'],
    ['rate_missing', 'pricing.unavailable'],
  ] as const)('says why for %s, the packages still there', async (cause, key) => {
    answered({ payable: false, cause });
    await inBothDirections(profile, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, key))).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.teacherProfile.packages'))).toBeTruthy();
    });
  });

  it('says nothing where the student can pay and no discount is explained', async () => {
    answered({ payable: true });
    await renderIn('rtl', profile());
    expect(await screen.findByText(full.displayName)).toBeTruthy();
    expect(screen.queryByText(ar('pricing.unavailable'))).toBeNull();
    expect(screen.queryByText(ar('pricing.tryAgain'))).toBeNull();
  });
});

// 002:T248 (the owner's round 1, 19).
describe('«سنوات التدريس» on the public page (002:T248)', () => {
  it.each([
    [0, 'أقل من سنة'],
    [1, 'سنة واحدة'],
    [12, '12 سنة'],
  ])('%i years', async (yearsTeaching, words) => {
    mockApi.api.discovery.teacher.query.mockResolvedValue({ ...full, yearsTeaching });
    const rendered = await renderIn('rtl', profile());
    expect(await screen.findByText('سنوات التدريس')).toBeTruthy();
    expect(wordsOf(rendered)).toContain(words);
  });

  it('nothing where none is answered', async () => {
    await renderIn('rtl', profile());
    expect(await screen.findByText(full.displayName)).toBeTruthy();
    expect(screen.queryByText('سنوات التدريس')).toBeNull();
  });
});

describe('TeacherProfile', () => {
  it('shows the profile: photo, name, tracks, bio, qualification and each package; no gender, subject or rating (003:T136)', async () => {
    await inBothDirections(profile, async (rendered, direction) => {
      expect(await screen.findByText(full.displayName)).toBeTruthy();
      expect(imagesOf(rendered)).toEqual([PHOTO]);
      // PR #185 r1 m24: the photo stands at the top of the name and the tracks, not in their middle.
      let row = screen.getByRole('button', { name: said(direction, 'account.photo.view') }).parent;
      while (row !== null && styleOf(row)['flexDirection'] !== 'row') row = row.parent;
      expect(styleOf(row!)['alignItems']).toBe('flex-start');
      // (36): no «ذكر»; (50ب): the tracks in place of the subjects.
      expect(screen.queryByText(said(direction, 'common.gender.male'))).toBeNull();
      expect(
        screen.getByText(
          [
            said(direction, 'student.discovery.tabs.ijazahTrack'),
            said(direction, 'student.discovery.tabs.recitation'),
          ].join(said(direction, 'student.teacherProfile.subjectsSeparator')),
        ),
      ).toBeTruthy();
      expect(
        screen.queryByText(new RegExp(`${named(direction, QURAN)}|${named(direction, TAJWEED)}`)),
      ).toBeNull();
      // (31): no rating, review count or «لا تقييمات بعد» until reviews ship.
      expect(screen.queryByText(/5\.0|4\.9|86|تقييم|review/i)).toBeNull();
      expect(screen.queryByText(said(direction, 'student.teacherProfile.noReviews'))).toBeNull();
      // (36): no «معتمد» or «موثّق» badge.
      expect(screen.queryByText(/معتمد|موثّق|Approved|Verified/)).toBeNull();
      expect(screen.getByText(full.bio)).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'student.teacherProfile.qualification')),
      ).toBeTruthy();
      expect(screen.getByText(full.qualificationSummary)).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.teacherProfile.packages'))).toBeTruthy();
      for (const item of [recitation, ijazahTrack]) {
        expect(
          screen.getByText(
            said(direction, 'common.format.packageShort', {
              subject: packageName(direction, item),
              count: item.sessionCount,
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'student.teacherProfile.minutesPerSession', {
              minutes: item.sessionDurationMinutes,
            }),
          ),
        ).toBeTruthy();
        // 006:T075: a package of the shape before is priced in pounds alone, so no price is drawn.
        expect(screen.queryByText(pounds(direction, item.price_piasters))).toBeNull();
        expect(
          screen.queryByText(
            said(direction, 'student.teacherProfile.pricePerSession', {
              price: pounds(direction, item.perSession_piasters),
            }),
          ),
        ).toBeNull();
      }
      // T260: a package named by its track has no badge saying it again.
      expect(screen.queryByText(said(direction, 'common.track.recitation'))).toBeNull();
      expect(screen.getAllByText(said(direction, 'common.track.ijazahTrack'))).toHaveLength(1);
    });
    expect(mockApi.api.discovery.teacher.query).toHaveBeenCalledWith({ teacherId: TEACHER_ID });
  });

  it('opens the teacher’s photo over the whole screen, and nothing with no photo (002:T263)', async () => {
    mockApi.api.discovery.teacher.query.mockResolvedValue(full);
    await renderIn('rtl', profile());
    await screen.findByText(full.displayName);
    await fireEvent.press(screen.getByRole('button', { name: said('rtl', 'account.photo.view') }));
    expect(screen.getByRole('image', { name: full.displayName }).props['source']).toEqual({
      uri: PHOTO,
    });
    // The photo is the teacher's: nothing on it changes it.
    expect(screen.queryByText(said('rtl', 'account.photo.remove'))).toBeNull();
  });

  it('a teacher’s photo that cannot be read: the retry reads the teacher again (PR #185 r3)', async () => {
    const fresh = 'https://files.ijazah.test/photos/ahmed.jpg?signature=2';
    mockApi.api.discovery.teacher.query.mockResolvedValue(full);
    await renderIn('rtl', profile());
    await screen.findByText(full.displayName);
    await fireEvent.press(screen.getByRole('button', { name: said('rtl', 'account.photo.view') }));
    const photo = () => screen.queryByRole('image', { name: full.displayName });
    await fireEvent(photo()!, 'error');
    expect(photo()).toBeNull();
    const before = mockApi.api.discovery.teacher.query.mock.calls.length;
    mockApi.api.discovery.teacher.query.mockResolvedValue({ ...full, photoUrl: fresh });
    await fireEvent.press(screen.getByRole('button', { name: said('rtl', 'common.action.retry') }));
    expect(mockApi.api.discovery.teacher.query.mock.calls.length).toBe(before + 1);
    await waitFor(() => expect(photo()?.props['source']).toEqual({ uri: fresh }));
  });

  it('draws the initials for no photo, and no «لا تقييمات بعد» for no review (003:T136 (31))', async () => {
    mockApi.api.discovery.teacher.query.mockResolvedValue(bare);
    await inBothDirections(profile, async (rendered, direction) => {
      expect(await screen.findByText(bare.displayName)).toBeTruthy();
      expect(imagesOf(rendered)).toEqual([]);
      expect(
        screen.queryByRole('button', { name: said(direction, 'account.photo.view') }),
      ).toBeNull();
      expect(screen.getByText('ع')).toBeTruthy();
      expect(screen.queryByText(said(direction, 'student.teacherProfile.noReviews'))).toBeNull();
      expect(screen.queryByText(/4\.9|من \d|from \d/)).toBeNull();
      expect(screen.queryByText(named(direction, TAJWEED))).toBeNull();
      // An answer with no tracks draws no tracks line, and no «السند» with no ijazah.
      expect(
        screen.queryByText(said(direction, 'student.teacherProfile.isnad.heading')),
      ).toBeNull();
    });
  });

  // T200 (the owner's answer (a) of 2026-12-13): the make-up line is said once, at checkout, for
  // every track; a package on the profile carries none.
  it.each([
    ['recitation', recitation],
    ['ijazah_track', ijazahTrack],
  ] as const)('writes no remedy line under a package of the %s track', async (_track, item) => {
    mockApi.api.discovery.teacher.query.mockResolvedValue({ ...full, packages: [item] });
    await inBothDirections(profile, async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'student.teacherProfile.minutesPerSession', {
            minutes: item.sessionDurationMinutes,
          }),
        ),
      ).toBeTruthy();
      expect(screen.queryByText(/تعويضية|make-up|استرداد|refund/)).toBeNull();
      // No promise of an ijazah on completion (FR-IJAZAH-1; the owner's decision of 2026-11-02).
      expect(screen.queryByText(/الإجازة بعد الإتمام|ijazah after completion/)).toBeNull();
    });
  });

  // 006:T075 (in place of «the prices sent in piasters in pounds»): a package of the shape before is
  // priced in pounds alone, never drawn, whatever the student's country.
  it('draws no pound of a package of the shape before', async () => {
    mockApi.api.discovery.teacher.query.mockResolvedValue({
      ...full,
      packages: [recitation, withPiasters],
    });
    await inBothDirections(profile, async (rendered) => {
      expect(await screen.findByText(full.displayName)).toBeTruthy();
      expect(wordsOf(rendered).join('\n')).not.toMatch(/ج\.م|EGP/);
    });
  });

  // 003:T136 (50ي, 50ب8; FR-ISNAD-5): inverted from T030's «no riwaya, tariq or chain».
  describe('«السند» (003:T136)', () => {
    const openRow = (direction: Direction) =>
      screen.getByRole('button', {
        name: new RegExp(said(direction, 'student.teacherProfile.showFullChain')),
      });

    it('shows «السند» for an approved ijazah with a chain, «عرض السند كاملًا · {n} جيلًا» with the teacher counted, and opens the chain in a sheet', async () => {
      mockApi.api.discovery.teacher.query.mockResolvedValue({ ...full, ijazahs: [hafsIjazah] });
      await inBothDirections(profile, async (_rendered, direction) => {
        expect(await screen.findByText(full.displayName)).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'student.teacherProfile.isnad.heading')),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'student.teacherProfile.showFullChain')),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'common.unit.generations', { count: 13 })),
        ).toBeTruthy();
        // Closed until pressed: no generation drawn on the page.
        expect(screen.queryByText('رسول الله ﷺ')).toBeNull();
        await fireEvent.press(openRow(direction));
        // The sheet's title and the chain's own label both read «السند».
        expect(
          screen.getAllByLabelText(said(direction, 'teacher.credentials.a11y.chain')).length,
        ).toBeGreaterThan(0);
        expect(screen.getByText('رسول الله ﷺ')).toBeTruthy();
      });
    });

    it('draws the riwaya and its tariq first, then the chain from the Prophet ﷺ, a generation holding more than one name', async () => {
      mockApi.api.discovery.teacher.query.mockResolvedValue({ ...full, ijazahs: [hafsIjazah] });
      const rendered = await renderIn('rtl', profile());
      expect(await screen.findByText(full.displayName)).toBeTruthy();
      await fireEvent.press(openRow('rtl'));
      const riwaya = ar('student.teacherProfile.isnad.riwayaValue', {
        riwaya: HAFS.nameAr,
        tariq: 'الشاطبية',
      });
      const words = wordsOf(rendered);
      const at = (text: string) => words.indexOf(unmarked(text));
      expect(at(ar('teacher.credentials.chainRiwaya'))).toBeGreaterThan(-1);
      expect(at(riwaya)).toBeGreaterThan(at(ar('teacher.credentials.chainRiwaya')));
      expect(at('رسول الله ﷺ')).toBeGreaterThan(at(riwaya));
      expect(
        at(`عثمان بن عفان${ar('teacher.credentials.chainNamesSeparator')}علي بن أبي طالب`),
      ).toBe(at('رسول الله ﷺ') + 2);
    });

    it('folds the middle under «عرض {n} جيلًا آخر» and shows it once pressed, the teacher last in the accent tone', async () => {
      mockApi.api.discovery.teacher.query.mockResolvedValue({ ...full, ijazahs: [hafsIjazah] });
      await inBothDirections(profile, async (_rendered, direction) => {
        expect(await screen.findByText(full.displayName)).toBeTruthy();
        await fireEvent.press(openRow(direction));
        // 13 lines: the first 6, then 3 folded, then generations 10 to 12 and the teacher.
        expect(screen.getByText('جيل 6')).toBeTruthy();
        for (const hidden of ['جيل 7', 'جيل 8', 'جيل 9'])
          expect(screen.queryByText(hidden)).toBeNull();
        expect(screen.getByText('جيل 10')).toBeTruthy();
        expect(screen.getByText('جيل 12')).toBeTruthy();
        expect(screen.getAllByText(full.displayName).at(-1)).toBeTruthy();
        // T260: the teacher's number is the chain's gold circle.
        expect(styleOf(screen.getByText('13').parent!)['backgroundColor']).toBe(
          colour('light', 'accent'),
        );
        await fireEvent.press(
          screen.getByRole('button', {
            name: said(direction, 'teacher.credentials.chainShowMore', { count: 3 }),
          }),
        );
        for (const shown of ['جيل 7', 'جيل 8', 'جيل 9'])
          expect(screen.getByText(shown)).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'teacher.credentials.chainShowMore', { count: 3 })),
        ).toBeNull();
      });
    });

    // The owner, 2026-12-14 (after the pause, point 1): the fold opens its lines when pressed.
    it('opens every folded line, the middle among them, once «عرض {n} جيلًا آخر» is pressed', async () => {
      mockApi.api.discovery.teacher.query.mockResolvedValue({
        ...full,
        ijazahs: [{ ...hafsIjazah, chain: chainOf(24) }],
      });
      await inBothDirections(profile, async (_rendered, direction) => {
        expect(await screen.findByText(full.displayName)).toBeTruthy();
        await fireEvent.press(openRow(direction));
        // 25 lines with the teacher's: the first 6, 15 folded (generations 7 to 21), the last 4.
        const folded = Array.from({ length: 15 }, (_, index) => `جيل ${String(index + 7)}`);
        for (const hidden of folded) expect(screen.queryByText(hidden)).toBeNull();
        await fireEvent.press(
          screen.getByRole('button', {
            name: said(direction, 'teacher.credentials.chainShowMore', { count: 15 }),
          }),
        );
        expect(screen.getByText('جيل 14')).toBeTruthy();
        for (const shown of folded) expect(screen.getByText(shown)).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'teacher.credentials.chainShowMore', { count: 15 })),
        ).toBeNull();
      });
    });

    // The owner, 2026-12-14 (after the pause, point 1): the student's chain is the chain alone, in
    // the third person; the lines addressed to the teacher are the request's (ijazah-request.spec).
    it('carries no line addressed to the teacher: no «أنت · …», no recipient, no correction line', async () => {
      mockApi.api.discovery.teacher.query.mockResolvedValue({ ...full, ijazahs: [hafsIjazah] });
      await inBothDirections(profile, async (_rendered, direction) => {
        expect(await screen.findByText(full.displayName)).toBeTruthy();
        await fireEvent.press(openRow(direction));
        await fireEvent.press(
          screen.getByRole('button', {
            name: said(direction, 'teacher.credentials.chainShowMore', { count: 3 }),
          }),
        );
        expect(screen.getByText('جيل 8')).toBeTruthy();
        for (const teacherOnly of [
          said(direction, 'teacher.ijazahRequest.chainHolderNote'),
          said(direction, 'teacher.ijazahRequest.chainRecipientNote', { gender: 'male' }),
          said(direction, 'teacher.ijazahRequest.chainRecipientNote', { gender: 'female' }),
          said(direction, 'teacher.ijazahRequest.chainCorrection'),
        ])
          expect(screen.queryByText(teacherOnly)).toBeNull();
        // No second-person line at all: «أنت»، «اسمك»، «فراسل» (or "You", "your" in English).
        expect(
          screen.queryByText(direction === 'rtl' ? /أنت|اسمك|فراسل/u : /\byou\b|\byour\b/iu),
        ).toBeNull();
      });
    });

    it('folds nothing in a short chain', async () => {
      mockApi.api.discovery.teacher.query.mockResolvedValue({
        ...full,
        ijazahs: [{ ...hafsIjazah, chain: chainOf(9) }],
      });
      await renderIn('rtl', profile());
      expect(await screen.findByText(full.displayName)).toBeTruthy();
      await fireEvent.press(openRow('rtl'));
      for (let n = 3; n <= 9; n += 1) expect(screen.getByText(`جيل ${String(n)}`)).toBeTruthy();
      expect(screen.queryByText(/أخرى|آخر/u)).toBeNull();
    });

    it('offers one row per approved ijazah with a chain, named by its riwaya, and none for an ijazah with no chain', async () => {
      mockApi.api.discovery.teacher.query.mockResolvedValue({
        ...full,
        ijazahs: [
          hafsIjazah,
          {
            credentialId: '0193a6f0-0000-7000-8000-0000000000e2',
            riwaya: WARSH,
            chain: chainOf(4),
          },
          { credentialId: '0193a6f0-0000-7000-8000-0000000000e3', riwayaText: 'قالون', chain: [] },
        ],
      });
      await inBothDirections(profile, async (_rendered, direction) => {
        expect(await screen.findByText(full.displayName)).toBeTruthy();
        const rowOf = (riwaya: typeof HAFS) =>
          said(direction, 'common.format.ijazahIn', { riwaya: named(direction, riwaya) });
        expect(screen.getByText(rowOf(HAFS))).toBeTruthy();
        expect(screen.getByText(rowOf(WARSH))).toBeTruthy();
        expect(screen.queryByText(/قالون/)).toBeNull();
        expect(
          screen.getByText(said(direction, 'common.unit.generations', { count: 5 })),
        ).toBeTruthy();
        await fireEvent.press(screen.getByRole('button', { name: new RegExp(rowOf(WARSH)) }));
        expect(screen.getByText('جيل 4')).toBeTruthy();
        // No tariq: the riwaya alone heads the chain.
        expect(screen.getByText(named(direction, WARSH))).toBeTruthy();
      });
    });

    it('shows no «السند» when no approved ijazah carries a chain', async () => {
      mockApi.api.discovery.teacher.query.mockResolvedValue({
        ...full,
        ijazahs: [{ ...hafsIjazah, chain: [] }],
      });
      await inBothDirections(profile, async (_rendered, direction) => {
        expect(await screen.findByText(full.displayName)).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'student.teacherProfile.isnad.heading')),
        ).toBeNull();
        expect(
          screen.queryByText(said(direction, 'student.teacherProfile.showFullChain')),
        ).toBeNull();
      });
    });
  });

  it('answers NOT_FOUND with the one unknown-teacher state, with no hint of why', async () => {
    mockApi.api.discovery.teacher.query.mockRejectedValue(apiError('NOT_FOUND'));
    await inBothDirections(profile, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'student.teacherProfile.notFound.title')),
      ).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'student.teacherProfile.notFound.text')),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'common.state.loadError'))).toBeNull();
      expect(
        screen.queryByRole('button', { name: said(direction, 'common.action.retry') }),
      ).toBeNull();
    });
  });

  it('reads an unknown teacher once, where the cache would read a failure again', async () => {
    mockApi.api.discovery.teacher.query.mockRejectedValue(apiError('NOT_FOUND'));
    queries = new QueryClient();
    await renderIn('rtl', profile());
    // Were it read again, the state would wait for the last of the cache's three retries.
    expect(await screen.findByText(ar('student.teacherProfile.notFound.title'))).toBeTruthy();
    expect(
      queries.getQueryState(['student', 'discovery', 'teacher', TEACHER_ID])?.fetchStatus,
    ).toBe('idle');
    expect(mockApi.api.discovery.teacher.query).toHaveBeenCalledTimes(1);
  });

  it('answers a link whose id is not a teacher id with the same state, asking nothing', async () => {
    mockParams = { teacherId: 'not-an-id' };
    await renderIn('rtl', profile());
    expect(await screen.findByText(ar('student.teacherProfile.notFound.title'))).toBeTruthy();
    expect(mockApi.api.discovery.teacher.query).not.toHaveBeenCalled();
  });

  it('says so and reads again on retry when the profile cannot be read', async () => {
    mockApi.api.discovery.teacher.query.mockRejectedValueOnce(apiError('INTERNAL'));
    await renderIn('rtl', profile());
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
    expect(screen.queryByText(ar('student.teacherProfile.notFound.title'))).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.retry') }));
    expect(await screen.findByText(full.displayName)).toBeTruthy();
    expect(mockApi.api.discovery.teacher.query).toHaveBeenCalledTimes(2);
  });

  it('says there is no connection instead of loading, and reads once it is back', async () => {
    onlineManager.setOnline(false);
    await renderIn('rtl', profile());
    expect(await screen.findByText(ar('common.state.offline'))).toBeTruthy();
    expect(mockApi.api.discovery.teacher.query).not.toHaveBeenCalled();
    await act(async () => onlineManager.setOnline(true));
    expect(await screen.findByText(full.displayName)).toBeTruthy();
  });

  it('keeps a profile read before under the offline banner', async () => {
    queries.setQueryData(['student', 'discovery', 'teacher', TEACHER_ID], full);
    onlineManager.setOnline(false);
    await renderIn('rtl', profile());
    expect(await screen.findByText(full.displayName)).toBeTruthy();
    expect(screen.getByText(ar('common.state.offline'))).toBeTruthy();
  });

  it('goes back from the back arrow', async () => {
    await renderIn('rtl', profile());
    expect(await screen.findByText(full.displayName)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: ar('common.a11y.back') }));
    expect(mockNavigate).toHaveBeenCalledWith('back');
  });

  describe('choosing a package and its slot (T044, screens.md §4 and §5)', () => {
    const chooseSlot = (direction: Direction, item: typeof recitation | typeof ijazahTrack) =>
      said(direction, 'student.teacherProfile.chooseSlot', {
        package: said(direction, 'common.format.packageShort', {
          subject: packageName(direction, item),
          count: item.sessionCount,
        }),
      });

    beforeEach(() => {
      mockApi.api.booking.slots.query.mockResolvedValue({
        teacherTimezone: 'Africa/Cairo',
        slots: [],
      });
    });

    it('offers the first package until another is pressed, then that one', async () => {
      await inBothDirections(profile, async (_rendered, direction) => {
        expect(await screen.findByText(full.displayName)).toBeTruthy();
        expect(
          screen.getByRole('button', { name: chooseSlot(direction, recitation) }),
        ).toBeTruthy();
        await fireEvent.press(
          screen.getByText(
            said(direction, 'common.format.packageShort', {
              subject: packageName(direction, ijazahTrack),
              count: ijazahTrack.sessionCount,
            }),
          ),
        );
        expect(
          screen.getByRole('button', { name: chooseSlot(direction, ijazahTrack) }),
        ).toBeTruthy();
        expect(
          screen.queryByRole('button', { name: chooseSlot(direction, recitation) }),
        ).toBeNull();
      });
    });

    // 002:T250 (SRS DEC-165): browsing stays, the booking button gives way to the line.
    it('new bookings off: the line in place of the button, the packages still shown', async () => {
      newBookingsOff(mockApi);
      await inBothDirections(profile, async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'student.booking.newBookings.off')),
        ).toBeTruthy();
        expect(
          screen.queryByRole('button', { name: chooseSlot(direction, recitation) }),
        ).toBeNull();
      });
    });

    it('opens the booking sheet for the chosen package, and closes it', async () => {
      await renderIn('rtl', profile());
      expect(await screen.findByText(full.displayName)).toBeTruthy();
      await fireEvent.press(
        screen.getByText(
          ar('common.format.packageShort', { subject: packageName('rtl', ijazahTrack), count: 12 }),
        ),
      );
      await fireEvent.press(screen.getByRole('button', { name: chooseSlot('rtl', ijazahTrack) }));
      expect(await screen.findByText(ar('student.booking.noSlots.title'))).toBeTruthy();
      expect(screen.getByText(ar('student.booking.title'))).toBeTruthy();
      expect(mockApi.api.booking.slots.query).toHaveBeenCalledWith({
        packageId: ijazahTrack.packageId,
      });
      await fireEvent.press(screen.getByRole('button', { name: ar('common.a11y.close') }));
      expect(screen.queryByText(ar('student.booking.title'))).toBeNull();
    });

    it('offers no slot to choose for a teacher with no active package', async () => {
      mockApi.api.discovery.teacher.query.mockResolvedValue({ ...full, packages: [] });
      await renderIn('rtl', profile());
      expect(await screen.findByText(full.displayName)).toBeTruthy();
      expect(screen.queryByText(/اختيار الموعد/)).toBeNull();
    });
  });
});

// 005:T021 (FR-611, FR-614; B47's Q-R4 (a)): the report from a teacher's profile, the student's only
// (the profile is a student's screen); `discovery.teacher`'s `teacherId` names the teacher. An
// unknown teacher offers no report.
describe('the report from the profile (005:T021)', () => {
  const create = jest.fn(async (_input: unknown) => ({ received: true }));
  const raise = jest.fn(async (_input: unknown) => ({ received: true }));
  beforeEach(() => {
    create.mockClear();
    raise.mockClear();
    Object.assign(mockApi.api, {
      reports: { create: { mutate: create } },
      genderFlags: { raise: { mutate: raise } },
    });
  });

  it('reports the teacher from the profile, naming neither a session nor an enrollment', async () => {
    await inBothDirections(profile, async (_rendered, direction) => {
      expect(await screen.findByText(full.displayName)).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'student.teacherProfile.report') }),
      );
      expect(
        screen.getByText(said(direction, 'student.report.title', { teacher: full.displayName })),
      ).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('radio', { name: said(direction, 'student.report.reasons.other') }),
      );
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'student.report.submit') }),
      );
      expect(await screen.findByText(said(direction, 'common.toast.reportSent'))).toBeTruthy();
      expect(create).toHaveBeenLastCalledWith({
        reportedUserId: TEACHER_ID,
        context: 'profile',
        reason: said(direction, 'student.report.reasons.other'),
        idempotencyKey: expect.any(String),
      });
    });
    expect(raise).not.toHaveBeenCalled();
  });

  it('flags the teacher’s declared gender from the profile', async () => {
    await renderIn('rtl', profile());
    expect(await screen.findByText(full.displayName)).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', { name: ar('student.teacherProfile.report') }),
    );
    await fireEvent.press(
      screen.getByRole('radio', { name: ar('student.report.reasons.wrongGender') }),
    );
    await fireEvent.press(screen.getByRole('button', { name: ar('student.report.submit') }));
    expect(await screen.findByText(ar('common.toast.reportSent'))).toBeTruthy();
    expect(raise).toHaveBeenCalledWith({
      flaggedUserId: TEACHER_ID,
      reason: ar('student.report.reasons.wrongGender'),
      idempotencyKey: expect.any(String),
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('offers no report on an unknown teacher', async () => {
    mockApi.api.discovery.teacher.query.mockRejectedValue(apiError('NOT_FOUND'));
    await renderIn('rtl', profile());
    expect(await screen.findByText(ar('student.teacherProfile.notFound.title'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: ar('student.teacherProfile.report') })).toBeNull();
  });
});
