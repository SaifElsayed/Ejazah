// T059 (FR-153, FR-ADMIN-19, ADR 0017 D2): a credential the reviewer asked another PDF for.
// 002:T240 (diff E #43; frame te89): «طلب المشرف ملفًا آخر» over the ijazah's name, the reviewer's note,
// then «ارفع المطلوب»: the PDF is uploaded as it is picked, and «إرسال للمراجعة» sends it
// (`teacher.credentials.replaceDocument`), after which the credential waits for review again.
// R3 integration, the owner's «Approve all six» item 5 (002:T209, FR-153 as amended): the ijazah is
// named by its riwaya, «إجازة برواية …» (the listed one, else the transcribed one of an old row); the
// subject only on an old row with neither.
import type { CredentialSummary } from '@ijazah/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import {
  Banner,
  Button,
  Card,
  NavHeader,
  Section,
  StickyFooter,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import type { UploadedPdf } from '../../../shared/documents';
import { StackScreen } from '../../../shared/screen';
import { PdfRow } from '../../application/components/PdfRow';
import { useCredentialActions } from '../api';
import { useIjazahName } from '../ijazahs';

export function CredentialNeedsDocument({
  credential,
}: {
  readonly credential: CredentialSummary;
}) {
  const t = useT();
  const actions = useCredentialActions();
  const { name, byRiwaya } = useIjazahName()(credential);
  const [file, setFile] = useState<UploadedPdf | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const title = byRiwaya
    ? t('common.format.ijazahIn', { riwaya: name })
    : t('teacher.credentials.credential.title', { subject: name });

  async function send({ documentId }: UploadedPdf): Promise<void> {
    setSending(true);
    setFailure(null);
    try {
      await actions.replaceDocument(credential.credentialId, documentId);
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
          title={t('teacher.credentials.title')}
          back={{ kind: 'back', onPress: () => router.back() }}
        />
      }
      footer={
        <StickyFooter>
          <Button
            label={t('teacher.credentials.add.submit')}
            layout="block"
            loading={sending}
            disabled={sending || file === undefined}
            onPress={() => {
              if (file !== undefined) void send(file);
            }}
          />
        </StickyFooter>
      }
    >
      <View style={{ gap: tokens.space['2'] }}>
        <Text variant="title-3">{t('teacher.credentials.credential.heading')}</Text>
        <Text tone="muted">{title}</Text>
      </View>
      {credential.note === undefined ? null : (
        <Section title={t('teacher.credentials.credential.note')}>
          <Card>
            <Text variant="callout">{credential.note}</Text>
          </Card>
        </Section>
      )}
      <Section title={t('teacher.credentials.credential.uploadTitle')}>
        <PdfRow
          kind="credential"
          file={file}
          title={title}
          hint={t('teacher.credentials.add.pdfOnly')}
          onChange={setFile}
        />
      </Section>
      <Text variant="caption" tone="muted">
        {t('teacher.credentials.credential.backToReview')}
      </Text>
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </StackScreen>
  );
}
