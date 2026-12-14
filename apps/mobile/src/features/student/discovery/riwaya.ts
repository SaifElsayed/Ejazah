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
 * the ijazah track when it names an ijazah of the list, otherwise its track.
 */
export function usePackageName(): (item: {
  readonly track: PackageTrack;
  readonly ijazah?: { readonly riwaya?: RiwayaSummary };
}) => string {
  const t = useT();
  const nameOf = useRiwayaName();
  return ({ track, ijazah }) =>
    ijazah?.riwaya !== undefined
      ? t('common.format.ijazahIn', { riwaya: nameOf(ijazah.riwaya) })
      : t(TAB_LABEL[track]);
}
