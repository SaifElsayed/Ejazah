// T034: the (auth) route group, the sign-in and onboarding screens (T050, T051). A guard boundary: the root layout lets a session in
// only where `allows` says (lib/session.ts). Each screen draws its own header.
//
// T103: the group starts at Welcome. The guard's Redirect unmounts the navigator, and expo-router 58
// reseeds a group at its anchor, else at its first route by name length (`otp`); a sign-out or a
// deletion then lands on Welcome with nothing behind it, and a deep link has Welcome below it.
//
// R1 T202 (lane G1's Q3; frame «الدخول: النقلة عند الضغط على البريد»): the email sign-in appears in
// place as the welcome's logo leaves, so it fades in; every other screen keeps the stack's move
// (R4 T214, FR-208: lib/stack-transitions.ts).
//
// 002:T267 (PR #185 r1 M6): each page takes the device's insets itself, as the role groups' pushed
// pages do. Around the whole group they moved the pages down unseen by the keyboard's avoidance,
// which then lifted the button too little by the top bar's height.
import { Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../design/theme';
import { useStackTransitions } from '../../lib/stack-transitions';

// The route `WELCOME` in lib/session.ts names; the two must stay the same.
export const unstable_settings = { anchor: 'welcome' };

export default function Layout() {
  const insets = useSafeAreaInsets();
  const { color } = useTheme();
  const transitions = useStackTransitions();
  const contentStyle = {
    paddingTop: insets.top,
    paddingBottom: insets.bottom,
    backgroundColor: color.bg,
  };
  return (
    <Stack screenOptions={{ headerShown: false, ...transitions.card, contentStyle }}>
      <Stack.Screen name="email-sign-in" options={{ animation: 'fade' }} />
    </Stack>
  );
}
