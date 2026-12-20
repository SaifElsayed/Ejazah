// 002:T236 (the owner's round 2, 1): the hold's weekly times as the checkout's screens write them,
// each its weekday and time in the student's own zone from the next start `checkout.current`
// answers («السبت 10:00 ص، الثلاثاء 4:00 م»), and an instant as «حلقة التقييم» writes it.
import type { CheckoutWeeklyTime } from '@ijazah/contracts';

import { useT } from '../../../i18n';
import { useFormatters, weekdayIn } from '../../../lib/formatters';

/** «{weekday} {time}» of each time, joined; '' with none. */
export function useWeeklyTimesLine(): (
  times: readonly CheckoutWeeklyTime[],
  zone: string,
) => string {
  const t = useT();
  const format = useFormatters();
  return (times, zone) =>
    times
      .map(({ startsAt }) =>
        t('student.checkout.weeklyTimeValue', {
          weekday: format.weekday(weekdayIn(startsAt, zone)),
          time: format.time(startsAt, zone),
        }),
      )
      .join(t('student.checkout.timesJoin'));
}

/** «{weekday, day month} · {time}» of an instant in `zone`. */
export function useDateTimeLine(): (instant: string, zone: string) => string {
  const t = useT();
  const format = useFormatters();
  return (instant, zone) =>
    t('common.format.dateTime', {
      date: format.weekdayDate(instant, zone),
      time: format.time(instant, zone),
    });
}
