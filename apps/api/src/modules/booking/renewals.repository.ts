// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-754; the owner's Q-r1 (a), additions 1 and 2
// of 2026-12-01): booking's queries for a recitation renewal, each on the caller's transaction.
// Queries only; `renewals.service.ts` holds the rules.
//
// Bounded: an ended enrollment by its primary key, its `completed` event by its `enrollment_id`; a
// slot's open renewal by the enrollments' `slot_id` (one confirmed enrollment at most holds a weekly
// time); an enrollment's open renewal by the same slot (B-FA lane r2, 2026-12-01: the switch is each
// enrollment's, `programmes.renewal_enabled`).
import type { EnrollmentStatus } from '@ijazah/contracts';
import { type Piasters, toPlainNumber } from '@ijazah/money';
import { dateColumnOf, type LocalDate } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { NewEnrollmentTime } from './enrollment-slots.repository.js';
import { pairNotesOf, type ProgrammeRates } from './programmes.repository.js';

type Client = Pick<
  Transaction,
  'enrollment' | 'programme' | 'slotHold' | 'enrollmentEvent' | 'enrollmentSlot'
>;

/** 006:T042: the statuses whose enrollment takes its times whatever the date. */
const TAKING = ['pending_payment', 'confirmed'] as const;

/** An ended recitation programme as its renewal reads it. */
export interface RenewalSource {
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly packageId: string;
  readonly slotId: string;
  readonly subjectId: string;
  readonly timezone: string;
  /** The ended programme's offer: its count N (with or without session 1), length and texts. */
  readonly snapshotSessionCount: number;
  readonly durationMinutes: number;
  readonly assessmentKind: 'paid' | 'free' | 'none';
  /** 006:T046 (SRS DEC-128): the ended programme's notes, carried to its renewal. */
  readonly assessmentNotes: string | null;
  readonly track: 'recitation' | 'ijazah_track';
  /** B-FA lane r2: the enrollment's status, and its renewal switch (`programmes.renewal_enabled`). */
  readonly status: EnrollmentStatus;
  readonly renewalEnabled: boolean;
  /** 006:T047: its weekly time given back after its month's end; absent (a spec's row) read as not. */
  readonly slotReleasedAt?: Date | null;
  /** 006:T060: the programme's teacher rate, which its month's expected share is at. */
  readonly teacherSharePercent?: number;
}

/**
 * The ended enrollment and its programme; null for one that is no programme or is soft-deleted.
 * 006:T049 (R4; SRS DEC-140): its notes are the pair's as they stand on the programme's track, so the
 * renewal's offer shows the teacher's last edit; the ended programme's own copy where the pair keeps
 * none. The renewal never writes the pair's.
 */
export async function renewalSourceOf(
  tx: Pick<Transaction, 'programme' | 'assessmentNote'>,
  enrollmentId: string,
): Promise<RenewalSource | null> {
  const row = await tx.programme.findFirst({
    where: { enrollmentId, enrollment: { deletedAt: null } },
    select: {
      track: true,
      assessmentKind: true,
      assessmentNotes: true,
      renewalEnabled: true,
      teacherSharePercent: true,
      enrollment: {
        select: {
          status: true,
          studentUserId: true,
          teacherUserId: true,
          packageId: true,
          slotId: true,
          snapshotSubjectId: true,
          snapshotSlotTimezone: true,
          snapshotSessionCount: true,
          snapshotDurationMinutes: true,
          slotReleasedAt: true,
        },
      },
    },
  });
  if (row === null) return null;
  const { enrollment } = row;
  const kept = await pairNotesOf(tx, {
    studentUserId: enrollment.studentUserId,
    teacherUserId: enrollment.teacherUserId,
    track: row.track,
  });
  return {
    enrollmentId,
    studentUserId: enrollment.studentUserId,
    teacherUserId: enrollment.teacherUserId,
    packageId: enrollment.packageId,
    slotId: enrollment.slotId,
    subjectId: enrollment.snapshotSubjectId,
    timezone: enrollment.snapshotSlotTimezone,
    snapshotSessionCount: enrollment.snapshotSessionCount,
    durationMinutes: enrollment.snapshotDurationMinutes,
    assessmentKind: row.assessmentKind,
    assessmentNotes: kept?.text ?? row.assessmentNotes,
    track: row.track,
    status: enrollment.status,
    renewalEnabled: row.renewalEnabled,
    slotReleasedAt: enrollment.slotReleasedAt,
    teacherSharePercent: row.teacherSharePercent,
  };
}

