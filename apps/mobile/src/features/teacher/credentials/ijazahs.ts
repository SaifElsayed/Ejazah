// 002:T209 (FR-153 as amended, SRS DEC-131): an ijazah's riwaya named in the app's language, the
// name «إجازاتي» gives an ijazah, and the cap the add action hides at (`teacher_ijazahs_max`, which
// the server also enforces). The held ijazahs are the ones the server counts: pending, waiting on a
// document and approved; a rejected one frees its place.
import type { CredentialSummary, RiwayaSummary } from '@ijazah/contracts';

import { useLocale } from '../../../i18n';
import { useSubjectName } from '../../../lib/subjects';

export function useRiwayaName(): (riwaya: RiwayaSummary) => string {
  const locale = useLocale();
  return (riwaya) => (locale === 'ar' ? riwaya.nameAr : riwaya.nameEn);
}

/**
 * What an ijazah is called: its riwaya of the list, else the riwaya the administration transcribed
 * on an old row not linked yet, else (an old row with neither) its subject.
 */
export function useIjazahName(): (credential: CredentialSummary) => {
  readonly name: string;
  readonly byRiwaya: boolean;
} {
  const riwayaName = useRiwayaName();
  const subjectName = useSubjectName();
  return (credential) =>
    credential.listedRiwaya !== undefined
      ? { name: riwayaName(credential.listedRiwaya), byRiwaya: true }
      : credential.riwaya !== undefined
        ? { name: credential.riwaya, byRiwaya: true }
        : { name: subjectName(credential.subject), byRiwaya: false };
}

/** How many ijazahs count against the cap. */
export function heldIjazahs(credentials: readonly CredentialSummary[]): number {
  return credentials.filter(({ status }) => status !== 'rejected').length;
}

/** Whether one more ijazah may be added: strictly under the cap. */
export function canAddIjazah(held: number, ijazahsMax: number): boolean {
  return held < ijazahsMax;
}
