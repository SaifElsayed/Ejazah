// 003:T135: a riwaya of the seeded list named in the app's language (FR-334, FR-335).
import type { PackageTrack, RiwayaSummary } from '@ijazah/contracts';

import { useLocale, useT } from '../../../i18n';
import { TAB_LABEL } from './tracks';

export function useRiwayaName(): (riwaya: RiwayaSummary) => string {
  const locale = useLocale();
  return (riwaya) => (locale === 'ar' ? riwaya.nameAr : riwaya.nameEn);
}

/**
 * 003:T135 (FR-358 as amended): how a package is named in place of its subject: «إجازة برواية …» on
 * the ijazah track when it names an ijazah of the list, otherwise its track. The profile's packages,
 * the checkout's summary and the enrollments' lines (FR-358).
 */
export function usePackageName(): (item: {
  readonly track: PackageTrack;
  readonly riwaya?: RiwayaSummary;
}) => string {
  const t = useT();
  const nameOf = useRiwayaName();
  return ({ track, riwaya }) =>
    riwaya !== undefined
      ? t('common.format.ijazahIn', { riwaya: nameOf(riwaya) })
      : t(TAB_LABEL[track]);
}
