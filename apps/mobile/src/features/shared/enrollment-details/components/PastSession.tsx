// 003:T140 (SRS DEC-134; FR-390, FR-391 as amended; the notes item 50أ2 ب6): a past session that took
// place («تمت»), as both roles open it from «السابقة»: its day and its time (the role's lines, in both
// zones), its status, its length, the time attended (`attendedSeconds`, the time both were connected,
// whole minutes, shown once the server answers it), and when the window to object closed, from
// `sessions.get` (`disputeClosesAt`). While it is still open, the dispute's own panel (004:T042) is
// drawn instead, so nothing the session's screen offered is lost.
// 004:T106 (decision 7; M7): a programme's assessment draws its panel (`AssessmentPanel`) here too, so
// «الحلقة لم تتم؟» is offered on its past page to both roles while the server keeps the claim open.
// 002:T239 (st137, st138, st140 to st142; te75, te76, te78): the card's day with the status, then the time
// and the other party (the role's zone lines too when the zones differ); a dispute's state takes the
// badge's place; the viewer's own absence reads «لم تحضر» with what it means; the length and the time
// attended only for one that took place; a dispute shows its ruling after its window closed too.
import type { ListedSession, SessionsGetOutput } from '@ijazah/contracts';
import { secondsUntil } from '@ijazah/time/calendar';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Badge, type BadgeProps, Card, List, ListRow, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { AssessmentPanel } from '../../assessment';
import { useSessionRead } from '../../room';
import { zonesShown } from '../../room/components/ZoneLines';
import { DisputePanel } from '../../sessions';

const MINUTE_SECONDS = 60;

interface Badged {
  readonly label: MessageKey;
  readonly tone: BadgeProps['tone'];
}

/** The dispute's state in the badge's place; none for the other party's ruled one. */
function disputeBadge(dispute: SessionsGetOutput['dispute']): Badged | undefined {
  if (dispute === undefined) return undefined;
  if (dispute.status === 'open') return { label: 'status.session.underReview', tone: 'warning' };
  if (!dispute.raisedByMe || dispute.outcome === undefined) return undefined;
  return dispute.outcome === 'accepted'
    ? { label: 'session.dispute.state.accepted', tone: 'success' }
    : { label: 'session.dispute.state.notAccepted', tone: 'neutral' };
}

export function PastSession({
  session,
  zone,
  who,
  when,
  badge,
  minutes,
  viewer,
  children,
}: {
  readonly session: ListedSession;
  /** The viewer's zone. */
  readonly zone: string;
  /** 002:T239: the other party's name, a teacher's titled. */
  readonly who: string;
  /** The session's time, in the role's zone lines, drawn when the two zones differ. */
  readonly when: ReactNode;
  readonly badge: ReactNode;
  /** The session's length, the package's (`summary.sessionDurationMinutes`). */
  readonly minutes: number;
  /** 004:T106: whose page it is, for the assessment's panel. */
  readonly viewer: 'student' | 'teacher';
  /** 002:T239: the role's own part, the student's make-up. */
  readonly children?: ReactNode;
}) {
  const t = useT();
  const format = useFormatters();
  const read = useSessionRead(session.sessionId).data;
  const gender = useMe().data?.gender ?? 'male';
  const dispute = read?.dispute;
  const disputed = disputeBadge(dispute);
  const absent = session.status === `${viewer}_no_show`;
  // The viewer's own absence is said once: a ruling on their dispute says it itself.
  const ruled = dispute?.raisedByMe === true && dispute.outcome !== undefined;
  const closesAt = read?.disputeClosesAt;
  const closed =
    read !== undefined &&
    dispute === undefined &&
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
          {disputed !== undefined ? (
            <Badge label={t(disputed.label)} tone={disputed.tone} />
          ) : absent ? (
            <Badge label={t('common.enrollmentDetails.absent.badge', { gender })} tone="neutral" />
          ) : (
            badge
          )}
        </View>
        <Text variant="callout" tone="muted">
          {t('common.enrollmentDetails.timeWith', {
            start: format.time(session.startsAt, zone),
            end: format.time(session.endsAt, zone),
            who,
          })}
        </Text>
        {zonesShown(session.startsAt, session.timezone, zone).length > 1 ? when : null}
      </Card>
      {absent && !ruled ? (
        <Text>{t(`common.enrollmentDetails.absent.${viewer}`, { gender })}</Text>
      ) : null}
      {session.status === 'done' ? (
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
      ) : null}
      {children}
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
        <DisputePanel sessionId={session.sessionId} viewer={viewer} />
      )}
    </>
  );
}
