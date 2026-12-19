// 003:T140 (SRS DEC-134; FR-390, FR-391 as amended; the notes item 50أ2 ب6): a past session that took
// place («تمت»), as both roles open it from «السابقة»: its day and its time (the role's lines, in both
// zones), its status, its length, the time attended (`attendedSeconds`, the time both were connected,
// whole minutes, shown once the server answers it), and when the window to object closed, from
// `sessions.get` (`disputeClosesAt`). While it is still open, the dispute's own panel (004:T042) is
// drawn instead, so nothing the session's screen offered is lost.
// 004:T106 (decision 7; M7): a programme's assessment draws its panel (`AssessmentPanel`) here too, so
// «الحلقة لم تتم؟» is offered on its past page to both roles while the server keeps the claim open.
import type { ListedSession } from '@ijazah/contracts';
import { secondsUntil } from '@ijazah/time/calendar';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Card, List, ListRow, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { AssessmentPanel } from '../../assessment';
import { useSessionRead } from '../../room';
import { DisputePanel } from '../../sessions';

const MINUTE_SECONDS = 60;

export function PastSession({
  session,
  zone,
  when,
  badge,
  minutes,
  viewer,
}: {
  readonly session: ListedSession;
  /** The viewer's zone. */
  readonly zone: string;
  /** The session's time, in the role's zone lines. */
  readonly when: ReactNode;
  readonly badge: ReactNode;
  /** The session's length, the package's (`summary.sessionDurationMinutes`). */
  readonly minutes: number;
  /** 004:T106: whose page it is, for the assessment's panel. */
  readonly viewer: 'student' | 'teacher';
}) {
  const t = useT();
  const format = useFormatters();
  const read = useSessionRead(session.sessionId).data;
  const closesAt = read?.disputeClosesAt;
  const closed =
    read !== undefined &&
    read.canRaiseDispute !== true &&
    closesAt !== undefined &&
    secondsUntil(closesAt, new Date()) === 0;
  return (
    <>
      <Card>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: tokens.space['3'],
          }}
        >
          <Text variant="headline">{format.weekdayDate(session.startsAt, zone)}</Text>
          {badge}
        </View>
        {when}
      </Card>
      <List>
        <ListRow
          label={t('session.ended.duration')}
          value={t('common.format.duration', { minutes })}
        />
        {session.attendedSeconds === undefined ? null : (
          <ListRow
            label={t('common.enrollmentDetails.attended')}
            value={t('common.format.duration', {
              minutes: Math.floor(session.attendedSeconds / MINUTE_SECONDS),
            })}
          />
        )}
      </List>
      <AssessmentPanel sessionId={session.sessionId} viewer={viewer} />
      {closed && closesAt !== undefined ? (
        <Text variant="caption" tone="muted">
          {t('common.enrollmentDetails.disputeClosed', {
            date: t('common.format.dateTime', {
              date: format.weekdayDate(closesAt, zone),
              time: format.time(closesAt, zone),
            }),
          })}
        </Text>
      ) : (
        <DisputePanel sessionId={session.sessionId} />
      )}
    </>
  );
}
