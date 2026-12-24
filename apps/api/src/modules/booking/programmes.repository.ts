// 006:T005 (FR-701, R-501, R-504, R-507; data-model.md «programmes»; U-1, N-12): booking's queries
// on `programmes`, each on the caller's transaction. Queries only; `programmes.service.ts` holds the
// rules. A soft-deleted enrollment is left out (`deleted_at` named, as the nested read needs it).
//
// Bounded: a student's active programmes are few (one per programme enrollment of theirs), read by
// the enrollments' `student_user_id` index and the programmes' primary key.
import {
  type EnrollmentStatus,
  type SessionLengthMinutes,
  sessionLengthMinutes,
} from '@ijazah/contracts';
import { type Piasters, piasters, toPlainNumber, usdCents } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { ProgrammeUsdPriceRow } from '../catalog/index.js';
import type { SuspendedPayWindow } from './programmes.rules.js';

type Client = Pick<Transaction, 'programme'>;

/** `programme_state` while a programme holds its weekly time (DEC-94, FR-701). */
export const ACTIVE_PROGRAMME_STATES = ['awaiting_offer', 'offered', 'active', 'paused'] as const;

/** An accepted next-month change of a programme: the time it brings, and the one a swap replaces. */
export interface AcceptedNextTime {
  readonly proposedSlotId: string;
  /** Null on an added time. */
  readonly replacedSlotId: string | null;
}

/** An active programme's weekly time: its enrollment, its slot and the zone its sessions are in. */
export interface ActiveProgrammeSlot {
  readonly enrollmentId: string;
  readonly slotId: string;
  /** `snapshot_slot_timezone`, the zone every session of the enrollment is resolved in. */
  readonly timezone: string;
  /** 006:T048: the enrollment's lesson, longer than a weekly time its offer stretched. */
  readonly lessonMinutes: number;
  readonly studentUserId: string;
  readonly packageId: string;
  /**
   * 006:T042 (the owner's word of 2026-12-15): its accepted next-month changes, an undone one left
   * out; `programmes.service.ts`' `programmeTimesOf` says from when and until when each time holds.
   */
  readonly acceptedNext: readonly AcceptedNextTime[];
}

/**
 * The active programmes of `studentUserIds`, `exceptEnrollmentId`'s left out, by enrollment id; none
 * for an empty list. 006:T047 (the owner's answer 10 of 2026-12-15): nor an ended month's whose
 * weekly time was given back (`slot_released_at`), its make-ups still to come: its student books
 * that time again as any other does; its make-ups are read as sessions. 006:T042: with each one's
 * accepted next-month changes, over `enrollment_time_requests_enrollment_id_idx`.
 */
export async function activeProgrammeSlotsOf(
  tx: Client,
  studentUserIds: readonly string[],
  exceptEnrollmentId?: string,
): Promise<ActiveProgrammeSlot[]> {
  if (studentUserIds.length === 0) return [];
  const rows = await tx.programme.findMany({
    where: {
      state: { in: [...ACTIVE_PROGRAMME_STATES] },
      enrollment: {
        studentUserId: { in: [...studentUserIds] },
        deletedAt: null,
        slotReleasedAt: null,
        ...(exceptEnrollmentId === undefined ? {} : { id: { not: exceptEnrollmentId } }),
      },
    },
    orderBy: { enrollmentId: 'asc' },
    select: {
      enrollmentId: true,
      enrollment: {
        select: {
          slotId: true,
          snapshotSlotTimezone: true,
          snapshotDurationMinutes: true,
          studentUserId: true,
          packageId: true,
          timeRequests: {
            // Finding 3 (a1) (ERD §15 rule 105): an undone change holds nothing.
            where: { kind: { in: ['next_add', 'next_swap'] }, state: 'accepted', undoneAt: null },
            orderBy: [{ closedAt: 'asc' }, { id: 'asc' }],
            select: {
              proposedSlotId: true,
              replacedEnrollmentSlot: { select: { slotId: true } },
            },
          },
        },
      },
    },
  });
  return rows.map(({ enrollmentId, enrollment }) => ({
    enrollmentId,
    slotId: enrollment.slotId,
    timezone: enrollment.snapshotSlotTimezone,
    lessonMinutes: enrollment.snapshotDurationMinutes,
    studentUserId: enrollment.studentUserId,
    packageId: enrollment.packageId,
    acceptedNext: enrollment.timeRequests.map(({ proposedSlotId, replacedEnrollmentSlot }) => ({
      proposedSlotId,
      replacedSlotId: replacedEnrollmentSlot?.slotId ?? null,
    })),
  }));
}

/**
 * 006:T048 (R4; SRS DEC-139; FR-799): of `slotIds`, each one's student where a confirmed enrollment
 * has it as a weekly time (a replaced one still held for its last sessions included), for the offer
 * form to say whose halaqa stands in the way; a time held by a booking not paid, a request or a
 * completed enrollment has no name, nor has a released month's (006:T047), which holds no time. The
 * slots are one teacher's few.
 */
export async function studentsOnTimes(
  tx: Pick<Transaction, 'enrollment' | 'enrollmentSlot'>,
  slotIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (slotIds.length === 0) return new Map();
  const times = await tx.enrollmentSlot.findMany({
    where: {
      slotId: { in: [...slotIds] },
      OR: [{ replacedAt: null }, { heldUntilAt: { not: null } }],
      enrollment: { status: 'confirmed', deletedAt: null, slotReleasedAt: null },
    },
    orderBy: { id: 'asc' },
    select: { slotId: true, enrollment: { select: { studentUserId: true } } },
  });
  // `enrollments.slot_id`: the one time of an enrollment with no `enrollment_slots` row.
  const firsts = await tx.enrollment.findMany({
    where: { slotId: { in: [...slotIds] }, status: 'confirmed', slotReleasedAt: null },
    orderBy: { id: 'asc' },
    select: { slotId: true, studentUserId: true },
  });
  return new Map([
    ...firsts.map(({ slotId, studentUserId }) => [slotId, studentUserId] as const),
    ...times.map(({ slotId, enrollment }) => [slotId, enrollment.studentUserId] as const),
  ]);
}

/**
 * 006:T024 (B-FA; SRS DEC-117; the owner's Q-4 (a) and Q-d1 of 2026-12-01): the rates a programme
 * keeps from its start, which every later order and release reads (ERD §15 rule 90). The half is
 * null on a recitation programme.
 */
/**
 * 006:T026 of specs/006-programme (B-FA; SRS DEC-115, DEC-117; FR-746, FR-748; the owner's W-1 (b) of
 * 2026-12-01): how the programme's assessment was taken (ERD `assessment_kind`), which payments
 * reads to price the rest (the fee 0 for `free` and `none`) beside the rates below.
 */
export type AssessmentKind = 'paid' | 'free' | 'none';

export interface ProgrammeRates {
  readonly teacherSharePercent: number;
  readonly assessmentTeacherPercent: number;
  readonly halfReleasePercent: number | null;
}

/**
 * Writes the programme of a just-confirmed assessment, `awaiting_offer` (R-504); nothing when it is
 * there already, so a second run of the confirm step writes no second row (R-API-14). The caller
 * holds the enrollment's lock. 006:T024: with the enrollment's track (ADR 0027, held equal to it by
 * the composite foreign key) and the rates the confirm step hands in. 006:T040 (owner-decisions
 * §H 52 (3), Q-d2 (a); ERD changelog row 98): with the student's preferences from the enrollment's
 * first hold that carries them (the lead hold of its checkout, rule 102; a later re-hold carries
 * none), each written only when stated. One read over `slot_holds_enrollment_id_idx`, bounded by
 * the enrollment's few holds.
 */
