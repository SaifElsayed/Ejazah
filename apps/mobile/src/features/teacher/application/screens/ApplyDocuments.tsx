// T058 (FR-VERIFY-1, FR-VERIFY-11, NFR-SEC-9): the second step, the identity document's one PDF,
// uploaded as it is picked. «التالي» waits for it.
// 002:T209 (FR-VERIFY-1 as amended, SRS DEC-131; frame «طلب الانضمام: الوثائق»): one upload, «وثيقة
// هويتك», with the note of what it holds and no choice of its type. With مسار الإجازة «التالي: الإجازة»
// opens the ijazah step; with مسار الحفظ alone that step is skipped and «إرسال الطلب» sends the
// application from here, with no ijazah.
// 002:T243 (te5): no title of its own; the document is an upload row (`IdentityRow`).
import { ActionBar, Banner, Button } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { openPage } from '../../../../lib/navigate';
import { StackScreen } from '../../../shared/screen';
import { IdentityRow } from '../components/PdfRow';
import { StepsHeader } from '../components/StepsHeader';
import { asksIjazahs, updateApplication, useApplicationDraft } from '../draft';
import { useSendApplication } from '../send';

export function ApplyDocuments() {
  const t = useT();
  const draft = useApplicationDraft();
  const application = useSendApplication();
  const last = !asksIjazahs(draft);
  return (
    <StackScreen
      header={<StepsHeader current={1} />}
      footer={
        <ActionBar>
          {last ? (
            <Button
              label={t('teacher.application.ijazahs.submit')}
              layout="block"
              loading={application.sending}
              disabled={draft.identity === undefined || application.sending}
              onPress={() => void application.send()}
            />
          ) : (
            <Button
              label={t('teacher.application.documents.next')}
              layout="block"
              disabled={draft.identity === undefined}
              onPress={() => openPage('/(teacher)/application/ijazahs')}
            />
          )}
        </ActionBar>
      }
    >
      <IdentityRow
        heading
        file={draft.identity}
        onChange={(identity) => updateApplication({ identity })}
      />
      {application.failure !== null ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(application.failure.key, application.failure.values)}
        </Banner>
      ) : null}
    </StackScreen>
  );
}
