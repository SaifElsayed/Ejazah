// 006:T065 (FR-809, FR-817; ADR 0031 D8): the exchange rates, as `exchangeRates.list` answers them, a
// currency a row: the rate in force, where it came from (the source's day, or an administrator with the
// date, the reason and, 006:T072, for how many days), the source's last one, the one that waits for a decision with how far it moved,
// and how long since a new one when it is late. Those that wait come first, then the late ones, so
// what needs an administrator is not below the fold; 002:T286 (SRS DEC-200): and above the table, in plain
// words, each one that waits: the rate in use, the new one and how far it moved.
// The acts, each with a reason: accept or refuse the rate that waits, set one by hand, return the
// currency to the source (only from a rate set by hand). Every dialog shows the rate in force now and
// the one that follows, so a misplaced point is seen before it is confirmed; one typed far from the rate
// in force is refused by the server until it is confirmed a second time, the button saying so.
import type { ExchangeRateItem, ExchangeRateRecord } from '@ijazah/contracts/admin';
import { rateOfText } from '@ijazah/money';
import { useState } from 'react';

import { Badge, Banner, Button, DataTable, Field, Input, KeyValue } from '../../design/components';
import { UserText } from '../../i18n/UserText';
import { useLocale, useT } from '../../i18n';
import { dayMonthYear } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { ActDialog } from './ActDialog';
import { PartSection } from './PartSection';
import { useExchangeRates, usePricingActions } from './queries';
import {
  byHandText,
  currencyName,
  isFarRate,
  movedText,
  rateFailure,
  rateLine,
  staleText,
} from './words';

type RateAct = 'accept' | 'refuse' | 'setByHand' | 'returnToSource';
interface Opened {
  readonly act: RateAct;
  readonly item: ExchangeRateItem;
}

/** The contract's `exchangeRateText`, and above zero, which the server refuses too. */
const RATE = /^\d{1,8}(\.\d{1,8})?$/;

function rateTyped(typed: string): string | undefined {
  const rate = typed.trim();
  if (!RATE.test(rate)) return undefined;
  try {
    rateOfText(rate);
    return rate;
  } catch {
    return undefined;
  }
}

const needing = (item: ExchangeRateItem) => (item.waiting !== null ? 0 : item.stale ? 1 : 2);

export function RatesPart() {
  const t = useT();
  const read = useExchangeRates();
  const [opened, setOpened] = useState<Opened | null>(null);
  return (
    <PartSection part="rates" read={read}>
      {({ items }) => (
        <>
          <WaitingRates items={items} />
          <DataTable
            columns={[
              { key: 'currency', header: t('admin.pricing.rates.list.currency') },
              { key: 'inForce', header: t('admin.pricing.rates.list.inForce'), wrap: true },
              { key: 'fromSource', header: t('admin.pricing.rates.list.fromSource'), wrap: true },
              { key: 'action', header: t('admin.pricing.rates.list.action'), end: true },
            ]}
            rows={items
              .toSorted((one, other) => needing(one) - needing(other))
              .map((item) => ({
                key: item.currency,
                cells: {
                  currency: <strong>{currencyName(item.currency, t)}</strong>,
                  inForce:
                    item.inForce === null ? (
                      <Badge label={t('admin.pricing.rates.none')} tone="danger" />
                    ) : (
                      <RateCell item={item} rate={item.inForce} />
                    ),
                  fromSource: <FromSource item={item} />,
                  action: <RateActs item={item} onOpen={(act) => setOpened({ act, item })} />,
                },
              }))}
          />
          {opened === null ? null : <RateDialog {...opened} onClose={() => setOpened(null)} />}
        </>
      )}
    </PartSection>
  );
}

/** 002:T286: the rates that wait, each in one line; nothing where none does. */
function WaitingRates({ items }: { readonly items: readonly ExchangeRateItem[] }) {
  const t = useT();
  const locale = useLocale();
  const lines = items.flatMap(({ currency, inForce, waiting }) =>
    waiting === null
      ? []
      : [
          {
            currency,
            text: t('admin.pricing.rates.waitingNow.line', {
              now:
                inForce === null
                  ? t('admin.pricing.rates.none')
                  : rateLine(inForce.rate, currency, t),
              next: rateLine(waiting.rate, currency, t),
              percent: movedText(waiting.movedPercent, locale),
            }),
          },
        ],
  );
  if (lines.length === 0) return null;
  return (
    <Banner icon={{ name: 'globe' }} tone="warning">
      <span className="stack gap-2">
        <strong>{t('admin.pricing.rates.waitingNow.title', { count: lines.length })}</strong>
        {lines.map(({ currency, text }) => (
          <span key={currency}>{text}</span>
        ))}
        <span>{t('admin.pricing.rates.waitingNow.text')}</span>
      </span>
    </Banner>
  );
}

/** A rate, where it came from, and who decided it, when and why. */
function RateCell({
  item,
  rate,
}: {
  readonly item: ExchangeRateItem;
  readonly rate: ExchangeRateRecord;
}) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  return (
    <span className="stack">
      <span>{rateLine(rate.rate, item.currency, t)}</span>
      <span className="text-caption tone-muted">
        {rate.source === 'admin'
          ? byHandText(rate.decision?.decidedAt, t)
          : t('admin.pricing.rates.fromProvider', {
              // A calendar date is read in UTC: no zone moves it to another day.
              date:
                rate.sourceDate === null
                  ? dayMonthYear(rate.fetchedAt, locale, zone)
                  : dayMonthYear(rate.sourceDate, locale, 'UTC'),
            })}
      </span>
      {rate.decision === null ? null : (
        <span className="text-caption tone-muted">
          <UserText>
            {t('admin.pricing.byWhy', {
              admin: rate.decision.adminName,
              date: dayMonthYear(rate.decision.decidedAt, locale, zone),
              reason: rate.decision.reason,
            })}
          </UserText>
        </span>
      )}
    </span>
  );
}

