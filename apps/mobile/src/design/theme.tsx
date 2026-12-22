// T031: the theme and direction providers (ADR 0020 D7, R-MOBILE-4/5). A component asks the theme
// for a semantic colour (`useTheme().color.primary`), never the palette or a literal; light or
// dark follows the system unless a surface is drawn on one scheme (the live session). The
// direction follows the active locale (lib/direction.ts). The provider also sets the scheme's CSS
// variables, so a NativeWind colour class follows the same scheme (`colorVariables`).
//
// T078: the navigators take their colours from the same tokens (`navigationTheme`, given at the
// root layout); without it every stack draws react-navigation's light default behind its screens.
//
// T201 (SRS DEC-135; NFR-USE-3 as amended): «المظهر» offers the device's (the default), «فاتح» and
// «داكن»; the choice is kept on the phone (`expo-secure-store`, read at the module's load as the
// language's is) and the provider applies it at once, with no restart. DirectionProvider also
// follows the phone's language under «لغة الجهاز» (`useFollowDeviceLanguage`, i18n/index.ts).
import { DefaultTheme, type Theme as NavigationTheme } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';
import { StatusBar, StyleSheet, useColorScheme, View } from 'react-native';
import { vars } from 'nativewind';

import { useFollowDeviceLanguage, useLocale } from '../i18n';
import {
  type Direction,
  DirectionContext,
  directionOf,
  syncNativeDirection,
} from '../lib/direction';
import { type ColorScheme, type ColorToken, tokens } from './tokens';

export interface Theme {
  readonly scheme: ColorScheme;
  /** The semantic colours of the scheme in force. */
  readonly color: Readonly<Record<ColorToken, string>>;
}

const themeOf = (scheme: ColorScheme): Theme => ({ scheme, color: tokens.color[scheme] });

const ThemeContext = createContext<Theme>(themeOf('light'));

/**
 * The CSS variables a Tailwind colour class reads (`bg-primary` is `var(--color-primary)`,
 * design/tailwind.config.js), with the values of `scheme`.
 */
export function colorVariables(
  scheme: ColorScheme,
): Readonly<Record<`--color-${ColorToken}`, string>> {
  return Object.fromEntries(
    Object.entries(tokens.color[scheme]).map(([name, value]) => [`--color-${name}`, value]),
  ) as Record<`--color-${ColorToken}`, string>;
}

const variablesOf = { light: vars(colorVariables('light')), dark: vars(colorVariables('dark')) };

const navigationThemeOf = (scheme: ColorScheme): NavigationTheme => {
  const color = tokens.color[scheme];
  return {
    dark: scheme === 'dark',
    colors: {
      primary: color.primary,
      // A native stack draws each screen's card and its own container in `background`, the
      // system bars' insets included; the headers, hidden here, would draw in `card`.
      background: color.bg,
      card: color.bg,
      text: color.text,
      border: color.border,
      notification: color.danger,
    },
    fonts: DefaultTheme.fonts,
  };
};

// Built on first use: a spec that mocks expo-router whole still loads this module.
const navigationThemes: Partial<Record<ColorScheme, NavigationTheme>> = {};

/** The navigators' theme for `scheme`, one object per scheme. */
export function navigationTheme(scheme: ColorScheme): NavigationTheme {
  return (navigationThemes[scheme] ??= navigationThemeOf(scheme));
}

/** The person's choice on «المظهر»: the device's scheme, or one of the two. */
export type AppearanceChoice = 'device' | ColorScheme;

const APPEARANCES: readonly string[] = ['device', 'light', 'dark'] satisfies AppearanceChoice[];
const KEPT_APPEARANCE = 'ijazah.choice.appearance';
const keptOptions: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

/** The kept choice; nothing kept, a value it does not know, or a store it cannot read is the device. */
function keptAppearance(): AppearanceChoice {
  try {
    const kept = SecureStore.getItem(KEPT_APPEARANCE, keptOptions) ?? null;
    return kept !== null && APPEARANCES.includes(kept) ? (kept as AppearanceChoice) : 'device';
  } catch {
    return 'device';
  }
}

let appearance: AppearanceChoice = keptAppearance();
const appearanceListeners = new Set<() => void>();

/** The person's choice on «المظهر». */
export function getAppearance(): AppearanceChoice {
  return appearance;
}

/** Keeps `next` on the phone and applies it at once; a store that cannot be written still applies it. */
export function chooseAppearance(next: AppearanceChoice): void {
  try {
    SecureStore.setItem(KEPT_APPEARANCE, next, keptOptions);
  } catch {
    console.warn('The appearance choice could not be kept on the phone.');
  }
  if (next === appearance) return;
  appearance = next;
  for (const listener of appearanceListeners) listener();
}

function subscribeToAppearance(listener: () => void): () => void {
  appearanceListeners.add(listener);
  return () => appearanceListeners.delete(listener);
}

/** The person's choice on «المظهر», re-rendering on a change. */
export function useAppearance(): AppearanceChoice {
  return useSyncExternalStore(subscribeToAppearance, getAppearance, getAppearance);
}

/** The person's choice over the system's scheme, or `scheme` when the surface is drawn on one. */
export function ThemeProvider({
  scheme,
  children,
}: {
  readonly scheme?: ColorScheme;
  readonly children: ReactNode;
}) {
  const system = useColorScheme();
  const choice = useAppearance();
  const chosen: ColorScheme =
    scheme ?? (choice !== 'device' ? choice : system === 'dark' ? 'dark' : 'light');
  const theme = useMemo(() => themeOf(chosen), [chosen]);
  return (
    <ThemeContext.Provider value={theme}>
      {/* T258: the phone's clock and battery are read on the page's own colour, whichever is chosen. */}
      <StatusBar barStyle={chosen === 'dark' ? 'light-content' : 'dark-content'} />
      <View style={[styles.fill, variablesOf[chosen]]}>{children}</View>
    </ThemeContext.Provider>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });

/**
 * T258: the colours of what a sheet, or a dialog, holds. In dark mode the sheet is a step lighter than
 * the page, so what lies on it is a step lighter too (the mock-up's `.sheet`); in light mode the
 * page's own.
 */
export function SheetColours({ children }: { readonly children: ReactNode }) {
  const theme = useTheme();
  const sheet = useMemo(() => {
    if (theme.scheme === 'light') return theme;
    const { color } = theme;
    return {
      scheme: theme.scheme,
      color: {
        ...color,
        bg: color.surface,
        surface: color['surface-strong'],
        'surface-raised': color['border-strong'],
        border: color['border-strong'],
        hover: color['border-strong'],
      },
    };
  }, [theme]);
  return <ThemeContext.Provider value={sheet}>{children}</ThemeContext.Provider>;
}

/** The theme in force. */
export function useTheme(): Theme {
  return useContext(ThemeContext);
}

/**
 * The direction of the active locale, written to the native layout when it changes (`sync`, which
 * reloads the app once; injectable for tests). It also follows the phone's language under «لغة
 * الجهاز» (T201), being mounted once, at the root.
 */
export function DirectionProvider({
  sync = syncNativeDirection,
  children,
}: {
  readonly sync?: (direction: Direction) => boolean;
  readonly children: ReactNode;
}) {
  useFollowDeviceLanguage();
  const direction = directionOf(useLocale());
  useEffect(() => {
    sync(direction);
  }, [direction, sync]);
  return <DirectionContext.Provider value={direction}>{children}</DirectionContext.Provider>;
}
