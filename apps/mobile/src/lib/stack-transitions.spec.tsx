// T214 (FR-208): the page transitions. A pushed screen comes in from the reading direction's end on
// Android and by the system's push on iOS; a modal rises, a transparent modal fades, a form sheet
// keeps the native sheet; each is a fade while the device asks for less motion, the setting's change
// included. Every Stack of the app takes them; the email sign-in (T202) and the two legal routes
// (T208) keep their own animation.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, renderHook, waitFor } from '@testing-library/react-native';
import type { ComponentType, ReactNode } from 'react';
import { AccessibilityInfo, I18nManager, Platform } from 'react-native';

import AuthLayout from '../app/(auth)/_layout';
import CheckoutLayout from '../app/(student)/checkout/_layout';
import StudentLayout from '../app/(student)/_layout';
import TeacherLayout from '../app/(teacher)/_layout';
import RootLayout from '../app/_layout';
import { fakeProcedures } from '../features/shared/__tests__/api-double';
import { setSession } from './session';
import { useStackTransitions } from './stack-transitions';

type Options = Readonly<Record<string, unknown>>;

/** What the last render gave the Stack: its own options and each named screen's. */
let mockStackOptions: Options | undefined;
const mockScreens = new Map<string, Options>();
jest.mock('expo-router', () => {
  const Stack = (props: { readonly screenOptions?: Options; readonly children?: ReactNode }) => {
    mockStackOptions = props.screenOptions;
    return props.children ?? null;
  };
  Stack.Screen = (props: { readonly name: string; readonly options?: Options }) => {
    mockScreens.set(props.name, props.options ?? {});
    return null;
  };
  return {
    Stack,
    ThemeProvider: ({ children }: { readonly children: ReactNode }) => children,
    Redirect: () => null,
    useSegments: () => ['(auth)', 'welcome'],
    DefaultTheme: { colors: {}, fonts: {} },
    DarkTheme: { colors: {}, fonts: {} },
  };
});

// The root layout's surroundings, as its own spec stands them in (__tests__/root-layout.spec.tsx).
jest.mock('./direction', () => ({
  ...jest.requireActual<typeof import('./direction')>('./direction'),
  syncNativeDirection: () => false,
}));
jest.mock('@sentry/react-native', () => ({ wrap: (root: unknown) => root }));
jest.mock('./reporting', () => ({
  initReporting: jest.fn(() => false),
  reportCrash: jest.fn(),
  setReportingRoute: jest.fn(),
  setReportingUser: jest.fn(),
}));
const mockApi = fakeProcedures();
const mockPending = () => new Promise(() => undefined);
jest.mock('./client', () => ({
  ...jest.requireActual<typeof import('./client')>('./client'),
  createApiClient: () => ({
    api: { ...mockApi, platform: { publicConfig: { query: mockPending } } },
    publicConfig: mockPending,
  }),
}));
jest.mock('expo-application', () => ({ nativeBuildVersion: '41' }));
jest.mock('../features/shared/auth/providers', () => ({
  nativeIdentity: jest.fn(),
  signOutProviders: jest.fn(async () => undefined),
}));
// The device's insets, which the root's modal takes.
const mockTop = 24;
const mockBottom = 16;
const mockNone = 0;
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual<object>('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: mockTop, bottom: mockBottom, left: mockNone, right: mockNone }),
}));

const STACKS: readonly (readonly [string, ComponentType])[] = [
  ['the root', RootLayout],
  ['(auth)', AuthLayout],
  ['(student)', StudentLayout],
  ['(teacher)', TeacherLayout],
  ['(student)/checkout', CheckoutLayout],
];

type Os = 'android' | 'ios';
interface Device {
  readonly os: Os;
  readonly rtl: boolean;
  readonly reduced: boolean;
}
const DEVICES: readonly Device[] = (['android', 'ios'] as const).flatMap((os) =>
  [true, false].flatMap((rtl) => [false, true].map((reduced) => ({ os, rtl, reduced }))),
);
const named = ({ os, rtl, reduced }: Device) =>
  `${os}, ${rtl ? 'right-to-left' : 'left-to-right'}, reduce motion ${reduced ? 'on' : 'off'}`;

/** FR-208's move of a pushed screen. */
const PUSHED: Readonly<Record<Os, (rtl: boolean) => string>> = {
  android: (rtl) => (rtl ? 'ios_from_left' : 'ios_from_right'),
  ios: () => 'default',
};
const pushed = ({ os, rtl, reduced }: Device) => (reduced ? 'fade' : PUSHED[os](rtl));

const listeners = new Set<(reduced: boolean) => void>();
function phone({ os, rtl, reduced }: Device): void {
  jest.replaceProperty(Platform, 'OS', os);
  jest.replaceProperty(I18nManager, 'isRTL', rtl);
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduced);
}
/** The person turns «إزالة الرسوم المتحركة» on or off while the app is open. */
const turnReduceMotion = (on: boolean) => act(async () => listeners.forEach((told) => told(on)));

