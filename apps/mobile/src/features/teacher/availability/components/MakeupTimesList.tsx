// 003:T132 (SRS DEC-111, FR-PROFILE-4 as amended; B-MK's conflict check §2.5, Q-7 (a)): the teacher's
// make-up times, Saturday first, in their own zone like a weekly slot. A time with a booked make-up
// shows its next booked date and offers no delete, any other the delete, which opens the confirm
// sheet. The teacher never reads a student's other bookings here: the list carries none
// (FR-MAKEUP-3 as amended).
// 003:T143 (the notes item 50غ (3); the owner's C4 (أ), 2026-12-13): at the minimum no time may be
// deleted, so no delete is offered; the server's `makeup_times_minimum` refusal stays.
// 002:T245 (te48): the «تعويض» tab's list, each time on two lines, over what they are for and the
// minimum the server answered.
import type { MakeupTime, MakeupTimesListOutput } from '@ijazah/contracts';
import { View } from 'react-native';

import { IconButton, List, ListRow, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { makeupTimesInWeek } from '../makeup-times';

export function MakeupTimesList({
  list,
  onDelete,
}: {
  readonly list: MakeupTimesListOutput;
  readonly onDelete: (time: MakeupTime) => void;
}) {
  const t = useT();
  const format = useFormatters();
  const deletable = list.times.length > list.minimum;
  return (
    <View style={{ gap: tokens.space['3'] }}>
      {list.times.length === 0 ? (
        <Text tone="muted">{t('teacher.makeupTimes.empty')}</Text>
      ) : (
        <List>
          {makeupTimesInWeek(list.times).map((time) => {
            const day = format.weekday(time.dayOfWeek);
            const at = format.wallClock(time.startTimeLocal);
            return (
              <ListRow
                key={time.id}
                label={
                  <View style={{ gap: tokens.space['1'] }}>
                    <Text weight="medium">
                      {t('common.format.weekdayTime', {
                        weekday: day,
                        time: at,
                      })}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {t('common.format.duration', {
                        minutes: time.durationMinutes,
                      })}
                    </Text>
                  </View>
                }
                {...(time.nextBooked !== null
                  ? {
                      value: t('teacher.makeupTimes.bookedOn', {
                        date: format.calendarDate(time.nextBooked),
                      }),
                    }
                  : {})}
                {...(time.nextBooked === null && deletable
                  ? {
                      trailing: (
                        <IconButton
                          icon={{ name: 'trash' }}
                          accessibilityLabel={t('teacher.makeupTimes.a11y.delete', {
                            day,
                            time: at,
                          })}
                          onPress={() => onDelete(time)}
                        />
                      ),
                    }
                  : {})}
              />
            );
          })}
        </List>
      )}
      <Text variant="caption" tone="muted">
        {t('teacher.makeupTimes.line', { count: list.minimum })}
      </Text>
    </View>
  );
}
