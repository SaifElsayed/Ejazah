// 002:T266 (PR #185 r1 M21; P66): «مطلوب منك», its own page, pushed from the home's «عرض الكل (n)»: every
// row in the home's order, from the same `enrollments.home` answer; back returns to the home.
import { router } from 'expo-router';

import { EmptyState, NavHeader } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { useStudentHome } from '../api';
import { requiredItems, RequiredRows } from '../components/RequiredSection';

export function RequiredAll() {
  const t = useT();
  const me = useMe();
  const read = useStudentHome();
  const home = read.data;
  const retry = () => {
    void read.refetch();
    if (me.isError) void me.refetch();
  };
  const items =
    home === undefined
      ? []
      : requiredItems({
          rows: home.required,
          claim: home.assessmentClaimWaiting,
          name: home.certificateNameWanted,
        });
  return (
    <StackScreen
      pull
      header={
        <NavHeader
          title={t('student.home.required.title')}
          back={{ kind: 'back', onPress: () => router.back() }}
        />
      }
    >
      {home === undefined || me.data === undefined ? (
        <NotLoaded
          failed={read.isError || me.isError}
          error={read.error ?? me.error}
          onRetry={retry}
        />
      ) : (
        <>
          <OfflineNotice onRetry={retry} />
          {items.length === 0 ? (
            // T269: the last one was done from here.
            <EmptyState icon={{ name: 'check' }} title={t('student.home.required.none')} />
          ) : (
            <RequiredRows rows={items} gender={me.data.gender} zone={me.data.timezone} />
          )}
        </>
      )}
    </StackScreen>
  );
}
