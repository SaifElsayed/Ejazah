// 006:T044 round 4 (B-MW lane f; Q-f1, Q-f5; owner-decisions §C 18, §E 30, §H 63; FR-782, FR-786): the
// student's weekly times on the teacher's enrollment screen under «مواعيد الطالب», read from
// `programme.timeRequests.get` `times` (a replaced time still held, `heldUntil` set, is not one of
// them), each as the slot holds it. While no request is open and the swap switch is on (off =
// hidden), «تبديل موعد»: the time replaced first, then the options for it, the student's own times
// shown and not choosable, sent keyed (`programme.timeRequests.send`); each refusal in its words.
// Nothing on an older server that sends no `times`. Round 5 (§H 66): after an accepted swap, «أول حصة
// على الموعد الجديد: [التاريخ والوقت]» from `lastSwap.appliesFrom` while it is to come; none when null.
// §H 68: each session to come on a replaced time still held, «هذه الحصة باقية على الموعد القديم.».
import type { ListedSession, TimeRequestTime } from '@ijazah/contracts';
import { secondsUntil } from '@ijazah/time/calendar';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, Card, Slot, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters, weekdayIn } from '../../../../lib/formatters';
import {
  teacherRequestRefusalOf,
  useTeacherSwapSend,
  useTeacherTimeOptions,
  useTeacherTimeRequest,
  useTeacherWeeklySwitches,
} from '../time-requests';

type WeeklyTime = Pick<TimeRequestTime, 'dayOfWeek' | 'startTimeLocal'>;

/** The wall clock's `HH:MM`, whatever seconds a read carries. */
const HOUR_MINUTE = 5;

/** «الخميس · 8:00 م»: a weekly time as the slot holds it. */
export function useLabel(): (time: WeeklyTime) => string {
  const t = useT();
  const format = useFormatters();
  return (time) =>
    t('common.format.dateTime', {
      date: format.weekday(time.dayOfWeek),
      time: format.wallClock(time.startTimeLocal),
    });
}

export function TeacherTimes({
  enrollmentId,
  zone,
  sessions,
}: {
  readonly enrollmentId: string;
  /** The teacher's zone, for the date he may send again. */
  readonly zone: string;
  readonly sessions: readonly ListedSession[];
}) {
  const t = useT();
  const label = useLabel();
  const read = useTeacherTimeRequest(enrollmentId, true).data;
  const times = read?.times?.filter(({ heldUntil }) => heldUntil === null);
  if (read === undefined || times === undefined || times.length === 0) return null;
  return (
    <Card variant="surface">
      <Text variant="headline">{t('weeklyTimes.offer.times')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
        {times.map((time) => (
          <Text key={time.slotId} variant="callout">
            {label(time)}
          </Text>
        ))}
      </View>
      <FirstOnNew appliesFrom={read.lastSwap?.appliesFrom ?? null} zone={zone} />
      <OldTimeSessions
        sessions={sessions}
        held={read.times?.filter(({ heldUntil }) => heldUntil !== null) ?? []}
        zone={zone}
      />
      {read.open === null ? (
        <Swap
          enrollmentId={enrollmentId}
          times={times}
          waitUntil={read.nextAllowedAt}
          zone={zone}
        />
      ) : null}
    </Card>
  );
}

/** A session to come on `time`: its weekday and its wall clock in the session's own zone. */
function isOn(session: ListedSession, time: WeeklyTime): boolean {
  return (
    session.status === 'scheduled' &&
    session.startTimeLocal.slice(0, HOUR_MINUTE) === time.startTimeLocal.slice(0, HOUR_MINUTE) &&
    weekdayIn(session.startsAt, session.timezone) === time.dayOfWeek
  );
}

/** Each session to come on a replaced time still held, «هذه الحصة باقية على الموعد القديم.» */
function OldTimeSessions({
  sessions,
  held,
  zone,
}: {
  readonly sessions: readonly ListedSession[];
  readonly held: readonly WeeklyTime[];
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  return sessions
    .filter((session) => held.some((time) => isOn(session, time)))
    .map((session) => (
      <View
        key={session.sessionId}
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}
      >
        <Text variant="callout">
          {t('common.format.dateTime', {
            date: format.date(session.startsAt, zone),
            time: format.time(session.startsAt, zone),
          })}
        </Text>
        <Text variant="caption" tone="muted">
          {t('weeklyTimes.request.oldTimeSession')}
        </Text>
      </View>
    ));
}

/** «أول حصة على الموعد الجديد: …» while the swap's first session at the new time is to come. */
function FirstOnNew({ appliesFrom, zone }: { readonly appliesFrom: string | null; readonly zone: string }) {
  const t = useT();
  const format = useFormatters();
  if (appliesFrom === null || secondsUntil(appliesFrom, new Date()) === 0) return null;
  return (
    <Text variant="callout">
      {t('weeklyTimes.request.firstOnNew', {
        date: t('common.format.dateTime', {
          date: format.date(appliesFrom, zone),
          time: format.time(appliesFrom, zone),
        }),
      })}
    </Text>
  );
}

function Swap({
  enrollmentId,
  times,
  waitUntil,
  zone,
}: {
  readonly enrollmentId: string;
  readonly times: readonly TimeRequestTime[];
  readonly waitUntil: string | null;
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const label = useLabel();
  const switches = useTeacherWeeklySwitches();
  const send = useTeacherSwapSend(enrollmentId);
  const [step, setStep] = useState<'idle' | 'replaced' | { readonly replacedSlotId: string }>(
    'idle',
  );
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const replacedSlotId = typeof step === 'object' ? step.replacedSlotId : null;
  const options = useTeacherTimeOptions(enrollmentId, replacedSlotId);
  if (!switches.swap) return null;

  async function choose(proposedSlotId: string): Promise<void> {
    if (replacedSlotId === null) return;
    setBusy(true);
    setFailure(null);
    try {
      await send(replacedSlotId, proposedSlotId);
      setStep('idle');
    } catch (caught: unknown) {
      setFailure(teacherRequestRefusalOf(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: tokens.space['2'] }}>
      {waitUntil === null ? null : (
        <Text variant="caption" tone="muted">
          {t('weeklyTimes.request.nextAllowed', { date: format.date(waitUntil, zone) })}
        </Text>
      )}
      <Button
        label={t('weeklyTimes.nextMonth.swap')}
        variant="secondary"
        layout="block"
        loading={busy}
        disabled={waitUntil !== null}
        onPress={() => setStep(step === 'idle' ? 'replaced' : 'idle')}
      />
      {step === 'replaced' ? (
        <View style={{ gap: tokens.space['2'] }}>
          <Text variant="caption" tone="muted">
            {t('weeklyTimes.nextMonth.chooseReplaced')}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
            {times.map((time) => (
              <Slot
                key={time.slotId}
                label={label(time)}
                onPress={() => setStep({ replacedSlotId: time.slotId })}
              />
            ))}
          </View>
        </View>
      ) : null}
      {replacedSlotId !== null && options.data !== undefined ? (
        <View style={{ gap: tokens.space['2'] }}>
          <Text variant="caption" tone="muted">
            {t(
              options.data.times.some(({ own }) => !own)
                ? 'weeklyTimes.offer.chooseNew'
                : 'weeklyTimes.request.noOptions',
            )}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
            {options.data.times.map((time) =>
              time.own ? (
                <Slot key={time.slotId} label={label(time)} state="disabled" />
              ) : (
                <Slot
                  key={time.slotId}
                  label={label(time)}
                  onPress={() => void choose(time.slotId)}
                />
              ),
            )}
          </View>
        </View>
      ) : null}
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </View>
  );
}
