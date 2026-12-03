// 006:T044 (B-MW lane f; SRS DEC-124; FR-779; owner-decisions §C2 16): the teacher sees in the app
// that the student reduced his times for the next month, «قلّل الطالب مواعيده للشهر القادم من [3] إلى
// [2].», while the «الشهر القادم» section is shown and a time leaves (`nextMonth.leaving`). From is
// the times that renew with those leaving, to the times that renew. Nothing otherwise.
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
        to: section.times.length,
      })}
    </Banner>
  );
}
