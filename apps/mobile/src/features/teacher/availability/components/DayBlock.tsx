// T022 (FR-313; components.md DayBlock): a weekday with its slots, today's on the surface colour,
// and the legend's three swatches. A slot reads «{time} · {minutes} د» in its own zone, labelled
// for a screen reader with its day, its time and its state; every slot opens the editor, a booked
// one to be disabled (the owner's decision of 2026-11-02, B26). While the teacher is not published, a
// day with an active slot carries «غير منشورة» beside its name, as an active package does (T069,
// FR-315).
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
import { type MessageKey, useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { UnpublishedBadge } from '../../packages';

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
  const { color } = useTheme();
  const day = format.weekday(dayOfWeek);
  return (
    <View
      style={{
        gap: tokens.space['2'],
        paddingVertical: tokens.space['3'],
        // `.day-block` runs to the screen's edges, its content on the gutter.
        marginHorizontal: -tokens.layout.gutter,
        paddingHorizontal: tokens.layout.gutter,
        borderBottomWidth: tokens.borderWidth.hairline,
        borderColor: color.border,
        ...(today ? { backgroundColor: color.surface } : {}),
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: tokens.space['2'],
        }}
      >
        <Text variant="callout" weight="bold">
          {day}
        </Text>
        {unpublished ? <UnpublishedBadge label={t('teacher.availability.unpublished')} /> : null}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
        {slots.map((slot) => {
          const time = format.wallClock(slot.startTimeLocal);
          return (
            <Slot
              key={slot.id}
              label={t('teacher.availability.slot', { time, minutes: slot.durationMinutes })}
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

/** `.legend-swatch` of each state, as the Slot primitive paints it. */
function Swatch({ state }: { readonly state: SlotState }) {
  const { color } = useTheme();
  const booked = state === 'booked';
  return (
    <View
      style={{
        width: tokens.space['3'],
        height: tokens.space['3'],
        borderRadius: tokens.radius.xs,
        borderWidth: tokens.borderWidth.hairline,
        borderStyle: state === 'disabled' ? 'dashed' : 'solid',
        borderColor: booked ? color['primary-subtle'] : color['border-strong'],
        ...(booked ? { backgroundColor: color['primary-subtle'] } : {}),
      }}
    />
  );
}

const LEGEND = [
  { state: 'booked', label: 'teacher.availability.legend.booked' },
  { state: 'free', label: 'teacher.availability.legend.free' },
  { state: 'disabled', label: 'teacher.availability.legend.disabled' },
] as const satisfies readonly { state: SlotState; label: MessageKey }[];

/** The legend under the week: محجوز · متاح · معطّل. */
export function SlotLegend() {
  const t = useT();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['4'] }}>
      {LEGEND.map(({ state, label }) => (
        <View
          key={state}
          style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['2'] }}
        >
          <Swatch state={state} />
          <Text variant="micro" tone="muted">
            {t(label)}
          </Text>
        </View>
      ))}
    </View>
  );
}
