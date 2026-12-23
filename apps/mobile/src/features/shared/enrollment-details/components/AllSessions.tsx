// 003:T140 (SRS DEC-134; FR-390, FR-391 as amended; the notes items 20, 53, 56, 50أ2 ب6): «كل الحلقات»,
// the same page for both roles: «القادمة», the nearest first, and «السابقة», the newest first, 20 a
// load as the list reaches its end, each session with its own status (the role's row). An empty tab
// shows its empty state: «لا حلقات سابقة», «لا حلقات قادمة».
// 002:T239 (st72, st73, te43; `sessall`, app.js:304): under the list, the package's name, the other party
// and its count of sessions; the empty past says what will be there.
import type { ListedSession } from '@ijazah/contracts';
import { type ReactElement, type ReactNode, useState } from 'react';
import { FlatList, View } from 'react-native';

import { EmptyState, List, Note, Segmented, useScrollEnd } from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { usePullDown } from '../../screen';
import { PAST_PAGE, pastOf, upcomingOf } from '../progress';

type Tab = 'upcoming' | 'past';

export function AllSessions<S extends ListedSession>({
  header,
  sessions,
  next,
  renderRow,
  caption,
}: {
  /** The page's nav header. */
  readonly header: ReactNode;
  readonly sessions: readonly S[];
  readonly next: ListedSession | undefined;
  readonly renderRow: (session: S) => ReactElement;
  /** 002:T239: the caption's package name, the other party's name and the package's sessions. */
  readonly caption: { readonly subject: string; readonly who: string; readonly sessions: number };
}) {
  const t = useT();
  const { color } = useTheme();
  const pull = usePullDown();
  const end = useScrollEnd(tokens.space['4']);
  const [tab, setTab] = useState<Tab>('upcoming');
  const [loaded, setLoaded] = useState(PAST_PAGE);
  const all = tab === 'upcoming' ? upcomingOf(sessions, next) : pastOf(sessions, next);
  const shown = tab === 'upcoming' ? all : all.slice(0, loaded);
  const more = () => {
    if (tab === 'past' && loaded < all.length) setLoaded(loaded + PAST_PAGE);
  };
  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      {header}
      {/* One item, the tab's rows in one list with its dividers; the scroll's end loads 20 more. */}
      <FlatList<Tab>
        testID="all-sessions"
        refreshControl={pull.control}
        data={shown.length === 0 ? [] : [tab]}
        keyExtractor={(key) => key}
        renderItem={() => <List>{shown.map(renderRow)}</List>}
        ListHeaderComponent={
          <Segmented
            accessibilityLabel={t('common.enrollmentDetails.allSessions')}
            options={[
              { value: 'upcoming', label: t('common.enrollmentDetails.upcoming') },
              { value: 'past', label: t('common.enrollmentDetails.past') },
            ]}
            value={tab}
            onChange={(value) => setTab(value === 'past' ? 'past' : 'upcoming')}
          />
        }
        ListEmptyComponent={
          <EmptyState
            icon={{ name: 'calendar' }}
            title={t(
              tab === 'past'
                ? 'common.enrollmentDetails.noPast'
                : 'common.enrollmentDetails.noUpcoming',
            )}
            {...(tab === 'past' ? { text: t('common.enrollmentDetails.noPastText') } : {})}
          />
        }
        ListFooterComponent={<Note>{t('common.enrollmentDetails.caption', caption)}</Note>}
        onEndReached={more}
        contentContainerStyle={{
          flexGrow: 1,
          gap: tokens.space['4'],
          paddingTop: tokens.space['2'],
          paddingHorizontal: tokens.layout.gutter,
          paddingBottom: end,
        }}
      />
      {pull.said}
    </View>
  );
}
