// 002:T238 (diff B #48; D #43; frames st81, te46): the answer to the other party's weekly time request
// as a sheet (`swin`, app.js:338), both roles: «طلب تغيير الموعد الأسبوعي», «يطلب … أن تصبح حلقات
// [القديم] كل أسبوع يوم [الجديد].» with the old ← new strip on a swap (a next-month request keeps its
// own line), «تبدأ من …» when the server says when the new time would start (`startsFrom`, the
// accept's own rule), «ردّ قبل …، وإن لم تردّ يبقى الموعد كما هو.», and stacked «قبول التغيير» / «رفض، يبقى
// الموعد كما هو». Each role's card sends through its own hook (006:T043, T044); this draws.
import type { TimeRequestView } from '@ijazah/contracts';
import { View } from 'react-native';

import { Banner, Button, Note, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { type TeacherClock, ZoneNote } from '../../room/components/ZoneLines';
import { TimeSwap } from './TimeSwap';

type WeeklyTime = Pick<TimeRequestView['proposed'], 'dayOfWeek' | 'startTimeLocal'>;

export function WeeklyAnswerSheet({
  request,
  asked,
  name,
  zone,
  clock,
  busy,
  failure,
  onAnswer,
  onClose,
}: {
  readonly request: TimeRequestView;
  /** What a request other than a swap asks, in the card's own words. */
  readonly asked: string;
  /** The requester's name as the viewer's screens write it. */
  readonly name: string;
  /** The viewer's zone. */
  readonly zone: string;
  /** 002:T266: a session of the enrollment, for the student's sheet to name the teacher's clock by. */
  readonly clock?: TeacherClock | undefined;
  readonly busy: boolean;
  readonly failure: ErrorMessage | null;
  readonly onAnswer: (accept: boolean) => void;
  readonly onClose: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const gender = useMe().data?.gender ?? 'male';
  const label = (time: WeeklyTime) =>
    t('common.format.weekdayTime', {
      weekday: format.weekday(time.dayOfWeek),
      time: format.wallClock(time.startTimeLocal),
    });
  const replaced = request.kind === 'swap' ? request.replaced : null;
  return (
    <Sheet open onClose={onClose} title={t('weeklyTimes.request.title')}>
      <View style={{ gap: tokens.space['4'] }}>
        <Text variant="callout" tone="muted">
          {replaced === null
            ? asked
            : t('weeklyTimes.answer.asked', {
                gender,
                name,
                old: label(replaced),
                new: label(request.proposed),
              })}
        </Text>
        {replaced === null ? null : (
          <TimeSwap old={label(replaced)} next={label(request.proposed)} />
        )}
        <ZoneNote clock={clock} viewerZone={zone} />
        {request.proposedActive ? null : (
          <Text variant="callout" tone="warning">
            {t('weeklyTimes.request.unavailable')}
          </Text>
        )}
        {request.answerDueAt === null ? null : (
          <Note>
            {typeof request.startsFrom === 'string'
              ? t('weeklyTimes.answer.startsAnswerBy', {
                  start: format.weekdayDate(request.startsFrom, zone),
                  date: format.date(request.answerDueAt, zone),
                })
              : t('weeklyTimes.answer.answerBy', {
                  date: format.date(request.answerDueAt, zone),
                })}
          </Note>
        )}
        {failure === null ? null : (
          <Banner icon={{ name: 'alert-circle' }} tone="danger">
            {t(failure.key, failure.values)}
          </Banner>
        )}
        <View style={{ gap: tokens.space['2'] }}>
          <Button
            label={t('weeklyTimes.answer.accept')}
            layout="block"
            loading={busy}
            disabled={busy || !request.proposedActive}
            onPress={() => onAnswer(true)}
          />
          <Button
            label={t('weeklyTimes.answer.refuse')}
            variant="ghost"
            layout="block"
            disabled={busy}
            onPress={() => onAnswer(false)}
          />
        </View>
      </View>
    </Sheet>
  );
}
