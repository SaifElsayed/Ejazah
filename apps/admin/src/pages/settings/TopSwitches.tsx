// 006:T033 (B-FA; FR-763; the owner's «يبقى محطوطين فاول الاعدادات وتحتهم خط كده كانهم حاجة فوق وحاجة
// تحت الباقي عشان يميزوا», 2026-12-01): the settings page's top group, drawn from `settings.list`'s
// `topSwitches` in its order, never from a list of the page's own. Each switch: its label, its «i»
// (the explanation in a window, `InfoButton`), on or off, and the one act it takes (turn on while
// off, turn off while on), each the 3-step `SwitchDialog`; never the plain change dialog. Then each
// track's free offer, which the owner counts among the top switches: on or off as `freeOffers.list`'s
// first page answers it (an open offer is its track's newest), and the way to «العروض المجانية» on
// `/programmes`, where its own 3-step dialogs are; none duplicated here. While the offers' read is
// missing or failed, its rows say no state.
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { Badge, Button, InfoButton, List, ListRow, TextLink } from '../../design/components';
import { type MessageKey, useT } from '../../i18n';
import { FREE_OFFER_TRACKS, TRACK_LABEL } from '../programmes/free-offer-words';
import { type FreeOfferTrack, useFreeOffersPage } from '../programmes/queries';
import type { SettingRow } from './queries';
import { SwitchDialog } from './SwitchDialog';
import { labelKey, switchIsOn } from './words';

const PROGRAMMES_PATH = '/programmes';

/** A key's explanation, the page's own (`admin.settings.explain.<key>`). */
const explainKey = (key: string) => `admin.settings.explain.${key}` as MessageKey;

export function TopSwitchesSection({
  switches,
}: {
  /** The top switches' rows, in `topSwitches`' order. */
  readonly switches: readonly SettingRow[];
}) {
  const t = useT();
  const navigate = useNavigate();
  const offers = useFreeOffersPage(undefined);
  const [switching, setSwitching] = useState<SettingRow | null>(null);

  const switchRow = (setting: SettingRow) => {
    const label = t(labelKey(setting.key));
    const on = switchIsOn(setting);
    return (
      <ListRow
        key={setting.key}
        label={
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
            <strong>{t('admin.settings.top.freeOffer', { track: t(TRACK_LABEL[track]) })}</strong>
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

  return (
    <section className="section" aria-label={t('admin.settings.top.title')}>
      <h2 className="group-label">{t('admin.settings.top.title')}</h2>
      <p className="text-caption tone-muted">{t('admin.settings.top.lede')}</p>
      <List>
        {switches.map(switchRow)}
        {FREE_OFFER_TRACKS.map(offerRow)}
      </List>
      {switching === null ? null : (
        <SwitchDialog setting={switching} onClose={() => setSwitching(null)} />
      )}
    </section>
  );
}
