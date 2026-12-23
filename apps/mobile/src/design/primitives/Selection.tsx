import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { useFormatters } from '../../lib/formatters';
import { useTheme } from '../theme';
import type { ColorScheme, ColorToken } from '../tokens';
import { List, ListRow } from './Containers';
import { InputGroup } from './Forms';
import { Glyph } from './Icon';
import { SheetScrollView } from './Overlays';
import { border, opacity, pressed, radius, shadow, size, space, textCap } from './style';
import { Words } from './Text';
import type { Accessible, Content, IconName, IconSpec, Press } from './types';

/**
 * Segmented: one choice among two or three. The only selected style for exclusive options,
 * language included. Design: `.segmented`, `.segmented__option--selected`.
 */
export interface SegmentedProps extends Required<Accessible> {
  readonly options: readonly {
    readonly value: string;
    readonly label: string;
    readonly icon?: IconSpec;
  }[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Hugs its content instead of filling the row. */
  readonly inline?: boolean;
}

/**
 * Chip: a filter or a multi-select tag, pill-shaped, at the touch height. A removable chip shows
 * the applied filter with an x that removes it. Design: `.chip`, `.chip--selected`, `.chip--removable`.
 */
export interface ChipProps extends Accessible {
  readonly label?: string;
  /** Stars for the rating filter: the chip shows icons instead of a label. */
  readonly content?: Content;
  readonly selected?: boolean;
  readonly removable?: boolean;
  readonly onPress: Press;
}

/**
 * Slot: a time the student can pick or the teacher has published. `booked` carries the dot,
 * `disabled` is dashed; either presses only when given `onPress`. Design: `.slot`,
 * `.slot--selected|booked|disabled`.
 */
export interface SlotProps extends Accessible {
  readonly label: string;
  readonly state?: 'available' | 'selected' | 'booked' | 'disabled';
  /** One of two even columns, as a day's times stand in the teacher's week (`.dayr`). */
  readonly half?: boolean;
  readonly onPress?: Press;
}

/** CheckRow: a checkbox with its label as one touch target, a row of a `List`. Design: `.check`. */
export interface CheckRowProps {
  readonly label: Content;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  /** Multi-line label: the box aligns to the first line. */
  readonly top?: boolean;
}

/**
 * Choice: one of several times, reasons or decisions, a row of a `List` with the check at its end while
 * chosen (T260; the mock-up's `rad`, app.js:327). A list of them is one card, never a card each.
 */
export interface ChoiceProps {
  readonly label: Content;
  /** A second line under the label. */
  readonly hint?: string;
  readonly selected: boolean;
  readonly disabled?: boolean;
  readonly onPress: Press;
}

/**
 * RoleCard: one of the two ways to use the app (R1 T202, frame «اختيار الدور»): its drawing, its name
 * and a line. The chosen one is filled with the green and lifted, its words in `on-primary` (5.2:1 in
 * both schemes). Design: `.rF`, `.rF.on`.
 */
export interface RoleCardProps {
  readonly icon: IconName;
  readonly title: string;
  readonly hint: string;
  readonly selected: boolean;
  readonly onPress: Press;
}

/**
 * Picker: a list of choices, one card of `Choice` rows, with a search over it where it is long (a time
 * zone). Design: `.list` of `rad` rows.
 */
export interface PickerProps<Value extends string = string> {
  readonly options: readonly {
    readonly value: Value;
    readonly label: string;
    readonly hint?: string;
    readonly disabled?: boolean;
  }[];
  readonly value?: Value;
  readonly onChange: (value: Value) => void;
  readonly searchPlaceholder?: string;
}

/**
 * Select: a field whose value comes from a long list; opens a Picker. Design: `.select`,
 * `.select--md`, `.select__placeholder`.
 */
export interface SelectProps extends Accessible {
  readonly label: string;
  readonly value?: string;
  readonly placeholder?: string;
  readonly size?: 'md' | 'lg';
  readonly onPress: Press;
}

/**
 * CategoryTabs: the sections of one list (the subjects of a package list), quiet text tabs that
 * scroll sideways, each with its count. Design: `.category-tabs`, `.category-tabs__item--selected`.
 */
export interface CategoryTabsProps extends Required<Accessible> {
  readonly tabs: readonly {
    readonly value: string;
    readonly label: string;
    readonly count?: number;
  }[];
  readonly value: string;
  readonly onChange: (value: string) => void;
}

// ---------------------------------------------------------------------------------------------
// T032: the implementations. T014: Slot and CategoryTabs, for the booking phase's screens.

/** T258: the track of a segmented control and of the category tabs is 40, its options 34 (`.segmented`). */
const TRACK_INSET = (size['control-md'] - size.segment) / 2;
/** How far the tabs' scroll reaches past its drawn track, above it and below. */
const TRACK_REACH = (size.touch - size['control-md']) / 2;
/** An option's touch area reaches the touch size, above and below. */
const OPTION_REACH = (size.touch - size.segment) / 2;
/** The chosen option's fill on the track: white in light mode, a lighter grey in dark. */
const chosenFill = (scheme: ColorScheme): ColorToken =>
  scheme === 'light' ? 'surface' : 'border-strong';

export function Segmented({
  options,
  value,
  onChange,
  inline = false,
  accessibilityLabel,
}: SegmentedProps) {
  const { scheme, color } = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      style={{
        flexDirection: 'row',
        alignSelf: inline ? 'flex-start' : 'stretch',
        padding: TRACK_INSET,
        borderRadius: radius.full,
        backgroundColor: color['surface-strong'],
      }}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: selected }}
            onPress={() => onChange(option.value)}
            hitSlop={{ top: OPTION_REACH, bottom: OPTION_REACH }}
            cssInterop={false}
            style={({ pressed: down }) => [
              {
                flex: inline ? 0 : 1,
                minHeight: size.segment,
                paddingVertical: space['half'],
                paddingHorizontal: space['2'],
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: space['2'],
                borderRadius: radius.full,
                backgroundColor: selected ? color[chosenFill(scheme)] : 'transparent',
              },
              selected ? { boxShadow: shadow('sm', color) } : null,
              down ? pressed : null,
            ]}
          >
            {option.icon === undefined ? null : (
              <Glyph {...option.icon} color={selected ? 'text' : 'text-muted'} />
            )}
            <Words
              variant="callout"
              cap={textCap.button}
              weight={selected ? 'bold' : 'medium'}
              color={selected ? 'text' : 'text-muted'}
              align="center"
              style={{ flexShrink: 1 }}
            >
              {option.label}
            </Words>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A chip's and a time's touch area reaches the touch size around the 36 it is drawn at. */
