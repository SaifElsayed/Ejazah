// 003:T142 (SRS DEC-134; the notes item 58; the owner's C2 (ب), 2026-12-13): «قادم لك», its own
// page, pushed from «مستحقاتي»'s «عرض الكل»: every part held and due, the nearest expected date
// first, each beside its date (`ComingRows`). The same `teacher.dues.get` answer «مستحقاتي» read;
// back returns there.
import { router } from 'expo-router';

import { NavHeader, Skeleton } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { useTeacherDues } from '../api';
import { ComingRows, comingOf } from '../components/DueRows';

export function ComingDues() {
  const t = useT();
  const me = useMe();
  const read = useTeacherDues();
  const dues = read.data;
  return (
    <StackScreen
      header={
        <NavHeader
          title={t('money.dues.coming.title')}
          back={{ kind: 'back', onPress: () => router.back() }}
        />
      }
    >
      {dues === undefined ? (
        <NotLoaded
          failed={read.isError}
          error={read.error}
          onRetry={() => void read.refetch()}
          loading={<Skeleton shape="block" />}
        />
      ) : (
        <>
          <OfflineNotice onRetry={() => void read.refetch()} />
          <ComingRows releases={comingOf(dues.releases)} zone={me.data?.timezone ?? 'UTC'} />
        </>
      )}
    </StackScreen>
  );
}
