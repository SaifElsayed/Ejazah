// 003:T129 (SRS DEC-111, FR-PROFILE-4 and FR-PROFILE-9 as amended; B-MK's conflict check §2.1 to
// §2.3, the owner's Q-1 (a), Q-7 (a), Q-11 (a) of 2026-11-29): a teacher's weekly make-up-only
// times, `teacher.makeupTimes.*`. The specs are makeup-times.service.spec.ts (the rules and the lock
// order, over a store in memory) and tests/db-integrity/makeup-times.spec.ts (the locks and the races
// on Postgres).
//
// - A make-up time is a weekly slot's shape: a day of the week, a local start and a length of 30, 45
//   or 60 minutes, in the teacher's zone at creation, never an instant (R-TIME-3). Package booking
//   never reads one (Q-1 (a)): it lives in its own table, which no reader of `availability_slots`
//   reaches.
// - `create` (keyed) is refused `SLOT_OVERLAP` when the time shares a minute of the week with an
//   active weekly slot of the teacher, a deactivated one a student still holds (T048's follow-up
//   (3)) or another kept make-up time (`overlapsWeekly`, the slots' rule; `teacher.slots.create` refuses the other way round). The first time needs no minimum.
// - `delete` soft-deletes at the database's clock. It is refused `CONFLICT` `makeup_time_booked`
//   while a `scheduled` make-up names the time (sessions' answer through the `MakeupTimeBookings`
//   port), and `CONFLICT` `makeup_times_minimum` when fewer than `makeup_times_minimum` would stay.
//   003:T156 (SRS DEC-195): and `CONFLICT` `makeup_times_for_weekly` when an open weekly time that has
//   the minimum of make-up times as long as itself would keep fewer; one that has fewer already
//   blocks nothing.
//   Another teacher's time, a deleted one or none is `NOT_FOUND`, before any time's row is locked.
// - `list` answers the kept times with the local date of each one's earliest booked make-up, the
//   minimum and `published` (the slots' question, FR-315). It carries no busy reason and nothing of
//   the student (the teacher never reads the student's other bookings).
// - Every refusal logs one info line of ids and a reason, never a name or text.
//
// LOCKS (kernel.md, the make-up time's row; T005's rules). Lock, then read, in one order: the
// teacher's account (identity's `lockAccount`: a new row references `users`), then
// `lockKey('teacher-slots', teacherId)`, then the teacher's kept make-up times' rows in id order
// (`makeup_times`, after `availability_slots` in `LockedTable`), and everything decided is read again
// under them: the kept times, the slots, the booking and the count. `teacher.slots.create` and a
// make-up's booking take the same account and key first, so two creates on one time, a weekly time
// against a make-up time, two deletes at the minimum and a delete against a booking serialize: the
// teacher's `users` row, taken first, serializes the pair; the key is the order's second guard
// (PR #164 r1 nit 1).
import {
  type MakeupTime,
  type MakeupTimesCreateInput,
  type MakeupTimesDeleteInput,
  type MakeupTimesDeleteOutput,
  type MakeupTimesDeleteRefusalCause,
  type MakeupTimesListOutput,
  makeupTimesMinimum,
} from '@ijazah/contracts';
import type { LocalDate, LocalTime, TimeZoneId } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError, type ErrorCode } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { CatalogUse } from './catalog-use.port.js';
import type { MakeupTimeBookings } from './makeup-times.port.js';
import {
  closedTimeInUse,
  longEnough,
  OVERLAPS_TIME_IN_USE,
  overlapsWeekly,
  reachesOf,
  type SlotRow,
  type WeeklyTime,
} from './slots.service.js';

/** A make-up time as the service reads it: its start `HH:MM:SS`, as the column holds it. */
export interface MakeupTimeRow {
  readonly id: string;
  readonly dayOfWeek: number;
  readonly startTimeLocal: LocalTime;
  readonly durationMinutes: number;
  readonly timezone: TimeZoneId;
  readonly createdAt: Date;
}

/** A make-up time to write. */
export interface NewMakeupTime {
  readonly teacherUserId: string;
  readonly dayOfWeek: number;
  readonly startTimeLocal: LocalTime;
  readonly durationMinutes: number;
  readonly timezone: TimeZoneId;
}

