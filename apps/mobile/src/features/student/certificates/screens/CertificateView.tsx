// 002:T240 (diff B #74; frame st154 «عرض الإجازة»): «إجازتك», one issued ijazah's own page, opened from
// «إجازاتي» and from the enrollment: the certificate's pages as pictures, each opening larger, its
// number, and «تنزيل ملف الإجازة», the PDF through its signed link in the browser. A certificate
// with no picture (rendered before they were kept) shows the number and the download. One revoked or
// not signed off yet says so and shows neither: the server mints it no link (R-HONEST-6).
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import {
  ActionBar,
  Banner,
  Button,
  List,
  ListRow,
  NavHeader,
  Text,
} from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { errorCodeOf } from '../../../../lib/client';
import { StackScreen } from '../../../shared/screen';
import { LoadError, NotLoaded, OfflineNotice } from '../../../shared/states';
import {
  certificateLinkRefusal,
  certificateStateOf,
  useCertificatePages,
  useCertificates,
  useOpenCertificate,
} from '../api';
import { CertificatePages, CertificatePagesLoading } from '../components/CertificatePages';
import { useIjazahName } from '../ijazah-name';

/** The number as the certificate prints it, in groups of four. */
const grouped = (number: string): string => number.match(/.{1,4}/g)?.join('-') ?? number;

export function CertificateView() {
  const t = useT();
  const nameOf = useIjazahName();
  const params = useLocalSearchParams<{ ijazahId: string }>();
  const ijazahId = typeof params.ijazahId === 'string' ? params.ijazahId : '';
  const certificates = useCertificates();
  const item = certificates.data?.items.find((one) => one.ijazahId === ijazahId);
  const state = item === undefined ? undefined : certificateStateOf(item);
  const pages = useCertificatePages(ijazahId, state === 'ready');
  const opener = useOpenCertificate();
  const [broken, setBroken] = useState(false);
  const retry = () => void certificates.refetch();
  const header = (
    <NavHeader
      title={t('student.certificate.view.title')}
      back={{ kind: 'back', onPress: () => router.back() }}
    />
  );
  if (item === undefined) {
    return (
      <StackScreen header={header}>
        <NotLoaded
          failed={certificates.isError || (certificates.isSuccess && !certificates.isFetching)}
          error={certificates.error}
          onRetry={retry}
        />
      </StackScreen>
    );
  }
  if (state !== 'ready') {
    return (
      <StackScreen header={header}>
        {state === 'revoked' ? (
          <Banner icon={{ name: 'triangle-alert' }} tone="danger">
            {t('student.certificate.revoked.title')}
          </Banner>
        ) : (
          <Text tone="muted">{t('student.ijazahRequest.preparing')}</Text>
        )}
      </StackScreen>
    );
  }
  const refused = errorCodeOf(pages.error) === 'CONFLICT';
  const failure = opener.failure ?? (refused ? certificateLinkRefusal(pages.error) : null);
  return (
    <StackScreen
      header={header}
      footer={
        <ActionBar>
          <Button
            label={t('student.certificate.view.download')}
            icon={{ name: 'download' }}
            variant="secondary"
            layout="block"
            loading={opener.busy}
            onPress={() => void opener.open(ijazahId)}
          />
        </ActionBar>
      }
    >
      <OfflineNotice onRetry={retry} />
      {failure === null ? null : (
        <Banner icon={{ name: 'triangle-alert' }} tone="warning">
          {t(failure.key, failure.values)}
        </Banner>
      )}
      {pages.isError && !refused ? (
        <LoadError error={pages.error} onRetry={() => void pages.refetch()} />
      ) : null}
      {pages.isPending ? <CertificatePagesLoading /> : null}
      {pages.data === undefined || pages.data.length === 0 || broken ? null : (
        <CertificatePages pages={pages.data} name={nameOf(item)} onBroken={() => setBroken(true)} />
      )}
      {item.certificateNumber === undefined ? null : (
        <List>
          <ListRow
            label={t('student.certificate.view.number')}
            value={<Text ltr>{grouped(item.certificateNumber)}</Text>}
          />
        </List>
      )}
    </StackScreen>
  );
}
