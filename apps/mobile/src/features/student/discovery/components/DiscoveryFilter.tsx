// T029 (FR-334): the filters open (`DiscoveryFilter`, screens.md §4): the minimum rating (all, then
// 5 down to 1 stars and up), the riwaya within the selected subject when its approved credentials
// name any (`discovery.filters`), and the track. A choice is a draft until «عرض النتائج» applies it;
// «مسح» applies none. The board's dropdown is the Sheet every modal flow uses (components.md).
// 003:T135 (FR-334 as amended; frame «الفلاتر والقائمة المنسدلة»): the riwaya alone, «الرواية», over
// the list's riwayat of the tab's track (every track on «الكل»); the track is the tab. 003:T136
// (31): no rating group until reviews ship. 002:T235 (frame st35, `NO.filter` app.js:355): the riwaya as
// one dropdown row «الرواية» in a list, opening the small menu of «الكل» and the riwayat.
import { useState } from 'react';
import { View } from 'react-native';

import { Button, DropRow, List, Sheet, SheetScrollView } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import type { PackageTrack } from '@ijazah/contracts';

import { useDiscoveryFilters } from '../api';
import { useRiwayaName } from '../../../shared/packages';
import { type DiscoveryFilters, NO_FILTERS, withFilter } from '../state';

/** 002:T235: «الكل», the dropdown's no-riwaya value (no riwaya id is empty). */
const ALL = '';

/** The sheet's tallest, a fraction of the screen; its groups scroll past it. */
const TALLEST = 0.85;

export function DiscoveryFilter({
  applied,
  track,
  onApply,
  onClose,
}: {
  readonly applied: DiscoveryFilters;
  /** The tab's track, whose riwayat the filter offers; null on «الكل» and under a search. */
  readonly track: PackageTrack | null;
  readonly onApply: (filters: DiscoveryFilters) => void;
  readonly onClose: () => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState<DiscoveryFilters>(applied);
  const nameOf = useRiwayaName();
  const riwayat = useDiscoveryFilters(track).data?.riwayat ?? [];
  const choose =
    <K extends keyof DiscoveryFilters>(key: K) =>
    (value: DiscoveryFilters[K] | undefined) =>
      setDraft((before) => withFilter(before, key, value));
  return (
    <Sheet
      open
      onClose={onClose}
      title={t('student.discovery.filter.title')}
      snapPoints={[TALLEST]}
    >
      <SheetScrollView
        style={{ flexGrow: 0, flexShrink: 1 }}
        contentContainerStyle={{ gap: tokens.space['5'] }}
      >
        <List>
          <DropRow
            label={t('student.discovery.filter.riwayaOnly')}
            value={draft.riwaya?.id ?? ALL}
            options={[
              { value: ALL, label: t('student.discovery.all') },
              ...riwayat.map((riwaya) => ({ value: riwaya.id, label: nameOf(riwaya) })),
            ]}
            onChange={(id) => choose('riwaya')(riwayat.find((riwaya) => riwaya.id === id))}
          />
        </List>
      </SheetScrollView>
      <View style={{ flexDirection: 'row', gap: tokens.space['2'] }}>
        <Button
          label={t('student.discovery.filter.apply')}
          size="md"
          layout="grow"
          onPress={() => onApply(draft)}
        />
        <Button
          label={t('common.action.clear')}
          variant="ghost"
          size="md"
          onPress={() => onApply(NO_FILTERS)}
        />
      </View>
    </Sheet>
  );
}