/**
 * Whether the student has another enrollment on the package than the ended one, written at or after
 * `after`, its month's end (006:T047): renewed or booked again.
 */
export async function renewedAfter(
  tx: Pick<Transaction, 'enrollment'>,
  ended: { readonly enrollmentId: string; readonly studentUserId: string },
  packageId: string,
  after: Date,
): Promise<boolean> {
  const later = await tx.enrollment.findFirst({
    where: {
      studentUserId: ended.studentUserId,
      packageId,
      id: { not: ended.enrollmentId },
      createdAt: { gte: after },
    },
    select: { id: true },
  });
  return later !== null;
}

/**
 * 006:T047's follow-up (8): the ended enrollment with the student's own earlier months on its
 * package, whose late make-ups keep them `confirmed` on the weekly time the pair goes on with. The
 * ids are UUID v7, in time order. Over `enrollments.student_user_id`'s index, a student's few.
 */
export async function pairMonthsTo(
  tx: Pick<Transaction, 'enrollment'>,
  ended: Pick<RenewalSource, 'enrollmentId' | 'studentUserId' | 'packageId'>,
): Promise<string[]> {
  const rows = await tx.enrollment.findMany({
    where: {
      studentUserId: ended.studentUserId,
      packageId: ended.packageId,
      id: { lte: ended.enrollmentId },
    },
    orderBy: { id: 'asc' },
    select: { id: true },
  });
  return rows.map(({ id }) => id);
}

/**
 * Whether the weekly slot is taken at `at` by anyone but `exceptEnrollmentIds`: an enrollment awaiting
 * payment or confirmed, or an unexpired, unreleased hold. The caller holds the slot's row.
 *
 * 006:T042: and, as booking's occupancy reads them (T039, T041), such an enrollment's weekly time
 * (current, or replaced and held after `at`), an open time request's proposed time, and an accepted
 * next-month request's of such an enrollment, an undone one left out (finding 3 (a1)). 006:T047: an
 * enrollment whose weekly time was given back (`slot_released_at`) takes none, its make-ups still to
 * come. Over `enrollment_slots.slot_id`'s and `enrollment_time_requests_proposed_slot_id_idx`;
 * bounded by the slot's few rows.
 */
export async function slotTakenExcept(
  tx: Pick<Transaction, 'enrollment' | 'slotHold' | 'enrollmentSlot' | 'enrollmentTimeRequest'>,
  slotId: string,
  exceptEnrollmentIds: readonly string[],
  at: Date,
): Promise<boolean> {
  const other = {
    id: { notIn: [...exceptEnrollmentIds] },
    status: { in: [...TAKING] },
    deletedAt: null,
    slotReleasedAt: null,
  };
  const [enrollment, hold, time, request] = await Promise.all([
    tx.enrollment.findFirst({ where: { slotId, ...other }, select: { id: true } }),
    tx.slotHold.findFirst({
      where: { slotId, releasedAt: null, expiresAt: { gt: at } },
      select: { id: true },
    }),
    tx.enrollmentSlot.findFirst({
      where: {
        slotId,
        OR: [{ replacedAt: null }, { heldUntilAt: { gt: at } }],
        enrollment: other,
      },
      select: { id: true },
    }),
    tx.enrollmentTimeRequest.findFirst({
      where: {
        proposedSlotId: slotId,
        enrollmentId: { notIn: [...exceptEnrollmentIds] },
        OR: [
          { state: 'open' },
          {
            state: 'accepted',
            kind: { in: ['next_add', 'next_swap'] },
            // Finding 3 (a1) (ERD §15 rule 105): an undone change holds nothing.
            undoneAt: null,
            enrollment: other,
          },
        ],
      },
      select: { id: true },
    }),
  ]);
  return enrollment !== null || hold !== null || time !== null || request !== null;
}