/** What the make-up times read and write, each on the transaction it is handed (`index.ts`). */
export interface MakeupTimesStore {
  /** Runs `work` in one transaction: committed if it resolves, rolled back if it throws. */
  run<T>(work: (tx: Transaction) => Promise<T>): Promise<T>;
  /** Locks the account's `users` row, identity's (T126). */
  lockAccount(tx: Transaction, userId: string): Promise<void>;
  /** Takes `lockKey('teacher-slots', teacherUserId)` (R-206). */
  lockTeacherSlots(tx: Transaction, teacherUserId: string): Promise<void>;
  /** Locks the make-up times' rows, in id order. */
  lockMakeupTimes(tx: Transaction, ids: readonly string[]): Promise<void>;
  /** Whether discovery shows the teacher to a student of `requester`'s gender, identity's (FR-315). */
  isPublished(tx: Transaction, requester: RequesterGender, teacherUserId: string): Promise<boolean>;
  /** The account's zone, identity's; null for a person not there. */
  accountTimezone(tx: Transaction, userId: string): Promise<string | null>;
  /** The database's clock now (`clockTimestamp`). */
  clock(tx: Transaction): Promise<Date>;
  keptMakeupTimesOf(tx: Transaction, teacherUserId: string): Promise<MakeupTimeRow[]>;
  ownsKeptMakeupTime(
    tx: Transaction,
    makeupTimeId: string,
    teacherUserId: string,
  ): Promise<boolean>;
  /** The teacher's active weekly slots (`slots.repository.ts`). */
  activeSlotsOf(tx: Transaction, teacherUserId: string): Promise<SlotRow[]>;
  /** 006:T048: every weekly slot of the teacher, a deactivated one keeping its lessons. */
  slotsOf(tx: Transaction, teacherUserId: string): Promise<SlotRow[]>;
  insertMakeupTime(tx: Transaction, time: NewMakeupTime): Promise<MakeupTimeRow>;
  softDeleteMakeupTime(tx: Transaction, makeupTimeId: string, at: Date): Promise<boolean>;
}

/** `teacher.makeupTimes.*`, each on the caller's own times; `log` is the request's. */
export interface TeacherMakeupTimes {
  /** `requester` is the session's gender, the teacher's own. */
  list(teacherUserId: string, requester: RequesterGender): Promise<MakeupTimesListOutput>;
  create(teacherUserId: string, input: MakeupTimesCreateInput, log: Logger): Promise<MakeupTime>;
  delete(
    teacherUserId: string,
    input: MakeupTimesDeleteInput,
    log: Logger,
  ): Promise<MakeupTimesDeleteOutput>;
}

export interface MakeupTimesServiceDependencies {
  readonly store: MakeupTimesStore;
  /** Sessions' answer: the make-ups booked on a time (`main.ts` binds it). */
  readonly bookings: MakeupTimeBookings;
  /** 006:T048: booking's answers, whether a stretched or a closed weekly time holds the minutes. */
  readonly use: Pick<CatalogUse, 'stretchHeld' | 'slotInUse'>;
  /** `makeup_times_minimum`. */
  readonly settings: SettingsReader;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
}

/** Why a make-up time's write was refused, as its one log line names it. */
type RefusalReason =
  | MakeupTimesDeleteRefusalCause
  | 'overlaps_weekly_slot'
  | 'overlaps_stretched_time'
  | typeof OVERLAPS_TIME_IN_USE
  | 'overlaps_makeup_time'
  | 'not_found';

/**
 * Logs the refusal with ids and its reason only, and answers the error to throw, marked «logged» so
 * `onError` writes no second line (the postponement's precedent).
 */
function refusal(
  log: Logger,
  ids: {
    readonly teacherUserId: string;
    readonly makeupTimeId?: string;
    readonly slotId?: string;
  },
  errorCode: ErrorCode,
  reason: RefusalReason,
): DomainError {
  log.info({ ...ids, errorCode, reason }, 'A make-up time was refused');
  return markRefusalLogged(
    new DomainError(
      errorCode,
      undefined,
      errorCode === 'CONFLICT' || reason === OVERLAPS_TIME_IN_USE
        ? { details: [{ path: 'cause', code: reason }] }
        : {},
    ),
  );
}