export async function insertAwaitingOffer(
  tx: Pick<Transaction, 'programme' | 'enrollment' | 'slotHold'>,
  enrollmentId: string,
  rates: ProgrammeRates,
  // 006:T028 (B-FA; SRS DEC-116, FR-761): `none` for a later package with no assessment; 006:T080
  // (SRS DEC-186): with the earlier programme whose fee it carries.
  assessment:
    { readonly kind: 'paid' } | { readonly kind: 'none'; readonly feeFrom?: string | null } = {
    kind: 'paid',
  },
): Promise<void> {
  const { snapshotTrack } = await tx.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
    select: { snapshotTrack: true },
  });
  // 006:T042 (§H 58): the preferred length alone; the count preference removed.
  const preferred = await tx.slotHold.findFirst({
    where: { enrollmentId, preferredDurationMinutes: { not: null } },
    orderBy: { id: 'asc' },
    select: { preferredDurationMinutes: true },
  });
  await tx.programme.createMany({
    data: [
      {
        enrollmentId,
        state: 'awaiting_offer',
        // The column's default is `paid`.
        ...(assessment.kind === 'none'
          ? { assessmentKind: assessment.kind, feeFromEnrollmentId: assessment.feeFrom ?? null }
          : {}),
        track: snapshotTrack,
        teacherSharePercent: rates.teacherSharePercent,
        assessmentTeacherPercent: rates.assessmentTeacherPercent,
        halfReleasePercent: rates.halfReleasePercent,
        ...(preferred?.preferredDurationMinutes == null
          ? {}
          : { preferredDurationMinutes: preferred.preferredDurationMinutes }),
      },
    ],
    skipDuplicates: true,
  });
}

/**
 * 006:T080 (SRS DEC-186; FR-748): the enrollment whose assessment's fee is taken off a programme's offer:
 * its own where the student paid it, else the earlier one's it carries, or null for none.
 */
export function feeEnrollmentOf(programme: {
  readonly enrollmentId: string;
  readonly assessmentKind: AssessmentKind;
  readonly feeFrom?: string | null | undefined;
}): string | null {
  return programme.assessmentKind === 'paid' ? programme.enrollmentId : (programme.feeFrom ?? null);
}

/** `programme_state`, or null for an enrollment that is no programme. */
export type ProgrammeState = 'awaiting_offer' | 'offered' | 'active' | 'paused' | 'closed';

/**
 * 006:T006 (R-502): the enrollment's programme's state, or null when it has none; the caller holds
 * the programme's lock (`lockForConfirmation`).
 */
export async function programmeStateOf(
  tx: Client,
  enrollmentId: string,
): Promise<ProgrammeState | null> {
  const row = await tx.programme.findUnique({ where: { enrollmentId }, select: { state: true } });
  return row?.state ?? null;
}

/**
 * 006:T007 (FR-705, R-506): the programme and its enrollment as the offer decides on them: the two
 * parties, the package and the weekly time, the enrollment's status and the programme's state.
 * Null for an enrollment that is no programme or is soft-deleted. The offer reads it once to find
 * the teacher, then again under the programme's and the enrollment's locks.
 */
export interface OfferEnrollment {
  readonly id: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly packageId: string;
  readonly slotId: string;
  readonly status: EnrollmentStatus;
  readonly state: ProgrammeState;
  /**
   * 006:T028 (B-FA; SRS DEC-116; FR-753, FR-761): the programme's track (a recitation offer has no
   * months, rule 92), how its assessment was taken, and the enrollment's confirmation, the booking
   * a programme with no assessment counts its offer's 24 hours from.
   */
  readonly track: 'recitation' | 'ijazah_track';
  readonly assessmentKind: AssessmentKind;
  /** 006:T080 (SRS DEC-186): the earlier enrollment whose assessment's fee it carries, or none. */
  readonly feeFrom?: string | null;
  readonly bookedAt: Date | null;
  /** 006:T060: the programme's rates, which the teacher's expected share is at. */
  readonly rates?: ProgrammeRates;
  /** 006:T068 (SRS DEC-157): the package's dollars at the booking; null on an older enrollment. */
  readonly bookedPrices?: ProgrammeUsdPriceRow | null;
}

/** 006:T068 (ERD §15 rule 123): an enrollment's booked dollars, all three or none. */
function bookedPricesOf(row: {
  readonly bookedPrice30UsdCents: bigint | null;
  readonly bookedPrice45UsdCents: bigint | null;
  readonly bookedPrice60UsdCents: bigint | null;
}): ProgrammeUsdPriceRow | null {
  const {
    bookedPrice30UsdCents: m30,
    bookedPrice45UsdCents: m45,
    bookedPrice60UsdCents: m60,
  } = row;
  if (m30 === null || m45 === null || m60 === null) return null;
  return {
    m30_usd_cents: usdCents(Number(m30)),
    m45_usd_cents: usdCents(Number(m45)),
    m60_usd_cents: usdCents(Number(m60)),
  };
}

/**
 * 006:T060 (FR-808): the pricing country of the hold an enrollment was booked on, its first one; null
 * on one placed with none.
 */
export async function heldCountryOf(
  tx: Pick<Transaction, 'slotHold'>,
  enrollmentId: string,
): Promise<string | null> {
  const hold = await tx.slotHold.findFirst({
    where: { enrollmentId },
    orderBy: { id: 'asc' },
    select: { countryCode: true },
  });
  return hold?.countryCode ?? null;
}

/** 006:T060: the offer's total written again, where a renewal was priced for another country. */
export async function writeOfferTotal(
  tx: Pick<Transaction, 'enrollment'>,
  enrollmentId: string,
  total_piasters: Piasters,
): Promise<void> {
  await tx.enrollment.updateMany({
    where: { id: enrollmentId },
    data: { snapshotPricePiasters: BigInt(toPlainNumber(total_piasters)) },
  });
}

export async function offerEnrollmentOf(
  tx: Client,
  enrollmentId: string,
): Promise<OfferEnrollment | null> {
  const row = await tx.programme.findFirst({
    where: { enrollmentId, enrollment: { deletedAt: null } },
    select: {
      state: true,
      // 006:T028: the track, the assessment's kind and the booking.
      track: true,
      assessmentKind: true,
      feeFromEnrollmentId: true,
      teacherSharePercent: true,
      assessmentTeacherPercent: true,
      halfReleasePercent: true,
      enrollment: {
        select: {
          id: true,
          studentUserId: true,
          teacherUserId: true,
          packageId: true,
          slotId: true,
          status: true,
          confirmedAt: true,
          // 006:T068: the dollars of the booking.
          bookedPrice30UsdCents: true,
          bookedPrice45UsdCents: true,
          bookedPrice60UsdCents: true,
        },
      },
    },
  });
  if (row === null) return null;
  const { id, studentUserId, teacherUserId, packageId, slotId, status } = row.enrollment;
  return {
    ...{ id, studentUserId, teacherUserId, packageId, slotId, status },
    state: row.state,
    track: row.track,
    assessmentKind: row.assessmentKind,
    feeFrom: row.feeFromEnrollmentId,
    bookedAt: row.enrollment.confirmedAt,
    rates: ratesOf(row),
    bookedPrices: bookedPricesOf(row.enrollment),
  };
}

/** The offer as it is frozen (R-506): the teacher's words, the programme's times, the snapshot. */
export interface FrozenOffer {
  /** 006:T046 (SRS DEC-128; FR-794): the teacher's «ملاحظات التقييم». */
  readonly assessmentNotes: string;
  readonly offeredAt: Date;
  /** The offer + `programme_pay_rest_hours` (R-505; data-model.md: set at the offer). */
  readonly payByAt: Date;
  /** ⌈N ÷ 4⌉; 006:T028 (rule 92): null on a recitation programme, paid in full only. */
  readonly monthCount: number | null;
  /** The enrollment's snapshot: the offer's count + the assessment, its length, its total. */
  readonly snapshot: {
    readonly sessionCount: number;
    readonly durationMinutes: number;
    readonly price_piasters: Piasters;
  };
}

