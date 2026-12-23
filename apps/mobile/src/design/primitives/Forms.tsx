import { createContext, useContext, useState } from 'react';
import {
  Pressable,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { useLocale, useT } from '../../i18n';
import { fontFamily } from '../fonts';
import { useTheme } from '../theme';
import { PressableIcon } from './Button';
import { SheetFieldTouch } from './Overlays';
import { Glyph } from './Icon';
import { border, pressed, radius, shadow, size, space, textCap, type } from './style';
import { Words } from './Text';
import type { Accessible, Content, IconSpec, Press } from './types';

/**
 * Field: a label, a control, a hint and an error. `label` is required and doubles as the
 * accessibility label. `error` is already-localised copy; the component never maps an error code.
 * Design: `.field`, `.field__label`, `.field__hint`, `.field__error`.
 */
export interface FieldProps {
  readonly label: string;
  /** T260: only said to a screen reader, where the sheet's title already names the one field. */
  readonly labelHidden?: boolean;
  readonly hint?: string;
  readonly error?: string;
  readonly children: Content;
}

/**
 * Input: a single-line or multi-line text control at the control height (`lg` 44 by default,
 * `md` 40). `ltr` keeps an email, a code or a number left-to-right inside Arabic. Design: `.input`,
 * `.input--md`, `.input--ltr`, `.input--error`, `textarea.input`.
 */
export interface InputProps extends Accessible {
  readonly value: string;
  readonly onChangeText: (value: string) => void;
  readonly placeholder?: string;
  /** `row` (T260): a short number at the end of a list's row (`.pr input`). */
  readonly size?: 'md' | 'lg' | 'row';
  /** 002:T242: no edge and no fill of its own, inside a surface that has them (the chat's pill). */
  readonly bare?: boolean;
  readonly ltr?: boolean;
  readonly multiline?: boolean;
  readonly keyboard?: 'default' | 'email' | 'numeric' | 'phone';
  readonly secure?: boolean;
  readonly error?: boolean;
  readonly disabled?: boolean;
}

/**
 * InputGroup: an input with a leading icon or a trailing button inside one border (search, a
 * password with its eye). Design: `.input-group`, `.input-group--surface`, `.input-group__control`.
 */
export interface InputGroupProps extends InputProps {
  readonly leadingIcon?: IconSpec;
  readonly trailing?: {
    readonly icon: IconSpec;
    readonly accessibilityLabel: string;
    readonly onPress: Press;
  };
  readonly surface?: boolean;
}

/**
 * Otp: six cells, left-to-right, auto-advancing, one value. Design: `.otp`, `.otp__cell`,
 * `.otp__cell--filled|active`. R1 T203 (SRS DEC-135): no error state; the cells never turn red,
 * and a wrong code is said in words under them.
 */
export interface OtpProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly length?: 6;
}

/**
 * Upload: a dashed target for a document; `done` once a file is chosen. The tile form stands in a
 * grid. Opening the system picker is the app's job, not the component's. Design: `.upload`,
 * `.upload--tile`, `.upload--done`.
 */
export interface UploadProps extends Accessible {
  readonly label: string;
  readonly hint?: string;
  readonly icon?: IconSpec;
  readonly tile?: boolean;
  readonly done?: boolean;
  readonly onPress: Press;
}

/** FileRow: an uploaded document: its name, size or date, and a remove or view action. Design: `.file`. */
export interface FileRowProps {
  readonly name: string;
  readonly meta?: string;
  readonly action?: {
    readonly icon: IconSpec;
    readonly accessibilityLabel: string;
    readonly onPress: Press;
  };
}

/**
 * StarInput: the rating control: five stars drawn in the rating colour (never gold), chosen by
 * tapping, 1 to 5. Design: `.star-input`, `.star-input--on`.
 */
export interface StarInputProps extends Required<Accessible> {
  readonly value: 0 | 1 | 2 | 3 | 4 | 5;
  readonly onChange: (value: 1 | 2 | 3 | 4 | 5) => void;
}

