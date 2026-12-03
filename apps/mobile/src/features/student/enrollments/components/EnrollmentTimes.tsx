// 006:T043 round 4 (B-MW lane f; Q-f1, Q-f5; owner-decisions §C 18, §E 30, §E 32, §H 63; FR-774,
// FR-782, FR-786): the enrollment's weekly times on the student's screen, read from
// `programme.timeRequests.get` `times`: each current one as the weekly line «كل يوم [اليوم] [الوقت]
// ([المدينة])», in his zone and the teacher's from the next session on it, else in the teacher's; a
// replaced time still held (`heldUntil` set) is not one of them. An older server that sends no `times`
// keeps the screen's own line (`fallback`). Inside a subscription, while no request is open and the
// swap switch is on (off = hidden), «تبديل موعد»: the time replaced first, then the options for it
// (his own faded), sent keyed (`programme.timeRequests.send`); past his count, faded with the date he
// may send again. Each refusal in its words. Round 5 (§H 66): after an accepted swap, «أول حصة على
// الموعد الجديد: [التاريخ والوقت]» from `lastSwap.appliesFrom` while it is to come; none when null.
// §H 68: each session to come on a replaced time still held, «هذه الحصة باقية على الموعد القديم.».
import type { ListedSession, TimeRequestEnrollmentTime } from '@ijazah/contracts';
import { secondsUntil } from '@ijazah/time/calendar';
import { cityOf } from '@ijazah/time/cities';
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, Slot, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters, weekdayIn } from '../../../../lib/formatters';
import {
  requestRefusalOf,
  useTimeOptions,
  useTimeRequest,
  useTimeRequestActions,
  useWeeklySwitches,
} from '../time-requests';
import { zonesOf } from './SessionWhen';
import { TimeOptions, useTimeLabel } from './TimeOptions';

/** The wall clock's `HH:MM`, whatever seconds a read carries. */
const HOUR_MINUTE = 5;

type WeeklyTime = Pick<TimeRequestEnrollmentTime, 'dayOfWeek' | 'startTimeLocal'>;

/** A session to come on `time`: its weekday and its wall clock in the session's own zone. */
function isOn(session: ListedSession, time: WeeklyTime): boolean {
  return (
    session.status === 'scheduled' &&
    session.startTimeLocal.slice(0, HOUR_MINUTE) === time.startTimeLocal.slice(0, HOUR_MINUTE) &&
    weekdayIn(session.startsAt, session.timezone) === time.dayOfWeek
  );
}

/** The next session still to come on `time`. */
function sessionOn(sessions: readonly ListedSession[], time: WeeklyTime): ListedSession | undefined {
  return sessions.find((session) => isOn(session, time));
}

export function EnrollmentTimes({
  enrollmentId,
  zone,
  teacherZone,
  sessions,
  swappable,
  fallback,
}: {
  readonly enrollmentId: string;
  /** The student's zone. */
  readonly zone: string;
  /** The teacher's zone, where a time with no session to come is shown. */
  readonly teacherZone: string | undefined;
  readonly sessions: readonly ListedSession[];
  /** A confirmed subscription: a swap may be asked. */
  readonly swappable: boolean;
  /** The screen's own weekly line, for a server that sends no `times`. */
  readonly fallback: ReactNode;
}) {
  const read = useTimeRequest(enrollmentId, true).data;
  const times = read?.times?.filter(({ heldUntil }) => heldUntil === null);
  if (times === undefined || times.length === 0) return <>{fallback}</>;
  return (
    <View style={{ gap: tokens.space['1'] }}>
      {times.map((time) => (
        <WeeklyLine
          key={time.slotId}
          time={time}
          session={sessionOn(sessions, time)}
          zone={zone}
          teacherZone={teacherZone}
        />
      ))}
      <FirstOnNew appliesFrom={read?.lastSwap?.appliesFrom ?? null} zone={zone} />
      <OldTimeSessions
        sessions={sessions}
        held={read?.times?.filter(({ heldUntil }) => heldUntil !== null) ?? []}
        zone={zone}
      />
      {swappable && read !== undefined && read.open === null ? (
        <Swap
          enrollmentId={enrollmentId}
          times={times}
          waitUntil={read.nextAllowedAt}
          zone={zone}
        />
      ) : null}
    </View>
  );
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

/** «كل يوم الأحد 8:00 م (القاهرة)»: from a session to come in each zone, else the teacher's. */
function WeeklyLine({
  time,
  session,
  zone,
  teacherZone,
}: {
  readonly time: TimeRequestEnrollmentTime;
  readonly session: ListedSession | undefined;
  readonly zone: string;
  readonly teacherZone: string | undefined;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  if (session !== undefined) {
    return (
      <>
        {zonesOf(session, zone).map((shownIn) => (
          <Text key={shownIn} variant="callout" tone="muted">
            {t('student.enrollmentDetail.weekly', {
              weekday: format.weekday(weekdayIn(session.startsAt, shownIn)),
              time: format.time(session.startsAt, shownIn),
              city: cityOf(shownIn, locale) ?? shownIn,
            })}
          </Text>
        ))}
      </>
    );
  }
  const shownIn = teacherZone ?? zone;
  return (
    <Text variant="callout" tone="muted">
      {t('student.enrollmentDetail.weekly', {
        weekday: format.weekday(time.dayOfWeek),
        time: format.wallClock(time.startTimeLocal),
        city: cityOf(shownIn, locale) ?? shownIn,
      })}
    </Text>
  );
}

/** «تبديل موعد»: the time replaced, then the options for it, sent as a request. */
function Swap({
  enrollmentId,
  times,
  waitUntil,
  zone,
}: {
  readonly enrollmentId: string;
  readonly times: readonly TimeRequestEnrollmentTime[];
  readonly waitUntil: string | null;
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const label = useTimeLabel();
  const switches = useWeeklySwitches();
  const actions = useTimeRequestActions(enrollmentId);
  const [step, setStep] = useState<'idle' | 'replaced' | { readonly replacedSlotId: string }>(
    'idle',
  );
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const replacedSlotId = typeof step === 'object' ? step.replacedSlotId : null;
  const options = useTimeOptions(
    enrollmentId,
    replacedSlotId === null ? null : { kind: 'swap', replacedSlotId },
  );
  if (!switches.swap) return null;

  async function send(proposedSlotId: string): Promise<void> {
    if (replacedSlotId === null) return;
    setBusy(true);
    setFailure(null);
    try {
      await actions.send(replacedSlotId, proposedSlotId);
      setStep('idle');
    } catch (caught: unknown) {
      setFailure(requestRefusalOf(caught, (instant) => format.date(instant, zone)));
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
        <TimeOptions times={options.data.times} onChoose={(slotId) => void send(slotId)} />
      ) : null}
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </View>
  );
}
