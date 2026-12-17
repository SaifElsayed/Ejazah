// 004:T101 (V12): the outage window as the form holds it, for the dialog's words only: its two
// instants, its elapsed length (so a clock change inside the window counts right), and what is
// asked about a second time. The server resolves what is sent, and refuses what is nothing here.
import { resolveLocalDateTime, TimeError } from '@ijazah/time';
import { secondsUntil } from '@ijazah/time/calendar';

import type { useT } from '../../i18n';
import type { RecordInput } from './queries';

const MINUTE_SECONDS = 60;
const HOUR_SECONDS = 60 * MINUTE_SECONDS;
const DAY_SECONDS = 24 * HOUR_SECONDS;

/** Past this an outage is asked about again. It guards typing and changes no one's time, so it is
 * the panel's constant and not a setting. */
export const LONG_OUTAGE_HOURS = 6;

export interface OutageWindow {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly seconds: number;
}

/** The window's instants and length; nothing for an unknown zone or an end not after the start. */
export function outageWindow({
  start,
  end,
  timezone,
}: Pick<RecordInput, 'start' | 'end' | 'timezone'>): OutageWindow | undefined {
  const instant = ({ localDate, localTime }: RecordInput['start']) =>
    resolveLocalDateTime({ localDate, localTime: `${localTime}:00`, timezone }).startsAt;
  try {
    const startsAt = instant(start);
    const endsAt = instant(end);
    const seconds = secondsUntil(endsAt, new Date(startsAt));
    return seconds === 0 ? undefined : { startsAt, endsAt, seconds };
  } catch (error: unknown) {
    if (error instanceof TimeError) return undefined;
    throw error;
  }
}

export type OutageWarning = 'long' | 'future';

/** What a window is asked about again for: longer than six hours, or an end after now. */
export function warningsOf(window: OutageWindow, now: Date): readonly OutageWarning[] {
  return [
    ...(window.seconds > LONG_OUTAGE_HOURS * HOUR_SECONDS ? (['long'] as const) : []),
    ...(secondsUntil(window.endsAt, now) > 0 ? (['future'] as const) : []),
  ];
}

/** «10 أيام و40 دقيقة»: days, hours and minutes, a part that is zero left out. */
export function lengthText(seconds: number, t: ReturnType<typeof useT>): string {
  const days = Math.floor(seconds / DAY_SECONDS);
  const hours = Math.floor((seconds % DAY_SECONDS) / HOUR_SECONDS);
  const minutes = Math.floor((seconds % HOUR_SECONDS) / MINUTE_SECONDS);
  return [
    ...(days > 0 ? [t('admin.outages.dialog.length.days', { count: days })] : []),
    ...(hours > 0 ? [t('admin.outages.dialog.length.hours', { count: hours })] : []),
    ...(minutes > 0 ? [t('admin.common.minutes', { count: minutes })] : []),
  ].reduce((first, second) => t('admin.outages.dialog.length.and', { first, second }));
}
