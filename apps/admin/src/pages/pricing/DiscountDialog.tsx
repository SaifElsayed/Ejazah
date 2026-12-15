// 006:T065 (FR-810, FR-814, FR-817; SRS DEC-150, DEC-153; ADR 0031 D7): a new discount for a country, or
// the one that takes another's place, in two steps: its terms, then a review of what they do with the
// reason. One the platform bears alone has its two limits, and the review shows «أقصى ما ستدفعه الإدارة»
// as the server works it out; it is not confirmed as turned on until that amount was shown and checked,
// and the amount goes back with it (the server refuses any other, `most_not_shown`). A discount kept off
// shows the amount and asks for no check: the turn-on asks then.
import {
  DISCOUNT_ADDITION_MAX_PIASTERS,
  DISCOUNT_SUBSCRIPTIONS_MAX,
  type DiscountItem,
} from '@ijazah/contracts/admin';
import { piasters } from '@ijazah/money';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import {
  Banner,
  CheckRow,
  Choice,
  ChoiceGroup,
  Dialog,
  Field,
  IconTile,
  Input,
  KeyValue,
  Skeleton,
  Steps,
} from '../../design/components';
import { useLocale, useT } from '../../i18n';
import { calendarDateOfDayField, dayFieldText } from '../../lib/day-field';
import type { ErrorMessage } from '../../lib/error-message';
import { cityName, formatPounds } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { wallClockOf } from '../outages/wall-clock';
import { Effects, reasonOf, ReasonField, Refusal } from './ActDialog';
import { CountryChoice } from './CountryChoice';
import {
  additionOf,
  type DiscountDraft,
  draftOfDiscount,
  EXPLANATION_MAX_LENGTH,
  NEW_DISCOUNT,
  percentOf,
  subscriptionsOf,
  termsOf,
} from './discount-form';
import { MostToPay } from './MostToPay';
import { useDiscountMost, usePricingActions } from './queries';
import { BEARER, discountFailure, discountName } from './words';

const BEARERS = ['teacher_and_platform', 'platform'] as const;

