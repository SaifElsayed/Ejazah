// T029 (FR-334): the filters open (`DiscoveryFilter`, screens.md §4): the minimum rating (all, then
// 5 down to 1 stars and up), the riwaya within the selected subject when its approved credentials
// name any (`discovery.filters`), and the track. A choice is a draft until «عرض النتائج» applies it;
// «مسح» applies none. The board's dropdown is the Sheet every modal flow uses (components.md).
// 003:T135 (FR-334 as amended; frame «الفلاتر والقائمة المنسدلة»): the riwaya alone, «الرواية», over
// the list's riwayat of the tab's track (every track on «الكل»); the track is the tab. 003:T136
// (31): no rating group until reviews ship.
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Chip, Sheet, SheetScrollView, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import type { PackageTrack } from '@ijazah/contracts';

import { useDiscoveryFilters } from '../api';
import { useRiwayaName } from '../../../shared/packages';
import { type DiscoveryFilters, NO_FILTERS, withFilter } from '../state';

/** The sheet's tallest, a fraction of the screen; its groups scroll past it. */
const TALLEST = 0.85;

/** One group of exclusive options, «الكل» first. */
function Group<Value>({
  title,
  options,
  selectedKey,
  onChange,
}: {
  readonly title: string;
  readonly options: readonly {
    readonly key: string;
    readonly value: Value;
    readonly label: string;
  }[];
  /** The chosen option's key; undefined for «الكل». */
  readonly selectedKey: string | undefined;
  readonly onChange: (value: Value | undefined) => void;
}) {
  const t = useT();
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <Text variant="callout" weight="bold">
        {title}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
        <Chip
          label={t('student.discovery.all')}
          selected={selectedKey === undefined}
          onPress={() => onChange(undefined)}
        />
        {options.map((option) => (
          <Chip
            key={option.key}
            label={option.label}
            selected={option.key === selectedKey}
            onPress={() => onChange(option.value)}
          />
        ))}
      </View>
    </View>
  );
}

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
        <Group
          title={t('student.discovery.filter.riwayaOnly')}
          options={riwayat.map((riwaya) => ({
            key: riwaya.id,
            value: riwaya,
            label: nameOf(riwaya),
          }))}
          selectedKey={draft.riwaya?.id}
          onChange={choose('riwaya')}
        />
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
