// 006:T035 of specs/006-programme (B-FA lane k; FR-765; SRS FR-BOOK-15's and DEC-94's notes of
// 2026-12-01; the owner, typed in the review session: «تبدأ من أول حد … مش المفروض لو دفع علطول لو اكتر من
// 24 ساعة على الحلقة الاوى يبقى هي دي انما لو اقل يبقى اللي البداية من اللي بعدها», then «24 ساعة خليها 12
// ساعة»): a programme's paid month (the rest in full or month 1 included, both tracks) starts at the
// first occurrence of the weekly time at least the lead after the payment's confirmation, and after the
// last session; never after the pay window's end. The review session's example, the weekly time Sunday
// 18:00 Cairo (16:00Z in December), the lead 12 hours:
//   - paid Saturday 05:00 → this Sunday;
//   - paid Sunday 06:00, exactly the lead → this Sunday; 1 ms later → next Sunday;
//   - paid Sunday 07:00 → next Sunday;
//   - the months' dates follow (4 a month, weekly from the first).
// The rule (`programmeMonthStartOf`) composed with sessions' own generation (`sessionsFor`). Written
// before the rule, run red first.
import { describe, expect, it } from 'vitest';

import { type EnrollmentToSchedule, sessionsFor } from '../modules/sessions/index.js';
import { programmeMonthStartOf } from './confirm-enrollment.js';

const LEAD = 12;
/** Sunday 2026-12-06 18:00 Cairo. */
const THIS_SUNDAY = '2026-12-06';
const NEXT_SUNDAY = '2026-12-13';

const schedule: EnrollmentToSchedule = {
  id: '019a4a00-0000-7000-8000-00000000c035',
  teacherUserId: '019a4a00-0000-7000-8000-00000000c036',
  studentUserId: '019a4a00-0000-7000-8000-00000000c037',
  snapshotSessionCount: 4,
  snapshotDurationMinutes: 45,
  snapshotSlotTimezone: 'Africa/Cairo',
  slot: { dayOfWeek: 0, startTimeLocal: '18:00:00' },
} as EnrollmentToSchedule;

/** The month's dates when the payment is confirmed at `paidAt`, the last session ending at `lastEnd`. */
function datesPaidAt(paidAt: string, lastEnd = 0): readonly string[] {
  const [from, lead] = programmeMonthStartOf(new Date(paidAt), lastEnd, LEAD);
  return sessionsFor(schedule, from, lead, { count: 4, firstSequenceNumber: 2 }).map(
    (session) => session.scheduledDateLocal,
  );
}

describe('the first session after a programme’s payment (006:T035, FR-765)', () => {
  it('paid Saturday 05:00, well before the lead: this Sunday', () => {
    expect(datesPaidAt('2026-12-05T03:00:00.000Z')[0]).toBe(THIS_SUNDAY);
  });

  it('paid Sunday 06:00, exactly the lead: this Sunday (at least the lead admits the boundary)', () => {
    expect(datesPaidAt('2026-12-06T04:00:00.000Z')[0]).toBe(THIS_SUNDAY);
  });

  it('paid one millisecond under the lead: next Sunday', () => {
    expect(datesPaidAt('2026-12-06T04:00:00.001Z')[0]).toBe(NEXT_SUNDAY);
  });

  it('paid Sunday 07:00, inside the lead: next Sunday', () => {
    expect(datesPaidAt('2026-12-06T05:00:00.000Z')[0]).toBe(NEXT_SUNDAY);
  });

  it('an early payment on the pay window’s first day does not wait for its end: the next Sunday past the lead', () => {
    // The offer sent Friday 2026-12-04 10:00 Cairo, its 72 hours to Monday; paid an hour after it.
    expect(datesPaidAt('2026-12-04T09:00:00.000Z')[0]).toBe(THIS_SUNDAY);
  });

  it('the month’s dates follow the start, weekly', () => {
    expect(datesPaidAt('2026-12-05T03:00:00.000Z')).toEqual([
      '2026-12-06',
      '2026-12-13',
      '2026-12-20',
      '2026-12-27',
    ]);
  });

  it('starts after the last session when it ends past the lead (the assessment’s make-up)', () => {
    const makeupEnds = new Date('2026-12-08T16:00:00.000Z').getTime();
    expect(datesPaidAt('2026-12-05T03:00:00.000Z', makeupEnds)[0]).toBe(NEXT_SUNDAY);
  });
});