/**
 * 006:T042: every weekly slot an enrollment's renewal may open on, by id: its current weekly times
 * and the times its open and accepted next-month requests propose (the caller adds its `slot_id`).
 * Read under the parties' `users` locks, which every writer of these rows takes first (kernel.md's
 * T041 and T042 rows), so the set read is the set the renewal decides on. Over the two tables'
 * `enrollment_id` indexes, bounded by the enrollment's few rows.
 */
export async function renewalSlotIdsOf(
  tx: Pick<Transaction, 'enrollmentSlot' | 'enrollmentTimeRequest'>,
  enrollmentId: string,
): Promise<string[]> {
  const [times, requests] = await Promise.all([
    tx.enrollmentSlot.findMany({
      where: { enrollmentId, replacedAt: null },
      select: { slotId: true },
    }),
    tx.enrollmentTimeRequest.findMany({
      where: {
        enrollmentId,
        kind: { in: ['next_add', 'next_swap'] },
        state: { in: ['open', 'accepted'] },
        // Finding 3 (a1): an undone change is not opened on (an open request is never undone).
        undoneAt: null,
      },
      select: { proposedSlotId: true },
    }),
  ]);
  return [
    ...new Set([
      ...times.map(({ slotId }) => slotId),
      ...requests.map(({ proposedSlotId }) => proposedSlotId),
    ]),
  ].sort();
}

/** A page of enrollments a sweep's step may act on, and the cursor of the next page (none at the end). */
export interface RenewalsDuePage {
  readonly due: readonly string[];
  readonly next: string | undefined;
}

/** 006:T047: a recitation month that may have ended, with its pair's package. */
export interface RecitationMonth {
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly packageId: string;
}

/**
 * 006:T047 (it replaces `renewalsDue`'s read of the closed programmes alone): a page of the
 * recitation months a renewal or a release may be due on, by enrollment id after `after`, at most
 * `take`, read with no lock: running (`active`, the enrollment `confirmed`: its make-ups may still be
 * to come), or `completed` with its programme closed on or after `closedSince` (an enrollment
 * completes at or after its month's end, so the bound leaves out only what is past the days). A
 * renewal asks for those with their switch on; a release for those with their time not released.
 * `next` is the last row's id while the rows filled `take`. The month's end is the caller's: it is
 * the sessions' (R-API-6).
 */
export async function recitationMonthsAfter(
  tx: Pick<Transaction, 'programme'>,
  scope: {
    readonly closedSince: Date;
    readonly renewalEnabled?: true;
    readonly unreleased?: true;
  },
  after: string | undefined,
  take: number,
): Promise<{ readonly months: readonly RecitationMonth[]; readonly next: string | undefined }> {
  const released = scope.unreleased === undefined ? {} : { slotReleasedAt: null };
  const rows = await tx.programme.findMany({
    where: {
      ...(after === undefined ? {} : { enrollmentId: { gt: after } }),
      track: 'recitation',
      ...(scope.renewalEnabled === undefined ? {} : { renewalEnabled: true }),
      enrollment: { deletedAt: null, ...released },
      OR: [
        { state: 'active', enrollment: { status: 'confirmed' } },
        {
          state: 'closed',
          closedAt: { gte: scope.closedSince },
          enrollment: { status: 'completed' },
        },
      ],
    },
    orderBy: { enrollmentId: 'asc' },
    take,
    select: {
      enrollmentId: true,
      enrollment: { select: { studentUserId: true, packageId: true } },
    },
  });
  return {
    months: rows.map(({ enrollmentId, enrollment }) => ({ enrollmentId, ...enrollment })),
    next: rows.length < take ? undefined : rows.at(-1)?.enrollmentId,
  };
}

