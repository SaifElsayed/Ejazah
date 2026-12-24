// T073 (FR-176): the admin home (`AdminHome`, `AdminHomeEn`). Today's date in the panel's zone; the
// two queue cards this phase builds (the board's other six land with their phases), each with its
// open count and what it says of the oldest (from today when under a day), how many wait on the
// applicant, how many are for an added subject; then the latest actions as the audit names them,
// the whole log one link away. An empty list, and a summary that could not be read, are said. The
// applications card is titled as its page, «Teacher applications» on AdminHomeEn (T112). T111: the
// target wraps rather than being cut at the table's edge. 006:T065 (FR-809, FR-817): the exchange
// rates that wait for a decision and the currencies with no new rate, on their page's card; (FR-813)
// and the paid orders whose pounds an administrator has to record, leading to those orders alone.
// 004:T102 (decision 14): and every other queue that waits, in the side list's order and by its words,
// 0 shown; the programmes' card opens the tab of its oldest item. 002:T284 (SRS DEC-188): while one
// device per account is off, a reminder above everything, with the way to its switch: it is off only
// until Google Play's review is over, and goes away once it is turned on. 002:T286 (SRS DEC-200): above
// it, while an exchange rate waits, how many do, that the old one stays in use, and the way to them.
import type { HomeExchangeRates, HomeSummaryOutput } from '@ijazah/contracts/admin';
import { useNavigate } from 'react-router';

import {
  Banner,
  Button,
  DataTable,
  EmptyState,
  Page,
  QueueCard,
  Skeleton,
  TextLink,
} from '../../design/components';
import { useLocale, useT } from '../../i18n';
import { errorMessageKey } from '../../lib/error-message';
import { cityName, dayMonth, timeOfDay, weekdayDate } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { NAV_GROUPS, type WaitingQueueName } from '../_layout/AdminNav';
import { actionText, targetHref, targetText } from '../audit/actions';
import { staleText } from '../pricing/words';
import { useHomeSummary } from './queries';

const HOURS_A_DAY = 24;

type Waiting = NonNullable<HomeSummaryOutput['waiting']>;

/** The side list's entries whose queue `waiting` carries, in its order. */
function waitingEntries(waiting: Waiting) {
  const isWaiting = (queue: string): queue is WaitingQueueName => Object.hasOwn(waiting, queue);
  return NAV_GROUPS.flatMap(({ entries }) =>
    entries.flatMap(({ queue, ...entry }) =>
      queue !== undefined && isWaiting(queue) ? [{ ...entry, queue }] : [],
    ),
  );
}

/** Where a card leads: its page, the programmes' on its oldest item's tab. */
function waitingHref(path: string, queue: WaitingQueueName, { programmes }: Waiting): string {
  return queue === 'programmes' && programmes.oldestKind !== undefined
    ? `${path}?filter=${programmes.oldestKind}`
    : path;
}