const SECONDS = ':00';

/** The contract's `HH:MM` as the column's `HH:MM:SS`. */
const columnTime = (startTimeLocal: string): LocalTime => `${startTimeLocal}${SECONDS}`;

/** The column's `HH:MM:SS` as the contract's `HH:MM`. */
const contractTime = (startTimeLocal: LocalTime): string =>
  startTimeLocal.slice(0, -SECONDS.length);

function timeOf(row: MakeupTimeRow, nextBooked: LocalDate | null): MakeupTime {
  return {
    id: row.id,
    dayOfWeek: row.dayOfWeek,
    startTimeLocal: contractTime(row.startTimeLocal),
    durationMinutes: row.durationMinutes as MakeupTime['durationMinutes'],
    timezone: row.timezone,
    nextBooked,
  };
}

const idsOf = (rows: readonly MakeupTimeRow[]): string[] => rows.map(({ id }) => id).sort();

export class MakeupTimesService implements TeacherMakeupTimes {
  readonly #store: MakeupTimesStore;
  readonly #bookings: MakeupTimeBookings;
  readonly #use: MakeupTimesServiceDependencies['use'];
  readonly #settings: SettingsReader;
  readonly #idempotency: MakeupTimesServiceDependencies['idempotency'];

  constructor({ store, bookings, use, settings, idempotency }: MakeupTimesServiceDependencies) {
    this.#store = store;
    this.#bookings = bookings;
    this.#use = use;
    this.#settings = settings;
    this.#idempotency = idempotency;
  }

