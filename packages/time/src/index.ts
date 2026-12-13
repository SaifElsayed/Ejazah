// T032: the time package over @js-temporal/polyfill. The public surface exposes the project's own
// types and never a Temporal object (FR-017, research R-4). Two distinct concepts, never conflated:
//   wall-clock in a zone (availability_slots.start_time_local + timezone)
//   absolute instant     (sessions.scheduled_start_at)
//
// The polyfill is imported here and in ./resolve.ts and nowhere else in the repository, which is
// what makes the eventual swap to native Temporal an internal change (research R-4). Nothing it
// returns escapes: every value handed back is a canonical string or a number, so a caller can
// compare, store and log it without a parser and without the library.
import { Temporal } from '@js-temporal/polyfill';

/** Calendar date with no zone and no time — `YYYY-MM-DD`. */
export type LocalDate = string;

/** Wall-clock time of day with no zone — `HH:MM:SS`, how Postgres renders a `time` column. */
export type LocalTime = string;

/** IANA zone identifier, e.g. `Africa/Cairo` — `availability_slots.timezone`. */
export type TimeZoneId = string;

/** Absolute instant in UTC — `YYYY-MM-DDTHH:MM:SSZ`. What a `sessions.*_at` column holds. */
export type UtcInstant = string;

/** `availability_slots.day_of_week`, 0–6 with 0 = Sunday, matching Postgres `EXTRACT(DOW)`. */
export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * What the zone did to the requested wall-clock time (R-TIME-7, FR-019).
 * `exact` — the local time happened once. `shifted_forward` — it never happened and was moved past
 * the gap. `first_of_two` — it happened twice and the earlier instant was taken.
 */
export type Disambiguation = 'exact' | 'shifted_forward' | 'first_of_two';

/** One weekly `availability_slots` row, as the domain sees it. */
export interface RecurringSlot {
  readonly dayOfWeek: DayOfWeek;
  readonly startTimeLocal: LocalTime;
  readonly durationMinutes: number;
  readonly timezone: TimeZoneId;
}

/** A wall-clock time in a zone, resolved to an instant. The local fields are where it *landed*. */
export interface ResolvedInstant {
  readonly localDate: LocalDate;
  readonly startTimeLocal: LocalTime;
  readonly timezone: TimeZoneId;
  readonly startsAt: UtcInstant;
  readonly utcOffsetMinutes: number;
  readonly disambiguation: Disambiguation;
}

/**
 * One resolved occurrence of a slot — a future `sessions` row's two instants. The requested fields
 * are what was asked for (T007, ADR 0009 D1: `scheduled_date_local`, `scheduled_start_time_local`),
 * the inherited local fields where it landed; they differ only when a gap shifted it forward.
 */
export interface Occurrence extends ResolvedInstant {
  readonly endsAt: UtcInstant;
  readonly requestedLocalDate: LocalDate;
  readonly requestedStartTimeLocal: LocalTime;
}

/**
 * Refusal of an input this package cannot resolve. Thrown, not returned: every call site is either
 * a validated boundary (a zod schema has already checked the shape, so a throw is a programming
 * error) or a database row (a column that fails this test is corrupt data and must stop the request
 * loudly). Named and carrying the offending field so a caller identifies it without matching on
 * message text — the same shape as the kernel's `ConfigError` and `packages/money`'s `MoneyError`.
 */
export class TimeError extends Error {
  readonly offendingField: string;
  readonly offendingValue: string;

  constructor(
    offendingField: string,
    offendingValue: string,
    detail: string,
    options?: ErrorOptions,
  ) {
    super(`Invalid ${offendingField}, refusing to resolve (FR-017): ${detail}`, options);
    this.name = 'TimeError';
    this.offendingField = offendingField;
    this.offendingValue = offendingValue;
  }
}

// Canonical forms only, in as well as out. Temporal itself would accept `20250418`, `2025-04-18T00`
// and an offset suffix; taking any of those in would mean the value that comes back out is not the
// value that went in, and a `LocalDate` would stop being comparable with `===`.
const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME_PATTERN = /^\d{2}:\d{2}:\d{2}$/;

const NANOSECONDS_PER_MINUTE = 60_000_000_000;

/**
 * Refuse anything that is not the canonical `YYYY-MM-DD` naming a real calendar date, and hand the
 * value back unchanged. Exported because `./resolve.ts` applies the same rule to `fromLocalDate`
 * under its own field name, and because a caller holding a string from outside can ask before it
 * calls. It takes and returns a plain string, so nothing about Temporal travels with it.
 */
