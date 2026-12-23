// T021 (FR-311, FR-312, FR-315): the teacher's packages against the boards (screens.md §13), in
// both languages. The tab groups the packages into active and paused; with the payout account not
// verified each active package carries «غير منشورة» and a banner leads to the payout; with none the
// empty state. The editor creates and edits a package: a subject among the approved ones only, a
// track, a count of one to 52, a length of 30, 45 or 60 minutes and a price typed in pounds and sent
// in piasters; a frozen package shows its track and length as fixed and never sends them. A package
// is paused through its sheet and activated in place. The API's two refusals are said plainly.
// 003:T143 (the notes item 50ض2; the owner's second review, 2026-12-13): each card is the frame's: its
// name and track, one state line («{n} اشتراكات جارية», «غير منشورة», «لا تظهر للطلاب الجدد»), its
// prices in every state, and «⋯» opening «تعديل» and «إخفاء عن الطلاب الجدد» or «إظهار للطلاب الجدد»;
// the banner leads to the payout by its link «حساب الاستلام»; the sheet is the frame «إخفاء باقة عن
// الطلاب الجدد». Rule d: the cases that pressed the card's buttons press «⋯», then the item.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { piasters } from '@ijazah/money';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, styleOf } from '../../../design/primitives/__tests__/harness';
import { tokens } from '../../../design/tokens';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { formatPoundAmount, formatPounds } from '../../../lib/formatters';
import { apiError, CHECKOUT_POLLING, fakeApi } from '../../shared/__tests__/api-double';
import { PackageEditor, Packages, PackagesEmpty, PackagesLocked } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockNavigate = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    replace: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
    canGoBack: () => true,
  },
  useLocalSearchParams: () => mockParams,
}));

let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `package-key-0193a6f0-${++mockKey}` }));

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
const QIRAAT = { id: '0193a6f0-0000-7000-8000-0000000000a3', nameAr: 'القراءات', nameEn: 'Qiraat' };

const recitation = {
  id: '0193a6f0-0000-7000-8000-0000000000b1',
  subject: QURAN,
  track: 'recitation',
  sessionCount: 8,
  sessionDurationMinutes: 45,
  price_piasters: 120_000,
  perSession_piasters: 15_000,
  isActive: true,
  activeEnrollmentCount: 5,
  frozen: true,
};
const ijazahTrack = {
  id: '0193a6f0-0000-7000-8000-0000000000b2',
  subject: QURAN,
  track: 'ijazah_track',
  sessionCount: 12,
  sessionDurationMinutes: 60,
  price_piasters: 216_000,
  perSession_piasters: 18_000,
  isActive: true,
  activeEnrollmentCount: 0,
  frozen: false,
};
const paused = {
  id: '0193a6f0-0000-7000-8000-0000000000b3',
  subject: QURAN,
  track: 'ijazah_track',
  sessionCount: 8,
  sessionDurationMinutes: 45,
  price_piasters: 120_000,
  perSession_piasters: 15_000,
  isActive: false,
  activeEnrollmentCount: 0,
  frozen: false,
};

const HAFS = {
  id: '01a1231c-0000-7000-8000-000000000210',
  nameAr: 'حفص عن عاصم',
  nameEn: 'Hafs from Asim',
};
const WARSH = {
  id: '01a1231c-0000-7000-8000-000000000202',
  nameAr: 'ورش عن نافع',
  nameEn: "Warsh from Nafi'",
};

const credential = (
  subject: typeof QURAN,
  status: string,
  suffix: string,
  riwaya: { readonly listedRiwaya?: typeof HAFS; readonly riwaya?: string } = {},
) => ({
  credentialId: `0193a6f0-0000-7000-8000-0000000000${suffix}`,
  subject,
  status,
  submittedAt: '2026-10-21T09:00:00.000Z',
  document: {},
  ...riwaya,
});

const said = (direction: 'rtl' | 'ltr', key: MessageKey, values?: MessageValues) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
const named = (direction: 'rtl' | 'ltr', subject: typeof QURAN) =>
  direction === 'rtl' ? subject.nameAr : subject.nameEn;
const pounds = (direction: 'rtl' | 'ltr', amount: number) =>
  formatPounds(piasters(amount), direction === 'rtl' ? 'ar' : 'en');
const amountOf = (direction: 'rtl' | 'ltr', amount: number) =>
  formatPoundAmount(piasters(amount), direction === 'rtl' ? 'ar' : 'en');

/** The short name the card's «⋯» and the sheet's title give a package. */
// 003:T135 (FR-358 as amended; rule d): named by its track, «إجازة برواية …» with a listed riwaya.
const trackName = (direction: 'rtl' | 'ltr', track: string) =>
  said(direction, track === 'recitation' ? 'common.track.recitation' : 'common.track.ijazahTrack');
