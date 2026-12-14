// 002:T209 (FR-153 as amended, SRS DEC-131; replaces T059's SubjectPicker): the riwaya of an
// ijazah, chosen in a sheet from the seeded list (`teacher.credentials.riwayat`), in its order and
// searchable, each with its reading. Every riwaya stays open: a second ijazah in a riwaya already
// held is taken (the owner's F2, 2026-12-13). Used by «إضافة إجازة» and the application's ijazah
// step.
import type { RiwayaListItem } from '@ijazah/contracts';

import { Picker, Sheet } from '../../../../design/primitives';
import { useLocale, useT } from '../../../../i18n';
import { useRiwayaName } from '../ijazahs';

export function RiwayaPicker({
  open,
  riwayat,
  value,
  onChange,
  onClose,
}: {
  readonly open: boolean;
  readonly riwayat: readonly RiwayaListItem[];
  readonly value?: string;
  readonly onChange: (riwayaId: string) => void;
  readonly onClose: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const nameOf = useRiwayaName();
  return (
    <Sheet open={open} onClose={onClose} title={t('teacher.credentials.add.picker.title')}>
      <Picker
        options={riwayat.map((riwaya) => ({
          value: riwaya.id,
          label: nameOf(riwaya),
          hint: locale === 'ar' ? riwaya.readingAr : riwaya.readingEn,
        }))}
        {...(value === undefined ? {} : { value })}
        onChange={onChange}
        searchPlaceholder={t('teacher.credentials.add.picker.search')}
      />
    </Sheet>
  );
}
