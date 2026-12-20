// 002:T238 (diff B #45 to #47; D #42; frames st78, st79, st80, te45): the move requests of the coming
// sessions on the enrollment's details, both roles, each read from `sessions.get` (004:T090). The
// viewer's own request waiting: a clock banner, «طلبت نقل حلقة، والطلب بانتظار رد الشيخ», old ← new
// and when it lapses (`mv=p`, app.js:302). Declined: «رفض الشيخ نقل الحلقة» and «تبقى حلقة … في
// موعدها …» (`mv=no`). The other party's waiting: a row «طلب نقل حلقة من …» with «ردّ قبل …» opening
// the answer sheet. A request shown expired by the phone's clock, or accepted, draws nothing here.
import type { ListedSession, SessionsGetOutput } from '@ijazah/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Card, ListRow, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { usePartyName, useTeacherName } from '../../../../lib/party';
import { UPCOMING_SHOWN, upcomingOf } from '../../enrollment-details';
import { useSessionRead } from '../../room/api';
import { declinedByKey, settledRequestKey, useCancellationShownExpired } from '../../sessions';
import { MoveAnswerSheet } from './MoveAnswerSheet';

type Viewer = 'student' | 'teacher';

export function MoveRequestStates({
  sessions,
  next,
  viewer,
  zone,
}: {
  readonly sessions: readonly ListedSession[];
  readonly next: ListedSession | undefined;
  readonly viewer: Viewer;
  /** The viewer's zone. */
  readonly zone: string;
}) {
  const coming = upcomingOf(sessions, next).slice(0, UPCOMING_SHOWN);
  if (coming.length === 0) return null;
  return (
    <View style={{ gap: tokens.space['2'] }}>
      {coming.map((session) => (
        <SessionMoveState
          key={session.sessionId}
          sessionId={session.sessionId}
          viewer={viewer}
          zone={zone}
        />
      ))}
    </View>
  );
}

function SessionMoveState({
  sessionId,
  viewer,
  zone,
}: {
  readonly sessionId: string;
  readonly viewer: Viewer;
  readonly zone: string;
}) {
  const session = useSessionRead(sessionId).data;
  const expired = useCancellationShownExpired(session?.cancellation);
  if (session?.cancellation === undefined || expired) return null;
  return <MoveState session={session} viewer={viewer} zone={zone} />;
}

function MoveState({
  session,
  viewer,
  zone,
}: {
  readonly session: SessionsGetOutput;
  readonly viewer: Viewer;
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const gender = useMe().data?.gender ?? 'male';
  const partyName = usePartyName();
  const teacherName = useTeacherName();
  const [answering, setAnswering] = useState(false);
  const cancellation = session.cancellation;
  if (cancellation === undefined) return null;
  const party = {
    displayNameOrNull: session.counterparty.displayName,
    deleted: session.counterparty.deleted,
  };
  const name = viewer === 'student' ? teacherName(party) : partyName(party, 'student');
  const when = (instant: string, inZone = zone) =>
    t('common.format.dateTime', {
      date: format.weekdayDate(instant, inZone),
      time: format.time(instant, inZone),
    });
  const settled = settledRequestKey(session.status, cancellation.status, false);

  if (cancellation.status === 'pending' && cancellation.requestedByMe) {
    const lapse = when(cancellation.expiresAt);
    return (
      <Banner icon={{ name: 'clock' }}>
        <View style={{ gap: tokens.space['1'] }}>
          <Text variant="caption" weight="bold">
            {t(
              viewer === 'student'
                ? 'session.cancellation.pending.mine'
                : 'session.cancellation.pending.mineToStudent',
              { gender },
            )}
          </Text>
          <Text variant="caption">
            {cancellation.requested === undefined
              ? t('session.cancellation.banner.lapse', { gender, lapse })
              : t('session.cancellation.banner.pending', {
                  gender,
                  lapse,
                  old: when(session.startsAt),
                  new: when(cancellation.requested.startsAt, cancellation.requested.timezone),
                })}
          </Text>
        </View>
      </Banner>
    );
  }
  if (settled === 'session.cancellation.declined' && cancellation.requestedByMe) {
    return (
      <Banner icon={{ name: 'circle-x' }}>
        <View style={{ gap: tokens.space['1'] }}>
          <Text variant="caption" weight="bold">
            {t(declinedByKey(viewer), { gender })}
          </Text>
          <Text variant="caption">
            {t('session.cancellation.banner.stays', {
              date: format.weekdayDate(session.startsAt, zone),
              time: format.time(session.startsAt, zone),
            })}
          </Text>
        </View>
      </Banner>
    );
  }
  if (cancellation.status !== 'pending') return null;
  return (
    <>
      <Card variant="surface">
        <ListRow
          label={
            <View style={{ gap: tokens.space['1'] }}>
              <Text weight="medium">{t('session.cancellation.pending.theirs', { name })}</Text>
              <Text variant="caption" tone="muted">
                {t('session.cancellation.answerBy', {
                  date: format.weekdayDate(cancellation.expiresAt, zone),
                  time: format.time(cancellation.expiresAt, zone),
                })}
              </Text>
            </View>
          }
          onPress={() => setAnswering(true)}
        />
      </Card>
      {answering ? (
        <MoveAnswerSheet
          session={session}
          cancellation={cancellation}
          viewer={viewer}
          zone={zone}
          name={name}
          onClose={() => setAnswering(false)}
        />
      ) : null}
    </>
  );
}
