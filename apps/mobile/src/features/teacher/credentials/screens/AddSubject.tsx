// T059 (FR-153, FR-PROFILE-11, ADR 0017 D2): an approved teacher adds an ijazah. «إرسال للمراجعة»
// sends it (`teacher.credentials.add`) and returns to the credentials page.
// 002:T209 (FR-153 as amended, SRS DEC-131; frame «إضافة إجازة»): by riwaya, not by subject. The
// riwaya is chosen in the picker sheet (`RiwayaPicker`, the seeded list); the PDF target appears only
// once a riwaya is chosen, so no ijazah goes without one, and is uploaded as it is picked; the send
// waits for both. The ijazah counts once the review approves it. The cap is the server's too: a send
// past it is refused (`CONFLICT` `ijazahs_cap`) and said here as any refusal.
import { router } from 'expo-router';
import { useState } from 'react';

import {
  ActionBar,
  Banner,
  Button,
  List,
  ListRow,
  NavHeader,
  Note,
} from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { PdfField, type UploadedPdf } from '../../../shared/documents';
import { StackScreen } from '../../../shared/screen';
import { useCredentialActions, useRiwayat } from '../api';
import { RiwayaPicker } from '../components/RiwayaPicker';
import { useRiwayaName } from '../ijazahs';

export function AddSubject() {
  const t = useT();
  const riwayat = useRiwayat();
  const actions = useCredentialActions();
  const nameOf = useRiwayaName();
  const [riwayaId, setRiwayaId] = useState<string | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const [file, setFile] = useState<UploadedPdf | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const chosen = riwayat.data?.riwayat.find(({ id }) => id === riwayaId);

  async function send(): Promise<void> {
    if (chosen === undefined || file === undefined) return;
    setSending(true);
    setFailure(null);
    try {
      await actions.add(chosen.id, file.documentId);
      router.back();
    } catch (caught: unknown) {
      setFailure(genericErrorKey(caught, 'common.state.actionError'));
    } finally {
      setSending(false);
    }
  }

  return (
    <StackScreen
      header={
        <NavHeader
          title={t('teacher.credentials.add.title')}
          back={{ kind: 'back', onPress: () => router.back() }}
        />
      }
      footer={
        <ActionBar>
          <Button
            label={t('teacher.credentials.add.submit')}
            layout="block"
            loading={sending}
            disabled={chosen === undefined || file === undefined || sending}
            onPress={() => void send()}
          />
        </ActionBar>
      }
    >
      <List>
        <ListRow
          label={t('teacher.credentials.add.riwaya')}
          value={
            chosen === undefined ? t('teacher.credentials.add.picker.placeholder') : nameOf(chosen)
          }
          onPress={() => setPicking(true)}
        />
      </List>
      {chosen === undefined ? null : (
        <PdfField
          kind="credential"
          file={file}
          label={t('teacher.credentials.add.yourIjazah')}
          hint={t('teacher.credentials.add.pdfOnly')}
          onChange={setFile}
        />
      )}
      <Note>{t('teacher.credentials.add.note')}</Note>
      {failure !== null ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      ) : null}
      <RiwayaPicker
        open={picking}
        riwayat={riwayat.data?.riwayat ?? []}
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
