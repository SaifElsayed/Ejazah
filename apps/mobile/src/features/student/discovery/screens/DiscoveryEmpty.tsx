// T029 (FR-334): no teacher in the section with its filters (`DiscoveryEmpty`, screens.md §4), with
// «مسح الفلاتر» while a filter is in force. The applied chips stay above it, on the tab. A section
// with no filter in force says the section is empty, not that filters match nobody (B28's device run).
// 003:T135 (frame «استكشف بلا نتائج»): the section is a track: «لا يوجد معلم في هذا المسار».
import { EmptyState } from '../../../../design/primitives';
import { useT } from '../../../../i18n';

export function DiscoveryEmpty({ onClearFilters }: { readonly onClearFilters?: () => void }) {
  const t = useT();
  if (onClearFilters === undefined) {
    return <EmptyState icon={{ name: 'search' }} title={t('student.discovery.empty.trackTitle')} />;
  }
  return (
    <EmptyState
      icon={{ name: 'search' }}
      title={t('student.discovery.empty.title')}
      text={t('student.discovery.empty.text')}
      action={{
        variant: 'secondary',
        label: t('student.discovery.empty.clearFilters'),
        onPress: onClearFilters,
      }}
    />
  );
}
