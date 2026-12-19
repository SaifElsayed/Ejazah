// T201 (SRS DEC-135; FR-AUTH-5, FR-LOC-3, NFR-USE-3 as amended; FR-131 as amended): the settings
// both account tabs draw offer «اللغة» and «المظهر», in both languages. «اختيار اللغة» lists «لغة
// الجهاز» (the default, the phone's language under it), «العربية» and «English»; a choice is
// stored on the account (the language it opens in), kept on the phone, and switches the app.
// «اختيار المظهر» lists the device's (the default), «فاتح» and «داكن», applied at once.
// 002:T234 (frames st110, st111; E's te54): «اللغة» pushes a page of its own; «المظهر» shows the
// choice's icon with `chevron-down` and opens a menu of three icons.
import type { MeOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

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
import { AccountSettings, LanguagePage } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
  },
}));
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
  mockNavigate.mockReset();
  mockApi.api.account.setLanguage.mutate.mockResolvedValue({});
});
afterEach(() => {
  chooseLanguage('device');
  chooseAppearance('device');
  setLocale('ar');
  kept.clear();
});

/** The Lucide drawings (`lucide-<name>`) under `node`, in order. */
const drawingsIn = (node: { readonly children: readonly unknown[] }) => {
  const found: string[] = [];
  const walk = (child: unknown) => {
    if (child === null || typeof child !== 'object') return;
    const host = child as { props?: Record<string, unknown>; children?: readonly unknown[] };
    const named = host.props?.['className'];
    if (typeof named === 'string') {
      found.push(...named.split(' ').filter((part) => part.startsWith('lucide-')));
    }
    for (const next of host.children ?? []) walk(next);
  };
  for (const child of node.children) walk(child);
  return found;
};

const appearanceRow = (direction: 'rtl' | 'ltr' = 'rtl') =>
  screen.getByRole('button', { name: new RegExp(said(direction, 'account.appearance.title')) });

function languagePage() {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={queries}>
      <LanguagePage />
    </QueryClientProvider>
  );
}

describe('the language and the appearance (T201)', () => {
  it('shows «اللغة» with its choice, the device by default', async () => {
    await inBothDirections(settings, (_rendered, direction) => {
      expect(
        screen.getByRole('button', {
          name: new RegExp(
            `${said(direction, 'account.language')}.*${said(direction, 'account.languageChoice.device')}`,
          ),
        }),
      ).toBeTruthy();
    });
  });

  // 002:T234 (frame st110, design note 26): a page of its own, not a sheet.
  it('pushes «اللغة» as its own page, opening no sheet (002:T234)', async () => {
    await renderIn('rtl', settings());
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(ar('account.language')) }));
    expect(mockNavigate.mock.calls).toEqual([['/language']]);
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });

  it("draws «اللغة» as a page: the bar, the device's language first with the phone's under it, «العربية», «English», and the note (002:T234)", async () => {
    await inBothDirections(languagePage, (_rendered, direction) => {
      expect(screen.getByRole('header', { name: said(direction, 'account.language') })).toBeTruthy();
      const radios = screen.getAllByRole('radio');
      expect(radios).toHaveLength(3);
      expect(radios[0]?.props['accessibilityState']).toMatchObject({ checked: true });
      expect(screen.getByText(said(direction, 'account.languageChoice.note'))).toBeTruthy();
    });
    await renderIn('rtl', languagePage());
    // The phone is in Arabic: its language is named under «لغة الجهاز».
    expect(screen.getAllByText(ar('account.languages.ar'))).toHaveLength(2);
    expect(screen.getByText(ar('account.languages.en'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: ar('common.a11y.back') }));
    expect(mockNavigate.mock.calls).toEqual([['back']]);
  });

  it('chooses English on the page: stored on the account, kept on the phone, the app switches, and the page stays', async () => {
    await renderIn('rtl', languagePage());
    await fireEvent.press(screen.getAllByRole('radio')[2]!);
    await waitFor(() =>
      expect(mockApi.api.account.setLanguage.mutate).toHaveBeenCalledWith({ language: 'en' }),
    );
    await waitFor(() => expect(getLocale()).toBe('en'));
    expect(getLanguageChoice()).toBe('en');
    expect(kept.get('ijazah.choice.language')).toBe('en');
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("chooses «لغة الجهاز» back: the phone's language goes on the account", async () => {
    await act(async () => chooseLanguage('en'));
    await renderIn('ltr', languagePage());
    await fireEvent.press(screen.getAllByRole('radio')[0]!);
    await waitFor(() =>
      expect(mockApi.api.account.setLanguage.mutate).toHaveBeenCalledWith({ language: 'ar' }),
    );
    await waitFor(() => expect(getLocale()).toBe('ar'));
    expect(getLanguageChoice()).toBe('device');
  });

  // 002:T234 (frame st111, design note 27): the row's trailing is the choice's icon and
  // `chevron-down`, named by the choice; no text value.
  it('shows «المظهر» as the choice’s icon with chevron-down, named by the choice (002:T234)', async () => {
    await inBothDirections(settings, (_rendered, direction) => {
      const row = appearanceRow(direction);
      expect(drawingsIn(row)).toEqual(['lucide-smartphone', 'lucide-chevron-down']);
      expect(within(row).queryByText(said(direction, 'account.appearance.device'))).toBeNull();
      expect(within(row).getByLabelText(said(direction, 'account.appearance.device'))).toBeTruthy();
    });
  });

  it('opens a menu of three icons named «حسب الجهاز», «فاتح», «داكن», the device’s checked, with no sheet (002:T234)', async () => {
    await renderIn('rtl', settings());
    await fireEvent.press(appearanceRow());
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.queryByRole('header', { name: ar('account.appearance.title') })).toBeNull();
    const items = screen.getAllByRole('menuitem');
    expect(items.map((item) => item.props['accessibilityLabel'])).toEqual([
      ar('account.appearance.device'),
      ar('account.appearance.light'),
      ar('account.appearance.dark'),
    ]);
    expect(items.map((item) => drawingsIn(item))).toEqual([
      ['lucide-smartphone'],
      ['lucide-sun'],
      ['lucide-moon'],
    ]);
    expect(items.map((item) => item.props['accessibilityState']?.checked)).toEqual([
      true,
      false,
      false,
    ]);
    // Icons alone: no item draws its name as text.
    for (const item of items) expect(within(item).queryAllByText(/./)).toHaveLength(0);
  });

  it('applies «داكن» from the menu at once, kept on the phone, and the row shows the moon', async () => {
    await renderIn('rtl', settings());
    await fireEvent.press(appearanceRow());
    await fireEvent.press(screen.getByRole('menuitem', { name: ar('account.appearance.dark') }));
    expect(getAppearance()).toBe('dark');
    expect(kept.get('ijazah.choice.appearance')).toBe('dark');
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
    expect(drawingsIn(appearanceRow())).toEqual(['lucide-moon', 'lucide-chevron-down']);
  });
});
