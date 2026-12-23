import {
  type ComponentPropsWithRef,
  type ComponentType,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  Dimensions,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
  type ViewProps,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Reanimated, {
  Easing as Curve,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useT } from '../../i18n';
import { SheetColours, useTheme } from '../theme';
import { tokens } from '../tokens';
import { Button, PressableIcon } from './Button';
import { useFloor, useInsets } from './foot';
import { Glyph } from './Icon';
import {
  border,
  duration,
  easing,
  layout,
  motion,
  opacity,
  radius,
  shadow,
  size,
  space,
} from './style';
import {
  CLOSE_MS,
  MS_PER_SECOND,
  type PullOwner,
  pullOwner,
  releaseSheet,
  RETURN_CURVE,
  RETURN_MS,
  scrimOpacity,
  sheetOffset,
} from './sheet-drag';
import { settle } from './tab-drag';
import { InCard, Words } from './Text';
import type { Content, IconName, Press } from './types';

/**
 * Sheet: every modal flow on the phone. Slides up over a scrim at duration.slow and dims what is
 * behind it to opacity.behind-sheet. A raw `Modal` in a feature is a review blocker. T198 (ADR 0030
 * D1): no drag handle; ✕, the sheet's own «إلغاء» (an action that calls `onClose`) or Android's back
 * closes it. R2 T213 (FR-207; the design note 50ب12): so does a pull-down, at the top of what it
 * holds: the sheet follows the finger down and the scrim fades with it; let go past a quarter of
 * its height, or after a flick, it slides down and closes as ✕ does; otherwise it springs back. A `fixed` sheet is the tall one: its title, one summary line and its action stay where
 * they are while the rest scrolls, and it takes `TALL_SHEET` of the screen (the booking sheet).
 * 002:T285: a sheet with no `onClose` (null) is a question only its own actions answer: it has no ✕, and
 * a touch outside, a pull or Android's back does nothing.
 * Design: `.scrim`, `.sheet`, `.sheet__header`, `.sheet__title`, `.behind-sheet`.
 */
export interface SheetProps {
  readonly open: boolean;
  /** Null when only what the sheet holds closes it (002:T285). */
  readonly onClose: Press | null;
  readonly title?: string;
  /** Fractions of the screen height; one value for a fixed sheet. */
  readonly snapPoints?: readonly number[];
  /** The tall sheet: one summary line and the action, fixed under the content that scrolls. */
  readonly fixed?: { readonly summary?: string; readonly action: Content };
  readonly children: Content;
}

/**
 * Dialog: a centred card over the dimmed screen for a decision the user cannot swipe away (add
 * your signature first; confirming the payment). Scales in at duration.base. Design: `.dialog`,
 * `.dialog__title`, `.dialog__actions`.
 */
/**
 * Menu: the small menu a control opens (a sort, a filter’s choices). T198 (ADR 0030 D1): a thin edge
 * (`border-width.menu` in `border-menu`), `shadow.menu` in light mode and none in dark, and no appear
 * animation: it is there at once. It opens at `anchor` (from the top and the end of the screen); an
 * item closes it after its action, and a touch outside or Android’s back closes it. Design: `.popover`.
 * R2 T213 (the owner's «ب» of 2026-12-13): an item may be `disabled`: dimmed as a disabled button
 * is, named disabled to the screen reader, and a press on it neither acts nor closes the menu.
 * 002:T231: a menu of choices (the dropdown row's) gives each item `checked`: the chosen one carries
 * a check before its label (`menu()`'s `.ck`, app.js:368) and each is named checked or not.
 * 002:T234 (frame st111, the appearance menu `.popover.icn`): an item with `icon` draws the icon alone,
 * 48 by 44, its label its name to a screen reader; the checked one on `primary-subtle` in
 * `primary-strong` (`border` in dark), the others in `text-muted`.
 * 002:T242 (frame st100, the attach menu): an item with `leadingIcon` draws it before its words.
 * L10-4 (deep review 3): with no room for it under its row it opens upwards, from `anchor.over` (the
 * row's own top), on the side with more room; it never passes the phone's bars, and scrolls there.
 */
export interface MenuProps {
  readonly open: boolean;
  readonly onClose: Press;
  readonly anchor: MenuAnchor;
  readonly items: readonly {
    readonly label: string;
    readonly onPress: Press;
    readonly disabled?: boolean;
    readonly checked?: boolean;
    readonly icon?: IconName;
    readonly leadingIcon?: IconName;
  }[];
}

/** Where a menu opens: under `top`, or up from `over` (`top` when absent); `end` from the screen's end. */
export interface MenuAnchor {
  readonly top: number;
  readonly end: number;
  readonly over?: number;
}

export interface DialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly children?: Content;
  readonly actions: readonly {
    readonly label: string;
    readonly variant?: 'primary' | 'secondary' | 'danger';
    readonly onPress: Press;
  }[];
}

