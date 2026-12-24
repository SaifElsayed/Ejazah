// T019 (app-surface.md "`teacher.slots` — catalog"; R-206, R-207, FR-313, FR-314, FR-317, FR-318,
// M3): a teacher's weekly slots. The specs are slots.service.spec.ts (the rules and the lock order,
// over a store in memory) and tests/db-integrity/teacher-slots.spec.ts (the locks on Postgres).
//
// - A slot is a day of the week, a local start and a length of 30, 45 or 60 minutes, in the
//   teacher's zone at creation, never an instant (R-TIME-3). The contract's start is `HH:MM`; the
//   column's and `packages/time`'s is `HH:MM:SS`, converted at this service's edge.
// - A save that leaves a slot active with a new day, start or length, a create or a reactivation is
//   refused `SLOT_OVERLAP` when it shares a minute of the week with another active slot of the
//   teacher (`weeklyIntervalsOverlap`, the week a circle, so Sunday 23:30 for 60 meets Monday 00:00).
//   Two slots of different zones are compared in the newer slot's zone for the week of the save
//   (`weeklyIntervalIn`, the caller's clock): the conversion is the package's, added by this task
//   (the note under T019).
// - A slot's day, start and length stay while it is in use (`SLOT_IN_USE`, booking's answer through
//   the `CatalogUse` port, R-207); deactivation is always allowed (FR-314). Another teacher's slot,
//   or one nobody has, is `NOT_FOUND`, refused before its row is locked or anything is written (M3).
// - `list` answers `published`: the visibility predicate's answer for the teacher as a student of the
//   session's gender would get it, asked through identity's entry (`isPublishedTeacher`), the same
//   question `teacher.packages.list` and `teacher.profile.get` ask, so the three never differ (T069,
//   FR-315; the owner's decision of 2026-11-02). It decides nothing and takes no lock.
//
// LOCKS (T005's rules, the note under T019: the owner's decision of 2026-11-01). Lock, then read,
// in one order. `create` (keyed: the kernel's idempotency transaction) locks the teacher's account
// (identity's `lockAccount`: the new row references `users`), then
// `lockKey('teacher-slots', teacherId)`, then reads the zone and the active slots. `update` locks
// the account, then the key, then the slot's row, then asks whether it is in use and reads the
// others. The key is never taken after a slot's row, and `checkout.hold` locks the same account
// before it inserts a hold (R-207), so a save and a hold do not cross. The slot's teacher is read before
// its row is locked: it never changes, and a row of another teacher is never locked.
//
// 003:T129 (SRS DEC-111, FR-PROFILE-4 as amended; Q-7 (a), Q-11 (a)): the make-up times.
// - `create` reads `makeup_times_minimum` and the teacher's kept make-up times under the account's
//   lock and the key, and refuses `CONFLICT` `makeup_times_required` while fewer are kept, before
//   anything is written. 003:T156 (SRS DEC-195): the ones counted are at least as long as the new
//   time (`longEnough`), a make-up being its session's length; `update` asks the same of a slot it
//   opens again or makes longer. Slots that stand open, packages and discovery are untouched.
// - A create, a move or a reactivation sharing a minute of the week with a kept make-up time is
//   refused `SLOT_OVERLAP`, as one onto a slot is (`overlapsWeekly`, which `makeup-times.service.ts`
//   reads too, so the two tables are checked one way). Every make-up time's write takes the same key
//   first (kernel.md, the make-up time's row), so the kept times read under it are the ones there.
// - Each of the two new refusals logs one info line of ids and a reason, never a name or text.
//
// 006:T048 (R4; SRS DEC-139; FR-799): a weekly time stretched by its offer holds the minutes after it
// (booking's occupancy). `reachesInto` says which times a longer lesson would reach; a save whose
// minutes a stretched lesson holds is refused `SLOT_OVERLAP`, booking asked through `CatalogUse`.
import {
  makeupTimesMinimum,
  SESSION_LENGTHS_MINUTES,
  type SlotState,
  type SlotsCreateInput,
  type SlotsCreateRefusalCause,
  type SlotsListOutput,
  type SlotsUpdateInput,
  type TeacherSlot,
} from '@ijazah/contracts';
import { type LocalTime, type TimeZoneId, weeklyIntervalIn } from '@ijazah/time';
import { weeklyIntervalsOverlap } from '@ijazah/time/calendar';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError, type ErrorCode } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { CatalogUse } from './catalog-use.port.js';
import type { MakeupTimeRow } from './makeup-times.service.js';

