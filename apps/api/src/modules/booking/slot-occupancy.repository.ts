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
import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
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
  completed: { readonly enrollmentId: string; readonly timezone: string }[];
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
 * `pending_payment` or `confirmed` enrollment takes its slot whatever the date: a package's slot
 * returns only once the package is completed, its make-ups part of it (FR-BOOK-10, FR-394, FR-423
 * as amended on 2026-11-10, the owner's rule; the follow-up under T027). A completed enrollment
 * frees its slot from the week after its final session plus `slot_release_buffer_weeks` (T015 of
 * specs/004-sessions; the note under 003:T026, nit 6). Two statements over `slot_holds.slot_id` and
 * `enrollments.slot_id`'s indexes, and (006:T039) a third over `enrollment_slots.slot_id`'s. One
 * active hold per slot (the partial unique index), and a slot's enrollments are the few it has
 * carried, so the reads are bounded by the slots asked about.
 * `exceptEnrollmentId`, when given, leaves that enrollment's own use out: a make-up or a restore
 * asks whether another enrollment uses its slot (T008 of specs/004-sessions, `slotWeekTaken`; the
 * owner's decision of 2026-11-07 on lane C's questions).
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
  exceptEnrollmentId?: string,
): Promise<ReadonlyMap<string, SlotUse>> {
  const uses = new Map<string, Gathered>();
  if (slotIds.length === 0) return uses;
  const useOf = (slotId: string): Gathered => {
    const held = uses.get(slotId) ?? { slotId, taken: false, completed: [] };
    uses.set(slotId, held);
    return held;
  };
  const except = exceptEnrollmentId === undefined ? {} : { id: { not: exceptEnrollmentId } };
  const holds = await tx.slotHold.findMany({
    where: { slotId: { in: [...slotIds] }, releasedAt: null },
    select: { slotId: true },
  });
  for (const { slotId } of holds) useOf(slotId).taken = true;
  const live = {
    status: { in: ['pending_payment' as const, 'confirmed' as const, 'completed' as const] },
    ...except,
  };
  const enrollments = await tx.enrollment.findMany({
    where: { slotId: { in: [...slotIds] }, ...live },
    orderBy: { id: 'asc' },
    select: { id: true, status: true, snapshotSlotTimezone: true, slotId: true },
  });
  // 006:T039: and by a weekly time on the slots asked (this file's head).
  const liveTimes = await holdingTimes(
    tx,
    await tx.enrollmentSlot.findMany({
      where: {
        slotId: { in: [...slotIds] },
        OR: [{ replacedAt: null }, { heldUntilAt: { not: null } }],
        enrollment: { ...live, deletedAt: null },
      },
      orderBy: { id: 'asc' },
      select: {
        slotId: true,
        replacedAt: true,
        heldUntilAt: true,
        enrollment: { select: { id: true, status: true, snapshotSlotTimezone: true } },
      },
    }),
  );
  for (const { enrollment, slotIds: used } of byEnrollment(enrollments, liveTimes)) {
    const { id, status, snapshotSlotTimezone } = enrollment;
    for (const slotId of used) {
      const use = useOf(slotId);
      if (status === 'completed')
        use.completed.push({ enrollmentId: id, timezone: snapshotSlotTimezone });
      else use.taken = true;
    }
  }
  // 006:T041 (SRS DEC-123; owner-decisions §C1 11): the time an open time request proposes is held
  // until the answer, for every other enrollment (`exceptEnrollmentId`'s own request left out). Over
  // `enrollment_time_requests_proposed_slot_id_idx`; an enrollment has one open request at most.
  const proposed = await tx.enrollmentTimeRequest.findMany({
    where: {
      proposedSlotId: { in: [...slotIds] },
      state: 'open',
      ...(exceptEnrollmentId === undefined ? {} : { enrollmentId: { not: exceptEnrollmentId } }),
    },
    select: { proposedSlotId: true },
  });
  for (const { proposedSlotId } of proposed) useOf(proposedSlotId).taken = true;
  // 006:T042 (SRS DEC-124; owner-decisions §C2 16): an accepted next-month request's time is its
  // enrollment's, for the next month, as its weekly times are: taken while it runs, and a completed
  // one's until its release (the renewal, opened at the completion, then holds it as its own). Over
  // the same index; an enrollment's accepted requests are the few of one month.
  const acceptedNext = await tx.enrollmentTimeRequest.findMany({
    where: {
      proposedSlotId: { in: [...slotIds] },
      state: 'accepted',
      kind: { in: ['next_add', 'next_swap'] },
      // Finding 3 (a1): an undone change holds nothing.
      undoneAt: null,
      enrollment: { ...live, deletedAt: null },
    },
    orderBy: { id: 'asc' },
    select: {
      proposedSlotId: true,
      enrollment: { select: { id: true, status: true, snapshotSlotTimezone: true } },
    },
  });
  for (const { proposedSlotId, enrollment } of acceptedNext) {
    const use = useOf(proposedSlotId);
    if (enrollment.status === 'completed') {
      use.completed.push({
        enrollmentId: enrollment.id,
        timezone: enrollment.snapshotSlotTimezone,
      });
    } else use.taken = true;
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
        ({ enrollmentId }) => paid.get(enrollmentId)?.has(use.slotId) ?? true,
      );
    }
  }
  // T070: the held closings, on the slots still free.
  const free = slotIds.filter((slotId) => uses.get(slotId)?.taken !== true);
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
    select: { id: true, status: true, cancellationReason: true, slotId: true },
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
        enrollment: { select: { id: true, status: true, cancellationReason: true } },
      },
    }),
  );
  const closed = byEnrollment(closedBySlot, closedTimes);
  if (closed.length === 0) return uses;
  const now = await clockTimestamp(tx);
  // T070 A1: every candidate's cases in one statement, not one per enrollment.
  const casesOf = await compensationCasesAmong(
    tx,
    closed.map(({ enrollment }) => enrollment.id),
  );
  for (const { enrollment, slotIds: used } of closed) {
    const { id, status, cancellationReason } = enrollment;
    const open = [...used].filter((slotId) => uses.get(slotId)?.taken !== true);
    if (open.length === 0) continue;
    const ending = closingOf({
      status,
      lastCancellationReason: cancellationReason,
      endCase: latestEndCaseOf(casesOf.get(id) ?? []),
    });
    if (ending === undefined || !ending.restorable) continue;
    const until = await restorableUntil(ending.closingCase.createdAt, ending.kind, windowDays);
    if (now.getTime() < until.getTime()) for (const slotId of open) useOf(slotId).taken = true;
  }
  return uses;
}
