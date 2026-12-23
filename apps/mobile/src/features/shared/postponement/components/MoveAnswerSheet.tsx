// 002:T238 (diff B #47; D #42; frames st80, te45): the answer to the other party's «طلب نقل حلقة
// واحدة» as a sheet over the details (`min`, `tmin`, app.js:336-337). The student, on the teacher's
// request: «طلب الشيخ نقل حلقة», which session, «موعدها الجديد» from the teacher's make-up times, then
// the old ← new strip. The teacher, on the student's: the strip of the time the student chose, and
// who chose it. Both: «ردّ قبل …» in the viewer's zone, and stacked «قبول ونقل الحلقة» and «رفض، تبقى
// في موعدها». Sent through 004:T090's `sessions.cancellation.answer`; the server decides.
// 002:T266 (PR #185 r1 M11, m13): as `MoveOneSheet`, both times on the viewer's clock, the times' read
// said while it is not in, and what accepting still needs.
import type { MakeupOption, SessionsGetOutput } from '@ijazah/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Field, Note, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import {
  cancellationRefusal,
  MakeupOptionPicker,
  moveTimeTaken,
  useAnswerRequest,
  useMoveOptions,
} from '../../sessions';
import { NotLoaded } from '../../states';
import { NewTimeZones, TimeSwap } from './TimeSwap';

type Cancellation = NonNullable<SessionsGetOutput['cancellation']>;

export function MoveAnswerSheet({
  session,
  cancellation,
  viewer,
  zone,
  name,
  onClose,
}: {
  readonly session: SessionsGetOutput;
  readonly cancellation: Cancellation;
  readonly viewer: 'student' | 'teacher';
  /** The viewer's zone. */
  readonly zone: string;
  /** The requester's name as the viewer's screens write it. */
  readonly name: string;
  readonly onClose: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const gender = useMe().data?.gender ?? 'male';
  const answers = useAnswerRequest(session);
  // The teacher's request names no time: the student picks it on accepting (FR-515).
  const picks = viewer === 'student' && cancellation.requested === undefined;
  const options = useMoveOptions(session.sessionId, picks);
  const [picked, setPicked] = useState<MakeupOption | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  const listed = options.data?.options;
  const when = (instant: string) =>
    t('common.format.dateTime', {
      date: format.weekdayDate(instant, zone),
      time: format.time(instant, zone),
    });
  const moved = cancellation.requested ?? picked;

  async function answer(accept: boolean): Promise<void> {
    if (accept && picks && picked === undefined) return;
    setBusy(true);
    setFailure(undefined);
    try {
      await answers.answer(cancellation.requestId, accept, accept && picks ? picked : undefined);
      onClose();
    } catch (caught: unknown) {
      setFailure(cancellationRefusal(caught));
      if (moveTimeTaken(caught)) setPicked(undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={
        viewer === 'student'
          ? t('session.cancellation.answer.title', { gender })
          : t('session.cancellation.pending.theirs', { name })
      }
    >
      <View style={{ gap: tokens.space['4'] }}>
        {viewer === 'student' ? (
          <Text variant="callout" tone="muted">
            {t('session.cancellation.answer.asked', { gender, name, when: when(session.startsAt) })}
          </Text>
        ) : null}
        {picks ? (
          <Field
            label={t('session.cancellation.answer.newTime')}
            hint={t('session.cancellation.answer.fromMakeup', { gender })}
          >
            {listed === undefined ? (
              <NotLoaded
                failed={options.isError}
                error={options.error}
                onRetry={() => void options.refetch()}
              />
            ) : listed.length === 0 ? (
              <Text tone="muted">{t('session.cancellation.unavailable')}</Text>
            ) : (
              <MakeupOptionPicker
                options={listed}
                viewerZone={zone}
                picked={picked}
                onPick={setPicked}
              />
            )}
          </Field>
        ) : null}
        {moved === undefined ? null : (
          <>
            <TimeSwap old={when(session.startsAt)} next={when(moved.startsAt)} />
            <NewTimeZones moved={moved} viewerZone={zone} />
          </>
        )}
        <View style={{ gap: tokens.space['1'] }}>
          {picks && picked === undefined && listed !== undefined && listed.length > 0 ? (
            <Note>{t('session.cancellation.answer.needs')}</Note>
          ) : null}
          {viewer === 'teacher' && cancellation.requested !== undefined ? (
            <Note>{t('session.cancellation.answer.studentChose', { gender, name })}</Note>
          ) : null}
          <Note>
            {t('session.cancellation.answerBy', {
              date: format.weekdayDate(cancellation.expiresAt, zone),
              time: format.time(cancellation.expiresAt, zone),
            })}
          </Note>
        </View>
        {failure === undefined ? null : <Text tone="danger">{t(failure.key, failure.values)}</Text>}
        <View style={{ gap: tokens.space['2'] }}>
          <Button
            label={t('session.cancellation.accept')}
            layout="block"
            loading={busy}
            disabled={busy || (picks && picked === undefined)}
            onPress={() => void answer(true)}
          />
          <Button
            label={t('session.cancellation.decline')}
            variant="ghost"
            layout="block"
            disabled={busy}
            onPress={() => void answer(false)}
          />
        </View>
      </View>
    </Sheet>
  );
}
