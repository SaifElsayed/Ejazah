// 006:T065 (FR-804, FR-817; SRS DEC-149; ADR 0031 D2): the country a user is priced in where an
// administrator set one by hand, on the user's record, as `pricingCountries.ofUser` answers it. The
// Google Play country comes with each request and is kept nowhere (Q-c8), so the section says it and
// never shows one. Set or changed with a reason, cleared with a reason; a hidden button is never the
// enforcement. The reason of the country that stands is the answer's own.
import { useState } from 'react';

import { Banner, Button, KeyValue, Panel, Skeleton } from '../../design/components';
import { UserText } from '../../i18n/UserText';
import { useLocale, useT } from '../../i18n';
import { errorMessageKey } from '../../lib/error-message';
import { dayMonthYear } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { ActDialog } from '../pricing/ActDialog';
import { CountryChoice } from '../pricing/CountryChoice';
import { Explain } from '../pricing/PartSection';
import { usePricingActions, useUserCountry } from '../pricing/queries';
import { countryName, userCountryFailure } from '../pricing/words';

export function PricingCountrySection({ userId }: { readonly userId: string }) {
  const t = useT();
  const locale = useLocale();
  const read = useUserCountry(userId);
  const [opened, setOpened] = useState<'set' | 'lift' | null>(null);
  const title = t('admin.users.pricingCountry.title');
  const country = read.data?.country;
  const close = () => setOpened(null);

  let body;
  if (country === null) {
    body = <p className="text-callout tone-muted">{t('admin.users.pricingCountry.none')}</p>;
  } else if (country !== undefined) {
    body = (
      <KeyValue
        items={[
          {
            label: t('admin.users.pricingCountry.country'),
            value: countryName(country.code, t),
          },
          {
            label: t('admin.users.pricingCountry.setBy'),
            value: (
              <UserText>
                {t('admin.pricing.by', {
                  admin: country.adminName,
                  date: dayMonthYear(country.setAt, locale, panelTimeZone()),
                })}
              </UserText>
            ),
          },
          {
            label: t('admin.users.pricingCountry.reason'),
            value: <UserText>{country.reason}</UserText>,
          },
        ]}
      />
    );
  } else if (read.isError) {
    const failure = errorMessageKey(read.error, 'admin.common.loadError.text');
    body = (
      <Banner icon={{ name: 'alert-circle' }} tone="danger">
        {t(failure.key, failure.values)}
      </Banner>
    );
  } else {
    body = <Skeleton shape="block" />;
  }

  return (
    <>
      <Panel
        header={
          <span className="row gap-2">
            <strong className="text-title-3">{title}</strong>
            <Explain title={title} text={t('admin.users.pricingCountry.explain')} />
          </span>
        }
        {...(country === undefined
          ? {}
          : {
              actions: (
                <>
                  <Button
                    label={t(
                      country === null
                        ? 'admin.users.pricingCountry.set.action'
                        : 'admin.users.pricingCountry.set.change',
                    )}
                    variant="secondary"
                    onPress={() => setOpened('set')}
                  />
                  {country === null ? null : (
                    <Button
                      label={t('admin.users.pricingCountry.lift.action')}
                      variant="secondary"
                      onPress={() => setOpened('lift')}
                    />
                  )}
                </>
              ),
            })}
      >
        <section className="section" aria-label={title}>
          {body}
        </section>
      </Panel>
      {opened === 'set' ? <SetCountryDialog userId={userId} onClose={close} /> : null}
      {opened === 'lift' ? <LiftCountryDialog userId={userId} onClose={close} /> : null}
    </>
  );
}

interface UserCountryDialogProps {
  readonly userId: string;
  readonly onClose: () => void;
}

function SetCountryDialog({ userId, onClose }: UserCountryDialogProps) {
  const t = useT();
  const { setUserCountry } = usePricingActions();
  const [code, setCode] = useState<string | undefined>(undefined);
  return (
    <ActDialog
      title={t('admin.users.pricingCountry.set.title')}
      icon={{ name: 'globe' }}
      effects={[t('admin.users.pricingCountry.set.effect')]}
      reasonLabel={t('admin.users.pricingCountry.reason')}
      confirm={t('admin.users.pricingCountry.set.confirm')}
      ready={code !== undefined}
      send={async (reason, idempotencyKey) => {
        if (code === undefined) throw new Error('No country is chosen');
        return setUserCountry({ targetUserId: userId, code, reason, idempotencyKey });
      }}
      failureOf={userCountryFailure}
      onClose={onClose}
    >
      <CountryChoice
        legend={t('admin.users.pricingCountry.set.legend')}
        value={code}
        onChange={setCode}
      />
    </ActDialog>
  );
}

function LiftCountryDialog({ userId, onClose }: UserCountryDialogProps) {
  const t = useT();
  const { liftUserCountry } = usePricingActions();
  return (
    <ActDialog
      title={t('admin.users.pricingCountry.lift.title')}
      icon={{ name: 'globe' }}
      effects={[t('admin.users.pricingCountry.lift.effect')]}
      reasonLabel={t('admin.users.pricingCountry.reason')}
      confirm={t('admin.users.pricingCountry.lift.confirm')}
      send={(reason, idempotencyKey) =>
        liftUserCountry({ targetUserId: userId, reason, idempotencyKey })
      }
      failureOf={userCountryFailure}
      onClose={onClose}
    />
  );
}
