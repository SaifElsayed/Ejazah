// T078 (FR-190 to FR-194): the payout route draws the screen of the state `teacher.payout.get`
// answers: not configured, `PayoutStart`; pending, `PayoutSetup`; verified, `PayoutVerified`;
// rejected, `PayoutRejected`. The approved screen, the account's row and the packages' banner all
// lead here, so each lands on the state the server holds. 002:T246: a verification's outcome is
// remembered for the teacher, so the verified pages wait for the account read.
import { Skeleton } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import { usePayout } from '../api';
import { PayoutHeader } from '../components/PayoutHeader';
import { PayoutRejected } from './PayoutRejected';
import { PayoutSetup } from './PayoutSetup';
import { PayoutStart } from './PayoutStart';
import { PayoutVerified } from './PayoutVerified';

export function Payout() {
  const t = useT();
  const payout = usePayout();
  const me = useMe();
  const answer = payout.data;
  const account = me.data;
  if (answer === undefined || (answer.state === 'verified' && account === undefined)) {
    const failed = answer === undefined ? payout : me;
    return (
      <StackScreen header={<PayoutHeader title={t('teacher.payout.start.title')} />}>
        <NotLoaded
          failed={failed.isError}
          error={failed.error}
          onRetry={() => void failed.refetch()}
          loading={<Skeleton shape="block" />}
        />
      </StackScreen>
    );
  }
  if (answer.state === 'not_configured') return <PayoutStart />;
  if (answer.state === 'pending_verification') return <PayoutSetup payout={answer} />;
  if (answer.state === 'verified' && account !== undefined) {
    return (
      <PayoutVerified
        key={answer.verifiedAt}
        payout={answer}
        zone={account.timezone}
        userId={account.userId}
      />
    );
  }
  return <PayoutRejected payout={answer} />;
}
