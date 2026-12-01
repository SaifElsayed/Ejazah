// 006:T031 (B-FA; FR-735 to FR-737, FR-759; the conflict check's §2.7 and §2.8): «العروض المجانية» on
// `/programmes`. It says in one line what a free offer is. Each track (recitation, then ijazah) is on,
// since when and until which end date, or off, with the one act it takes: turn on while off
// (`TurnOnDialog`), turn off while on (`TurnOffDialog`). Then every offer, newest first, as
// `freeOffers.list` answers it (audited `free_offers.listed`): its track, its start, its period (the
// owner's name and N), its end date, its state (on; turned off by hand; ended on its end date, «الذي
// حدده <اسم المشرف>» with the offer's `startedByName`, Q-a2) and the
// numbers it started with, each 0 as «no limit». Pages by the server's cursor. The track's state is
// read from the first page: an open offer is its track's newest.
import { useState } from 'react';

import { Badge, Banner, Button, DataTable, List, ListRow, Skeleton } from '../../design/components';
import { useLocale, useT } from '../../i18n';
import { errorMessageKey } from '../../lib/error-message';
import { dayMonthYear, timeOfDay } from '../../lib/format';
import { FALLBACK_TIME_ZONE, panelTimeZone } from '../../lib/zone';
import { TurnOffDialog, TurnOnDialog } from './FreeOfferDialogs';
import { FREE_OFFER_TRACKS, limitText, PERIOD_LABEL, TRACK_LABEL } from './free-offer-words';
import { type FreeOffer, type FreeOfferTrack, useFreeOffersPage } from './queries';

type Opened = { readonly act: 'on' | 'off'; readonly track: FreeOfferTrack };

