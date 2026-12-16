// 006:T064 (SRS DEC-147; FR-805): «بلد التجربة» in «إعدادات الحساب», only while the server's payment
// mode is `test`: the twenty countries and «بلا», the choice sent as a test country and shown, and
// the prices read again after it.
import type { MeOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import catalogue from '../../../i18n/ar.json';
import { ME_QUERY_KEY } from '../../../lib/account';
import { playCountry } from '../../../lib/play-country';
import { setSession } from '../../../lib/session';
import { apiError, fakeApi } from '../__tests__/api-double';
import { AccountSettingsScreen } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const me: MeOutput = {
  userId: '0193a6f0-0000-7000-8000-000000000003',
  role: 'student',
  displayName: 'يوسف أحمد',
  email: 'yousef@example.com',
  gender: 'male',
  dateOfBirth: '2004-03-12',
  preferredLanguage: 'ar',
  timezone: 'Africa/Cairo',
  signInMethod: 'email',
  signInMethods: ['email'],
  memberSince: '2026-02-02T09:00:00Z',
  accountStatus: 'active',
  landing: 'student_home',
};
const ar = (key: MessageKey) => translate('ar', key);
const TITLE = 'account.trialCountry.title';

function settings() {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
  mockApi.api.account.me.query.mockResolvedValue(me);
  const invalidate = jest.spyOn(queries, 'invalidateQueries');
  const screenIn = () => (
    <QueryClientProvider client={queries}>
      <AccountSettingsScreen onLeave={jest.fn()} onDelete={jest.fn()} />
    </QueryClientProvider>
  );
  return { screenIn, invalidate };
}

async function inMode(paymentMode: 'test' | 'live') {
  const config = await mockApi.value.client.publicConfig();
  mockApi.value.client.publicConfig.mockClear().mockResolvedValue({ ...config, paymentMode });
}

const row = () => screen.findByRole('button', { name: new RegExp(ar(TITLE)) });

beforeEach(() => {
  mockApi = fakeApi();
  setSession({ kind: 'signed-in', landing: 'student_home' });
});
afterEach(async () => {
  await act(async () => playCountry.chooseTrialCountry(null));
});

describe('«بلد التجربة» (006:T064)', () => {
  it('shows the row in test mode, in both directions', async () => {
    await inBothDirections(settings().screenIn, async (_rendered, direction) => {
      const said = translate(direction === 'rtl' ? 'ar' : 'en', TITLE);
      expect(await screen.findByText(said)).toBeTruthy();
    });
  });

  it('offers the twenty countries and «بلا», sends the choice as a test country and shows it', async () => {
    const { screenIn, invalidate } = settings();
    await renderIn('rtl', screenIn());
    await fireEvent.press(await row());
    const names = [
      ar('account.trialCountry.none'),
      ...Object.values(catalogue.money.country as Record<string, string>),
    ];
    expect(names).toHaveLength(21);
    const options = screen.getAllByRole('radio');
    expect(options).toHaveLength(21);
    for (const name of names) expect(screen.getByRole('radio', { name })).toBeTruthy();
    expect(invalidate).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('radio', { name: ar('money.country.KW') }));
    expect(playCountry.stamp(new Headers()).get('x-pricing-country')).toBe('KW;test');
    expect(screen.queryAllByRole('radio')).toEqual([]);
    expect(screen.getByText(ar('money.country.KW'))).toBeTruthy();
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('goes back to no country by hand on «بلا»', async () => {
    playCountry.chooseTrialCountry('SA');
    await renderIn('rtl', settings().screenIn());
    await fireEvent.press(await row());
    expect(screen.getByRole('radio', { name: ar('money.country.SA'), checked: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: ar('account.trialCountry.none') }));
    expect(playCountry.trialCountry()).toBeNull();
  });

  it('is absent in live mode, and lets go of a country chosen before', async () => {
    await inMode('live');
    playCountry.chooseTrialCountry('SA');
    await renderIn('rtl', settings().screenIn());
    await waitFor(() => expect(playCountry.trialCountry()).toBeNull());
    expect(screen.queryByText(ar(TITLE))).toBeNull();
  });

  it('is absent while the mode is not read', async () => {
    mockApi.value.client.publicConfig.mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', settings().screenIn());
    await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
    expect(screen.queryByText(ar(TITLE))).toBeNull();
  });
});
