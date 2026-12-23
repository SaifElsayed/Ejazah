// 002:T266 (PR #185 r1 M21; P66): «مطلوب منك», its own page, pushed from «اليوم»'s «عرض الكل (n)»: every
// row in the day's order, from the same `teacher.today` answer; back returns to the day.
import { router } from 'expo-router';

import { EmptyState, NavHeader } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { useTeacherToday } from '../api';
import { requiredItems, RequiredRows } from '../components/RequiredSection';

export function RequiredAll() {
  const t = useT();
  const read = useTeacherToday();
  const day = read.data;
  const required = requiredItems(day);
  const retry = () => void read.refetch();
  return (
    <StackScreen
      pull
      header={
        <NavHeader
          title={t('teacher.today.required.title')}
          back={{ kind: 'back', onPress: () => router.back() }}
        />
      }
    >
      {day === undefined ? (
        <NotLoaded failed={read.isError} error={read.error} onRetry={retry} />
      ) : (
        <>
          <OfflineNotice onRetry={retry} />
          {required.length === 0 ? (
            // T269: the last one was done from here.
            <EmptyState icon={{ name: 'check' }} title={t('teacher.today.required.none')} />
          ) : (
            <RequiredRows rows={required} zone={day.timezone} />
          )}
        </>
      )}
    </StackScreen>
  );
}
