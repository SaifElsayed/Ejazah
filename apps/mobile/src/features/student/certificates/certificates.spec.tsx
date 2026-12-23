// T020 of specs/005-certification (FR-607; R-HONEST-6): the student's ijazahs tab, in Arabic and
// English. Each ijazah «إجازة برواية …» (002:T240, frames st126, st155), the granting teacher's name and the day it was issued in the
// student's zone; a ready one opens its own page (`certificate-view.spec.tsx`); one being prepared
// reads «قيد الإعداد» and a revoked one «مسحوبة», and neither opens. With none, the empty state.
//
// R2 T210 (the owner's A1 (أ); frames «إجازاتي», «إجازاتي فارغة», «إجازاتي: إجازة مسحوبة»): «إجازاتي»
// is a page pushed from «حسابي» now, so its header goes back; a revoked ijazah reads «مسحوبة» in red
// (DEC-130); with none, the empty state sits under the same header, leading to «اشتراكاتي».
import type { CertificateItem, MeOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen } from '@testing-library/react-native';

import {
  colour,
  inBothDirections,
  renderIn,
  styleOf,
} from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatDate } from '../../../lib/formatters';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { Certificates } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
const mockNavigate = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    navigate: (route: unknown) => mockNavigate(route),
    replace: (route: unknown) => mockNavigate(route),
    dismissTo: (route: unknown) => mockNavigate(route),
    push: (route: unknown) => mockPush(route),
    back: () => mockNavigate('back'),
    canGoBack: () => false,
  },
}));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));

const CAIRO = 'Africa/Cairo';
const TEACHER = 'الشيخ أحمد المصري';
const OTHER_TEACHER = 'الشيخ محمود';
const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };
const TAJWEED = {
  id: '0193a6f0-0000-7000-8000-0000000000a2',
  nameAr: 'التجويد',
  nameEn: 'Tajweed',
};
const SHATIBIYYA = {
  id: '0193a6f0-0000-7000-8000-0000000000a3',
  nameAr: 'متن الشاطبية',
  nameEn: 'Shatibiyya',
};

const READY: CertificateItem = {
  ijazahId: '0193a6f0-0000-7000-8000-0000000000c1',
  subject: QURAN,
  riwaya: 'حفص عن عاصم',
  teacherName: TEACHER,
  issuedAt: '2026-11-20T10:00:00.000Z',
  revoked: false,
  ready: true,
};
const PREPARING: CertificateItem = {
  ijazahId: '0193a6f0-0000-7000-8000-0000000000c2',
  subject: TAJWEED,
  riwaya: 'شعبة عن عاصم',
  teacherName: OTHER_TEACHER,
  issuedAt: '2026-11-18T10:00:00.000Z',
  revoked: false,
  ready: false,
};
const REVOKED: CertificateItem = {
  ijazahId: '0193a6f0-0000-7000-8000-0000000000c3',
  subject: SHATIBIYYA,
  riwaya: 'ورش عن نافع',
  teacherName: TEACHER,
  issuedAt: '2026-10-01T10:00:00.000Z',
  revoked: true,
  ready: false,
};

const me = { userId: '0193a6f0-0000-7000-8000-000000000001', timezone: CAIRO } as MeOutput;
const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: Record<string, string | number>) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey) => translate('ar', key);
const list = jest.fn<(input?: unknown) => Promise<unknown>>();
const link = jest.fn<(input: unknown) => Promise<unknown>>();

