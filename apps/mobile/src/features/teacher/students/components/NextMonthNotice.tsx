// 006:T044 (B-MW lane f; SRS DEC-124; FR-779; owner-decisions §C2 16): the teacher sees in the app
// that the student removed times from the next month (§H 64), «أزال الطالب من مواعيده للشهر القادم،
// فأصبح عددها [2] بدل [3].», while the «الشهر القادم» section is shown and a time leaves (`nextMonth.leaving`). From is
// the next month's times before his removal (lane e2: `times` are the carried times, accepted
// next-month requests applied, less `leaving`), to the times the renewal keeps (`times` less a lowered
// cap's `cut`). Nothing otherwise.
import { Banner } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useTeacherNextMonth } from '../time-requests';

export function NextMonthNotice({ enrollmentId }: { readonly enrollmentId: string }) {
  const t = useT();
  const section = useTeacherNextMonth(enrollmentId, true).data;
  if (section?.shown !== true || section.leaving.length === 0) return null;
  return (
    <Banner icon={{ name: 'info' }} tone="info">
      {t('weeklyTimes.nextMonth.teacherReduced', {
        from: section.times.length + section.leaving.length,
        to: section.times.length - section.cut.length,
      })}
    </Banner>
  );
}
