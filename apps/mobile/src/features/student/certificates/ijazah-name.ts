// 002:T240 (frames st126, st154, st155): how an ijazah is named, «إجازة برواية …» by the riwaya it
// prints; by its subject from a server that does not answer the riwaya yet.
import type { CertificateItem } from '@ijazah/contracts';

import { useT } from '../../../i18n';
import { useSubjectName } from '../../../lib/subjects';

export function useIjazahName(): (item: Pick<CertificateItem, 'riwaya' | 'subject'>) => string {
  const t = useT();
  const subjectName = useSubjectName();
  return ({ riwaya, subject }) =>
    riwaya === undefined ? subjectName(subject) : t('common.format.ijazahIn', { riwaya });
}