export function assertLocalDate(offendingField: string, value: LocalDate): LocalDate {
  if (!LOCAL_DATE_PATTERN.test(value)) {
    throw new TimeError(offendingField, value, 'expected the canonical form YYYY-MM-DD');
  }
  try {
    // `overflow: 'reject'` is the difference between refusing 2025-02-30 and silently reading it
    // as 2025-02-28, which would move a lesson two days with nobody told.
    Temporal.PlainDate.from(value, { overflow: 'reject' });
  } catch (error: unknown) {
    throw new TimeError(offendingField, value, 'not a date on the calendar', { cause: error });
  }
  return value;
}

function assertLocalTime(offendingField: string, value: LocalTime): LocalTime {
  if (!LOCAL_TIME_PATTERN.test(value)) {
    throw new TimeError(offendingField, value, 'expected the canonical form HH:MM:SS');
  }
  // Temporal reads a leap second `:60` as `:59` even under `overflow: 'reject'`, a silent repair.
  if (value.endsWith(':60')) {
    throw new TimeError(offendingField, value, 'not a time on the clock');
  }
  try {
    Temporal.PlainTime.from(value, { overflow: 'reject' });
  } catch (error: unknown) {
    throw new TimeError(offendingField, value, 'not a time on the clock', { cause: error });
  }
  return value;
}

/**
 * An offset string such as `+02:00` parses as a zone and then never observes a transition, so a slot
 * stored with one would keep its summer offset all winter — the failure R-TIME-3 exists to prevent.
 * This is the fast first refusal; whether a name is in the IANA database is settled by the
 * conversion, and whether it is a place by `assertAreaLocation` after it.
 */
function assertTimeZoneShape(value: TimeZoneId): TimeZoneId {
  if (!/^[A-Za-z]/.test(value)) {
    throw new TimeError('timezone', value, 'expected an IANA zone identifier, not a fixed offset');
  }
  return value;
}

// IANA's continent and ocean areas (theory.html: names are AREA/LOCATION).
const IANA_AREAS: ReadonlySet<string> = new Set([
  'Africa',
  'America',
  'Antarctica',
  'Arctic',
  'Asia',
  'Atlantic',
  'Australia',
  'Europe',
  'Indian',
  'Pacific',
]);

/**
 * A slot's zone must name a place, so it follows that place's clock law summer and winter. W3C
 * "Working with Time Zones" §3.3.3 says to avoid special-purpose ids such as `Etc/*` and to prefer
 * continent/city over legacy ids; IANA names a place AREA/LOCATION. So `Etc/GMT-2`, `UTC`, `GMT`,
 * `EST`, `Egypt`, `US/Eastern` and `africa/cairo` all resolve in Temporal and are still refused
 * (decided by Amr in the #19 review, note under T032 and T033).
 */
function assertAreaLocation(value: TimeZoneId): void {
  const [area, location] = value.split('/');
  if (area === undefined || location === undefined || !IANA_AREAS.has(area)) {
    throw new TimeError('timezone', value, 'expected a continent/city IANA zone');
  }
}

/**
 * `value` when it is a zone a person may live by: a continent/city name the IANA database knows,
 * the same refusals a slot's zone meets (T043: `onboarding.complete` and the account's time zone,
 * FR-126). A `TimeError` naming `field` otherwise.
 */
export function assertTimeZone(field: string, value: TimeZoneId): TimeZoneId {
  if (!/^[A-Za-z]/.test(value)) {
    throw new TimeError(field, value, 'expected an IANA zone identifier, not a fixed offset');
  }
  try {
    Temporal.Now.instant().toZonedDateTimeISO(value);
  } catch (error: unknown) {
    throw new TimeError(field, value, 'not a zone in the IANA database', { cause: error });
  }
  const [area, location] = value.split('/');
  if (area === undefined || location === undefined || !IANA_AREAS.has(area)) {
    throw new TimeError(field, value, 'expected a continent/city IANA zone');
  }
  return value;
}

/** Canonical UTC render: no fractional seconds, `Z` rather than `+00:00`. */
function toUtcInstant(zoned: Temporal.ZonedDateTime): UtcInstant {
  return zoned.toInstant().toString({ smallestUnit: 'second' });
}

/**
 * One wall-clock time in one zone, resolved to the instant behind it (R-TIME-7, FR-019).
 *
 * `disambiguation: 'compatible'` is the whole reason R-4 chose Temporal: across a spring-forward
 * gap it shifts forward, across a fall-back overlap it takes the earlier instant, which is the rule
 * the constitution states rather than something assembled from primitives and hoped for.
 *
 * Reporting *which* of the three happened costs two further conversions. Version 0.5 of the
 * polyfill dropped `Temporal.TimeZone`, and with it `getPossibleInstantsFor`, which would have
 * answered this by returning zero, one or two candidates; the reduced surface that native Temporal
 * ships offers no replacement, so reaching for it would have bought a rewrite at the swap. Reading
 * `earlier` against `later` answers the same question with methods that survive the move: the two
 * agree exactly when the local time happened once, `compatible` matches `earlier` over an overlap,
 * and matches `later` — the far side of the gap — when the local time never happened at all.
 */
