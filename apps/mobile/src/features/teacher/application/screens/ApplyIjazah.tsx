// T058 (FR-VERIFY-1, FR-VERIFY-2, FR-150, ADR 0017 D1): the third step, the ijazahs, each PDF
// uploaded as it is picked; «إرسال الطلب» sends the application (`useSendApplication`).
// 002:T209 (FR-150, FR-153 as amended, SRS DEC-131; frames «طلب الانضمام: الإجازة» and «طلب
// الانضمام: 10 إجازات (لا إضافة بعدها)»): reached with مسار الإجازة only. Each ijazah is a riwaya of
// the seeded list (`RiwayaPicker`) and one PDF, the target for the PDF drawn only once a riwaya is
// chosen; several may be added, two in the same riwaya too, and the add is hidden once they reach
// `teacher_ijazahs_max` (the server refuses past it). «إرسال الطلب» waits for at least one.
import { useState } from 'react';

import {
  ActionBar,
  Banner,
  Button,
  FileRow,
  PageIntro,
  Section,
  Select,
  Skeleton,
  Text,
} from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { PdfField, useFileSize } from '../../../shared/documents';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import { useRiwayat } from '../../credentials/api';
import { RiwayaPicker } from '../../credentials/components/RiwayaPicker';
import { canAddIjazah, useRiwayaName } from '../../credentials/ijazahs';
import { StepsHeader } from '../components/StepsHeader';
import { getApplication, ijazahsComplete, updateApplication, useApplicationDraft } from '../draft';
import { useSendApplication } from '../send';

export function ApplyIjazah() {
  const t = useT();
  const draft = useApplicationDraft();
  const riwayat = useRiwayat();
  const nameOf = useRiwayaName();
  const size = useFileSize();
  const application = useSendApplication();
  const [riwayaId, setRiwayaId] = useState<string | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const list = riwayat.data?.riwayat ?? [];
  const riwayaName = (id: string): string => {
    const riwaya = list.find((each) => each.id === id);
    return riwaya === undefined ? '' : nameOf(riwaya);
  };
  const chosen = list.find(({ id }) => id === riwayaId);
  const both = draft.tracks.length > 1;

  return (
    <StackScreen
      header={<StepsHeader current={2} />}
      footer={
        <ActionBar>
          <Button
            label={t('teacher.application.ijazahs.submit')}
            layout="block"
            loading={application.sending}
            disabled={
              !ijazahsComplete(draft) || draft.identity === undefined || application.sending
            }
            onPress={() => void application.send()}
          />
        </ActionBar>
      }
    >
      <PageIntro
        title={t('teacher.application.ijazahs.title')}
        lede={t('teacher.application.ijazahs.lede')}
      />
      {draft.ijazahs.map((ijazah, index) => (
        <FileRow
          key={ijazah.file.documentId}
          name={t('teacher.application.ijazahs.item', { riwaya: riwayaName(ijazah.riwayaId) })}
          meta={size(ijazah.file.sizeBytes)}
          action={{
            icon: { name: 'x' },
            accessibilityLabel: t('common.a11y.deleteFile'),
            onPress: () =>
              updateApplication({
                ijazahs: getApplication().ijazahs.filter((_held, at) => at !== index),
              }),
          }}
        />
      ))}
      {riwayat.data === undefined ? (
        <NotLoaded
          failed={riwayat.isError}
          error={riwayat.error}
          onRetry={() => void riwayat.refetch()}
          loading={<Skeleton shape="block" />}
        />
      ) : canAddIjazah(draft.ijazahs.length, riwayat.data.ijazahsMax) ? (
        <Section title={t('teacher.application.ijazahs.add')}>
          <Select
            label={t('teacher.application.ijazahs.riwaya')}
            placeholder={t('teacher.credentials.add.picker.placeholder')}
            {...(chosen === undefined ? {} : { value: nameOf(chosen) })}
            onPress={() => setPicking(true)}
          />
          {chosen === undefined ? null : (
            <PdfField
              key={chosen.id}
              kind="credential"
              file={undefined}
              label={t('teacher.application.ijazahs.uploadIn')}
              hint={t('common.file.pdfOnly')}
              onChange={(file) => {
                if (file === undefined) return;
                // Read now, not at render: another upload may have landed meanwhile.
                updateApplication({
                  ijazahs: [...getApplication().ijazahs, { riwayaId: chosen.id, file }],
                });
                setRiwayaId(undefined);
              }}
            />
          )}
        </Section>
      ) : null}
      {both ? (
        <Text variant="caption" tone="muted">
          {t('teacher.application.ijazahs.oneForBoth')}
        </Text>
      ) : null}
      {application.failure !== null ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(application.failure.key, application.failure.values)}
        </Banner>
      ) : null}
      <RiwayaPicker
        open={picking}
        riwayat={list}
        {...(riwayaId === undefined ? {} : { value: riwayaId })}
        onChange={(id) => {
          setRiwayaId(id);
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
    </StackScreen>
  );
}