export function AdminHome() {
  const t = useT();
  const locale = useLocale();
  const navigate = useNavigate();
  const zone = panelTimeZone();
  const summary = useHomeSummary();
  const answer = summary.data;
  const rates = answer?.exchangeRates;
  const waiting = answer?.waiting;
  const awaitingEgp = answer?.paymentsAwaitingEgp;
  const loadFailure = errorMessageKey(summary.error, 'admin.common.loadError.text');

  /** What a card says of the oldest: its age in days, «from today» under a day. */
  const oldest = (hours: number | undefined) =>
    hours === undefined
      ? []
      : [
          hours < HOURS_A_DAY
            ? t('admin.home.queue.oldestToday')
            : t('admin.home.queue.oldest', { days: Math.floor(hours / HOURS_A_DAY) }),
        ];

  return (
    <Page
      title={t('admin.home.title')}
      subtitle={t('admin.home.subtitle', {
        date: weekdayDate(new Date().toISOString(), locale, zone),
        city: cityName(zone, locale),
      })}
    >
      {answer === undefined ? (
        summary.isError ? (
          <div className="stack gap-4">
            <Banner icon={{ name: 'alert-circle' }} tone="danger">
              <span className="stack gap-1">
                <strong>
                  {t('admin.common.loadError.title', { page: t('admin.home.title') })}
                </strong>
                <span>{t(loadFailure.key, loadFailure.values)}</span>
              </span>
            </Banner>
            <div className="row">
              <Button
                label={t('admin.common.action.retry')}
                variant="secondary"
                onPress={() => void summary.refetch()}
              />
            </div>
          </div>
        ) : (
          <Skeleton shape="block" />
        )
      ) : (
        <>
          {rates === undefined || rates.waiting === 0 ? null : (
            <Banner icon={{ name: 'globe' }} tone="warning">
              <span className="stack gap-2">
                <strong>{t('admin.home.ratesWaiting.title', { count: rates.waiting })}</strong>
                <span>{t('admin.home.ratesWaiting.text')}</span>
                <span className="row">
                  <TextLink
                    label={t('admin.home.ratesWaiting.open')}
                    href="/pricing?part=rates"
                    onPress={() => void navigate('/pricing?part=rates')}
                  />
                </span>
              </span>
            </Banner>
          )}
          {answer.oneDevice === false ? (
            <Banner icon={{ name: 'smartphone' }} tone="warning">
              <span className="stack gap-2">
                <strong>{t('admin.home.oneDeviceOff.title')}</strong>
                <span>{t('admin.home.oneDeviceOff.text')}</span>
                <span className="row">
                  <TextLink
                    label={t('admin.home.oneDeviceOff.open')}
                    href="/settings"
                    onPress={() => void navigate('/settings')}
                  />
                </span>
              </span>
            </Banner>
          ) : null}
          <section className="section" aria-labelledby="home-queues">
            <h2 id="home-queues" className="group-label">
              {t('admin.home.openQueues')}
            </h2>
            <div className="grid-4 gap-4">
              <QueueCard
                href="/applications"
                icon="user-check"
                title={t('admin.applications.title')}
                count={answer.queues.applications.open}
                {...hintOf(
                  [
                    ...oldest(answer.queues.applications.oldestAgeHours),
                    ...(answer.queues.applications.waitingOnApplicant === 0
                      ? []
                      : [
                          t('admin.home.queue.waiting', {
                            waiting: answer.queues.applications.waitingOnApplicant,
                          }),
                        ]),
                  ],
                  locale,
                )}
                onNavigate={(href) => void navigate(href)}
              />
              <QueueCard
                href="/credentials"
                icon="file-text"
                title={t('admin.nav.items.credentials')}
                count={answer.queues.credentials.open}
                {...hintOf(
                  [
                    ...(answer.queues.credentials.addedSubjects === 0
                      ? []
                      : [
                          t('admin.home.queue.added', {
                            added: answer.queues.credentials.addedSubjects,
                          }),
                        ]),
                    ...oldest(answer.queues.credentials.oldestAgeHours),
                  ],
                  locale,
                )}
                onNavigate={(href) => void navigate(href)}
              />
              {waiting === undefined
                ? null
                : waitingEntries(waiting).map(({ path, label, icon, queue }) => (
                    <QueueCard
                      key={queue}
                      href={waitingHref(path, queue, waiting)}
                      icon={icon}
                      title={t(label)}
                      count={waiting[queue].open}
                      {...hintOf(oldest(waiting[queue].oldestAgeHours), locale)}
                      onNavigate={(href) => void navigate(href)}
                    />
                  ))}
              {rates === undefined ? null : (
                <QueueCard
                  href="/pricing?part=rates"
                  icon="globe"
                  title={t('admin.pricing.parts.rates')}
                  count={rates.waiting + rates.stale}
                  {...hintOf(ratesHint(rates, t), locale)}
                  onNavigate={(href) => void navigate(href)}
                />
              )}
              {awaitingEgp === undefined ? null : (
                <QueueCard
                  href="/payments?awaiting=egp"
                  icon="credit-card"
                  title={t('admin.home.awaitingEgp.title')}
                  count={awaitingEgp}
                  hint={
                    awaitingEgp === 0
                      ? t('admin.home.awaitingEgp.clear')
                      : t('admin.home.awaitingEgp.hint', { count: awaitingEgp })
                  }
                  onNavigate={(href) => void navigate(href)}
                />
              )}
            </div>
          </section>
          <section className="section" aria-labelledby="home-actions">
            <div className="section__header">
              <h2 id="home-actions" className="group-label">
                {t('admin.home.latestActions')}
              </h2>
              <TextLink
                label={t('admin.home.fullAuditLog')}
                href="/audit"
                onPress={() => void navigate('/audit')}
              />
            </div>
            {answer.latestActions.length === 0 ? (
              <EmptyState
                icon={{ name: 'list' }}
                title={t('admin.home.actionsEmpty.title')}
                text={t('admin.home.actionsEmpty.text')}
              />
            ) : (
              <DataTable
                columns={[
                  { key: 'time', header: t('admin.home.columns.time') },
                  { key: 'admin', header: t('admin.home.columns.admin') },
                  { key: 'action', header: t('admin.home.columns.action') },
                  { key: 'target', header: t('admin.home.columns.target'), wrap: true },
                ]}
                rows={answer.latestActions.map((row) => {
                  const href = targetHref(row);
                  const target = targetText(row, t);
                  return {
                    key: row.entryId,
                    cells: {
                      time: `${dayMonth(row.occurredAt, locale, zone)} · ${timeOfDay(row.occurredAt, locale, zone)}`,
                      admin: <bdi>{row.adminName}</bdi>,
                      action: actionText(row.action, t),
                      target:
                        href === undefined ? (
                          target
                        ) : (
                          <TextLink
                            label={target}
                            href={href}
                            onPress={() => void navigate(href)}
                          />
                        ),
                    },
                  };
                })}
              />
            )}
          </section>
        </>
      )}
    </Page>
  );
}

/** What the rates' card says: the rates that wait, the currencies with no new one, and since when. */
function ratesHint(
  { waiting, stale, oldestStaleHours }: HomeExchangeRates,
  t: ReturnType<typeof useT>,
): readonly string[] {
  const parts = [
    ...(waiting === 0 ? [] : [t('admin.home.exchangeRates.waiting', { count: waiting })]),
    ...(stale === 0 ? [] : [t('admin.home.exchangeRates.stale', { count: stale })]),
    ...(oldestStaleHours === undefined ? [] : [staleText(oldestStaleHours, t)]),
  ];
  return parts.length === 0 ? [t('admin.home.exchangeRates.clear')] : parts;
}

/**
 * The hint's parts with the board's separator, a part after the first in lower case in English as
 * the board writes it («… · oldest 2 days ago»; B14d-1 review); no hint when there are none.
 */
function hintOf(parts: readonly string[], locale: 'ar' | 'en'): { readonly hint?: string } {
  if (parts.length === 0) return {};
  const [first, ...rest] = parts;
  const later =
    locale === 'en' ? rest.map((part) => part.charAt(0).toLowerCase() + part.slice(1)) : rest;
  return { hint: [first, ...later].join(' · ') };
}
