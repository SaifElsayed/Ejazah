// 006:T031 (B-FA; FR-735, FR-736, FR-759; the conflict check's §2.8; the owner's Q-1 (a), Q-2 (c),
// Q-12 (a), Q-f6 of 2026-12-01): the free offer's two 3-step dialogs, on the design system's `Dialog`
// and `Steps`.
//
// Each is: a confirm, then the typed word in the panel's language («تشغيل» / "turn on", «إيقاف» /
// "turn off"; the server takes either language's, Q-f6), then the window stating what happens with the
// numbers in force now (the track's count, days between two and daily cap, each 0 as «no limit», and
// its fee; read from `settings.list` while the dialog is open). Only the last step sends.
//
// The turn-on's confirm step chooses the period: the owner's three named radio buttons, each with its
// dated example line from today, and N, its days (1 to 365), for the two modes that have them; and
// the optional end date, the last Cairo day the offer is on (Q-1 (a)), today or later. Its window
// names the period and the end date chosen, and warns that a fee of 0 is refused (Q-12 (a)).
//
// Each key is minted when the dialog opens, so a retry after a lost answer is the same act, sent once
// per press. A refusal is said in place by its cause (`startFailure`, `endFailure`); on success the
// dialog closes and the list is read again.
//
// 006:T033 (B-FA; FR-763; «وأي زرار يتحط معاهم يبقى نفس النظام»): the steps' pieces (`STEP_KEYS`,
// `useStepped`, `actionsOf`, `WordStep`, `Line`, `Refused`) are exported, so the settings page's
// top switches take the same 3 steps (`settings/SwitchDialog.tsx`).
import { FREE_OFFER_PERIOD_DAYS_MAX, type FreeOfferPeriodMode } from '@ijazah/contracts/admin';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import {
  Banner,
  Choice,
  ChoiceGroup,
  Dialog,
  Field,
  Icon,
  IconTile,
  Input,
  Steps,
} from '../../design/components';
import { type MessageKey, useLocale, useT } from '../../i18n';
import type { ErrorMessage } from '../../lib/error-message';
import { dayMonthYear, formatDollars } from '../../lib/format';
import { FALLBACK_TIME_ZONE, panelTimeZone, todayIn } from '../../lib/zone';
import { mintIdempotencyKey } from '../_shared/idempotency-key';
import {
  endFailure,
  limitText,
  PERIOD_LABEL,
  PERIOD_MODES,
  periodExample,
  startFailure,
  TRACK_LABEL,
  TYPED_WORD,
} from './free-offer-words';
import {
  type FreeOfferStart,
  type FreeOfferTrack,
  useFreeOfferActions,
  useFreeOfferNumbers,
} from './queries';

/** The days an example uses before a valid N is typed, and the field's first value. */
const DEFAULT_DAYS = 30;

export const STEP_KEYS: readonly MessageKey[] = [
  'admin.freeOffers.dialog.steps.confirm',
  'admin.freeOffers.dialog.steps.word',
  'admin.freeOffers.dialog.steps.effect',
];

/** N as typed: a whole number from 1 to 365, or undefined. */
function daysOf(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const days = Number(trimmed);
  return days >= 1 && days <= FREE_OFFER_PERIOD_DAYS_MAX ? days : undefined;
}

export function Line({
  text,
  icon = 'info',
}: {
  readonly text: string;
  readonly icon?: 'info' | 'triangle-alert';
}) {
  return (
    <p className="row row--top gap-2 text-callout">
      <Icon name={icon} size="sm" />
      <span>{text}</span>
    </p>
  );
}

/** The track's numbers in force now, each 0 as «no limit», and its two fees. */
function NumbersNow({ track }: { readonly track: FreeOfferTrack }) {
  const t = useT();
  const locale = useLocale();
  const { numbers, failed } = useFreeOfferNumbers(track, true);
  const lines: string[] = [];
  if (numbers.count !== undefined) {
    lines.push(t('admin.freeOffers.dialog.numbers.count', { value: numbers.count }));
  }
  if (numbers.everyDays !== undefined) {
    lines.push(
      t('admin.freeOffers.dialog.numbers.every', {
        value: limitText(t, numbers.everyDays, 'days'),
      }),
    );
  }
  if (numbers.dailyCap !== undefined) {
    lines.push(
      t('admin.freeOffers.dialog.numbers.cap', {
        value: limitText(t, numbers.dailyCap, 'count'),
      }),
    );
  }
  const { egypt_usd_cents, abroad_usd_cents } = numbers;
  if (egypt_usd_cents !== undefined && abroad_usd_cents !== undefined) {
    lines.push(
      t('admin.freeOffers.dialog.numbers.fee', {
        egypt: formatDollars(egypt_usd_cents, locale),
        abroad: formatDollars(abroad_usd_cents, locale),
      }),
    );
  }
  return (
    <section className="section">
      <h3 className="group-label">{t('admin.freeOffers.dialog.numbersTitle')}</h3>
      {failed ? <Line text={t('admin.freeOffers.dialog.numbers.notRead')} /> : null}
      {lines.map((line) => (
        <Line key={line} text={line} />
      ))}
      {[egypt_usd_cents, abroad_usd_cents].some(
        (price_usd_cents) => price_usd_cents !== undefined && Number(price_usd_cents) === 0,
      ) ? (
        <Banner icon={{ name: 'triangle-alert' }} tone="warning">
          {t('admin.freeOffers.dialog.feeUnset')}
        </Banner>
      ) : null}
    </section>
  );
}

