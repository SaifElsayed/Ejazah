// 006:T043 (B-MW lane f; FR-786; owner-decisions §E 30): the times a request may propose, as the
// server answers them: only those that pass every rule; the student's own current times faded and
// untappable («… · من مواعيدك»); none, a line that no time is free now. A time as the teacher set it,
// the weekday and the wall clock of the slot's own zone.
import type { TimeRequestTime } from '@ijazah/contracts';
import { View } from 'react-native';

import { Slot, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';

/** «الخميس · 8:00 م»: a weekly time as the teacher set it. */
export function useTimeLabel(): (time: Pick<TimeRequestTime, 'dayOfWeek' | 'startTimeLocal'>) => string {
  const t = useT();
  const format = useFormatters();
  return (time) =>
    t('common.format.dateTime', {
      date: format.weekday(time.dayOfWeek),
      time: format.wallClock(time.startTimeLocal),
    });
}

export function TimeOptions({
  times,
  onChoose,
}: {
  readonly times: readonly (TimeRequestTime & { readonly own?: boolean })[];
  readonly onChoose: (slotId: string) => void;
}) {
  const t = useT();
  const label = useTimeLabel();
  const choosable = times.some(({ own }) => own !== true);
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <Text variant="caption" tone="muted">
        {t(choosable ? 'weeklyTimes.request.chooseNew' : 'weeklyTimes.request.noOptions')}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
        {times.map((time) =>
          time.own === true ? (
            <Slot
              key={time.slotId}
              label={t('weeklyTimes.request.own', { slot: label(time) })}
              state="disabled"
            />
          ) : (
            <Slot key={time.slotId} label={label(time)} onPress={() => onChoose(time.slotId)} />
          ),
        )}
      </View>
    </View>
  );
}