const SMALL_REACH = (size.touch - size['button-small']) / 2;

export function Chip({
  label,
  content,
  selected = false,
  removable = false,
  accessibilityLabel,
  onPress,
}: ChipProps) {
  const { color } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      {...((accessibilityLabel ?? label) === undefined
        ? {}
        : { accessibilityLabel: accessibilityLabel ?? label })}
      accessibilityState={{ selected }}
      onPress={onPress}
      hitSlop={{ top: SMALL_REACH, bottom: SMALL_REACH }}
      cssInterop={false}
      style={({ pressed: down }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          alignSelf: 'flex-start',
          gap: space['2'],
          height: size['button-small'],
          paddingHorizontal: space['card-inline'],
          borderWidth: selected ? border.selected : border.hairline,
          borderColor: selected ? color.primary : color['border-strong'],
          borderRadius: radius.full,
          backgroundColor: selected ? color['primary-subtle'] : color.surface,
        },
        removable ? { paddingEnd: space['2'] } : null,
        down ? pressed : null,
      ]}
    >
      {content ?? (
        <Words
          variant="callout"
          cap={textCap.button}
          weight={selected ? 'medium' : 'regular'}
          color={selected ? 'primary-strong' : 'text'}
          numberOfLines={1}
        >
          {label}
        </Words>
      )}
      {removable ? <Glyph name="x" size="sm" color="text-muted" /> : null}
    </Pressable>
  );
}

type SlotState = NonNullable<SlotProps['state']>;

/** `.slot--*`: the surface, the border and the label of each state. */
const slotPaint: Readonly<
  Record<SlotState, { background: ColorToken; border: ColorToken; label: ColorToken }>
> = {
  available: { background: 'surface', border: 'border-strong', label: 'text' },
  selected: { background: 'primary-subtle', border: 'primary', label: 'primary-strong' },
  booked: { background: 'primary-subtle', border: 'primary-subtle', label: 'primary-strong' },
  disabled: { background: 'bg', border: 'border-strong', label: 'text-muted' },
};

/** Half a row, less its share of the gap between the two. */
const HALF = '48%';

