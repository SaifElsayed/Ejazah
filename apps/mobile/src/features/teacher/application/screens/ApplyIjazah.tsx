// T058 (FR-VERIFY-1, FR-VERIFY-2, FR-150, ADR 0017 D1): the third step, the ijazahs, each PDF
// uploaded as it is picked; «إرسال الطلب» sends the application (`useSendApplication`).
// 002:T209 (FR-150, FR-153 as amended, SRS DEC-131; frames «طلب الانضمام: الإجازة» and «طلب
// الانضمام: 10 إجازات (لا إضافة بعدها)»): reached with مسار الإجازة only. Each ijazah is a riwaya of
// the seeded list (`RiwayaPicker`) and one PDF, the target for the PDF drawn only once a riwaya is
// chosen; several may be added, two in the same riwaya too, and the add is hidden once they reach
// `teacher_ijazahs_max` (the server refuses past it). «إرسال الطلب» waits for at least one.
// 002:T243 (te6): the lede with no title; the ijazahs as upload rows, «PDF · {الحجم}» with «حذف».
import { useState } from 'react';

import {
  ActionBar,
  Banner,
  Button,
  List,
  ListRow,
  Note,
  Section,
  Skeleton,
  Text,
  UploadRow,
} from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import { useRiwayat } from '../../credentials/api';
import { RiwayaPicker } from '../../credentials/components/RiwayaPicker';
import { canAddIjazah, useRiwayaName } from '../../credentials/ijazahs';
import { PdfRow, useFileLine } from '../components/PdfRow';
import { StepsHeader } from '../components/StepsHeader';
import { getApplication, ijazahsComplete, updateApplication, useApplicationDraft } from '../draft';
import { useSendApplication } from '../send';

export function ApplyIjazah() {
  const t = useT();
  const draft = useApplicationDraft();
  const riwayat = useRiwayat();
  const nameOf = useRiwayaName();
  const fileLine = useFileLine();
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
      <Text tone="muted">{t('teacher.application.ijazahs.lede')}</Text>
      {draft.ijazahs.length === 0 ? null : (
        <List>
          {draft.ijazahs.map((ijazah, index) => (
            <UploadRow
              key={ijazah.file.documentId}
              title={t('teacher.application.ijazahs.item', {
                riwaya: riwayaName(ijazah.riwayaId),
              })}
              hint={t('common.file.pdfOnly')}
              file={fileLine(t('common.file.pdf'), ijazah.file.sizeBytes)}
              onUpload={() => undefined}
              onRemove={() =>
                updateApplication({
                  ijazahs: getApplication().ijazahs.filter((_held, at) => at !== index),
                })
              }
            />
          ))}
        </List>
      )}
      {riwayat.data === undefined ? (
        <NotLoaded
          failed={riwayat.isError}
          error={riwayat.error}
          onRetry={() => void riwayat.refetch()}
          loading={<Skeleton shape="block" />}
        />
      ) : canAddIjazah(draft.ijazahs.length, riwayat.data.ijazahsMax) ? (
        <Section
          title={t(
            draft.ijazahs.length === 0
              ? 'teacher.application.ijazahs.add'
              : 'teacher.application.ijazahs.addAnother',
          )}
        >
          <List>
            <ListRow
              label={t('teacher.application.ijazahs.riwaya')}
              value={
                chosen === undefined
                  ? t('teacher.credentials.add.picker.placeholder')
                  : nameOf(chosen)
              }
              onPress={() => setPicking(true)}
            />
          </List>
          {chosen === undefined ? null : (
            <PdfRow
              key={chosen.id}
              kind="credential"
              file={undefined}
              title={t('teacher.application.ijazahs.uploadIn')}
              hint={t('common.file.pdfOnly')}
              onChange={(file) => {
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
      {both ? <Note>{t('teacher.application.ijazahs.oneForBoth')}</Note> : null}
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