const shortOf = (
  direction: 'rtl' | 'ltr',
  item: { readonly sessionCount: number; readonly track: string },
) =>
  said(direction, 'common.format.packageShort', {
    subject: trackName(direction, item.track),
    count: item.sessionCount,
  });
const optionsName = (
  direction: 'rtl' | 'ltr',
  item: { readonly sessionCount: number; readonly track: string },
) => said(direction, 'teacher.packages.a11y.options', { package: shortOf(direction, item) });
/** Opens the card's «⋯» (`at`: among the cards of the same name, in their order) and presses `key`. */
async function pick(
  direction: 'rtl' | 'ltr',
  item: { readonly sessionCount: number; readonly track: string },
  key: MessageKey,
  at = 0,
) {
  await fireEvent.press(
    (await screen.findAllByRole('button', { name: optionsName(direction, item) }))[at]!,
  );
  await fireEvent.press(await screen.findByRole('menuitem', { name: said(direction, key) }));
}

let queries: QueryClient;
const withQueries = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.api.teacher.packages.list.query.mockResolvedValue({
    published: true,
    packages: [recitation, ijazahTrack, paused],
  });
  // 003:T113: no average unless a case plants one.
  mockApi.api.teacher.packages.averagePrice.query.mockResolvedValue({});
  mockApi.api.teacher.packages.create.mutate.mockResolvedValue(ijazahTrack);
  mockApi.api.teacher.packages.update.mutate.mockResolvedValue(ijazahTrack);
  mockApi.api.teacher.credentials.list.query.mockResolvedValue([
    credential(QURAN, 'approved', 'c1', { listedRiwaya: HAFS }),
    credential(TAJWEED, 'pending', 'c2', { listedRiwaya: WARSH }),
    credential(QIRAAT, 'rejected', 'c3', { listedRiwaya: WARSH }),
    // An older approved ijazah the administration has not linked to the list: its riwaya as typed.
    credential(QURAN, 'approved', 'c4', { riwaya: 'قالون' }),
  ]);
  mockNavigate.mockReset();
  mockParams = {};
  mockKey = 0;
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

// 002:T246 (diff E G6; frames te55, te58, te88).
describe('te55, te58, te88 (002:T246)', () => {
  it('a back arrow beside «باقاتي», and «باقة» floating at the bottom end', async () => {
    await inBothDirections(
      withQueries(() => <Packages />),
      async (_rendered, direction) => {
        const add = await screen.findByRole('button', {
          name: direction === 'rtl' ? 'باقة' : 'Package',
        });
        expect(styleOf(add)).toMatchObject({
          position: 'absolute',
          end: tokens.space['4'],
          bottom: tokens.space['4'],
        });
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'common.a11y.back') }),
        );
        expect(mockNavigate).toHaveBeenLastCalledWith('back');
      },
    );
  });

  it('empty: the track and the price by length, no subject and no count', async () => {
    mockApi.api.teacher.packages.list.query.mockResolvedValue({ published: true, packages: [] });
    await renderIn('rtl', withQueries(() => <Packages />)());
    expect(
      await screen.findByText('أنشئ باقتك الأولى ليحجزها الطلاب: المسار وسعر الحلقة حسب مدتها.'),
    ).toBeTruthy();
  });
});