// ---------------------------------------------------------------------------------------------
// T032: the implementations. Both are built on React Native's Modal, here and nowhere else; a raw
// Modal in a feature is refused by `mobile/no-raw-control` (R-MOBILE-6).

/** 0 to 1 over `ms` with the entering curve while `open`; 1 at once with reduce-motion. */
function useEntrance(open: boolean, ms: number): Animated.Value {
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!open) {
      value.setValue(0);
      return;
    }
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (cancelled) return;
      if (reduced) value.setValue(1);
      else {
        Animated.timing(value, {
          toValue: 1,
          duration: ms,
          easing: Easing.bezier(...easing.enter),
          useNativeDriver: true,
        }).start();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, ms, value]);
  return value;
}

const FILL = { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 } as const;

/**
 * R2 T213 (Q3 (ب), the owner's word of 2026-12-13; FR-207): inside a sheet, a text field reports a
 * touch that starts on it, and the sheet leaves that touch's pull to the field. Outside a sheet
 * there is nothing to report to (null), and a field is as it was.
 */
export const SheetFieldTouch = createContext<(() => void) | null>(null);

/**
 * R2 T213, PR #173 r1 Major 2 and r2 Major 1 (the owner's «موافق» and «أ الستة» of 2026-12-13;
 * FR-207): a scroll view inside a sheet reports how far it is scrolled, on a touch that starts on it
 * and as it scrolls under that touch, so a pull over it while it is scrolled down scrolls it up
 * first. A touch that starts on no list leaves the pull to the sheet. Outside a sheet it is a plain
 * ScrollView.
 */
interface SheetScrollReport {
  readonly touched: (view: string, offset: number) => void;
  readonly scrolled: (view: string, offset: number) => void;
}
const SheetScroll = createContext<SheetScrollReport | null>(null);

export function SheetScrollView({
  onScroll,
  onTouchStart,
  ...props
}: ComponentPropsWithRef<typeof ScrollView>) {
  const report = useContext(SheetScroll);
  const view = useId();
  const offset = useRef(0);
  return (
    <ScrollView
      scrollEventThrottle={16}
      {...props}
      onTouchStart={(event) => {
        report?.touched(view, offset.current);
        onTouchStart?.(event);
      }}
      onScroll={(event) => {
        offset.current = event.nativeEvent.contentOffset.y;
        report?.scrolled(view, offset.current);
        onScroll?.(event);
      }}
    />
  );
}

// R2 T213: Gesture Handler's declarations name React's types from its own folder, where pnpm's
// strict layout puts no `@types/react`, so its root loses its children's type; typed as it is.
const GestureRoot = GestureHandlerRootView as unknown as ComponentType<
  ViewProps & { readonly children: ReactNode }
>;

/** The share of the screen a tall sheet takes (ADR 0030 D1: the booking sheet, 92 %). */
export const TALL_SHEET = 0.92;

