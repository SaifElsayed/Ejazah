// 003:T137 (the owner's answers of 2026-12-13, R13): the top of both student homes, scrolling with
// the page: «السلام عليكم يا {الاسم الأول}» (T272) and today's date in the student's zone, nothing else, and the bell
// it is handed at the line's end (005:T029).
import type { ReactNode } from 'react';

import { PageIntro } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { firstNameOf } from '../../../../lib/party';
import { HomeTop } from '../../../shared/notifications';

export function HomeGreeting({
  name,
  zone,
  bell,
}: {
  readonly name: string;
  readonly zone: string;
  readonly bell?: ReactNode;
}) {
  const t = useT();
  const format = useFormatters();
  return (
    <HomeTop bell={bell}>
      <PageIntro
        small
        title={t('student.home.greetingName', { name: firstNameOf(name) })}
        lede={format.weekdayDate(new Date().toISOString(), zone)}
      />
    </HomeTop>
  );
}
