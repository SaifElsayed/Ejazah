// 003:T135: a riwaya of the seeded list named in the app's language (FR-334, FR-335), and a package's
// name in place of its subject. Moved from `features/student/discovery/riwaya.ts` (R3 integration,
// the owner's six subject-name lines, 2026-12-14) so the teacher's screens name a package the same
// way: `features/student/` and `features/teacher/` never import each other (R-MOBILE-2).
import type { PackageTrack, RiwayaSummary } from '@ijazah/contracts';

import { type MessageKey, useLocale, useT } from '../../../i18n';

/** A track's name where a package is named by its track: «مسار الإجازة», «مسار الحفظ». */
const TRACK_NAME: Readonly<Record<PackageTrack, MessageKey>> = {
  recitation: 'student.discovery.tabs.recitation',
  ijazah_track: 'student.discovery.tabs.ijazahTrack',
};

export function useRiwayaName(): (riwaya: RiwayaSummary) => string {
  const locale = useLocale();
  return (riwaya) => (locale === 'ar' ? riwaya.nameAr : riwaya.nameEn);
}

/**
 * 003:T135 (FR-358 as amended; SRS DEC-131): how a package is named in place of its subject:
 * «إجازة برواية …» on the ijazah track when it names an ijazah of the list, otherwise its track.
 */
export function usePackageName(): (item: {
  readonly track: PackageTrack;
  readonly riwaya?: RiwayaSummary | undefined;
}) => string {
  const t = useT();
  const nameOf = useRiwayaName();
  return ({ track, riwaya }) =>
    riwaya !== undefined
      ? t('common.format.ijazahIn', { riwaya: nameOf(riwaya) })
      : t(TRACK_NAME[track]);
}