export function Sheet({ open, onClose, title, snapPoints, fixed, children }: SheetProps) {
  const { scheme, color } = useTheme();
  const t = useT();
  // T258: a sheet stands off the screen's edges, above the phone's own bar (`.sheet`).
  const floor = useFloor(layout['sheet-gap']);
  const { top } = useInsets();
  const entrance = useEntrance(open, duration.slow);
  const reduced = useReducedMotion();
  const screen = Dimensions.get('window').height;
  const tallest =
    snapPoints === undefined || snapPoints.length === 0 ? undefined : Math.max(...snapPoints);
  // R2 T213: the pull, in px down from the sheet's place; its height; how far what it holds is
  // scrolled; and who the gesture under way belongs to, from where (`taken`) the sheet took it.
  const pull = useSharedValue(0);
  const height = useSharedValue(0);
  const scrolled = useSharedValue(0);
  const owner = useSharedValue<PullOwner>('undecided');
  const start = useSharedValue(0);
  const taken = useSharedValue(0);
  // The touch under way started on a text field: its pull is the field's.
  const onField = useSharedValue(false);
  const fieldTouched = useCallback(() => {
    onField.value = true;
  }, [onField]);
  // What it holds reports its own scroll (`SheetScrollView`). A touch reaches the sheet first
  // (capture), as on no list; the list it starts on reports after, then any scroll round that list,
  // the sheet's own too. The pull is the sheet's only when every one of them is at its top (T269).
  const scrolling = useRef(new Map<string, number>());
  const scrollReport = useMemo<SheetScrollReport>(
    () => ({
      touched: (view, offset) => {
        scrolling.current.set(view, offset);
        scrolled.value = Math.max(...scrolling.current.values());
      },
      scrolled: (view, offset) => {
        if (!scrolling.current.has(view)) return;
        scrolling.current.set(view, offset);
        scrolled.value = Math.max(...scrolling.current.values());
      },
    }),
    [scrolled],
  );
  const touchStarts = useCallback(() => {
    scrolling.current.clear();
    scrolled.value = 0;
  }, [scrolled]);
  useEffect(() => {
    pull.value = 0;
    scrolled.value = 0;
    scrolling.current.clear();
  }, [open, pull, scrolled]);
  const pan = useMemo(() => {
    const close = () => {
      'worklet';
      if (onClose === null) return;
      if (reduced) {
        scheduleOnRN(onClose);
        return;
      }
      pull.value = withTiming(
        height.value,
        { duration: CLOSE_MS, easing: Curve.bezier(...easing.exit) },
        (finished) => {
          if (finished === true) scheduleOnRN(onClose);
        },
      );
    };
    return (
      Gesture.Pan()
        .enabled(onClose !== null)
        .withTestId('sheet-pull')
        // The sheet takes the touch only once it is plainly a pull down at the top of its content;
        // a pull up, or over content scrolled down, stays the content's (FR-207).
        .manualActivation(true)
        .onTouchesDown((event) => {
          start.value = event.allTouches[0]?.absoluteY ?? 0;
        })
        .onTouchesMove((event, manager) => {
          if (onField.value) {
            manager.fail();
            return;
          }
          const who = pullOwner(
            (event.allTouches[0]?.absoluteY ?? 0) - start.value,
            scrolled.value,
          );
          if (who === 'sheet') manager.activate();
          else if (who === 'content') manager.fail();
        })
        .onUpdate((event) => {
          if (owner.value === 'undecided') {
            const who = onField.value ? 'content' : pullOwner(event.translationY, scrolled.value);
            if (who === 'undecided') return;
            owner.value = who;
            taken.value = event.translationY;
          }
          // The style keeps the sheet from rising past its place, the spring's overshoot too.
          if (owner.value === 'sheet') pull.value = event.translationY - taken.value;
        })
        .onFinalize((event) => {
          const was = owner.value;
          owner.value = 'undecided';
          onField.value = false;
          if (was !== 'sheet') return;
          const speed = event.velocityY / MS_PER_SECOND;
          if (releaseSheet(pull.value, height.value, speed) === 'close') close();
          else {
            pull.value = settle(reduced, 0, (to) =>
              withTiming(to, { duration: RETURN_MS, easing: Curve.bezier(...RETURN_CURVE) }),
            );
          }
        })
    );
  }, [reduced, onClose, pull, height, scrolled, owner, start, taken, onField]);
  const pulled = useAnimatedStyle(() => ({
    transform: [{ translateY: sheetOffset(pull.value) }],
  }));
  const dimmed = useAnimatedStyle(() => ({
    opacity: height.value > 0 ? scrimOpacity(pull.value, height.value) : 1,
  }));
  if (!open) return null;
  return (
    <Modal
      visible
      transparent
      animationType="none"
      onRequestClose={onClose ?? (() => undefined)}
      statusBarTranslucent
    >
      {/* The Modal is its own window: the pull's gesture needs its own root in it. */}
      <GestureRoot style={{ flex: 1 }}>
        {/* T114: the Modal is its own window, which the screen's keyboard avoidance never reaches. */}
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
          {/* The scrim closes the sheet for a touch; a screen reader closes it from the header. */}
          <Reanimated.View pointerEvents="box-none" style={[FILL, dimmed]}>
            <Pressable
              accessible={false}
              importantForAccessibility="no"
              onPress={onClose ?? undefined}
              style={[FILL, { backgroundColor: color.scrim }]}
            />
          </Reanimated.View>
          <GestureDetector gesture={pan}>
            <Reanimated.View
              pointerEvents="box-none"
              style={[
                {
                  // As tall as what it holds, up to the phone's top bar, the keyboard's lift counted:
                  // the sheet gives way and what it holds scrolls; its title and ✕ stay in sight.
                  flexShrink: 1,
                  marginTop: top + space['1'],
                  paddingHorizontal: layout['sheet-gap'],
                  paddingBottom: floor,
                },
                pulled,
              ]}
            >
              {/* The sheet's own size, measured beside what it holds. */}
              <View
                pointerEvents="none"
                onLayout={(event) => {
                  height.value = event.nativeEvent.layout.height;
                }}
                style={FILL}
              />
              <SheetFieldTouch.Provider value={fieldTouched}>
                {/* Opened from inside a card, it is no part of it: its words keep their size. */}
                <InCard.Provider value={false}>
                  <SheetColours>
                    <Animated.View
                      accessibilityViewIsModal
                      onTouchStartCapture={touchStarts}
                      style={{
                        gap: space['card-inline'],
                        paddingTop: space['2'],
                        paddingHorizontal: layout.gutter,
                        paddingBottom: space['4'],
                        borderRadius: radius.sheet,
                        backgroundColor: color[scheme === 'light' ? 'bg' : 'surface'],
                        boxShadow: shadow('sheet', color),
                        flexShrink: 1,
                        ...(fixed !== undefined
                          ? { height: TALL_SHEET * screen }
                          : { maxHeight: (tallest ?? TALL_SHEET) * screen }),
                        transform: [
                          {
                            translateY: entrance.interpolate({
                              inputRange: [0, 1],
                              outputRange: [screen, 0],
                            }),
                          },
                        ],
                      }}
                    >
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: space['3'],
                          // As tall with no ✕ (T285), so the title keeps its place in the sheet.
                          minHeight: size['round-button'],
                        }}
                      >
                        <View
                          accessible
                          accessibilityRole="header"
                          style={{ flex: 1, minWidth: 0 }}
                        >
                          {title === undefined ? null : (
                            <Words variant="title-3" color="text">
                              {title}
                            </Words>
                          )}
                        </View>
                        {onClose === null ? null : (
                          <PressableIcon
                            icon={{ name: 'x' }}
                            variant="quiet"
                            accessibilityLabel={t('common.a11y.close')}
                            onPress={onClose}
                          />
                        )}
                      </View>
                      {fixed === undefined ? (
                        <SheetScroll.Provider value={scrollReport}>
                          {tallest === undefined ? (
                            <SheetScrollView
                              // To the sheet's own edges, so a shadow or a press is not cut at its side.
                              style={{
                                flexGrow: 0,
                                flexShrink: 1,
                                marginHorizontal: -layout.gutter,
                              }}
                              contentContainerStyle={{
                                gap: space['card-inline'],
                                paddingHorizontal: layout.gutter,
                                paddingBottom: space['1'],
                              }}
                              keyboardShouldPersistTaps="handled"
                            >
                              {children}
                            </SheetScrollView>
                          ) : (
                            // With heights of its own it scrolls its list itself (`SheetScrollView`).
                            children
                          )}
                        </SheetScroll.Provider>
                      ) : (
                        <>
                          <SheetScroll.Provider value={scrollReport}>
                            <SheetScrollView
                              // To the sheet's own edges, as above (T283: the chosen day's shadow).
                              style={{ flex: 1, marginHorizontal: -layout.gutter }}
                              contentContainerStyle={{
                                gap: space['4'],
                                paddingHorizontal: layout.gutter,
                              }}
                              keyboardShouldPersistTaps="handled"
                            >
                              {children}
                            </SheetScrollView>
                          </SheetScroll.Provider>
                          {fixed.summary === undefined ? null : (
                            <Words variant="callout" color="text-muted" align="center">
                              {fixed.summary}
                            </Words>
                          )}
                          {fixed.action}
                        </>
                      )}
                    </Animated.View>
                  </SheetColours>
                </InCard.Provider>
              </SheetFieldTouch.Provider>
            </Reanimated.View>
          </GestureDetector>
        </KeyboardAvoidingView>
      </GestureRoot>
    </Modal>
  );
}