/**
 * 006:T047: of `ended`, the months not renewed nor booked again since each one's end
 * (`renewedAfter`'s rule, read for a page at once). One statement over
 * `enrollments_student_user_id_idx`, bounded by the page's students since its earliest end.
 */
export async function notRenewedAmong(
  tx: Pick<Transaction, 'enrollment'>,
  ended: readonly (RecitationMonth & { readonly endedAt: Date })[],
): Promise<readonly string[]> {
  if (ended.length === 0) return [];
  const later = await tx.enrollment.findMany({
    where: {
      studentUserId: { in: [...new Set(ended.map(({ studentUserId }) => studentUserId))] },
      packageId: { in: [...new Set(ended.map(({ packageId }) => packageId))] },
      createdAt: { gte: new Date(Math.min(...ended.map(({ endedAt }) => endedAt.getTime()))) },
    },
    select: { id: true, studentUserId: true, packageId: true, createdAt: true },
  });
  return ended
    .filter(
      (month) =>
        !later.some(
          (row) =>
            row.id !== month.enrollmentId &&
            row.studentUserId === month.studentUserId &&
            row.packageId === month.packageId &&
            row.createdAt.getTime() >= month.endedAt.getTime(),
        ),
    )
    .map(({ enrollmentId }) => enrollmentId);
}

/** The active holds on the slot, for the caller's lock, by id. */
export async function activeHoldIdsOnSlot(
  tx: Pick<Transaction, 'slotHold'>,
  slotId: string,
  at: Date,
): Promise<string[]> {
  const rows = await tx.slotHold.findMany({
    where: { slotId, releasedAt: null, expiresAt: { gt: at } },
    orderBy: { id: 'asc' },
    select: { id: true },
  });
  return rows.map(({ id }) => id);
}

/** A renewal to write: the new enrollment, its frozen offer and its programme. */
export interface NewRenewal {
  readonly source: RenewalSource;
  /** 006:T042: its first weekly time (`enrollments.slot_id`), one of `times`. */
  readonly slotId: string;
  /** 006:T042: its weekly times, the next month's (`enrollment_slots`, positions from 1). */
  readonly times: readonly NewEnrollmentTime[];
  /** The offer's N (the renewal has no session 1: `none`). */
  readonly sessionCount: number;
  readonly total_piasters: Piasters;
  /** 006:T042 (§H 59 (3)): the ended enrollment's times cut at the cap, one event each. */
  readonly cutSlotIds: readonly string[];
  readonly openedAt: Date;
  readonly payByAt: Date;
  readonly quotedFirstSessionLocalDate: LocalDate;
  readonly rates: ProgrammeRates;
  /** B-FA lane r2: the switch of the programme it renews, copied. */
  readonly renewalEnabled: boolean;
}

/**
 * The renewal written (FR-754, Q-r1 (a)), its new enrollment's id: the enrollment `confirmed` at its opening with no order (the
 * weekly time held by it), its programme `offered` at once with `assessment_kind = 'none'`, the ended
 * programme's texts, `pay_by_at` and no month count (rule 92), the switch of the programme it renews
 * (B-FA lane r2), and one `programme_offered` event.
 */
