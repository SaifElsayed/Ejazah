// 006:T065 (FR-810, FR-814, FR-817): the countries' discounts, the current and the past, newest first, as
// `discounts.list` answers them: each with its state, who bears it, its dates, its explanation, its
// limits with how many subscriptions were counted, what was priced with it and what it has cost the
// administration, and who made it, turned it on or off last and ended it, each with the reason. Those still current are acted on, each act with a reason: turned on (a platform-borne
// one only once «أقصى ما ستدفعه الإدارة» was shown and checked), turned off, replaced, ended. Nothing is
// deleted and nothing is edited in place.
import type { DiscountItem } from '@ijazah/contracts/admin';
import { piasters } from '@ijazah/money';
import { useState } from 'react';

import { Badge, Button, Card, EmptyState, KeyValue, Pager } from '../../design/components';
import { UserText } from '../../i18n/UserText';
import { useLocale, useT } from '../../i18n';
import { dayMonthYear, formatPounds, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { ActDialog } from './ActDialog';
import { DiscountDialog } from './DiscountDialog';
import { MostToPay } from './MostToPay';
import { PartSection } from './PartSection';
import { useDiscountsPage, usePricingActions } from './queries';
import { BEARER, discountFailure, discountName, discountState, doneBy } from './words';

type Opened =
  | { readonly act: 'create' }
  | { readonly act: 'replace' | 'end' | 'switch'; readonly item: DiscountItem };

export function DiscountsPart() {
  const t = useT();
  /** The cursor of each page read so far: the first page has none. */
  const [cursors, setCursors] = useState<readonly (string | undefined)[]>([undefined]);
  const [page, setPage] = useState(1);
  const read = useDiscountsPage(cursors[page - 1]);
  const [opened, setOpened] = useState<Opened | null>(null);
  const close = () => setOpened(null);
  return (
    <PartSection
      part="discounts"
      read={read}
      action={
        <Button
          label={t('admin.pricing.discounts.add')}
          icon={{ name: 'plus' }}
          onPress={() => setOpened({ act: 'create' })}
        />
      }
    >
      {({ items, nextCursor }) => (
        <>
          {items.length === 0 ? (
            <EmptyState
              icon={{ name: 'list' }}
              title={t('admin.pricing.discounts.empty.title')}
              text={t('admin.pricing.discounts.empty.text')}
            />
          ) : (
            items.map((item) => (
              <DiscountCard
                key={item.discountId}
                item={item}
                onOpen={(act) => setOpened({ act, item })}
              />
            ))
          )}
          <Pager
            page={page}
            pageCount={
              page === cursors.length && nextCursor !== undefined ? page + 1 : cursors.length
            }
            onChange={(target) => {
              if (target === cursors.length + 1 && nextCursor !== undefined) {
                setCursors([...cursors, nextCursor]);
              }
              setPage(target);
            }}
          />
          {opened === null ? null : opened.act === 'create' ? (
            <DiscountDialog onClose={close} />
          ) : opened.act === 'replace' ? (
            <DiscountDialog replaced={opened.item} onClose={close} />
          ) : opened.act === 'end' ? (
            <EndDialog item={opened.item} onClose={close} />
          ) : (
            <SwitchDialog item={opened.item} onClose={close} />
          )}
        </>
      )}
    </PartSection>
  );
}

function DiscountCard({
  item,
  onOpen,
}: {
  readonly item: DiscountItem;
  readonly onOpen: (act: 'replace' | 'end' | 'switch') => void;
}) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const state = discountState(item, new Date());
  const name = discountName(item, t);
  const at = (instant: string) =>
    t('admin.common.dateTime', {
      date: dayMonthYear(instant, locale, zone),
      time: timeOfDay(instant, locale, zone),
    });
  const by = (who: DiscountItem['createdBy'], when: string, reason: string | undefined) =>
    who === null ? (
      t('admin.pricing.discounts.bySystem', { date: at(when) })
    ) : (
      <UserText>{doneBy({ admin: who.displayName, date: at(when), reason }, t)}</UserText>
    );
  const { limits, explanation, lastSwitch, closedBy, closedAt } = item;
  const full = limits !== null && limits.usesTaken >= limits.maxSubscriptions;
  const toggled = item.enabled ? 'turnOff' : 'turnOn';

  return (
    <Card>
      <div className="stack gap-3">
        <div className="row wrap gap-2">
          <h3>{name}</h3>
          <Badge label={t(state.key)} tone={state.tone} />
        </div>
        <KeyValue
          items={[
            { label: t('admin.pricing.discounts.fields.bearer'), value: t(BEARER[item.bearer]) },
            {
              label: t('admin.pricing.discounts.fields.dates'),
              value:
                item.endsAt === null
                  ? t('admin.pricing.discounts.permanent', { start: at(item.startsAt) })
                  : t('admin.pricing.discounts.dated', {
                      start: at(item.startsAt),
                      end: at(item.endsAt),
                    }),
            },
            {
              label: t('admin.pricing.discounts.fields.explained'),
              value:
                explanation === null ? (
                  t('admin.pricing.discounts.notExplained')
                ) : (
                  <UserText>{explanation[locale]}</UserText>
                ),
            },
            ...(limits === null
              ? []
              : [
                  {
                    label: t('admin.pricing.discounts.fields.limits'),
                    value: t('admin.pricing.discounts.limit', {
                      count: limits.maxSubscriptions,
                      amount: formatPounds(piasters(limits.maxAddition_piasters), locale),
                    }),
                  },
                  {
                    label: t('admin.pricing.discounts.fields.uses'),
                    value: t('admin.pricing.discounts.uses', {
                      taken: limits.usesTaken,
                      max: limits.maxSubscriptions,
                    }),
                  },
                ]),
            {
              label: t('admin.pricing.discounts.fields.priced'),
              value: t('admin.pricing.discounts.priced', item.priced),
            },
            ...(item.bearer === 'platform'
              ? [
                  {
                    label: t('admin.pricing.discounts.fields.cost'),
                    value: formatPounds(piasters(item.cost_piasters), locale),
                  },
                ]
              : []),
            {
              label: t('admin.pricing.discounts.fields.made'),
              value: by(item.createdBy, item.createdAt, item.createdReason),
            },
            ...(lastSwitch === undefined
              ? []
              : [
                  {
                    label: t(
                      `admin.pricing.discounts.fields.${lastSwitch.enabled ? 'turnedOn' : 'turnedOff'}`,
                    ),
                    value: by(lastSwitch, lastSwitch.switchedAt, lastSwitch.reason),
                  },
                ]),
            ...(closedAt === null
              ? []
              : [
                  {
                    label: t('admin.pricing.discounts.fields.closed'),
                    value: by(closedBy, closedAt, item.closedReason),
                  },
                ]),
          ]}
        />
        {full && closedAt === null ? (
          <p className="text-caption">{t('admin.pricing.discounts.full')}</p>
        ) : null}
        {closedAt !== null ? null : (
          <div className="row wrap gap-2">
            <Button
              label={t(`admin.pricing.discounts.${toggled}.action`)}
              accessibilityLabel={t(`admin.pricing.discounts.${toggled}.title`, { discount: name })}
              variant="secondary"
              onPress={() => onOpen('switch')}
            />
            <Button
              label={t('admin.pricing.discounts.replace.action')}
              accessibilityLabel={t('admin.pricing.discounts.replace.title', { discount: name })}
              variant="secondary"
              onPress={() => onOpen('replace')}
            />
            <Button
              label={t('admin.pricing.discounts.end.action')}
              accessibilityLabel={t('admin.pricing.discounts.end.title', { discount: name })}
              variant="secondary"
              onPress={() => onOpen('end')}
            />
          </div>
        )}
      </div>
    </Card>
  );
}

