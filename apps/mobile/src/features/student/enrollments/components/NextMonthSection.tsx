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
// Round 6: the warning chosen by the time's `acceptedChange` (an add's line 1, a swap's new time line 8
// with its old time); under line 1, adding it again (§H 71) with the requests left (`get.requests`)
// or, with none left, the date of the next. §H 67, §H 70: each accepted swap not undone
// (`returnable`) offers «الرجوع إلى [القديم]» as the main action, before the quiet «إزالة موعد»; its
// confirm says what it does (R2) and sends a keyed `next_return`; the old time gone says R5, a
// removal while the return is open R6; the swap a return undid reads R4.
// 006:T050's rest (the frame «تجديد اشتراك مسار الحفظ»): «تجديد الاشتراك», that the subscription renews
// with these times, «مواعيدك الأسبوعية» as a list, «لإضافة موعد أو تبديله أرسل طلبًا …» while a request can
// be sent, then this month, the session's price and «الشهر القادم» as rows (in place of the one price
// line). The removal stays the quiet link (FR-779), and nothing is paid here: the renewal opens as an
// enrollment of its own. The teacher is named by the student's own gender. «ينتهي شهرك … {date}.» is the
// server's `monthEndsAt` (006:T047), in the student's zone; with none sent, no line.
import type { MoneyAmount, TimeRequestNextMonthOutput, TimeRequestTime } from '@ijazah/contracts';
import { secondsUntil } from '@ijazah/time/calendar';
import { useState } from 'react';
import { View } from 'react-native';

import {
  Banner,
  Button,
  Card,
  CheckRow,
  List,
  ListRow,
  Slot,
  Summary,
  Text,
  TextLink,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters, formatMoney } from '../../../../lib/formatters';
import {
  type OptionsOf,
  requestRefusalOf,
  useNextMonth,
  useTimeOptions,
  useTimeRequest,
  useTimeRequestActions,
  useWeeklySwitches,
} from '../time-requests';
import { type TeacherClock, ZoneNote } from '../../../shared/room/components/ZoneLines';
import { NotLoaded } from '../../../shared/states';
import { TimeOptions, useTimeLabel } from './TimeOptions';

/** What the section is doing: reading, choosing times to leave or keep, or a request's steps. */
type Step =
  | { readonly kind: 'idle' }
  | { readonly kind: 'reduce' }
  | { readonly kind: 'replaced' }
  | { readonly kind: 'propose'; readonly of: Exclude<OptionsOf, { kind: 'swap' }> }
  | { readonly kind: 'return'; readonly of: Returnable };

/** An accepted next-month swap the student may go back from. */
type Returnable = NonNullable<TimeRequestNextMonthOutput['returnable']>[number];

export function NextMonthSection({
  enrollmentId,
  zone,
  clock,
}: {
  readonly enrollmentId: string;
  /** The student's zone, for the wait's date. */
  readonly zone: string;
  /** 002:T266: a session of the enrollment, which carries the teacher's zone the times are in. */
  readonly clock?: TeacherClock | undefined;
}) {
  const section = useNextMonth(enrollmentId, true).data;
  if (section?.shown !== true) return null;
  return <Section enrollmentId={enrollmentId} section={section} zone={zone} clock={clock} />;
}

