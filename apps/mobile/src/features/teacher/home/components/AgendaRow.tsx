// T051 (FR-391, FR-393; screens.md §14): one session on the teacher's home. Its start in its own zone,
// the student, and when the teacher's zone is now another, the session there too (ADR 0009 D5). A
// session with an outcome carries its badge. The row opens the enrollment.
// 003:T112 (SRS FR-POSTPONE-5, DEC-90): a postponed session says which party postponed it and why
// (`PostponementLine`).
// 003:T139 (FR-391; the notes items 50ح, 55; Q2 (a)): the start in a time box at 15 (`hero-time`), and
// «{المسار} · {المدة} د», never the stored sequence number; a session of another day («مواعيدك
// القادمة») says its day too.
// R3 integration, the owner's six subject-name lines (a) (003:T135, FR-358 as amended): the package
// «إجازة برواية …» on the ijazah track when it names an ijazah of the list, else its track.
import type { TeacherTodaySession } from '@ijazah/contracts';
import { View } from 'react-native';

import { ListRow, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { usePartyName } from '../../../../lib/party';
import { usePackageName } from '../../../shared/packages';
import { PostponementLine } from '../../../shared/postponement';
import { openEnrollment, SessionStatusBadge, useInViewerZone } from '../../students';

export function AgendaRow({
  session,
  viewerZone,
  showsDay = false,
}: {
  readonly session: TeacherTodaySession;
  /** The zone the day was taken in, the teacher's now. */
  readonly viewerZone: string;
  /** A session of another day than today: its day beside its time. */
  readonly showsDay?: boolean;
}) {
  const t = useT();
  const format = useFormatters();
  const partyName = usePartyName();
  const inViewerZone = useInViewerZone();
  const packageName = usePackageName();
  const elsewhere = inViewerZone(session.startsAt, session.timezone, viewerZone);
  return (
    <ListRow
      leading={
        <Text variant="hero-time" weight="bold">
          {format.time(session.startsAt, session.timezone)}
        </Text>
      }
      label={
        <View style={{ gap: tokens.space['1'] }}>
          <Text weight="medium">{partyName(session.student, 'student')}</Text>
          {showsDay ? (
            <Text variant="caption" tone="muted">
              {format.weekdayDate(session.startsAt, session.timezone)}
            </Text>
          ) : null}
          <Text variant="caption" tone="muted">
            {t('teacher.today.rowLine', {
              track: packageName(session.summary),
              minutes: session.summary.sessionDurationMinutes,
            })}
          </Text>
          {elsewhere === null ? null : (
            <Text variant="caption" tone="muted">
              {elsewhere}
            </Text>
          )}
          <PostponementLine postponement={session.postponement} viewer="teacher" />
        </View>
      }
      {...(session.status === 'scheduled'
        ? {}
        : { trailing: <SessionStatusBadge status={session.status} /> })}
      onPress={() => openEnrollment(session.enrollmentId)}
    />
  );
}
