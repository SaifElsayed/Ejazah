// 006:T043 (B-MW lane f; SRS DEC-124; FR-778 to FR-781, FR-783; owner-decisions §C2 15 to 17, §D 26,
// §E 30): the «الشهر القادم» section of a recitation subscription, while the server shows it
// (`programme.timeRequests.nextMonth`: the last days of the month, the renewal switch on). The times
// that renew; the price in numbers «8 حصص × 100 = 800 ← 12 حصة = 1,200» at the package's price now;
// above a lowered cap, «الحد الأقصى أصبح 3، اختر المواعيد التي ستستمر بها» and the choice of the
// times kept. Until the cut-off, while no request is open: add or swap a time, a request the teacher
// answers, its times from `nextOptions` (his own faded); past his count, the buttons faded with
// «يمكنك إرسال طلب جديد بعد [التاريخ]». His removal needs no request: a quiet link at the bottom,
// never a button, so nothing nudges him to reduce; once removed, the line saying so and a link to take
// it back. Each refusal in its words. Q-f5 (owner-decisions §H 63: off = hidden): add, swap and the
// removal with its take-back each hide while its switch (`platform.publicConfig.weeklyTimes`) is off.
// Finding 3 (a1) (§H 65, §H 66): a time that exists only next month may leave too, which is final;
// «هذا الموعد أضفته بطلب سابق؛ إزالته نهائية…» shows before the confirm while one is chosen.
// §H 68, §H 69: each accepted next-month change he undid (`undone`), an add or a swap in its words.
import type { TimeRequestNextMonthOutput, TimeRequestTime } from '@ijazah/contracts';
import { piasters } from '@ijazah/money';
import { useState } from 'react';
import { View } from 'react-native';

