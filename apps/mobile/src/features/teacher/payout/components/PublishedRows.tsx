// 002:T246 (diff E G7; frame te61): «الباقات · {n} منشورة» and «المواعيد الأساسية · {n}», from the
// packages' and the times' own reads. A count not read yet draws no row, and no package is called
// shown while the teacher's packages reach no student (`published`).
import type { ReactNode } from 'react';

import { List, ListRow } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { useSlots } from '../../availability/api';
import { usePackages } from '../../packages/api';

/** The packages students see and the weekly times running, each undefined until known. */
export function usePublished(): {
  readonly packages: number | undefined;
  readonly weeklyTimes: number | undefined;
} {
  const packages = usePackages().data;
  const slots = useSlots().data;
  return {
    packages:
      packages?.published === true
        ? packages.packages.filter(({ isActive }) => isActive).length
        : undefined,
    weeklyTimes: slots?.slots.filter(({ isActive }) => isActive).length,
  };
}

/** The list itself, so a divider stands between every two of its rows; `children` are its first. */
export function PublishedRows({
  packages,
  weeklyTimes,
  children,
}: ReturnType<typeof usePublished> & { readonly children?: ReactNode }) {
  const t = useT();
  const format = useFormatters();
  return (
    <List>
      {children}
      {packages === undefined ? null : (
        <ListRow
          label={t('teacher.payout.verified.packages')}
          value={t('teacher.payout.verified.packagesPublished', { count: packages })}
        />
      )}
      {weeklyTimes === undefined ? null : (
        <ListRow
          label={t('teacher.payout.verified.weeklySlots')}
          value={format.number(weeklyTimes)}
        />
      )}
    </List>
  );
}
