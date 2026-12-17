// T026 (R-205, FR-394, FR-BOOK-10; the note under T026): a slot's occupancy, the one rule both
// catalog's question (`slotInUse`, through the `CatalogUse` port) and discovery's offer read.
//
// A slot is taken while an active hold or an enrollment `pending_payment` or `confirmed` uses it,
// whatever the date: a package's slot returns only once the package is completed, its make-ups part
// of it (FR-BOOK-10, FR-394, FR-423 as amended on 2026-11-10, the owner's rule; the follow-up under
// T027 of specs/004-sessions). So a dispute or a review still open on the last session, a make-up
// owed and not yet offered, or an open remedy (T027, Q1 (a), R-207: its proposal stands on the
// slot's local start, `session_remedies` keeping only its date) all keep the slot, neither editable
// (`slotInUse`) nor offered (the sheet, the hold and discovery's card): none of them lets the
// enrollment complete (`completion.service.ts`, FR-449), and a remedy is offered only on a confirmed
// enrollment. A `completed` enrollment (T015; the note under 003:T026, nit 6) holds it on every
// local date before its release, the week after its final session plus `slot_release_buffer_weeks`:
// the release date is the final session's local date plus that many weeks and one more, on the wall
// calendar (`calendarWeeksAfter`, R-TIME-2), read in the zone the enrollment snapshot its slot in.
// The final session's date is the sessions module's (`lastSessionDateOf`), so booking never reads
// that table (R-API-6). A completed enrollment whose last session cannot be read keeps its slot
// taken: the side that refuses a teacher's edit, and offers nothing, rather than the side that
// double-books.
//
// No lock: discovery only reads, and `slotInUse`'s callers lock before they ask (T005's rule 1).
//
// T070 of specs/004-sessions (FR-503; SRS FR-CANCEL-9, DEC-69): a closed enrollment whose closing can
// be restored holds its slot, taken on every date, through the hold of its closing, unless an
// administrator released it (`slotUses`). Every caller hands in how the two window settings are read
// (`OccupancyReads.windowDays`), read only when such a closing is on a free slot.
import { calendarWeeksAfter, type LocalDate, localDateIn, type TimeZoneId } from '@ijazah/time';
import { z } from 'zod';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lastSessionDateOf, type WindowDays } from '../sessions/index.js';
import type { SlotReach } from '../catalog/index.js';
import { type ExceptEnrollments, reachedUses, slotUses } from './slot-occupancy.repository.js';

/** The weeks a slot stays held after the week following its final session (FR-BOOK-10). */
export const SLOT_RELEASE_BUFFER_SETTING = 'slot_release_buffer_weeks';

/** The buffer's schema: whole weeks, zero included (the default, SRS §3.14). */
export const slotReleaseBufferWeeks = z.int().nonnegative();

/** What booking's rows say uses a slot (`slot-occupancy.repository.ts`). */
export interface SlotUse {
  readonly slotId: string;
  /** An active hold, or an enrollment awaiting payment or confirmed, uses it. */
  readonly taken: boolean;
  /** Its completed enrollments, each held until its release (T015), with the zone it snapshot the slot in. */
  readonly completed: readonly { readonly enrollmentId: string; readonly timezone: TimeZoneId }[];
}

/**
 * A used slot: taken on every date, or held by completed enrollments until `releasedOn`, a local
 * date in `timezone`. A slot nothing uses has no occupancy.
 */
export type SlotOccupancy =
  | { readonly kind: 'taken' }
  | { readonly kind: 'until'; readonly releasedOn: LocalDate; readonly timezone: TimeZoneId };

/** The first local date a completed enrollment no longer holds its slot (FR-394). */
export function releaseDateOf(lastSessionDate: LocalDate, bufferWeeks: number): LocalDate {
  return calendarWeeksAfter(lastSessionDate, bufferWeeks + 1);
}

/** A slot's occupancy from its use and its completed enrollments' final session dates. */
export function occupancyFrom(
  use: SlotUse,
  lastSessionDates: ReadonlyMap<string, LocalDate>,
  bufferWeeks: number,
): SlotOccupancy | undefined {
  if (use.taken) return { kind: 'taken' };
  let latest: SlotOccupancy | undefined;
  for (const { enrollmentId, timezone } of use.completed) {
    const last = lastSessionDates.get(enrollmentId);
    if (last === undefined) return { kind: 'taken' };
    const releasedOn = releaseDateOf(last, bufferWeeks);
    if (latest === undefined || (latest.kind === 'until' && releasedOn > latest.releasedOn)) {
      latest = { kind: 'until', releasedOn, timezone };
    }
  }
  return latest;
}

