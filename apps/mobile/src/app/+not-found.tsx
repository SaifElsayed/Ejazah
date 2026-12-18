// 003:T151 (decision 4; M4): an address the app has no route for says so in the app's language, with
// the way home (where the session lands, lib/session.ts), never the library's English page.
import { router } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '../design/primitives';
import { useTheme } from '../design/theme';
import { tokens } from '../design/tokens';
import { useT } from '../i18n';
import { destinationFor, useSession } from '../lib/session';

export default function NotFound() {
  const t = useT();
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  const home = destinationFor(useSession()) ?? '/';
  return (
    <View
      style={{
        flex: 1,
        justifyContent: 'center',
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
        paddingHorizontal: tokens.layout.gutter,
        backgroundColor: color.bg,
      }}
    >
      <EmptyState
        icon={{ name: 'search' }}
        title={t('common.notFound.title')}
        action={{
          label: t('common.notFound.home'),
          onPress: () => router.replace(home as never),
        }}
      />
    </View>
  );
}