const actionVariant = { primary: 'primary', secondary: 'secondary', danger: 'danger' } as const;

/** A decision the person cannot swipe away: the scrim does not close it, an action does. */
export function Dialog({ open, title, children, actions }: DialogProps) {
  const { scheme, color } = useTheme();
  const entrance = useEntrance(open, duration.base);
  if (!open) return null;
  return (
    <Modal
      visible
      transparent
      animationType="none"
      onRequestClose={() => undefined}
      statusBarTranslucent
    >
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: layout.gutter,
          backgroundColor: color.scrim,
        }}
      >
        <Animated.View
          accessibilityViewIsModal
          style={{
            width: '100%',
            maxWidth: layout.dialog,
            gap: space['4'],
            padding: space['6'],
            borderRadius: radius.xl,
            backgroundColor: color[scheme === 'light' ? 'bg' : 'surface'],
            boxShadow: shadow('sheet', color),
            // Scales in from `motion.dialog-scale`; never transparent, so a screen reader reaches it at once.
            transform: [
              {
                scale: entrance.interpolate({
                  inputRange: [0, 1],
                  outputRange: [motion['dialog-scale'], 1],
                }),
              },
            ],
          }}
        >
          <SheetColours>
            <View accessible accessibilityRole="header" accessibilityLabel={title}>
              <Words variant="title-2" color="text">
                {title}
              </Words>
            </View>
            {typeof children === 'string' ? <Words color="text-muted">{children}</Words> : children}
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'flex-end',
                gap: space['2'],
              }}
            >
              {actions.map((action) => (
                <Button
                  key={action.label}
                  label={action.label}
                  variant={actionVariant[action.variant ?? 'primary']}
                  size="md"
                  onPress={action.onPress}
                />
              ))}
            </View>
          </SheetColours>
        </Animated.View>
      </View>
    </Modal>
  );
}

