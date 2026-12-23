// T020 of specs/005-certification (FR-607; R-HONEST-6): the student's ijazahs. Each ijazah by
// its subject, with the granting teacher's name as it prints and the day it was issued in the
// student's zone. A ready one (signed off) opens its own page, «إجازتك»; one not yet
// signed off reads «قيد الإعداد» and a revoked one «مسحوبة», and neither opens. With none, the tab's
// empty state (`CredentialsEmpty`); a failed read again says so over the list it holds.
//
// R2 T210 (the owner's A1 (أ); SRS DEC-134; frames «إجازاتي», «إجازاتي فارغة», «إجازاتي: إجازة
// مسحوبة»): no longer a tab but a page pushed from «حسابي» (T257: a route of its own, no tab bar under it), so
// its header names it and goes back to «حسابي». The rows as the frame draws them; a revoked one's
// «مسحوبة» in red (DEC-130). With none, the empty state sits under the same header and leads to
// «اشتراكاتي».
//
// 002:T240 (diff A G14, B #75; frames st126, st155): each titled «إجازة برواية …» by the riwaya it
// prints, its teacher titled «الشيخ» / «المعلمة».
import type { CertificateItem } from '@ijazah/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';

import { Badge, EmptyState, List, ListRow, NavHeader, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { openPage } from '../../../../lib/navigate';
import { useOnline } from '../../../../lib/online';
import { useTeacherTitle } from '../../../../lib/party';
import { TabScreen } from '../../../shared/screen';
import { LoadError, NotLoaded, OfflineNotice } from '../../../shared/states';
import { certificateStateOf, useCertificates } from '../api';
import { useIjazahName } from '../ijazah-name';
import { CERTIFICATE_ROUTE, leaveToAccount } from '../navigation';

export function Certificates() {
  const t = useT();
  const online = useOnline();
  const me = useMe();
  const certificates = useCertificates();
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
      <TabScreen pull header={header}>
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
      <TabScreen pull header={header}>
        <EmptyState
          icon={{ name: 'award' }}
          title={t('student.credentials.empty.title')}
          text={t('student.credentials.empty.text')}
          action={{
            variant: 'secondary',
            label: t('student.credentials.empty.action'),
            onPress: () => router.dismissTo('/(student)/(tabs)/enrollments'),
          }}
        />
      </TabScreen>
    );
  }
  return (
    <TabScreen pull header={header}>
      <OfflineNotice onRetry={retry} />
      {certificates.isError && online ? (
        <LoadError error={certificates.error} onRetry={retry} />
      ) : null}
      <List>
        {items.map((item) => (
          <CertificateRow key={item.ijazahId} item={item} zone={zone} />
        ))}
      </List>
    </TabScreen>
  );
}

function CertificateRow({ item, zone }: { readonly item: CertificateItem; readonly zone: string }) {
  const t = useT();
  const format = useFormatters();
  const nameOf = useIjazahName();
  const titled = useTeacherTitle();
  const state = certificateStateOf(item);
  const label = (
    <View style={{ gap: tokens.space['1'] }}>
      <Text weight="medium">{nameOf(item)}</Text>
      <Text variant="callout" tone="muted">
        {t('student.credentials.teacherIssued', {
          teacher: titled(item.teacherName),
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
        onPress={() =>
          openPage({ pathname: CERTIFICATE_ROUTE, params: { ijazahId: item.ijazahId } })
        }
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
          <Badge label={t('student.credentials.preparing')} tone="neutral" pill={false} />
        )
      }
    />
  );
}
