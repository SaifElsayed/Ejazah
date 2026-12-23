// T109: the date-of-birth picker of the onboarding's profile, the app's own: three lists side by
// side (day, month, year) in one sheet, in the app's language and direction on both platforms.
// Android's picker takes no locale, so it showed the system's language, left to right, in the
// system's colour (the owner's decision, 2026-10-28). The lists offer only dates between `earliest`
// and `latest`, and a day the new month or year lacks moves to its last (`birth-date.ts`); Done
// hands the date back, closing keeps nothing.
// 002:T232 (diff A G6; frame «اختيار تاريخ الميلاد (آخر سنة 2013)», `dobp`, `.dobw`/`.dobc`): a wheel of
// three columns (day, month 1.8 times as wide, year) with no headers, five rows shown, the chosen
// row in the centre band; a column chooses the row it comes to rest on, or a row tapped. Each
// column is still named for the screen reader.
// 002:T260: the one date picker: an ijazah's completion date is chosen in it too (005:T019).
import { useEffect, useRef, useState } from 'react';
import { type ScrollViewInstance, View } from 'react-native';

import {
  Button,
  PressArea,
  Sheet,
  SheetScrollView,
  TALL_SHEET,
  Text,
} from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { type CalendarParts, choicesOf, clampParts, dateOfParts, partsOf } from '../birth-date';

export function DateSheet({
  title,
  initial,
  earliest,
  latest,
  onDone,
  onClose,
}: {
  readonly title: string;
  /** The date the lists open on, `YYYY-MM-DD`. */
  readonly initial: string;
  readonly earliest: string;
  readonly latest: string;
  readonly onDone: (date: string) => void;
  readonly onClose: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const first = partsOf(earliest);
  const last = partsOf(latest);
  const [parts, setParts] = useState(() => clampParts(partsOf(initial), first, last));
  const choices = choicesOf(parts, first, last);
  const choose = (change: Partial<CalendarParts>) =>
    setParts((current) => clampParts({ ...current, ...change }, first, last));

  return (
    <Sheet open onClose={onClose} title={title} snapPoints={[TALL_SHEET]}>
      <View style={{ flexDirection: 'row', gap: tokens.space['2'] }}>
        <Wheel
          label={t('onboarding.profile.birthDay')}
          options={choices.days.map((day) => ({ value: day, label: format.number(day) }))}
          value={parts.day}
          onChange={(day) => choose({ day })}
        />
        <Wheel
          label={t('onboarding.profile.birthMonth')}
          wide
          options={choices.months.map((month) => ({ value: month, label: format.month(month) }))}
          value={parts.month}
          onChange={(month) => choose({ month })}
        />
        <Wheel
          label={t('onboarding.profile.birthYear')}
          options={choices.years.map((year) => ({ value: year, label: format.year(year) }))}
          value={parts.year}
          onChange={(year) => choose({ year })}
        />
      </View>
      <Button
        label={t('common.action.done')}
        layout="block"
        onPress={() => onDone(dateOfParts(parts))}
      />
    </Sheet>
  );
}

/** A row's height (a list row's), and the rows a column shows: the chosen one in the middle. */
const ROW = tokens.size.row;
const SHOWN = 5;
const BAND_TOP = ROW * Math.floor(SHOWN / 2);

/** One column of the wheel, placed on its chosen row when it opens and whenever the choice moves. */
function Wheel({
  label,
  wide = false,
  options,
  value,
  onChange,
}: {
  readonly label: string;
  /** The month's names: 1.8 shares (`.dobw`), «September» on one line at a large font. */
  readonly wide?: boolean;
  readonly options: readonly { readonly value: number; readonly label: string }[];
  readonly value: number;
  readonly onChange: (value: number) => void;
}) {
  const { color } = useTheme();
  const scroller = useRef<ScrollViewInstance>(null);
  const placed = useRef(false);
  const at = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  useEffect(() => {
    if (placed.current) scroller.current?.scrollTo({ y: at * ROW, animated: true });
  }, [at]);
  return (
    <View
      accessibilityLabel={label}
      style={{ flex: wide ? WIDE_SHARE : 1, minWidth: 0, height: ROW * SHOWN }}
    >
      <View
        testID="wheel-band"
        pointerEvents="none"
        style={{
          position: 'absolute',
          start: 0,
          end: 0,
          top: BAND_TOP,
          height: ROW,
          borderRadius: tokens.radius.md,
          backgroundColor: color['surface-raised'],
        }}
      />
      <SheetScrollView
        ref={scroller}
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW}
        decelerationRate="fast"
        contentContainerStyle={{ paddingVertical: BAND_TOP }}
        onLayout={() => {
          if (placed.current) return;
          placed.current = true;
          scroller.current?.scrollTo({ y: at * ROW, animated: false });
        }}
        onMomentumScrollEnd={({ nativeEvent }) => {
          const rest = Math.round(nativeEvent.contentOffset.y / ROW);
          const option = options[Math.min(Math.max(rest, 0), options.length - 1)];
          if (option !== undefined && option.value !== value) onChange(option.value);
        }}
      >
        {options.map((option) => {
          const chosen = option.value === value;
          return (
            // T259: exactly a row's height, whatever the font, so the wheel rests on its rows; no
            // padding beside it, so «September» and a year keep one line in a narrow column.
            <PressArea
              key={option.value}
              label={option.label}
              style={{ height: ROW, justifyContent: 'center' }}
              onPress={() => onChange(option.value)}
            >
              <Text
                align="center"
                weight={chosen ? 'bold' : 'regular'}
                tone={chosen ? 'default' : 'muted'}
              >
                {option.label}
              </Text>
            </PressArea>
          );
        })}
      </SheetScrollView>
    </View>
  );
}

/** The month's column against a number's (`.dobw`: 1fr 1.5fr 1fr). */
const WIDE_SHARE = 1.8;