/** What the navigator resolves for a route: the Stack's options under the screen's own. */
const resolved = (route: string): Options => ({ ...mockStackOptions, ...mockScreens.get(route) });

/** Draws a layout until its Stack is there (the root waits for the faces) and the setting is read. */
async function draw(Layout: ComponentType) {
  mockStackOptions = undefined;
  const drawn = await render(<Layout />);
  await waitFor(() => expect(mockStackOptions).toBeDefined());
  await act(async () => undefined);
  return drawn;
}

beforeEach(() => {
  listeners.clear();
  mockStackOptions = undefined;
  mockScreens.clear();
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((
    event: string,
    told: (reduced: boolean) => void,
  ) => {
    if (event === 'reduceMotionChanged') listeners.add(told);
    return { remove: () => listeners.delete(told) };
  }) as never);
  process.env['EXPO_PUBLIC_API_URL'] = 'https://api.test';
  setSession({ kind: 'signed-out' });
});
afterEach(() => {
  delete process.env['EXPO_PUBLIC_API_URL'];
  jest.restoreAllMocks();
});

describe.each(STACKS)('the pushed screens of %s', (_name, Layout) => {
  it.each(DEVICES.map((device) => [named(device), device] as const))(
    'move as FR-208 says on %s',
    async (_device, device) => {
      phone(device);
      await draw(Layout);
      expect(mockStackOptions).toMatchObject({ headerShown: false, animation: pushed(device) });
      // The duration, the swipe back and the system's back stay the platform's.
      expect(Object.keys(mockStackOptions ?? {}).sort()).toEqual(
        // These two groups' pages take the device's insets in the page itself (T267).
        Layout === CheckoutLayout || Layout === AuthLayout
          ? ['animation', 'contentStyle', 'headerShown']
          : ['animation', 'headerShown'],
      );
    },
  );

  it('follow the setting changed while the app is open, and stop listening when it goes', async () => {
    phone({ os: 'android', rtl: true, reduced: false });
    const { unmount } = await draw(Layout);
    expect(mockStackOptions?.['animation']).toBe('ios_from_left');
    await turnReduceMotion(true);
    expect(mockStackOptions?.['animation']).toBe('fade');
    await turnReduceMotion(false);
    expect(mockStackOptions?.['animation']).toBe('ios_from_left');
    expect(listeners.size).toBeGreaterThan(0);
    await unmount();
    expect(listeners.size).toBe(0);
  });
});

describe.each(DEVICES.map((device) => [named(device), device] as const))(
  'on %s',
  (_name, device) => {
    beforeEach(() => phone(device));

    it('the time-zone modal rises, or fades with reduce motion on', async () => {
      await draw(RootLayout);
      expect(resolved('time-zone')).toMatchObject({
        presentation: 'modal',
        animation: device.reduced ? 'fade' : 'slide_from_bottom',
        contentStyle: {
          paddingTop: device.os === 'ios' ? mockNone : mockTop,
          paddingBottom: mockBottom,
        },
      });
    });

    it('the routes the root names that are pushed take its move', async () => {
      await draw(RootLayout);
      for (const route of ['(auth)', 'restricted', 'verify-identity']) {
        expect(resolved(route)).toMatchObject({ animation: pushed(device) });
      }
    });

    it('each presentation has its own animation', async () => {
      const { result } = await renderHook(() => useStackTransitions());
      const less = device.reduced;
      expect(result.current).toEqual({
        card: { animation: pushed(device) },
        modal: { presentation: 'modal', animation: less ? 'fade' : 'slide_from_bottom' },
        transparentModal: { presentation: 'transparentModal', animation: 'fade' },
        formSheet: { presentation: 'formSheet', animation: less ? 'fade' : undefined },
      });
      // Named, so it wins over the Stack's own move for a pushed screen.
      expect(result.current.formSheet).toHaveProperty('animation');
    });

    it('the email sign-in keeps its fade, and the legal routes keep none', async () => {
      await draw(AuthLayout);
      expect(mockScreens.get('email-sign-in')).toEqual({ animation: 'fade' });
      await draw(RootLayout);
      for (const route of ['terms', 'privacy']) {
        expect(mockScreens.get(route)).toEqual({
          presentation: 'transparentModal',
          animation: 'none',
          contentStyle: { backgroundColor: 'transparent' },
        });
      }
    });
  },
);

describe('the reduce-motion setting', () => {
  const before = { os: 'android', rtl: true, reduced: false } as const;

  it('a change heard before the first answer wins over that answer', async () => {
    phone(before);
    let answer: (reduced: boolean) => void = () => undefined;
    jest
      .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
      .mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { result } = await renderHook(() => useStackTransitions());
    await turnReduceMotion(true);
    await act(async () => answer(false));
    expect(result.current.card).toEqual({ animation: 'fade' });
  });
});
