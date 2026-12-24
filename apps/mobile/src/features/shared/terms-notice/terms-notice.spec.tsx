// R1 T205 as amended (SRS FR-AUTH-11, DEC-143; Terms §13 as amended; the owner's Q1 (a) and his
// «أوافق» of 2026-12-13; frame «قبول الشروط المحدّثة» without its blocking): while `account.me`
// answers `pending.termsToAccept { version, effectiveOn }`, the app shows once a sheet over what is
// open: what changes (the Terms page opens with a summary of the changes, as the notice mail says),
// the effective day in the person's zone, a link to the Terms in the browser tab (T208) and «أوافق»,
// which sends `account.acceptTerms({ termsVersion })`. Closing it hides it for that version, kept on
// the phone; a newer version shows it again. Nothing is refused for the Terms.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { formatFullDate } from '../../../lib/formatters';
import { apiError, fakeApi } from '../__tests__/api-double';
import { TermsNotice } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({
  ...jest.requireActual<typeof import('../../../lib/api')>('../../../lib/api'),
  useApi: () => mockApi.value,
}));

const mockOpenBrowser = jest.fn<(url: string) => Promise<unknown>>();
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (url: string) => mockOpenBrowser(url),
}));

// The phone's secure store, kept in a map the cases clear.
const mockKept = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 0,
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
  getItem: (key: string) => mockKept.get(key) ?? null,
  setItem: (key: string, value: string) => void mockKept.set(key, value),
  getItemAsync: async (key: string) => mockKept.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void mockKept.set(key, value),
  deleteItemAsync: async (key: string) => void mockKept.delete(key),
}));

const said = (direction: 'rtl' | 'ltr', key: MessageKey, values?: Record<string, string>) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);

// 23:30 UTC on the 26th is the 27th in Cairo: the day is the person's.
const EFFECTIVE_ON = '2026-12-26T23:30:00.000Z';
const USER = '0193a6f0-0000-7000-8000-000000000001';

const account = (termsToAccept?: { version: string; effectiveOn?: string }) => ({
  userId: USER,
  timezone: 'Africa/Cairo',
  pending: termsToAccept === undefined ? {} : { termsToAccept },
});

let queries = new QueryClient();
const withQueries = (ui: ReactElement) => (
  <QueryClientProvider client={queries}>{ui}</QueryClientProvider>
);

const lede = (direction: 'rtl' | 'ltr') =>
  said(direction, 'account.termsNotice.lede', {
    date: formatFullDate(EFFECTIVE_ON, 'Africa/Cairo', direction === 'rtl' ? 'ar' : 'en'),
  });

beforeEach(() => {
  mockApi = fakeApi();
  queries = new QueryClient();
  mockKept.clear();
  mockOpenBrowser.mockReset();
  mockOpenBrowser.mockResolvedValue({ type: 'dismiss' });
});

