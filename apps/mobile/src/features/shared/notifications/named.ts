// 002:T248 (diff D Q2; frames te20, te21, st20; SRS DEC-163): the words of a row that names the other
// party, built from what `notifications.list` answers at the read; the push itself carries ids only. A
// row without what its words need (an older server's, a kind this build does not know) keeps the
// fixed words of `kinds.ts`.
//
// What a time makes false is not said (R-HONEST): the reminder counts the time left while the session
// is ahead and still planned, then reads «تذكير بحلقتك» with its date; «رُدّ قبل…» and «ادفع قبل…» show
// while served and still ahead of `now`, the server's instant carried on while the page stays open.
import type { NotificationItem } from '@ijazah/contracts';
import { addSeconds, localDateIn } from '@ijazah/time';
import { calendarDaysBefore, secondsUntil } from '@ijazah/time/calendar';
import { useEffect, useState } from 'react';

import { useT } from '../../../i18n';
import { useFormatters, weekdayIn } from '../../../lib/formatters';
import { usePartyName, useTitledFor } from '../../../lib/party';
import { usePackageName } from '../packages';
import { wordsOf } from './kinds';

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const MINUTE_MS = 60_000;
const MS_PER_SECOND = 1000;
/** Further ahead than any reminder is sent: the days counted stop here. */
const MOST_DAYS = 60;

export interface RowWords {
  readonly title: string;
  readonly body: string;
}

/**
 * The server's instant now: `answeredAt`, its last answer's, and what the phone counted since it was
 * read at `readAt`. The phone's own clock is never compared with a server's time.
 */
export function useServerNow(answeredAt: string | undefined, readAt: number): Date {
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), MINUTE_MS);
    return () => clearInterval(timer);
  }, []);
  if (answeredAt === undefined) return new Date(clock);
  const passed = Math.max(0, Math.floor((clock - readAt) / MS_PER_SECOND));
  return new Date(addSeconds(new Date(answeredAt), passed));
}

