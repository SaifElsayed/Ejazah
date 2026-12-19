// T084 (FR-140, ADR 0015 D1, D4): the student's deletion (DeleteAccount), at
// `(student)/account/delete`. The board's banner counts the active enrollments with their teacher
// and says the upcoming sessions are cancelled without compensation; no enrollment exists in this
// phase, so the banner says there is none (the count is zero). «ما يُحذف» keeps the personal data
// and leaves out the chats and review comments; «ما يبقى» leaves out the issued ijazahs and the
// payment and session records, none of which exists yet, and says the activity log stays without the
// personal data (R-HONEST, as in B14d-2 and B15; the board's lines stay in the catalogue for their
// phases). The word, either language's, opens the last confirmation.
//
// T080 of specs/004-sessions (FR-511; SRS FR-AUTH-14 as amended; the note under T080, Q-O3 (a′)):
// the banner is one neutral sentence for both roles, that the deletion is final, saying nothing of
// enrollments (the screen is the same for every account); a deletion refused for an ongoing
// enrollment is said by the last confirmation (`DeletionSheet`).
//
// R1 T206 (SRS DEC-136): the banner and the lists give way to two lines, that the account closes now
// and is erased when the grace ends, and how to cancel; the hint says a new sign-in follows.
// 002:T234 (frames st119, st121): the page reads the deletion's pre-check; a refusal blocks it before
// any typing with the count of the student's ongoing enrollments.
import { useT } from '../../../../i18n';
import { DeletionScreen } from '../../../shared/deletion';
import { DeleteAccountSheet } from '../components/DeleteAccountSheet';
import { leaveToAccount } from '../navigation';

export function DeleteAccount() {
  const t = useT();
  return (
    <DeletionScreen
      onLeave={leaveToAccount}
      copy={{
        title: t('account.delete.title'),
        confirmLabel: t('account.delete.confirmLabel'),
        confirmHint: t('account.delete.grace.reauthHint'),
        submit: t('account.delete.submit'),
        ongoing: (count) => t('account.delete.blocked.activeEnrollments', { count }),
      }}
      sheet={(props) => <DeleteAccountSheet {...props} />}
    />
  );
}