describe('the notice of updated Terms (R1 T205)', () => {
  it.each(['rtl', 'ltr'] as const)(
    'says what changes and the effective day in the person’s zone, with the link and «أوافق» (%s)',
    async (direction) => {
      await renderIn(
        direction,
        withQueries(
          <TermsNotice account={account({ version: '2026-12', effectiveOn: EFFECTIVE_ON })} />,
        ),
      );
      expect(await screen.findByText(said(direction, 'account.termsNotice.title'))).toBeTruthy();
      expect(screen.getByText(lede(direction))).toBeTruthy();
      expect(lede(direction)).toContain('27');
      expect(
        screen.getByRole('button', { name: said(direction, 'account.termsNotice.agree') }),
      ).toBeTruthy();
      expect(
        screen.getByRole('button', {
          name: new RegExp(said(direction, 'account.termsNotice.read')),
        }),
      ).toBeTruthy();
    },
  );

  it('says no day when the server names none', async () => {
    await renderIn('rtl', withQueries(<TermsNotice account={account({ version: '2026-12' })} />));
    expect(await screen.findByText(said('rtl', 'account.termsNotice.ledeNoDate'))).toBeTruthy();
  });

  it('shows nothing while no version is to be accepted', async () => {
    await renderIn('rtl', withQueries(<TermsNotice account={account()} />));
    expect(screen.queryByText(said('rtl', 'account.termsNotice.title'))).toBeNull();
  });

  it('opens the Terms in the browser tab, in the app’s language, and stays open', async () => {
    process.env['EXPO_PUBLIC_API_URL'] = 'https://api.test/';
    await renderIn(
      'rtl',
      withQueries(
        <TermsNotice account={account({ version: '2026-12', effectiveOn: EFFECTIVE_ON })} />,
      ),
    );
    await fireEvent.press(
      await screen.findByRole('button', {
        name: new RegExp(said('rtl', 'account.termsNotice.read')),
      }),
    );
    await waitFor(() =>
      expect(mockOpenBrowser).toHaveBeenCalledWith(
        'https://api.test/terms?lang=ar&theme=light&from=app',
      ),
    );
    expect(screen.getByText(said('rtl', 'account.termsNotice.title'))).toBeTruthy();
  });

  it('accepts the version with «أوافق», then hides, and reads the account again', async () => {
    const invalidate = jest.spyOn(queries, 'invalidateQueries');
    await renderIn(
      'rtl',
      withQueries(
        <TermsNotice account={account({ version: '2026-12', effectiveOn: EFFECTIVE_ON })} />,
      ),
    );
    await fireEvent.press(
      await screen.findByRole('button', { name: said('rtl', 'account.termsNotice.agree') }),
    );
    await waitFor(() =>
      expect(mockApi.api.account.acceptTerms.mutate).toHaveBeenCalledWith({
        termsVersion: '2026-12',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByText(said('rtl', 'account.termsNotice.title'))).toBeNull(),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['account', 'me'] });
  });

  it('says a failed acceptance in place and stays open', async () => {
    mockApi.api.account.acceptTerms.mutate.mockRejectedValueOnce(apiError('INTERNAL'));
    await renderIn(
      'rtl',
      withQueries(
        <TermsNotice account={account({ version: '2026-12', effectiveOn: EFFECTIVE_ON })} />,
      ),
    );
    await fireEvent.press(
      await screen.findByRole('button', { name: said('rtl', 'account.termsNotice.agree') }),
    );
    expect(await screen.findByText(said('rtl', 'common.state.actionError'))).toBeTruthy();
    expect(screen.getByText(said('rtl', 'account.termsNotice.title'))).toBeTruthy();
  });

  it('closed, it is hidden for that version, kept on the phone, and a newer version shows it again', async () => {
    const notice = (version: string) =>
      withQueries(<TermsNotice account={account({ version, effectiveOn: EFFECTIVE_ON })} />);
    const rendered = await renderIn('rtl', notice('2026-12'));
    await fireEvent.press(
      await screen.findByRole('button', { name: said('rtl', 'common.a11y.close') }),
    );
    await waitFor(() =>
      expect(screen.queryByText(said('rtl', 'account.termsNotice.title'))).toBeNull(),
    );
    expect(mockApi.api.account.acceptTerms.mutate).not.toHaveBeenCalled();
    await rendered.unmount();

    // A new launch on the same phone: not shown again for the same version.
    const relaunched = await renderIn('rtl', notice('2026-12'));
    await act(async () => undefined);
    expect(screen.queryByText(said('rtl', 'account.termsNotice.title'))).toBeNull();
    await relaunched.unmount();

    // A newer version is shown.
    await renderIn('rtl', notice('2027-03'));
    expect(await screen.findByText(said('rtl', 'account.termsNotice.title'))).toBeTruthy();
  });

  it('keeps a closing for its own account only', async () => {
    const rendered = await renderIn(
      'rtl',
      withQueries(
        <TermsNotice account={account({ version: '2026-12', effectiveOn: EFFECTIVE_ON })} />,
      ),
    );
    expect(await screen.findByText(said('rtl', 'account.termsNotice.title'))).toBeTruthy();
    await fireEvent.press(
      await screen.findByRole('button', { name: said('rtl', 'common.a11y.close') }),
    );
    await waitFor(() =>
      expect(screen.queryByText(said('rtl', 'account.termsNotice.title'))).toBeNull(),
    );
    await rendered.unmount();
    await renderIn(
      'rtl',
      withQueries(
        <TermsNotice
          account={{
            ...account({ version: '2026-12', effectiveOn: EFFECTIVE_ON }),
            userId: '0193a6f0-0000-7000-8000-000000000002',
          }}
        />,
      ),
    );
    expect(await screen.findByText(said('rtl', 'account.termsNotice.title'))).toBeTruthy();
  });
});
