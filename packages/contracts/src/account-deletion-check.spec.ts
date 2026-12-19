// 002:T234 (frames st119, st121; E's te70, te71): `account.deletionCheck`'s answer, the deletion
// page's read before any typing: the refusal `account.delete` would give (its cause and count) or
// none, and the instant the account would be erased if closed now.
import { describe, expect, it } from 'vitest';

import { deletionCheckOutput } from './account.js';

const ERASES_AT = '2027-01-18T08:00:00.000Z';

describe('account.deletionCheck’s answer (002:T234)', () => {
  it('carries no refusal and the erase instant', () => {
    expect(deletionCheckOutput.parse({ refusal: null, erasesAt: ERASES_AT })).toEqual({
      refusal: null,
      erasesAt: ERASES_AT,
    });
  });

  it.each(['active_enrollments', 'pending_ijazah_requests'] as const)(
    'carries a %s refusal with its count',
    (cause) => {
      const answer = { refusal: { cause, count: 2 }, erasesAt: ERASES_AT };
      expect(deletionCheckOutput.parse(answer)).toEqual(answer);
    },
  );

  it('refuses a count of none, another cause, or an instant that is not one', () => {
    for (const answer of [
      { refusal: { cause: 'active_enrollments', count: 0 }, erasesAt: ERASES_AT },
      { refusal: { cause: 'open_cases', count: 1 }, erasesAt: ERASES_AT },
      { refusal: null, erasesAt: 'soon' },
    ]) {
      expect(deletionCheckOutput.safeParse(answer).success).toBe(false);
    }
  });
});