export function Slot({
  label,
  state = 'available',
  half = false,
  accessibilityLabel,
  onPress,
}: SlotProps) {
  const { color } = useTheme();
  const paint = slotPaint[state];
  const selected = state === 'selected';
  // T014: a slot presses only when the screen gives it a press (components.md). A booked or a
  // disabled one opens the teacher's editor; the student's booking sheet gives neither a press, so
  // a booked time cannot be picked (the owner's decision of 2026-11-02, B26).
  const inert = onPress === undefined;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled: inert }}
      disabled={inert}
      {...(inert ? {} : { onPress })}
      hitSlop={{ top: SMALL_REACH, bottom: SMALL_REACH }}
      cssInterop={false}
      style={({ pressed: down }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          alignSelf: 'flex-start',
          gap: space['2'],
          height: size['button-small'],
          ...(half
            ? { minWidth: HALF, maxWidth: '100%', paddingHorizontal: space['2'] }
            : { paddingHorizontal: space['card-inline'] }),
          borderWidth: selected ? border.selected : border.hairline,
          borderStyle: state === 'disabled' ? 'dashed' : 'solid',
          borderColor: color[paint.border],
          borderRadius: radius.full,
          backgroundColor: color[paint.background],
        },
        down && !inert ? pressed : null,
      ]}
    >
      <Words
        variant="callout"
        cap={textCap.button}
        weight={selected ? 'bold' : 'regular'}
        color={paint.label}
        numberOfLines={1}
      >
        {label}
      </Words>
    </Pressable>
  );
}

