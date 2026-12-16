// 006:T065 (FR-813, FR-817): what an order in another currency brought in pounds, on its panel: waiting
// for an administrator's record, recorded by one (when and why, and the correction), or said by the
// payment notice, which nothing here changes. Nothing for an order in pounds, or one nobody paid.
import { piasters } from '@ijazah/money';
import { useState } from 'react';

import { Banner, Button } from '../../design/components';
import { useLocale, useT } from '../../i18n';
import { UserText } from '../../i18n/UserText';
import { dayMonthYear, formatPounds, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { Explain } from '../pricing/PartSection';
import type { PaymentDetail } from './queries';
import { ReceivedDialog } from './ReceivedDialog';
import { awaitsPounds, foreignCharge } from './received';

export function ReceivedSection({ detail }: { readonly detail: PaymentDetail }) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const [open, setOpen] = useState(false);
  const charged = foreignCharge(detail, locale);
  const awaits = awaitsPounds(detail);
  if (charged === undefined || (detail.egpAwaited === true && !awaits)) return null;
  const title = t('admin.payments.received.title');
  const record = detail.receivedRecord;
  const recorded = (
    <p className="text-title-3">{formatPounds(piasters(detail.gross_piasters), locale)}</p>
  );
  const said = detail.gatewayGross_piasters;
  return (
    <section className="section" aria-label={title}>
      <span className="row gap-2">
        <h2 className="group-label">{title}</h2>
        <Explain title={title} text={t('admin.payments.received.explain')} />
      </span>
      {awaits ? (
        <>
          <Banner icon={{ name: 'clock' }} tone="warning">
            {t('admin.payments.received.awaited')}
          </Banner>
          <span className="row">
            <Button
              label={t('admin.payments.received.record.action')}
              variant="primary"
              onPress={() => setOpen(true)}
            />
          </span>
        </>
      ) : record === undefined ? (
        <>
          {recorded}
          <p className="text-caption tone-muted">{t('admin.payments.received.reported')}</p>
        </>
      ) : (
        <>
          {recorded}
          <p className="text-callout">
            {t('admin.payments.received.recorded', {
              when: t('admin.common.dateTime', {
                date: dayMonthYear(record.at, locale, zone),
                time: timeOfDay(record.at, locale, zone),
              }),
            })}
          </p>
          <p className="text-callout">
            {t('admin.payments.received.reason')} <UserText>{record.reason}</UserText>
          </p>
          <span className="row">
            <Button
              label={t('admin.payments.received.correct.action')}
              variant="secondary"
              onPress={() => setOpen(true)}
            />
          </span>
          <p className="text-caption tone-muted">{t('admin.payments.received.closedOncePaid')}</p>
        </>
      )}
      {said === undefined ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="warning">
          {t('admin.payments.received.gatewaySaid', {
            amount: formatPounds(piasters(said), locale),
          })}
        </Banner>
      )}
      {open ? (
        <ReceivedDialog
          paymentId={detail.paymentId}
          charged={charged}
          {...(awaits ? {} : { current_piasters: piasters(detail.gross_piasters) })}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </section>
  );
}
