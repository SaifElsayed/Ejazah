// 002:T240 (diff B #74; frame st154 «عرض الإجازة»): «إجازتك», one issued ijazah's own page, in Arabic
// and English. Ready: its pages' pictures through their signed links, each opening larger, the number
// in groups of four, and the download, the PDF through a link of its own in the browser. With no
// picture, or one that does not load: the number and the download. Revoked, or not signed off yet:
// said plainly, no link asked for. A link refused says so and reads the certificates again.
import type { CertificateItem, MeOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { CertificateView } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({ ijazahId: '0193a6f0-0000-7000-8000-0000000000c1' }),
}));
const mockOpenBrowser = jest.fn(async (_url: string) => ({ type: 'opened' }));
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (url: string) => mockOpenBrowser(url),
}));

const IJAZAH_ID = '0193a6f0-0000-7000-8000-0000000000c1';
const LINK = 'https://files.ijazah.test/ijazahs/c1.pdf?signature=1';
const PAGES = [1, 2].map(
  (page) => `https://files.ijazah.test/ijazahs/c1.page-${String(page)}.png?signature=1`,
);
const RIWAYA = 'حفص عن عاصم';
const READY: CertificateItem = {
  ijazahId: IJAZAH_ID,
  subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'القرآن', nameEn: 'Quran' },
  teacherName: 'أحمد المصري',
  riwaya: RIWAYA,
  certificateNumber: '7K3MQ9TD2XWB8HRN',
  issuedAt: '2026-11-20T10:00:00.000Z',
  revoked: false,
  ready: true,
};

const said = (direction: Direction, key: MessageKey, values?: Record<string, string | number>) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);
const ar = (key: MessageKey) => translate('ar', key);
const list = jest.fn<(input?: unknown) => Promise<unknown>>();
const link = jest.fn<(input: unknown) => Promise<unknown>>();

let queries: QueryClient;
const ui = () => (
  <QueryClientProvider client={queries}>
    <CertificateView />
  </QueryClientProvider>
);
const pictures = (direction: Direction) =>
  screen.queryAllByLabelText(said(direction, 'common.format.ijazahIn', { riwaya: RIWAYA }), {
    exact: true,
  });
const download = (direction: Direction) =>
  screen.queryByRole('button', { name: said(direction, 'student.certificate.view.download') });

beforeEach(() => {
  mockApi = fakeApi();
  list.mockReset();
  link.mockReset();
  mockOpenBrowser.mockClear();
  jest.mocked(router.back).mockClear();
  Object.assign(mockApi.api, { certificates: { list: { query: list }, link: { query: link } } });
  list.mockResolvedValue({ items: [READY] });
  link.mockResolvedValue({ link: LINK, pages: PAGES });
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, {
    userId: '0193a6f0-0000-7000-8000-000000000001',
    timezone: 'Africa/Cairo',
  } as MeOutput);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('CertificateView (002:T240, st154)', () => {
  it('draws the pages’ pictures, the number and the download under «إجازتك», and goes back', async () => {
    await inBothDirections(ui, async (_rendered, direction) => {
      await waitFor(() => expect(pictures(direction)).toHaveLength(2));
      expect(pictures(direction).map((image) => image.props['source'])).toEqual(
        PAGES.map((uri) => ({ uri })),
      );
      expect(link).toHaveBeenLastCalledWith({ ijazahId: IJAZAH_ID });
      expect(screen.getByText(said(direction, 'student.certificate.view.number'))).toBeTruthy();
      expect(screen.getByText(/7K3M-Q9TD-2XWB-8HRN/)).toBeTruthy();
      expect(download(direction)).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'common.a11y.back') }),
      );
      expect(router.back).toHaveBeenCalled();
    });
  });

  it('opens the pictures larger, over the page', async () => {
    await renderIn('rtl', ui());
    await waitFor(() => expect(pictures('rtl')).toHaveLength(2));
    await fireEvent.press(pictures('rtl')[0] as never);
    expect(pictures('rtl').length).toBeGreaterThan(2);
  });

  it('downloads through a link of its own, in the browser', async () => {
    await renderIn('rtl', ui());
    await waitFor(() => expect(pictures('rtl')).toHaveLength(2));
    await fireEvent.press(download('rtl') as never);
    await waitFor(() => expect(mockOpenBrowser).toHaveBeenCalledWith(LINK));
    expect(link).toHaveBeenCalledTimes(2);
  });

  it.each([[{ link: LINK, pages: [] }], [{ link: LINK }]])(
    'a certificate with no picture: the number and the download only (%j)',
    async (answer) => {
      link.mockResolvedValue(answer);
      await inBothDirections(ui, async (_rendered, direction) => {
        expect(await screen.findByText(/7K3M-Q9TD-2XWB-8HRN/)).toBeTruthy();
        await waitFor(() => expect(link).toHaveBeenCalled());
        expect(pictures(direction)).toHaveLength(0);
        expect(download(direction)).toBeTruthy();
      });
    },
  );

  it('a picture that does not load leaves the number and the download', async () => {
    await renderIn('rtl', ui());
    await waitFor(() => expect(pictures('rtl')).toHaveLength(2));
    await fireEvent(pictures('rtl')[0] as never, 'error');
    expect(pictures('rtl')).toHaveLength(0);
    expect(download('rtl')).toBeTruthy();
  });

  it.each([
    [{ revoked: true, ready: false }, 'student.certificate.revoked.title'],
    [{ ready: false }, 'student.ijazahRequest.preparing'],
  ] as const)('%j: said plainly, nothing to open and no link asked for', async (state, key) => {
    list.mockResolvedValue({ items: [{ ...READY, ...state }] });
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, key))).toBeTruthy();
      expect(download(direction)).toBeNull();
      expect(pictures(direction)).toHaveLength(0);
    });
    expect(link).not.toHaveBeenCalled();
  });

  it('revoked while it is open: says so, then shows neither picture nor download', async () => {
    list.mockResolvedValueOnce({ items: [READY] });
    list.mockResolvedValue({ items: [{ ...READY, revoked: true, ready: false }] });
    link.mockRejectedValue(apiError('CONFLICT', [{ path: 'ijazahId', code: 'revoked' }]));
    await renderIn('rtl', ui());
    expect(await screen.findByText(ar('student.certificate.revoked.title'))).toBeTruthy();
    await waitFor(() => expect(download('rtl')).toBeNull());
    expect(list).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['revoked', 'student.certificate.revoked.title'],
    ['not_ready', 'student.credentials.refused.notReady'],
  ] as const)('a download refused `%s` says so and reads the list again', async (code, key) => {
    await renderIn('rtl', ui());
    await waitFor(() => expect(pictures('rtl')).toHaveLength(2));
    link.mockRejectedValue(apiError('CONFLICT', [{ path: 'ijazahId', code }]));
    await fireEvent.press(download('rtl') as never);
    expect(await screen.findByText(ar(key))).toBeTruthy();
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(mockOpenBrowser).not.toHaveBeenCalled();
  });

  it('an ijazah not among the student’s: the error and a retry, no link asked for', async () => {
    list.mockResolvedValue({ items: [] });
    await renderIn('rtl', ui());
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
    expect(link).not.toHaveBeenCalled();
  });
});