export function resolveLocalDateTime(input: {
  readonly localDate: LocalDate;
  readonly localTime: LocalTime;
  readonly timezone: TimeZoneId;
}): ResolvedInstant {
  const localDate = assertLocalDate('localDate', input.localDate);
  const localTime = assertLocalTime('localTime', input.localTime);
  const timezone = assertTimeZoneShape(input.timezone);

  const wallClock = Temporal.PlainDateTime.from(`${localDate}T${localTime}`);

  let earlier: Temporal.ZonedDateTime;
  let later: Temporal.ZonedDateTime;
  let resolved: Temporal.ZonedDateTime;
  try {
    earlier = wallClock.toZonedDateTime(timezone, { disambiguation: 'earlier' });
    later = wallClock.toZonedDateTime(timezone, { disambiguation: 'later' });
    resolved = wallClock.toZonedDateTime(timezone, { disambiguation: 'compatible' });
  } catch (error: unknown) {
    // The date and the time are already known good, so the zone is the only input left to blame.
    throw new TimeError('timezone', timezone, 'not a zone in the IANA database', { cause: error });
  }
  assertAreaLocation(timezone);

  const disambiguation: Disambiguation =
    Temporal.ZonedDateTime.compare(earlier, later) === 0
      ? 'exact'
      : Temporal.ZonedDateTime.compare(resolved, earlier) === 0
        ? 'first_of_two'
        : 'shifted_forward';

  return {
    // Where the instant landed, not what was asked for: over a gap this reads back `01:30:00` for a
    // requested `00:30:00`, so a caller can tell a student what actually happens (note under T029).
    localDate: resolved.toPlainDate().toString(),
    startTimeLocal: resolved.toPlainTime().toString({ smallestUnit: 'second' }),
    timezone,
    startsAt: toUtcInstant(resolved),
    // Divided rather than rounded. Every zone's offset has been a whole number of minutes since
    // long before the epoch; rounding one that was not would hide it instead of showing it.
    utcOffsetMinutes: resolved.offsetNanoseconds / NANOSECONDS_PER_MINUTE,
    disambiguation,
  };
}

/**
 * The instant `seconds` whole seconds after `from`, in canonical UTC, fractions of a second
 * dropped. R-TIME-1 keeps arithmetic on an instant inside this package, so a lifetime counted in
 * seconds, such as a signed link's (T116), is added here rather than beside its caller. A lesson's
 * time is never computed this way: it is resolved from its wall clock (`resolveLocalDateTime`).
 */
export function addSeconds(from: Date, seconds: number): UtcInstant {
  if (!Number.isSafeInteger(seconds)) {
    throw new TimeError('seconds', String(seconds), 'expected a whole number of seconds');
  }
  const epochMilliseconds = from.getTime();
  if (Number.isNaN(epochMilliseconds)) {
    throw new TimeError('from', String(from), 'not an instant');
  }
  return Temporal.Instant.fromEpochMilliseconds(epochMilliseconds)
    .add({ seconds })
    .toString({ smallestUnit: 'second' });
}

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_DAY = 86_400;

/**
 * The instant `minutes` whole minutes after `from` (T044: an access token's and a one-time code's
 * lifetimes, read in minutes from settings). The conversion lives here, beside `addSeconds`, so no
 * module carries a unit's number (the magic-number gate, FR-034).
 */
export function addMinutes(from: Date, minutes: number): UtcInstant {
  if (!Number.isSafeInteger(minutes)) {
    throw new TimeError('minutes', String(minutes), 'expected a whole number of minutes');
  }
  return addSeconds(from, minutes * SECONDS_PER_MINUTE);
}

const SECONDS_PER_HOUR = 3_600;

/**
 * The instant `hours` whole hours after `from` (T066: an administrator session's absolute lifetime
 * and an invite link's, read in hours from settings). An instant's hour: a clock change in between
 * does not move it.
 */
export function addHours(from: Date, hours: number): UtcInstant {
  if (!Number.isSafeInteger(hours)) {
    throw new TimeError('hours', String(hours), 'expected a whole number of hours');
  }
  return addSeconds(from, hours * SECONDS_PER_HOUR);
}

