// 003:T140 (SRS DEC-134; FR-390, FR-391 as amended; the notes items 20, 53, 56): the details' sessions:
// at most 4 upcoming, the nearest first, under «الحلقات القادمة» (002:T244), and «كل الحلقات», always, opening the full
// page; with none upcoming, the section hides and the link stays alone. Each role draws its own rows.
import type { ListedSession } from '@ijazah/contracts';
import type { ReactNode } from 'react';

import { List, ListRow, Section } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { UPCOMING_SHOWN, upcomingOf } from '../progress';

export function UpcomingSessions<S extends ListedSession>({
  sessions,
  next,
  renderRow,
  onAll,
  count,
}: {
  readonly sessions: readonly S[];
  /** The server's next session, absent while none is ahead. */
  readonly next: ListedSession | undefined;
  readonly renderRow: (session: S) => ReactNode;
  readonly onAll: () => void;
  /** 002:T239 (st135, te36): the sessions that had a result, on the link's row of an ended one. */
  readonly count?: number;
}) {
  const t = useT();
  const format = useFormatters();
  const shown = upcomingOf(sessions, next).slice(0, UPCOMING_SHOWN);
  if (shown.length === 0) {
    return (
      <List>
        <ListRow
          label={t('common.enrollmentDetails.allSessions')}
          {...(count === undefined ? {} : { value: format.number(count) })}
          onPress={onAll}
        />
      </List>
    );
  }
  return (
    <Section
      title={t('common.enrollmentDetails.upcomingSessions')}
      action={{ label: t('common.enrollmentDetails.allSessions'), onPress: onAll }}
    >
      <List>{shown.map(renderRow)}</List>
    </Section>
  );
}
