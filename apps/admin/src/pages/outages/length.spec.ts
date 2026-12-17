// 004:T101: the length of an outage window is its elapsed time, read in words with no zero part.
import { describe, expect, it } from 'vitest';

import { type MessageKey, type MessageValues, translate } from '../../i18n';
import { lengthText, outageWindow, warningsOf } from './length';

const window = (start: string, end: string, timezone = 'Africa/Cairo') => {
  const end_ = (at: string) => {
    const [localDate = '', localTime = ''] = at.split(' ');
    return { localDate, localTime };
  };
  return outageWindow({ start: end_(start), end: end_(end), timezone });
};
const words = (seconds: number, locale: 'ar' | 'en') =>
  lengthText(seconds, (key: MessageKey, values?: MessageValues) =>
    translate(locale, key, values),
  ).replace(/[\u2066-\u2069]/g, '');

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('outageWindow', () => {
  it('resolves both ends in the zone', () => {
    expect(window('2026-11-10 15:30', '2026-11-10 16:15')).toEqual({
      startsAt: '2026-11-10T13:30:00Z',
      endsAt: '2026-11-10T14:15:00Z',
      seconds: 45 * MINUTE,
    });
  });

  it('counts the hour a clock change adds, and the one it takes', () => {
    // Cairo goes back on 2025-10-31 at 00:00 and forward on 2025-04-25 at 00:00.
    expect(window('2025-10-30 20:00', '2025-10-31 02:00')?.seconds).toBe(7 * HOUR);
    expect(window('2025-04-24 20:00', '2025-04-25 02:00')?.seconds).toBe(5 * HOUR);
  });

  it('is nothing for an end at or before the start, and for a zone nobody knows', () => {
    expect(window('2026-11-10 15:30', '2026-11-10 15:30')).toBeUndefined();
    expect(window('2026-11-10 15:30', '2026-11-10 15:00')).toBeUndefined();
    expect(window('2026-11-10 15:30', '2026-11-10 16:00', 'Africa/Nowhere')).toBeUndefined();
    expect(window('2026-11-10 15:30', '2026-11-10 16:00', '+02:00')).toBeUndefined();
  });
});

describe('warningsOf', () => {
  const now = new Date('2026-11-10T14:15:00Z');
  const asked = (end: string) => {
    const found = window('2026-11-10 10:15', end);
    return found === undefined ? undefined : warningsOf(found, now);
  };

  it('asks past six hours, and for an end after now, each on its own line', () => {
    expect(asked('2026-11-10 16:15')).toEqual([]);
    expect(asked('2026-11-10 16:16')).toEqual(['long', 'future']);
    expect(
      warningsOf({ startsAt: '', endsAt: '2026-11-10T14:16:00Z', seconds: HOUR }, now),
    ).toEqual(['future']);
    expect(
      warningsOf({ startsAt: '', endsAt: '2026-11-01T00:00:00Z', seconds: 6 * HOUR + 1 }, now),
    ).toEqual(['long']);
  });
});

describe('lengthText', () => {
  it.each([
    [40 * MINUTE, '40 دقيقة', '40 minutes'],
    [6 * HOUR, '6 ساعات', '6 hours'],
    [10 * DAY + 40 * MINUTE, '10 أيام و40 دقيقة', '10 days and 40 minutes'],
    [DAY + HOUR + MINUTE, 'يوم واحد وساعة واحدة ودقيقة واحدة', '1 day and 1 hour and 1 minute'],
    [2 * DAY, 'يومان', '2 days'],
  ] as const)('%i seconds', (seconds, arabic, english) => {
    expect(words(seconds, 'ar')).toBe(arabic);
    expect(words(seconds, 'en')).toBe(english);
  });
});