function Section({
  enrollmentId,
  section,
  zone,
  clock,
}: {
  readonly enrollmentId: string;
  readonly section: TimeRequestNextMonthOutput;
  readonly zone: string;
  readonly clock: TeacherClock | undefined;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const label = useTimeLabel();
  const gender = useMe().data?.gender ?? 'male';
  const requests = useTimeRequest(enrollmentId, true).data;
  const actions = useTimeRequestActions(enrollmentId);
  const switches = useWeeklySwitches();
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [marked, setMarked] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const options = useTimeOptions(enrollmentId, step.kind === 'propose' ? step.of : null);
  const overCap = section.times.length > section.cap;
  // 006:T060 (FR-808): in the student's own currency. 006:T075: never in pounds, so the amounts are
  // drawn only where the server answers them in it.
  const money = (amount: MoneyAmount) => formatMoney(amount, locale);

  async function act(
    send: () => Promise<unknown>,
    causes?: Readonly<Record<string, ErrorMessage>>,
  ): Promise<void> {
    setBusy(true);
    setFailure(null);
    try {
      await send();
      setStep({ kind: 'idle' });
      setMarked([]);
    } catch (caught: unknown) {
      setFailure(requestRefusalOf(caught, (instant) => format.date(instant, zone), causes));
    } finally {
      setBusy(false);
    }
  }

  const toggle = (slotId: string) =>
    setMarked(
      marked.includes(slotId) ? marked.filter((one) => one !== slotId) : [...marked, slotId],
    );
  /** Above the cap the student marks the times he keeps; else the times that leave. */
  const leavingOf = (): readonly string[] =>
    overCap
      ? [
          ...section.leaving,
          ...section.times
            .filter(({ slotId }) => !marked.includes(slotId))
            .map(({ slotId }) => slotId),
        ]
      : [...section.leaving, ...marked];
  // Finding 3 (a1), §H 65: a time an accepted next-month request brought (`acceptedChange`) may
  // leave too, which is final, said before the confirm by its kind (§H 66, §H 69).
  const leavingNow = section.times.filter(
    ({ slotId }) => !section.leaving.includes(slotId) && leavingOf().includes(slotId),
  );
  const addLeaving = leavingNow.some(({ acceptedChange }) => acceptedChange?.kind === 'next_add');
  const swapsLeaving = leavingNow.flatMap(({ acceptedChange }) =>
    acceptedChange?.kind === 'next_swap' && acceptedChange.replaced !== null
      ? [acceptedChange.replaced]
      : [],
  );
  // PR #167 r1 Major 1 (§H 67): a time swapped away by a swap whose new time he removed stays leaving
  // (the server keeps it); only the return request brings it back, so the take-back never offers it
  // and the reduced line does not count it.
  const swappedAway = (section.undone ?? []).flatMap(({ cause, replaced }) =>
    cause === 'removed_by_student' && replaced !== null ? [replaced.slotId] : [],
  );
  const takenBack = section.leaving.filter((slotId) => !swappedAway.includes(slotId));
  const keptLeaving = section.leaving.filter((slotId) => swappedAway.includes(slotId));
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
  const returnable =
    switches.swap && section.sendable && requests?.open === null && !overCap
      ? (section.returnable ?? [])
      : [];

  return (
    <Card variant="surface">
      <Text variant="headline">{t('weeklyTimes.nextMonth.title')}</Text>
      {section.monthEndsAt == null ? null : (
        <Text tone="muted">
          {t('weeklyTimes.nextMonth.monthEnds', {
            ended: secondsUntil(section.monthEndsAt, new Date()) === 0 ? 'yes' : 'no',
            date: format.weekdayDate(section.monthEndsAt, zone),
            gender,
          })}
        </Text>
      )}
      {overCap ? (
        <Text variant="callout" tone="warning">
          {t('weeklyTimes.nextMonth.capLowered', { cap: section.cap })}
        </Text>
      ) : (
        <Text tone="muted">{t('weeklyTimes.nextMonth.intro', { gender })}</Text>
      )}
      <Text variant="callout" weight="medium">
        {t('weeklyTimes.nextMonth.renewing')}
      </Text>
      <ZoneNote clock={clock} viewerZone={zone} />
      {overCap || step.kind === 'reduce' ? (
        <View style={{ gap: tokens.space['1'] }}>
          {step.kind === 'reduce' ? (
            <Text variant="caption" tone="muted">
              {t('weeklyTimes.nextMonth.reduceTitle')}
            </Text>
          ) : null}
          <List>
            {section.times.map((time) => (
              <CheckRow
                key={time.slotId}
                label={label(time)}
                checked={marked.includes(time.slotId)}
                onChange={() => toggle(time.slotId)}
              />
            ))}
          </List>
          {addLeaving ? (
            <>
              <Text variant="caption" tone="warning">
                {t('weeklyTimes.nextMonth.nextOnlyFinal')}
              </Text>
              <AddAgain
                gender={gender}
                requests={requests?.requests}
                waitUntil={waitUntil}
                dateOf={(instant) => format.date(instant, zone)}
              />
            </>
          ) : null}
          {swapsLeaving.map((old) => (
            <Text key={old.slotId} variant="caption" tone="warning">
              {t('weeklyTimes.nextMonth.nextOnlyFinalSwap', { old: label(old) })}
            </Text>
          ))}
          <Button
            label={t(
              overCap ? 'weeklyTimes.nextMonth.keepConfirm' : 'weeklyTimes.nextMonth.reduceConfirm',
            )}
            layout="block"
            loading={busy}
            disabled={!choiceValid}
            onPress={() =>
              void act(() => actions.leaveNext(leavingOf()), {
                time_request_open: { key: 'weeklyTimes.nextMonth.returnOpen' },
              })
            }
          />
        </View>
      ) : (
        <Times times={section.times} />
      )}
      {canRequest ? (
        <Text variant="caption" tone="muted">
          {t('weeklyTimes.nextMonth.requestHint', {
            of: switches.add && switches.swap ? 'both' : switches.add ? 'add' : 'swap',
            gender,
          })}
        </Text>
      ) : null}
      {returnable.map((swap) =>
        step.kind === 'return' && step.of.requestId === swap.requestId ? (
          <View key={swap.requestId} style={{ gap: tokens.space['2'] }}>
            <Text variant="callout">
              {t('weeklyTimes.nextMonth.returnNote', {
                old: label(swap.from),
                new: label(swap.to),
                gender,
              })}
            </Text>
            <Button
              label={t('common.action.confirm')}
              layout="block"
              loading={busy}
              onPress={() =>
                void act(() => actions.sendReturn(swap.requestId, swap.from.slotId), {
                  swap_time_not_offered: {
                    key: 'weeklyTimes.nextMonth.returnOldGone',
                    values: { old: label(swap.from), gender },
                  },
                })
              }
            />
            <TextLink
              label={t('common.action.cancel')}
              variant="muted"
              onPress={() => setStep({ kind: 'idle' })}
            />
          </View>
        ) : (
          <Button
            key={swap.requestId}
            label={t('weeklyTimes.nextMonth.returnTo', { old: label(swap.from) })}
            layout="block"
            disabled={waitUntil !== null || busy}
            onPress={() => setStep({ kind: 'return', of: swap })}
          />
        ),
      )}
      {(section.undone ?? []).map((change) => (
        <Text key={change.requestId} variant="callout" tone="muted">
          {change.replaced === null
            ? t('weeklyTimes.nextMonth.undoneAdd', { new: label(change.proposed) })
            : t(
                change.cause === 'returned_by_request'
                  ? 'weeklyTimes.nextMonth.returnAccepted'
                  : 'weeklyTimes.nextMonth.undoneSwap',
                { new: label(change.proposed), old: label(change.replaced), gender },
              )}
        </Text>
      ))}
      {takenBack.length === 0 ? null : (
        <Text variant="callout" tone="muted">
          {t('weeklyTimes.nextMonth.reduced', {
            from: section.times.length + takenBack.length,
            to: section.times.length,
          })}
        </Text>
      )}
      {section.current?.total === undefined ||
      section.next?.unit === undefined ||
      section.next.total === undefined ? null : (
        <Summary
          rows={[
            {
              label: t('weeklyTimes.nextMonth.thisMonth'),
              value: t('weeklyTimes.nextMonth.monthAmount', {
                count: section.current.sessionCount,
                total: money(section.current.total),
              }),
            },
            {
              label: t('weeklyTimes.nextMonth.sessionPrice'),
              value: money(section.next.unit),
            },
            {
              label: t('weeklyTimes.nextMonth.nextMonth'),
              value: t('weeklyTimes.nextMonth.monthAmount', {
                count: section.next.sessionCount,
                total: money(section.next.total),
              }),
              kind: 'total',
            },
          ]}
        />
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
                  setStep({
                    kind: 'propose',
                    of: { kind: 'next_swap', replacedSlotId: time.slotId },
                  })
                }
              />
            ))}
          </View>
        </View>
      ) : null}
      {step.kind !== 'propose' ? null : options.data === undefined ? (
        <NotLoaded
          failed={options.isError}
          error={options.error}
          onRetry={() => void options.refetch()}
        />
      ) : (
        <TimeOptions
          times={options.data.times}
          onChoose={(slotId) => void act(() => actions.sendNext(step.of, slotId))}
        />
      )}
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
      {!switches.remove ? null : takenBack.length > 0 ? (
        <TextLink
          label={t('weeklyTimes.nextMonth.undo')}
          variant="muted"
          onPress={() => void act(() => actions.leaveNext(keptLeaving))}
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

/**
 * §H 71: adding the time again takes a new request: the requests left of the total, or with none
 * left the date of the next (`nextAllowedAt`); nothing from a server that sends no count.
 */
function AddAgain({
  gender,
  requests,
  waitUntil,
  dateOf,
}: {
  readonly gender: 'female' | 'male';
  readonly requests: { readonly left: number; readonly total: number } | undefined;
  readonly waitUntil: string | null;
  readonly dateOf: (instant: string) => string;
}) {
  const t = useT();
  if (requests === undefined) return null;
  if (requests.left > 0) {
    return (
      <Text variant="caption" tone="muted">
        {t('weeklyTimes.nextMonth.addAgain', {
          left: requests.left,
          total: requests.total,
          gender,
        })}
      </Text>
    );
  }
  return waitUntil === null ? null : (
    <Text variant="caption" tone="muted">
      {t('weeklyTimes.nextMonth.addAgainWait', { date: dateOf(waitUntil), gender })}
    </Text>
  );
}

/** The times that renew, each as the teacher set it. */
function Times({ times }: { readonly times: readonly TimeRequestTime[] }) {
  const label = useTimeLabel();
  return (
    <List>
      {times.map((time) => (
        <ListRow key={time.slotId} label={label(time)} />
      ))}
    </List>
  );
}
