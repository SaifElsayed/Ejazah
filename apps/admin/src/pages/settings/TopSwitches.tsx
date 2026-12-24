// 006:T033 (B-FA; FR-763; the owner's «يبقى محطوطين فاول الاعدادات وتحتهم خط كده كانهم حاجة فوق وحاجة
// تحت الباقي عشان يميزوا», 2026-12-01): the settings page's top group, drawn from `settings.list`'s
// `topSwitches` in its order, never from a list of the page's own. Each switch: its label, its «i»
// (the explanation in a window, `InfoButton`), on or off, and the one act it takes (turn on while
// off, turn off while on), each the 3-step `SwitchDialog`; never the plain change dialog. Then each
// track's free offer, which the owner counts among the top switches: on or off as `freeOffers.list`'s
// first page answers it (an open offer is its track's newest), and the way to «العروض المجانية» on
// `/programmes`, where its own 3-step dialogs are; none duplicated here. While the offers' read is
// missing or failed, its rows say no state.
// 006:T038 (SRS DEC-126; FR-787; the owner's §D 27–28, 2026-12-02): the group stands apart under a
// red «منطقة الخطر» heading (the design's danger tone and its alert icon), above the page's divider.
// The three time-change switches (add, swap, remove; `TIME_CHANGE_SWITCHES`) are drawn in a shaded
// group «تغيير المواعيد» (the design's surface card) beside «تعدد المواعيد» (`MULTIPLE_TIMES_SWITCH`),
// right after it, or after the other switches while it is not listed; only the keys the read names.
// 002:T291: under the page's search, only the switches and the offers it is given, those found.
import { useState } from 'react';
import { useNavigate } from 'react-router';

import {
  Badge,
  Button,
  Card,
  Icon,
  InfoButton,
  List,
  ListRow,
  TextLink,
} from '../../design/components';
import { type MessageKey, type MessageValues, useT } from '../../i18n';
import { FREE_OFFER_TRACKS, TRACK_LABEL } from '../programmes/free-offer-words';
import { type FreeOfferTrack, useFreeOffersPage } from '../programmes/queries';
import type { SettingRow } from './queries';
import { SwitchDialog } from './SwitchDialog';
import { appliesWords, labelKey, switchIsOn } from './words';

const PROGRAMMES_PATH = '/programmes';

/** 006:T038 (FR-787): «تعدد المواعيد»'s key, the shaded group drawn beside it. */
export const MULTIPLE_TIMES_SWITCH = 'multiple_weekly_times_enabled';

/** 006:T038 (FR-787): the «تغيير المواعيد» group's keys, add, swap and remove, in that order. */
export const TIME_CHANGE_SWITCHES: readonly string[] = [
  'time_change_add_enabled',
  'time_change_swap_enabled',
  'time_change_remove_enabled',
];

/** A key's explanation, the page's own (`admin.settings.explain.<key>`). */
const explainKey = (key: string) => `admin.settings.explain.${key}` as MessageKey;

/** What a track's free offer is called here; the page's search reads it too. */
export function freeOfferName(
  t: (key: MessageKey, values?: MessageValues) => string,
  track: FreeOfferTrack,
): string {
  return t('admin.settings.top.freeOffer', { track: t(TRACK_LABEL[track]) });
}

