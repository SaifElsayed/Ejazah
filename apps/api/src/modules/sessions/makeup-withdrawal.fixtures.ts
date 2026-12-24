// 004:T113 (PR #188's first review, finding 3): a withdrawal store's reads of the cases for the specs of
// the paths that settle a ruling on a session whose remedy no case holds.
import type { MakeupWithdrawalStore } from './makeup-withdrawal.service.js';

export const NO_CASE: Pick<MakeupWithdrawalStore, 'casesOf' | 'remediesOfCase' | 'closeCase'> = {
  casesOf: async () => [],
  remediesOfCase: async () => 0,
  closeCase: async () => {
    throw new Error('no case to close here');
  },
};
