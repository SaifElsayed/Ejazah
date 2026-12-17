// T026 (R-205, FR-318, FR-394): what booking's rows say uses each slot, read for the slot's
// occupancy (`slot-occupancy.service.ts`). Queries only, on the caller's transaction, and no lock:
// a path that decides and writes locks first (T005's rule 1), and discovery only reads. A
// soft-deleted enrollment is left out by the client's extension (T148).
//
// T070 of specs/004-sessions (FR-503; SRS FR-CANCEL-9, DEC-69; the note under T070, Q4 (a), N10):
// a closed enrollment holds its slot through the window of its closing. Read with no lock, as the
// rest: discovery only reads, and `placeHold` reads under the slot's lock, which the release
// (`enrollments.releaseSlot`) and the restore take too; a case that closes meanwhile takes the
// enrollment's lock (`moderation/compensation-case.service.ts`, «CLOSING A CASE»), so a read that
// raced it sees the slot still held: a conservative refusal, never a double booking (B42a's conflict
// check, §3).
//
// 006:T039 (SRS DEC-121; ADR 0028 D1; FR-767, FR-768). An enrollment uses every weekly time of its
// `enrollment_slots` rows, current or replaced and still held (`held_until_at` after the database's
// clock), beside its `enrollments.slot_id`, which stays read: an enrollment written with no such
// rows (a renewal's, `renewals.repository.ts`) still takes its slot. The union is the conservative
// reading: a time is never offered while any row says an enrollment uses it.
//
// 006:T042 (Q-e2-5 (a), the reviewer's ruling on Q-e2-9; owner-decisions §C2 16, §H 59 (1) and (3)):
// a time a recitation renewal does not carry (cut at the cap, taken out by the student, or replaced
// by an accepted next-month swap) is freed once the renewal is paid, not at the ended enrollment's
// ordinary release: a `completed` enrollment's use of a time is left out while a later enrollment of
// its student on its package, on one of the times it renews on (its `slot_id`, its current weekly
// times, its accepted next-month proposals), is paid (`confirmed` or `completed`, its programme
// `active`, `paused` or `closed`) and does not hold that time. No payment instant is read: paid
// before the ended enrollment's last session, the time is freed when it completes; a renewal that
// lapses (`cancelled`) leaves the ordinary release. A booking of the freed time reads it under the
// slot's lock as every booking does; two at once meet the per-slot partial unique index.
//
// Finding 3 (a1) (B-MW lane h; owner-decisions §H 63 (1); ERD §15 rule 105): an accepted next-month
// request the student undid (`undone_at` set) holds nothing: both reads of the accepted next-month
// requests leave it out, so its time is free at once.
//
// 006:T048 (R4; SRS DEC-139; FR-799): A STRETCHED TIME HOLDS THE MINUTES AFTER IT. The stretch is
// derived, never stored: an enrollment's `snapshot_duration_minutes` is longer than its weekly time
// only where an offer stretched it (or a renewal, a swap or a next-month change carried the length
// on), and only on a programme's enrollment; before its offer the snapshot is the assessment's
// length, which its time holds. So whatever says an enrollment uses a time says it uses every time
// its lesson reaches (catalog's `slotReachesInto`), by the same rules and for as long: taken while it
// runs, until a completed one's release, through a closing's window, while a request proposes it. A
// completed enrollment's reach goes with the weekly time it comes from at a paid renewal (T042's
// rule above), so a dropped time frees its stretch and a kept one's is the renewal's.
//
// 006:T047 (R4 lane B; SRS DEC-133, FR-BOOK-10 as amended 2026-12-12; FR-802): A RELEASED ENROLLMENT
// HOLDS NOTHING. An ended recitation month whose weekly time was given back (`slot_released_at` set,
// `slot-release.service.ts`) may still be `confirmed`, its make-ups to come: its first time, its
// weekly times, its accepted next-month times and the time an open request of it proposes are left
// out of every read here, and with each the minutes its lesson reaches. A restore clears the instant
// and the times are held again.
import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { type SlotReach, slotReachesInto } from '../catalog/index.js';
import { compensationCasesAmong } from '../moderation/index.js';
import { closingOf, latestEndCaseOf, restorableUntil, type WindowDays } from '../sessions/index.js';
import type { SlotUse } from './slot-occupancy.service.js';