export function DiscountDialog({
  replaced,
  onClose,
}: {
  /** The current discount the new one takes the place of; absent for a new one. */
  readonly replaced?: DiscountItem;
  readonly onClose: () => void;
}) {
  const t = useT();
  const actions = usePricingActions();
  const [zone] = useState(panelTimeZone);
  const [country, setCountry] = useState<string | undefined>(replaced?.countryCode);
  const [draft, setDraft] = useState<DiscountDraft>(() =>
    replaced === undefined ? NEW_DISCOUNT : draftOfDiscount(replaced, zone, new Date()),
  );
  const [reviewing, setReviewing] = useState(false);
  const [typedReason, setTypedReason] = useState('');
  const [seen, setSeen] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);

  const terms = termsOf(draft, zone);
  const whole = terms !== undefined && country !== undefined;
  const most = useDiscountMost(
    reviewing && terms?.bearer === 'platform'
      ? {
          maxSubscriptions: terms.maxSubscriptions,
          maxAddition_piasters: terms.maxAddition_piasters,
        }
      : null,
  );
  const most_piasters = most.data?.most_piasters;
  const reason = reasonOf(typedReason);
  // A platform-borne discount waits for the amount, and turned on, for its check.
  const told =
    terms?.bearer !== 'platform' || (most_piasters !== undefined && (seen || !terms.enabled));
  const ready = whole && told && reason !== undefined;

  const save = useMutation({
    mutationFn: async (): Promise<unknown> => {
      if (terms === undefined || country === undefined || reason === undefined) {
        throw new Error('The discount is not whole');
      }
      const sent =
        terms.bearer === 'platform' && terms.enabled && most_piasters !== undefined
          ? { ...terms, shownMost_piasters: most_piasters }
          : terms;
      return replaced === undefined
        ? actions.createDiscount({ countryCode: country, terms: sent, reason })
        : actions.replaceDiscount({ discountId: replaced.discountId, terms: sent, reason });
    },
  });

  const act = replaced === undefined ? 'create' : 'replace';
  const title =
    replaced === undefined
      ? t('admin.pricing.discounts.create.title')
      : t('admin.pricing.discounts.replace.title', { discount: discountName(replaced, t) });

  return (
    <Dialog
      open
      title={title}
      leading={<IconTile icon={{ name: 'pencil' }} tone="primary" />}
      {...(reviewing ? { note: t('admin.dialogs.confirm.common.footer') } : {})}
      actions={[
        reviewing
          ? {
              label: t('admin.pricing.discounts.form.back'),
              variant: 'secondary',
              disabled: save.isPending,
              onPress: () => {
                // The limits may change: the amount is shown and checked again.
                setSeen(false);
                setFailure(undefined);
                setReviewing(false);
              },
            }
          : {
              label: t('admin.dialogs.confirm.common.cancel'),
              variant: 'secondary',
              onPress: onClose,
            },
        reviewing
          ? {
              label: t(`admin.pricing.discounts.${act}.confirm`),
              disabled: !ready,
              loading: save.isPending,
              onPress: () => {
                if (!ready) return;
                setFailure(undefined);
                save.mutate(undefined, {
                  onSuccess: onClose,
                  onError: (error) => setFailure(discountFailure(error)),
                });
              },
            }
          : {
              label: t('admin.pricing.discounts.form.next'),
              disabled: !whole,
              onPress: () => setReviewing(true),
            },
      ]}
    >
      <Steps
        steps={[
          t('admin.pricing.discounts.form.steps.terms'),
          t('admin.pricing.discounts.form.steps.review'),
        ]}
        current={reviewing ? 1 : 0}
      />
      {reviewing ? (
        <>
          {replaced === undefined && country !== undefined ? (
            <KeyValue
              items={[
                {
                  label: t('admin.pricing.parts.discounts'),
                  value: discountName({ countryCode: country, percent: terms?.percent ?? 0 }, t),
                },
                {
                  label: t('admin.pricing.discounts.fields.bearer'),
                  value: t(BEARER[draft.bearer]),
                },
              ]}
            />
          ) : null}
          {terms?.bearer !== 'platform' ? null : most_piasters !== undefined ? (
            <MostToPay
              most_piasters={piasters(most_piasters)}
              {...(terms.enabled ? { seen, onSeen: setSeen } : {})}
            />
          ) : most.isError ? (
            <Banner icon={{ name: 'alert-circle' }} tone="danger">
              {t('admin.pricing.discounts.mostFailed')}
            </Banner>
          ) : (
            <Skeleton shape="block" />
          )}
          <Effects
            lines={[
              t(`admin.pricing.discounts.${act}.effect`),
              ...(draft.enabled ? [] : [t('admin.pricing.discounts.savedOff')]),
            ]}
          />
          <ReasonField
            label={t('admin.pricing.discounts.reasonLabel')}
            value={typedReason}
            onChange={setTypedReason}
          />
          <Refusal failure={failure} />
        </>
      ) : (
        <>
          {replaced === undefined ? (
            <CountryChoice
              legend={t('admin.pricing.discounts.form.country')}
              value={country}
              onChange={setCountry}
            />
          ) : null}
          <TermsFields
            draft={draft}
            zone={zone}
            onChange={(part) => setDraft((now) => ({ ...now, ...part }))}
          />
        </>
      )}
    </Dialog>
  );
}

/** An error's words once the field holds something it does not take. */
const refusedWhen = (refused: boolean, words: string) => (refused ? { error: words } : {});

