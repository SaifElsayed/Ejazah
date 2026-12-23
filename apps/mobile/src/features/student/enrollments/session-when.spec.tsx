// 003:T136 part (32) (SRS DEC-134; 003 FR-393 as amended; notes item 32), at the student's details:
// `zonesOf` (read by `SessionWhen`, `EnrollmentTimes` and `EnrollmentDetail`) follows the one rule
// in `features/shared/room/components/ZoneLines.tsx` (`zonesShown`): the teacher's zone is shown
// beside the student's only when it gives another local time at the session's start, in Arabic and
// English. Cairo and Riyadh in July (Egypt's summer time, both UTC+3), one line; in December (Cairo
// UTC+2, Riyadh UTC+3), two.
import type { EnrollmentSession } from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import { describe, expect, it } from '@jest/globals';
import { screen } from '@testing-library/react-native';

import { renderIn } from '../../../design/primitives/__tests__/harness';
import { translate } from '../../../i18n';
import type { Direction } from '../../../lib/direction';
import { formatTime, formatWeekdayDate } from '../../../lib/formatters';
import { SessionWhen, zonesOf } from './components/SessionWhen';

const CAIRO = 'Africa/Cairo';
const RIYADH = 'Asia/Riyadh';

/** Thursday 2026-07-16 at 20:00 in Cairo (17:00Z, Egypt's summer time UTC+3): 20:00 in Riyadh too. */
const JULY: EnrollmentSession = {
  sequenceNumber: 1,
  localDate: '2026-07-16',
  startTimeLocal: '20:00',
  timezone: CAIRO,
  startsAt: '2026-07-16T17:00:00.000Z',
  endsAt: '2026-07-16T17:45:00.000Z',
};
/** Thursday 2026-12-17 at 20:00 in Cairo (18:00Z, UTC+2): 21:00 in Riyadh (UTC+3). */
const DECEMBER: EnrollmentSession = {
  sequenceNumber: 2,
  localDate: '2026-12-17',
  startTimeLocal: '20:00',
  timezone: CAIRO,
  startsAt: '2026-12-17T18:00:00.000Z',
  endsAt: '2026-12-17T18:45:00.000Z',
};

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
/** The session's line in `zone`, as `useSessionTime` writes it. */
const lineIn = (direction: Direction, session: EnrollmentSession, zone: string) =>
  translate(localeOf(direction), 'student.enrollments.sessionTime', {
    date: formatWeekdayDate(session.startsAt, zone, localeOf(direction)),
    start: formatTime(session.startsAt, zone, localeOf(direction)),
    end: formatTime(session.endsAt, zone, localeOf(direction)),
    city: cityOf(zone, localeOf(direction)) ?? zone,
  });

/** The line where one clock serves both: no city (002:T266, P91). */
const oneClock = (direction: Direction, session: EnrollmentSession, zone: string) =>
  translate(localeOf(direction), 'common.format.dateTime', {
    date: formatWeekdayDate(session.startsAt, zone, localeOf(direction)),
    time: translate(localeOf(direction), 'common.time.range', {
      start: formatTime(session.startsAt, zone, localeOf(direction)),
      end: formatTime(session.endsAt, zone, localeOf(direction)),
    }),
  });

describe('zonesOf follows ZoneLines’ rule (003:T136 (32))', () => {
  it('one zone for a Riyadh student of a Cairo session in July: one local time', () => {
    expect(zonesOf(JULY, RIYADH)).toEqual([RIYADH]);
  });

  it('two zones for a Riyadh student of a Cairo session in December, the student’s first', () => {
    expect(zonesOf(DECEMBER, RIYADH)).toEqual([RIYADH, CAIRO]);
  });
});

describe('SessionWhen (003:T136 (32))', () => {
  for (const direction of ['rtl', 'ltr'] as const) {
    it(`draws one line for a Riyadh student of a Cairo session in July (${direction})`, async () => {
      await renderIn(direction, <SessionWhen session={JULY} zone={RIYADH} />);
      expect(screen.getByText(oneClock(direction, JULY, RIYADH))).toBeTruthy();
      expect(screen.queryByText(lineIn(direction, JULY, RIYADH))).toBeNull();
      expect(screen.queryByText(lineIn(direction, JULY, CAIRO))).toBeNull();
    });

    it(`draws two lines for a Riyadh student of a Cairo session in December (${direction})`, async () => {
      await renderIn(direction, <SessionWhen session={DECEMBER} zone={RIYADH} />);
      expect(screen.getByText(lineIn(direction, DECEMBER, RIYADH))).toBeTruthy();
      expect(screen.getByText(lineIn(direction, DECEMBER, CAIRO))).toBeTruthy();
    });
  }
});
