// T051 (screens.md §14, «Status words»): the badges the teacher's day and students draw. An
// enrollment's status beside its track (`TrackBadge`, the packages tab's); a session's status in
// SessionStates' words and tones, one word for both statuses the administration reviews, and
// «ألغتها الإدارة» neutral everywhere (decision 19).
import type { EnrollmentStatus, PackageTrack, SessionStatus } from '@ijazah/contracts';
import { View } from 'react-native';

import { Badge } from '../../../../design/primitives';
import type { StatusTone } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { TrackBadge } from '../../packages';

const ENROLLMENT: Readonly<Record<EnrollmentStatus, { key: MessageKey; tone: StatusTone }>> = {
  pending_payment: { key: 'status.enrollment.pendingPayment', tone: 'warning' },
  confirmed: { key: 'status.enrollment.confirmed', tone: 'success' },
  completed: { key: 'status.enrollment.completed', tone: 'neutral' },
  terminated_no_show: { key: 'status.enrollment.terminatedNoShow', tone: 'warning' },
  cancelled: { key: 'status.enrollment.cancelled', tone: 'neutral' },
};

const SESSION: Readonly<Record<SessionStatus, { key: MessageKey; tone: StatusTone }>> = {
  scheduled: { key: 'status.session.scheduled', tone: 'neutral' },
  done: { key: 'status.session.done', tone: 'success' },
  student_no_show: { key: 'status.session.studentNoShow', tone: 'danger' },
  teacher_no_show: { key: 'status.session.teacherNoShow', tone: 'warning' },
  both_no_show: { key: 'status.session.bothNoShow', tone: 'neutral' },
  under_threshold: { key: 'status.session.underReview', tone: 'warning' },
  provider_outage: { key: 'status.session.underReview', tone: 'warning' },
  cancelled_by_agreement: { key: 'status.session.cancelledByAgreement', tone: 'neutral' },
  cancelled_by_admin: { key: 'status.session.cancelledByAdmin', tone: 'neutral' },
  disputed: { key: 'status.session.disputed', tone: 'warning' },
  // 003:T112 (FR-POSTPONE-5): a session its party postponed, owed a make-up.
  postponed: { key: 'status.session.postponed', tone: 'neutral' },
  // 003:T131 (SRS FR-MAKEUP-1 as amended, Q-8a): a make-up the teacher's dispute withdrew.
  makeup_withdrawn: { key: 'status.session.makeupWithdrawn', tone: 'neutral' },
};

const NOT_HELD_AGREED: { key: MessageKey; tone: StatusTone } = {
  key: 'session.assessment.agreed',
  tone: 'neutral',
};

/**
 * 004:T074 (FR-506): an enrollment the server answers `paused` reads «متوقف مؤقتًا» in place of its
 * status's word, with no reason, whichever tab it sits in.
 */
const PAUSED: { key: MessageKey; tone: StatusTone } = {
  key: 'status.enrollment.paused',
  tone: 'warning',
};

/** 002:T243: «متوقف مؤقتًا» alone, on a row of «طلابي», which draws no other status (FR-506). */
export function PausedBadge() {
  const t = useT();
  return <Badge label={t(PAUSED.key)} tone={PAUSED.tone} pill={false} />;
}

/** The enrollment's status, or «متوقف مؤقتًا» when paused. */
export function EnrollmentStatusBadge({
  status,
  paused,
}: {
  readonly status: EnrollmentStatus;
  readonly paused: boolean;
}) {
  const t = useT();
  const { key, tone } = paused ? PAUSED : ENROLLMENT[status];
  return <Badge label={t(key)} tone={tone} pill={false} />;
}

/** The status over its track, at the row's end. */
export function EnrollmentBadges({
  status,
  paused,
  track,
}: {
  readonly status: EnrollmentStatus;
  readonly paused: boolean;
  readonly track: PackageTrack;
}) {
  return (
    <View style={{ alignItems: 'flex-end', gap: tokens.space['1'] }}>
      <EnrollmentStatusBadge status={status} paused={paused} />
      <TrackBadge track={track} />
    </View>
  );
}

/** 002:T243: a session's status in its word alone, for a card that draws no badge («بقية اليوم»). */
export function useSessionStatusWord(): (status: SessionStatus) => string {
  const t = useT();
  return (status) => t(SESSION[status].key);
}

/**
 * A session's status; 006:T030 (B-FA; the owner's Q-p9 (a), Q-10 (a)): «لم تتم (باتفاق الطرفين)» in place
 * of it on a session whose «did not happen» request both parties agreed.
 */
export function SessionStatusBadge({
  status,
  notHeldAgreed = false,
}: {
  readonly status: SessionStatus;
  readonly notHeldAgreed?: boolean | undefined;
}) {
  const t = useT();
  const { key, tone } = notHeldAgreed ? NOT_HELD_AGREED : SESSION[status];
  return <Badge label={t(key)} tone={tone} pill={false} />;
}