/** The typed word's field, the word in the panel's language. */
export function WordStep({
  word,
  typed,
  onType,
}: {
  readonly word: string;
  readonly typed: string;
  readonly onType: (next: string) => void;
}) {
  const t = useT();
  return (
    <Field label={t('admin.freeOffers.dialog.wordLabel', { word })}>
      <Input value={typed} onChangeText={onType} />
    </Field>
  );
}

export function Refused({ failure }: { readonly failure: ErrorMessage | null }) {
  const t = useT();
  return failure === null ? null : (
    <Banner icon={{ name: 'alert-circle' }} tone="danger">
      {t(failure.key, failure.values)}
    </Banner>
  );
}

export interface Stepped {
  readonly step: number;
  readonly back: () => void;
  readonly next: () => void;
}

export function useStepped(): Stepped {
  const [step, setStep] = useState(0);
  return {
    step,
    back: () => setStep((at) => Math.max(0, at - 1)),
    next: () => setStep((at) => Math.min(STEP_KEYS.length - 1, at + 1)),
  };
}

/** The actions of a step: the cancel or the back first, then the next or the act. */
export function actionsOf(
  t: ReturnType<typeof useT>,
  stepped: Stepped,
  {
    canNext,
    pending,
    onClose,
    act,
  }: {
    readonly canNext: boolean;
    readonly pending: boolean;
    readonly onClose: () => void;
    readonly act: {
      readonly label: string;
      readonly danger: boolean;
      readonly onPress: () => void;
    };
  },
) {
  const last = stepped.step === STEP_KEYS.length - 1;
  const first =
    stepped.step === 0
      ? { label: t('admin.dialogs.confirm.common.cancel'), onPress: onClose }
      : { label: t('admin.freeOffers.dialog.back'), onPress: stepped.back };
  return [
    { ...first, variant: 'secondary' as const, disabled: pending },
    last
      ? {
          label: act.label,
          variant: act.danger ? ('danger' as const) : ('primary' as const),
          disabled: pending,
          loading: pending,
          onPress: act.onPress,
        }
      : {
          label: t('admin.freeOffers.dialog.next'),
          variant: 'primary' as const,
          disabled: !canNext,
          onPress: stepped.next,
        },
  ];
}

export interface FreeOfferDialogProps {
  readonly track: FreeOfferTrack;
  readonly onClose: () => void;
}