/**
 * 006:T007 (R-506): the offer and the enrollment's snapshot, on the offer's transaction: the
 * programme `offered` with the offer's words and times, only from `awaiting_offer`, then the
 * enrollment's count, length and total. Whether the programme moved; nothing is written when it did
 * not. The caller holds the teacher's account, the programme and the enrollment, in that order.
 */
export async function writeOffer(
  tx: Pick<Transaction, 'programme' | 'enrollment'>,
  enrollmentId: string,
  offer: FrozenOffer,
): Promise<boolean> {
  const { count } = await tx.programme.updateMany({
    where: { enrollmentId, state: 'awaiting_offer' },
    data: {
      state: 'offered',
      assessmentNotes: offer.assessmentNotes,
      offeredAt: offer.offeredAt,
      payByAt: offer.payByAt,
      monthCount: offer.monthCount,
    },
  });
  if (count !== 1) return false;
  await tx.enrollment.updateMany({
    where: { id: enrollmentId },
    data: {
      snapshotSessionCount: offer.snapshot.sessionCount,
      snapshotDurationMinutes: offer.snapshot.durationMinutes,
      snapshotPricePiasters: BigInt(toPlainNumber(offer.snapshot.price_piasters)),
    },
  });
  return true;
}

// ---------------------------------------------------------------------------------------------
// 006:T049 (R4; SRS DEC-140; FR-796 as amended, FR-801; ERD §5 `assessment_notes`,
// `assessment_note_edits`): the notes a pair keeps on a track, one row by its unique key, and each
// change of them. The two tables have no soft delete. The teacher's writers hold both accounts, then
// the row; an administrator's hide and its undo (the owner's «أ» of 2026-12-15) hold the row alone.

/** Whose notes, and of which track. */
export interface NotesPair {
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly track: 'recitation' | 'ijazah_track';
}

/** The pair's notes as they stand: the row, its text, its last edit and the administration's hide. */
export interface PairNotes {
  readonly id: string;
  readonly text: string;
  readonly editedAt: Date;
  /** Since when the student does not read the text, and the administrator's reason; null while shown. */
  readonly hidden: { readonly at: Date; readonly reason: string } | null;
}

/** One change of the notes: the text before, null on the first, whether it stood hidden, and after. */
export interface NotesEdit {
  readonly notesId: string;
  readonly oldText: string | null;
  readonly oldHiddenAt: Date | null;
  readonly newText: string;
  readonly editedAt: Date;
}

/** The pair's notes on its track; null before the first offer. Never the other track's. */
export async function pairNotesOf(
  tx: Pick<Transaction, 'assessmentNote'>,
  { studentUserId, teacherUserId, track }: NotesPair,
): Promise<PairNotes | null> {
  const row = await tx.assessmentNote.findUnique({
    where: { studentUserId_teacherUserId_track: { studentUserId, teacherUserId, track } },
    select: {
      id: true,
      notes: true,
      editedAt: true,
      hiddenAt: true,
      hideReason: true,
      erasedAt: true,
    },
  });
  // 005:T045: erased with the student's account, they are read nowhere again.
  if (row === null || row.erasedAt !== null) return null;
  const { id, notes, editedAt, hiddenAt, hideReason } = row;
  // Rule 111: set together.
  const hidden =
    hiddenAt === null || hideReason === null ? null : { at: hiddenAt, reason: hideReason };
  return { id, text: notes, editedAt, hidden };
}

/**
 * 005:T043: the pair's newest bought enrollment on the track, whose chat is the one they write in
 * now; null for none. One waiting for its first payment is not bought yet.
 */
export async function newestEnrollmentOf(
  tx: Pick<Transaction, 'enrollment'>,
  { studentUserId, teacherUserId, track }: NotesPair,
): Promise<string | null> {
  const row = await tx.enrollment.findFirst({
    where: { studentUserId, teacherUserId, snapshotTrack: track, confirmedAt: { not: null } },
    orderBy: [{ confirmedAt: 'desc' }, { id: 'desc' }],
    select: { id: true },
  });
  return row?.id ?? null;
}

/** The pair's first notes on the track; the row's id. */
export async function insertPairNotes(
  tx: Pick<Transaction, 'assessmentNote'>,
  { studentUserId, teacherUserId, track }: NotesPair,
  text: string,
  editedAt: Date,
): Promise<string> {
  const { id } = await tx.assessmentNote.create({
    data: { studentUserId, teacherUserId, track, notes: text, editedAt },
    select: { id: true },
  });
  return id;
}

/** Another text and its edit, the hide of the one before cleared, under the row's lock. */
export async function updatePairNotes(
  tx: Pick<Transaction, 'assessmentNote'>,
  notesId: string,
  text: string,
  editedAt: Date,
): Promise<void> {
  await tx.assessmentNote.update({
    where: { id: notesId },
    data: { notes: text, editedAt, hiddenAt: null, hiddenByAdminId: null, hideReason: null },
    select: { id: true },
  });
}

/** An administrator's hide of the text as it stands, under the row's lock. */
export async function hidePairNotes(
  tx: Pick<Transaction, 'assessmentNote'>,
  notesId: string,
  { at, adminId, reason }: { readonly at: Date; readonly adminId: string; readonly reason: string },
): Promise<void> {
  await tx.assessmentNote.update({
    where: { id: notesId },
    data: { hiddenAt: at, hiddenByAdminId: adminId, hideReason: reason },
    select: { id: true },
  });
}

/** Its undo, under the row's lock. */
export async function showPairNotes(
  tx: Pick<Transaction, 'assessmentNote'>,
  notesId: string,
): Promise<void> {
  await tx.assessmentNote.update({
    where: { id: notesId },
    data: { hiddenAt: null, hiddenByAdminId: null, hideReason: null },
    select: { id: true },
  });
}

/**
 * Whether `text`, one the pair's notes no longer hold, was hidden when it last stood: an offer sent
 * with it keeps its copy, which the student must not read. False for a text they never held.
 */
export async function lastStoodHidden(
  tx: Pick<Transaction, 'assessmentNoteEdit'>,
  notesId: string,
  text: string,
): Promise<boolean> {
  const row = await tx.assessmentNoteEdit.findFirst({
    where: { assessmentNoteId: notesId, oldNotes: text },
    orderBy: [{ editedAt: 'desc' }, { id: 'desc' }],
    select: { oldHiddenAt: true },
  });
  return row !== null && row.oldHiddenAt !== null;
}

/** The change recorded, once. */
export async function recordNotesEdit(
  tx: Pick<Transaction, 'assessmentNoteEdit'>,
  { notesId, oldText, oldHiddenAt, newText, editedAt }: NotesEdit,
): Promise<void> {
  await tx.assessmentNoteEdit.create({
    data: {
      assessmentNoteId: notesId,
      oldNotes: oldText,
      oldHiddenAt,
      newNotes: newText,
      editedAt,
    },
    select: { id: true },
  });
}

/** The notes' changes, the newest first, for the administrator's page. */
export async function notesEditsOf(
  tx: Pick<Transaction, 'assessmentNoteEdit'>,
  notesId: string,
): Promise<readonly Omit<NotesEdit, 'notesId'>[]> {
  const rows = await tx.assessmentNoteEdit.findMany({
    where: { assessmentNoteId: notesId },
    orderBy: [{ editedAt: 'desc' }, { id: 'desc' }],
    select: { oldNotes: true, oldHiddenAt: true, newNotes: true, editedAt: true },
  });
  return rows.map(({ oldNotes, oldHiddenAt, newNotes, editedAt }) => ({
    oldText: oldNotes,
    oldHiddenAt,
    newText: newNotes,
    editedAt,
  }));
}

// ---------------------------------------------------------------------------------------------
// 006:T009 (FR-710, R-507, R-509): what `programme.pay` and the confirm step read of the programme.

