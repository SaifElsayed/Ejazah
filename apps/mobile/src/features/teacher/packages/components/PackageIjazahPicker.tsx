// 003:T135 (FR-311 as amended; the owner's Q5 (a), F2): the ijazah an ijazah-track package names, one
// of the teacher's approved ijazahs, each said «إجازة برواية …» by the riwaya of the list, or the
// riwaya as typed on an older one the administration has not linked yet. A recitation package names
// none. Replaces `PackageSubjectPicker`: a package carries no subject.
import type {
  CredentialSummary,
  PackageIjazah,
  RiwayaSummary,
  SubjectSummary,
} from '@ijazah/contracts';

import { Button, Picker, Sheet, Text } from '../../../../design/primitives';
import { useLocale, useT } from '../../../../i18n';
import { useSubjectName } from '../../../../lib/subjects';
import { NotLoaded } from '../../../shared/states';
import { useCredentials } from '../../credentials';

export type IjazahNamed = {
  readonly subject: SubjectSummary;
  readonly listedRiwaya?: RiwayaSummary | undefined;
  readonly riwaya?: string | undefined;
};

/** The teacher's approved ijazahs, in the list's order. */
export function approvedIjazahs(credentials: readonly CredentialSummary[]): CredentialSummary[] {
  return credentials.filter(({ status }) => status === 'approved');
}

/** How an ijazah is said: by its riwaya of the list, its riwaya as typed, or its subject. */
export function useIjazahLabel(): (ijazah: IjazahNamed) => string {
  const t = useT();
  const locale = useLocale();
  const nameOf = useSubjectName();
  return ({ listedRiwaya, riwaya, subject }) => {
    if (listedRiwaya !== undefined) {
      return t('common.format.ijazahIn', {
        riwaya: locale === 'ar' ? listedRiwaya.nameAr : listedRiwaya.nameEn,
      });
    }
    if (riwaya !== undefined) return t('common.format.ijazahIn', { riwaya });
    return t('teacher.credentials.credential.title', { subject: nameOf(subject) });
  };
}

/** The ijazah a package of the list names, by the riwaya it answers or the credential's own. */
export function usePackageIjazahLine(
  item: { readonly subject: SubjectSummary; readonly ijazah?: PackageIjazah } | undefined,
): string | undefined {
  const labelOf = useIjazahLabel();
  const credentials = useCredentials();
  const ijazah = item?.ijazah;
  if (item === undefined || ijazah === undefined) return undefined;
  if (ijazah.riwaya !== undefined) {
    return labelOf({ subject: item.subject, listedRiwaya: ijazah.riwaya });
  }
  const held = credentials.data?.find(({ credentialId }) => credentialId === ijazah.credentialId);
  return held === undefined ? undefined : labelOf(held);
}

export function PackageIjazahPicker({
  open,
  value,
  onChange,
  onClose,
}: {
  readonly open: boolean;
  readonly value?: string;
  readonly onChange: (credentialId: string) => void;
  readonly onClose: () => void;
}) {
  const t = useT();
  const labelOf = useIjazahLabel();
  const credentials = useCredentials();
  const ijazahs = credentials.data === undefined ? [] : approvedIjazahs(credentials.data);
  return (
    <Sheet open={open} onClose={onClose} title={t('teacher.packages.editor.ijazahPicker.title')}>
      {credentials.data === undefined ? (
        <NotLoaded
          failed={credentials.isError}
          error={credentials.error}
          onRetry={() => void credentials.refetch()}
        />
      ) : ijazahs.length === 0 ? (
        <Text tone="muted">{t('teacher.packages.editor.ijazahPicker.none')}</Text>
      ) : (
        <Picker
          options={ijazahs.map((ijazah) => ({
            value: ijazah.credentialId,
            label: labelOf(ijazah),
          }))}
          {...(value === undefined ? {} : { value })}
          onChange={onChange}
        />
      )}
      <Button label={t('common.action.done')} layout="block" onPress={onClose} />
    </Sheet>
  );
}
