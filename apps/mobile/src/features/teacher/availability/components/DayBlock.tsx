// T022 (FR-313; components.md DayBlock): a weekday with its slots. A slot reads «{time} · {minutes} د»
// in its own zone, labelled for a screen reader with its day, its time and its state; every slot
// opens the editor, a booked one to be disabled (the owner's decision of 2026-11-02, B26). While the
// teacher is not published, a day with an active slot carries «غير منشورة», as an active package does
// (T069, FR-315).
// 002:T245 (diff E G1; frame te47, `day2`): the day is a row of the week's list, its name in a column
// with «اليوم» under today's, its slots beside it; and how many are booked and free, two pills over
// the week in place of the swatches under it.
// 006:T028 (B-FA; the owner's addition 2 and «موافق عالكل» of 2026-12-01): a slot a recitation renewal
// holds says under the day whose renewal and until when (`renewalHold`); it still opens the editor,
// where its buttons are drawn disabled.
// 006:T044 (B-MW lane f, Q-f2; FR-786, owner-decisions §H 31): a time an open time request proposes
// (`requestHold`, whatever its `until`) is marked «محجوز مؤقتًا – طلب في انتظار الرد» under the day,
// beside its own time.
import type { SlotState, TeacherSlot } from '@ijazah/contracts';
import { View } from 'react-native';

import { Slot, type SlotProps, Text } from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useLocale, useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { UnpublishedBadge } from '../../packages';

/** The day's column: the longest English name, «Wednesday», needs more than any Arabic one (002:T259). */
const DAY_WIDTH = { ar: tokens.space['16'], en: 108 } as const;

/** The Slot primitive's look of each state the server derives. */
const SLOT_LOOK = {
  free: 'available',
  booked: 'booked',
  disabled: 'disabled',
} as const satisfies Record<SlotState, NonNullable<SlotProps['state']>>;

/** The screen reader's label of each state (the boards' «…، محجوز» / «…، معطّل»). */
const SLOT_A11Y = {
  free: 'teacher.availability.a11y.editSlot',
  booked: 'teacher.availability.a11y.editSlotBooked',
  disabled: 'teacher.availability.a11y.editSlotDisabled',
} as const satisfies Record<SlotState, MessageKey>;

export function DayBlock({
  dayOfWeek,
  slots,
  today,
  unpublished = false,
  onOpen,
}: {
  readonly dayOfWeek: number;
  readonly slots: readonly TeacherSlot[];
  readonly today: boolean;
  /** «غير منشورة» beside the day's name (FR-315). */
  readonly unpublished?: boolean;
  readonly onOpen: (slot: TeacherSlot) => void;
}) {
  const t = useT();
  const format = useFormatters();
  const day = format.weekday(dayOfWeek);
  const locale = useLocale();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: tokens.space['2'],
        paddingVertical: tokens.space['2'],
        paddingHorizontal: tokens.space['4'],
      }}
    >
      <View style={{ width: DAY_WIDTH[locale], paddingTop: tokens.space['2'] }}>
        <Text variant="callout" weight="bold">
          {day}
        </Text>
        {today ? (
          <Text variant="micro" tone="primary">
            {t('teacher.availability.today')}
          </Text>
        ) : null}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: tokens.space['2'] }}>
        {unpublished ? (
          <View style={{ flexDirection: 'row' }}>
            <UnpublishedBadge label={t('teacher.availability.unpublished')} />
          </View>
        ) : null}
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: tokens.space['2'],
          }}
        >
          {slots.map((slot) => {
            const time = format.wallClock(slot.startTimeLocal);
            return (
              <Slot
                key={slot.id}
                half
                label={t('teacher.availability.slot', {
                  time,
                  minutes: slot.durationMinutes,
                })}
                state={SLOT_LOOK[slot.state]}
                accessibilityLabel={t(SLOT_A11Y[slot.state], { day, time })}
                onPress={() => onOpen(slot)}
              />
            );
          })}
        </View>
        {slots.map((slot) =>
          slot.renewalHold === undefined ? null : (
            <RenewalHoldCaption key={slot.id} hold={slot.renewalHold} zone={slot.timezone} />
          ),
        )}
        {slots.map((slot) =>
          slot.requestHold === undefined ? null : <RequestHoldCaption key={slot.id} slot={slot} />,
        )}
      </View>
    </View>
  );
}

/** «محجوز لتجديد الطالب {name} حتى {date}»: the renewal holding a slot, the date in the slot's zone. */
export function RenewalHoldCaption({
  hold,
  zone,
}: {
  readonly hold: NonNullable<TeacherSlot['renewalHold']>;
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  return (
    <Text variant="caption" tone="muted">
      {t('teacher.programme.slotRenewalHold', {
        name: hold.studentName,
        date: format.date(hold.until, zone),
      })}
    </Text>
  );
}

/** The held time, then «محجوز مؤقتًا – طلب في انتظار الرد»: a time an open request holds. */
function RequestHoldCaption({ slot }: { readonly slot: TeacherSlot }) {
  const t = useT();
  const format = useFormatters();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
      <Text variant="caption" weight="bold">
        {t('teacher.availability.slot', {
          time: format.wallClock(slot.startTimeLocal),
          minutes: slot.durationMinutes,
        })}
      </Text>
      <Text variant="caption" tone="muted">
        {t('weeklyTimes.schedule.requestHold')}
      </Text>
    </View>
  );
}

/** «محجوز 6» and «متاح 4» over the week (`.lg`), the booked one in a booked slot's colours. */
export function SlotCounts({ slots }: { readonly slots: readonly TeacherSlot[] }) {
  const t = useT();
  const { color } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: tokens.space['2'],
        paddingHorizontal: tokens.space['4'],
      }}
    >
      {(['booked', 'free'] as const).map((state) => {
        const booked = state === 'booked';
        return (
          <View
            key={state}
            style={{
              paddingVertical: tokens.space.half,
              paddingHorizontal: tokens.space['3'],
              borderRadius: tokens.radius.full,
              borderWidth: tokens.borderWidth.hairline,
              borderColor: color[booked ? 'primary-subtle' : 'border-strong'],
              ...(booked ? { backgroundColor: color['primary-subtle'] } : {}),
            }}
          >
            <Text variant="caption" tone={booked ? 'success' : 'muted'}>
              {t(`teacher.availability.legend.${state}`, {
                count: slots.filter((slot) => slot.state === state).length,
              })}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