/** Whether a slot of `occupancy` is free on `localDate` (canonical dates order as text). */
export function isFreeOn(occupancy: SlotOccupancy | undefined, localDate: LocalDate): boolean {
  if (occupancy === undefined) return true;
  return occupancy.kind === 'until' && localDate >= occupancy.releasedOn;
}

/**
 * What a slot's occupancy reads only when it needs it: R-205's buffer, for a completed enrollment's
 * release, and (T070) the two window settings, for a closing's hold.
 */
export interface OccupancyReads {
  readonly bufferWeeks: () => Promise<number>;
  readonly windowDays: WindowDays;
}

/**
 * Of `slotIds`, each used slot's occupancy; a free slot is absent. The buffer is read only when a
 * completed enrollment needs its release, and a window only when a closing's hold needs it (T070), so
 * a free or a taken slot costs no settings read. `exceptEnrollmentId` leaves that enrollment's own use
 * out (`slotUses`; T008 of specs/004-sessions), its own hold included (T070).
 */
export async function occupancyOf(
  tx: Transaction,
  slotIds: readonly string[],
  reads: OccupancyReads,
  exceptEnrollmentId?: ExceptEnrollments,
): Promise<ReadonlyMap<string, SlotOccupancy>> {
  return occupancyOver(
    tx,
    await slotUses(tx, slotIds, reads.windowDays, exceptEnrollmentId),
    reads,
  );
}

/** The occupancy of each slot used, the completed ones' dates and the buffer read when needed. */
async function occupancyOver(
  tx: Transaction,
  used: ReadonlyMap<string, SlotUse>,
  reads: OccupancyReads,
): Promise<ReadonlyMap<string, SlotOccupancy>> {
  const uses = [...used.values()];
  const completedIds = uses.flatMap(({ taken, completed }) =>
    taken ? [] : completed.map(({ enrollmentId }) => enrollmentId),
  );
  const [lastDates, buffer] =
    completedIds.length === 0
      ? [new Map<string, LocalDate>(), 0]
      : await Promise.all([lastSessionDateOf(tx, completedIds), reads.bufferWeeks()]);
  const occupancy = new Map<string, SlotOccupancy>();
  for (const use of uses) {
    const occupied = occupancyFrom(use, lastDates, buffer);
    if (occupied !== undefined) occupancy.set(use.slotId, occupied);
  }
  return occupancy;
}

/**
 * The clock and the buffer R-205's release reads, the buffer only when it is needed; and (T070) the
 * window settings a closing's hold reads, only when one is on the slot.
 */
export interface SlotRelease extends OccupancyReads {
  readonly now: () => Date;
}

/**
 * Whether a hold or an enrollment uses the slot now (T020, R-207, FR-318), with R-205's release: a
 * confirmed enrollment uses it whatever the date, and a completed one until its release date begins
 * in the zone it snapshot the slot in.
 */
export async function slotInUse(
  tx: Transaction,
  slotId: string,
  release: SlotRelease,
): Promise<boolean> {
  return standsAt((await occupancyOf(tx, [slotId], release)).get(slotId), release.now());
}

/**
 * 006:T048 (SRS DEC-139; FR-799): whether a stretched lesson holds, now, one of the times `reaches`
 * name, by `slotInUse`'s rule (`slot-occupancy.repository.ts`' head).
 */
export async function stretchHeld(
  tx: Transaction,
  reaches: readonly SlotReach[],
  release: SlotRelease,
): Promise<boolean> {
  const occupancy = await occupancyOver(
    tx,
    await reachedUses(tx, reaches, release.windowDays),
    release,
  );
  return [...occupancy.values()].some((one) => standsAt(one, release.now()));
}

/** Whether `occupancy` holds its slot at `at`, on its own zone's date. */
export function standsAt(occupancy: SlotOccupancy | undefined, at: Date): boolean {
  if (occupancy === undefined) return false;
  if (occupancy.kind === 'taken') return true;
  return !isFreeOn(occupancy, localDateIn(at, occupancy.timezone));
}
