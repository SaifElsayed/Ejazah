// 003:T135 (FR-358 as amended; R3 integration, the owner's «Approve all six» item 5): a package named
// as the panel names it, «إجازة برواية …» when it names an ijazah of the list (its riwaya), else by
// its track («مسار الإجازة», «مسار الحفظ»), never by its subject. Lane A2's payment line
// (`payments/PaymentPanel.tsx`, `5d7bf7fe`) moved here so every page draws it the same way, with its
// words (`admin.payments.detail.packageName.*`).
import type { PackageTrack, RiwayaSummary } from '@ijazah/contracts';

import { useLocale, useT } from '../../i18n';

/** What names a package: its track, and the riwaya of the ijazah it names when listed. */
export interface PackageNaming {
  readonly track: PackageTrack;
  readonly riwaya?: RiwayaSummary | undefined;
}

/** The panel's name of a package, in the active language. */
export function usePackageName(): (named: PackageNaming) => string {
  const t = useT();
  const locale = useLocale();
  return ({ track, riwaya }) =>
    riwaya === undefined
      ? t(
          track === 'ijazah_track'
            ? 'admin.payments.detail.packageName.ijazahTrack'
            : 'admin.payments.detail.packageName.recitation',
        )
      : t('admin.payments.detail.packageName.riwaya', {
          riwaya: locale === 'ar' ? riwaya.nameAr : riwaya.nameEn,
        });
}