export function TopSwitchesSection({
  switches,
  offerTracks = FREE_OFFER_TRACKS,
}: {
  /** The top switches' rows, in `topSwitches`' order. */
  readonly switches: readonly SettingRow[];
  /** The tracks whose free offer is drawn. */
  readonly offerTracks?: readonly FreeOfferTrack[];
}) {
  const t = useT();
  const navigate = useNavigate();
  const offers = useFreeOffersPage(undefined);
  const [switching, setSwitching] = useState<SettingRow | null>(null);

  const switchRow = (setting: SettingRow) => {
    const label = t(labelKey(setting.key));
    const on = switchIsOn(setting);
    const applies = appliesWords(setting.key);
    return (
      <ListRow
        key={setting.key}
        label={
          <span className="stack gap-half">
            <span className="row gap-1">
              <strong>{label}</strong>
              <InfoButton
                hint={t('admin.settings.explainButton.hint')}
                accessibilityLabel={t('admin.settings.explainButton.a11y', { setting: label })}
                title={label}
                text={t(explainKey(setting.key))}
                closeLabel={t('admin.settings.explainButton.close')}
              />
            </span>
            {applies === null ? null : (
              <span className="text-caption tone-muted">
                {t('admin.settings.applies.line', { when: t(applies.when) })}
                {applies.note === undefined ? null : <> · {t(applies.note)}</>}
              </span>
            )}
          </span>
        }
        trailing={
          <span className="row gap-2">
            <Badge
              label={t(on ? 'admin.settings.top.state.on' : 'admin.settings.top.state.off')}
              tone={on ? 'success' : 'neutral'}
            />
            <Button
              label={t(on ? 'admin.freeOffers.turnOff' : 'admin.freeOffers.turnOn')}
              accessibilityLabel={t(
                on ? 'admin.settings.top.turnOffA11y' : 'admin.settings.top.turnOnA11y',
                { setting: label },
              )}
              variant={on ? 'danger' : 'primary'}
              onPress={() => setSwitching(setting)}
            />
          </span>
        }
      />
    );
  };

  const offerRow = (track: FreeOfferTrack) => {
    const listed = offers.data?.items;
    const open =
      listed === undefined
        ? undefined
        : listed.some((offer) => offer.track === track && offer.endedAt === null);
    return (
      <ListRow
        key={`free-offer-${track}`}
        label={
          <span className="stack gap-half">
            <strong>{freeOfferName(t, track)}</strong>
            <span className="text-caption tone-muted">{t('admin.settings.top.freeOfferHint')}</span>
          </span>
        }
        trailing={
          <span className="row gap-2">
            {open === undefined ? null : (
              <Badge
                label={t(open ? 'admin.freeOffers.state.open' : 'admin.freeOffers.state.closed')}
                tone={open ? 'success' : 'neutral'}
              />
            )}
            <TextLink
              label={t('admin.freeOffers.title')}
              href={PROGRAMMES_PATH}
              onPress={() => void navigate(PROGRAMMES_PATH)}
            />
          </span>
        }
      />
    );
  };

  const grouped = switches.filter((setting) => TIME_CHANGE_SWITCHES.includes(setting.key));
  const plain = switches.filter((setting) => !TIME_CHANGE_SWITCHES.includes(setting.key));
  const multiple = plain.findIndex((setting) => setting.key === MULTIPLE_TIMES_SWITCH);
  const cut = multiple < 0 ? plain.length : multiple + 1;

  return (
    <section className="section" aria-label={t('admin.settings.top.title')}>
      <h2 className="section__title tone-danger row gap-2">
        <Icon name="triangle-alert" size="sm" />
        <span>{t('admin.settings.top.dangerZone')}</span>
      </h2>
      <h3 className="group-label">{t('admin.settings.top.title')}</h3>
      <p className="text-caption tone-muted">{t('admin.settings.top.lede')}</p>
      <List>{plain.slice(0, cut).map(switchRow)}</List>
      {grouped.length === 0 ? null : (
        <Card variant="surface">
          <section className="section" aria-label={t('admin.settings.top.timeChanges')}>
            <h3 className="group-label">{t('admin.settings.top.timeChanges')}</h3>
            <List>{grouped.map(switchRow)}</List>
          </section>
        </Card>
      )}
      <List>
        {plain.slice(cut).map(switchRow)}
        {offerTracks.map(offerRow)}
      </List>
      {switching === null ? null : (
        <SwitchDialog setting={switching} onClose={() => setSwitching(null)} />
      )}
    </section>
  );
}