/** 006:T039: an enrollment's weekly time read for occupancy, with its enrollment. */
interface TimeRow<E> {
  readonly slotId: string;
  readonly replacedAt: Date | null;
  readonly heldUntilAt: Date | null;
  readonly enrollment: E;
}

/**
 * 006:T039: the times that still hold: current ones, and replaced ones held after the database's
 * clock, read only when a replaced row is held.
 */
async function holdingTimes<E>(
  tx: Transaction,
  times: readonly TimeRow<E>[],
): Promise<readonly TimeRow<E>[]> {
  if (!times.some(({ replacedAt, heldUntilAt }) => replacedAt !== null && heldUntilAt !== null)) {
    return times.filter(({ replacedAt }) => replacedAt === null);
  }
  const now = await clockTimestamp(tx);
  return times.filter(
    ({ replacedAt, heldUntilAt }) =>
      replacedAt === null || (heldUntilAt !== null && heldUntilAt.getTime() > now.getTime()),
  );
}

/** One enrollment's use of the slots asked, by its `slot_id` and by its weekly times. */
interface EnrollmentOnSlots<E> {
  readonly enrollment: E;
  readonly slotIds: Set<string>;
}

/** 006:T039: each enrollment once, in id order, with every slot asked about it uses. */
function byEnrollment<E extends { readonly id: string }>(
  bySlot: readonly (E & { readonly slotId: string })[],
  byTime: readonly TimeRow<E>[],
): EnrollmentOnSlots<E>[] {
  const gathered = new Map<string, EnrollmentOnSlots<E>>();
  const add = (enrollment: E, slotId: string) => {
    const one = gathered.get(enrollment.id) ?? { enrollment, slotIds: new Set<string>() };
    one.slotIds.add(slotId);
    gathered.set(enrollment.id, one);
  };
  for (const row of bySlot) add(row, row.slotId);
  for (const row of byTime) add(row.enrollment, row.slotId);
  return [...gathered.values()].toSorted((one, other) =>
    one.enrollment.id < other.enrollment.id ? -1 : 1,
  );
}

/** A slot's use while its rows are read. */
interface Gathered {
  readonly slotId: string;
  taken: boolean;
  /** `viaSlotId` (006:T048): the weekly time the use comes from, the slot's own or one reaching it. */
  completed: {
    readonly enrollmentId: string;
    readonly timezone: string;
    readonly viaSlotId: string;
  }[];
}

/** 006:T048: what is asked: slots, and the ways a longer lesson on another time reaches one. */
interface Asked {
  readonly slotIds: readonly string[];
  readonly reaches: readonly SlotReach[];
}

/** 006:T048: an enrollment's lesson as the reaches read it. */
interface Lesson {
  readonly id: string;
  readonly snapshotDurationMinutes: number;
}

/** 006:T048: one use of a weekly time: the time, and the enrollment whose lesson it holds. */
interface Use<E extends Lesson> {
  readonly slotId: string;
  readonly enrollment: E;
}

/**
 * 006:T048: each of `uses` with the asked times it holds: its own, and those its lesson reaches. The
 * programmes are read only when a lesson is long enough to reach one: a lesson longer than its time
 * on any other enrollment holds nothing beyond it.
 */
async function heldBy<E extends Lesson>(
  tx: Transaction,
  { slotIds, reaches }: Asked,
  uses: readonly Use<E>[],
): Promise<readonly (Use<E> & { readonly holds: readonly string[] })[]> {
  const asked = new Set(slotIds);
  const reachedBy = uses.map(({ slotId, enrollment }) =>
    reaches
      .filter(
        (reach) =>
          reach.slotId === slotId && enrollment.snapshotDurationMinutes >= reach.fromMinutes,
      )
      .map(({ reachedId }) => reachedId),
  );
  const long = [
    ...new Set(
      uses.flatMap(({ enrollment }, at) => (reachedBy[at]?.length ? [enrollment.id] : [])),
    ),
  ];
  const programmes = new Set(
    long.length === 0
      ? []
      : (
          await tx.programme.findMany({
            where: { enrollmentId: { in: long } },
            select: { enrollmentId: true },
          })
        ).map(({ enrollmentId }) => enrollmentId),
  );
  return uses.map((use, at) => ({
    ...use,
    holds: [
      ...(asked.has(use.slotId) ? [use.slotId] : []),
      ...(programmes.has(use.enrollment.id) ? (reachedBy[at] ?? []) : []),
    ],
  }));
}

