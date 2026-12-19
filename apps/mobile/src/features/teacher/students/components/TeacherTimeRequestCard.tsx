// 006:T044 (B-MW lane f; SRS DEC-123 to DEC-125; FR-774, FR-780, FR-782, FR-784, FR-790;
// owner-decisions §C 18, §C3, §E 32): the enrollment's open time request as the teacher sees it. The
// student's: the in-app mark «طلب في انتظار ردك» (v1.0 sends no push, §C 18), what it asks, and
// accept and refuse. His own: waiting until when and withdraw. A proposed time no longer active,
// «الموعد لم يعد متاحًا». Each refusal in its words, the rate limit's line among them. Nothing while no
// request is open or the read fails. §H 67 (R3): the student's return reads «الرجوع إلى [القديم] بدل
// [الجديد] في الشهر القادم».
// 002:T238 (diff D #43; frame te46): the student's request is a row that opens its answer sheet
// (`WeeklyAnswerSheet`), «قبول التغيير» / «رفض، يبقى الموعد كما هو» there.
import type { TimeRequestView } from '@ijazah/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import { Badge, Banner, Button, Card, ListRow, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { WeeklyAnswerSheet } from '../../../shared/postponement';
import {
  type TeacherRequestAction,
  teacherRequestRefusalOf,
  useTeacherTimeRequest,
  useTeacherTimeRequestActions,
} from '../time-requests';

export function TeacherTimeRequestCard({
  enrollmentId,
  zone,
  name,
}: {
  readonly enrollmentId: string;
  /** The teacher's zone, for the window's end. */
  readonly zone: string;
  /** The student's name, for the answer sheet. */
  readonly name: string;
}) {
  const open = useTeacherTimeRequest(enrollmentId, true).data?.open ?? null;
  if (open === null) return null;
  return <OpenRequest key={open.id} request={open} zone={zone} name={name} />;
}

function OpenRequest({
  request,
  zone,
  name,
}: {
  readonly request: TimeRequestView;
  readonly zone: string;
  readonly name: string;
}) {
  const t = useT();
  const format = useFormatters();
  const act = useTeacherTimeRequestActions(request.enrollmentId);
  const [busy, setBusy] = useState<TeacherRequestAction | null>(null);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const [answering, setAnswering] = useState(false);
  const label = (time: Pick<TimeRequestView['proposed'], 'dayOfWeek' | 'startTimeLocal'>) =>
    t('common.format.dateTime', {
      date: format.weekday(time.dayOfWeek),
      time: format.wallClock(time.startTimeLocal),
    });
  const mine = request.sentBy === 'teacher';
  const proposed = label(request.proposed);
  const freed = request.freed ?? null;
  const asked =
    request.kind === 'next_return' && freed !== null
      ? t('weeklyTimes.nextMonth.returnLine', { old: proposed, new: label(freed) })
      : request.kind === 'next_add' || request.replaced === null
        ? t('weeklyTimes.request.nextAdd', { new: proposed })
        : t(request.kind === 'swap' ? 'weeklyTimes.request.swap' : 'weeklyTimes.request.nextSwap', {
            old: label(request.replaced),
            new: proposed,
          });

  async function run(action: TeacherRequestAction): Promise<void> {
    setBusy(action);
    setFailure(null);
    try {
      await act(action, request.id);
      setAnswering(false);
    } catch (caught: unknown) {
      setFailure(teacherRequestRefusalOf(caught));
    } finally {
      setBusy(null);
    }
  }

  if (!mine) {
    return (
      <Card variant="surface">
        <ListRow
          label={
            <View style={{ gap: tokens.space['1'] }}>
              <Text variant="headline">{t('weeklyTimes.request.title')}</Text>
              <Text variant="callout">{asked}</Text>
            </View>
          }
          trailing={<Badge label={t('weeklyTimes.request.awaitingYou')} tone="warning" />}
          onPress={() => {
            setFailure(null);
            setAnswering(true);
          }}
        />
        {answering ? (
          <WeeklyAnswerSheet
            request={request}
            asked={asked}
            name={name}
            zone={zone}
            busy={busy !== null}
            failure={failure}
            onAnswer={(accept) => void run(accept ? 'accept' : 'refuse')}
            onClose={() => setAnswering(false)}
          />
        ) : null}
      </Card>
    );
  }
  return (
    <Card variant="surface">
      <Text variant="headline">{t('weeklyTimes.request.title')}</Text>
      <Text variant="callout">{asked}</Text>
      {request.proposedActive ? null : (
        <Text variant="callout" tone="warning">
          {t('weeklyTimes.request.unavailable')}
        </Text>
      )}
      <Text variant="callout" tone="muted">
        {request.answerDueAt === null
          ? t('weeklyTimes.request.waiting')
          : t('weeklyTimes.request.waitingUntil', {
              when: t('common.format.dateTime', {
                date: format.date(request.answerDueAt, zone),
                time: format.time(request.answerDueAt, zone),
              }),
            })}
      </Text>
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
      <Button
        label={t('weeklyTimes.request.withdraw')}
        variant="danger"
        layout="block"
        loading={busy === 'withdraw'}
        onPress={() => void run('withdraw')}
      />
    </Card>
  );
}