interface ActOnDiscount {
  readonly item: DiscountItem;
  readonly onClose: () => void;
}

/** On or off. A platform-borne one is not turned on before its most was shown and checked. */
function SwitchDialog({ item, onClose }: ActOnDiscount) {
  const t = useT();
  const { switchDiscount } = usePricingActions();
  const [seen, setSeen] = useState(false);
  const enabled = !item.enabled;
  const act = enabled ? 'turnOn' : 'turnOff';
  const shown = enabled && item.limits !== null ? item.limits.most_piasters : undefined;
  return (
    <ActDialog
      title={t(`admin.pricing.discounts.${act}.title`, { discount: discountName(item, t) })}
      icon={{ name: 'pencil' }}
      effects={[t(`admin.pricing.discounts.${act}.effect`)]}
      reasonLabel={t('admin.pricing.discounts.reasonLabel')}
      confirm={t(`admin.pricing.discounts.${act}.confirm`)}
      ready={shown === undefined || seen}
      send={(reason) =>
        switchDiscount({
          discountId: item.discountId,
          enabled,
          reason,
          ...(shown === undefined ? {} : { shownMost_piasters: shown }),
        })
      }
      failureOf={discountFailure}
      onClose={onClose}
    >
      {shown === undefined ? null : (
        <MostToPay most_piasters={piasters(shown)} seen={seen} onSeen={setSeen} />
      )}
    </ActDialog>
  );
}

function EndDialog({ item, onClose }: ActOnDiscount) {
  const t = useT();
  const { endDiscount } = usePricingActions();
  return (
    <ActDialog
      title={t('admin.pricing.discounts.end.title', { discount: discountName(item, t) })}
      icon={{ name: 'pencil' }}
      danger
      effects={[t('admin.pricing.discounts.end.effect'), t('admin.pricing.discounts.end.final')]}
      reasonLabel={t('admin.pricing.discounts.reasonLabel')}
      confirm={t('admin.pricing.discounts.end.confirm')}
      send={(reason) => endDiscount({ discountId: item.discountId, reason })}
      failureOf={discountFailure}
      onClose={onClose}
    />
  );
}
