// T045: the checkout's routes in one stack: T045's `index`, `expired` and `previous` and T046's
// `processing`, `confirmed`, `failed` and `slot-unavailable`. Each screen draws its own header and
// takes the device's insets here, as the (student) group's pushed screens do.
// R4 T214 (FR-208): they move as lib/stack-transitions.ts says.
import { Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useStackTransitions } from '../../../lib/stack-transitions';

export default function Layout() {
  const insets = useSafeAreaInsets();
  const transitions = useStackTransitions();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        ...transitions.card,
        contentStyle: { paddingTop: insets.top, paddingBottom: insets.bottom },
      }}
    />
  );
}
