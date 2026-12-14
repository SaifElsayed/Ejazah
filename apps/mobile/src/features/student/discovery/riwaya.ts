// 003:T135: a riwaya of the seeded list named in the app's language (FR-334, FR-335).
import type { RiwayaSummary } from '@ijazah/contracts';

import { useLocale } from '../../../i18n';

export function useRiwayaName(): (riwaya: RiwayaSummary) => string {
  const locale = useLocale();
  return (riwaya) => (locale === 'ar' ? riwaya.nameAr : riwaya.nameEn);
}
