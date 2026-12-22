// T058 (FR-152, FR-VERIFY-4, FR-VERIFY-6): the reviewer asked for another document. The note with
// its date, then what may be replaced: a new PDF for each ijazah waiting on one (all of them before
// the resubmission), and the identity document, if the note asks for it. «إعادة إرسال الطلب» sends
// what was replaced (`teacher.application.resubmit`), which returns the application to the queue,
// and opens its status. T098: «حذف الحساب» at the foot, as on the status. T162: the application
// keeps its first note (T155), so each asked ijazah's own reason sits under its field.
// R3 integration, the owner's «Approve all six» item 5 (002:T209, FR-153 as amended): an asked ijazah
// is named by its riwaya, «رفع إجازة برواية …» (the listed one, else the transcribed one of an old
// row); the subject only on an old row with neither.
// 002:T243 (diff D #10; frame te12): the title, «ملاحظة المشرف» over the note, and «ارفع المطلوب» over an
// upload row for each ijazah, named alone («إجازة برواية …»), its «رفع» at the row's end.
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import {
  ActionBar,
  Banner,
  BarHeader,
  Button,
  Card,
  Section,
  Skeleton,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import type { UploadedPdf } from '../../../shared/documents';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import { useCredentials } from '../../credentials/api';
import { useIjazahName } from '../../credentials/ijazahs';
import { useApplicationActions, useApplicationStatus } from '../api';
import { IdentityRow, PdfRow } from '../components/PdfRow';
import { DeleteAccountAction, ReviewerNote, useApplicationDate } from './ApplicationStatus';

export function ApplicationMoreInfo() {
  const t = useT();
  const application = useApplicationStatus();
  const credentials = useCredentials();
  const nameOf = useIjazahName();
  const dated = useApplicationDate();
  const actions = useApplicationActions();
  const [identity, setIdentity] = useState<UploadedPdf | undefined>(undefined);
  const [replaced, setReplaced] = useState<Readonly<Record<string, UploadedPdf>>>({});
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);

  const uploadLabel = ({ name, byRiwaya }: { name: string; byRiwaya: boolean }) =>
    byRiwaya
      ? t('teacher.application.moreInfo.uploadIjazah', { riwaya: name })
      : t('teacher.application.ijazahs.upload', { subject: name });
  const asked = (credentials.data ?? []).filter(({ status }) => status === 'needs_document');
  const ready =
    asked.length > 0
      ? asked.every(({ credentialId }) => replaced[credentialId] !== undefined)
      : identity !== undefined;

  async function resubmit(): Promise<void> {
    setSending(true);
    setFailure(null);
    try {
      const credentialReplacements = asked.flatMap(({ credentialId }) => {
        const file = replaced[credentialId];
        return file === undefined ? [] : [{ credentialId, documentId: file.documentId }];
      });
      await actions.resubmit({
        ...(identity === undefined ? {} : { identityDocumentId: identity.documentId }),
        ...(credentialReplacements.length === 0 ? {} : { credentials: credentialReplacements }),
      });
      router.replace('/(teacher)/application/status');
    } catch (caught: unknown) {
      setFailure(genericErrorKey(caught, 'common.state.actionError'));
    } finally {
      setSending(false);
    }
  }

  const answer = application.data;
  return (
    <StackScreen
      header={
        <BarHeader
          title={t('teacher.application.moreInfo.title')}
          back={{
            kind: 'back',
            // The guard lands an applicant waiting on a document here directly, with no history
            // (review of B11b, round 1, finding 1).
            onPress: () =>
              router.canGoBack() ? router.back() : router.replace('/(teacher)/application/status'),
          }}
        />
      }
      footer={
        <ActionBar>
          <Button
            label={t('teacher.application.moreInfo.resubmit')}
            layout="block"
            loading={sending}
            disabled={!ready || sending}
            onPress={() => void resubmit()}
          />
        </ActionBar>
      }
    >
      {answer === undefined || credentials.data === undefined ? (
        <NotLoaded
          failed={application.isError || credentials.isError}
          error={application.error ?? credentials.error}
          onRetry={() => {
            void application.refetch();
            void credentials.refetch();
          }}
          loading={<Skeleton shape="block" />}
        />
      ) : (
        <View style={{ gap: tokens.space['5'] }}>
          <Text variant="title-3">{t('teacher.application.moreInfo.heading')}</Text>
          <ReviewerNote note={answer.note} decidedOn={dated(answer.decidedAt)} />
          <Section title={t('teacher.application.moreInfo.uploadTitle')}>
            <View style={{ gap: tokens.space['3'] }}>
              {asked.map((credential) => (
                <View key={credential.credentialId} style={{ gap: tokens.space['2'] }}>
                  <PdfRow
                    kind="credential"
                    file={replaced[credential.credentialId]}
                    title={uploadLabel(nameOf(credential))}
                    hint={t('common.file.pdfOnly')}
                    onChange={(file) =>
                      setReplaced((current) => ({ ...current, [credential.credentialId]: file }))
                    }
                  />
                  {credential.note === undefined ? null : <Text>{credential.note}</Text>}
                </View>
              ))}
              {/* PR #174 r1 C2 (002:T209): the one upload «وثيقة هويتك» with its note, as applying. */}
              <IdentityRow file={identity} onChange={setIdentity} />
            </View>
          </Section>
          {failure !== null ? (
            <Banner icon={{ name: 'alert-circle' }} tone="danger">
              {t(failure.key, failure.values)}
            </Banner>
          ) : null}
          <DeleteAccountAction />
        </View>
      )}
    </StackScreen>
  );
}