/** A slot as the service reads it: its start `HH:MM:SS`, as the column and `packages/time` hold it. */
export interface SlotRow {
  readonly id: string;
  readonly dayOfWeek: number;
  readonly startTimeLocal: LocalTime;
  readonly durationMinutes: number;
  readonly timezone: TimeZoneId;
  readonly isActive: boolean;
  readonly createdAt: Date;
}

/** A slot to write. */
export interface NewSlot {
  readonly teacherUserId: string;
  readonly dayOfWeek: number;
  readonly startTimeLocal: LocalTime;
  readonly durationMinutes: number;
  readonly timezone: TimeZoneId;
  readonly isActive: boolean;
}

/** 002:T245: the student a slot is booked by, as the lists name it, and the last session's date. */
export type SlotBooking = NonNullable<TeacherSlot['booking']>;

/** What an update writes; the zone is never among it. */
export type SlotChange = Partial<
  Pick<SlotRow, 'dayOfWeek' | 'startTimeLocal' | 'durationMinutes' | 'isActive'>
>;

/** What the slots read and write, each on the transaction it is handed (`index.ts` composes it). */
export interface SlotsStore {
  /** Runs `work` in one transaction: committed if it resolves, rolled back if it throws. */
  run<T>(work: (tx: Transaction) => Promise<T>): Promise<T>;
  /** Locks the account's `users` row, identity's (T126). */
  lockAccount(tx: Transaction, userId: string): Promise<void>;
  /** Takes `lockKey('teacher-slots', teacherUserId)` (R-206). */
  lockTeacherSlots(tx: Transaction, teacherUserId: string): Promise<void>;
  /** Locks the slot's row (R-207). */
  lockSlot(tx: Transaction, slotId: string): Promise<void>;
  /** Whether discovery shows the teacher to a student of `requester`'s gender, identity's (FR-315). */
  isPublished(tx: Transaction, requester: RequesterGender, teacherUserId: string): Promise<boolean>;
  /** The account's zone, identity's; null for a person not there. */
  accountTimezone(tx: Transaction, userId: string): Promise<string | null>;
  ownsSlot(tx: Transaction, slotId: string, teacherUserId: string): Promise<boolean>;
  readSlot(tx: Transaction, slotId: string): Promise<SlotRow | null>;
  slotsOf(tx: Transaction, teacherUserId: string): Promise<SlotRow[]>;
  activeSlotsOf(tx: Transaction, teacherUserId: string): Promise<SlotRow[]>;
  insertSlot(tx: Transaction, slot: NewSlot): Promise<SlotRow>;
  updateSlot(tx: Transaction, slotId: string, change: SlotChange): Promise<SlotRow>;
  /** 003:T129: the teacher's kept make-up times (`makeup-times.repository.ts`). */
  keptMakeupTimesOf(tx: Transaction, teacherUserId: string): Promise<MakeupTimeRow[]>;
  /** 006:T028: the users' display names, identity's, for a renewal's hold on the teacher's list. */
  displayNamesOf(tx: Transaction, userIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
}

/** `teacher.slots.*`, each on the caller's own slots; `log` is the request's (003:T129). */
export interface TeacherSlots {
  /** `requester` is the session's gender, the teacher's own. */
  list(teacherUserId: string, requester: RequesterGender): Promise<SlotsListOutput>;
  create(teacherUserId: string, input: SlotsCreateInput, log: Logger): Promise<TeacherSlot>;
  update(teacherUserId: string, input: SlotsUpdateInput, log: Logger): Promise<TeacherSlot>;
}

export interface SlotsServiceDependencies {
  readonly store: SlotsStore;
  readonly use: CatalogUse;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  /** 003:T129: `makeup_times_minimum`. */
  readonly settings: SettingsReader;
  readonly now?: () => Date;
}

/**
 * A weekly time as the overlap reads it, a slot or a make-up time (003:T129): its id and when it was
 * created, null for one not yet written.
 */
export interface WeeklyTime {
  readonly id: string | null;
  readonly dayOfWeek: number;
  readonly startTimeLocal: LocalTime;
  readonly durationMinutes: number;
  readonly timezone: TimeZoneId;
  readonly createdAt: Date | null;
}

/**
 * The first of `others` sharing a minute of the week with `candidate`, the one of its own id
 * skipped; null for none (R-206, FR-317). The week is a circle, so Sunday 23:30 for 60 meets Monday
 * 00:00. Two times of different zones are compared in the newer one's zone for the week of `weekOf`
 * (`weeklyIntervalIn`), T019's rule, read by the slots and the make-up times alike (003:T129).
 */
export function overlapsWeekly<T extends WeeklyTime>(
  candidate: WeeklyTime,
  others: readonly T[],
  weekOf: Date,
): T | null {
  for (const other of others) {
    if (candidate.id !== null && other.id === candidate.id) continue;
    const newer =
      candidate.createdAt === null ||
      other.createdAt === null ||
      candidate.createdAt.getTime() >= other.createdAt.getTime()
        ? candidate
        : other;
    if (
      weeklyIntervalsOverlap(
        weeklyIntervalIn(candidate, newer.timezone, weekOf),
        weeklyIntervalIn(other, newer.timezone, weekOf),
      )
    ) {
      return other;
    }
  }
  return null;
}

/**
 * 006:T048: `slotId`'s lesson, once `fromMinutes` long or longer, shares a minute of the week with the
 * time `reachedId`. A lesson is longer than its weekly time only where an offer stretched it.
 */
export interface SlotReach {
  readonly slotId: string;
  readonly reachedId: string;
  readonly fromMinutes: number;
}

/**
 * 006:T048: every way a lesson on one of `slots`, longer than its weekly time, reaches one of
 * `reached`: the shortest such length of the contract's, by the overlap's own rule
 * (`overlapsWeekly`: the week a circle, two zones read in the newer one's). A slot never reaches
 * itself, and one of the longest length reaches nothing.
 */
export function reachesInto(
  slots: readonly SlotRow[],
  reached: readonly (Omit<WeeklyTime, 'id'> & { readonly id: string })[],
  weekOf: Date,
): SlotReach[] {
  return reached.flatMap((time) =>
    slots.flatMap((slot): SlotReach[] => {
      const fromMinutes = SESSION_LENGTHS_MINUTES.find(
        (minutes) =>
          minutes > slot.durationMinutes &&
          overlapsWeekly({ ...slot, durationMinutes: minutes }, [time], weekOf) !== null,
      );
      return fromMinutes === undefined
        ? []
        : [{ slotId: slot.id, reachedId: time.id, fromMinutes }];
    }),
  );
}

/** A time not yet written, as `reachesInto` names it. */
const NEW_TIME = 'new';

/**
 * 006:T048: the lessons on `slots` that, stretched, would hold minutes of `candidate`, for booking to
 * say whether one does now (`CatalogUse.stretchHeld`): a slot's save and a make-up time's read it
 * alike.
 */
export function reachesOf(
  slots: readonly SlotRow[],
  candidate: WeeklyTime,
  weekOf: Date,
): SlotReach[] {
  return reachesInto(slots, [{ ...candidate, id: candidate.id ?? NEW_TIME }], weekOf);
}

/**
 * 006:T048's follow-up (3) (batch A1, as the owner widened it on 2026-12-17): the first deactivated
 * one of `slots` whose own minutes `candidate` shares while a student still holds it (booking's
 * `slotInUse`); null for none. A slot's save and a make-up time's read it alike, under the same locks.
 */
export async function closedTimeInUse(
  tx: Transaction,
  slots: readonly SlotRow[],
  candidate: WeeklyTime,
  weekOf: Date,
  use: Pick<CatalogUse, 'slotInUse'>,
): Promise<SlotRow | null> {
  for (const slot of slots) {
    if (slot.isActive || overlapsWeekly(candidate, [slot], weekOf) === null) continue;
    if (await use.slotInUse(tx, slot.id)) return slot;
  }
  return null;
}

/** `SLOT_OVERLAP`'s cause for a closed time still held, the one such cause the error carries. */
export const OVERLAPS_TIME_IN_USE = 'overlaps_time_in_use';

/** Why a weekly slot was refused, as its one log line names it (003:T129; 006:T048). */
type SlotRefusalReason =
  | SlotsCreateRefusalCause
  | 'overlaps_makeup_time'
  | 'overlaps_stretched_time'
  | typeof OVERLAPS_TIME_IN_USE;

/**
 * Logs the refusal with ids and its reason only, and answers the error to throw, marked «logged» so
 * `onError` writes no second line (the postponement's precedent, PR #130's review, round 1, Minor 4).
 */
function refusal(
  log: Logger,
  ids: {
    readonly teacherUserId: string;
    readonly makeupTimeId?: string;
    readonly slotId?: string;
  },
  errorCode: ErrorCode,
  reason: SlotRefusalReason,
): DomainError {
  log.info({ ...ids, errorCode, reason }, 'A weekly slot was refused');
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

function slotOf(
  row: SlotRow,
  state: SlotState,
  // 006:T028 (the owner's addition 2): the renewal holding it, the student's name and the window's end.
  renewalHold?: { readonly studentName: string; readonly until: Date },
  // Q-h1 (§H 66 (1)): a time request awaiting its answer that proposes it, and its window's end.
  requestHold?: { readonly until: Date | null },
  // 002:T245: the student a booked slot is held by, and the last date.
  booking?: SlotBooking,
): TeacherSlot {
  return {
    ...(booking === undefined ? {} : { booking }),
    ...(requestHold === undefined
      ? {}
      : { requestHold: { until: requestHold.until?.toISOString() ?? null } }),
    ...(renewalHold === undefined
      ? {}
      : {
          renewalHold: {
            studentName: renewalHold.studentName,
            until: renewalHold.until.toISOString(),
          },
        }),
    id: row.id,
    dayOfWeek: row.dayOfWeek,
    startTimeLocal: contractTime(row.startTimeLocal),
    durationMinutes: row.durationMinutes as TeacherSlot['durationMinutes'],
    timezone: row.timezone,
    isActive: row.isActive,
    state,
  };
}

/**
 * 003:T156 (SRS DEC-195): how many of the kept make-up times are at least `minutes` long, so a session
 * of a weekly time that long is made up on them.
 */
export function longEnough(
  times: readonly { readonly durationMinutes: number }[],
  minutes: number,
): number {
  return times.filter(({ durationMinutes }) => durationMinutes >= minutes).length;
}

export class SlotsService implements TeacherSlots {
  readonly #store: SlotsStore;
  readonly #use: CatalogUse;
  readonly #idempotency: SlotsServiceDependencies['idempotency'];
  readonly #settings: SettingsReader;
  readonly #now: () => Date;

  constructor({
    store,
    use,
    idempotency,
    settings,
    now = () => new Date(),
  }: SlotsServiceDependencies) {
    this.#store = store;
    this.#use = use;
    this.#idempotency = idempotency;
    this.#settings = settings;
    this.#now = now;
  }

  /**
   * `teacher.slots.list`: whether the slots are published (FR-315), the teacher's zone and every
   * slot, its state derived (R-207); `requester` is the session's gender, the teacher's own.
   */
  list(teacherUserId: string, requester: RequesterGender): Promise<SlotsListOutput> {
    return this.#store.run(async (tx) => {
      const published = await this.#store.isPublished(tx, requester, teacherUserId);
      const timezone = await this.#zoneOf(tx, teacherUserId);
      const rows = await this.#store.slotsOf(tx, teacherUserId);
      // Q-h1 (§H 66 (1)): the time requests awaiting an answer on the slots, in one question.
      const slotIds = rows.map(({ id }) => id);
      const requestHolds = await this.#use.requestHoldsOf(tx, slotIds);
      // 002:T245: who each booked slot is held by, and until when, in one question too.
      const bookings = await this.#use.bookingsOf(tx, slotIds);
      const slots: TeacherSlot[] = [];
      for (const row of rows) {
        // 006:T028 (the owner's addition 2): a renewal's hold shown, the slot's controls disabled.
        const hold = await this.#use.openRenewalOnSlot(tx, row.id);
        const names =
          hold === null ? null : await this.#store.displayNamesOf(tx, [hold.studentUserId]);
        const state = await this.#stateOf(tx, row);
        slots.push(
          slotOf(
            row,
            state,
            hold === null
              ? undefined
              : { studentName: names?.get(hold.studentUserId) ?? '', until: hold.until },
            requestHolds.get(row.id),
            state === 'booked' ? bookings.get(row.id) : undefined,
          ),
        );
      }
      return { published, timezone, slots };
    });
  }

