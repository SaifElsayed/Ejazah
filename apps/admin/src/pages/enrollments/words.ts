// 006:T045 of specs/006-programme (B-MW lane g; SRS DEC-125; FR-785; owner-decisions §C3 23, 24):
// the words of an enrollment's times and requests: a time's status, a request's kind, state and
// outcome (every automatic closing in its own words from `close_cause`, with its instant), and the administrator's two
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

/**
 * What a request asks: a swap, a next-month swap or a next-month add; §H 67, a return to `proposed`
 * from the swap it names (`returned`, found in the same list), its new time freed.
 */
export function requestTitle(
  request: AdminTimeRequest,
  zone: string,
  t: Translate,
  locale: Locale,
  returned?: AdminTimeRequest,
): string {
  const proposed = weeklyTime(request.proposed, zone, t, locale);
  if (request.kind === 'next_return' && returned !== undefined) {
    return t('admin.enrollments.times.kind.nextReturn', {
      old: proposed,
      new: weeklyTime(returned.proposed, zone, t, locale),
    });
  }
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

/** A refused request's own cause (`close_cause`, §H 59 (2)): the receiver, or the automatic closing. */
const REFUSED_CAUSE: Readonly<Record<string, MessageKey>> = {
  closed_enrollment_ended: 'admin.enrollments.times.outcome.closedEnrollmentEnded',
  closed_time_inactive: 'admin.enrollments.times.outcome.closedTimeInactive',
  closed_renewal_off: 'admin.enrollments.times.outcome.closedRenewalOff',
  closed_at_renewal: 'admin.enrollments.times.outcome.closedAtRenewal',
};

const RECEIVER: Readonly<Record<AdminTimeRequest['sentBy'], AdminTimeRequest['sentBy']>> = {
  student: 'teacher',
  teacher: 'student',
};

function refusedOutcome(request: AdminTimeRequest, when: string, t: Translate): string {
  if (request.closeCause === 'refused_by_receiver') {
    return t('admin.enrollments.times.outcome.refusedByReceiver', {
      party: partyWord(RECEIVER[request.sentBy], t),
      when,
    });
  }
  const cause = request.closeCause === null ? undefined : REFUSED_CAUSE[request.closeCause];
  // A row closed before the cause was recorded carries none (ERD §15 rule 103).
  return t(cause ?? 'admin.enrollments.times.outcome.refusedNoCause', { when });
}

/** Where the request stands or how it closed, with its instant in the panel's zone. */
export function outcomeOf(
  request: AdminTimeRequest,
  t: Translate,
  locale: Locale,
  zone: string,
): string {
  const at = (value: string | null): string =>
    value === null ? '' : instant(value, t, locale, zone);
  switch (request.state) {
    case 'open':
      if (request.pausedAt !== null) {
        return t('admin.enrollments.times.outcome.paused', { when: at(request.pausedAt) });
      }
      return request.answerDueAt === null
        ? t('admin.enrollments.times.outcome.untilRenewal')
        : t('admin.enrollments.times.outcome.due', { when: at(request.answerDueAt) });
    case 'accepted':
      // B-MW lane h (§H 66 (3)): an accepted next-month change the student later undid (rule 105).
      if (request.undoneAt === null) {
        return t('admin.enrollments.times.outcome.accepted', { when: at(request.closedAt) });
      }
      // §H 67: a swap the teacher's accept of the student's return undid.
      return t(
        request.undoCause === 'returned_by_request'
          ? 'admin.enrollments.times.outcome.acceptedThenReturned'
          : 'admin.enrollments.times.outcome.acceptedThenUndone',
        { accepted: at(request.closedAt), undone: at(request.undoneAt) },
      );
    case 'refused':
      return refusedOutcome(request, at(request.closedAt), t);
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

/** B-MW lane h (§H 66 (3)): an undo's cause in plain words (rule 105), by `undo_cause`. */
export const UNDO_CAUSE: Readonly<Record<NonNullable<AdminTimeRequest['undoCause']>, MessageKey>> =
  {
    removed_by_student: 'admin.enrollments.times.undoCause.removed_by_student',
    returned_by_request: 'admin.enrollments.times.undoCause.returned_by_request',
  };

/** Whether the administrator may return it: closed, counted and not returned yet (T041's refusals). */
export function returnable(request: AdminTimeRequest): boolean {
  return request.state !== 'open' && request.isCounted && request.returnedAt === null;
}

const REFUSED: Readonly<Record<string, MessageKey>> = {
  time_request_not_open: 'admin.enrollments.times.refused.notOpen',
  time_request_open: 'admin.enrollments.times.refused.open',
  time_request_returned: 'admin.enrollments.times.refused.excluded',
  time_request_not_counted: 'admin.enrollments.times.refused.notCounted',
};

/** A refused cancel or return in plain words; a reused key's and any other failure's own. */
export function actionFailure(error: unknown): ErrorMessage {
  switch (errorCodeOf(error)) {
    case 'CONFLICT': {
      const cause = errorDetailsOf(error).find(({ path }) => path === 'cause')?.code;
      return {
        key: (cause === undefined ? undefined : REFUSED[cause]) ?? 'admin.shared.keyReused',
      };
    }
    case 'NOT_FOUND':
      return { key: 'admin.enrollments.times.refused.notFound' };
    default:
      return errorMessageKey(error, 'admin.dialogs.submitError');
  }
}
