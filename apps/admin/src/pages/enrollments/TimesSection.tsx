// 006:T045 of specs/006-programme (B-MW lane g; SRS DEC-125; FR-785; owner-decisions §C1 14, §C3
// 23, 24; ADR 0028 D1): an enrollment's weekly times and every time request, for the enrollment's
// detail (`enrollments.timeRequests`).
// - What it is, first: what current, held and replaced mean, and the rules in force with the
//   server's numbers (the answer hours, the edit minutes, the count and the wait).
// - Every time: current by position, then held (until when), then replaced (since when), each in
//   the enrollment's zone with its city.
// - Every request, newest first: what it asks, who sent it and when, its state, its outcome in plain
//   words (each automatic closing by its own cause, `close_cause`; the request's number shown), its
//   count, an administrator's return with its reason, and «الموعد لم يعد متاحًا» when the proposed
//   time is no longer active.
// - The actions, each shown only while the server would take it, each a dialog with its reason:
//   cancel an open request; return a closed, counted one to its sender's count. A hidden button is
//   never the enforcement: the server's refusal is.
import { useState } from 'react';

import { Badge, Banner, Button, Panel, Skeleton } from '../../design/components';
import { useLocale, useT } from '../../i18n';
import { errorMessageKey } from '../../lib/error-message';
import { panelTimeZone } from '../../lib/zone';
import {
  type AdminTime,
  type AdminTimeRequest,
  type EnrollmentTimes,
  useEnrollmentTimes,
} from './queries';
import { TimeRequestDialog } from './TimeRequestDialogs';
import {
  instant,
  outcomeOf,
  partyWord,
  REQUEST_STATE,
  requestTitle,
  returnable,
  TIME_STATUS,
  UNDO_CAUSE,
  weeklyTime,
} from './words';

export function TimesSection({ enrollmentId }: { readonly enrollmentId: string }) {
  const t = useT();
  const read = useEnrollmentTimes(enrollmentId);
  if (read.data !== undefined) return <TimesDetail times={read.data} />;
  if (read.isError) {
    const failure = errorMessageKey(read.error, 'admin.common.loadError.text');
    return (
      <Banner icon={{ name: 'alert-circle' }} tone="danger">
        {t(failure.key, failure.values)}
      </Banner>
    );
  }
  return <Skeleton shape="block" />;
}

type Opened = { readonly action: 'cancel' | 'return'; readonly request: AdminTimeRequest };

function TimesDetail({ times }: { readonly times: EnrollmentTimes }) {
  const t = useT();
  const [opened, setOpened] = useState<Opened | null>(null);
  const { terms } = times;
  return (
    <>
      <Panel
        header={<strong className="text-title-3">{t('admin.enrollments.times.title')}</strong>}
        note={t('admin.enrollments.times.footer')}
      >
        <section className="section">
          <p className="text-callout">{t('admin.enrollments.times.lede')}</p>
          <p className="text-callout tone-muted">
            {t('admin.enrollments.times.rules', {
              hours: terms.answerHours,
              minutes: terms.graceMinutes,
              count: terms.count,
              days: terms.waitDays,
            })}
          </p>
        </section>
        <section className="section" aria-label={t('admin.enrollments.times.timesTitle')}>
          <h2 className="group-label">{t('admin.enrollments.times.timesTitle')}</h2>
          <ul className="stack gap-2">
            {times.times.map((time) => (
              <TimeRow
                key={time.enrollmentSlotId ?? time.slotId}
                time={time}
                zone={times.timezone}
              />
            ))}
          </ul>
        </section>
        <section className="section" aria-label={t('admin.enrollments.times.requestsTitle')}>
          <h2 className="group-label">{t('admin.enrollments.times.requestsTitle')}</h2>
          {times.requests.length === 0 ? (
            <p className="text-callout tone-muted">{t('admin.enrollments.times.requestsEmpty')}</p>
          ) : (
            <ul className="stack gap-4">
              {times.requests.map((request) => (
                <RequestRow
                  key={request.id}
                  request={request}
                  returned={times.requests.find(({ id }) => id === request.returnsRequestId)}
                  zone={times.timezone}
                  onCancel={() => setOpened({ action: 'cancel', request })}
                  onReturn={() => setOpened({ action: 'return', request })}
                />
              ))}
            </ul>
          )}
        </section>
      </Panel>
      {opened === null ? null : (
        <TimeRequestDialog
          action={opened.action}
          request={opened.request}
          onClose={() => setOpened(null)}
        />
      )}
    </>
  );
}

