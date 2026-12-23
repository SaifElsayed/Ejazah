// 002:T238 (diff B #44; frame st77): «تغيير الموعد الأسبوعي» as its own sheet (`swap`, app.js:353),
// in place of the inline swap of the change sheet: «1. اختر الموعد الذي تريد تغييره» (his current
// times), «2. اختر الموعد الجديد بدلًا منه» from the teacher's free main times the server answers
// (006:T043's options, his own left out), the old ← new strip, «كل حلقات … القادمة تصبح … بعد موافقة
// الشيخ، وباقي المواعيد كما هي.» and «إرسال الطلب» (006:T043's keyed send). Past his count, the date he
// may send again and no send. «موعدك كل أسبوع» in «تغيير الموعد» opens it while a swap may be asked.
// 002:T266 (PR #185 r1 M11, m13): the times are the teacher's clock, its city named once while the
// student's differs; a read not in says so with a retry, and a line says what the request needs.
import type { TimeRequestEnrollmentTime } from '@ijazah/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import {
  Banner,
  Button,
  Choice,
  Field,
  List,
  Note,
  Sheet,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { TimeSwap } from '../../../shared/postponement';
import { type TeacherClock, ZoneNote } from '../../../shared/room/components/ZoneLines';
import { NotLoaded } from '../../../shared/states';
import {
  requestRefusalOf,
  useTimeOptions,
  useTimeRequest,
  useTimeRequestActions,
  useWeeklySwitches,
} from '../time-requests';

type WeeklyTime = Pick<TimeRequestEnrollmentTime, 'dayOfWeek' | 'startTimeLocal'>;

/** Whether a weekly change may be asked now: the switch on, his times read, no request open. */
export function useWeeklyChangeOpen(enrollmentId: string): boolean {
  const switches = useWeeklySwitches();
  const read = useTimeRequest(enrollmentId, true).data;
  const times = read?.times?.filter(({ heldUntil }) => heldUntil === null) ?? [];
  return switches.swap && read !== undefined && read.open === null && times.length > 0;
}

export function WeeklyChangeSheet({
  enrollmentId,
  zone,
  clock,
  onClose,
}: {
  readonly enrollmentId: string;
  readonly zone: string;
  /** 002:T266: a session of the enrollment, which carries the teacher's zone the times are in. */
  readonly clock?: TeacherClock | undefined;
  readonly onClose: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const gender = useMe().data?.gender ?? 'male';
  const current = useTimeRequest(enrollmentId, true);
  const read = current.data;
  const actions = useTimeRequestActions(enrollmentId);
  const [replaced, setReplaced] = useState<string | null>(null);
  const [proposed, setProposed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const options = useTimeOptions(
    enrollmentId,
    replaced === null ? null : { kind: 'swap', replacedSlotId: replaced },
  );
  const times = read?.times?.filter(({ heldUntil }) => heldUntil === null) ?? [];
  const choosable = (options.data?.times ?? []).filter((time) => time.own !== true);
  const waitUntil = read?.nextAllowedAt ?? null;
  const label = (time: WeeklyTime) =>
    t('common.format.weekdayTime', {
      weekday: format.weekday(time.dayOfWeek),
      time: format.wallClock(time.startTimeLocal),
    });
  const oldTime = times.find(({ slotId }) => slotId === replaced);
  const newTime = choosable.find(({ slotId }) => slotId === proposed);

  async function send(): Promise<void> {
    if (replaced === null || proposed === null) return;
    setBusy(true);
    setFailure(null);
    try {
      await actions.send(replaced, proposed);
      onClose();
    } catch (caught: unknown) {
      setFailure(requestRefusalOf(caught, (instant) => format.date(instant, zone)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose} title={t('weeklyTimes.change.title')}>
      <View style={{ gap: tokens.space['4'] }}>
        <ZoneNote clock={clock} viewerZone={zone} />
        <Field label={t('weeklyTimes.change.stepOld')}>
          {read === undefined ? (
            <NotLoaded
              failed={current.isError}
              error={current.error}
              onRetry={() => void current.refetch()}
            />
          ) : (
            <List>
              {times.map((time) => (
                <Choice
                  key={time.slotId}
                  label={label(time)}
                  selected={replaced === time.slotId}
                  onPress={() => {
                    setFailure(null);
                    setReplaced(time.slotId);
                    setProposed(null);
                  }}
                />
              ))}
            </List>
          )}
        </Field>
        {replaced === null ? null : options.data === undefined ? (
          <NotLoaded
            failed={options.isError}
            error={options.error}
            onRetry={() => void options.refetch()}
          />
        ) : (
          <Field
            label={t('weeklyTimes.change.stepNew')}
            hint={t('weeklyTimes.change.fromTeacher', { gender })}
          >
            {choosable.length === 0 ? (
              <Text tone="muted">{t('weeklyTimes.request.noOptions')}</Text>
            ) : (
              <List>
                {choosable.map((time) => (
                  <Choice
                    key={time.slotId}
                    label={label(time)}
                    selected={proposed === time.slotId}
                    onPress={() => {
                      setFailure(null);
                      setProposed(time.slotId);
                    }}
                  />
                ))}
              </List>
            )}
          </Field>
        )}
        {oldTime === undefined || newTime === undefined ? null : (
          <>
            <TimeSwap old={label(oldTime)} next={label(newTime)} />
            <Note>
              {t('weeklyTimes.change.note', {
                gender,
                old: label(oldTime),
                new: label(newTime),
              })}
            </Note>
          </>
        )}
        {read === undefined ||
        waitUntil !== null ||
        newTime !== undefined ||
        options.isError ||
        (options.data !== undefined && choosable.length === 0) ? null : (
          <Note>{t('weeklyTimes.change.needs')}</Note>
        )}
        {waitUntil === null ? null : (
          <Note>
            {t('weeklyTimes.request.nextAllowed', { date: format.date(waitUntil, zone) })}
          </Note>
        )}
        {failure === null ? null : (
          <Banner icon={{ name: 'alert-circle' }} tone="danger">
            {t(failure.key, failure.values)}
          </Banner>
        )}
        <Button
          label={t('weeklyTimes.change.send')}
          layout="block"
          loading={busy}
          disabled={busy || waitUntil !== null || oldTime === undefined || newTime === undefined}
          onPress={() => void send()}
        />
      </View>
    </Sheet>
  );
}