/** The source's last rate where it is not the one in force, what waits, and how late the source is. */
function FromSource({ item }: { readonly item: ExchangeRateItem }) {
  const t = useT();
  const locale = useLocale();
  const { fromSource, inForce, waiting, stale, hoursSinceFetched } = item;
  return (
    <span className="stack gap-1">
      {fromSource === null ? (
        <span className="tone-muted">{t('admin.pricing.rates.noneFromSource')}</span>
      ) : fromSource.rateId === inForce?.rateId ? (
        <span>{rateLine(fromSource.rate, item.currency, t)}</span>
      ) : (
        <RateCell item={item} rate={fromSource} />
      )}
      {waiting === null ? null : (
        <Badge
          label={t('admin.pricing.rates.waiting', {
            percent: movedText(waiting.movedPercent, locale),
          })}
          tone="warning"
        />
      )}
      {stale && hoursSinceFetched !== null ? (
        <Badge label={staleText(hoursSinceFetched, t)} tone="danger" />
      ) : null}
    </span>
  );
}

function RateActs({
  item,
  onOpen,
}: {
  readonly item: ExchangeRateItem;
  readonly onOpen: (act: RateAct) => void;
}) {
  const t = useT();
  const acts: readonly RateAct[] = [
    ...(item.waiting === null ? [] : (['accept', 'refuse'] as const)),
    'setByHand',
    ...(item.inForce?.source === 'admin' ? (['returnToSource'] as const) : []),
  ];
  return (
    <span className="row wrap gap-2">
      {acts.map((act) => (
        <Button
          key={act}
          label={t(`admin.pricing.rates.${act}.action`)}
          accessibilityLabel={t(`admin.pricing.rates.${act}.title`, {
            currency: currencyName(item.currency, t),
          })}
          variant={act === 'accept' ? 'primary' : 'secondary'}
          onPress={() => onOpen(act)}
        />
      ))}
    </span>
  );
}

function RateDialog({ act, item, onClose }: Opened & { readonly onClose: () => void }) {
  const t = useT();
  const actions = usePricingActions();
  const [typed, setTyped] = useState('');
  /** The rate the server said is far from the one in force: sending it again confirms it. */
  const [far, setFar] = useState<string | null>(null);
  const { currency, inForce, waiting, returnRate } = item;
  const byHand = rateTyped(typed);
  const confirmsFar = byHand !== undefined && byHand === far;
  // The rate that follows, where the act names one.
  const next = {
    accept: waiting?.rate,
    refuse: inForce?.rate,
    setByHand: byHand,
    returnToSource: returnRate ?? undefined,
  }[act];

  const send = (reason: string, idempotencyKey: string): Promise<unknown> => {
    switch (act) {
      case 'setByHand':
        if (byHand === undefined) break;
        return actions
          .setRate({
            currency,
            rate: byHand,
            ...(confirmsFar ? { farConfirmed: true } : {}),
            reason,
            idempotencyKey,
          })
          .catch((error: unknown) => {
            if (isFarRate(error)) setFar(byHand);
            throw error;
          });
      case 'returnToSource':
        return actions.returnRate({ currency, reason, idempotencyKey });
      default: {
        if (waiting === null) break;
        const input = { rateId: waiting.rateId, reason, idempotencyKey };
        return act === 'accept' ? actions.acceptRate(input) : actions.refuseRate(input);
      }
    }
    return Promise.reject(new Error('The act has no rate to send'));
  };

  return (
    <ActDialog
      title={t(`admin.pricing.rates.${act}.title`, { currency: currencyName(currency, t) })}
      icon={{ name: 'refresh-cw' }}
      effects={[t(`admin.pricing.rates.${act}.effect`)]}
      reasonLabel={t('admin.pricing.rates.reasonLabel')}
      confirm={t(
        confirmsFar
          ? 'admin.pricing.rates.setByHand.confirmFar'
          : `admin.pricing.rates.${act}.confirm`,
      )}
      ready={act !== 'setByHand' || byHand !== undefined}
      send={send}
      failureOf={rateFailure}
      onClose={onClose}
    >
      {act === 'setByHand' ? (
        <Field
          label={t('admin.pricing.rates.setByHand.rateLabel')}
          hint={t('admin.pricing.rates.setByHand.rateHint')}
          {...(typed.trim() !== '' && byHand === undefined
            ? { error: t('admin.pricing.rates.setByHand.rateInvalid') }
            : {})}
        >
          <Input value={typed} onChangeText={setTyped} ltr />
        </Field>
      ) : null}
      <KeyValue
        items={[
          {
            label: t('admin.pricing.rates.now'),
            value:
              inForce === null
                ? t('admin.pricing.rates.none')
                : rateLine(inForce.rate, currency, t),
          },
          ...(next === undefined
            ? []
            : [{ label: t('admin.pricing.rates.next'), value: rateLine(next, currency, t) }]),
        ]}
      />
    </ActDialog>
  );
}
