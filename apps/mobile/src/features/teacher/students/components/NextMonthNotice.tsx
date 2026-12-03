// 006:T044 (B-MW lane f; SRS DEC-124; FR-779; owner-decisions §C2 16): the teacher sees in the app
// that the student removed times from the next month (§H 64), «أزال الطالب من مواعيده للشهر القادم،
// فأصبح عددها [2] بدل [3].», while the «الشهر القادم» section is shown and a time leaves (`nextMonth.leaving`). From is
// the next month's times before his removal (lane e2: `times` are the carried times, accepted
// next-month requests applied, less `leaving`), to the times the renewal keeps (`times` less a lowered
// cap's `cut`). §H 68: each accepted next-month change the student undid (`nextMonth.undone`), an add
// or a swap in its words. Nothing otherwise.
import { View } from 'react-native';

import { Banner } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useTeacherNextMonth } from '../time-requests';
import { useLabel } from './TeacherTimes';

export function NextMonthNotice({ enrollmentId }: { readonly enrollmentId: string }) {
  const t = useT();
  const label = useLabel();
  const section = useTeacherNextMonth(enrollmentId, true).data;
  if (section?.shown !== true) return null;
  // §H 67: a swap the student's return undid is the teacher's own accept, no removal to tell him of.
  const undone = (section.undone ?? []).filter(({ cause }) => cause === 'removed_by_student');
  if (section.leaving.length === 0 && undone.length === 0) return null;
  return (
    <View style={{ gap: tokens.space['2'] }}>
      {section.leaving.length === 0 ? null : (
        <Banner icon={{ name: 'info' }} tone="info">
          {t('weeklyTimes.nextMonth.teacherReduced', {
            from: section.times.length + section.leaving.length,
            to: section.times.length - section.cut.length,
          })}
        </Banner>
      )}
      {undone.map((change) => (
        <Banner key={change.requestId} icon={{ name: 'info' }} tone="info">
          {change.replaced === null
            ? t('weeklyTimes.nextMonth.teacherUndoneAdd', { new: label(change.proposed) })
            : t('weeklyTimes.nextMonth.teacherUndoneSwap', {
                new: label(change.proposed),
                old: label(change.replaced),
              })}
        </Banner>
      ))}
    </View>
  );
}
