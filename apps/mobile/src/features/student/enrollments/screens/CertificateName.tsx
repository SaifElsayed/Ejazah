// 002:T240 (diff A G15; frame st128 «اسمك على الإجازة»): the student's name as the ijazah prints it, on
// its own page «إجازتك», opened from the enrollment's «أدخل اسمك»; it was a sheet (005:T020). The card
// that says what is asked, the field, and «حفظ الاسم» fixed at the foot. The name is shown as it will
// print, beside the reminder that it is written once (005:FR-602; ADR 0019 D1), which the frame does
// not draw. Saved, it goes back, where the request reads pending; a refusal is said in place.
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import {
  ActionBar,
  Banner,
  Button,
  Card,
  Field,
  IconTile,
  Input,
  NavHeader,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import type { ErrorMessage } from '../../../../lib/error-message';
import { StackScreen } from '../../../shared/screen';
import { certificateNameRefusal, useSetCertificateName } from '../ijazah-request';

export function CertificateName() {
  const t = useT();
  const names = useSetCertificateName();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const shown = name.trim();

  async function save(): Promise<void> {
    setBusy(true);
    setFailure(null);
    try {
      if (await names.set(name)) router.back();
    } catch (caught: unknown) {
      setFailure(certificateNameRefusal(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <StackScreen
      header={
        <NavHeader
          title={t('student.certificate.view.title')}
          back={{ kind: 'back', onPress: () => router.back() }}
        />
      }
      footer={
        <ActionBar>
          <Button
            label={t('student.certificateName.save')}
            layout="block"
            loading={busy}
            disabled={busy || shown === ''}
            onPress={() => void save()}
          />
        </ActionBar>
      }
    >
      <Card>
        <IconTile icon={{ name: 'award', size: 'sm' }} size="sm" tone="accent" />
        <Text variant="title-3">{t('student.ijazahRequest.awaitingName')}</Text>
        <Text tone="muted">{t('student.ijazahRequest.awaitingNameText')}</Text>
      </Card>
      <Field label={t('student.certificateName.fullName')} hint={t('student.certificateName.hint')}>
        <Input value={name} onChangeText={setName} disabled={busy} />
      </Field>
      {shown === '' ? null : (
        <View style={{ gap: tokens.space['1'] }}>
          <Text variant="callout" tone="muted">
            {t('student.certificateName.preview')}
          </Text>
          <Text variant="title-3">{shown}</Text>
          <Text variant="caption" tone="muted">
            {t('student.certificateName.once')}
          </Text>
        </View>
      )}
      {failure === null ? null : (
        <Banner icon={{ name: 'triangle-alert' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </StackScreen>
  );
}