let queries: QueryClient;
const ui = () => (
  <QueryClientProvider client={queries}>
    <Certificates />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  list.mockReset();
  link.mockReset();
  mockPush.mockReset();
  mockNavigate.mockReset();
  Object.assign(mockApi.api, { certificates: { list: { query: list }, link: { query: link } } });
  list.mockResolvedValue({ items: [READY, PREPARING, REVOKED] });
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('Certificates (T020, FR-607)', () => {
  it('draws each ijazah: ready, being prepared, revoked', async () => {
    await inBothDirections(ui, async (_rendered, direction) => {
      const named = ({ riwaya = '' }: CertificateItem) =>
        said(direction, 'common.format.ijazahIn', { riwaya });
      expect(await screen.findByText(named(READY))).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.credentials.title'))).toBeTruthy();
      expect(screen.getByText(named(PREPARING))).toBeTruthy();
      expect(screen.getByText(named(REVOKED))).toBeTruthy();
      expect(screen.queryByText(QURAN.nameAr)).toBeNull();
      expect(
        screen.getByText(
          said(direction, 'student.credentials.teacherIssued', {
            teacher: TEACHER,
            date: formatDate(READY.issuedAt, CAIRO, localeOf(direction)),
          }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.credentials.view'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.credentials.preparing'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'status.ijazah.revoked'))).toBeTruthy();
      // Only the ready one can be opened; the other button is the header's back.
      expect(
        screen
          .getAllByRole('button')
          .filter(
            (button) => button.props['accessibilityLabel'] !== said(direction, 'common.a11y.back'),
          ),
      ).toHaveLength(1);
    });
  });

  it('is a pushed page: its header names it and goes back to «حسابي» (R2 T210)', async () => {
    await inBothDirections(ui, async (_rendered, direction) => {
      await screen.findByText(said(direction, 'student.credentials.view'));
      expect(
        screen.getByRole('header', { name: said(direction, 'student.credentials.title') }),
      ).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'common.a11y.back') }),
      );
    });
    expect(mockNavigate.mock.calls).toEqual([
      ['/(student)/(tabs)/account'],
      ['/(student)/(tabs)/account'],
    ]);
  });

  it('draws «مسحوبة» in red, and «قيد الإعداد» in the neutral tone (R2 T210, DEC-130)', async () => {
    await inBothDirections(ui, async (_rendered, direction) => {
      const revoked = await screen.findByText(said(direction, 'status.ijazah.revoked'));
      expect(styleOf(revoked)['color']).toBe(colour('light', 'danger'));
      const preparing = screen.getByText(said(direction, 'student.credentials.preparing'));
      expect(styleOf(preparing)['color']).not.toBe(colour('light', 'danger'));
    });
  });

  it('titles the teacher by the student’s gender, never twice (T235’s helper)', async () => {
    queries.setQueryData(ME_QUERY_KEY, { ...me, gender: 'female' });
    list.mockResolvedValue({
      items: [
        { ...READY, teacherName: 'فاطمة علي' },
        { ...PREPARING, teacherName: 'المعلمة هدى' },
      ],
    });
    await renderIn('rtl', ui());
    const line = (teacher: string, at: string) =>
      said('rtl', 'student.credentials.teacherIssued', {
        teacher,
        date: formatDate(at, CAIRO, 'ar'),
      });
    const titled = said('rtl', 'common.party.titled', { gender: 'female', name: 'فاطمة علي' });
    expect(await screen.findByText(line(titled, READY.issuedAt))).toBeTruthy();
    expect(screen.getByText(line('المعلمة هدى', PREPARING.issuedAt))).toBeTruthy();
  });

  it('names one by its subject from a server that answers no riwaya', async () => {
    const { riwaya: _riwaya, ...older } = READY;
    list.mockResolvedValue({ items: [older] });
    await renderIn('rtl', ui());
    expect(await screen.findByText(QURAN.nameAr)).toBeTruthy();
  });

  it('opens a ready one on its own page, asking for no link here', async () => {
    for (const direction of ['rtl', 'ltr'] as const) {
      await renderIn(direction, ui());
      await fireEvent.press(
        await screen.findByRole('button', {
          name: new RegExp(said(direction, 'student.credentials.view')),
        }),
      );
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/(student)/certificates/[ijazahId]',
        params: { ijazahId: READY.ijazahId },
      });
      expect(link).not.toHaveBeenCalled();
      await cleanup();
    }
  });

  it('never opens a revoked one or one being prepared', async () => {
    await renderIn('rtl', ui());
    await fireEvent.press(await screen.findByText(ar('status.ijazah.revoked')));
    await fireEvent.press(screen.getByText(/ورش عن نافع/));
    await fireEvent.press(screen.getByText(ar('student.credentials.preparing')));
    await fireEvent.press(screen.getByText(/شعبة عن عاصم/));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('with none: the empty state under the page’s header, leading to «اشتراكاتي» (R2 T210)', async () => {
    list.mockResolvedValue({ items: [] });
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'student.credentials.empty.title')),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.credentials.empty.text'))).toBeTruthy();
      expect(
        screen.getByRole('button', { name: said(direction, 'common.a11y.back') }),
      ).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'student.credentials.empty.action') }),
      );
    });
    expect(mockNavigate).toHaveBeenCalledWith('/(student)/(tabs)/enrollments');
  });

  it('a failed read on opening: the retry state', async () => {
    list.mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', ui());
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
  });
});