/**
 * The programme and its enrollment as `programme.pay` decides on them: the two parties, the
 * enrollment's status, the programme's state and `pay_by_at`, and the frozen offer (its sessions,
 * the snapshot's count less the assessment, and its total). Null for an enrollment that is no
 * programme or is soft-deleted. Read once with no lock to find the parties, then again under the
 * locks.
 */
export interface PayEnrollment {
  readonly id: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly status: EnrollmentStatus;
  readonly state: ProgrammeState;
  readonly payByAt: Date | null;
  /** The offer's count N: the snapshot's N + 1 less the assessment, session 1 (R-501). */
  readonly offerSessionCount: number;
  /** 006:T040 (owner-decisions §H 52 (1); SRS DEC-122): the enrollment's current weekly times. */
  readonly weeklyTimes: number;
  /** The offer's total, N × the session price, frozen on the snapshot (R-506). */
  readonly total_piasters: Piasters;
  readonly track: 'recitation' | 'ijazah_track';
  /** 006:T026 (W-1 (b)): how its assessment was taken, and the rates it keeps (FR-746). */
  readonly assessmentKind: AssessmentKind;
  /** 006:T080 (SRS DEC-186): the earlier enrollment whose assessment's fee it carries, or none. */
  readonly feeFrom?: string | null;
  readonly rates: ProgrammeRates;
  /**
   * 006:T056 (FR-805, FR-806): whether it is a renewal, its payment priced in the student's country
   * of then: offered with no assessment at the instant it was purchased (`insertRenewal`). A package
   * booked again is offered later, by its teacher.
   */
  readonly isRenewal?: boolean;
}

/**
 * 006:T040 (§H 52 (1); ADR 0028 D1): N, the current `enrollment_slots` rows; one for an enrollment
 * with none, its `slot_id` alone, as the confirm job and `#scheduleOf` read it.
 */
function weeklyTimesOf(currentRows: number): number {
  return Math.max(1, currentRows);
}

export async function payEnrollmentOf(
  tx: Client,
  enrollmentId: string,
): Promise<PayEnrollment | null> {
  const row = await tx.programme.findFirst({
    where: { enrollmentId, enrollment: { deletedAt: null } },
    select: {
      state: true,
      payByAt: true,
      offeredAt: true,
      // 006:T026 (W-1 (b)): the assessment's kind and the programme's rates, for payments.
      assessmentKind: true,
      feeFromEnrollmentId: true,
      teacherSharePercent: true,
      assessmentTeacherPercent: true,
      halfReleasePercent: true,
      enrollment: {
        select: {
          id: true,
          studentUserId: true,
          teacherUserId: true,
          status: true,
          snapshotSessionCount: true,
          snapshotPricePiasters: true,
          snapshotTrack: true,
          purchasedAt: true,
          // 006:T040 (owner-decisions §H 52 (1)): the current weekly times, a month 4 sessions of each.
          _count: { select: { weeklyTimes: { where: { replacedAt: null } } } },
        },
      },
    },
  });
  if (row === null) return null;
  const { enrollment } = row;
  return {
    id: enrollment.id,
    studentUserId: enrollment.studentUserId,
    teacherUserId: enrollment.teacherUserId,
    status: enrollment.status,
    state: row.state,
    payByAt: row.payByAt,
    offerSessionCount: offerSessionCountOf(enrollment.snapshotSessionCount, row.assessmentKind),
    weeklyTimes: weeklyTimesOf(enrollment._count.weeklyTimes),
    total_piasters: piasters(Number(enrollment.snapshotPricePiasters)),
    track: enrollment.snapshotTrack,
    assessmentKind: row.assessmentKind,
    feeFrom: row.feeFromEnrollmentId,
    rates: ratesOf(row),
    isRenewal: isRenewalOf(row.assessmentKind, row.offeredAt, enrollment.purchasedAt),
  };
}

/** A renewal is offered with no assessment at the instant it is opened (`insertRenewal`). */
function isRenewalOf(
  kind: AssessmentKind,
  offeredAt: Date | null,
  purchasedAt: Date | null,
): boolean {
  return kind === 'none' && offeredAt !== null && offeredAt.getTime() === purchasedAt?.getTime();
}

/**
 * The programme's state, read under its lock by the confirm step (R-507). 006:T035 (FR-765): its
 * `pay_by_at` is no longer read here; the first month starts by the lead, not after the window.
 */
export interface ProgrammeTerms {
  readonly state: ProgrammeState;
  /** 006:T028 (FR-761): a programme with no assessment has no session 1 (`offerSessionCountOf`). */
  readonly assessmentKind: AssessmentKind;
}

export async function programmeTermsOf(
  tx: Client,
  enrollmentId: string,
): Promise<ProgrammeTerms | null> {
  return tx.programme.findUnique({
    where: { enrollmentId },
    select: { state: true, assessmentKind: true },
  });
}

/** 006:T009 (Q-C1 (a)): a programme's payment as the confirm step records it. */
export interface ProgrammePayment {
  readonly plan: 'in_full' | 'monthly';
  /** The highest month paid: `month_count` in full, else the month (data-model.md). */
  readonly monthsPaid: number;
}

/**
 * 006:T009 (the owner's Q-C1 (a), 2026-11-23): the programme's payment, on the confirm step's
 * transaction holding the programme's lock: from `offered`, `active` with its plan; 006:T016 (FR-722,
 * B-P3's conflict check): from `paused`, `active` with `paused_at` cleared (rule 77: one update, so
 * the two move together), every paid month landing here, an automatic one after a pause included;
 * then the months paid. Whether the programme was resumed from `paused`.
 */
export async function writeProgrammePaid(
  tx: Client,
  enrollmentId: string,
  payment: ProgrammePayment,
): Promise<boolean> {
  await tx.programme.updateMany({
    where: { enrollmentId, state: 'offered' },
    data: { state: 'active', paymentPlan: payment.plan },
  });
  const { count: resumed } = await tx.programme.updateMany({
    where: { enrollmentId, state: 'paused' },
    data: { state: 'active', pausedAt: null },
  });
  // 006:T028 (B-FA; SRS DEC-116; ERD §15 rule 92): a recitation programme has no month count, so it
  // records no months (`months_paid` stays 0, at most COALESCE(`month_count`, 0)); its payment in
  // full is its state and plan.
  await tx.programme.updateMany({
    where: { enrollmentId, track: 'ijazah_track' },
    data: { monthsPaid: payment.monthsPaid },
  });
  return resumed === 1;
}

/**
 * 006:T016 (FR-724, FR-BOOK-18): the enrollment's open `stop` request withdrawn by one conditional
 * update, as a paid month withdraws it; its id, or null when none was open. The caller holds the
 * programme's lock, which every writer of a stop request takes first (kernel.md, 006:T008's row).
 */
export async function withdrawOpenStop(
  tx: Pick<Transaction, 'programmeRequest'>,
  enrollmentId: string,
): Promise<string | null> {
  const open = await tx.programmeRequest.findFirst({
    where: { enrollmentId, kind: 'stop', status: 'open' },
    select: { id: true },
  });
  if (open === null) return null;
  const { count } = await tx.programmeRequest.updateMany({
    where: { id: open.id, status: 'open' },
    data: { status: 'withdrawn' },
  });
  return count === 1 ? open.id : null;
}

// ---------------------------------------------------------------------------------------------
// 006:T008 (FR-706, FR-706a, FR-706b, FR-709; R-505, R-510, R-513; Q-2 (a), Q-3 (a) amended): the
// windows' reads and writes and the close hook's, each on the caller's transaction, which holds the
// programme's row lock.

