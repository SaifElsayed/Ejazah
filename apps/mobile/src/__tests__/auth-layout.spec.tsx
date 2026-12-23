// R1 T202 (lane G1's Q3; frame «الدخول: النقلة عند الضغط على البريد»): the email sign-in appears
// in place as the welcome's logo leaves, so the (auth) stack fades it in; every other (auth) screen
// keeps the stack's own move: the system's push here, the test run's phone being an iPhone (R4 T214,
// FR-208, rule d; lib/stack-transitions.spec.tsx has every device).
import { describe, expect, it, jest } from '@jest/globals';
import { render } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { tokens } from '../design/tokens';
import AuthLayout from '../app/(auth)/_layout';

const mockInsets = { top: 24, bottom: 48 };
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual<object>('react-native-safe-area-context'),
  useSafeAreaInsets: () => mockInsets,
}));

const mockScreens: { readonly name: string; readonly options?: unknown }[] = [];
let mockStackOptions: unknown;
jest.mock('expo-router', () => {
  const Stack = ({
    screenOptions,
    children,
  }: {
    readonly screenOptions?: unknown;
    readonly children?: ReactNode;
  }) => {
    mockStackOptions = screenOptions;
    return children ?? null;
  };
  Stack.Screen = ({ name, options }: { readonly name: string; readonly options?: unknown }) => {
    mockScreens.push({ name, options });
    return null;
  };
  return { Stack };
});

describe('the (auth) stack', () => {
  it('fades the email sign-in in and draws no header', async () => {
    await render(<AuthLayout />);
    expect(mockScreens).toEqual([{ name: 'email-sign-in', options: { animation: 'fade' } }]);
    expect(mockStackOptions).toMatchObject({ headerShown: false, animation: 'default' });
  });

  // 002:T267 (PR #185 r1 M6): inside the page, where the keyboard's avoidance measures.
  it('gives each page the device’s insets itself', async () => {
    await render(<AuthLayout />);
    expect(mockStackOptions).toMatchObject({
      contentStyle: {
        paddingTop: mockInsets.top,
        paddingBottom: mockInsets.bottom,
        backgroundColor: tokens.color.light.bg,
      },
    });
  });
});