/**
 * 006:T042 (Q-e2-5 (a), this file's head): of the completed enrollments among `uses`, each one's
 * paid renewal's times, by the ended enrollment's id; an ended one with no paid renewal is absent.
 * Two statements: the ended ones by their primary keys, then their later enrollments over
 * `enrollments.student_user_id`'s index, bounded by the few completed enrollments on the slots asked.
 */
async function paidRenewalTimes(
  tx: Transaction,
  endedIds: readonly string[],
): Promise<ReadonlyMap<string, ReadonlySet<string>>> {
  const ended = await tx.enrollment.findMany({
    where: { id: { in: [...endedIds] } },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      studentUserId: true,
      packageId: true,
      createdAt: true,
      slotId: true,
      weeklyTimes: { where: { replacedAt: null }, select: { slotId: true } },
      timeRequests: {
        where: { kind: { in: ['next_add', 'next_swap'] }, state: 'accepted', undoneAt: null },
        select: { proposedSlotId: true },
      },
    },
  });
  if (ended.length === 0) return new Map();
  const later = await tx.enrollment.findMany({
    where: {
      OR: ended.map(({ id, studentUserId, packageId, createdAt }) => ({
        studentUserId,
        packageId,
        id: { not: id },
        createdAt: { gt: createdAt },
      })),
      status: { in: ['confirmed', 'completed'] },
      deletedAt: null,
      programme: { state: { in: ['active', 'paused', 'closed'] } },
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      studentUserId: true,
      packageId: true,
      createdAt: true,
      slotId: true,
      weeklyTimes: { where: { replacedAt: null }, select: { slotId: true } },
    },
  });
  // 006:T042: the times an enrollment renews on or holds: its `slot_id` and current rows.
  const timesOf = (row: { slotId: string; weeklyTimes: readonly { slotId: string }[] }) =>
    new Set([row.slotId, ...row.weeklyTimes.map(({ slotId }) => slotId)]);
  const paid = new Map<string, ReadonlySet<string>>();
  for (const one of ended) {
    const renewsOn = new Set([
      ...timesOf(one),
      ...one.timeRequests.map(({ proposedSlotId }) => proposedSlotId),
    ]);
    const renewal = later.find(
      (row) =>
        row.studentUserId === one.studentUserId &&
        row.packageId === one.packageId &&
        row.createdAt.getTime() > one.createdAt.getTime() &&
        [...timesOf(row)].some((slotId) => renewsOn.has(slotId)),
    );
    if (renewal !== undefined) paid.set(one.id, timesOf(renewal));
  }
  return paid;
}

/**
 * Of `slotIds`, each slot an active hold (`released_at IS NULL`, data-model §3) or an enrollment
 * `pending_payment`, `confirmed` or `completed` uses, with its completed enrollments (held until
 * R-205's release) and the zone each snapshot its slot in; a slot nothing uses is absent. A
 * `pending_payment` or `confirmed` enrollment takes its slot whatever the date, until it is released
 * (006:T047, this file's head): a package's slot
 * returns only once the package is completed, its make-ups part of it (FR-BOOK-10, FR-394, FR-423
 * as amended on 2026-11-10, the owner's rule; the follow-up under T027). A completed enrollment
 * frees its slot from the week after its final session plus `slot_release_buffer_weeks` (T015 of
 * specs/004-sessions; the note under 003:T026, nit 6). Two statements over `slot_holds.slot_id` and
 * `enrollments.slot_id`'s indexes, and (006:T039) a third over `enrollment_slots.slot_id`'s. One
 * active hold per slot (the partial unique index), and a slot's enrollments are the few it has
 * carried, so the reads are bounded by the slots asked about.
 * `exceptEnrollmentId`, when given, leaves that enrollment's own use out: a make-up or a restore
 * asks whether another enrollment uses its slot (T008 of specs/004-sessions, `slotWeekTaken`; the
 * owner's decision of 2026-11-07 on lane C's questions). A renewal leaves several out (006:T047's
 * follow-up (8)).
 *
 * T070: a slot no hold or enrollment above takes is taken, on every date, while a closed enrollment
 * on it (`cancelled` with `confirmed_at` set, or `terminated_no_show`; `exceptEnrollmentId`'s own
 * left out) has `slot_released_at` NULL, a closing the one closing rule admits with its case open
 * (sessions' `closingOf`, its latest end case read through moderation's entry), and the hold of that
 * closing still running: the case's opening plus its kind's window (`restorableUntil`, the windows
 * read through `windowDays`), against the database's clock. Statements over the same indexes,
 * bounded by the slots asked about, then one read of every such enrollment's cases (T070 A1,
 * moderation's `compensationCasesAmong`, one statement over `disputes_enrollment_id_idx`); none when
 * no closed enrollment is on a free slot. Each closing is then judged in id order until its slots
 * are found held.
 */