/** Rating: stars with the average and the count, read-only. Design: `.rating`. */
export interface RatingProps {
  readonly average: number;
  readonly count: number;
  /** Stars only, no numbers (the review list). */
  readonly compact?: boolean;
}

/**
 * SignaturePad: the teacher's signature image, or the dashed target to add one. Design:
 * `.signature-pad`, `.signature-pad--done`.
 */
export interface SignaturePadProps extends Accessible {
  readonly imageUri?: string;
  readonly onPress: Press;
}

// ---------------------------------------------------------------------------------------------
// T032: the implementations. StarInput, Rating and SignaturePad are contracts of later phases'
// screens and are implemented with them.

/** What a Field tells the control inside it: its label is the control's accessible name. */
const FieldContext = createContext<{ readonly label?: string; readonly error: boolean }>({
  error: false,
});

/** T258: a field's label and hint stand in from its round ends (`.field__label`, `.field__hint`). */
const UNDER_ROUND = { paddingHorizontal: space['4'] };

export function Field({ label, labelHidden = false, hint, error, children }: FieldProps) {
  return (
    <FieldContext.Provider value={{ label, error: error !== undefined }}>
      <View style={{ gap: space['2'] }}>
        {labelHidden ? null : (
          <View style={UNDER_ROUND}>
            <Words variant="callout" weight="medium" color="text-muted">
              {label}
            </Words>
          </View>
        )}
        {children}
        {hint === undefined ? null : (
          <View style={UNDER_ROUND}>
            <Words variant="caption" color="text-muted">
              {hint}
            </Words>
          </View>
        )}
        {error === undefined ? null : (
          <View style={UNDER_ROUND}>
            <Words variant="caption" color="danger">
              {error}
            </Words>
          </View>
        )}
      </View>
    </FieldContext.Provider>
  );
}

const keyboards: Readonly<Record<NonNullable<InputProps['keyboard']>, KeyboardTypeOptions>> = {
  default: 'default',
  email: 'email-address',
  numeric: 'number-pad',
  phone: 'phone-pad',
};

/**
 * R2 T213 (Q3 (ب), the owner's word of 2026-12-13; FR-207): inside a sheet, a touch that starts on
 * a field is told to the sheet, which leaves its pull to the field; outside a sheet, nothing.
 */
function useFieldTouch(): { readonly onTouchStart?: () => void } {
  const report = useContext(SheetFieldTouch);
  return report === null ? {} : { onTouchStart: report };
}

/** The control's own props, shared by Input and the control inside an InputGroup. */
function controlProps(props: InputProps, accessibilityLabel: string | undefined) {
  const {
    value,
    onChangeText,
    placeholder,
    ltr = false,
    multiline = false,
    keyboard = 'default',
    secure = false,
    disabled = false,
  } = props;
  const literal = ltr || keyboard === 'email' || secure;
  return {
    value,
    onChangeText,
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(accessibilityLabel === undefined ? {} : { accessibilityLabel }),
    multiline,
    secureTextEntry: secure,
    keyboardType: keyboards[keyboard],
    // An address, a code or a password is typed as it is: no capital, no correction.
    ...(literal ? { autoCapitalize: 'none' as const, autoCorrect: false } : {}),
    editable: !disabled,
    accessibilityState: { disabled },
  };
}

/**
 * T258: one line of writing stands in the middle of its field. Android keeps room above and below an
 * Arabic face's letters and a field's own padding, and both pushed the line up.
 */
const ONE_LINE = {
  paddingVertical: 0,
  includeFontPadding: false,
  textAlignVertical: 'center',
} as const;

/** The lines a field of several shows before anything is written in it. */
const LINES = 4;

