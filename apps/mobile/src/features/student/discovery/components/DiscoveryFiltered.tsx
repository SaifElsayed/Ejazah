// T029 (FR-334): the filters applied (`DiscoveryFiltered`, screens.md §4): one chip for each filter
// in force, each removing its own filter, and «مسح الكل» removing them all. 003:T135: the riwaya of
// the list alone, named in the app's language.
import { FilterChips } from '../../../../design/primitives';
import { useRiwayaName } from '../../../shared/packages';
import { type DiscoveryFilters, NO_FILTERS, withFilter } from '../state';

export function DiscoveryFiltered({
  filters,
  onChange,
}: {
  /** The filters in force, one chip each. */
  readonly filters: DiscoveryFilters;
  readonly onChange: (filters: DiscoveryFilters) => void;
}) {
  const nameOf = useRiwayaName();
  const { riwaya } = filters;
  const chips =
    riwaya === undefined
      ? []
      : [
          {
            key: 'riwaya',
            content: nameOf(riwaya),
            onRemove: () => onChange(withFilter(filters, 'riwaya', undefined)),
          },
        ];
  return <FilterChips chips={chips} onClearAll={() => onChange(NO_FILTERS)} />;
}