export function TurnOnDialog({ track, onClose }: FreeOfferDialogProps) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const actions = useFreeOfferActions();
  const stepped = useStepped();
  const [idempotencyKey] = useState(mintIdempotencyKey);
  const [now] = useState(() => new Date());
  const [mode, setMode] = useState<FreeOfferPeriodMode>('same_day_for_all');
  const [daysText, setDaysText] = useState(String(DEFAULT_DAYS));
  const [endsOn, setEndsOn] = useState('');
  const [typed, setTyped] = useState('');
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const send = useMutation({ mutationFn: (input: FreeOfferStart) => actions.start(input) });

  const days = daysOf(daysText);
  const exampleDays = days ?? DEFAULT_DAYS;
  const word = t(TYPED_WORD.start);
  const trackName = t(TRACK_LABEL[track]);
  const endsOnValid = endsOn === '' || endsOn >= todayIn(FALLBACK_TIME_ZONE, now);
  const periodValid = mode === 'none' || days !== undefined;
  const canNext = stepped.step === 0 ? periodValid && endsOnValid : typed.trim() === word;
  const period: FreeOfferStart['period'] =
    mode === 'none' || days === undefined ? { mode: 'none' } : { mode, days };
  const periodText =
    mode === 'none'
      ? t(PERIOD_LABEL.none)
      : `${t(PERIOD_LABEL[mode])} · ${t('admin.freeOffers.list.periodDays', { days: exampleDays })}`;

  return (
    <Dialog
      open
      title={t('admin.freeOffers.dialog.turnOn.title', { track: trackName })}
      leading={<IconTile icon={{ name: 'award' }} tone="primary" />}
      note={t('admin.freeOffers.dialog.turnOn.footer')}
      actions={actionsOf(t, stepped, {
        canNext,
        pending: send.isPending,
        onClose,
        act: {
          label: t('admin.freeOffers.dialog.turnOn.confirm'),
          danger: false,
          onPress: () => {
            setFailure(null);
            send.mutate(
              {
                track,
                confirmation: word as FreeOfferStart['confirmation'],
                period,
                ...(endsOn === '' ? {} : { endsOn }),
                idempotencyKey,
              },
              { onSuccess: onClose, onError: (error) => setFailure(startFailure(error)) },
            );
          },
        },
      })}
    >
      <Steps steps={STEP_KEYS.map((key) => t(key))} current={stepped.step} />
      {stepped.step === 0 ? (
        <>
          <p className="text-callout">{t('admin.freeOffers.dialog.turnOn.lede')}</p>
          <ChoiceGroup legend={t('admin.freeOffers.period.legend')}>
            {PERIOD_MODES.map((each) => (
              <div key={each} className="stack gap-1">
                <Choice
                  label={t(PERIOD_LABEL[each])}
                  selected={mode === each}
                  onPress={() => setMode(each)}
                />
                <p className="text-caption tone-muted">
                  {periodExample(t, locale, zone, each, exampleDays, now)}
                </p>
              </div>
            ))}
          </ChoiceGroup>
          {mode === 'none' ? null : (
            <Field label={t('admin.freeOffers.period.daysLabel')}>
              <Input value={daysText} onChangeText={setDaysText} keyboard="numeric" ltr />
            </Field>
          )}
          <Field
            label={t('admin.freeOffers.endsOnField.label')}
            hint={t('admin.freeOffers.endsOnField.hint')}
          >
            <Input value={endsOn} onChangeText={setEndsOn} keyboard="date" error={!endsOnValid} />
          </Field>
        </>
      ) : null}
      {stepped.step === 1 ? <WordStep word={word} typed={typed} onType={setTyped} /> : null}
      {stepped.step === 2 ? (
        <>
          <NumbersNow track={track} />
          <section className="section">
            <h3 className="group-label">{t('admin.dialogs.confirm.common.effectsTitle')}</h3>
            <Line text={t('admin.freeOffers.dialog.turnOn.period', { period: periodText })} />
            <Line
              text={
                endsOn === ''
                  ? t('admin.freeOffers.noEndDate')
                  : t('admin.freeOffers.dialog.turnOn.endsOn', {
                      date: dayMonthYear(endsOn, locale, FALLBACK_TIME_ZONE),
                    })
              }
            />
            <Line text={t('admin.freeOffers.dialog.turnOn.effect.book')} />
            <Line text={t('admin.freeOffers.dialog.turnOn.effect.live')} />
            <Line text={t('admin.freeOffers.dialog.turnOn.effect.fresh')} />
          </section>
          <Refused failure={failure} />
        </>
      ) : null}
    </Dialog>
  );
}

export function TurnOffDialog({ track, onClose }: FreeOfferDialogProps) {
  const t = useT();
  const actions = useFreeOfferActions();
  const stepped = useStepped();
  const [idempotencyKey] = useState(mintIdempotencyKey);
  const [typed, setTyped] = useState('');
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const send = useMutation({
    mutationFn: (confirmation: string) =>
      actions.end({
        track,
        confirmation: confirmation as Parameters<typeof actions.end>[0]['confirmation'],
        idempotencyKey,
      }),
  });
  const word = t(TYPED_WORD.end);
  const canNext = stepped.step === 0 || typed.trim() === word;
  return (
    <Dialog
      open
      title={t('admin.freeOffers.dialog.turnOff.title', { track: t(TRACK_LABEL[track]) })}
      leading={<IconTile icon={{ name: 'ban' }} tone="danger" />}
      note={t('admin.freeOffers.dialog.turnOff.footer')}
      actions={actionsOf(t, stepped, {
        canNext,
        pending: send.isPending,
        onClose,
        act: {
          label: t('admin.freeOffers.dialog.turnOff.confirm'),
          danger: true,
          onPress: () => {
            setFailure(null);
            send.mutate(word, {
              onSuccess: onClose,
              onError: (error) => setFailure(endFailure(error)),
            });
          },
        },
      })}
    >
      <Steps steps={STEP_KEYS.map((key) => t(key))} current={stepped.step} />
      {stepped.step === 0 ? (
        <p className="text-callout">{t('admin.freeOffers.dialog.turnOff.lede')}</p>
      ) : null}
      {stepped.step === 1 ? <WordStep word={word} typed={typed} onType={setTyped} /> : null}
      {stepped.step === 2 ? (
        <>
          <NumbersNow track={track} />
          <section className="section">
            <h3 className="group-label">{t('admin.dialogs.confirm.common.effectsTitle')}</h3>
            <Line text={t('admin.freeOffers.dialog.turnOff.effect.book')} />
            <Line text={t('admin.freeOffers.dialog.turnOff.effect.kept')} />
            <Line text={t('admin.freeOffers.dialog.turnOff.effect.fresh')} />
          </section>
          <Refused failure={failure} />
        </>
      ) : null}
    </Dialog>
  );
}