/**
 * The instant `days` days of 24 hours after `from` (T044: a refresh token's absolute lifetime). An
 * instant's day, never a wall-clock day: a clock change in between does not move it.
 */
export function addDays(from: Date, days: number): UtcInstant {
  if (!Number.isSafeInteger(days)) {
    throw new TimeError('days', String(days), 'expected a whole number of days');
  }
  return addSeconds(from, days * SECONDS_PER_DAY);
}

const DAYS_PER_WEEK = 7;

/**
 * The instant `weeks` weeks of seven days of 24 hours after `from` (003:T112: a postponement's week
 * and its interval per party, SRS FR-POSTPONE-1 and FR-POSTPONE-4). An instant's week, never a
 * wall-clock week: a clock change in between does not move it.
 */
export function addWeeks(from: Date, weeks: number): UtcInstant {
  if (!Number.isSafeInteger(weeks)) {
    throw new TimeError('weeks', String(weeks), 'expected a whole number of weeks');
  }
  return addDays(from, weeks * DAYS_PER_WEEK);
}

const MILLISECONDS_PER_SECOND = 1_000;

/**
 * The whole seconds from the epoch to `at`, a fraction dropped (T066: the time an RFC 6238 code is
 * counted from). The one place an instant becomes a count of seconds, so no caller divides a Date.
 */
export function unixSeconds(at: Date): number {
  const epochMilliseconds = at.getTime();
  if (Number.isNaN(epochMilliseconds)) throw new TimeError('at', String(at), 'not an instant');
  return Math.floor(epochMilliseconds / MILLISECONDS_PER_SECOND);
}

/**
 * The first instant of `localDate` in `timezone` (T067: the audit log's date filter, which the
 * admin panel sends as calendar days in the browser's zone, R-TIME-6). A day whose midnight a clock
 * change skipped starts at the first instant it has.
 */
export function startOfLocalDay(localDate: LocalDate, timezone: TimeZoneId): UtcInstant {
  const date = Temporal.PlainDate.from(assertLocalDate('localDate', localDate));
  return toUtcInstant(zonedStartOf(date, timezone));
}

/** The first instant after `localDate` in `timezone`: the day's end, exclusive (T067). */
export function endOfLocalDay(localDate: LocalDate, timezone: TimeZoneId): UtcInstant {
  const date = Temporal.PlainDate.from(assertLocalDate('localDate', localDate)).add({ days: 1 });
  return toUtcInstant(zonedStartOf(date, timezone));
}

function zonedStartOf(date: Temporal.PlainDate, timezone: TimeZoneId): Temporal.ZonedDateTime {
  const zone = assertTimeZoneShape(timezone);
  let start: Temporal.ZonedDateTime;
  try {
    start = date.toZonedDateTime({ timeZone: zone });
  } catch (error: unknown) {
    throw new TimeError('timezone', zone, 'not a zone in the IANA database', { cause: error });
  }
  assertAreaLocation(zone);
  return start;
}

const MILLISECONDS_PER_HOUR = SECONDS_PER_HOUR * MILLISECONDS_PER_SECOND;

/**
 * The whole hours from `from` to `now`, a part of an hour dropped and never below zero (T065: the
 * age of the oldest application in the admin home's queue). The reader passes its own `now`, as
 * every caller of this package does; nothing here reads the clock.
 */
export function wholeHoursSince(from: Date, now: Date): number {
  const start = from.getTime();
  if (Number.isNaN(start)) throw new TimeError('from', String(from), 'not an instant');
  const end = now.getTime();
  if (Number.isNaN(end)) throw new TimeError('now', String(now), 'not an instant');
  return Math.max(0, Math.floor((end - start) / MILLISECONDS_PER_HOUR));
}

/**
 * The calendar date a `date` column holds (T049: a person's date of birth on `account.me`). The
 * driver reads such a column as midnight UTC, so the date is the instant's in UTC, never in the
 * host's zone, which could move it a day (R-TIME-6).
 */
export function calendarDateOf(date: Date): LocalDate {
  const epochMilliseconds = date.getTime();
  if (Number.isNaN(epochMilliseconds)) {
    throw new TimeError('date', String(date), 'not an instant');
  }
  return Temporal.Instant.fromEpochMilliseconds(epochMilliseconds)
    .toZonedDateTimeISO('UTC')
    .toPlainDate()
    .toString();
}

export * from './resolve.js';
export * from './intervals.js';
export * from './percent.js';

/** The age from which a person is an adult (SRS FR-AUTH-4: "accounts under 18 shall be flagged"). */
const AGE_OF_MAJORITY_YEARS = 18;