export function Input(props: InputProps) {
  const { color } = useTheme();
  const field = useContext(FieldContext);
  const touch = useFieldTouch();
  const [focused, setFocused] = useState(false);
  const {
    size: height = 'lg',
    bare = false,
    ltr = false,
    multiline = false,
    error = false,
    disabled = false,
  } = props;
  const invalid = error || field.error;
  const face = useFieldFace(ltr);
  const style: TextStyle = {
    alignSelf: 'stretch',
    paddingHorizontal: space['5'],
    // T198 (ADR 0030 D1): a focused field has one green border, nothing around it.
    borderWidth: invalid ? border.selected : focused ? border['field-focus'] : border.hairline,
    borderColor: invalid ? color.danger : focused ? color.primary : color['border-strong'],
    borderRadius: multiline ? radius.field : radius.full,
    backgroundColor: disabled ? color['surface-strong'] : color.surface,
    color: disabled ? color['text-muted'] : color.text,
    fontFamily: face,
    ...(multiline
      ? {
          ...type('body'),
          // T260: a place to write in is open from the start, four lines (`textarea.input`), and grows.
          minHeight: LINES * type('body').lineHeight + 2 * space['card-inline'],
          paddingVertical: space['card-inline'],
          textAlignVertical: 'top',
        }
      : {
          ...ONE_LINE,
          height: height === 'lg' ? size['control-lg'] : size['control-md'],
          fontSize: type(height === 'lg' ? 'body-lg' : 'body').fontSize,
        }),
    ...(ltr ? { writingDirection: 'ltr' } : {}),
    ...(height === 'row'
      ? {
          // The writing takes the touch size; the field drawn behind it is lower (`rowField`).
          minWidth: size['row-input'],
          height: size.touch,
          paddingHorizontal: space['2'],
          borderWidth: 0,
          backgroundColor: 'transparent',
          textAlign: 'center',
        }
      : {}),
    ...(bare
      ? {
          borderWidth: 0,
          backgroundColor: 'transparent',
          paddingHorizontal: space['3'],
          // One line of it is as tall as the round buttons beside it, and stands in their middle.
          ...(multiline
            ? { ...ONE_LINE, paddingVertical: space['1'], minHeight: size['button-small'] }
            : {}),
        }
      : {}),
  };
  const written = (
    <TextInput
      {...controlProps(props, props.accessibilityLabel ?? field.label)}
      {...touch}
      placeholderTextColor={color['text-subtle']}
      maxFontSizeMultiplier={textCap.small}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={style}
    />
  );
  if (height !== 'row') return written;
  const rowField: ViewStyle = {
    position: 'absolute',
    start: 0,
    end: 0,
    height: size.segment,
    borderWidth: invalid ? border.selected : focused ? border['field-focus'] : border.hairline,
    borderColor: invalid ? color.danger : focused ? color.primary : 'transparent',
    borderRadius: radius.md,
    backgroundColor: color['surface-strong'],
  };
  return (
    <View style={{ justifyContent: 'center' }}>
      <View pointerEvents="none" style={rowField} />
      {written}
    </View>
  );
}

export function InputGroup(props: InputGroupProps) {
  const { color } = useTheme();
  const field = useContext(FieldContext);
  const touch = useFieldTouch();
  const [focused, setFocused] = useState(false);
  const { leadingIcon, trailing, surface = false, ltr = false, error = false } = props;
  const invalid = error || field.error;
  const face = useFieldFace(ltr);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'stretch',
        gap: space['2'],
        height: props.size === 'md' ? size['control-md'] : size['control-lg'],
        paddingStart: space['5'],
        paddingEnd: space['1'],
        borderWidth: invalid ? border.selected : focused ? border['field-focus'] : border.hairline,
        borderColor: invalid
          ? color.danger
          : focused
            ? color.primary
            : surface
              ? 'transparent'
              : color['border-strong'],
        borderRadius: radius.full,
        backgroundColor: surface ? color['surface-raised'] : color.surface,
        // A search field floats, as the round buttons beside it (`.search-row`).
        ...(surface ? { boxShadow: shadow('round', color) } : {}),
      }}
    >
      {leadingIcon === undefined ? null : <Glyph {...leadingIcon} color="text-muted" />}
      <TextInput
        {...controlProps(props, props.accessibilityLabel ?? field.label)}
        {...touch}
        placeholderTextColor={color['text-subtle']}
        maxFontSizeMultiplier={textCap.small}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{
          flex: 1,
          minWidth: 0,
          alignSelf: 'stretch',
          ...ONE_LINE,
          fontSize: type('body-lg').fontSize,
          fontFamily: face,
          color: color.text,
          ...(ltr ? { writingDirection: 'ltr' as const } : {}),
        }}
      />
      {trailing === undefined ? null : (
        <PressableIcon
          icon={trailing.icon}
          variant="muted"
          accessibilityLabel={trailing.accessibilityLabel}
          onPress={trailing.onPress}
        />
      )}
    </View>
  );
}

