// T031: the theme and direction providers (ADR 0020 D7, R-MOBILE-4/5). Light or dark follows the
// system; the direction follows the active locale.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Text } from 'react-native';

import { setLocale } from '../i18n';
import { useDirection } from '../lib/direction';
import {
  chooseAppearance,
  colorVariables,
  DirectionProvider,
  getAppearance,
  navigationTheme,
  SheetColours,
  ThemeProvider,
  useAppearance,
  useTheme,
} from './theme';
import { tokens } from './tokens';

// The system's scheme, as React Native's hook reads it from the Appearance module.
const mockSystemScheme = jest.fn<() => 'light' | 'dark' | null>(() => 'light');
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockSystemScheme(),
}));

// T201: the phone's language (DirectionProvider follows it) and the choices kept on the phone.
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

beforeEach(() => setLocale('ar'));
afterEach(() => {
  mockSystemScheme.mockReset();
  mockSystemScheme.mockReturnValue('light');
});

describe('ThemeProvider', () => {
  it('gives the light scheme by default', async () => {
    const { result } = await renderHook(() => useTheme(), {
      wrapper: ({ children }: { children: ReactNode }) => <ThemeProvider>{children}</ThemeProvider>,
    });
    expect(result.current.scheme).toBe('light');
    expect(result.current.color.primary).toBe(tokens.color.light.primary);
  });

  it('follows the system to dark', async () => {
    mockSystemScheme.mockReturnValue('dark');
    const { result } = await renderHook(() => useTheme(), {
      wrapper: ({ children }: { children: ReactNode }) => <ThemeProvider>{children}</ThemeProvider>,
    });
    expect(result.current.scheme).toBe('dark');
    expect(result.current.color.bg).toBe(tokens.color.dark.bg);
  });

  it('takes a fixed scheme for a surface drawn on one (the live session)', async () => {
    const { result } = await renderHook(() => useTheme(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ThemeProvider scheme="dark">{children}</ThemeProvider>
      ),
    });
    expect(result.current.scheme).toBe('dark');
  });
});

describe('colorVariables', () => {
  it('names every semantic colour of the scheme as the variable a Tailwind class reads', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const variables = colorVariables(scheme);
      expect(Object.keys(variables)).toHaveLength(Object.keys(tokens.color[scheme]).length);
      expect(variables['--color-primary']).toBe(tokens.color[scheme].primary);
      expect(variables['--color-on-primary-muted']).toBe(tokens.color[scheme]['on-primary-muted']);
    }
  });
});

// T078: the navigators draw each screen's card and their own container in the navigation theme's
// `background`; react-navigation's default is a light grey, which showed behind the system bars of
// every pushed screen in the dark scheme.
describe('navigationTheme', () => {
  it("gives the navigators each scheme's background, never react-navigation's default", () => {
    for (const scheme of ['light', 'dark'] as const) {
      const theme = navigationTheme(scheme);
      expect(theme.dark).toBe(scheme === 'dark');
      expect(theme.colors.background).toBe(tokens.color[scheme].bg);
      expect(theme.colors.card).toBe(tokens.color[scheme].bg);
      expect(theme.colors.text).toBe(tokens.color[scheme].text);
      expect(theme.colors.border).toBe(tokens.color[scheme].border);
      expect(theme.colors.primary).toBe(tokens.color[scheme].primary);
      expect(theme.colors.notification).toBe(tokens.color[scheme].danger);
    }
  });

  it('keeps one theme object per scheme, so the navigators do not redraw on every render', () => {
    expect(navigationTheme('dark')).toBe(navigationTheme('dark'));
    expect(navigationTheme('light')).not.toBe(navigationTheme('dark'));
  });
});

describe('DirectionProvider', () => {
  it('derives the direction from the active locale and syncs the native layout', async () => {
    const sync = jest.fn((_direction: 'rtl' | 'ltr') => false);
    const { result } = await renderHook(() => useDirection(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <DirectionProvider sync={sync}>{children}</DirectionProvider>
      ),
    });
    expect(result.current.direction).toBe('rtl');
    expect(sync).toHaveBeenLastCalledWith('rtl');
    await act(async () => setLocale('en'));
    expect(result.current.direction).toBe('ltr');
    expect(sync).toHaveBeenLastCalledWith('ltr');
  });
});

