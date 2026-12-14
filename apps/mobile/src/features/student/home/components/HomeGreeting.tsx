// 003:T137 (the owner's answers of 2026-12-13, R13): the top of both student homes, scrolling with
// the page: «السلام عليكم يا {الاسم}» and today's date in the student's zone, nothing else (the bell's
// place on its line stays empty until `005:` T029 adds it).
import { PageIntro } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';

export function HomeGreeting({ name, zone }: { readonly name: string; readonly zone: string }) {
  const t = useT();
  const format = useFormatters();
  return (
    <PageIntro
      title={t('student.home.greetingName', { name })}
      lede={format.weekdayDate(new Date().toISOString(), zone)}
    />
  );
}