  /** `teacher.makeupTimes.list`: the kept times, the minimum and `published`; no lock. */
  list(teacherUserId: string, requester: RequesterGender): Promise<MakeupTimesListOutput> {
    return this.#store.run(async (tx) => {
      const published = await this.#store.isPublished(tx, requester, teacherUserId);
      const minimum = await this.#settings.read('makeup_times_minimum', makeupTimesMinimum);
      const rows = await this.#store.keptMakeupTimesOf(tx, teacherUserId);
      const booked = await this.#bookings.nextBookedOf(tx, idsOf(rows));
      return {
        times: rows.map((row) => timeOf(row, booked.get(row.id) ?? null)),
        minimum,
        published,
      };
    });
  }

  /** `teacher.makeupTimes.create`: keyed, so a retry answers the first time (FR-106). */
  create(teacherUserId: string, input: MakeupTimesCreateInput, log: Logger): Promise<MakeupTime> {
    const { idempotencyKey, ...asked } = input;
    return this.#idempotency.run(
      {
        scope: 'teacher.makeupTimes.create',
        key: idempotencyKey,
        actorId: teacherUserId,
        input: asked,
      },
      async (tx) => {
        await this.#store.lockAccount(tx, teacherUserId);
        await this.#store.lockTeacherSlots(tx, teacherUserId);
        const timezone = await this.#zoneOf(tx, teacherUserId);
        await this.#lockKept(tx, teacherUserId);
        // Read again under the locks (rule 1).
        const kept = await this.#store.keptMakeupTimesOf(tx, teacherUserId);
        const slots = await this.#store.activeSlotsOf(tx, teacherUserId);
        const at = await this.#store.clock(tx);
        const candidate: WeeklyTime = {
          id: null,
          createdAt: null,
          dayOfWeek: asked.dayOfWeek,
          startTimeLocal: columnTime(asked.startTimeLocal),
          durationMinutes: asked.durationMinutes,
          timezone,
        };
        const slot = overlapsWeekly(candidate, slots, at);
        if (slot !== null) {
          throw refusal(
            log,
            { teacherUserId, slotId: slot.id },
            'SLOT_OVERLAP',
            'overlaps_weekly_slot',
          );
        }
        // 006:T048 (SRS DEC-139; FR-799): the minutes a stretched weekly time holds.
        const every = await this.#store.slotsOf(tx, teacherUserId);
        const reaches = reachesOf(every, candidate, at);
        if (reaches.length > 0 && (await this.#use.stretchHeld(tx, reaches))) {
          throw refusal(log, { teacherUserId }, 'SLOT_OVERLAP', 'overlaps_stretched_time');
        }
        const closed = await closedTimeInUse(tx, every, candidate, at, this.#use);
        if (closed !== null) {
          throw refusal(
            log,
            { teacherUserId, slotId: closed.id },
            'SLOT_OVERLAP',
            OVERLAPS_TIME_IN_USE,
          );
        }
        const other = overlapsWeekly(candidate, kept, at);
        if (other !== null) {
          throw refusal(
            log,
            { teacherUserId, makeupTimeId: other.id },
            'SLOT_OVERLAP',
            'overlaps_makeup_time',
          );
        }
        const row = await this.#store.insertMakeupTime(tx, {
          teacherUserId,
          dayOfWeek: candidate.dayOfWeek,
          startTimeLocal: candidate.startTimeLocal,
          durationMinutes: candidate.durationMinutes,
          timezone,
        });
        return timeOf(row, null);
      },
    );
  }

  /** `teacher.makeupTimes.delete`: the caller's own kept time only. */
  delete(
    teacherUserId: string,
    input: MakeupTimesDeleteInput,
    log: Logger,
  ): Promise<MakeupTimesDeleteOutput> {
    const makeupTimeId = input.id;
    const ids = { teacherUserId, makeupTimeId };
    return this.#store.run(async (tx) => {
      await this.#store.lockAccount(tx, teacherUserId);
      await this.#store.lockTeacherSlots(tx, teacherUserId);
      // Refused before any time's row is locked: a row of another teacher is never locked (M3's).
      if (!(await this.#store.ownsKeptMakeupTime(tx, makeupTimeId, teacherUserId))) {
        throw refusal(log, ids, 'NOT_FOUND', 'not_found');
      }
      await this.#lockKept(tx, teacherUserId);
      // Read again under the locks (rule 1): the time kept, its booking, the count.
      const kept = await this.#store.keptMakeupTimesOf(tx, teacherUserId);
      if (!kept.some(({ id }) => id === makeupTimeId)) {
        throw refusal(log, ids, 'NOT_FOUND', 'not_found');
      }
      if ((await this.#bookings.nextBookedOf(tx, [makeupTimeId])).has(makeupTimeId)) {
        throw refusal(log, ids, 'CONFLICT', 'makeup_time_booked');
      }
      const minimum = await this.#settings.read('makeup_times_minimum', makeupTimesMinimum);
      if (kept.length - 1 < minimum) {
        throw refusal(log, ids, 'CONFLICT', 'makeup_times_minimum');
      }
      // T156: the weekly times read under the key, which every slot's write takes first.
      const staying = kept.filter(({ id }) => id !== makeupTimeId);
      const weekly = await this.#store.activeSlotsOf(tx, teacherUserId);
      const losing = weekly.find(
        ({ durationMinutes }) =>
          longEnough(kept, durationMinutes) >= minimum &&
          longEnough(staying, durationMinutes) < minimum,
      );
      if (losing !== undefined) {
        throw refusal(log, { ...ids, slotId: losing.id }, 'CONFLICT', 'makeup_times_for_weekly');
      }
      const at = await this.#store.clock(tx);
      if (!(await this.#store.softDeleteMakeupTime(tx, makeupTimeId, at))) {
        throw new Error('makeup times: a kept time was not deleted under its lock');
      }
      return {};
    });
  }

  /**
   * The teacher's kept times' rows, in id order. Read before they are locked, under the key every
   * make-up time's write takes first, so no other write changes the set between the read and the lock.
   */
  async #lockKept(tx: Transaction, teacherUserId: string): Promise<void> {
    const kept = await this.#store.keptMakeupTimesOf(tx, teacherUserId);
    await this.#store.lockMakeupTimes(tx, idsOf(kept));
  }

  async #zoneOf(tx: Transaction, teacherUserId: string): Promise<string> {
    const timezone = await this.#store.accountTimezone(tx, teacherUserId);
    // The caller kind resolved this account from its session, so it is there.
    if (timezone === null) throw new Error('makeup times: the teacher account has no row');
    return timezone;
  }
}