export async function slotUses(
  tx: Transaction,
  slotIds: readonly string[],
  windowDays: WindowDays,
  exceptEnrollmentId?: ExceptEnrollments,
): Promise<ReadonlyMap<string, SlotUse>> {
  if (slotIds.length === 0) return new Map();
  // 006:T048: one read for all the slots asked, never one per slot.
  const reaches = await slotReachesInto(tx, slotIds);
  return usesOf(tx, { slotIds, reaches }, windowDays, exceptEnrollmentId);
}

/**
 * 006:T048: the uses of the times `reaches` name, by the stretched lessons alone (this file's head):
 * a slot's save or a make-up time asks it of a time that has no row yet.
 */
export async function reachedUses(
  tx: Transaction,
  reaches: readonly SlotReach[],
  windowDays: WindowDays,
): Promise<ReadonlyMap<string, SlotUse>> {
  return reaches.length === 0 ? new Map() : usesOf(tx, { slotIds: [], reaches }, windowDays);
}

/** The enrollments whose own use is left out: one, several (006:T047's follow-up (8)) or none. */
export type ExceptEnrollments = string | readonly string[];

function otherThan(except: ExceptEnrollments) {
  return typeof except === 'string' ? { not: except } : { notIn: [...except] };
}

/** `slotUses` over `asked`: the slots, and the lessons on other times that reach them. */
async function usesOf(
  tx: Transaction,
  asked: Asked,
  windowDays: WindowDays,
  exceptEnrollmentId?: ExceptEnrollments,
): Promise<ReadonlyMap<string, SlotUse>> {
  const uses = new Map<string, Gathered>();
  const { slotIds, reaches } = asked;
  // 006:T048: the weekly times whose lessons say what the asked ones' use is.
  const readIds = [...new Set([...slotIds, ...reaches.map(({ slotId }) => slotId)])];
  const useOf = (slotId: string): Gathered => {
    const held = uses.get(slotId) ?? { slotId, taken: false, completed: [] };
    uses.set(slotId, held);
    return held;
  };
  const others = exceptEnrollmentId === undefined ? undefined : otherThan(exceptEnrollmentId);
  const except = others === undefined ? {} : { id: others };
  const holds = await tx.slotHold.findMany({
    where: { slotId: { in: [...slotIds] }, releasedAt: null },
    select: { slotId: true },
  });
  for (const { slotId } of holds) useOf(slotId).taken = true;
  const live = {
    status: { in: ['pending_payment' as const, 'confirmed' as const, 'completed' as const] },
    // 006:T047: an ended month given back holds nothing (this file's head).
    slotReleasedAt: null,
    ...except,
  };
  const enrollments = await tx.enrollment.findMany({
    where: { slotId: { in: readIds }, ...live },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      snapshotDurationMinutes: true,
      status: true,
      snapshotSlotTimezone: true,
      slotId: true,
    },
  });
  // 006:T039: and by a weekly time on the slots asked (this file's head).
  const liveTimes = await holdingTimes(
    tx,
    await tx.enrollmentSlot.findMany({
      where: {
        slotId: { in: readIds },
        OR: [{ replacedAt: null }, { heldUntilAt: { not: null } }],
        enrollment: { ...live, deletedAt: null },
      },
      orderBy: { id: 'asc' },
      select: {
        slotId: true,
        replacedAt: true,
        heldUntilAt: true,
        enrollment: {
          select: {
            id: true,
            snapshotDurationMinutes: true,
            status: true,
            snapshotSlotTimezone: true,
          },
        },
      },
    }),
  );
  // 006:T041 (SRS DEC-123; owner-decisions §C1 11): the time an open time request proposes is held
  // until the answer, for every other enrollment (`exceptEnrollmentId`'s own request left out). Over
  // `enrollment_time_requests_proposed_slot_id_idx`; an enrollment has one open request at most.
  // 006:T048: with the minutes its enrollment's lesson would take beyond it.
  const proposed = await tx.enrollmentTimeRequest.findMany({
    where: {
      proposedSlotId: { in: readIds },
      state: 'open',
      // 006:T047: nor does the request of a released month (this file's head).
      enrollment: { slotReleasedAt: null, deletedAt: null },
      ...(others === undefined ? {} : { enrollmentId: others }),
    },
    select: { proposedSlotId: true, enrollmentId: true },
  });
  // Its length, read only for a time that could reach one asked; its own time is taken without it.
  const reaching = new Set(reaches.map(({ slotId }) => slotId));
  const proposers = proposed
    .filter(({ proposedSlotId }) => reaching.has(proposedSlotId))
    .map(({ enrollmentId }) => enrollmentId);
  const lessons = new Map(
    proposers.length === 0
      ? []
      : (
          await tx.enrollment.findMany({
            where: { id: { in: proposers } },
            select: { id: true, snapshotDurationMinutes: true },
          })
        ).map((lesson) => [lesson.id, lesson.snapshotDurationMinutes] as const),
  );
  // 006:T042 (SRS DEC-124; owner-decisions §C2 16): an accepted next-month request's time is its
  // enrollment's, for the next month, as its weekly times are: taken while it runs, and a completed
  // one's until its release (the renewal, opened at the completion, then holds it as its own). Over
  // the same index; an enrollment's accepted requests are the few of one month.
  const acceptedNext = await tx.enrollmentTimeRequest.findMany({
    where: {
      proposedSlotId: { in: readIds },
      state: 'accepted',
      kind: { in: ['next_add', 'next_swap'] },
      // Finding 3 (a1): an undone change holds nothing.
      undoneAt: null,
      enrollment: { ...live, deletedAt: null },
    },
    orderBy: { id: 'asc' },
    select: {
      proposedSlotId: true,
      enrollment: {
        select: {
          id: true,
          snapshotDurationMinutes: true,
          status: true,
          snapshotSlotTimezone: true,
        },
      },
    },
  });
  // 006:T048: every use above with the asked times it holds, its programmes read once.
  type Live = (typeof acceptedNext)[number]['enrollment'];
  const standing: Use<Lesson & Partial<Live>>[] = [
    ...byEnrollment<Live>(enrollments, liveTimes).flatMap(({ enrollment, slotIds: used }) =>
      [...used].map((slotId) => ({ slotId, enrollment })),
    ),
    // An open request takes whatever its enrollment's status.
    ...proposed.map(({ proposedSlotId, enrollmentId }) => ({
      slotId: proposedSlotId,
      enrollment: { id: enrollmentId, snapshotDurationMinutes: lessons.get(enrollmentId) ?? 0 },
    })),
    ...acceptedNext.map(({ proposedSlotId, enrollment }) => ({
      slotId: proposedSlotId,
      enrollment,
    })),
  ];
  for (const { slotId, enrollment, holds } of await heldBy(tx, asked, standing)) {
    const { id, status, snapshotSlotTimezone } = enrollment;
    for (const held of holds) {
      const use = useOf(held);
      if (status === 'completed' && snapshotSlotTimezone !== undefined) {
        use.completed.push({ enrollmentId: id, timezone: snapshotSlotTimezone, viaSlotId: slotId });
      } else use.taken = true;
    }
  }
  // 006:T042 (Q-e2-5 (a), this file's head): a completed enrollment's time its paid renewal does not
  // hold is left out.
  const endedIds = [
    ...new Set(
      [...uses.values()].flatMap(({ completed }) =>
        completed.map(({ enrollmentId }) => enrollmentId),
      ),
    ),
  ];
  if (endedIds.length > 0) {
    const paid = await paidRenewalTimes(tx, endedIds);
    for (const use of uses.values()) {
      use.completed = use.completed.filter(
        // 006:T048: the weekly time the use comes from, so a stretch goes with its own time.
        ({ enrollmentId, viaSlotId }) => paid.get(enrollmentId)?.has(viaSlotId) ?? true,
      );
    }
  }
  // T070: the held closings, on the slots still free.
  const isFree = (slotId: string) => uses.get(slotId)?.taken !== true;
  const open: Asked = {
    slotIds: slotIds.filter(isFree),
    reaches: reaches.filter(({ reachedId }) => isFree(reachedId)),
  };
  const free = [...new Set([...open.slotIds, ...open.reaches.map(({ slotId }) => slotId)])];
  if (free.length === 0) return uses;
  // The closing filter written in place in both reads: the confirmation-path gate reads a
  // `confirmedAt` only inside a query's own `where` (tests/pipeline/confirmation-path.spec.ts).
  const closedBySlot = await tx.enrollment.findMany({
    where: {
      slotId: { in: free },
      confirmedAt: { not: null },
      slotReleasedAt: null,
      OR: [
        { status: 'terminated_no_show' },
        { status: 'cancelled', cancellationReason: { in: ['admin', 'teacher_suspended'] } },
      ],
      ...except,
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      snapshotDurationMinutes: true,
      status: true,
      cancellationReason: true,
      slotId: true,
      programme: { select: { enrollmentId: true } },
    },
  });
  // 006:T039: a closed enrollment holds every weekly time of it (this file's head).
  const closedTimes = await holdingTimes(
    tx,
    await tx.enrollmentSlot.findMany({
      where: {
        slotId: { in: free },
        OR: [{ replacedAt: null }, { heldUntilAt: { not: null } }],
        enrollment: {
          confirmedAt: { not: null },
          slotReleasedAt: null,
          OR: [
            { status: 'terminated_no_show' },
            { status: 'cancelled', cancellationReason: { in: ['admin', 'teacher_suspended'] } },
          ],
          ...except,
          deletedAt: null,
        },
      },
      orderBy: { id: 'asc' },
      select: {
        slotId: true,
        replacedAt: true,
        heldUntilAt: true,
        enrollment: {
          select: {
            id: true,
            snapshotDurationMinutes: true,
            status: true,
            cancellationReason: true,
            programme: { select: { enrollmentId: true } },
          },
        },
      },
    }),
  );
  // 006:T048: each with the free times it would hold, its stretch's included.
  const closedUses = await heldBy(
    tx,
    open,
    byEnrollment(closedBySlot, closedTimes).flatMap(({ enrollment, slotIds: used }) =>
      [...used].map((slotId) => ({ slotId, enrollment })),
    ),
  );
  const closed = new Map<
    string,
    { readonly enrollment: (typeof closedUses)[number]['enrollment']; readonly holds: Set<string> }
  >();
  for (const { enrollment, holds } of closedUses) {
    const one = closed.get(enrollment.id) ?? { enrollment, holds: new Set<string>() };
    for (const slotId of holds) one.holds.add(slotId);
    if (one.holds.size > 0) closed.set(enrollment.id, one);
  }
  if (closed.size === 0) return uses;
  const now = await clockTimestamp(tx);
  // T070 A1: every candidate's cases in one statement, not one per enrollment.
  const casesOf = await compensationCasesAmong(tx, [...closed.keys()]);
  for (const { enrollment, holds } of closed.values()) {
    const { id, status, cancellationReason, programme } = enrollment;
    const stillFree = [...holds].filter(isFree);
    if (stillFree.length === 0) continue;
    const ending = closingOf({
      status,
      lastCancellationReason: cancellationReason,
      endCase: latestEndCaseOf(casesOf.get(id) ?? []),
      // 004:T098 (DEC-155): a programme's end holds nothing.
      programme: programme !== null,
    });
    if (ending === undefined || !ending.restorable) continue;
    const until = await restorableUntil(ending.closingCase.createdAt, ending.kind, windowDays);
    if (now.getTime() < until.getTime()) {
      for (const slotId of stillFree) useOf(slotId).taken = true;
    }
  }
  return uses;
}