function TimeRow({ time, zone }: { readonly time: AdminTime; readonly zone: string }) {
  const t = useT();
  const locale = useLocale();
  const panelZone = panelTimeZone();
  const status = TIME_STATUS[time.status];
  const when = (value: string) => instant(value, t, locale, panelZone);
  return (
    <li className="stack gap-1 text-callout">
      <span className="row wrap gap-2">
        <span>{weeklyTime(time, zone, t, locale)}</span>
        <Badge label={t(status.label)} tone={status.tone} />
      </span>
      {time.replacedAt === null ? null : (
        <span className="tone-muted">
          {time.status === 'held' && time.heldUntilAt !== null
            ? t('admin.enrollments.times.heldUntil', {
                replaced: when(time.replacedAt),
                until: when(time.heldUntilAt),
              })
            : t('admin.enrollments.times.replacedAt', { replaced: when(time.replacedAt) })}
        </span>
      )}
    </li>
  );
}

function RequestRow({
  request,
  returned,
  zone,
  onCancel,
  onReturn,
}: {
  readonly request: AdminTimeRequest;
  /** §H 67: the swap a return names, from the same list. */
  readonly returned: AdminTimeRequest | undefined;
  readonly zone: string;
  readonly onCancel: () => void;
  readonly onReturn: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const panelZone = panelTimeZone();
  const state = REQUEST_STATE[request.state];
  const party = partyWord(request.sentBy, t);
  return (
    <li className="stack gap-1 text-callout">
      <span className="row wrap gap-2">
        <strong>{requestTitle(request, zone, t, locale, returned)}</strong>
        <Badge label={t(state.label)} tone={state.tone} />
        <Badge
          label={
            request.isCounted && request.returnedAt === null
              ? t('admin.enrollments.times.counted', { party })
              : t('admin.enrollments.times.notCounted')
          }
          tone="neutral"
        />
        {request.proposedActive ? null : (
          <Badge label={t('admin.enrollments.times.proposedInactive')} tone="warning" />
        )}
        {request.undoCause !== 'removed_by_student' ? null : (
          <Badge label={t('admin.enrollments.times.undoneBadge')} tone="neutral" />
        )}
      </span>
      <span className="tone-muted">
        {t('admin.enrollments.times.sent', {
          party,
          when: instant(request.createdAt, t, locale, panelZone),
        })}
      </span>
      <span>{outcomeOf(request, t, locale, panelZone)}</span>
      {request.undoCause === null ? null : (
        <span className="tone-muted">{t(UNDO_CAUSE[request.undoCause])}</span>
      )}
      {request.returnedAt === null ? null : (
        <span>
          {t('admin.enrollments.times.excluded', {
            party,
            when: instant(request.returnedAt, t, locale, panelZone),
            reason: request.returnReason ?? '',
          })}
        </span>
      )}
      <span className="tone-muted">
        {t('admin.enrollments.times.requestId', { id: request.id })}
      </span>
      {request.state === 'open' ? (
        <span className="row wrap gap-2">
          <Button
            label={t('admin.enrollments.times.cancel.action')}
            variant="secondary"
            onPress={onCancel}
          />
        </span>
      ) : returnable(request) ? (
        <span className="row wrap gap-2">
          <Button
            label={t('admin.enrollments.times.exclude.action')}
            variant="secondary"
            onPress={onReturn}
          />
        </span>
      ) : null}
    </li>
  );
}