describe('Packages', () => {
  // 003:T135 (FR-358 as amended): a package naming an ijazah of the list is named «إجازة برواية …» on
  // its card and in its «⋯»; one naming none is named by its track badge alone.
  it('names a package by its riwaya on the card and in «⋯», never by its subject', async () => {
    mockApi.api.teacher.packages.list.query.mockResolvedValue({
      published: true,
      packages: [
        {
          ...ijazahTrack,
          ijazah: { credentialId: '0193a6f0-0000-7000-8000-0000000000c1', riwaya: HAFS },
        },
      ],
    });
    await inBothDirections(
      withQueries(() => <Packages />),
      async (_rendered, direction) => {
        const name = said(direction, 'common.format.ijazahIn', {
          riwaya: direction === 'rtl' ? HAFS.nameAr : HAFS.nameEn,
        });
        expect(await screen.findByText(name)).toBeTruthy();
        expect(
          screen.getByRole('button', {
            name: said(direction, 'teacher.packages.a11y.options', {
              package: said(direction, 'common.format.packageShort', { subject: name, count: 12 }),
            }),
          }),
        ).toBeTruthy();
        expect(screen.queryByText(named(direction, QURAN))).toBeNull();
      },
    );
  });

  it('draws the active group and the paused group, each card its state line, its prices and «⋯», and no «غير منشورة» once published', async () => {
    await inBothDirections(
      withQueries(() => <Packages />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.packages.activeGroup', { count: 2 })),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.packages.pausedGroup', { count: 1 })),
        ).toBeTruthy();
        // 003:T135 (rule d): no card names the subject.
        expect(screen.queryByText(named(direction, QURAN))).toBeNull();
        expect(
          screen.getAllByText(
            said(direction, 'common.format.packageLine', { count: 8, minutes: 45 }),
          ),
        ).toHaveLength(2);
        expect(screen.getAllByText(said(direction, 'common.track.recitation'))).toHaveLength(1);
        expect(screen.getAllByText(said(direction, 'common.track.ijazahTrack'))).toHaveLength(2);
        expect(screen.getAllByText(said(direction, 'teacher.packages.price'))).toHaveLength(3);
        expect(screen.getAllByText(pounds(direction, 120_000))).toHaveLength(2);
        expect(screen.getAllByText(pounds(direction, 15_000))).toHaveLength(2);
        expect(screen.getByText(pounds(direction, 18_000))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.packages.enrollmentsLine', { count: 5 })),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.packages.enrollmentsLine', { count: 0 })),
        ).toBeTruthy();
        expect(screen.getAllByText(said(direction, 'teacher.packages.hiddenLine'))).toHaveLength(1);
        // 002:T266 (PR #185 r1 m18): the hidden package's card alone is dimmed.
        const dimmed = (item: typeof paused) => {
          let node = screen.getByRole('button', { name: optionsName(direction, item) }).parent;
          while (node !== null && styleOf(node)['opacity'] !== tokens.opacity.past) {
            node = node.parent;
          }
          return node !== null;
        };
        expect([recitation, ijazahTrack, paused].map(dimmed)).toEqual([false, false, true]);
        // 003:T135 (rule d): each package's «⋯» names its own track now.
        for (const item of [recitation, ijazahTrack, paused]) {
          expect(screen.getByRole('button', { name: optionsName(direction, item) })).toBeTruthy();
        }
        expect(
          screen.queryByRole('button', { name: said(direction, 'common.action.edit') }),
        ).toBeNull();
        expect(
          screen.queryByRole('button', { name: said(direction, 'teacher.packages.deactivate') }),
        ).toBeNull();
        expect(screen.queryByText(said(direction, 'status.package.unpublished'))).toBeNull();
        expect(screen.queryByText(said(direction, 'teacher.packages.lockedBanner'))).toBeNull();
      },
    );
  });

  it('opens «⋯» with «تعديل» and «إخفاء عن الطلاب الجدد», or «إظهار للطلاب الجدد» on a hidden one (50ض2)', async () => {
    await inBothDirections(
      withQueries(() => <Packages />),
      async (_rendered, direction) => {
        await fireEvent.press(
          (await screen.findAllByRole('button', { name: optionsName(direction, recitation) }))[0]!,
        );
        expect(
          screen.getAllByRole('menuitem').map((item) => item.props.accessibilityLabel as string),
        ).toEqual([
          said(direction, 'common.action.edit'),
          said(direction, 'teacher.packages.deactivate'),
        ]);
        if (direction === 'rtl') {
          expect(screen.getByRole('menuitem', { name: 'إخفاء عن الطلاب الجدد' })).toBeTruthy();
        }
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'common.a11y.close') }),
        );
        await fireEvent.press(
          // 003:T135 (rule d): its name is its own now, no longer shared with the recitation package.
          screen.getAllByRole('button', { name: optionsName(direction, paused) })[0]!,
        );
        expect(
          screen.getAllByRole('menuitem').map((item) => item.props.accessibilityLabel as string),
        ).toEqual([
          said(direction, 'common.action.edit'),
          said(direction, 'teacher.packages.activate'),
        ]);
        if (direction === 'rtl') {
          expect(screen.getByRole('menuitem', { name: 'إظهار للطلاب الجدد' })).toBeTruthy();
        }
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'common.a11y.close') }),
        );
      },
    );
  });

  it('opens the editor for a new package and for one of the list', async () => {
    await renderIn('rtl', withQueries(() => <Packages />)());
    await fireEvent.press(await screen.findByRole('button', { name: ar('teacher.packages.new') }));
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(teacher)/packages/[id]',
      params: { id: 'new' },
    });
    // «باقة جديدة» is drawn before the list arrives, so the cards' buttons are waited for (PR #120's
    // pipeline, the follow-up under T021).
    await pick('rtl', ijazahTrack, 'common.action.edit');
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(teacher)/packages/[id]',
      params: { id: ijazahTrack.id },
    });
  });

  it('marks each active package «غير منشورة» and leads from the banner’s link to the payout while unpublished (FR-315)', async () => {
    mockApi.api.teacher.packages.list.query.mockResolvedValue({
      published: false,
      packages: [recitation, ijazahTrack, paused],
    });
    await inBothDirections(
      withQueries(() => <Packages />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.packages.lockedBanner')),
        ).toBeTruthy();
        expect(screen.getAllByText(said(direction, 'status.package.unpublished'))).toHaveLength(2);
        expect(screen.getAllByText(said(direction, 'teacher.packages.hiddenLine'))).toHaveLength(1);
        // The frame «باقاتي: قبل التحقق من حساب الاستلام»: the prices in every state, no count.
        expect(screen.getAllByText(said(direction, 'teacher.packages.price'))).toHaveLength(3);
        expect(
          screen.queryByText(said(direction, 'teacher.packages.enrollmentsLine', { count: 5 })),
        ).toBeNull();
        if (direction === 'rtl') {
          expect(
            screen.getByText('لن تظهر باقاتك للطلاب حتى يتم التحقق من حساب الاستلام.'),
          ).toBeTruthy();
        }
      },
    );
    await renderIn('rtl', withQueries(() => <Packages />)());
    await fireEvent.press(
      await screen.findByRole('link', { name: ar('teacher.packages.lockedLink') }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/payout');
  });

  it('draws the empty state with the floating «باقة» as its one action', async () => {
    mockApi.api.teacher.packages.list.query.mockResolvedValue({ published: true, packages: [] });
    await inBothDirections(
      withQueries(() => <Packages />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.packages.empty.title')),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'teacher.packages.empty.text'))).toBeTruthy();
        // The back arrow and the floating button.
        expect(screen.getAllByRole('button')).toHaveLength(2);
        expect(screen.queryByText(said(direction, 'teacher.packages.lockedBanner'))).toBeNull();
      },
    );
  });

  it('draws the banner over the empty state while unpublished', async () => {
    mockApi.api.teacher.packages.list.query.mockResolvedValue({ published: false, packages: [] });
    await renderIn('rtl', withQueries(() => <Packages />)());
    expect(await screen.findByText(ar('teacher.packages.lockedBanner'))).toBeTruthy();
    expect(screen.getByText(ar('teacher.packages.empty.title'))).toBeTruthy();
  });

  it('draws the states as their own exports, in both directions', async () => {
    // 006:T034 (rule d): the frame reads the creation switches, so each state renders in a query client.
    await inBothDirections(
      withQueries(() => <PackagesEmpty />),
      (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'teacher.packages.empty.title'))).toBeTruthy();
      },
    );
    await inBothDirections(
      withQueries(() => <PackagesLocked />),
      (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'teacher.packages.lockedBanner'))).toBeTruthy();
      },
    );
  });

  it('activates a paused package in place and reads the list again', async () => {
    await renderIn('rtl', withQueries(() => <Packages />)());
    await pick('rtl', paused, 'teacher.packages.activate'); // 003:T135 (rule d): a name of its own.
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.update.mutate).toHaveBeenCalledWith({
        packageId: paused.id,
        isActive: true,
      }),
    );
    await waitFor(() => expect(mockApi.api.teacher.packages.list.query).toHaveBeenCalledTimes(2));
  });

  it('pauses a package only through its sheet, which names it and its ongoing enrollments', async () => {
    await inBothDirections(
      withQueries(() => <Packages />),
      async (_rendered, direction) => {
        await pick(direction, recitation, 'teacher.packages.deactivate');
        expect(
          await screen.findByText(
            said(direction, 'teacher.packages.deactivateSheet.title', {
              package: shortOf(direction, recitation),
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.packages.deactivateSheet.text', { count: 5 })),
        ).toBeTruthy();
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'common.action.cancel') }),
        );
      },
    );
    expect(mockApi.api.teacher.packages.update.mutate).not.toHaveBeenCalled();

    await renderIn('rtl', withQueries(() => <Packages />)());
    await pick('rtl', recitation, 'teacher.packages.deactivate');
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('teacher.packages.deactivateSheet.confirm') }),
    );
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.update.mutate).toHaveBeenCalledWith({
        packageId: recitation.id,
        isActive: false,
      }),
    );
  });

  // The owner's decision of 2026-11-02 (B26): with no ongoing enrollment, the sheet says nothing of
  // enrollments.
  it('leaves the enrollments line out of the sheet when none is ongoing', async () => {
    await inBothDirections(
      withQueries(() => <Packages />),
      async (_rendered, direction) => {
        await pick(direction, ijazahTrack, 'teacher.packages.deactivate');
        expect(
          await screen.findByText(
            said(direction, 'teacher.packages.deactivateSheet.textNoEnrollments'),
          ),
        ).toBeTruthy();
        expect(
          screen.queryByText(
            said(direction, 'teacher.packages.deactivateSheet.text', { count: 0 }),
          ),
        ).toBeNull();
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'common.action.cancel') }),
        );
      },
    );
    expect(mockApi.api.teacher.packages.update.mutate).not.toHaveBeenCalled();
  });

  // The frame «إخفاء باقة عن الطلاب الجدد» (50ض2): its words, «إخفاء الباقة» its primary button.
  it('asks as the frame does: two ongoing enrollments continue, it can be shown again, «إخفاء الباقة»', async () => {
    mockApi.api.teacher.packages.list.query.mockResolvedValue({
      published: true,
      packages: [{ ...ijazahTrack, activeEnrollmentCount: 2 }],
    });
    await renderIn('rtl', withQueries(() => <Packages />)());
    await pick('rtl', ijazahTrack, 'teacher.packages.deactivate');
    expect(
      await screen.findByText(
        'تختفي من ملفك فلا يشتريها طالب جديد. الاشتراكان الجاريان يستمران كما هما، ويمكنك إظهارها متى شئت.',
      ),
    ).toBeTruthy();
    const confirm = screen.getByRole('button', { name: 'إخفاء الباقة' });
    expect(confirm).toBeTruthy();
    expect(screen.getByRole('button', { name: 'إلغاء' })).toBeTruthy();
    await fireEvent.press(confirm);
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.update.mutate).toHaveBeenCalledWith({
        packageId: ijazahTrack.id,
        isActive: false,
      }),
    );
  });

  it('says the frame’s words with no ongoing enrollment: «… ويمكنك إظهارها متى شئت.»', async () => {
    await renderIn('rtl', withQueries(() => <Packages />)());
    await pick('rtl', ijazahTrack, 'teacher.packages.deactivate');
    expect(
      await screen.findByText('تختفي من ملفك فلا يشتريها طالب جديد، ويمكنك إظهارها متى شئت.'),
    ).toBeTruthy();
  });

  it('says so and offers a retry when the list cannot be read', async () => {
    mockApi.api.teacher.packages.list.query.mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', withQueries(() => <Packages />)());
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
  });
});