/**
 * T198: the face a field types in, loaded as `Text` draws it (design/fonts.ts): Arabic in Arabic,
 * Latin in English and in a left-to-right field (an address, a code).
 */
function useFieldFace(ltr: boolean): string {
  return fontFamily(useLocale() === 'ar' && !ltr ? 'arabic' : 'latin', 'regular');
}

const OTP_LENGTH = 6;
const NOT_A_DIGIT = /[^0-9]/g;

/** The digits of `text` alone, an Arabic or a Persian keyboard's (٠-٩, ۰-۹) as 0-9. */
function digitsOf(text: string): string {
  return text
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(NOT_A_DIGIT, '');
}

/**
 * Six cells over one hidden field that holds the code: typing fills the next cell, a paste or the
 * system's code suggestion fills them all, and the cells read left to right in either direction.
 */
export function Otp({ value, onChange }: OtpProps) {
  const { color } = useTheme();
  const field = useContext(FieldContext);
  const touch = useFieldTouch();
  const digits = digitsOf(value).slice(0, OTP_LENGTH);
  // The cell the next digit goes into; none once the code is complete.
  const next = digits.length < OTP_LENGTH ? digits.length : -1;
  const face = useFieldFace(true);
  return (
    <View style={{ direction: 'ltr', alignSelf: 'stretch' }}>
      {/* The cells draw the code; the field below is what a screen reader reads (review of B6, 7). */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ flexDirection: 'row', gap: space['2'] }}
      >
        {Array.from({ length: OTP_LENGTH }, (_, index) => {
          const active = index === next;
          return (
            <View
              key={index}
              style={{
                // T260: the six share the page's width (`.otp`).
                flex: 1,
                height: size['otp-height'],
                alignItems: 'center',
                justifyContent: 'center',
                // T198 (ADR 0030 D1): a medium grey 1.5 edge, the active box green at 2.
                borderWidth: active ? border['code-active'] : border.code,
                borderRadius: radius.code,
                borderColor: active ? color.primary : color['border-code'],
                backgroundColor: color.surface,
              }}
            >
              <Words variant="code" weight="bold" color="text" cap={textCap.fixed}>
                {digits[index] ?? ''}
              </Words>
            </View>
          );
        })}
      </View>
      <TextInput
        testID="otp-input"
        {...touch}
        {...(field.label === undefined ? {} : { accessibilityLabel: field.label })}
        accessibilityValue={{ text: digits }}
        value={digits}
        onChangeText={(typed) => onChange(digitsOf(typed).slice(0, OTP_LENGTH))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={OTP_LENGTH}
        caretHidden
        // Covers the cells, transparent, so a tap anywhere on them focuses it.
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          start: 0,
          end: 0,
          opacity: 0,
          fontFamily: face,
        }}
        maxFontSizeMultiplier={textCap.fixed}
      />
    </View>
  );
}

export function Upload({
  label,
  hint,
  icon,
  tile = false,
  done = false,
  accessibilityLabel,
  onPress,
}: UploadProps) {
  const { color } = useTheme();
  const tint = done ? 'primary-strong' : 'text';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      {...(hint === undefined ? {} : { accessibilityHint: hint })}
      onPress={onPress}
      cssInterop={false}
      style={({ pressed: down }) => [
        {
          flexDirection: tile ? 'column' : 'row',
          alignItems: 'center',
          justifyContent: tile ? 'center' : 'flex-start',
          gap: tile ? space['2'] : space['3'],
          borderWidth: border.hairline,
          borderStyle: done ? 'solid' : 'dashed',
          borderColor: done ? color['primary-border'] : color['border-strong'],
          borderRadius: radius.xl,
          backgroundColor: done ? color['primary-subtle'] : 'transparent',
        },
        tile
          ? { height: size['upload-tile'], padding: space['2'] }
          : {
              minHeight: size['control-lg'],
              paddingVertical: space['3'],
              paddingHorizontal: space['4'],
            },
        down ? pressed : null,
      ]}
    >
      <Glyph
        {...(icon ?? { name: done ? 'circle-check' : 'upload' })}
        color={done ? 'primary' : 'text-muted'}
      />
      <View style={tile ? { alignItems: 'center' } : { flex: 1, minWidth: 0 }}>
        <Words
          variant={tile ? 'caption' : 'body'}
          weight="medium"
          color={tint}
          align={tile ? 'center' : 'start'}
        >
          {label}
        </Words>
        {hint === undefined ? null : (
          <Words variant="caption" color="text-muted" align={tile ? 'center' : 'start'}>
            {hint}
          </Words>
        )}
      </View>
    </Pressable>
  );
}