import {
  Banner,
  Button,
  Card,
  CheckRow,
  Slot,
  Text,
  TextLink,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import type { ErrorMessage } from '../../../../lib/error-message';
import { formatPounds, useFormatters } from '../../../../lib/formatters';
import {
  type OptionsOf,
  requestRefusalOf,
  useNextMonth,
  useTimeOptions,
  useTimeRequest,
  useTimeRequestActions,
  useWeeklySwitches,
} from '../time-requests';
import { TimeOptions, useTimeLabel } from './TimeOptions';

/** What the section is doing: reading, choosing times to leave or keep, or a request's steps. */
type Step =
  | { readonly kind: 'idle' }
  | { readonly kind: 'reduce' }
  | { readonly kind: 'replaced' }
  | { readonly kind: 'propose'; readonly of: Exclude<OptionsOf, { kind: 'swap' }> };

export function NextMonthSection({
  enrollmentId,
  zone,
}: {
  readonly enrollmentId: string;
  /** The student's zone, for the wait's date. */
  readonly zone: string;
}) {
  const section = useNextMonth(enrollmentId, true).data;
  if (section?.shown !== true) return null;
  return <Section enrollmentId={enrollmentId} section={section} zone={zone} />;
}

function Section({
  enrollmentId,
  section,
  zone,
}: {
  readonly enrollmentId: string;
  readonly section: TimeRequestNextMonthOutput;
  readonly zone: string;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const label = useTimeLabel();
  const requests = useTimeRequest(enrollmentId, true).data;
  const actions = useTimeRequestActions(enrollmentId);
  const switches = useWeeklySwitches();
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [marked, setMarked] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const options = useTimeOptions(enrollmentId, step.kind === 'propose' ? step.of : null);
  const overCap = section.times.length > section.cap;
  const pounds = (amount: number) => formatPounds(piasters(amount), locale);

  async function act(send: () => Promise<unknown>): Promise<void> {
    setBusy(true);
    setFailure(null);
    try {
      await send();
      setStep({ kind: 'idle' });
      setMarked([]);
    } catch (caught: unknown) {
      setFailure(requestRefusalOf(caught, (instant) => format.date(instant, zone)));
    } finally {
      setBusy(false);
    }
  }

  const toggle = (slotId: string) =>
    setMarked(marked.includes(slotId) ? marked.filter((one) => one !== slotId) : [...marked, slotId]);
  /** Above the cap the student marks the times he keeps; else the times that leave. */
  const leavingOf = (): readonly string[] =>
    overCap
      ? [...section.leaving, ...section.times.filter(({ slotId }) => !marked.includes(slotId)).map(({ slotId }) => slotId)]
      : [...section.leaving, ...marked];
  // Finding 3 (a1), §H 65: a time only next month (an accepted add's, or a swap's new time) is not
  // among the current ones; removing it is final, said before the confirm (§H 66).
  const current = requests?.times?.filter(({ heldUntil }) => heldUntil === null);
  const nextOnly = (slotId: string) =>
    current !== undefined && !current.some((time) => time.slotId === slotId);
  const finalRemoval = leavingOf().some(
    (slotId) => !section.leaving.includes(slotId) && nextOnly(slotId),
  );
  const choiceValid = overCap
    ? marked.length >= 1 && marked.length <= section.cap
    : marked.length >= 1 && marked.length < section.times.length;
  const canRequest =
    (switches.add || switches.swap) &&
    section.sendable &&
    requests !== undefined &&
    requests.open === null &&
    !overCap;
  const waitUntil = requests?.nextAllowedAt ?? null;

  return (
    <Card variant="surface">
      <Text variant="headline">{t('weeklyTimes.nextMonth.title')}</Text>
      {overCap ? (
        <Text variant="callout" tone="warning">
          {t('weeklyTimes.nextMonth.capLowered', { cap: section.cap })}
        </Text>
      ) : null}
      <Text variant="callout" weight="medium">
        {t('weeklyTimes.nextMonth.renewing')}
      </Text>
      {overCap || step.kind === 'reduce' ? (
        <View style={{ gap: tokens.space['1'] }}>
          {step.kind === 'reduce' ? (
            <Text variant="caption" tone="muted">
              {t('weeklyTimes.nextMonth.reduceTitle')}
            </Text>
          ) : null}
          {section.times.map((time) => (
            <CheckRow
              key={time.slotId}
              label={label(time)}
              checked={marked.includes(time.slotId)}
              onChange={() => toggle(time.slotId)}
            />
          ))}
          {finalRemoval ? (
            <Text variant="caption" tone="warning">
              {t('weeklyTimes.nextMonth.nextOnlyFinal')}
            </Text>
          ) : null}
          <Button
            label={t(overCap ? 'weeklyTimes.nextMonth.keepConfirm' : 'weeklyTimes.nextMonth.reduceConfirm')}
            layout="block"
            loading={busy}
            disabled={!choiceValid}
            onPress={() => void act(() => actions.leaveNext(leavingOf()))}
          />
        </View>
      ) : (
        <Times times={section.times} />
      )}
      {(section.undone ?? []).map((change) => (
        <Text key={change.requestId} variant="callout" tone="muted">
          {change.replaced === null
            ? t('weeklyTimes.nextMonth.undoneAdd', { new: label(change.proposed) })
            : t('weeklyTimes.nextMonth.undoneSwap', {
                new: label(change.proposed),
                old: label(change.replaced),
              })}
        </Text>
      ))}
      {section.leaving.length === 0 ? null : (
        <Text variant="callout" tone="muted">
          {t('weeklyTimes.nextMonth.reduced', {
            from: section.times.length + section.leaving.length,
            to: section.times.length,
          })}
        </Text>
      )}
      {section.current === null || section.next === null ? null : (
        <Text variant="callout">
          {t('weeklyTimes.nextMonth.price', {
            currentCount: section.current.sessionCount,
            price: pounds(section.next.sessionPrice_piasters),
            currentTotal: pounds(section.current.total_piasters),
            nextCount: section.next.sessionCount,
            nextTotal: pounds(section.next.total_piasters),
          })}
        </Text>
      )}
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
      {step.kind === 'replaced' ? (
        <View style={{ gap: tokens.space['2'] }}>
          <Text variant="caption" tone="muted">
            {t('weeklyTimes.nextMonth.chooseReplaced')}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
            {section.times.map((time) => (
              <Slot
                key={time.slotId}
                label={label(time)}
                onPress={() =>
                  setStep({ kind: 'propose', of: { kind: 'next_swap', replacedSlotId: time.slotId } })
                }
              />
            ))}
          </View>
        </View>
      ) : null}
      {step.kind === 'propose' && options.data !== undefined ? (
        <TimeOptions
          times={options.data.times}
          onChoose={(slotId) => void act(() => actions.sendNext(step.of, slotId))}
        />
      ) : null}
      {canRequest ? (
        <View style={{ gap: tokens.space['2'] }}>
          {waitUntil === null ? null : (
            <Text variant="caption" tone="muted">
              {t('weeklyTimes.request.nextAllowed', { date: format.date(waitUntil, zone) })}
            </Text>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
            {switches.add ? (
            <Button
              label={t('weeklyTimes.nextMonth.add')}
              variant="secondary"
              layout="grow"
              disabled={waitUntil !== null || busy}
              onPress={() => setStep({ kind: 'propose', of: { kind: 'next_add' } })}
            />
            ) : null}
            {switches.swap ? (
            <Button
              label={t('weeklyTimes.nextMonth.swap')}
              variant="secondary"
              layout="grow"
              disabled={waitUntil !== null || busy}
              onPress={() => setStep({ kind: 'replaced' })}
            />
            ) : null}
          </View>
        </View>
      ) : null}
      {!switches.remove ? null : section.leaving.length > 0 ? (
        <TextLink
          label={t('weeklyTimes.nextMonth.undo')}
          variant="muted"
          onPress={() => void act(() => actions.leaveNext([]))}
        />
      ) : !overCap && section.times.length > 1 && step.kind !== 'reduce' ? (
        <TextLink
          label={t('weeklyTimes.nextMonth.reduce')}
          variant="muted"
          onPress={() => {
            setMarked([]);
            setStep({ kind: 'reduce' });
          }}
        />
      ) : null}
    </Card>
  );
}

/** The times that renew, each as the teacher set it. */
function Times({ times }: { readonly times: readonly TimeRequestTime[] }) {
  const label = useTimeLabel();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
      {times.map((time) => (
        <Slot key={time.slotId} label={label(time)} state="selected" />
      ))}
    </View>
  );
}
