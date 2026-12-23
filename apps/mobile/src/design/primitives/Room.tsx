// 002:T231: the room's pieces of the new look (docs/design/redesign/app.js:103-117, tpl.html
// `.cr-*`): the captioned round call button, the state hero and the notice of the stage, and the
// tag on a shared screen. Drawn in the scheme in force; the room's screen chooses its scheme (the
// mock-up draws the room dark, so its dark scheme is the frame's).
import { Pressable, View } from 'react-native';

import type { IconName } from '../icons';
import type { ColorScheme, ColorToken } from '../tokens';
import { useTheme } from '../theme';
import { Button } from './Button';
import { Glyph } from './Icon';
import { media, opacity, pressed, radius, size, space, textCap } from './style';
import { Words } from './Text';
import type { Press } from './types';

/** CallButton: a round button with its caption under it. Design: `.cr-b`, `.cr-btn`, `.cr-dot`. */
export interface CallButtonProps {
  readonly icon: IconName;
  /** The caption, and the button's name for the screen reader. */
  readonly label: string;
  /** normal; off (the microphone or the camera off, inverted); on (sharing, green); end (leave, red). */
  readonly state?: 'normal' | 'off' | 'on' | 'end';
  /** Something new behind it (unread messages). */
  readonly dot?: boolean;
  readonly disabled?: boolean;
  readonly onPress: Press;
}

/** RoomStateHero: the stage's round icon, title, line and button. Design: `.cr-me`, `.cr-big`. */
export interface RoomStateHeroProps {
  readonly icon: IconName;
  readonly title: string;
  readonly line: string;
  readonly action?: { readonly label: string; readonly icon?: IconName; readonly onPress: Press };
}

/** RoomNotice: the dark notice at the stage's foot, with an inline link. Design: `.cr-nt`. */
export interface RoomNoticeProps {
  readonly icon: IconName;
  readonly text: string;
  readonly action?: { readonly label: string; readonly onPress: Press };
}

/** StageTag: the pill on the shared screen naming who shares it. Design: `.cr-tag`. */
export interface StageTagProps {
  readonly label: string;
  readonly icon?: IconName;
}

/** `.cr-btn`, `.off`, `.on`, `.end`: the circle and the icon of each state. */
const callPaint: Readonly<
  Record<NonNullable<CallButtonProps['state']>, { background: ColorToken; icon: ColorToken }>
> = {
  normal: { background: 'surface-strong', icon: 'text' },
  off: { background: 'text', icon: 'bg' },
  on: { background: 'primary', icon: 'on-primary' },
  end: { background: 'danger', icon: 'on-danger' },
};

export function CallButton({
  icon,
  label,
  state = 'normal',
  dot = false,
  disabled = false,
  onPress,
}: CallButtonProps) {
  const { color } = useTheme();
  const paint = callPaint[state];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      cssInterop={false}
      style={({ pressed: down }) => [
        // T259: the bar's buttons share its width, so the last one never leaves the screen.
        { flexGrow: 1, flexShrink: 1, flexBasis: 0, alignItems: 'center', gap: space['2'] },
        disabled ? { opacity: opacity.disabled } : null,
        down ? pressed : null,
      ]}
    >
      <View
        style={{
          width: size.call,
          height: size.call,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: radius.full,
          backgroundColor: color[paint.background],
        }}
      >
        <Glyph name={icon} size="lg" color={paint.icon} />
        {dot ? (
          <View
            style={{
              position: 'absolute',
              top: space['3'],
              end: space['3'],
              width: size.dot,
              height: size.dot,
              borderRadius: radius.full,
              backgroundColor: color.unread,
            }}
          />
        ) : null}
      </View>
      <Words variant="micro" cap={textCap.fixed} color="text-muted" align="center">
        {label}
      </Words>
    </Pressable>
  );
}

export function RoomStateHero({ icon, title, line, action }: RoomStateHeroProps) {
  const { color } = useTheme();
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: space['3'],
        paddingHorizontal: space['6'],
      }}
    >
      <View
        style={{
          width: media['2xl'],
          height: media['2xl'],
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: space['1'],
          borderRadius: radius.full,
          backgroundColor: color['primary-subtle'],
        }}
      >
        <Glyph name={icon} size="lg" color="primary-strong" />
      </View>
      <View accessible accessibilityRole="header" accessibilityLabel={title}>
        <Words variant="title-3" color="text" align="center">
          {title}
        </Words>
      </View>
      <Words color="text-muted" align="center">
        {line}
      </Words>
      {action === undefined ? null : (
        <View style={{ marginTop: space['2'] }}>
          <Button
            label={action.label}
            {...(action.icon === undefined ? {} : { icon: { name: action.icon, size: 'sm' } })}
            onPress={action.onPress}
          />
        </View>
      )}
    </View>
  );
}

/** The notice's link: the mock-up's light green on the dark notice, in each scheme's token. */
function noticeLink(scheme: ColorScheme): ColorToken {
  return scheme === 'light' ? 'primary-border' : 'primary-strong';
}

export function RoomNotice({ icon, text, action }: RoomNoticeProps) {
  const { scheme, color } = useTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        position: 'absolute',
        bottom: space['3'],
        start: space['3'],
        end: space['3'],
        flexDirection: 'row',
        alignItems: 'center',
        gap: space['2'],
        paddingVertical: space['stack-block'],
        paddingHorizontal: space['3'],
        borderRadius: radius.md,
        backgroundColor: color['showcase-ink'],
      }}
    >
      <Glyph name={icon} size="sm" color="on-showcase-ink" />
      <View style={{ flexShrink: 1 }}>
        <Words color="on-showcase-ink">{text}</Words>
      </View>
      {action === undefined ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action.label}
          onPress={action.onPress}
          hitSlop={space['3']}
          cssInterop={false}
          style={({ pressed: down }) => [{ marginStart: 'auto' }, down ? pressed : null]}
        >
          <Words weight="bold" color={noticeLink(scheme)}>
            {action.label}
          </Words>
        </Pressable>
      )}
    </View>
  );
}

export function StageTag({ label, icon = 'screen-share' }: StageTagProps) {
  const { color } = useTheme();
  return (
    <View
      style={{
        position: 'absolute',
        top: space['3'],
        start: space['3'],
        flexDirection: 'row',
        alignItems: 'center',
        gap: space['2'],
        paddingVertical: space['1'],
        paddingHorizontal: space['stack-block'],
        borderRadius: radius.full,
        backgroundColor: color['media-overlay'],
      }}
    >
      <Glyph name={icon} size="sm" color="on-primary" />
      <Words variant="caption" color="on-primary">
        {label}
      </Words>
    </View>
  );
}
