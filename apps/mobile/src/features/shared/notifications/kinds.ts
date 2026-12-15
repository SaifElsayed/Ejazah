// T029 of specs/005-certification (FR-632, FR-608, FR-619; SRS DEC-142): what a row of the centre says
// and opens, by its kind. The words are the push's own fixed ones (`notifications.push.*`), so a row
// carries no name and no text a person wrote. A kind this build does not know, a later release's, says
// one general line and opens nothing. The tint of an unread row is its meaning: the warning's for one
// that needs the person, the success's for the rest.
//
// A row opens what it names, by the viewer's role: a payment its enrollment (the student's alone), any
// other kind its session. A row that names neither opens nothing. A target that is gone or no longer
// the person's is refused by its own screen, which says so and goes back.
import type { NotificationItem } from '@ijazah/contracts';

import type { IconName } from '../../../design/primitives';
import type { MessageKey } from '../../../i18n';

export interface KindWords {
  readonly title: MessageKey;
  readonly body: MessageKey;
  readonly icon: IconName;
  readonly tone: 'success' | 'warning';
  readonly opens: 'session' | 'enrollment' | 'nothing';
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
    opens: 'enrollment',
  },
  payment_expired: {
    title: 'notifications.push.payment_expired.title',
    body: 'notifications.push.payment_expired.body',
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
}

/** The screen `item` opens, or undefined when it opens nothing. */
export function targetOf(
  item: NotificationItem,
  targets: NotificationTargets,
): { readonly pathname: string; readonly params: { readonly id: string } } | undefined {
  const { opens } = wordsOf(item.kind);
  if (opens === 'session' && item.sessionId !== undefined) {
    return { pathname: targets.session, params: { id: item.sessionId } };
  }
  if (
    opens === 'enrollment' &&
    item.enrollmentId !== undefined &&
    targets.enrollment !== undefined
  ) {
    return { pathname: targets.enrollment, params: { id: item.enrollmentId } };
  }
  return undefined;
}