export function CategoryTabs({ tabs, value, onChange, accessibilityLabel }: CategoryTabsProps) {
  const { scheme, color } = useTheme();
  const format = useFormatters();
  return (
    // One track the width of the page, its tabs sharing it; they scroll sideways in it when they are
    // wider than it (`.category-tabs`).
    // The scroll is as tall as a touch and the track drawn behind it lower: a scroll cuts what
    // reaches out of it, the tabs' touch area too.
    <View style={{ height: size.touch, marginVertical: -TRACK_REACH }}>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: TRACK_REACH,
          bottom: TRACK_REACH,
          start: 0,
          end: 0,
          borderRadius: radius.full,
          backgroundColor: color['surface-strong'],
        }}
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, borderRadius: radius.full }}
        contentContainerStyle={{
          flexGrow: 1,
          // Its own height, and not the scroll's: the platform gives it no more than its tabs need.
          height: size.touch,
          alignItems: 'center',
          paddingHorizontal: TRACK_INSET,
        }}
      >
        <View
          accessibilityRole="tablist"
          accessibilityLabel={accessibilityLabel}
          style={{ flexGrow: 1, flexDirection: 'row' }}
        >
          {tabs.map((tab) => {
            const selected = tab.value === value;
            return (
              <Pressable
                key={tab.value}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => onChange(tab.value)}
                hitSlop={{ top: OPTION_REACH, bottom: OPTION_REACH }}
                cssInterop={false}
                style={({ pressed: down }) => [
                  {
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexGrow: 1,
                    gap: space['1'],
                    minWidth: size.touch,
                    height: size.segment,
                    paddingHorizontal: space['3'],
                    borderRadius: radius.full,
                    backgroundColor: selected ? color[chosenFill(scheme)] : 'transparent',
                  },
                  selected ? { boxShadow: shadow('sm', color) } : null,
                  down ? pressed : null,
                ]}
              >
                <Words
                  variant="callout"
                  cap={textCap.button}
                  weight={selected ? 'bold' : 'regular'}
                  color={selected ? 'text' : 'text-muted'}
                  numberOfLines={1}
                >
                  {tab.label}
                </Words>
                {tab.count === undefined ? null : (
                  <Words variant="micro" color="text-subtle">
                    {format.number(tab.count)}
                  </Words>
                )}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

export function CheckRow({ label, checked, onChange, top = false }: CheckRowProps) {
  const { color } = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      cssInterop={false}
      style={({ pressed: down }) => [
        {
          flexDirection: 'row',
          alignItems: top ? 'flex-start' : 'center',
          gap: space['3'],
          minHeight: size.row,
          paddingVertical: top ? space['3'] : space['row-block'],
          paddingHorizontal: space['4'],
        },
        down ? { backgroundColor: color.hover } : null,
      ]}
    >
      <View
        style={{
          width: size.check,
          height: size.check,
          marginTop: top ? space.half : 0,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: border.selected,
          borderRadius: radius.sm,
          borderColor: checked ? color.primary : color['border-strong'],
          backgroundColor: checked ? color.primary : color.surface,
        }}
      >
        {checked ? <Glyph name="check" size="xs" stroke="heavy" color="on-primary" /> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        {typeof label === 'string' ? <Words color="text">{label}</Words> : label}
      </View>
    </Pressable>
  );
}

export function Choice({ label, hint, selected, disabled = false, onPress }: ChoiceProps) {
  return (
    <ListRow
      checked={selected}
      disabled={disabled}
      onPress={onPress}
      label={
        hint === undefined ? (
          label
        ) : (
          <View style={{ gap: space.half }}>
            {typeof label === 'string' ? <Words color="text">{label}</Words> : label}
            <Words variant="caption" color="text-muted">
              {hint}
            </Words>
          </View>
        )
      }
    />
  );
}

export function RoleCard({ icon, title, hint, selected, onPress }: RoleCardProps) {
  const { color } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      cssInterop={false}
      style={({ pressed: down }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space['card-inline'],
          minHeight: size['role-card'],
          padding: space['button-inline'],
          borderWidth: border.hairline,
          borderRadius: radius.field,
          borderColor: selected ? color.primary : color.border,
          backgroundColor: selected ? color.primary : color.surface,
        },
        selected
          ? { transform: [{ translateY: -space.half }], boxShadow: shadow('chosen', color) }
          : null,
        down ? pressed : null,
      ]}
    >
      <Glyph name={icon} size="role" color={selected ? 'on-primary-muted' : 'text-muted'} />
      <View style={{ flex: 1, minWidth: 0, gap: space['1'] }}>
        <Words variant="headline" color={selected ? 'on-primary' : 'text'}>
          {title}
        </Words>
        <Words variant="callout" color={selected ? 'on-primary' : 'text-muted'}>
          {hint}
        </Words>
      </View>
    </Pressable>
  );
}

export function Picker<Value extends string = string>({
  options,
  value,
  onChange,
  searchPlaceholder,
}: PickerProps<Value>) {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const wanted = query.trim().toLocaleLowerCase();
    return wanted === ''
      ? options
      : options.filter((option) => option.label.toLocaleLowerCase().includes(wanted));
  }, [options, query]);
  return (
    <View style={{ gap: space['2'] }}>
      {searchPlaceholder === undefined ? null : (
        <InputGroup
          value={query}
          onChangeText={setQuery}
          placeholder={searchPlaceholder}
          leadingIcon={{ name: 'search' }}
          surface
        />
      )}
      {/* T137: the options scroll past the list's height; a tap with the search's keyboard open
          chooses rather than only closing the keyboard. T267: in a page or a sheet that scrolls
          too, a finger on the list moves the list; T269: a pull on it, scrolled down, never the
          sheet it stands in. */}
      <SheetScrollView
        nestedScrollEnabled
        style={{ maxHeight: size['media-preview'] }}
        keyboardShouldPersistTaps="handled"
      >
        {shown.length === 0 ? null : (
          <List>
            {shown.map((option) => (
              <Choice
                key={option.value}
                selected={option.value === value}
                disabled={option.disabled === true}
                onPress={() => onChange(option.value)}
                label={option.label}
                {...(option.hint === undefined ? {} : { hint: option.hint })}
              />
            ))}
          </List>
        )}
      </SheetScrollView>
    </View>
  );
}

export function Select({
  label,
  value,
  placeholder,
  size: height = 'lg',
  accessibilityLabel,
  onPress,
}: SelectProps) {
  const { color } = useTheme();
  const shown = value ?? placeholder;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      {...(value === undefined ? {} : { accessibilityValue: { text: value } })}
      onPress={onPress}
      cssInterop={false}
      style={({ pressed: down }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: space['3'],
          alignSelf: 'stretch',
          minHeight: height === 'lg' ? size['control-lg'] : size['control-md'],
          paddingHorizontal: space['5'],
          borderWidth: border.hairline,
          borderColor: color['border-strong'],
          borderRadius: radius.full,
          backgroundColor: color.surface,
        },
        down ? pressed : null,
      ]}
    >
      {shown === undefined ? (
        <View style={{ flex: 1 }} />
      ) : (
        <Words
          variant={height === 'lg' ? 'body-lg' : 'body'}
          color={value === undefined ? 'text-subtle' : 'text'}
          style={{ flexShrink: 1 }}
        >
          {shown}
        </Words>
      )}
      <Glyph name="chevron-down" color="text-muted" />
    </Pressable>
  );
}