describe('PackageEditor', () => {
  const save = (direction: 'rtl' | 'ltr' = 'rtl') =>
    screen.getByRole('button', { name: said(direction, 'teacher.packages.editor.save') });
  const typeIn = async (direction: 'rtl' | 'ltr', label: MessageKey, text: string) =>
    fireEvent.changeText(screen.getByLabelText(said(direction, label)), text);

  // 003:T135 (FR-311 as amended; frame «باقة جديدة»): no subject; «المسار», and on the ijazah track
  // «الرواية» offering the teacher's approved ijazahs only (Q5 (a), F2), an older unlinked one by its
  // riwaya as typed; a recitation package names none.
  it('asks no subject: on the ijazah track «الرواية» offers the approved ijazahs only', async () => {
    mockParams = { id: 'new' };
    await inBothDirections(
      withQueries(() => <PackageEditor />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.packages.editor.newTitle')),
        ).toBeTruthy();
        expect(screen.queryByText(said(direction, 'teacher.packages.editor.subject'))).toBeNull();
        expect(screen.queryByText(said(direction, 'teacher.packages.editor.ijazah'))).toBeNull();
        await fireEvent.press(
          screen.getByRole('radio', { name: said(direction, 'common.track.ijazahTrack') }),
        );
        await fireEvent.press(
          await screen.findByRole('button', {
            name: said(direction, 'teacher.packages.editor.ijazah'),
          }),
        );
        expect(
          await screen.findByText(
            said(direction, 'common.format.ijazahIn', {
              riwaya: direction === 'rtl' ? HAFS.nameAr : HAFS.nameEn,
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'common.format.ijazahIn', { riwaya: 'قالون' })),
        ).toBeTruthy();
        expect(
          screen.queryByText(new RegExp(direction === 'rtl' ? WARSH.nameAr : 'Warsh')),
        ).toBeNull();
        expect(screen.queryByText(named(direction, QURAN))).toBeNull();
      },
    );
  });

  it('creates an ijazah-track package naming the chosen ijazah, and no subject, with its key', async () => {
    mockParams = { id: 'new' };
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await fireEvent.press(
      await screen.findByRole('radio', { name: ar('common.track.ijazahTrack') }),
    );
    for (const minutes of [30, 45, 60]) {
      expect(
        screen.getByRole('radio', {
          name: ar('teacher.packages.editor.durationOption', { minutes }),
        }),
      ).toBeTruthy();
    }
    await fireEvent.press(
      screen.getByRole('radio', {
        name: ar('teacher.packages.editor.durationOption', { minutes: 60 }),
      }),
    );
    await typeIn('rtl', 'teacher.packages.editor.sessionCount', '٨');
    await typeIn('rtl', 'teacher.packages.editor.totalPrice', '1200.5');
    expect(
      screen.getByText(
        ar('teacher.packages.editor.perSessionHint', { amount: amountOf('rtl', 15_006) }),
      ),
    ).toBeTruthy();
    // No ijazah chosen yet: the save waits for one.
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(
      screen.getByRole('button', { name: ar('teacher.packages.editor.ijazah') }),
    );
    await fireEvent.press(
      await screen.findByText(ar('common.format.ijazahIn', { riwaya: HAFS.nameAr })),
    );
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.done') }));
    await fireEvent.press(save());
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.create.mutate).toHaveBeenCalledWith({
        track: 'ijazah_track',
        credentialId: '0193a6f0-0000-7000-8000-0000000000c1',
        sessionCount: 8,
        sessionDurationMinutes: 60,
        price_piasters: 120_050,
        isActive: true,
        idempotencyKey: 'package-key-0193a6f0-1',
      }),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
  });

  it('creates a recitation package naming no ijazah and no subject', async () => {
    mockParams = { id: 'new' };
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await typeIn('rtl', 'teacher.packages.editor.sessionCount', '8');
    await typeIn('rtl', 'teacher.packages.editor.totalPrice', '1200');
    await fireEvent.press(save());
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.create.mutate).toHaveBeenCalledWith({
        track: 'recitation',
        sessionCount: 8,
        sessionDurationMinutes: 30,
        price_piasters: 120_000,
        isActive: true,
        idempotencyKey: 'package-key-0193a6f0-1',
      }),
    );
  });

  it('shows the teacher’s share of the price as it is typed, rounded up, at the rate the platform answers (003:T104, Q-A3 (a))', async () => {
    mockParams = { id: 'new' };
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await typeIn('rtl', 'teacher.packages.editor.totalPrice', '1000.01');
    // 100 001 piasters at 70% is 70 000.7, rounded up to 70 001.
    expect(
      await screen.findByText(
        ar('money.packageEditor.teacherShare', { amount: amountOf('rtl', 70_001), percent: 70 }),
      ),
    ).toBeTruthy();
  });

  it('follows the rate the platform answers, not a rate of its own (003:T104)', async () => {
    mockApi.value.client.publicConfig.mockResolvedValue({
      supportEmail: 'support@ijazah.test',
      termsVersion: '2026-10',
      checkout: CHECKOUT_POLLING,
      teacherSharePercent: 65,
      paymentMode: 'test',
      // B-P4 round 2 (Q-B1 (a); rule d): the programme's switch, off as seeded.
      programmeEnabled: false,
    });
    mockParams = { id: 'new' };
    await renderIn('ltr', withQueries(() => <PackageEditor />)());
    await typeIn('ltr', 'teacher.packages.editor.totalPrice', '1000');
    expect(
      await screen.findByText(
        translate('en', 'money.packageEditor.teacherShare', {
          amount: amountOf('ltr', 65_000),
          percent: 65,
        }),
      ),
    ).toBeTruthy();
  });

  it('draws no share while the rate cannot be read, and the price can still be typed (003:T104)', async () => {
    mockApi.value.client.publicConfig.mockRejectedValue(new Error('down'));
    mockParams = { id: 'new' };
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await typeIn('rtl', 'teacher.packages.editor.totalPrice', '1000');
    await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
    expect(screen.queryByText(/نصيبك/)).toBeNull();
  });

  it("shows the other teachers' average price per session for the new package's track and length (003:T113)", async () => {
    mockApi.api.teacher.packages.averagePrice.query.mockResolvedValue({
      // 006:T058 (rule d; FR-704a): in dollars.
      averagePerSession_usd_cents: 431,
    });
    mockParams = { id: 'new' };
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    expect(
      await screen.findByText(ar('money.packageEditor.averageDollars', { amount: '4.31' })),
    ).toBeTruthy();
    expect(mockApi.api.teacher.packages.averagePrice.query).toHaveBeenCalledWith({
      track: 'recitation',
      sessionDurationMinutes: 30,
    });
  });

  it("asks the average for a frozen package's own track and length (003:T113)", async () => {
    mockApi.api.teacher.packages.averagePrice.query.mockResolvedValue({
      averagePerSession_usd_cents: 320,
    });
    mockParams = { id: recitation.id };
    await renderIn('ltr', withQueries(() => <PackageEditor />)());
    expect(
      await screen.findByText(
        translate('en', 'money.packageEditor.averageDollars', { amount: '3.20' }),
      ),
    ).toBeTruthy();
    expect(mockApi.api.teacher.packages.averagePrice.query).toHaveBeenCalledWith({
      track: 'recitation',
      sessionDurationMinutes: 45,
    });
  });

  it('draws no average when fewer than three teachers have one (003:T113)', async () => {
    mockParams = { id: 'new' };
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await waitFor(() => expect(mockApi.api.teacher.packages.averagePrice.query).toHaveBeenCalled());
    expect(screen.queryByText(/متوسط/)).toBeNull();
  });

  it('cannot send 53 sessions or a price of zero', async () => {
    mockParams = { id: 'new' };
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await typeIn('rtl', 'teacher.packages.editor.sessionCount', '53');
    await typeIn('rtl', 'teacher.packages.editor.totalPrice', '1200');
    expect(
      screen.getByText(ar('teacher.packages.editor.error.sessionCount', { min: 1, max: 52 })),
    ).toBeTruthy();
    expect(save().props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(save());
    await typeIn('rtl', 'teacher.packages.editor.sessionCount', '52');
    await typeIn('rtl', 'teacher.packages.editor.totalPrice', '0');
    expect(screen.getByText(ar('teacher.packages.editor.error.price'))).toBeTruthy();
    await fireEvent.press(save());
    expect(mockApi.api.teacher.packages.create.mutate).not.toHaveBeenCalled();
  });

  it('edits a package with no enrollment: its values filled in, the change sent as typed', async () => {
    mockParams = { id: ijazahTrack.id };
    await inBothDirections(
      withQueries(() => <PackageEditor />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.packages.editor.title')),
        ).toBeTruthy();
        expect(
          await screen.findByText(said(direction, 'teacher.packages.editor.editNote')),
        ).toBeTruthy();
        expect(screen.getByDisplayValue('12')).toBeTruthy();
        expect(screen.getByDisplayValue('2160')).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'teacher.packages.editor.frozenHint')),
        ).toBeNull();
      },
    );
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await screen.findByDisplayValue('2160');
    await fireEvent.press(
      screen.getByRole('radio', {
        name: ar('teacher.packages.editor.durationOption', { minutes: 30 }),
      }),
    );
    await typeIn('rtl', 'teacher.packages.editor.totalPrice', '1500');
    await fireEvent.press(save());
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.update.mutate).toHaveBeenCalledWith({
        packageId: ijazahTrack.id,
        sessionCount: 12,
        track: 'ijazah_track',
        sessionDurationMinutes: 30,
        price_piasters: 150_000,
      }),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
  });

  it('shows a frozen package’s track and length as fixed and never sends them (FR-312)', async () => {
    mockParams = { id: recitation.id };
    await inBothDirections(
      withQueries(() => <PackageEditor />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.packages.editor.frozenHint')),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'common.track.recitation'))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'common.format.duration', { minutes: 45 })),
        ).toBeTruthy();
        expect(screen.queryByRole('radio')).toBeNull();
      },
    );
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await screen.findByDisplayValue('1200');
    await typeIn('rtl', 'teacher.packages.editor.totalPrice', '1300');
    await fireEvent.press(save());
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.update.mutate).toHaveBeenCalledWith({
        packageId: recitation.id,
        sessionCount: 8,
        price_piasters: 130_000,
      }),
    );
  });

  // 003:T135 (rule d over the subject's refusal): an ijazah that is no longer the teacher's approved
  // one is said on «الرواية»; the save stays and resends under the same key.
  it('says plainly that the ijazah is not approved, stays, and resends with the same key', async () => {
    mockParams = { id: 'new' };
    mockApi.api.teacher.packages.create.mutate.mockRejectedValueOnce(
      apiError('CONFLICT', [{ path: 'credentialId', code: 'ijazah_not_approved' }]),
    );
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await fireEvent.press(
      await screen.findByRole('radio', { name: ar('common.track.ijazahTrack') }),
    );
    await fireEvent.press(
      screen.getByRole('button', { name: ar('teacher.packages.editor.ijazah') }),
    );
    await fireEvent.press(
      await screen.findByText(ar('common.format.ijazahIn', { riwaya: HAFS.nameAr })),
    );
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.done') }));
    await typeIn('rtl', 'teacher.packages.editor.sessionCount', '8');
    await typeIn('rtl', 'teacher.packages.editor.totalPrice', '1200');
    await fireEvent.press(save());
    expect(
      await screen.findByText(ar('teacher.packages.editor.error.ijazahNotApproved')),
    ).toBeTruthy();
    expect(mockNavigate).not.toHaveBeenCalledWith('back');
    await fireEvent.press(save());
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.create.mutate).toHaveBeenCalledTimes(2),
    );
    const keys = mockApi.api.teacher.packages.create.mutate.mock.calls.map(
      ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
    );
    expect(new Set(keys).size).toBe(1);
  });

  it('shows an ijazah-track package’s ijazah fixed on editing', async () => {
    mockParams = { id: ijazahTrack.id };
    mockApi.api.teacher.packages.list.query.mockResolvedValue({
      published: true,
      packages: [
        recitation,
        {
          ...ijazahTrack,
          ijazah: { credentialId: '0193a6f0-0000-7000-8000-0000000000c1', riwaya: HAFS },
        },
      ],
    });
    await inBothDirections(
      withQueries(() => <PackageEditor />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(
            said(direction, 'common.format.ijazahIn', {
              riwaya: direction === 'rtl' ? HAFS.nameAr : HAFS.nameEn,
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.queryByRole('button', { name: said(direction, 'teacher.packages.editor.ijazah') }),
        ).toBeNull();
      },
    );
  });

  // PR #174 r1 C1: an ijazah-track package that names an ijazah never turns onto مسار الحفظ (the
  // server refuses it, `catalog/packages.service.ts`), so its track is shown fixed, as a recitation
  // package's is, and its own track is the one sent.
  it('shows the track fixed on an ijazah-track package that names an ijazah, and sends its own track', async () => {
    mockParams = { id: ijazahTrack.id };
    mockApi.api.teacher.packages.list.query.mockResolvedValue({
      published: true,
      packages: [
        recitation,
        {
          ...ijazahTrack,
          ijazah: { credentialId: '0193a6f0-0000-7000-8000-0000000000c1', riwaya: HAFS },
        },
      ],
    });
    await inBothDirections(
      withQueries(() => <PackageEditor />),
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'common.track.ijazahTrack'))).toBeTruthy();
        expect(
          screen.queryByRole('radio', { name: said(direction, 'common.track.recitation') }),
        ).toBeNull();
      },
    );
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await screen.findByDisplayValue('2160');
    await typeIn('rtl', 'teacher.packages.editor.totalPrice', '1500');
    await fireEvent.press(save());
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.update.mutate).toHaveBeenCalledWith(
        expect.objectContaining({ packageId: ijazahTrack.id, track: 'ijazah_track' }),
      ),
    );
  });

  it('says plainly that an enrollment has frozen the package, reads it again, and draws the package’s own track and length, not the unsent choice', async () => {
    mockParams = { id: ijazahTrack.id };
    for (const direction of ['rtl', 'ltr'] as const) {
      queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      mockApi.api.teacher.packages.list.query.mockClear();
      mockApi.api.teacher.packages.list.query.mockResolvedValueOnce({
        published: true,
        packages: [recitation, ijazahTrack, paused],
      });
      // The re-read answers the package frozen: an enrollment came in meanwhile (FR-312).
      mockApi.api.teacher.packages.list.query.mockResolvedValueOnce({
        published: true,
        packages: [recitation, { ...ijazahTrack, frozen: true, activeEnrollmentCount: 1 }, paused],
      });
      mockApi.api.teacher.packages.update.mutate.mockRejectedValueOnce(apiError('PACKAGE_FROZEN'));
      await renderIn(direction, withQueries(() => <PackageEditor />)());
      await screen.findByDisplayValue('2160');
      // The unsent choice: the other track and 30 minutes, where the package is the ijazah track of
      // 60 minutes.
      await fireEvent.press(
        screen.getByRole('radio', { name: said(direction, 'common.track.recitation') }),
      );
      await fireEvent.press(
        screen.getByRole('radio', {
          name: said(direction, 'teacher.packages.editor.durationOption', { minutes: 30 }),
        }),
      );
      await fireEvent.press(save(direction));
      expect(
        await screen.findByText(said(direction, 'teacher.packages.editor.error.frozen')),
      ).toBeTruthy();
      expect(mockNavigate).not.toHaveBeenCalledWith('back');
      await waitFor(() => expect(mockApi.api.teacher.packages.list.query).toHaveBeenCalledTimes(2));
      expect(
        await screen.findByText(said(direction, 'teacher.packages.editor.frozenHint')),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'common.track.ijazahTrack'))).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'common.format.duration', { minutes: 60 })),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'common.track.recitation'))).toBeNull();
      expect(
        screen.queryByText(said(direction, 'common.format.duration', { minutes: 30 })),
      ).toBeNull();
      expect(screen.queryByRole('radio')).toBeNull();
    }
  });
});