// T201 (SRS DEC-135; NFR-USE-3 as amended): «المظهر» offers the device's (the default), «فاتح» and
// «داكن», kept on the phone and applied by the provider without a restart.
describe('the appearance (T201)', () => {
  afterEach(() => {
    chooseAppearance('device');
    kept.clear();
  });

  const themed = ({ children }: { children: ReactNode }) => (
    <ThemeProvider>{children}</ThemeProvider>
  );

  it('applies dark without a restart, then follows the device again', async () => {
    const { result } = await renderHook(() => useTheme(), { wrapper: themed });
    expect(result.current.scheme).toBe('light');
    await act(async () => chooseAppearance('dark'));
    expect(result.current.scheme).toBe('dark');
    expect(result.current.color.bg).toBe(tokens.color.dark.bg);
    await act(async () => chooseAppearance('device'));
    expect(result.current.scheme).toBe('light');
  });

  it('applies light over a dark device', async () => {
    mockSystemScheme.mockReturnValue('dark');
    const { result } = await renderHook(() => useTheme(), { wrapper: themed });
    expect(result.current.scheme).toBe('dark');
    await act(async () => chooseAppearance('light'));
    expect(result.current.scheme).toBe('light');
  });

  it('keeps the choice on the phone, and a surface drawn on one scheme keeps it', async () => {
    const { result } = await renderHook(() => ({ choice: useAppearance(), theme: useTheme() }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ThemeProvider scheme="light">{children}</ThemeProvider>
      ),
    });
    await act(async () => chooseAppearance('dark'));
    expect(kept.get('ijazah.choice.appearance')).toBe('dark');
    expect(getAppearance()).toBe('dark');
    expect(result.current.choice).toBe('dark');
    expect(result.current.theme.scheme).toBe('light');
  });

  it('opens in the kept choice; a kept value it does not know is the device', () => {
    const launch = (choice: string) => {
      let loaded: typeof import('./theme') | undefined;
      jest.isolateModules(() => {
        jest
          .requireMock<{ kept: Map<string, string> }>('expo-secure-store')
          .kept.set('ijazah.choice.appearance', choice);
        loaded = jest.requireActual<typeof import('./theme')>('./theme');
      });
      if (loaded === undefined) throw new Error('the module did not load');
      return loaded.getAppearance();
    };
    expect(launch('dark')).toBe('dark');
    expect(launch('sepia')).toBe('device');
  });
});

describe('SheetColours (T258)', () => {
  const inSheet = (scheme: 'light' | 'dark') =>
    renderHook(() => useTheme(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ThemeProvider scheme={scheme}>
          <SheetColours>{children}</SheetColours>
        </ThemeProvider>
      ),
    });

  it('draws what a dark sheet holds a step lighter, and leaves the light look as it is', async () => {
    const dark = (await inSheet('dark')).result.current.color;
    expect(dark.bg).toBe(tokens.color.dark.surface);
    expect(dark.surface).toBe(tokens.color.dark['surface-strong']);
    expect(dark.text).toBe(tokens.color.dark.text);
    expect((await inSheet('light')).result.current.color).toEqual(tokens.color.light);
  });
});

describe("the phone's own bar (T258)", () => {
  it.each([
    ['light', 'dark-content'],
    ['dark', 'light-content'],
  ] as const)('is read on the %s look', async (scheme, style) => {
    const { StatusBar } = jest.requireActual<typeof import('react-native')>('react-native');
    const props = jest.spyOn(StatusBar, 'pushStackEntry');
    await render(
      <ThemeProvider scheme={scheme}>
        <Text>نص</Text>
      </ThemeProvider>,
    );
    expect(props.mock.calls.at(-1)?.[0]).toMatchObject({ barStyle: style });
    props.mockRestore();
  });
});