export function FreeOffersSection() {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const [cursors, setCursors] = useState<readonly (string | undefined)[]>([undefined]);
  const [page, setPage] = useState(1);
  const [opened, setOpened] = useState<Opened | null>(null);
  const first = useFreeOffersPage(undefined);
  const list = useFreeOffersPage(cursors[page - 1]);

  const day = (instant: string) => dayMonthYear(instant, locale, zone);
  const openOf = (track: FreeOfferTrack): FreeOffer | undefined =>
    first.data?.items.find((offer) => offer.track === track && offer.endedAt === null);

  const trackRow = (track: FreeOfferTrack) => {
    const open = openOf(track);
    const name = t(TRACK_LABEL[track]);
    return (
      <ListRow
        key={track}
        label={
          <span className="stack gap-half">
            <strong>{name}</strong>
            {open === undefined ? null : (
              <span className="text-caption tone-muted">
                {t('admin.freeOffers.openSince', { date: day(open.startedAt) })}
              </span>
            )}
            {open === undefined ? null : (
              <span className="text-caption tone-muted">
                {open.endsAt === null
                  ? t('admin.freeOffers.noEndDate')
                  : t('admin.freeOffers.endsOn', {
                      date: dayMonthYear(open.endsAt, locale, FALLBACK_TIME_ZONE),
                    })}
              </span>
            )}
          </span>
        }
        trailing={
          <span className="row gap-2">
            <Badge
              label={t(
                open === undefined
                  ? 'admin.freeOffers.state.closed'
                  : 'admin.freeOffers.state.open',
              )}
              tone={open === undefined ? 'neutral' : 'success'}
            />
            {first.data === undefined ? null : open === undefined ? (
              <Button
                label={t('admin.freeOffers.turnOn')}
                accessibilityLabel={t('admin.freeOffers.turnOnA11y', { track: name })}
                variant="primary"
                onPress={() => setOpened({ act: 'on', track })}
              />
            ) : (
              <Button
                label={t('admin.freeOffers.turnOff')}
                accessibilityLabel={t('admin.freeOffers.turnOffA11y', { track: name })}
                variant="danger"
                onPress={() => setOpened({ act: 'off', track })}
              />
            )}
          </span>
        }
      />
    );
  };

  const stateCell = (offer: FreeOffer) => {
    if (offer.endedAt === null) {
      return <Badge label={t('admin.freeOffers.state.open')} tone="success" />;
    }
    return (
      <span className="text-caption">
        {offer.endReason !== 'end_date'
          ? t('admin.freeOffers.list.endedByAdmin', { date: day(offer.endedAt) })
          : offer.startedByName === undefined
            ? t('admin.freeOffers.list.endedOnDate', { date: day(offer.endedAt) })
            : t('admin.freeOffers.list.endedOnDateBy', { name: offer.startedByName })}
      </span>
    );
  };

  const listed = list.data;
  const next = listed?.nextCursor;
  const pageCount = page === cursors.length && next !== undefined ? page + 1 : cursors.length;
  const go = (target: number) => {
    if (target === cursors.length + 1 && next !== undefined) setCursors([...cursors, next]);
    setPage(target);
  };
  const loadFailure = errorMessageKey(list.error, 'admin.common.loadError.text');

  const table =
    listed === undefined ? (
      list.isError ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(loadFailure.key, loadFailure.values)}
        </Banner>
      ) : (
        <Skeleton shape="block" />
      )
    ) : listed.items.length === 0 ? (
      <p className="text-callout tone-muted">{t('admin.freeOffers.list.empty')}</p>
    ) : (
      <DataTable
        columns={[
          { key: 'track', header: t('admin.freeOffers.list.columns.track') },
          { key: 'started', header: t('admin.freeOffers.list.columns.started') },
          { key: 'period', header: t('admin.freeOffers.list.columns.period'), wrap: true },
          { key: 'endDate', header: t('admin.freeOffers.list.columns.endDate') },
          { key: 'state', header: t('admin.freeOffers.list.columns.state'), wrap: true },
          { key: 'numbers', header: t('admin.freeOffers.list.columns.numbers'), wrap: true },
        ]}
        rows={listed.items.map((offer) => ({
          key: offer.offerId,
          cells: {
            track: t(TRACK_LABEL[offer.track]),
            started: (
              <span className="stack">
                <span>{day(offer.startedAt)}</span>
                <span className="text-caption tone-muted">
                  {timeOfDay(offer.startedAt, locale, zone)}
                </span>
              </span>
            ),
            period: (
              <span className="stack">
                <span>{t(PERIOD_LABEL[offer.periodMode])}</span>
                {offer.periodDays === null ? null : (
                  <span className="text-caption tone-muted">
                    {t('admin.freeOffers.list.periodDays', { days: offer.periodDays })}
                  </span>
                )}
              </span>
            ),
            endDate:
              offer.endsAt === null
                ? t('admin.freeOffers.noEndDate')
                : dayMonthYear(offer.endsAt, locale, FALLBACK_TIME_ZONE),
            state: stateCell(offer),
            numbers: (
              <span className="stack text-caption">
                <span>{t('admin.freeOffers.list.count', { value: offer.startedWith.count })}</span>
                <span>
                  {t('admin.freeOffers.list.every', {
                    value: limitText(t, offer.startedWith.everyDays, 'days'),
                  })}
                </span>
                <span>
                  {t('admin.freeOffers.list.cap', {
                    value: limitText(t, offer.startedWith.dailyCap, 'count'),
                  })}
                </span>
              </span>
            ),
          },
        }))}
        footer={{
          summary: t('admin.freeOffers.list.pagerPage', { page }),
          pager: { page, pageCount, onChange: go },
        }}
      />
    );

  return (
    <section className="section" aria-label={t('admin.freeOffers.title')}>
      <h2 className="group-label">{t('admin.freeOffers.title')}</h2>
      <p className="text-caption tone-muted">{t('admin.freeOffers.lede')}</p>
      <List>{FREE_OFFER_TRACKS.map(trackRow)}</List>
      <h3 className="group-label">{t('admin.freeOffers.list.title')}</h3>
      {table}
      {opened?.act === 'on' ? (
        <TurnOnDialog track={opened.track} onClose={() => setOpened(null)} />
      ) : null}
      {opened?.act === 'off' ? (
        <TurnOffDialog track={opened.track} onClose={() => setOpened(null)} />
      ) : null}
    </section>
  );
}
