// T034: the (teacher) route group, the teacher's application, tabs and the screens they push. A guard boundary: the root layout lets a session in
// only where `allows` says (lib/session.ts). Each screen draws its own header. The tabs draw the
// device's top inset in their own layout; the application's steps and status (T058), the
// credentials pages (T059), the payout screens (T078), the deletion (T084), the public profile
// (T158), the package editor (T021), the ended students and an enrollment (T051), and an
// enrollment's chat (004:T045) take the device's insets here; so does the signature (005:T019).
// R2 T211 (the owner's A2 (أ)): «إعدادات الحساب» (`account/settings`) too.
// R4 T214 (FR-208): a pushed screen moves as lib/stack-transitions.ts says.
import { Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useStackTransitions } from '../../lib/stack-transitions';

const FRAMED = [
  'application/subjects',
  'application/documents',
  'application/ijazahs',
  'application/status',
  'application/more-info',
  'credentials/index',
  'credentials/[id]',
  'credentials/add',
  'payout/index',
  'payout/start',
  'account/delete',
  'account/settings',
  'account/signature',
  'profile',
  'packages/index',
  'packages/[id]',
  'students/ended',
  'students/[enrollmentId]',
  'students/[enrollmentId]/chat',
  'students/[enrollmentId]/sessions',
  // 002:T244: «عرض البرنامج».
  'students/[enrollmentId]/offer',
  // 002:T240: «طلب إجازة».
  'students/[enrollmentId]/ijazah-request',
  'dues/coming',
  // 002:T266: «مطلوب منك», every row.
  'required',
  'notifications',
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