function TermsFields({
  draft,
  zone,
  onChange,
}: {
  readonly draft: DiscountDraft;
  readonly zone: string;
  readonly onChange: (part: Partial<DiscountDraft>) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const typed = (text: string) => text.trim() !== '';
  const tooLong = (text: string) =>
    refusedWhen(
      text.trim().length > EXPLANATION_MAX_LENGTH,
      t('admin.pricing.discounts.form.explanationTooLong', { max: EXPLANATION_MAX_LENGTH }),
    );
  return (
    <>
      <Field
        label={t('admin.pricing.discounts.form.percent')}
        hint={t('admin.pricing.discounts.form.percentHint')}
        {...refusedWhen(
          typed(draft.percent) && percentOf(draft) === undefined,
          t('admin.pricing.discounts.form.percentInvalid'),
        )}
      >
        <Input
          value={draft.percent}
          onChangeText={(percent) => onChange({ percent })}
          keyboard="numeric"
          ltr
        />
      </Field>
      <ChoiceGroup legend={t('admin.pricing.discounts.form.bearerLegend')}>
        {BEARERS.map((bearer) => (
          <div key={bearer} className="stack gap-1">
            <Choice
              label={t(BEARER[bearer])}
              selected={draft.bearer === bearer}
              onPress={() => onChange({ bearer })}
            />
            <p className="text-caption tone-muted">
              {t(`admin.pricing.discounts.form.bearerHint.${bearer}`)}
            </p>
          </div>
        ))}
      </ChoiceGroup>
      {draft.bearer === 'platform' ? (
        <>
          <Field
            label={t('admin.pricing.discounts.form.maxSubscriptions')}
            hint={t('admin.pricing.discounts.form.maxSubscriptionsHint')}
            {...refusedWhen(
              typed(draft.maxSubscriptions) && subscriptionsOf(draft) === undefined,
              t('admin.pricing.discounts.form.maxSubscriptionsInvalid', {
                max: DISCOUNT_SUBSCRIPTIONS_MAX,
              }),
            )}
          >
            <Input
              value={draft.maxSubscriptions}
              onChangeText={(maxSubscriptions) => onChange({ maxSubscriptions })}
              keyboard="numeric"
              ltr
            />
          </Field>
          <Field
            label={t('admin.pricing.discounts.form.maxAddition')}
            hint={t('admin.pricing.discounts.form.maxAdditionHint')}
            {...refusedWhen(
              typed(draft.maxAddition) && additionOf(draft) === undefined,
              t('admin.pricing.discounts.form.maxAdditionInvalid', {
                max: formatPounds(piasters(DISCOUNT_ADDITION_MAX_PIASTERS), locale),
              }),
            )}
          >
            <Input
              value={draft.maxAddition}
              onChangeText={(maxAddition) => onChange({ maxAddition })}
              ltr
            />
          </Field>
        </>
      ) : null}
      <CheckRow
        label={t('admin.pricing.discounts.form.startLater')}
        checked={draft.startsLater}
        onChange={(startsLater) => onChange({ startsLater })}
      />
      {draft.startsLater ? (
        <WallClockFields
          labels={{
            day: t('admin.pricing.discounts.form.startDate'),
            time: t('admin.pricing.discounts.form.startTime'),
          }}
          day={draft.startDay}
          time={draft.startTime}
          onDay={(startDay) => onChange({ startDay })}
          onTime={(startTime) => onChange({ startTime })}
        />
      ) : null}
      <CheckRow
        label={t('admin.pricing.discounts.form.hasEnd')}
        checked={draft.ends}
        onChange={(ends) => onChange({ ends })}
      />
      {draft.ends ? (
        <WallClockFields
          labels={{
            day: t('admin.pricing.discounts.form.endDate'),
            time: t('admin.pricing.discounts.form.endTime'),
          }}
          day={draft.endDay}
          time={draft.endTime}
          onDay={(endDay) => onChange({ endDay })}
          onTime={(endTime) => onChange({ endTime })}
        />
      ) : null}
      {draft.startsLater || draft.ends ? (
        <p className="text-caption tone-muted">
          {t('admin.pricing.discounts.form.timesIn', { city: cityName(zone, locale) })}
        </p>
      ) : null}
      <CheckRow
        label={t('admin.pricing.discounts.form.explain')}
        checked={draft.explained}
        onChange={(explained) => onChange({ explained })}
        top
      />
      {draft.explained ? (
        <>
          <Field
            label={t('admin.pricing.discounts.form.explanationAr')}
            {...tooLong(draft.explanationAr)}
          >
            <Input
              value={draft.explanationAr}
              onChangeText={(explanationAr) => onChange({ explanationAr })}
              multiline
            />
          </Field>
          <Field
            label={t('admin.pricing.discounts.form.explanationEn')}
            {...tooLong(draft.explanationEn)}
          >
            <Input
              value={draft.explanationEn}
              onChangeText={(explanationEn) => onChange({ explanationEn })}
              multiline
              ltr
            />
          </Field>
        </>
      ) : null}
      <CheckRow
        label={t('admin.pricing.discounts.form.enabled')}
        checked={draft.enabled}
        onChange={(enabled) => onChange({ enabled })}
      />
    </>
  );
}

const WHOLE_DAY = 'DD/MM/YYYY'.length;
const JUDGED_TIME = 'H:MM'.length;

/** A local day and a local time, as the outages' form takes them. */
function WallClockFields({
  labels,
  day,
  time,
  onDay,
  onTime,
}: {
  readonly labels: { readonly day: string; readonly time: string };
  readonly day: string;
  readonly time: string;
  readonly onDay: (day: string) => void;
  readonly onTime: (time: string) => void;
}) {
  const t = useT();
  return (
    <div className="grid-2 gap-3">
      <Field
        label={labels.day}
        {...refusedWhen(
          day.length === WHOLE_DAY && calendarDateOfDayField(day) === undefined,
          t('admin.applications.detail.callDateInvalid'),
        )}
      >
        <Input
          value={day}
          onChangeText={(next) => onDay(dayFieldText(next))}
          keyboard="numeric"
          placeholder={t('admin.applications.detail.callDatePlaceholder')}
        />
      </Field>
      <Field
        label={labels.time}
        {...refusedWhen(
          time.trim().length >= JUDGED_TIME && wallClockOf(time) === undefined,
          t('admin.outages.dialog.timeInvalid'),
        )}
      >
        <Input
          value={time}
          onChangeText={onTime}
          ltr
          placeholder={t('admin.outages.dialog.timePlaceholder')}
        />
      </Field>
    </div>
  );
}
