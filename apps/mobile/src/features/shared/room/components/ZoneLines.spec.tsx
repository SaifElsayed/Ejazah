// 003:T136 part (32) (SRS DEC-134; 003 FR-393 as amended; notes item 32): a time's second line
// «بتوقيت {المدينة}» appears only when the viewer's zone gives a different local time from the
// teacher's, for the instant shown. One helper decides it (`zonesShown`) for every caller of
// `ZoneLines`, in Arabic and English: Cairo and Riyadh in December, two lines; Cairo and Cairo, one;
// Cairo and Riyadh in July, when Egypt's summer time gives Cairo Riyadh's clock, one; two zones of
// one winter clock (Cairo and Johannesburg), one.
import { cityOf } from '@ijazah/time/cities';
import { describe, expect, it } from '@jest/globals';
import { screen } from '@testing-library/react-native';

import { renderIn } from '../../../../design/primitives/__tests__/harness';
import { translate } from '../../../../i18n';
import type { Direction } from '../../../../lib/direction';
import { formatTime, formatWeekdayDate } from '../../../../lib/formatters';
import { ZoneLines, zonesShown } from './ZoneLines';

const CAIRO = 'Africa/Cairo';
const RIYADH = 'Asia/Riyadh';
const JOHANNESBURG = 'Africa/Johannesburg';
/** 16:00Z on a December Saturday: 18:00 in Cairo (UTC+2), 19:00 in Riyadh (UTC+3). */
const WINTER = '2026-12-12T16:00:00.000Z';
/** 16:00Z in July: 19:00 in Cairo (Egypt's summer time, UTC+3) and in Riyadh. */
const SUMMER = '2026-07-11T16:00:00.000Z';

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const lineIn = (direction: Direction, instant: string, zone: string) =>
  translate(localeOf(direction), 'session.pre.timeIn', {
    date: formatWeekdayDate(instant, zone, localeOf(direction)),
    time: formatTime(instant, zone, localeOf(direction)),
    city: cityOf(zone, localeOf(direction)) ?? zone,
  });

/** One clock for both: the time alone, no city (002:T266, PR #185 r1 M12; P91). */
const oneClock = (direction: Direction, instant: string) =>
  translate(localeOf(direction), 'common.format.dateTime', {
    date: formatWeekdayDate(instant, CAIRO, localeOf(direction)),
    time: formatTime(instant, CAIRO, localeOf(direction)),
  });

describe('zonesShown (003:T136 (32), FR-393 as amended)', () => {
  it('shows the viewer’s zone when it gives another local time: Cairo and Riyadh in December', () => {
    expect(zonesShown(WINTER, CAIRO, RIYADH)).toEqual([CAIRO, RIYADH]);
  });

  it('shows one zone when the viewer lives in the teacher’s: Cairo and Cairo', () => {
    expect(zonesShown(WINTER, CAIRO, CAIRO)).toEqual([CAIRO]);
  });

  it('shows one zone when two zones give one local time at the instant: Cairo and Riyadh in July', () => {
    expect(zonesShown(SUMMER, CAIRO, RIYADH)).toEqual([CAIRO]);
  });

  it('shows one zone for two zones of one winter clock: Cairo and Johannesburg', () => {
    expect(zonesShown(WINTER, CAIRO, JOHANNESBURG)).toEqual([CAIRO]);
  });
});

describe('ZoneLines (003:T136 (32))', () => {
  for (const direction of ['rtl', 'ltr'] as const) {
    it(`draws two lines for Cairo and Riyadh in December (${direction})`, async () => {
      await renderIn(
        direction,
        <ZoneLines instant={WINTER} sessionZone={CAIRO} viewerZone={RIYADH} />,
      );
      expect(screen.getByText(lineIn(direction, WINTER, CAIRO))).toBeTruthy();
      expect(screen.getByText(lineIn(direction, WINTER, RIYADH))).toBeTruthy();
    });

    it(`draws one line for Cairo and Cairo (${direction})`, async () => {
      await renderIn(
        direction,
        <ZoneLines instant={WINTER} sessionZone={CAIRO} viewerZone={CAIRO} />,
      );
      expect(screen.getAllByText(oneClock(direction, WINTER))).toHaveLength(1);
      expect(screen.queryByText(lineIn(direction, WINTER, CAIRO))).toBeNull();
    });

    it(`draws one line for Cairo and Riyadh in July, no city named (${direction})`, async () => {
      await renderIn(
        direction,
        <ZoneLines instant={SUMMER} sessionZone={CAIRO} viewerZone={RIYADH} />,
      );
      expect(screen.getByText(oneClock(direction, SUMMER))).toBeTruthy();
      expect(screen.queryByText(lineIn(direction, SUMMER, CAIRO))).toBeNull();
      expect(screen.queryByText(lineIn(direction, SUMMER, RIYADH))).toBeNull();
    });
  }
});