export async function insertRenewal(tx: Client, renewal: NewRenewal): Promise<string> {
  const { source } = renewal;
  const { id: enrollmentId } = await tx.enrollment.create({
    data: {
      studentUserId: source.studentUserId,
      teacherUserId: source.teacherUserId,
      packageId: source.packageId,
      slotId: renewal.slotId,
      snapshotPricePiasters: BigInt(toPlainNumber(renewal.total_piasters)),
      snapshotSessionCount: renewal.sessionCount,
      snapshotDurationMinutes: source.durationMinutes,
      snapshotSubjectId: source.subjectId,
      snapshotSlotTimezone: source.timezone,
      snapshotTrack: 'recitation',
      status: 'confirmed',
      confirmedAt: renewal.openedAt,
      purchasedAt: renewal.openedAt,
      quotedFirstSessionLocalDate: dateColumnOf(renewal.quotedFirstSessionLocalDate),
    },
    select: { id: true },
  });
  await tx.programme.create({
    data: {
      enrollmentId,
      state: 'offered',
      assessmentKind: 'none',
      track: 'recitation',
      assessmentNotes: source.assessmentNotes,
      offeredAt: renewal.openedAt,
      payByAt: renewal.payByAt,
      teacherSharePercent: renewal.rates.teacherSharePercent,
      assessmentTeacherPercent: renewal.rates.assessmentTeacherPercent,
      halfReleasePercent: null,
      renewalEnabled: renewal.renewalEnabled,
    },
  });
  // 006:T042 (ADR 0028 D1): its weekly times, as a booking writes them (`pay.service.ts`), when it
  // has more than one; one is its `slot_id` alone, as every renewal before (`slot-occupancy` reads it).
  if (renewal.times.length > 1) {
    await tx.enrollmentSlot.createMany({
      data: renewal.times.map((time) => ({ enrollmentId, ...time })),
    });
  }
  await tx.enrollmentEvent.create({
    data: {
      enrollmentId,
      kind: 'programme_offered',
      occurredAt: renewal.openedAt,
    },
  });
  // 006:T042 (§H 59 (3); ERD §15 rule 104): each cut time, on the ended enrollment.
  if (renewal.cutSlotIds.length > 0) {
    await tx.enrollmentEvent.createMany({
      data: renewal.cutSlotIds.map((slotId) => ({
        enrollmentId: renewal.source.enrollmentId,
        kind: 'times_cut_at_renewal' as const,
        slotId,
        occurredAt: renewal.openedAt,
      })),
    });
  }
  return enrollmentId;
}

/** 006:T047: what the administrator reads of an enrollment's month once it ended (`programmes.get`). */
export interface MonthTrace {
  /** When the month's renewal opened, paid since or not; null while none has. */
  readonly renewalOpenedAt: Date | null;
  /** When its weekly time was given back (`slot_released_at`). */
  readonly weeklyTimeReleasedAt: Date | null;
}

/**
 * 006:T047 (FR-754, FR-802): the two automatic steps after a month's end, as they are stored. The
 * renewal is the student's next enrollment on the package when it is one the opening wrote: offered
 * with no assessment at the instant it was purchased (`insertRenewal`); a booking again waits for the
 * teacher's offer, so it is none. By the primary key, then over `enrollments_student_user_id_idx`.
 */
export async function monthTraceOf(
  tx: Pick<Transaction, 'enrollment'>,
  enrollmentId: string,
): Promise<MonthTrace> {
  const month = await tx.enrollment.findUnique({
    where: { id: enrollmentId },
    select: {
      studentUserId: true,
      packageId: true,
      createdAt: true,
      snapshotTrack: true,
      slotReleasedAt: true,
    },
  });
  if (month === null) return { renewalOpenedAt: null, weeklyTimeReleasedAt: null };
  const next =
    month.snapshotTrack === 'recitation'
      ? await tx.enrollment.findFirst({
          where: {
            studentUserId: month.studentUserId,
            packageId: month.packageId,
            id: { not: enrollmentId },
            createdAt: { gt: month.createdAt },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            purchasedAt: true,
            programme: { select: { assessmentKind: true, offeredAt: true } },
          },
        })
      : null;
  const openedAt = next?.programme?.assessmentKind === 'none' ? next.programme.offeredAt : null;
  return {
    renewalOpenedAt:
      openedAt !== null && openedAt.getTime() === next?.purchasedAt?.getTime() ? openedAt : null,
    weeklyTimeReleasedAt: month.slotReleasedAt,
  };
}

