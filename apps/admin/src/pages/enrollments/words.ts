// 006:T045 of specs/006-programme (B-MW lane g; SRS DEC-125; FR-785; owner-decisions §C3 23, 24):
// the words of an enrollment's times and requests: a time's status, a request's kind, state and
// outcome (every automatic closing in plain words, with its instant), and the administrator's two
// refusals' causes. Times print in the enrollment's zone with its city; instants in the panel's.
import type { StatusTone } from '../../design/components';
import type { Locale, MessageKey, useT } from '../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../lib/client';
import { type ErrorMessage, errorMessageKey } from '../../lib/error-message';
import { cityName, dayMonth, timeOfDay } from '../../lib/format';
import type { AdminTime, AdminTimeRequest, WeeklyTime } from './queries';

type Translate = ReturnType<typeof useT>;

export const TIME_STATUS: Readonly<
  Record<AdminTime['status'], { readonly label: MessageKey; readonly tone: StatusTone }>
> = {
  current: { label: 'admin.enrollments.times.status.current', tone: 'success' },
  held: { label: 'admin.enrollments.times.status.held', tone: 'warning' },
  replaced: { label: 'admin.enrollments.times.status.replaced', tone: 'neutral' },
};

export const REQUEST_STATE: Readonly<
  Record<AdminTimeRequest['state'], { readonly label: MessageKey; readonly tone: StatusTone }>
> = {
  open: { label: 'admin.enrollments.times.state.open', tone: 'warning' },
  accepted: { label: 'admin.enrollments.times.state.accepted', tone: 'success' },
  refused: { label: 'admin.enrollments.times.state.refused', tone: 'danger' },
  withdrawn: { label: 'admin.enrollments.times.state.withdrawn', tone: 'neutral' },
  expired: { label: 'admin.enrollments.times.state.expired', tone: 'neutral' },
  cancelled: { label: 'admin.enrollments.times.state.cancelled', tone: 'neutral' },
};

/** An instant in the panel's zone. */
export function instant(value: string, t: Translate, locale: Locale, zone: string): string {
  return t('admin.common.dateTime', {
    date: dayMonth(value, locale, zone),
    time: timeOfDay(value, locale, zone),
  });
}

/** A weekly time: its day and `HH:MM` in the enrollment's zone, with the zone's city. */
export function weeklyTime(time: WeeklyTime, zone: string, t: Translate, locale: Locale): string {
  return t('admin.enrollments.times.time', {
    day: t('admin.enrollments.times.day', { day: String(time.dayOfWeek) }),
    time: time.startTimeLocal,
    city: cityName(zone, locale),
  });
}

/** What a request asks: a swap, a next-month swap or a next-month add. */
export function requestTitle(
  request: AdminTimeRequest,
  zone: string,
  t: Translate,
  locale: Locale,
): string {
  const proposed = weeklyTime(request.proposed, zone, t, locale);
  if (request.replaced === null) {
    return t('admin.enrollments.times.kind.nextAdd', { new: proposed });
  }
  const replaced = weeklyTime(request.replaced, zone, t, locale);
  return t(
    request.kind === 'swap'
      ? 'admin.enrollments.times.kind.swap'
      : 'admin.enrollments.times.kind.nextSwap',
    { old: replaced, new: proposed },
  );
}

/** Who sent it, by role. */
export function partyWord(party: AdminTimeRequest['sentBy'], t: Translate): string {
  return t('admin.enrollments.times.party', { party });
}

/** Where the request stands or how it closed, with its instant in the panel's zone. */
export function outcomeOf(
  request: AdminTimeRequest,
  t: Translate,
  locale: Locale,
  zone: string,
): string {
  const at = (value: string | null): string => (value === null ? '' : instant(value, t, locale, zone));
  switch (request.state) {
    case 'open':
      if (request.pausedAt !== null) {
        return t('admin.enrollments.times.outcome.paused', { when: at(request.pausedAt) });
      }
      return request.answerDueAt === null
        ? t('admin.enrollments.times.outcome.untilRenewal')
        : t('admin.enrollments.times.outcome.due', { when: at(request.answerDueAt) });
    case 'accepted':
      return t('admin.enrollments.times.outcome.accepted', { when: at(request.closedAt) });
    case 'refused':
      return t('admin.enrollments.times.outcome.refused', { when: at(request.closedAt) });
    case 'withdrawn':
      return t(
        request.isCounted
          ? 'admin.enrollments.times.outcome.withdrawnCounted'
          : 'admin.enrollments.times.outcome.withdrawnFree',
        { when: at(request.closedAt) },
      );
    case 'expired':
      return t('admin.enrollments.times.outcome.expired', { when: at(request.closedAt) });
    case 'cancelled':
      return t('admin.enrollments.times.outcome.cancelled', { when: at(request.closedAt) });
  }
}

/** Whether the administrator may return it: closed, counted and not returned yet (T041's refusals). */
export function returnable(request: AdminTimeRequest): boolean {
  return request.state !== 'open' && request.isCounted && request.returnedAt === null;
}

const REFUSED: Readonly<Record<string, MessageKey>> = {
  time_request_not_open: 'admin.enrollments.times.refused.notOpen',
  time_request_open: 'admin.enrollments.times.refused.open',
  time_request_returned: 'admin.enrollments.times.refused.returned',
  time_request_not_counted: 'admin.enrollments.times.refused.notCounted',
};

/** A refused cancel or return in plain words; a reused key's and any other failure's own. */
export function actionFailure(error: unknown): ErrorMessage {
  switch (errorCodeOf(error)) {
    case 'CONFLICT': {
      const cause = errorDetailsOf(error).find(({ path }) => path === 'cause')?.code;
      return { key: (cause === undefined ? undefined : REFUSED[cause]) ?? 'admin.shared.keyReused' };
    }
    case 'NOT_FOUND':
      return { key: 'admin.enrollments.times.refused.notFound' };
    default:
      return errorMessageKey(error, 'admin.dialogs.submitError');
  }
}
