// 006:T030 of specs/006-programme (B-FA; SRS DEC-118's note; FR-757, FR-758; the owner's Q-s8, Q-p2 (a)
// and Q-p3 (a), 2026-12-01): the student's end of an assessment that will not happen. «إلغاء التقييم لعدم
// وجود موعد مناسب» (`programme.noSuitableTime`; the session screen draws it once `noTimeCancelOpensAt`
// has come) and the refund request after the teacher's second absence (`programme.requestRefund`, drawn
// only while `programme.get` answers `refundRequestOpen`): «اطلب استرداد المبلغ» on a paid assessment,
// «أعد إليّ فرصتي المجانية» on a free one. Both read the assessment's kind from `programme.get` and draw
// nothing on any other kind. A confirmation says what happens by the kind (the administration's refund
// case, or the free chance returned), then it is sent keyed (`useProgrammeActions`), the enrollment's
// screens read again; each refusal of the server in its words.
import type { ProgrammeAssessmentEndRefusal } from '@ijazah/contracts';
import { useState } from 'react';

import { Banner, Button, Dialog, Text } from '../../../../design/primitives';
import { type MessageKey, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { errorCodeOf, errorDetailsOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { useProgramme, useProgrammeActions } from '../api';

export type AssessmentEndAction = 'noSuitableTime' | 'requestRefund';

const LABEL: Readonly<Record<AssessmentEndAction, Readonly<Record<'paid' | 'free', MessageKey>>>> =
  {
    noSuitableTime: {
      paid: 'session.assessment.end.noTime',
      free: 'session.assessment.end.noTime',
    },
    requestRefund: {
      paid: 'session.assessment.end.refundPaid',
      free: 'session.assessment.end.refundFree',
    },
  };

const TEXT: Readonly<Record<'paid' | 'free', MessageKey>> = {
  paid: 'session.assessment.end.paidText',
  free: 'session.assessment.end.freeText',
};

const REFUSAL: Readonly<Record<ProgrammeAssessmentEndRefusal, MessageKey>> = {
  closed: 'session.assessment.end.refused.closed',
  not_teacher_postponed: 'session.assessment.end.refused.notTeacherPostponed',
  no_time_wait_not_passed: 'session.assessment.end.refused.waitNotPassed',
  new_time_booked: 'session.assessment.end.refused.newTimeBooked',
  not_absent_twice: 'session.assessment.end.refused.notAbsentTwice',
};

function isRefusal(cause: string): cause is ProgrammeAssessmentEndRefusal {
  return Object.hasOwn(REFUSAL, cause);
}

/**
 * The words for a refused end, by its `details.cause`, the teacher named by the student's own `gender`;
 * any other failure the generic one.
 */
export function assessmentEndRefusalOf(caught: unknown, gender: 'female' | 'male'): ErrorMessage {
  const cause = errorDetailsOf(caught).find(({ path }) => path === 'cause')?.code;
  if (errorCodeOf(caught) === 'CONFLICT' && cause !== undefined && isRefusal(cause)) {
    return { key: REFUSAL[cause], values: { gender } };
  }
  return genericErrorKey(caught, 'common.state.actionError');
}

export function AssessmentEnd({
  enrollmentId,
  action,
}: {
  readonly enrollmentId: string;
  readonly action: AssessmentEndAction;
}) {
  const t = useT();
  const read = useProgramme(enrollmentId, true);
  const actions = useProgrammeActions(enrollmentId);
  const gender = useMe().data?.gender ?? 'male';
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const kind = read.data?.assessmentKind;
  if (kind !== 'paid' && kind !== 'free') return null;
  if (action === 'requestRefund' && read.data?.refundRequestOpen !== true) return null;
  const label = t(LABEL[action][kind]);

  async function send(): Promise<void> {
    setAsking(false);
    setBusy(true);
    setFailure(null);
    try {
      await (action === 'noSuitableTime' ? actions.noSuitableTime() : actions.requestRefund());
    } catch (caught: unknown) {
      setFailure(assessmentEndRefusalOf(caught, gender));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        label={label}
        variant="secondary"
        layout="block"
        loading={busy}
        disabled={busy}
        onPress={() => setAsking(true)}
      />
      <Dialog
        open={asking}
        title={label}
        actions={[
          { label: t('common.action.back'), variant: 'secondary', onPress: () => setAsking(false) },
          { label: t('common.action.confirm'), variant: 'danger', onPress: () => void send() },
        ]}
      >
        <Text>{t(TEXT[kind])}</Text>
      </Dialog>
      {failure === null ? null : (
        <Banner icon={{ name: 'triangle-alert' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </>
  );
}