/** A programme as its windows, its cancellation and its decisions read it under its row lock. */
export interface ProgrammeFacts {
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly status: EnrollmentStatus;
  readonly state: ProgrammeState;
  readonly offerDueAt: Date | null;
  /** 006:T079: after it no offer is accepted (null while its time is open), and the two pushes. */
  readonly offerClosesAt: Date | null;
  readonly offerAskedAt: Date | null;
  readonly offerRemindedAt: Date | null;
  readonly payByAt: Date | null;
  /** 006:T028 (FR-761): how the assessment was taken, and the booking a `none` one counts from. */
  readonly assessmentKind: AssessmentKind;
  readonly bookedAt: Date | null;
}

/** The enrollment's programme, or null for an enrollment that is no programme or is soft-deleted. */
export async function programmeFactsOf(
  tx: Client,
  enrollmentId: string,
): Promise<ProgrammeFacts | null> {
  const row = await tx.programme.findFirst({
    where: { enrollmentId, enrollment: { deletedAt: null } },
    select: {
      state: true,
      offerDueAt: true,
      offerClosesAt: true,
      offerAskedAt: true,
      offerRemindedAt: true,
      payByAt: true,
      // 006:T028 (FR-761).
      assessmentKind: true,
      enrollment: {
        select: { studentUserId: true, teacherUserId: true, status: true, confirmedAt: true },
      },
    },
  });
  return row === null
    ? null
    : {
        enrollmentId,
        studentUserId: row.enrollment.studentUserId,
        teacherUserId: row.enrollment.teacherUserId,
        status: row.enrollment.status,
        state: row.state,
        offerDueAt: row.offerDueAt,
        offerClosesAt: row.offerClosesAt,
        offerAskedAt: row.offerAskedAt,
        offerRemindedAt: row.offerRemindedAt,
        payByAt: row.payByAt,
        assessmentKind: row.assessmentKind,
        bookedAt: row.enrollment.confirmedAt,
      };
}

/** 006:T079: whether the administration closed the enrollment's request because no offer came. */
export async function closedForNoOffer(
  tx: Pick<Transaction, 'enrollment'>,
  enrollmentId: string,
): Promise<boolean> {
  const row = await tx.enrollment.findFirst({
    where: { id: enrollmentId, status: 'cancelled', cancellationReason: 'assessment_refused' },
    select: { id: true },
  });
  return row !== null;
}

/**
 * The derived offer's deadline written while the programme awaits its offer (Q-3 (a) amended: the
 * column holds the last derived value); nothing once it has moved on. 006:T079: with the instant after
 * which no offer is accepted, null while its time is open.
 */
export async function writeOfferDue(
  tx: Client,
  enrollmentId: string,
  offerDueAt: Date | null,
  offerClosesAt: Date | null,
): Promise<void> {
  await tx.programme.updateMany({
    where: { enrollmentId, state: 'awaiting_offer' },
    data: { offerDueAt, offerClosesAt },
  });
}

/**
 * 006:T079 (SRS DEC-183): the push recorded to the teacher at `at`. A reminder stands for the ask too,
 * so an offer already late when first seen is asked for once.
 */
export async function markOfferPush(
  tx: Client,
  enrollmentId: string,
  push: 'ask' | 'remind',
  at: Date,
): Promise<void> {
  await tx.programme.update({
    where: { enrollmentId },
    data: { offerAskedAt: at, ...(push === 'remind' ? { offerRemindedAt: at } : {}) },
  });
}

/**
 * 006:T040 (SRS DEC-121; FR-771; ADR 0028 D1): the weekly times the offer removes, freed at once:
 * each current row of `slotIds` gets `replaced_at` = `at` and keeps `held_until_at` NULL, so no
 * reader holds it any longer (`enrollmentTimes`, slot occupancy). One statement over
 * `enrollment_slots_enrollment_id_idx`; the caller holds the enrollment's lock. How many rows moved.
 */
export async function removeOfferedTimes(
  tx: Pick<Transaction, 'enrollmentSlot'>,
  enrollmentId: string,
  slotIds: readonly string[],
  at: Date,
): Promise<number> {
  const { count } = await tx.enrollmentSlot.updateMany({
    where: { enrollmentId, slotId: { in: [...slotIds] }, replacedAt: null },
    data: { replacedAt: at, heldUntilAt: null },
  });
  return count;
}

/**
 * 006:T040 (owner-decisions §H 52 (2), Q-d1 (a), 2026-12-03; ADR 0028 D1's note): the booking's
 * first time moved to the first time the offer keeps, when the offer removed or swapped it, so the old
 * slot is freed at once (slot occupancy reads `enrollments.slot_id` beside `enrollment_slots`). One
 * conditional statement on the primary key: it moves only while the column still names `fromSlotId`.
 * The caller holds the enrollment's lock; the new first time is already the enrollment's own, so no
 * slot is locked. Whether the row moved.
 */
export async function moveFirstTime(
  tx: Pick<Transaction, 'enrollment'>,
  enrollmentId: string,
  fromSlotId: string,
  toSlotId: string,
): Promise<boolean> {
  const { count } = await tx.enrollment.updateMany({
    where: { id: enrollmentId, slotId: fromSlotId },
    data: { slotId: toSlotId },
  });
  return count === 1;
}

/** 006:T040 (§H 45): one time the offer swaps, the new slot's stored day beside it. */
export interface OfferSwap {
  readonly fromSlotId: string;
  readonly toSlotId: string;
  /** The new slot's stored day, 0 = Sunday, in the teacher's zone (rule 95). */
  readonly dayOfWeek: number;
}

/**
 * 006:T040 (owner-decisions §H 45, 2026-12-03; ADR 0028 D1): the times the offer swaps. Each old
 * current row gets `replaced_at` = `at` with no hold, freed at once as a removal is; then each new
 * time is written current at the old one's position, `created_at` = `at` (the offer's instant, by
 * which the offer's read pairs it with the old), so it is held from the offer on. The old rows move
 * first, so the one-per-day index (rule 95) reads the kept days only. The caller holds the
 * enrollment's lock and the new slots' locks. How many old rows moved.
 */
export async function swapOfferedTimes(
  tx: Pick<Transaction, 'enrollmentSlot'>,
  enrollmentId: string,
  swaps: readonly OfferSwap[],
  at: Date,
): Promise<number> {
  const fromSlotIds = swaps.map(({ fromSlotId }) => fromSlotId);
  const rows = await tx.enrollmentSlot.findMany({
    where: { enrollmentId, slotId: { in: fromSlotIds }, replacedAt: null },
    select: { slotId: true, position: true },
  });
  const { count } = await tx.enrollmentSlot.updateMany({
    where: { enrollmentId, slotId: { in: fromSlotIds }, replacedAt: null },
    data: { replacedAt: at, heldUntilAt: null },
  });
  const positionOf = new Map(rows.map(({ slotId, position }) => [slotId, position]));
  const data = swaps.flatMap(({ fromSlotId, toSlotId, dayOfWeek }) => {
    const position = positionOf.get(fromSlotId);
    return position === undefined
      ? []
      : [{ enrollmentId, slotId: toSlotId, dayOfWeek, position, createdAt: at }];
  });
  await tx.enrollmentSlot.createMany({ data });
  return count;
}

/**
 * 006:T040 (§H 45): the offer's swaps as the student reads them, by slot: each row the offer left
 * (`replaced_at` = the offer's instant) paired with the row written at the same instant at its
 * position. A removal (no row written) is not a swap. The enrollment's few rows, over
 * `enrollment_slots_enrollment_id_idx`.
 */
export async function offerSwapsOf(
  tx: Pick<Transaction, 'enrollmentSlot'>,
  enrollmentId: string,
  offeredAt: Date,
): Promise<readonly { readonly fromSlotId: string; readonly toSlotId: string }[]> {
  const rows = await tx.enrollmentSlot.findMany({
    where: { enrollmentId, OR: [{ replacedAt: offeredAt }, { createdAt: offeredAt }] },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { slotId: true, position: true, replacedAt: true, createdAt: true },
  });
  const left = rows.filter(({ replacedAt }) => replacedAt?.getTime() === offeredAt.getTime());
  return left.flatMap(({ slotId, position }) => {
    const written = rows.find(
      (row) => row.position === position && row.createdAt.getTime() === offeredAt.getTime(),
    );
    return written === undefined ? [] : [{ fromSlotId: slotId, toSlotId: written.slotId }];
  });
}

