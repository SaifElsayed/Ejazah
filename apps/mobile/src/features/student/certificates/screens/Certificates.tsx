// T020 of specs/005-certification (FR-607; R-HONEST-6): the student's ijazahs tab. Each ijazah by
// its subject, with the granting teacher's name as it prints and the day it was issued in the
// student's zone. A ready one (signed off) opens through its signed link in the browser; one not yet
// signed off reads «قيد الإعداد» and a revoked one «مسحوبة», and neither opens. With none, the tab's
// empty state (`CredentialsEmpty`); a failed read again says so over the list it holds.
//
// R2 T210 (the owner's A1 (أ); SRS DEC-134; frames «إجازاتي», «إجازاتي فارغة», «إجازاتي: إجازة
// مسحوبة»): no longer a tab but a page pushed from «حسابي» (its route stays under `(tabs)`), so
// its header names it and goes back to «حسابي». The rows as the frame draws them; a revoked one's
// «مسحوبة» in red (DEC-130). With none, the empty state sits under the same header and leads to
// «اشتراكاتي». The frame's titles name the riwaya, which `certificates.list` does not serve: the
// subject stays the title.
import type { CertificateItem } from '@ijazah/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';

import {
  Badge,
  Banner,
  EmptyState,
  List,
  ListRow,
  NavHeader,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { useOnline } from '../../../../lib/online';
import { useSubjectName } from '../../../../lib/subjects';
import { TabScreen } from '../../../shared/screen';
import { LoadError, NotLoaded, OfflineNotice } from '../../../shared/states';
import { certificateStateOf, useCertificates, useOpenCertificate } from '../api';
import { leaveToAccount } from '../navigation';

export function Certificates() {
  const t = useT();
  const online = useOnline();
  const me = useMe();
  const certificates = useCertificates();
  const opener = useOpenCertificate();
  const zone = me.data?.timezone;
  const retry = () => {
    void certificates.refetch();
    if (me.isError) void me.refetch();
  };
  const header = (
    <NavHeader
      title={t('student.credentials.title')}
      back={{ kind: 'back', onPress: leaveToAccount }}
    />
  );
  if (certificates.data === undefined || zone === undefined) {
    return (
      <TabScreen header={header}>
        <NotLoaded
          failed={certificates.isError || me.isError}
          error={certificates.error ?? me.error}
          onRetry={retry}
        />
      </TabScreen>
    );
  }
  const { items } = certificates.data;
  if (items.length === 0) {
    return (
      <TabScreen header={header}>
        <EmptyState
          icon={{ name: 'award' }}
          title={t('student.credentials.empty.title')}
          text={t('student.credentials.empty.text')}
          action={{
            label: t('student.credentials.empty.action'),
            onPress: () => router.navigate('/(student)/(tabs)/enrollments'),
          }}
        />
      </TabScreen>
    );
  }
  return (
    <TabScreen header={header}>
      <OfflineNotice onRetry={retry} />
      {certificates.isError && online ? (
        <LoadError error={certificates.error} onRetry={retry} />
      ) : null}
      {opener.failure === null ? null : (
        <Banner icon={{ name: 'triangle-alert' }} tone="warning">
          {t(opener.failure.key, opener.failure.values)}
        </Banner>
      )}
      <List>
        {items.map((item) => (
          <CertificateRow
            key={item.ijazahId}
            item={item}
            zone={zone}
            onOpen={opener.busy ? undefined : () => void opener.open(item.ijazahId)}
          />
        ))}
      </List>
    </TabScreen>
  );
}

function CertificateRow({
  item,
  zone,
  onOpen,
}: {
  readonly item: CertificateItem;
  readonly zone: string;
  readonly onOpen: (() => void) | undefined;
}) {
  const t = useT();
  const format = useFormatters();
  const subjectName = useSubjectName();
  const state = certificateStateOf(item);
  const label = (
    <View style={{ gap: tokens.space['1'] }}>
      <Text weight="medium">{subjectName(item.subject)}</Text>
      <Text variant="callout" tone="muted">
        {t('student.credentials.teacherIssued', {
          teacher: item.teacherName,
          date: format.date(item.issuedAt, zone),
        })}
      </Text>
    </View>
  );
  if (state === 'ready') {
    return (
      <ListRow
        label={label}
        value={t('student.credentials.view')}
        onPress={onOpen ?? (() => undefined)}
      />
    );
  }
  return (
    <ListRow
      label={label}
      trailing={
        state === 'revoked' ? (
          <Badge label={t('status.ijazah.revoked')} tone="danger" />
        ) : (
          <Badge label={t('student.credentials.preparing')} tone="neutral" />
        )
      }
    />
  );
}
