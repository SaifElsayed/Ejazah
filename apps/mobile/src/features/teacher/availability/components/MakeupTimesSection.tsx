// 003:T132 (SRS DEC-111, FR-PROFILE-4 as amended; B-MK's conflict check §2.5, Q-7 (a)): the
// «مواعيد التعويض» section, above the weekly times. «إضافة» opens the make-up time's editor; the
// line says the minimum needed before package times; while fewer are kept, the warning with how many
// are missing (gone once the minimum is met). Each kept time is one row «{day} · {time} · {minutes}
// د», Saturday first, in its own zone like a weekly slot: a time with a booked make-up shows its next
// booked date and offers no delete, any other the delete, which opens the confirm sheet. The teacher
// never reads a student's other bookings here: the list carries none (FR-MAKEUP-3 as amended).
// 003:T143 (the notes item 50غ (3); the owner's C4 (أ), 2026-12-13): at the minimum no time may be
// deleted, so no delete is offered; the server's `makeup_times_minimum` refusal stays.
import type { MakeupTime, MakeupTimesListOutput } from '@ijazah/contracts';
import { View } from 'react-native';

import { Banner, IconButton, List, ListRow, Section, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { makeupTimesInWeek, makeupTimesMissing } from '../makeup-times';

export function MakeupTimesSection({
  list,
  onAdd,
  onDelete,
}: {
  readonly list: MakeupTimesListOutput;
  readonly onAdd: () => void;
  readonly onDelete: (time: MakeupTime) => void;
}) {
  const t = useT();
  const format = useFormatters();
  const missing = makeupTimesMissing(list);
  const deletable = list.times.length > list.minimum;
  return (
    <Section
      title={t('teacher.makeupTimes.title')}
      action={{ label: t('teacher.makeupTimes.add'), onPress: onAdd }}
    >
      <View style={{ gap: tokens.space['3'] }}>
        {missing > 0 ? (
          <Banner icon={{ name: 'triangle-alert' }} tone="warning">
            {t('teacher.makeupTimes.warning', { count: missing })}
          </Banner>
        ) : null}
        <Text variant="caption" tone="muted">
          {t('teacher.makeupTimes.line', { count: list.minimum })}
        </Text>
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
                  label={t('teacher.makeupTimes.time', {
                    day,
                    time: at,
                    minutes: time.durationMinutes,
                  })}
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
      </View>
    </Section>
  );
}