/** 006:T040: the student's preference as the offer's terms carry it, null when not stated. */
export interface ProgrammePreferences {
  readonly durationMinutes: SessionLengthMinutes | null;
}

/**
 * 006:T040 (SRS DEC-121; FR-771; ERD §15 rule 100): the length the student preferred at the booking,
 * information only for the teacher's offer; null when not stated (and on every programme written
 * before T036). The column's check holds it to 30, 45 or 60. 006:T042 (§H 58): no count.
 */
export async function programmePreferencesOf(
  tx: Client,
  enrollmentId: string,
): Promise<ProgrammePreferences> {
  const row = await tx.programme.findUnique({
    where: { enrollmentId },
    select: { preferredDurationMinutes: true },
  });
  const minutes = sessionLengthMinutes.safeParse(row?.preferredDurationMinutes);
  return { durationMinutes: minutes.success ? minutes.data : null };
}

/**
 * 006:T081 (SRS DEC-198): what a suspension's close reads of the time to pay; null unless the
 * programme is `offered`. The caller holds its row.
 */
export async function suspendedPayWindowOf(
  tx: Pick<Transaction, 'programme' | 'programmeRequest'>,
  enrollmentId: string,
): Promise<SuspendedPayWindow | null> {
  const row = await tx.programme.findUnique({
    where: { enrollmentId },
    select: { state: true, offeredAt: true, payByAt: true },
  });
  if (row?.state !== 'offered' || row.offeredAt === null || row.payByAt === null) return null;
  const extended = await tx.programmeRequest.findFirst({
    where: { enrollmentId, kind: 'pay_blocked', status: 'extended' },
    orderBy: { id: 'desc' },
    select: { decidedAt: true },
  });
  return {
    payByAt: row.payByAt,
    offeredAt: row.offeredAt,
    extendedAt: extended?.decidedAt ?? null,
  };
}

/**
 * `pay_by_at` moved, only while `offered`: an administrator's extension of a `pay_blocked` item, or
 * (006:T081) a suspension's close.
 */
export async function writePayBy(
  tx: Client,
  enrollmentId: string,
  payByAt: Date,
): Promise<boolean> {
  const { count } = await tx.programme.updateMany({
    where: { enrollmentId, state: 'offered' },
    data: { payByAt },
  });
  return count === 1;
}

/**
 * The close hook's write (R-510): those of `enrollmentIds` whose programme is not yet closed, set
 * `closed` at `closedAt` (`paused_at` cleared with it, rule 77), in one conditional update; the ids
 * closed, in id order. An enrollment that is no programme has no row and is not among them.
 */
export async function closeProgrammeRows(
  tx: Client,
  enrollmentIds: readonly string[],
  closedAt: Date,
): Promise<string[]> {
  if (enrollmentIds.length === 0) return [];
  const open = await tx.programme.findMany({
    where: { enrollmentId: { in: [...enrollmentIds] }, state: { not: 'closed' } },
    orderBy: { enrollmentId: 'asc' },
    select: { enrollmentId: true },
  });
  const ids = open.map(({ enrollmentId }) => enrollmentId);
  if (ids.length === 0) return [];
  await tx.programme.updateMany({
    where: { enrollmentId: { in: ids }, state: { not: 'closed' } },
    data: { state: 'closed', closedAt, pausedAt: null },
  });
  return ids;
}

// ---------------------------------------------------------------------------------------------
// 006:T015 (FR-714, FR-717, FR-721; R-507, R-508; Q-1 (a), Q-3 (a)): the sweep's reads and writes,
// each on the caller's transaction. The steps' writes are made holding the programme's row lock;
// the page and the survey read with none.

/** The `advance-programmes` sweep's page row: a programme the sweep may act on, and its state. */
export interface SweptProgramme {
  readonly enrollmentId: string;
  readonly state: ProgrammeState;
}

/**
 * The sweep's page (R-508), by enrollment id after `after`, at most `take`: of the confirmed,
 * undeleted enrollments' programmes, every one `awaiting_offer` (its deadline derived on every
 * read), every one `offered` past `pay_by_at`, and every monthly one `active` or `paused` with a
 * month still to pay whose due point is unset or reached at `now` (the database's). Over the
 * primary key's order and `programmes_state_next_due_at_idx`; bounded by `take`.
 */
export async function programmesToSweep(
  tx: Client,
  now: Date,
  after: string | undefined,
  take: number,
): Promise<SweptProgramme[]> {
  return tx.programme.findMany({
    where: {
      ...(after === undefined ? {} : { enrollmentId: { gt: after } }),
      enrollment: { status: 'confirmed', deletedAt: null },
      OR: [
        { state: 'awaiting_offer' },
        { state: 'offered', payByAt: { lte: now } },
        {
          state: { in: ['active', 'paused'] },
          paymentPlan: 'monthly',
          monthsPaid: { lt: tx.programme.fields.monthCount },
          OR: [{ nextDueAt: null }, { nextDueAt: { lte: now } }],
        },
      ],
    },
    orderBy: { enrollmentId: 'asc' },
    take,
    select: { enrollmentId: true, state: true },
  });
}

/** A paid programme as the sweep's month steps read it (R-508 steps 2 to 4). */
export interface ProgrammeMonthRow {
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  /** 006:T028 (B-FA; SRS DEC-116; ADR 0027): the programme's track, the enrollment's. */
  readonly track: 'recitation' | 'ijazah_track';
  readonly status: EnrollmentStatus;
  readonly state: ProgrammeState;
  readonly plan: 'in_full' | 'monthly' | null;
  readonly monthsPaid: number;
  readonly monthCount: number | null;
  /** The column: the last derived due point (Q-3 (a)). */
  readonly nextDueAt: Date | null;
  readonly firstFailureAt: Date | null;
  readonly retriesDone: number;
  readonly slotId: string;
  /** `snapshot_slot_timezone`, the zone the weekly time is resolved in. */
  readonly timezone: string;
  /** The offer's count N, the assessment left out (R-501). */
  readonly offerSessionCount: number;
  /** 006:T040 (owner-decisions §H 52 (1); SRS DEC-122): the enrollment's current weekly times. */
  readonly weeklyTimes: number;
  /** The offer's frozen total (R-506). */
  readonly offerTotal_piasters: Piasters;
  /** 006:T026 (W-1 (b)): how its assessment was taken, and the rates it keeps (FR-746). */
  readonly assessmentKind: AssessmentKind;
  /** 006:T080 (SRS DEC-186): the earlier enrollment whose assessment's fee it carries, or none. */
  readonly feeFrom?: string | null;
  readonly rates: ProgrammeRates;
}

/**
 * 006:T028 (B-FA; SRS DEC-116, FR-761; lane r's brief): the offer's count N from the enrollment's
 * snapshot. The snapshot holds the offer's sessions and the assessment, session 1 (R-501), so N is
 * the snapshot less one; a programme with no assessment (`none`, `bookAgain`) has no session 1 and
 * its snapshot is N itself (40 × 250 EGP by months: 1,000 a month, never 1,025.64).
 */
export function offerSessionCountOf(snapshotSessionCount: number, kind: AssessmentKind): number {
  return kind === 'none' ? snapshotSessionCount : snapshotSessionCount - 1;
}

/** 006:T026 (W-1 (b)): a programme row's three rates (ERD §15 rule 90). */
function ratesOf(row: {
  readonly teacherSharePercent: number;
  readonly assessmentTeacherPercent: number;
  readonly halfReleasePercent: number | null;
}): ProgrammeRates {
  return {
    teacherSharePercent: row.teacherSharePercent,
    assessmentTeacherPercent: row.assessmentTeacherPercent,
    halfReleasePercent: row.halfReleasePercent,
  };
}

