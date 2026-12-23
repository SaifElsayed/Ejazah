// T034 (FR-202): the availability tab before the first slot (`AvailabilityEmpty`), under the tabs and
// the notices (`notice`). 002:T245 (te51): the calendar over it; «موعد» floats over the screen.
import type { ReactNode } from 'react';

import { EmptyState } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { TabScreen } from '../../../shared/screen';
import { AvailabilityHeader } from '../components/AvailabilityHeader';

export function AvailabilityEmpty({ notice }: { readonly notice?: ReactNode }) {
  const t = useT();
  return (
    <TabScreen pull header={<AvailabilityHeader />}>
      {notice}
      <EmptyState
        icon={{ name: 'calendar' }}
        title={t('teacher.availability.empty.title')}
        text={t('teacher.availability.empty.text')}
      />
    </TabScreen>
  );
}
