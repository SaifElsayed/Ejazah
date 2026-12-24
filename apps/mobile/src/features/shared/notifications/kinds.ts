// T029 of specs/005-certification (FR-632, FR-608, FR-619; SRS DEC-142): what a row of the centre says
// and opens, by its kind. The words are the push's own fixed ones (`notifications.push.*`), for a row
// that names no one; 002:T248 (the owner's round 1, 16; SRS DEC-163): a row whose other party and times
// the server answers says them (`named.ts`), and no text a person wrote. A kind this build does not know, a later release's, says
// one general line and opens nothing. The tint of an unread row is its meaning: the warning's for one
// that needs the person, the success's for the rest.
//
// A row opens what it names, by the viewer's role: a payment its enrollment (the student's alone), any
// other kind its session. A row that names neither opens nothing. A target that is gone or no longer
// the person's is refused by its own screen, which says so and goes back.
//
// 005:T048 (decisions 11, 29; M11): the two kinds 006:T047 records for the student,
// `certificate_name_requested` and `programme_offer_received`, name the enrollment only and open
// its page, where the ijazah request's name and the programme's offer are answered. Their push words
// say «open the app», so the centre says them in words of its own (`notifications.centre.kind.*`).
//
// L2-5 (deep review 3): `payment_failed` says the payment may be tried again, so it opens the page
// that does it (`PaymentFailed`), which leaves for the enrollment when it is paid or over by then.
//
// 006:T079 (SRS DEC-183): the teacher's two of an awaited offer open the offer's page, which leaves for
// the enrollment once there is no offer to write.
//
// 005:T053 (SRS DEC-194): the three of a make-up and of a changed time open the session they name: the
// one a make-up is owed for, where it is chosen; the make-up booked; the session postponed or cancelled.
//
// 005:T054 (SRS DEC-201): a request to change a weekly time opens its enrollment for the role that must
// answer it, the teacher's on a page of its own; an opened renewal its new enrollment, as the offer's.
import type { NotificationItem } from '@ijazah/contracts';

import type { IconName } from '../../../design/primitives';
import type { MessageKey } from '../../../i18n';

export interface KindWords {
  readonly title: MessageKey;
  readonly body: MessageKey;
  readonly icon: IconName;
  readonly tone: 'success' | 'warning';
  readonly opens: 'session' | 'enrollment' | 'failedPayment' | 'offer' | 'timeRequest' | 'nothing';
}

const KINDS: Readonly<Record<string, KindWords>> = {
  session_reminder: {
    title: 'notifications.push.session_reminder.title',
    body: 'notifications.push.session_reminder.body',
    icon: 'clock',
    tone: 'success',
    opens: 'session',
  },
  cancellation_requested: {
    title: 'notifications.push.cancellation_requested.title',
    body: 'notifications.push.cancellation_requested.body',
    icon: 'calendar',
    tone: 'warning',
    opens: 'session',
  },
  cancellation_request_accepted: {
    title: 'notifications.push.cancellation_request_accepted.title',
    body: 'notifications.push.cancellation_request_accepted.body',
    icon: 'calendar',
    tone: 'success',
    opens: 'session',
  },
  cancellation_request_declined: {
    title: 'notifications.push.cancellation_request_declined.title',
    body: 'notifications.push.cancellation_request_declined.body',
    icon: 'calendar',
    tone: 'success',
    opens: 'session',
  },
  payment_confirmed: {
    title: 'notifications.push.payment_confirmed.title',
    body: 'notifications.push.payment_confirmed.body',
    icon: 'credit-card',
    tone: 'success',
    opens: 'enrollment',
  },
  payment_failed: {
    title: 'notifications.push.payment_failed.title',
    body: 'notifications.push.payment_failed.body',
    icon: 'credit-card',
    tone: 'warning',
    opens: 'failedPayment',
  },
  payment_expired: {
    title: 'notifications.push.payment_expired.title',
    body: 'notifications.push.payment_expired.body',
    icon: 'credit-card',
    tone: 'warning',
    opens: 'enrollment',
  },
  certificate_name_requested: {
    title: 'notifications.centre.kind.certificate_name_requested.title',
    body: 'notifications.centre.kind.certificate_name_requested.body',
    icon: 'award',
    tone: 'warning',
    opens: 'enrollment',
  },
  programme_offer_received: {
    title: 'notifications.centre.kind.programme_offer_received.title',
    body: 'notifications.centre.kind.programme_offer_received.body',
    icon: 'file-text',
    tone: 'warning',
    opens: 'enrollment',
  },
  programme_offer_requested: {
    title: 'notifications.push.programme_offer_requested.title',
    body: 'notifications.push.programme_offer_requested.body',
    icon: 'file-text',
    tone: 'warning',
    opens: 'offer',
  },
  programme_offer_late: {
    title: 'notifications.push.programme_offer_late.title',
    body: 'notifications.push.programme_offer_late.body',
    icon: 'file-text',
    tone: 'warning',
    opens: 'offer',
  },
  makeup_proposed: {
    title: 'notifications.push.makeup_proposed.title',
    body: 'notifications.push.makeup_proposed.body',
    icon: 'calendar',
    tone: 'warning',
    opens: 'session',
  },
  makeup_booked: {
    title: 'notifications.push.makeup_booked.title',
    body: 'notifications.push.makeup_booked.body',
    icon: 'calendar',
    tone: 'success',
    opens: 'session',
  },
  session_time_changed: {
    title: 'notifications.push.session_time_changed.title',
    body: 'notifications.push.session_time_changed.body',
    icon: 'calendar',
    tone: 'warning',
    opens: 'session',
  },
  time_request_received: {
    title: 'notifications.push.time_request_received.title',
    body: 'notifications.push.time_request_received.body',
    icon: 'calendar',
    tone: 'warning',
    opens: 'timeRequest',
  },
  renewal_opened: {
    title: 'notifications.push.renewal_opened.title',
    body: 'notifications.push.renewal_opened.body',
    icon: 'credit-card',
    tone: 'warning',
    opens: 'enrollment',
  },
};

