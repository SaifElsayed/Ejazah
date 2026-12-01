// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-754; the owner's Q-r1 (a), additions 1 and 2
// of 2026-12-01): booking's queries for a recitation renewal, each on the caller's transaction.
// Queries only; `renewals.service.ts` holds the rules.
//
// Bounded: an ended enrollment by its primary key; a package's ended programmes by the enrollments'
// `package_id` and the `completed` event of each (its own few); a slot's open renewal by the
// enrollments' `slot_id` (one confirmed enrollment at most holds a weekly time); a package's open
// renewals by `package_id`.
import { type Piasters, toPlainNumber } from '@ijazah/money';
import { dateColumnOf, type LocalDate } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { ProgrammeRates } from './programmes.repository.js';

type Client = Pick<Transaction, 'enrollment' | 'programme' | 'slotHold' | 'enrollmentEvent'>;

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
  readonly level: string | null;
  readonly readiness: string | null;
  readonly expectedLength: string | null;
  readonly track: 'recitation' | 'ijazah_track';
}

/** The ended enrollment and its programme; null for one that is no programme or is soft-deleted. */
export async function renewalSourceOf(
  tx: Pick<Transaction, 'programme'>,
  enrollmentId: string,
): Promise<RenewalSource | null> {
  const row = await tx.programme.findFirst({
    where: { enrollmentId, enrollment: { deletedAt: null } },
    select: {
      track: true,
      assessmentKind: true,
      level: true,
      readiness: true,
      expectedLength: true,
      enrollment: {
        select: {
          studentUserId: true,
          teacherUserId: true,
          packageId: true,
          slotId: true,
          snapshotSubjectId: true,
          snapshotSlotTimezone: true,
          snapshotSessionCount: true,
          snapshotDurationMinutes: true,
        },
      },
    },
  });
  if (row === null) return null;
  const { enrollment } = row;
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
    level: row.level,
    readiness: row.readiness,
    expectedLength: row.expectedLength,
    track: row.track,
  };
}

/** A package's recitation programme that ended (`completed`), and when. */
export interface EndedProgramme {
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly endedAt: Date;
}

/** The package's recitation programmes completed, by enrollment id. */
export async function endedProgrammesOf(
  tx: Pick<Transaction, 'enrollment'>,
  packageId: string,
): Promise<EndedProgramme[]> {
  const rows = await tx.enrollment.findMany({
    where: {
      packageId,
      status: 'completed',
      deletedAt: null,
      programme: { track: 'recitation' },
      events: { some: { kind: 'completed' } },
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      studentUserId: true,
      events: {
        where: { kind: 'completed' },
        orderBy: { occurredAt: 'desc' },
        take: 1,
        select: { occurredAt: true },
      },
    },
  });
  return rows.flatMap(({ id, studentUserId, events: [event] }) =>
    event === undefined ? [] : [{ enrollmentId: id, studentUserId, endedAt: event.occurredAt }],
  );
}

/**
 * Whether the student has another enrollment on the package than the ended one, written after `after`
 * (renewed or booked again).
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
      createdAt: { gt: after },
    },
    select: { id: true },
  });
  return later !== null;
}

/**
 * Whether the weekly slot is taken at `at` by anyone but `exceptEnrollmentId`: an enrollment awaiting
 * payment or confirmed, or an unexpired, unreleased hold. The caller holds the slot's row.
 */
export async function slotTakenExcept(
  tx: Pick<Transaction, 'enrollment' | 'slotHold'>,
  slotId: string,
  exceptEnrollmentId: string,
  at: Date,
): Promise<boolean> {
  const [enrollment, hold] = await Promise.all([
    tx.enrollment.findFirst({
      where: {
        slotId,
        id: { not: exceptEnrollmentId },
        status: { in: ['pending_payment', 'confirmed'] },
        deletedAt: null,
      },
      select: { id: true },
    }),
    tx.slotHold.findFirst({
      where: { slotId, releasedAt: null, expiresAt: { gt: at } },
      select: { id: true },
    }),
  ]);
  return enrollment !== null || hold !== null;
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
  /** The offer's N (the renewal has no session 1: `none`). */
  readonly sessionCount: number;
  readonly total_piasters: Piasters;
  readonly openedAt: Date;
  readonly payByAt: Date;
  readonly quotedFirstSessionLocalDate: LocalDate;
  readonly rates: ProgrammeRates;
}

/**
 * The renewal written (FR-754, Q-r1 (a)), its new enrollment's id: the enrollment `confirmed` at its opening with no order (the
 * weekly time held by it), its programme `offered` at once with `assessment_kind = 'none'`, the ended
 * programme's texts, `pay_by_at` and no month count (rule 92), and one `programme_offered` event.
 */
export async function insertRenewal(tx: Client, renewal: NewRenewal): Promise<string> {
  const { source } = renewal;
  const { id: enrollmentId } = await tx.enrollment.create({
    data: {
      studentUserId: source.studentUserId,
      teacherUserId: source.teacherUserId,
      packageId: source.packageId,
      slotId: source.slotId,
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
      level: source.level,
      readiness: source.readiness,
      expectedLength: source.expectedLength,
      offeredAt: renewal.openedAt,
      payByAt: renewal.payByAt,
      teacherSharePercent: renewal.rates.teacherSharePercent,
      assessmentTeacherPercent: renewal.rates.assessmentTeacherPercent,
      halfReleasePercent: null,
    },
  });
  await tx.enrollmentEvent.create({
    data: {
      enrollmentId,
      kind: 'programme_offered',
      occurredAt: renewal.openedAt,
    },
  });
  return enrollmentId;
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

/** The open renewal holding the slot at `at` (addition 2), or null. */
export async function openRenewalOnSlot(
  tx: Pick<Transaction, 'enrollment'>,
  slotId: string,
  at: Date,
): Promise<OpenRenewal | null> {
  const row = await tx.enrollment.findFirst({
    where: { slotId, status: 'confirmed', deletedAt: null, programme: openProgramme(at) },
    orderBy: { id: 'asc' },
    select: { id: true, studentUserId: true, programme: { select: { payByAt: true } } },
  });
  const payByAt = row?.programme?.payByAt ?? null;
  return row === null || payByAt === null
    ? null
    : { enrollmentId: row.id, studentUserId: row.studentUserId, payByAt };
}

/** The open renewals of the package at `at`, by enrollment id (addition 2's switch lock). */
export async function openRenewalsOfPackage(
  tx: Pick<Transaction, 'enrollment'>,
  packageId: string,
  at: Date,
): Promise<OpenRenewal[]> {
  const rows = await tx.enrollment.findMany({
    where: { packageId, status: 'confirmed', deletedAt: null, programme: openProgramme(at) },
    orderBy: { id: 'asc' },
    select: { id: true, studentUserId: true, programme: { select: { payByAt: true } } },
  });
  return rows.flatMap(({ id, studentUserId, programme }) =>
    programme?.payByAt == null
      ? []
      : [{ enrollmentId: id, studentUserId, payByAt: programme.payByAt }],
  );
}
