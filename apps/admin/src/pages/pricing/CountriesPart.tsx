// 006:T065 (FR-805, FR-806, FR-817): the supported countries, as `pricingCountries.list` answers them:
// each with its currency, on or off, whether it can be paid in now and if not why, and who changed its
// switch last (why is the audit entry's). The one act is the switch, with a reason: off stops what is
// new there and leaves what runs.
import type { PricingCountryItem } from '@ijazah/contracts/admin';
import { useState } from 'react';

import { Badge, Button, DataTable } from '../../design/components';
import { UserText } from '../../i18n/UserText';
import { useLocale, useT } from '../../i18n';
import { dayMonthYear } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { ActDialog } from './ActDialog';
import { PartSection } from './PartSection';
import { usePricingActions, usePricingCountries } from './queries';
import { COUNTRY_REFUSAL, countryFailure, countryName, currencyName } from './words';

export function CountriesPart() {
  const t = useT();
  const locale = useLocale();
  const read = usePricingCountries();
  const [switching, setSwitching] = useState<PricingCountryItem | null>(null);

  const row = (item: PricingCountryItem) => {
    const name = countryName(item.code, t);
    const act = item.enabled ? 'turnOff' : 'turnOn';
    return {
      key: item.code,
      cells: {
        country: <strong>{name}</strong>,
        currency: currencyName(item.currency, t),
        state: (
          <Badge
            label={t(item.enabled ? 'admin.pricing.countries.on' : 'admin.pricing.countries.off')}
            tone={item.enabled ? 'success' : 'neutral'}
          />
        ),
        payable:
          item.refusal === null
            ? t('admin.pricing.countries.payable')
            : t(COUNTRY_REFUSAL[item.refusal]),
        changed:
          item.lastChange === null ? (
            <span className="tone-muted">{t('admin.pricing.countries.neverChanged')}</span>
          ) : (
            <UserText>
              {t('admin.pricing.by', {
                admin: item.lastChange.adminName,
                date: dayMonthYear(item.lastChange.changedAt, locale, panelTimeZone()),
              })}
            </UserText>
          ),
        action: (
          <Button
            label={t(`admin.pricing.countries.${act}.action`)}
            accessibilityLabel={t(`admin.pricing.countries.${act}.title`, { country: name })}
            variant="secondary"
            onPress={() => setSwitching(item)}
          />
        ),
      },
    };
  };

  return (
    <PartSection part="countries" read={read}>
      {({ items }) => (
        <>
          <DataTable
            columns={[
              { key: 'country', header: t('admin.pricing.countries.list.country') },
              { key: 'currency', header: t('admin.pricing.countries.list.currency') },
              { key: 'state', header: t('admin.pricing.countries.list.state') },
              { key: 'payable', header: t('admin.pricing.countries.list.payable'), wrap: true },
              { key: 'changed', header: t('admin.pricing.countries.list.changed'), wrap: true },
              { key: 'action', header: t('admin.pricing.countries.list.action'), end: true },
            ]}
            rows={items.map(row)}
          />
          <p className="text-caption tone-muted">{t('admin.pricing.countries.reasonInAudit')}</p>
          {switching === null ? null : (
            <SwitchCountryDialog country={switching} onClose={() => setSwitching(null)} />
          )}
        </>
      )}
    </PartSection>
  );
}

function SwitchCountryDialog({
  country,
  onClose,
}: {
  readonly country: PricingCountryItem;
  readonly onClose: () => void;
}) {
  const t = useT();
  const { setCountry } = usePricingActions();
  const enabled = !country.enabled;
  const act = enabled ? 'turnOn' : 'turnOff';
  return (
    <ActDialog
      title={t(`admin.pricing.countries.${act}.title`, { country: countryName(country.code, t) })}
      icon={{ name: 'globe' }}
      danger={!enabled}
      effects={[
        t(`admin.pricing.countries.${act}.effect`),
        ...(enabled ? [] : [t('admin.pricing.countries.turnOff.kept')]),
      ]}
      reasonLabel={t('admin.pricing.countries.reasonLabel')}
      confirm={t(`admin.pricing.countries.${act}.confirm`)}
      send={(reason, idempotencyKey) =>
        setCountry({ code: country.code, enabled, reason, idempotencyKey })
      }
      failureOf={countryFailure}
      onClose={onClose}
    />
  );
}