const OTHER: KindWords = {
  title: 'notifications.centre.other.title',
  body: 'notifications.centre.other.body',
  icon: 'bell',
  tone: 'success',
  opens: 'nothing',
};

export function wordsOf(kind: string): KindWords {
  return KINDS[kind] ?? OTHER;
}

/** The role's screens a row opens, each taking the `id` it names. */
export interface NotificationTargets {
  readonly session: string;
  /** The student's: a teacher's rows name no payment. */
  readonly enrollment?: string;
  /** The student's: the page of a payment that failed, taking `enrollmentId` and `from`. */
  readonly failedPayment?: string;
  /** 006:T079: the teacher's, the offer to write, taking `enrollmentId`. */
  readonly offer?: string;
  /** 005:T054: the teacher's, the enrollment a request is on, taking `enrollmentId`. */
  readonly timeRequest?: string;
}

/** `from` on the failed payment's page: opened from a notification, maybe long after. */
export const FROM_NOTIFICATION = 'notification';

/** The screen `item` opens, or undefined when it opens nothing. */
export function targetOf(
  item: NotificationItem,
  targets: NotificationTargets,
): { readonly pathname: string; readonly params: Readonly<Record<string, string>> } | undefined {
  const { opens } = wordsOf(item.kind);
  if (opens === 'session' && item.sessionId !== undefined) {
    return { pathname: targets.session, params: { id: item.sessionId } };
  }
  if (
    opens === 'failedPayment' &&
    item.enrollmentId !== undefined &&
    targets.failedPayment !== undefined
  ) {
    return {
      pathname: targets.failedPayment,
      params: { enrollmentId: item.enrollmentId, from: FROM_NOTIFICATION },
    };
  }
  if (opens === 'offer' && item.enrollmentId !== undefined && targets.offer !== undefined) {
    return { pathname: targets.offer, params: { enrollmentId: item.enrollmentId } };
  }
  if (
    opens === 'timeRequest' &&
    item.enrollmentId !== undefined &&
    targets.timeRequest !== undefined
  ) {
    return { pathname: targets.timeRequest, params: { enrollmentId: item.enrollmentId } };
  }
  if (
    (opens === 'enrollment' || opens === 'failedPayment' || opens === 'timeRequest') &&
    item.enrollmentId !== undefined &&
    targets.enrollment !== undefined
  ) {
    return { pathname: targets.enrollment, params: { id: item.enrollmentId } };
  }
  return undefined;
}
