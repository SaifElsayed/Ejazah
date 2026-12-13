// T201 (SRS DEC-135; FR-AUTH-5, FR-LOC-3, NFR-USE-3 as amended; FR-131 as amended): the settings
// both account tabs draw offer «اللغة» and «المظهر», in both languages. «اختيار اللغة» lists «لغة
// الجهاز» (the default, the phone's language under it), «العربية» and «English»; a choice is
// stored on the account (the language it opens in), kept on the phone, and switches the app.
// «اختيار المظهر» lists the device's (the default), «فاتح» and «داكن», applied at once.
import type { MeOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { chooseAppearance, getAppearance } from '../../../design/theme';
import {
  chooseLanguage,
  getLanguageChoice,
  getLocale,
  type MessageKey,
  setLocale,
  translate,
} from '../../../i18n';
import { fakeApi } from '../__tests__/api-double';
import { AccountSettings } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({ router: { push: () => undefined } }));
jest.mock('../../../lib/time-zone', () => ({ deviceTimeZone: () => 'Africa/Cairo' }));
jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageCode: 'ar' }],
  useLocales: () => [{ languageCode: 'ar' }],
}));
jest.mock('expo-secure-store', () => {
  const kept = new Map<string, string>();
  return {
    kept,
    AFTER_FIRST_UNLOCK: 0,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
});
const kept = jest.requireMock<{ kept: Map<string, string> }>('expo-secure-store').kept;

const me: MeOutput = {
  userId: '0193a6f0-0000-7000-8000-000000000002',
  role: 'student',
  displayName: 'أمل حسن',
  email: 'amal@example.com',
  gender: 'female',
  dateOfBirth: '2000-01-01',
  preferredLanguage: 'ar',
  timezone: 'Africa/Cairo',
  signInMethod: 'google',
  memberSince: '2026-02-02T09:00:00Z',
  accountStatus: 'active',
  landing: 'student_home',
} as MeOutput;

const said = (direction: 'rtl' | 'ltr', key: MessageKey) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);
const ar = (key: MessageKey) => translate('ar', key);

function settings() {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={queries}>
      <AccountSettings me={me} />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.api.account.setLanguage.mutate.mockResolvedValue({});
});
afterEach(() => {
  chooseLanguage('device');
  chooseAppearance('device');
  setLocale('ar');
  kept.clear();
});

describe('the language and the appearance (T201)', () => {
  it('shows «اللغة» and «المظهر» with their choices, the device by default', async () => {
    await inBothDirections(settings, (_rendered, direction) => {
      expect(
        screen.getByRole('button', {
          name: new RegExp(
            `${said(direction, 'account.language')}.*${said(direction, 'account.languageChoice.device')}`,
          ),
        }),
      ).toBeTruthy();
      expect(
        screen.getByRole('button', {
          name: new RegExp(
            `${said(direction, 'account.appearance.title')}.*${said(direction, 'account.appearance.device')}`,
          ),
        }),
      ).toBeTruthy();
    });
  });

  it("opens «اختيار اللغة»: the device's language first with the phone's under it, then «العربية» and «English»", async () => {
    await renderIn('rtl', settings());
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(ar('account.language')) }));
    expect(screen.getByRole('header', { name: ar('account.language') })).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios[0]?.props['accessibilityState']).toMatchObject({ checked: true });
    expect(screen.getAllByText(ar('account.languageChoice.device')).length).toBeGreaterThan(0);
    // The phone is in Arabic: its language is named under «لغة الجهاز».
    expect(screen.getAllByText(ar('account.languages.ar'))).toHaveLength(2);
    expect(screen.getByText(ar('account.languages.en'))).toBeTruthy();
    expect(screen.getByText(ar('account.languageChoice.note'))).toBeTruthy();
  });

  it('chooses English: stored on the account, kept on the phone, and the app switches', async () => {
    await renderIn('rtl', settings());
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(ar('account.language')) }));
    await fireEvent.press(screen.getAllByRole('radio')[2]!);
    await waitFor(() =>
      expect(mockApi.api.account.setLanguage.mutate).toHaveBeenCalledWith({ language: 'en' }),
    );
    await waitFor(() => expect(getLocale()).toBe('en'));
    expect(getLanguageChoice()).toBe('en');
    expect(kept.get('ijazah.choice.language')).toBe('en');
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });

  it("chooses «لغة الجهاز» back: the phone's language goes on the account", async () => {
    await act(async () => chooseLanguage('en'));
    await renderIn('ltr', settings());
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(translate('en', 'account.language')) }),
    );
    await fireEvent.press(screen.getAllByRole('radio')[0]!);
    await waitFor(() =>
      expect(mockApi.api.account.setLanguage.mutate).toHaveBeenCalledWith({ language: 'ar' }),
    );
    await waitFor(() => expect(getLocale()).toBe('ar'));
    expect(getLanguageChoice()).toBe('device');
  });

  it('opens «اختيار المظهر» and applies «داكن» at once, kept on the phone', async () => {
    await renderIn('rtl', settings());
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('account.appearance.title')) }),
    );
    expect(screen.getByRole('header', { name: ar('account.appearance.title') })).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios[0]?.props['accessibilityState']).toMatchObject({ checked: true });
    expect(screen.getByText(ar('account.appearance.light'))).toBeTruthy();
    await fireEvent.press(screen.getByText(ar('account.appearance.dark')));
    expect(getAppearance()).toBe('dark');
    expect(kept.get('ijazah.choice.appearance')).toBe('dark');
    expect(
      screen.getByRole('button', {
        name: new RegExp(`${ar('account.appearance.title')}.*${ar('account.appearance.dark')}`),
      }),
    ).toBeTruthy();
  });
});
