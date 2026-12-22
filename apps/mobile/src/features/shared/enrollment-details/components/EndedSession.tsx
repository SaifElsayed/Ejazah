// 002:T241 (diff C, round 1, 13; `ended`, `tended`, app.js:255, 256): after the room, the session's
// «انتهت الحلقة» for both roles: the hero with the other party, the package and «الحلقة n من m» by its
// place, never its stored number; the time and the length. Its result is read in place (`useSettling`,
// the route's): once «تمت», the time attended (`attendedSeconds`) and the dispute show as the server
// serves them. The dispute is a small text link (the owner, 2026-12-22), opening its sheet.
import type { ListedSession } from '@ijazah/contracts';
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';

import { Button, List, ListRow, ResultScreen, Text, TextLink } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { AssessmentPanel } from '../../assessment';
import { useSessionRead } from '../../room';
import { zonesShown } from '../../room/components/ZoneLines';
import { disputeRaiseShown, DisputeSheet } from '../../sessions';
import { sessionPlace } from '../progress';

const MINUTE_SECONDS = 60;

export function EndedSession({
  session,
  sessions,
  zone,
  who,
  subject,
  sessionCount,
  minutes,
  when,
  badge,
  settling,
  viewer,
  onBack,
}: {
  readonly session: ListedSession;
  /** The enrollment's sessions, for the place «n من m». */
  readonly sessions: readonly ListedSession[];
  /** The viewer's zone. */
  readonly zone: string;
  /** The other party's name, a teacher's titled. */
  readonly who: string;
  readonly subject: string;
  readonly sessionCount: number;
  /** The session's length, the package's. */
  readonly minutes: number;
  /** The session's time in the role's zone lines, drawn when the two zones differ. */
  readonly when: ReactNode;
  /** The settled status's badge. */
  readonly badge: ReactNode;
  /** Its result is still read. */
  readonly settling: boolean;
  readonly viewer: 'student' | 'teacher';
  readonly onBack: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const read = useSessionRead(session.sessionId).data;
  const [disputing, setDisputing] = useState(false);
  const closesAt = read?.disputeClosesAt;
  return (
    <ResultScreen
      icon="circle-check"
      tone="primary"
      title={t('session.ended.title')}
      lede={t('session.ended.with', {
        teacher: who,
        subject,
        n: Math.min(sessionPlace(sessions, session), sessionCount),
        total: sessionCount,
      })}
      actions={
        <Button label={t('session.ended.backToEnrollment')} layout="block" onPress={onBack} />
      }
    >
      <List>
        <ListRow
          label={t('session.ended.time')}
          value={t('session.ended.timeValue', {
            date: format.weekdayDate(session.startsAt, zone),
            start: format.time(session.startsAt, zone),
            end: format.time(session.endsAt, zone),
          })}
        />
        <ListRow
          label={t('session.ended.duration')}
          value={t('common.format.duration', { minutes })}
        />
        {session.attendedSeconds === undefined ? null : (
          <ListRow
            label={t('session.ended.attendance')}
            value={t('common.format.duration', {
              minutes: Math.floor(session.attendedSeconds / MINUTE_SECONDS),
            })}
          />
        )}
        {settling ? null : <ListRow label={t('session.ended.result')} trailing={badge} />}
      </List>
      {zonesShown(session.startsAt, session.timezone, zone).length > 1 ? when : null}
      {settling ? (
        <Text tone="muted">{t('session.ended.settling')}</Text>
      ) : (
        <AssessmentPanel sessionId={session.sessionId} viewer={viewer} />
      )}
      {!settling && read !== undefined && closesAt !== undefined && disputeRaiseShown(read) ? (
        <View style={{ alignItems: 'center', gap: tokens.space['1'] }}>
          <TextLink
            size="sm"
            label={t('session.ended.disputeLink', {
              date: t('common.format.dateTime', {
                date: format.weekdayDate(closesAt, zone),
                time: format.time(closesAt, zone),
              }),
            })}
            onPress={() => setDisputing(true)}
          />
        </View>
      ) : null}
      {disputing && read !== undefined ? (
        <DisputeSheet session={read} onClose={() => setDisputing(false)} />
      ) : null}
    </ResultScreen>
  );
}