/** The small menu: no scrim colour, no entrance; the edge always, the shadow in light mode only. */
export function Menu({ open, onClose, anchor, items }: MenuProps) {
  const { scheme, color } = useTheme();
  const t = useT();
  const screen = useWindowDimensions();
  const { top: bar } = useInsets();
  const floor = useFloor(space['1']);
  // What it holds, as drawn; until then its lines at their least height.
  const [held, setHeld] = useState<number>();
  if (!open) return null;
  const full = (held ?? items.length * size.touch + 2 * space['2']) + 2 * border.menu;
  const opener = anchor.over ?? anchor.top;
  const under = screen.height - floor - anchor.top;
  const above = opener - bar - space['1'];
  const up = full > under && above > under;
  const room = up ? above : under;
  const scrolls = full > room;
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('common.a11y.close')}
        onPress={onClose}
        style={FILL}
      />
      <View
        accessibilityRole="menu"
        style={{
          position: 'absolute',
          top: up ? opener - Math.min(full, room) : anchor.top,
          end: anchor.end,
          maxHeight: room,
          borderRadius: radius.xl,
          borderWidth: border.menu,
          borderColor: color['border-menu'],
          backgroundColor: color[scheme === 'light' ? 'surface-raised' : 'border-strong'],
          ...(scheme === 'light' ? { boxShadow: shadow('menu', color) } : {}),
        }}
      >
        <ScrollView
          style={{ flexGrow: 0, borderRadius: radius.xl }}
          contentContainerStyle={{ padding: space['2'] }}
          scrollEnabled={scrolls}
          persistentScrollbar={scrolls}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={(_width, height) => setHeld(height)}
        >
          {items.map((item) => {
            const off = item.disabled === true;
            const choice = item.checked !== undefined;
            const inRow = choice || item.leadingIcon !== undefined;
            return (
              <Pressable
                key={item.label}
                accessibilityRole="menuitem"
                accessibilityLabel={item.label}
                accessibilityState={
                  choice ? { disabled: off, checked: item.checked } : { disabled: off }
                }
                disabled={off}
                onPress={() => {
                  item.onPress();
                  onClose();
                }}
                cssInterop={false}
                style={({ pressed: down }) =>
                  item.icon === undefined
                    ? {
                        minHeight: size.touch,
                        // In a row the words start on one line under each other (the board's
                        // `.popover button`), whatever their lengths.
                        ...(inRow
                          ? { flexDirection: 'row', alignItems: 'center', gap: space['2'] }
                          : { justifyContent: 'center' }),
                        paddingHorizontal: space['3'],
                        borderRadius: radius.md,
                        backgroundColor: down ? color.border : 'transparent',
                        ...(off ? { opacity: opacity.disabled } : {}),
                      }
                    : {
                        width: space['12'],
                        height: size.touch,
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: radius.md,
                        backgroundColor:
                          item.checked === true
                            ? color[scheme === 'dark' ? 'border' : 'primary-subtle']
                            : down
                              ? color.border
                              : 'transparent',
                        ...(off ? { opacity: opacity.disabled } : {}),
                      }
                }
              >
                {item.icon !== undefined ? (
                  <Glyph
                    name={item.icon}
                    color={item.checked === true ? 'primary-strong' : 'text-muted'}
                  />
                ) : choice ? (
                  <View style={{ width: tokens.icon.size.md }}>
                    {item.checked === true ? (
                      <Glyph name="check" stroke="medium" color="text" />
                    ) : null}
                  </View>
                ) : null}
                {item.icon !== undefined || item.leadingIcon === undefined ? null : (
                  <Glyph name={item.leadingIcon} color="text-muted" />
                )}
                {item.icon !== undefined ? null : <Words color="text">{item.label}</Words>}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}