export function FileRow({ name, meta, action }: FileRowProps) {
  const { color } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space['3'],
        paddingVertical: space['2'],
        paddingStart: space['3'],
        paddingEnd: space['2'],
        borderWidth: border.hairline,
        borderColor: color.border,
        borderRadius: radius.xl,
        backgroundColor: color.surface,
      }}
    >
      <Glyph name="file-text" color="text-muted" />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Words weight="medium" color="text" numberOfLines={2}>
          {name}
        </Words>
        {meta === undefined ? null : (
          <Words variant="caption" color="text-muted">
            {meta}
          </Words>
        )}
      </View>
      {action === undefined ? null : (
        <PressableIcon
          icon={action.icon}
          variant="muted"
          accessibilityLabel={action.accessibilityLabel}
          onPress={action.onPress}
        />
      )}
    </View>
  );
}

/**
 * 002:T231: Stepper: the −/+ count with the number between (`zstp` of «عرض البرنامج», app.js:235).
 * The buttons stop at `min` and `max`; a typed number is held inside them. Deep review 3 (L10-2): a
 * number deleted leaves the field empty until a digit comes, a button is pressed or the field is
 * left; `value` is still the last number then, so `onEmpty` tells the caller to hold its action.
 */
export interface StepperProps extends Required<Accessible> {
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly onChange: (value: number) => void;
  readonly onEmpty: (empty: boolean) => void;
}

export function Stepper({ value, min, max, onChange, onEmpty, accessibilityLabel }: StepperProps) {
  const { color } = useTheme();
  const t = useT();
  const face = useFieldFace(true);
  const [empty, setEmpty] = useState(false);
  const leaveEmpty = (next: boolean) => {
    setEmpty(next);
    onEmpty(next);
  };
  const change = (next: number) => {
    leaveEmpty(false);
    onChange(Math.min(max, Math.max(min, next)));
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space['2'] }}>
      <PressableIcon
        icon={{ name: 'minus' }}
        variant="surface"
        accessibilityLabel={t('common.a11y.decrease')}
        disabled={value <= min}
        onPress={() => change(value - 1)}
      />
      <TextInput
        value={empty ? '' : String(value)}
        onChangeText={(typed) => {
          // 002:T244: an Arabic keyboard's digits count too.
          const digits = digitsOf(typed);
          if (digits === '') leaveEmpty(true);
          else change(Number.parseInt(digits, 10));
        }}
        onBlur={() => leaveEmpty(false)}
        accessibilityLabel={accessibilityLabel}
        keyboardType="number-pad"
        maxFontSizeMultiplier={textCap.small}
        style={{
          ...ONE_LINE,
          flex: 1,
          height: size['control-md'],
          paddingHorizontal: space['4'],
          borderWidth: border.hairline,
          borderColor: color['border-strong'],
          borderRadius: radius.full,
          backgroundColor: color.surface,
          color: color.text,
          fontFamily: face,
          fontSize: type('body').fontSize,
          textAlign: 'center',
        }}
      />
      <PressableIcon
        icon={{ name: 'plus', size: 'sm' }}
        variant="surface"
        accessibilityLabel={t('common.a11y.increase')}
        disabled={value >= max}
        onPress={() => change(value + 1)}
      />
    </View>
  );
}