/** An open renewal: its enrollment, student and the end of its window. */
export interface OpenRenewal {
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly payByAt: Date;
}

/** An open renewal's programme at `at`: `offered`, `none`, recitation, its window not passed. */
const openProgramme = (at: Date) =>
  ({ state: 'offered', assessmentKind: 'none', track: 'recitation', payByAt: { gt: at } }) as const;

/**
 * 006:T042 (the reviewer's ruling on Q-e2-8): a renewal on any of `slotIds`, by its `slot_id` or by a
 * current weekly time (`enrollment_slots`), so a renewal whose first time moved is found by each of
 * its times. Over `enrollments.slot_id`'s and `enrollment_slots.slot_id`'s indexes.
 */
const onAnyOf = (slotIds: readonly string[]) => ({
  OR: [
    { slotId: { in: [...slotIds] } },
    { weeklyTimes: { some: { slotId: { in: [...slotIds] }, replacedAt: null } } },
  ],
});

/** The open renewal holding the slot at `at` (addition 2), or null. */
export async function openRenewalOnSlot(
  tx: Pick<Transaction, 'enrollment'>,
  slotId: string,
  at: Date,
): Promise<OpenRenewal | null> {
  const row = await tx.enrollment.findFirst({
    where: {
      ...onAnyOf([slotId]),
      status: 'confirmed',
      deletedAt: null,
      programme: openProgramme(at),
    },
    orderBy: { id: 'asc' },
    select: { id: true, studentUserId: true, programme: { select: { payByAt: true } } },
  });
  const payByAt = row?.programme?.payByAt ?? null;
  return row === null || payByAt === null
    ? null
    : { enrollmentId: row.id, studentUserId: row.studentUserId, payByAt };
}

/**
 * B-FA lane r2 (2026-12-01): the open renewal of `source` at `at`, or null: an enrollment of the same
 * student, package and weekly time, confirmed, its programme open (`openProgramme` above). 006:T042
 * (Q-e2-8): «weekly time» is any time the renewal may have opened on (`renewalSlotIdsOf` and the
 * source's `slot_id`), matched against any of the renewal's current times (`onAnyOf`).
 */
export async function openRenewalOf(
  tx: Pick<Transaction, 'enrollment' | 'enrollmentSlot' | 'enrollmentTimeRequest'>,
  source: Pick<RenewalSource, 'enrollmentId' | 'studentUserId' | 'packageId' | 'slotId'>,
  at: Date,
): Promise<OpenRenewal | null> {
  const slotIds = [source.slotId, ...(await renewalSlotIdsOf(tx, source.enrollmentId))];
  const row = await tx.enrollment.findFirst({
    where: {
      id: { not: source.enrollmentId },
      studentUserId: source.studentUserId,
      packageId: source.packageId,
      ...onAnyOf(slotIds),
      status: 'confirmed',
      deletedAt: null,
      programme: openProgramme(at),
    },
    orderBy: { id: 'asc' },
    select: { id: true, studentUserId: true, programme: { select: { payByAt: true } } },
  });
  const payByAt = row?.programme?.payByAt ?? null;
  return row === null || payByAt === null
    ? null
    : { enrollmentId: row.id, studentUserId: row.studentUserId, payByAt };
}

/** B-FA lane r2: the enrollment's renewal switch written; the caller holds its programme's row. */
export async function writeRenewalSwitch(
  tx: Pick<Transaction, 'programme'>,
  enrollmentId: string,
  on: boolean,
): Promise<void> {
  await tx.programme.update({ where: { enrollmentId }, data: { renewalEnabled: on } });
}