/**
 * Whether a person born on `dateOfBirth` is under eighteen on `today`, both calendar dates (T068:
 * the admin's minor flag, computed on read and stored nowhere, FR-132). A 29 February birthday is
 * reached on 28 February in a common year, as Temporal constrains the date.
 */
export function isMinorOn(dateOfBirth: LocalDate, today: LocalDate): boolean {
  assertLocalDate('dateOfBirth', dateOfBirth);
  assertLocalDate('today', today);
  const adulthood = Temporal.PlainDate.from(dateOfBirth).add({ years: AGE_OF_MAJORITY_YEARS });
  return Temporal.PlainDate.compare(Temporal.PlainDate.from(today), adulthood) < 0;
}

/** The youngest age admitted (SRS DEC-135, FR-AUTH-4 as amended; the store's 13–15 age band). */
const MINIMUM_AGE_YEARS = 13;

/**
 * The last date of birth admitted on `today`, a calendar date (R1 T204: the onboarding's server
 * guard and the phone's date-of-birth picker read the same day): the same day thirteen years back,
 * a 29 February its year lacks falling back to the 28th, as Temporal constrains the date.
 */
export function latestBirthDateOn(today: LocalDate): LocalDate {
  assertLocalDate('today', today);
  return Temporal.PlainDate.from(today).subtract({ years: MINIMUM_AGE_YEARS }).toString();
}

/**
 * The calendar day `at` falls on in `timezone` (T068: the verification call's day may not be after
 * today in the panel's zone). The zone is checked as `startOfLocalDay` checks it: a continent/city
 * IANA zone, so `UTC` is refused.
 */
export function localDateIn(at: Date, timezone: TimeZoneId): LocalDate {
  const epochMilliseconds = at.getTime();
  if (Number.isNaN(epochMilliseconds)) throw new TimeError('at', String(at), 'not an instant');
  const zone = assertTimeZoneShape(timezone);
  let day: Temporal.PlainDate;
  try {
    day = Temporal.Instant.fromEpochMilliseconds(epochMilliseconds)
      .toZonedDateTimeISO(zone)
      .toPlainDate();
  } catch (error: unknown) {
    throw new TimeError('timezone', zone, 'not a zone in the IANA database', { cause: error });
  }
  assertAreaLocation(zone);
  return day.toString();
}

/**
 * The local date `weeks` whole calendar weeks after `localDate` (T026: a slot's release, the week
 * after the final session plus `slot_release_buffer_weeks`, R-205, FR-BOOK-10). A step on the wall
 * calendar, where a week is seven days whatever the clocks do (R-TIME-2), so no zone is involved.
 */
export function calendarWeeksAfter(localDate: LocalDate, weeks: number): LocalDate {
  assertLocalDate('localDate', localDate);
  if (!Number.isSafeInteger(weeks) || weeks < 0) {
    throw new TimeError('weeks', String(weeks), 'expected a whole number of weeks ≥ 0');
  }
  return Temporal.PlainDate.from(localDate).add({ weeks }).toString();
}

/**
 * A calendar day as a `date` column is written: its midnight in UTC, which `calendarDateOf` reads
 * back as the same day (T068: `teacher_profiles.verification_call_completed_on`).
 */
export function dateColumnOf(localDate: LocalDate): Date {
  assertLocalDate('localDate', localDate);
  const day = Temporal.PlainDate.from(localDate);
  return new Date(day.toZonedDateTime({ timeZone: 'UTC' }).epochMilliseconds);
}

/**
 * A local time as a `time` column is written: that time on the epoch's day in UTC, which
 * `localTimeOf` reads back as the same time (T019: `availability_slots.start_time_local`). A
 * wall-clock time, never an instant (R-TIME-3); the day and the zone of the `Date` mean nothing.
 */
export function timeColumnOf(localTime: LocalTime): Date {
  const plainTime = Temporal.PlainTime.from(assertLocalTime('localTime', localTime));
  return new Date(
    Temporal.PlainDate.from('1970-01-01').toZonedDateTime({ timeZone: 'UTC', plainTime })
      .epochMilliseconds,
  );
}

/** The local time a `time` column holds, `HH:MM:SS`, as `timeColumnOf` wrote it (T019). */
export function localTimeOf(column: Date): LocalTime {
  const epochMilliseconds = column.getTime();
  if (Number.isNaN(epochMilliseconds)) {
    throw new TimeError('column', String(column), 'not a time column');
  }
  return Temporal.Instant.fromEpochMilliseconds(epochMilliseconds)
    .toZonedDateTimeISO('UTC')
    .toPlainTime()
    .toString({ smallestUnit: 'second' });
}
