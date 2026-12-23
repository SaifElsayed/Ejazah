// T034: the frame of a tab root (`.screen`, `.screen__body`): its header, then a body that scrolls
// with the gutter and the gaps of the design. The top inset is the tab layout's; the tab bar is too.
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';

import { IconButton, UNDER_FOOT, useScrollEnd } from '../../../design/primitives';
import { useTheme } from '../../../design/theme';
import { tokens } from '../../../design/tokens';
import { useT } from '../../../i18n';
import { usePullDown } from './pull';

export { usePullDown };

/** 002:T280: whether pulling the page down reads it again. */
interface Pulled {
  readonly pull?: boolean;
}

export function TabScreen({
  header,
  children,
  pull = false,
}: Pulled & {
  readonly header: ReactNode;
  readonly children: ReactNode;
}) {
  const { color } = useTheme();
  const { control, said } = usePullDown();
  // The tab bar floats over the page: the scroll ends above it (T258).
  const end = useScrollEnd(tokens.space['4']);
  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      {header}
      <ScrollView
        {...(pull ? { refreshControl: control } : {})}
        contentContainerStyle={{
          flexGrow: 1,
          gap: tokens.space['4'],
          paddingTop: tokens.space['2'],
          paddingHorizontal: tokens.layout.gutter,
          paddingBottom: end,
        }}
      >
        {children}
      </ScrollView>
      {said}
    </View>
  );
}

/**
 * The frame of a pushed screen or a modal (`.screen` with a nav header): the header, a body that
 * scrolls with the gutter and keeps a tapped field's keyboard, and the action bar at the foot. The
 * device's insets are the route group's (`(auth)/_layout.tsx`, the modal routes).
 */
export function StackScreen({
  header,
  children,
  footer,
  pull = false,
}: Pulled & {
  readonly header: ReactNode;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
}) {
  const { color } = useTheme();
  const { control, said } = usePullDown();
  const end = useScrollEnd(tokens.space['4']);
  return (
    // T114: padding on Android too; under edge-to-edge the window no longer shrinks for the keyboard.
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: color.bg }}>
      {header}
      <ScrollView
        {...(pull ? { refreshControl: control } : {})}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          gap: tokens.space['4'],
          paddingTop: tokens.space['2'],
          paddingHorizontal: tokens.layout.gutter,
          // The foot lies over the end of the scroll and fades it into the page.
          paddingBottom: footer === undefined ? end : end + UNDER_FOOT - tokens.space['4'],
        }}
      >
        {children}
      </ScrollView>
      {said}
      {footer}
    </KeyboardAvoidingView>
  );
}

/**
 * The back arrow alone, for a pushed screen whose title is its page intro (`.back-btn` on the
 * sign-in boards); `NavHeader` is the bar with a title.
 */
export function BackBar({ onPress }: { readonly onPress: () => void }) {
  const t = useT();
  return (
    <View
      style={{
        height: tokens.layout.header,
        justifyContent: 'center',
        paddingHorizontal: tokens.layout.gutter,
      }}
    >
      <View style={{ alignSelf: 'flex-start' }}>
        <IconButton
          icon={{ name: 'chevron-left', size: 'lg' }}
          variant="surface"
          accessibilityLabel={t('common.a11y.back')}
          onPress={onPress}
        />
      </View>
    </View>
  );
}
