// 003:T140 (SRS DEC-134; FR-390, FR-391 as amended; the notes items 20, 53, 56): the details' sessions:
// at most 4 upcoming, the nearest first, under «القادمة», and «كل الحلقات», always, opening the full
// page; with none upcoming, the section hides and the link stays alone. Each role draws its own rows.
import type { ListedSession } from '@ijazah/contracts';
import type { ReactNode } from 'react';

import { List, ListRow, Section } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { UPCOMING_SHOWN, upcomingOf } from '../progress';

export function UpcomingSessions<S extends ListedSession>({
  sessions,
  next,
  renderRow,
  onAll,
}: {
  readonly sessions: readonly S[];
  /** The server's next session, absent while none is ahead. */
  readonly next: ListedSession | undefined;
  readonly renderRow: (session: S) => ReactNode;
  readonly onAll: () => void;
}) {
  const t = useT();
  const shown = upcomingOf(sessions, next).slice(0, UPCOMING_SHOWN);
  if (shown.length === 0) {
    return (
      <List>
        <ListRow label={t('common.enrollmentDetails.allSessions')} onPress={onAll} />
      </List>
    );
  }
  return (
    <Section
      title={t('common.enrollmentDetails.upcoming')}
      action={{ label: t('common.enrollmentDetails.allSessions'), onPress: onAll }}
    >
      <List>{shown.map(renderRow)}</List>
    </Section>
  );
}