  /**
   * `teacher.slots.create`: keyed, so a retry answers the first slot (FR-106); refused while the
   * teacher keeps fewer make-up times than `makeup_times_minimum` (003:T129, Q-7 (a)), each at least
   * as long as the new time (T156).
   */
  create(teacherUserId: string, input: SlotsCreateInput, log: Logger): Promise<TeacherSlot> {
    const { idempotencyKey, ...slot } = input;
    return this.#idempotency.run(
      { scope: 'teacher.slots.create', key: idempotencyKey, actorId: teacherUserId, input: slot },
      async (tx) => {
        await this.#store.lockAccount(tx, teacherUserId);
        await this.#store.lockTeacherSlots(tx, teacherUserId);
        const timezone = await this.#zoneOf(tx, teacherUserId);
        const makeupTimes = await this.#requiredMakeupTimes(
          tx,
          { teacherUserId },
          slot.durationMinutes,
          log,
        );
        const candidate: Candidate = {
          id: null,
          createdAt: null,
          dayOfWeek: slot.dayOfWeek,
          startTimeLocal: columnTime(slot.startTimeLocal),
          durationMinutes: slot.durationMinutes,
          timezone,
        };
        await this.#refuseOverlap(tx, teacherUserId, candidate, log, makeupTimes);
        const row = await this.#store.insertSlot(tx, {
          teacherUserId,
          dayOfWeek: candidate.dayOfWeek,
          startTimeLocal: candidate.startTimeLocal,
          durationMinutes: candidate.durationMinutes,
          timezone,
          isActive: true,
        });
        return slotOf(row, 'free');
      },
    );
  }

  /** `teacher.slots.update`: the caller's own slot only (M3). */
  update(teacherUserId: string, input: SlotsUpdateInput, log: Logger): Promise<TeacherSlot> {
    const { slotId } = input;
    return this.#store.run(async (tx) => {
      await this.#store.lockAccount(tx, teacherUserId);
      await this.#store.lockTeacherSlots(tx, teacherUserId);
      if (!(await this.#store.ownsSlot(tx, slotId, teacherUserId))) {
        throw new DomainError('NOT_FOUND');
      }
      await this.#store.lockSlot(tx, slotId);
      const slot = await this.#store.readSlot(tx, slotId);
      if (slot === null) throw new Error('slots: a slot disappeared under its lock');

      const change = changeOf(slot, input);
      const moves =
        change.dayOfWeek !== undefined ||
        change.startTimeLocal !== undefined ||
        change.durationMinutes !== undefined;
      // 006:T028 (B-FA; SRS DEC-116; the owner's addition 2): an open recitation renewal holds the
      // slot against a move and a deactivation until its window ends: `SLOT_IN_USE` with the cause
      // `renewal_open`, the enrollment and the window's end, nothing written, one line.
      if (moves || (change.isActive === false && slot.isActive)) {
        const renewal = await this.#use.openRenewalOnSlot(tx, slotId);
        if (renewal !== null) {
          log.info({ teacherUserId, slotId, cause: 'renewal_open' }, 'A slot change was refused');
          throw markRefusalLogged(
            new DomainError('SLOT_IN_USE', undefined, {
              details: [
                { path: 'cause', code: 'renewal_open' },
                { path: 'until', code: renewal.until.toISOString() },
              ],
            }),
          );
        }
      }
      if (moves && (await this.#use.slotInUse(tx, slotId))) throw new DomainError('SLOT_IN_USE');
      const next = { ...slot, ...change };
      if (next.isActive && (moves || !slot.isActive)) {
        // T156: opened again or made longer, it needs its make-up times as a new one does; an open one
        // that only moves, or gets shorter, asks nothing new.
        const makeupTimes =
          !slot.isActive || next.durationMinutes > slot.durationMinutes
            ? await this.#requiredMakeupTimes(
                tx,
                { teacherUserId, slotId },
                next.durationMinutes,
                log,
              )
            : undefined;
        await this.#refuseOverlap(tx, teacherUserId, next, log, makeupTimes);
      }
      const row =
        Object.keys(change).length === 0 ? slot : await this.#store.updateSlot(tx, slotId, change);
      return slotOf(row, await this.#stateOf(tx, row));
    });
  }

  /**
   * The teacher's kept make-up times, read under the caller's locks; refused where fewer than
   * `makeup_times_minimum` are at least `minutes` long (003:T129, T156).
   */
  async #requiredMakeupTimes(
    tx: Transaction,
    ids: { readonly teacherUserId: string; readonly slotId?: string },
    minutes: number,
    log: Logger,
  ): Promise<readonly MakeupTimeRow[]> {
    const minimum = await this.#settings.read('makeup_times_minimum', makeupTimesMinimum);
    const makeupTimes = await this.#store.keptMakeupTimesOf(tx, ids.teacherUserId);
    if (longEnough(makeupTimes, minutes) < minimum) {
      throw refusal(log, ids, 'CONFLICT', 'makeup_times_required');
    }
    return makeupTimes;
  }

  async #zoneOf(tx: Transaction, teacherUserId: string): Promise<string> {
    const timezone = await this.#store.accountTimezone(tx, teacherUserId);
    // The caller kind resolved this account from its session, so it is there.
    if (timezone === null) throw new Error('slots: the teacher account has no row');
    return timezone;
  }

  /** `disabled` when inactive, `booked` while in use, `free` otherwise (R-207). */
  async #stateOf(tx: Transaction, row: SlotRow): Promise<SlotState> {
    if (!row.isActive) return 'disabled';
    return (await this.#use.slotInUse(tx, row.id)) ? 'booked' : 'free';
  }

  /**
   * Refuses `candidate` sharing a minute of the week with another active slot (R-206, FR-317), or
   * with a kept make-up time (003:T129), the latter read here unless the caller read them under the
   * same locks already. T048's follow-up (3): a deactivated slot a student still holds counts too.
   */
  async #refuseOverlap(
    tx: Transaction,
    teacherUserId: string,
    candidate: WeeklyTime,
    log: Logger,
    makeupTimes?: readonly MakeupTimeRow[],
  ): Promise<void> {
    const weekOf = this.#now();
    if (overlapsWeekly(candidate, await this.#store.activeSlotsOf(tx, teacherUserId), weekOf)) {
      throw new DomainError('SLOT_OVERLAP');
    }
    // 006:T048: the minutes a stretched weekly time holds, a deactivated one's included.
    const slots = await this.#store.slotsOf(tx, teacherUserId);
    const reaches = reachesOf(slots, candidate, weekOf);
    if (reaches.length > 0 && (await this.#use.stretchHeld(tx, reaches))) {
      throw refusal(log, { teacherUserId }, 'SLOT_OVERLAP', 'overlaps_stretched_time');
    }
    const closed = await closedTimeInUse(tx, slots, candidate, weekOf, this.#use);
    if (closed !== null) {
      throw refusal(
        log,
        { teacherUserId, slotId: closed.id },
        'SLOT_OVERLAP',
        OVERLAPS_TIME_IN_USE,
      );
    }
    const kept = makeupTimes ?? (await this.#store.keptMakeupTimesOf(tx, teacherUserId));
    const met = overlapsWeekly({ ...candidate, id: null }, kept, weekOf);
    if (met !== null) {
      throw refusal(
        log,
        { teacherUserId, makeupTimeId: met.id },
        'SLOT_OVERLAP',
        'overlaps_makeup_time',
      );
    }
  }
}

/** A slot saved, as the overlap reads it: when it was created, null for one not yet written. */
type Candidate = WeeklyTime;

/** What `input` changes of `slot`: a field given with the value it already has changes nothing. */
function changeOf(slot: SlotRow, input: SlotsUpdateInput): SlotChange {
  const startTimeLocal =
    input.startTimeLocal === undefined ? undefined : columnTime(input.startTimeLocal);
  return {
    ...(input.dayOfWeek === undefined || input.dayOfWeek === slot.dayOfWeek
      ? {}
      : { dayOfWeek: input.dayOfWeek }),
    ...(startTimeLocal === undefined || startTimeLocal === slot.startTimeLocal
      ? {}
      : { startTimeLocal }),
    ...(input.durationMinutes === undefined || input.durationMinutes === slot.durationMinutes
      ? {}
      : { durationMinutes: input.durationMinutes }),
    ...(input.isActive === undefined || input.isActive === slot.isActive
      ? {}
      : { isActive: input.isActive }),
  };
}