/** The enrollment's programme for the month steps, or null for none or a soft-deleted enrollment. */
export async function programmeMonthOf(
  tx: Client,
  enrollmentId: string,
): Promise<ProgrammeMonthRow | null> {
  const row = await tx.programme.findFirst({
    where: { enrollmentId, enrollment: { deletedAt: null } },
    select: {
      state: true,
      paymentPlan: true,
      monthsPaid: true,
      monthCount: true,
      nextDueAt: true,
      firstFailureAt: true,
      retriesDone: true,
      // 006:T026 (W-1 (b)): the assessment's kind and the programme's rates, for payments.
      assessmentKind: true,
      feeFromEnrollmentId: true,
      teacherSharePercent: true,
      assessmentTeacherPercent: true,
      halfReleasePercent: true,
      // 006:T028: the track (ADR 0027).
      track: true,
      enrollment: {
        select: {
          studentUserId: true,
          teacherUserId: true,
          status: true,
          slotId: true,
          snapshotSlotTimezone: true,
          snapshotSessionCount: true,
          snapshotPricePiasters: true,
          // 006:T040 (owner-decisions §H 52 (1)): the current weekly times, a month 4 sessions of each.
          _count: { select: { weeklyTimes: { where: { replacedAt: null } } } },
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
    track: row.track,
    status: enrollment.status,
    state: row.state,
    plan: row.paymentPlan,
    monthsPaid: row.monthsPaid,
    monthCount: row.monthCount,
    nextDueAt: row.nextDueAt,
    firstFailureAt: row.firstFailureAt,
    retriesDone: row.retriesDone,
    slotId: enrollment.slotId,
    timezone: enrollment.snapshotSlotTimezone,
    offerSessionCount: offerSessionCountOf(enrollment.snapshotSessionCount, row.assessmentKind),
    weeklyTimes: weeklyTimesOf(enrollment._count.weeklyTimes),
    offerTotal_piasters: piasters(Number(enrollment.snapshotPricePiasters)),
    assessmentKind: row.assessmentKind,
    feeFrom: row.feeFromEnrollmentId,
    rates: ratesOf(row),
  };
}

/** Q-3 (a): the derived due point written (the column holds the last derived value). */
export async function writeNextDue(
  tx: Client,
  enrollmentId: string,
  nextDueAt: Date | null,
): Promise<void> {
  await tx.programme.updateMany({
    where: { enrollmentId, state: { in: ['active', 'paused'] } },
    data: { nextDueAt },
  });
}

/** The month's first failure (R-508 step 3), written once; whether it was. */
export async function writeFirstFailure(
  tx: Client,
  enrollmentId: string,
  at: Date,
): Promise<boolean> {
  const { count } = await tx.programme.updateMany({
    where: { enrollmentId, state: { in: ['active', 'paused'] }, firstFailureAt: null },
    data: { firstFailureAt: at },
  });
  return count === 1;
}

/**
 * The automatic order's attempt recorded on the programme, by one conditional update: attempt 0
 * (the month's first charge) clears the earlier month's failure and retries; a retry n moves
 * `retries_done` from n − 1 to n. Whether it moved.
 */
export async function writeAttempt(
  tx: Client,
  enrollmentId: string,
  attempt: number,
): Promise<boolean> {
  const { count } = await tx.programme.updateMany({
    where: {
      enrollmentId,
      state: { in: ['active', 'paused'] },
      ...(attempt === 0 ? {} : { retriesDone: attempt - 1 }),
    },
    data: attempt === 0 ? { firstFailureAt: null, retriesDone: 0 } : { retriesDone: attempt },
  });
  return count === 1;
}

/** The pause (R-507, FR-BOOK-17): an `active` programme `paused` since `pausedAt`; whether it moved. */
export async function writePaused(
  tx: Client,
  enrollmentId: string,
  pausedAt: Date,
): Promise<boolean> {
  const { count } = await tx.programme.updateMany({
    where: { enrollmentId, state: 'active' },
    data: { state: 'paused', pausedAt },
  });
  return count === 1;
}

/**
 * Q-1 (a): the enrollment's open item of `kind` withdrawn by one conditional update (an answer came
 * to the charge it was opened for); whether one was. `programme_requests` is booking's table.
 */
export async function withdrawOpenItem(
  tx: Pick<Transaction, 'programmeRequest'>,
  enrollmentId: string,
  kind: 'charge_unknown',
): Promise<boolean> {
  const { count } = await tx.programmeRequest.updateMany({
    where: { enrollmentId, kind, status: 'open' },
    data: { status: 'withdrawn' },
  });
  return count === 1;
}

// ---------------------------------------------------------------------------------------------
// 006:T018 (FR-726, FR-727; app-surface.md `programme.get`, admin-surface.md `programmes.queue` and
// `programmes.get`): the reads, each on the caller's transaction, with no lock: a read decides
// nothing. Bounded: one programme by its primary key; its items by `programme_requests`'
// `enrollment_id` index (an enrollment's few); a queue page of open items by its
// `(status, created_at)` index after the cursor's id, at most `take`; a page of paused programmes by
// the leading `state` of `programmes_state_next_due_at_idx` (paused programmes are few), at most
// `take`.

/** The frozen offer as the reads show it (R-506): the teacher's words, N, the length and the total. */
export interface ProgrammeOfferView {
  /** 006:T046 (SRS DEC-128; FR-795): the teacher's «ملاحظات التقييم». */
  readonly assessmentNotes: string;
  readonly offeredAt: Date;
  readonly durationMinutes: number;
  /** The offer's count N, the assessment left out (R-501). */
  readonly sessionCount: number;
  readonly total_piasters: Piasters;
}

/** 005:T045: an erased offer's notes on the reads, whose field is required. */
const ERASED_NOTES = '—';

/** A programme as its reads show it; null for none or a soft-deleted enrollment. */
export interface ProgrammeView {
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly status: EnrollmentStatus;
  readonly state: ProgrammeState;
  readonly offerDueAt: Date | null;
  /** 006:T079: after it no offer is accepted; null while its time is open. */
  readonly offerClosesAt: Date | null;
  readonly payByAt: Date | null;
  readonly offer: ProgrammeOfferView | null;
  readonly plan: 'in_full' | 'monthly' | null;
  readonly monthsPaid: number;
  readonly monthCount: number | null;
  readonly pausedAt: Date | null;
  readonly closedAt: Date | null;
  /** 006:T028 (FR-761): how the assessment was taken, and the booking a `none` one counts from. */
  readonly assessmentKind: AssessmentKind;
  readonly bookedAt: Date | null;
  /** 006:T080: the earlier enrollment whose assessment's fee it carries (`feeEnrollmentOf`). */
  readonly feeFrom?: string | null;
  /** B-FA lane x: the programme's track (rule 92's copy), which the renewal fields read. */
  readonly track: 'recitation' | 'ijazah_track';
  /** 006:T060: the teacher's rate, and whether it is a renewal (`PayEnrollment.isRenewal`). */
  readonly teacherSharePercent?: number;
  readonly isRenewal?: boolean;
  /** 006:T061: the current weekly times, its months four sessions of each (`PayEnrollment`'s). */
  readonly weeklyTimes?: number;
}

export async function programmeViewOf(
  tx: Client,
  enrollmentId: string,
): Promise<ProgrammeView | null> {
  const row = await tx.programme.findFirst({
    where: { enrollmentId, enrollment: { deletedAt: null } },
    select: {
      state: true,
      offerDueAt: true,
      offerClosesAt: true,
      payByAt: true,
      assessmentNotes: true,
      offeredAt: true,
      paymentPlan: true,
      monthsPaid: true,
      monthCount: true,
      pausedAt: true,
      closedAt: true,
      // 006:T028: a programme with no assessment has no session 1 (`offerSessionCountOf`).
      assessmentKind: true,
      feeFromEnrollmentId: true,
      // B-FA lane x: the programme's track.
      track: true,
      teacherSharePercent: true,
      enrollment: {
        select: {
          purchasedAt: true,
          studentUserId: true,
          teacherUserId: true,
          status: true,
          snapshotSessionCount: true,
          snapshotDurationMinutes: true,
          snapshotPricePiasters: true,
          // 006:T028 (FR-761): the booking a programme with no assessment counts its offer from.
          confirmedAt: true,
          _count: { select: { weeklyTimes: { where: { replacedAt: null } } } },
        },
      },
    },
  });
  if (row === null) return null;
  const { enrollment, offeredAt, assessmentNotes } = row;
  return {
    enrollmentId,
    studentUserId: enrollment.studentUserId,
    teacherUserId: enrollment.teacherUserId,
    status: enrollment.status,
    state: row.state,
    offerDueAt: row.offerDueAt,
    offerClosesAt: row.offerClosesAt,
    payByAt: row.payByAt,
    // Set together at the offer (R-506), and the snapshot with them: N + 1, the length, the total.
    offer:
      offeredAt === null
        ? null
        : {
            // 005:T045: none once erased with the student's account; the amounts stay.
            assessmentNotes: assessmentNotes ?? ERASED_NOTES,
            offeredAt,
            durationMinutes: enrollment.snapshotDurationMinutes,
            sessionCount: offerSessionCountOf(enrollment.snapshotSessionCount, row.assessmentKind),
            total_piasters: piasters(Number(enrollment.snapshotPricePiasters)),
          },
    plan: row.paymentPlan,
    monthsPaid: row.monthsPaid,
    monthCount: row.monthCount,
    pausedAt: row.pausedAt,
    closedAt: row.closedAt,
    assessmentKind: row.assessmentKind,
    feeFrom: row.feeFromEnrollmentId,
    bookedAt: enrollment.confirmedAt,
    track: row.track,
    teacherSharePercent: row.teacherSharePercent,
    isRenewal: isRenewalOf(row.assessmentKind, offeredAt, enrollment.purchasedAt),
    weeklyTimes: weeklyTimesOf(enrollment._count.weeklyTimes),
  };
}

/** An administrator's item as the reads show it (ERD `programme_requests`). */
export interface ProgrammeRequestView {
  readonly id: string;
  readonly enrollmentId: string;
  readonly kind: 'stop' | 'refusal' | 'no_offer' | 'pay_blocked' | 'charge_unknown';
  readonly reason: string | null;
  readonly status: 'open' | 'approved' | 'declined' | 'withdrawn' | 'extended';
  readonly createdAt: Date;
  readonly decidedAt: Date | null;
  /** 006:T079: the student's report of a late offer; null on an item the sweep opened by itself. */
  readonly reportedAt: Date | null;
}

/** The programme's items, oldest first by their time-ordered id. */
export async function programmeRequestsOf(
  tx: Pick<Transaction, 'programmeRequest'>,
  enrollmentId: string,
): Promise<ProgrammeRequestView[]> {
  return tx.programmeRequest.findMany({
    where: { enrollmentId },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      enrollmentId: true,
      kind: true,
      reason: true,
      status: true,
      createdAt: true,
      decidedAt: true,
      reportedAt: true,
    },
  });
}

/** A page of the open items of `kind`, oldest first, after `after`, of undeleted enrollments. */
export async function openItemsPage(
  tx: Pick<Transaction, 'programmeRequest'>,
  kind: ProgrammeRequestView['kind'],
  after: string | undefined,
  take: number,
): Promise<ProgrammeRequestView[]> {
  return tx.programmeRequest.findMany({
    where: {
      status: 'open',
      kind,
      enrollment: { deletedAt: null },
      ...(after === undefined ? {} : { id: { gt: after } }),
    },
    orderBy: { id: 'asc' },
    take,
    select: {
      id: true,
      enrollmentId: true,
      kind: true,
      reason: true,
      status: true,
      createdAt: true,
      decidedAt: true,
      reportedAt: true,
    },
  });
}

/** A paused programme on the queue: its enrollment and since when (rule 77: set while paused). */
export interface PausedProgramme {
  readonly enrollmentId: string;
  readonly pausedAt: Date;
}

/**
 * A page of the paused programmes of undeleted enrollments, the longest paused first (FR-727), the
 * enrollment id breaking a tie, after the cursor's programme; a cursor whose programme is no longer
 * paused starts the list again (it left the queue between two pages).
 */
export async function pausedPage(
  tx: Client,
  after: string | undefined,
  take: number,
): Promise<PausedProgramme[]> {
  const cursor =
    after === undefined
      ? null
      : await tx.programme.findFirst({
          where: { enrollmentId: after, state: 'paused' },
          select: { pausedAt: true },
        });
  const from = cursor?.pausedAt ?? null;
  const rows = await tx.programme.findMany({
    where: {
      state: 'paused',
      pausedAt: { not: null },
      enrollment: { deletedAt: null },
      ...(from === null || after === undefined
        ? {}
        : {
            OR: [{ pausedAt: { gt: from } }, { pausedAt: from, enrollmentId: { gt: after } }],
          }),
    },
    orderBy: [{ pausedAt: 'asc' }, { enrollmentId: 'asc' }],
    take,
    select: { enrollmentId: true, pausedAt: true },
  });
  return rows.flatMap(({ enrollmentId, pausedAt }) =>
    pausedAt === null ? [] : [{ enrollmentId, pausedAt }],
  );
}

/** A queued programme's parties, state and pause, as a queue row shows it. */
export interface QueuedProgramme {
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly state: ProgrammeState;
  readonly pausedAt: Date | null;
  readonly assessmentKind: AssessmentKind;
}

/** Of `enrollmentIds`, their undeleted programmes, by enrollment id; none for an empty list. */
export async function queuedProgrammesAmong(
  tx: Client,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, QueuedProgramme>> {
  if (enrollmentIds.length === 0) return new Map();
  const rows = await tx.programme.findMany({
    where: { enrollmentId: { in: [...enrollmentIds] }, enrollment: { deletedAt: null } },
    select: {
      enrollmentId: true,
      state: true,
      pausedAt: true,
      assessmentKind: true,
      enrollment: { select: { studentUserId: true, teacherUserId: true } },
    },
  });
  return new Map(
    rows.map(({ enrollmentId, state, pausedAt, assessmentKind, enrollment }) => [
      enrollmentId,
      {
        enrollmentId,
        studentUserId: enrollment.studentUserId,
        teacherUserId: enrollment.teacherUserId,
        state,
        pausedAt,
        assessmentKind,
      },
    ]),
  );
}

/**
 * 004:T102: the admin home's card of the programmes, the open items `openItemsPage` lists of every
 * kind, when the oldest was raised and its kind, the tab its page opens; one statement, no lock. A
 * paused programme is no item: it waits for its student.
 */
export async function readProgrammeItemQueue(tx: Pick<Transaction, 'programmeRequest'>): Promise<{
  readonly open: number;
  readonly oldestAt: Date | null;
  readonly oldestKind?: ProgrammeRequestView['kind'];
}> {
  const kinds = await tx.programmeRequest.groupBy({
    by: ['kind'],
    where: { status: 'open', enrollment: { deletedAt: null } },
    _count: { _all: true },
    _min: { createdAt: true },
  });
  const [oldest] = kinds
    .flatMap(({ kind, _min: { createdAt } }) => (createdAt === null ? [] : [{ kind, createdAt }]))
    .toSorted((one, other) => one.createdAt.getTime() - other.createdAt.getTime());
  return {
    open: kinds.reduce((sum, { _count }) => sum + _count._all, 0),
    oldestAt: oldest?.createdAt ?? null,
    ...(oldest === undefined ? {} : { oldestKind: oldest.kind }),
  };
}
