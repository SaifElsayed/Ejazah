// 006:T082 (SRS DEC-199): the page of an enrollment the teacher did not go on with, before its rest was
// paid: the administration is reviewing the return of the assessment's fee, or has decided it, and the
// way to the support. Nothing goes back by itself, so no amount and no day is promised.
import type { ProgrammeGetOutput } from '@ijazah/contracts';
import { View } from 'react-native';

import { Banner } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { SupportRow } from '../../../shared/sessions/components/DisputePanel';

export function AssessmentFeeReview({
  review,
}: {
  readonly review: ProgrammeGetOutput['feeReview'];
}) {
  const t = useT();
  if (review === undefined) return null;
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <Banner icon={{ name: review === 'open' ? 'clock' : 'info' }} tone="neutral">
        {t(`programme.student.feeReview.${review}`)}
      </Banner>
      <SupportRow />
    </View>
  );
}
