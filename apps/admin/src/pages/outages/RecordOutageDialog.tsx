// T048 (FR-445; T016; R-TIME-6): recording a video outage window. One dialog with the window's two
// ends, each a local date (typed day / month / year, `lib/day-field.ts`) and a local time on the
// 24-hour clock, the zone they are read in (the panel's, `lib/zone.ts`, named by its city through
// `lib/format.ts`), and a mandatory reason; nothing is sent until each is whole. The two
// instants are computed for the words only (004:T101, `length.ts`: the window and its length under
// the form, and what is asked about a second time before it is sent); the server resolves what is
// sent, with `packages/time`. What follows is said as the server does it now. The server's validation refusals are said in place, beside their
// field (an end not after the start, a zone it does not know); any other failure is the generic
// `admin.dialogs.submitError`. The answer goes to `onDone`.
import { useState } from 'react';

import { Banner, Dialog, Field, Icon, IconTile, Input } from '../../design/components';
import { type MessageKey, useLocale, useT } from '../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../lib/client';
import { type ErrorMessage, errorMessageKey } from '../../lib/error-message';
import { calendarDateOfDayField, dayFieldText } from '../../lib/day-field';
import { cityName, dayMonthYear, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { lengthText, type OutageWarning, outageWindow, warningsOf } from './length';
import { type RecordInput, useRecordOutage } from './queries';
import { wallClockOf } from './wall-clock';

const WHOLE_DAY = 'DD/MM/YYYY'.length;
/** A typed time long enough to be judged: `H:MM`. */
const JUDGED_TIME = 'H:MM'.length;

type Refused = 'end' | 'zone' | 'other';

/** Where a refused record is said: beside the end, beside the zone, or under the form. */
function refusedAt(error: unknown): Refused {
  if (errorCodeOf(error) !== 'VALIDATION_FAILED') return 'other';
  const details = errorDetailsOf(error);
  if (details.some(({ path, code }) => path === 'end' && code === 'not_after_start')) return 'end';
  if (details.some(({ path, code }) => path === 'timezone' && code === 'unknown')) return 'zone';
  return 'other';
}

export interface RecordedOutage {
  /** The settled sessions the record moved to the review queue. */
  readonly reclassified: number;
}

export function RecordOutageDialog({
  onDone,
  onClose,
}: {
  readonly onDone: (answer: RecordedOutage) => void;
  readonly onClose: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const record = useRecordOutage();
  const [startDay, setStartDay] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endDay, setEndDay] = useState('');
  const [endTime, setEndTime] = useState('');
  const [zone, setZone] = useState(panelTimeZone);
  const [reason, setReason] = useState('');
  const [refused, setRefused] = useState<Refused | undefined>(undefined);
  /** What the first press was asked about again; the second press sends (004:T101). */
  const [warned, setWarned] = useState<readonly OutageWarning[]>([]);
  const [failure, setFailure] = useState<ErrorMessage>({ key: 'admin.dialogs.submitError' });

  const startDate = calendarDateOfDayField(startDay);
  const endDate = calendarDateOfDayField(endDay);
  const startClock = wallClockOf(startTime);
  const endClock = wallClockOf(endTime);
  const typedZone = zone.trim();
  const ends: Omit<RecordInput, 'reason'> | undefined =
    startDate === undefined ||
    endDate === undefined ||
    startClock === undefined ||
    endClock === undefined ||
    typedZone === ''
      ? undefined
      : {
          start: { localDate: startDate, localTime: startClock },
          end: { localDate: endDate, localTime: endClock },
          timezone: typedZone,
        };
  const input: RecordInput | undefined =
    ends === undefined || reason.trim() === '' ? undefined : { ...ends, reason: reason.trim() };
  const outage = ends === undefined ? undefined : outageWindow(ends);
  const length = outage === undefined ? '' : lengthText(outage.seconds, t);
  const at = (instant: string) =>
    t('admin.common.dateTime', {
      date: dayMonthYear(instant, locale, typedZone),
      time: timeOfDay(instant, locale, typedZone),
    });

  const dayError = (typed: string, day: string | undefined) =>
    day === undefined && typed.length === WHOLE_DAY
      ? { error: t('admin.applications.detail.callDateInvalid') }
      : {};
  const timeError = (typed: string, clock: string | undefined) =>
    clock === undefined && typed.trim().length >= JUDGED_TIME
      ? { error: t('admin.outages.dialog.timeInvalid') }
      : {};
  const refusal = (at: Refused, words: MessageKey) => (refused === at ? { error: t(words) } : {});
  /** A field changed: what the server refused, and what was asked again, no longer stand. */
  const edit = (set: (value: string) => void) => (value: string) => {
    set(value);
    setRefused(undefined);
    setWarned([]);
  };
  const city = cityName(typedZone, locale);

  return (
    <Dialog
      open
      title={t('admin.outages.dialog.title')}
      leading={<IconTile icon={{ name: 'alert-circle' }} tone="primary" />}
      note={t('admin.dialogs.confirm.common.footer')}
      actions={[
        {
          label: t('admin.dialogs.confirm.common.cancel'),
          variant: 'secondary',
          disabled: record.isPending,
          onPress: onClose,
        },
        {
          label: t(
            warned.length > 0
              ? 'admin.outages.dialog.confirmAgain'
              : 'admin.outages.dialog.confirm',
          ),
          disabled: input === undefined,
          loading: record.isPending,
          onPress: () => {
            if (input === undefined) return;
            setRefused(undefined);
            const asked = outage === undefined ? [] : warningsOf(outage, new Date());
            if (asked.length > 0 && warned.length === 0) {
              setWarned(asked);
              return;
            }
            record.mutate(input, {
              onSuccess: (answer) => onDone({ reclassified: answer.reclassified }),
              onError: (error) => {
                setFailure(errorMessageKey(error, 'admin.dialogs.submitError'));
                setRefused(refusedAt(error));
              },
            });
          },
        },
      ]}
    >
      <section className="section">
        <h3 className="group-label">{t('admin.dialogs.confirm.common.effectsTitle')}</h3>
        <p className="row row--top gap-2 text-callout">
          <Icon name="info" size="sm" />
          <span>{t('admin.outages.dialog.effect')}</span>
        </p>
        <p className="row row--top gap-2 text-callout">
          <Icon name="info" size="sm" />
          <span>{t('admin.outages.dialog.final')}</span>
        </p>
      </section>
      <div className="grid-2 gap-3">
        <Field label={t('admin.outages.dialog.startDate')} {...dayError(startDay, startDate)}>
          <Input
            value={startDay}
            onChangeText={edit((value) => setStartDay(dayFieldText(value)))}
            keyboard="numeric"
            placeholder={t('admin.applications.detail.callDatePlaceholder')}
          />
        </Field>
        <Field
          label={t('admin.outages.dialog.startTime')}
          hint={t('admin.outages.dialog.timeHint')}
          {...timeError(startTime, startClock)}
        >
          <Input
            value={startTime}
            onChangeText={edit(setStartTime)}
            ltr
            placeholder={t('admin.outages.dialog.timePlaceholder')}
          />
        </Field>
        <Field label={t('admin.outages.dialog.endDate')} {...dayError(endDay, endDate)}>
          <Input
            value={endDay}
            onChangeText={edit((value) => setEndDay(dayFieldText(value)))}
            keyboard="numeric"
            placeholder={t('admin.applications.detail.callDatePlaceholder')}
          />
        </Field>
        <Field
          label={t('admin.outages.dialog.endTime')}
          hint={t('admin.outages.dialog.timeHint')}
          {...timeError(endTime, endClock)}
          {...refusal('end', 'admin.outages.dialog.refused.endNotAfterStart')}
        >
          <Input
            value={endTime}
            onChangeText={edit(setEndTime)}
            ltr
            placeholder={t('admin.outages.dialog.timePlaceholder')}
          />
        </Field>
      </div>
      <Field
        label={t('admin.outages.dialog.zone')}
        {...(city === typedZone ? {} : { hint: t('admin.outages.dialog.zoneHint', { city }) })}
        {...refusal('zone', 'admin.outages.dialog.refused.zoneUnknown')}
      >
        <Input value={zone} onChangeText={edit(setZone)} ltr />
      </Field>
      {outage === undefined ? null : (
        <p className="text-callout">
          {t('admin.outages.dialog.window', {
            start: at(outage.startsAt),
            end: at(outage.endsAt),
            length,
          })}
        </p>
      )}
      <Field
        label={t('admin.outages.dialog.reason')}
        hint={t('admin.common.reasonLoggedWithAction')}
      >
        <Input
          value={reason}
          onChangeText={(value) => {
            setReason(value);
            setWarned([]);
          }}
          multiline
          placeholder={t('admin.dialogs.confirm.common.reasonPlaceholder')}
        />
      </Field>
      {warned.map((warning) => (
        <Banner key={warning} icon={{ name: 'alert-circle' }} tone="warning">
          {t(`admin.outages.dialog.${warning}`, { length })}
        </Banner>
      ))}
      {refused === 'other' ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      ) : null}
    </Dialog>
  );
}