/** `item`'s title and second line at `now`, its times in `zone`. */
export function useRowWords(item: NotificationItem, zone: string, now: Date): RowWords {
  const t = useT();
  const format = useFormatters();
  const partyName = usePartyName();
  const titled = useTitledFor(item.person?.gender);
  const packageName = usePackageName();

  const { person, track, session, move, purchase, payBy } = item;
  const words = wordsOf(item.kind);
  const fixed: RowWords = { title: t(words.title), body: t(words.body) };
  if (person === undefined || track === undefined) return fixed;

  const shown = partyName(person, person.role);
  const named = !person.deleted && person.displayNameOrNull !== null;
  const name = named && person.role === 'teacher' ? titled(shown) : shown;
  const subject = packageName({ track });
  const ahead = (instant: string | undefined): instant is string =>
    instant !== undefined && new Date(instant) > now;
  const withName = (line: string) => t('notifications.centre.named.withName', { name, line });
  const dated = (instant: string) =>
    t('common.format.dateTime', {
      date: format.weekdayDate(instant, zone),
      time: format.time(instant, zone),
    });
  const when = (instant: string) =>
    t('notifications.centre.named.when', {
      date: format.weekdayDate(instant, zone),
      time: format.time(instant, zone),
    });

  const reminderTitle = (startsAt: string): string => {
    const minutes = Math.ceil(secondsUntil(startsAt, now) / SECONDS_PER_MINUTE);
    if (minutes < MINUTES_PER_HOUR)
      return t('notifications.teacher.sessionSoon.title', { minutes });
    const today = localDateIn(now, zone);
    const day = localDateIn(new Date(startsAt), zone);
    let days = 0;
    while (days < MOST_DAYS && calendarDaysBefore(day, days) > today) days += 1;
    if (days === 0) {
      return t('notifications.centre.named.reminder.hours', {
        count: Math.floor(minutes / MINUTES_PER_HOUR),
      });
    }
    return days === 1
      ? t('notifications.items.reminderTomorrow.title')
      : t('notifications.centre.named.reminder.days', { count: days });
  };

  /** «ادفع قبل…» while it can still be paid, else what the payment was for. */
  const payLine = () =>
    withName(
      ahead(payBy)
        ? t('notifications.centre.named.payBefore', {
            by: t('notifications.centre.named.when', {
              date: format.date(payBy, zone),
              time: format.time(payBy, zone),
            }),
          })
        : subject,
    );

  switch (item.kind) {
    case 'session_reminder': {
      if (session === undefined) return fixed;
      const { startsAt } = session;
      const coming = session.scheduled && ahead(startsAt);
      const today = localDateIn(now, zone) === localDateIn(new Date(startsAt), zone);
      return {
        title: coming ? reminderTitle(startsAt) : fixed.title,
        body:
          person.role === 'teacher'
            ? t('notifications.items.reminderTomorrow.body', {
                date: format.weekdayDate(startsAt, zone),
                time: format.time(startsAt, zone),
                teacher: name,
              })
            : t('notifications.teacher.sessionSoon.meta', {
                student: name,
                subject,
                time: coming && today ? format.time(startsAt, zone) : dated(startsAt),
              }),
      };
    }
    // 005:T053: the session by its other party and its own time.
    case 'makeup_proposed':
    case 'makeup_booked':
    case 'session_time_changed':
      return session === undefined
        ? fixed
        : { title: fixed.title, body: withName(dated(session.startsAt)) };
    case 'cancellation_requested': {
      if (move === undefined) return fixed;
      const line = t('notifications.centre.named.move.line', {
        from: when(move.from),
        picked: move.to === undefined ? 'no' : 'yes',
        to: move.to === undefined ? '' : when(move.to),
        open: ahead(move.answerBy) ? 'yes' : 'no',
        by: ahead(move.answerBy) ? when(move.answerBy) : '',
      });
      return named || person.deleted
        ? { title: t('notifications.centre.named.move.requested', { name }), body: line }
        : { title: t('notifications.centre.named.move.requestedUnnamed'), body: withName(line) };
    }
    case 'cancellation_request_accepted':
      // Agreed without a new time: a cancellation, which the fixed words say.
      if (move?.to === undefined) return fixed;
      return {
        title: t('notifications.centre.named.move.accepted'),
        body: withName(
          t('notifications.centre.named.move.line', {
            from: when(move.from),
            picked: 'yes',
            to: when(move.to),
            open: 'no',
            by: '',
          }),
        ),
      };
    case 'cancellation_request_declined':
      if (move === undefined) return fixed;
      return {
        title: t('notifications.centre.named.move.declined'),
        body: withName(
          t('notifications.centre.named.move.kept', {
            from: when(move.from),
            stands: session?.scheduled === true ? 'yes' : 'no',
          }),
        ),
      };
    case 'payment_confirmed': {
      // A programme's names no package.
      if (purchase === undefined) return { title: fixed.title, body: withName(subject) };
      const { sessionCount: sessions, weeklyTimes, firstSessionStartsAt: first } = purchase;
      const bought = t('common.package.short', { subject, sessions });
      if (first === undefined) return { title: fixed.title, body: bought };
      return {
        title: fixed.title,
        body:
          weeklyTimes === 1
            ? t('notifications.items.paymentConfirmed.body', {
                subject,
                sessions,
                weekday: format.eachWeekday(weekdayIn(first, zone)),
                time: format.time(first, zone),
                date: format.date(first, zone),
              })
            : t('notifications.centre.named.paidFirst', { package: bought, first: when(first) }),
      };
    }
    case 'payment_failed':
    // 005:T054: paid before its own end, as the offer.
    case 'renewal_opened':
      return { title: fixed.title, body: payLine() };
    case 'payment_expired':
    // 005:T054: who sent the request; its times are on the page it opens.
    case 'time_request_received':
      return { title: fixed.title, body: withName(subject) };
    case 'programme_offer_received':
      return {
        title:
          person.gender === undefined
            ? fixed.title
            : t('notifications.centre.named.offer', { gender: person.gender }),
        body: payLine(),
      };
    case 'programme_offer_requested':
    case 'programme_offer_late':
      return { title: fixed.title, body: withName(t('notifications.centre.named.writeOffer')) };
    case 'certificate_name_requested':
      return {
        title: fixed.title,
        body: withName(t('notifications.centre.named.certificateName')),
      };
    default:
      return fixed;
  }
}
