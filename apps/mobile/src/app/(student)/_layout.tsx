// T034: the (student) route group, the student's tabs and the screens they push. A guard boundary: the root layout lets a session in
// only where `allows` says (lib/session.ts). Each screen draws its own header. The tabs draw the
// device's top inset in their own layout; the account's pushed screens (T084) and the teacher's
// profile (T030) take the device's insets here, and so do an enrollment's detail and the ended
// enrollments (T050), and an enrollment's chat (004:T045).
// R2 T210 (the owner's A2 (أ)): «إعدادات الحساب» (`account/settings`) too.
// R4 T214 (FR-208): a pushed screen moves as lib/stack-transitions.ts says.
// 002:T240: an issued ijazah's page (`certificates/`) and the name's (`enrollments/certificate-name`) too.
// 002:T237: the free assessment's confirm page and its result (`programme/`) take the insets too.
import { Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useStackTransitions } from '../../lib/stack-transitions';

const FRAMED = [
  'account/profile',
  'account/settings',
  'account/delete',
  'certificates/index',
  'certificates/[ijazahId]',
  'discovery/[teacherId]',
  'enrollments/[id]',
  'enrollments/[id]/chat',
  'enrollments/[id]/sessions',
  'enrollments/certificate-name',
  'enrollments/ended',
  'notifications',
  'programme/free-confirm',
  'programme/assessment-booked',
  // 002:T266: «مطلوب منك», every row.
  'required',
] as const;

export default function Layout() {
  const insets = useSafeAreaInsets();
  const transitions = useStackTransitions();
  const framed = { contentStyle: { paddingTop: insets.top, paddingBottom: insets.bottom } };
  return (
    <Stack screenOptions={{ headerShown: false, ...transitions.card }}>
      {FRAMED.map((name) => (
        <Stack.Screen key={name} name={name} options={framed} />
      ))}
    </Stack>
  );
}
