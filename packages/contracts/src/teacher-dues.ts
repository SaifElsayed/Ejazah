// 003:T105: the user surface's `teacher.dues.get`, the teacher's «مستحقاتي» (SRS DEC-81, DEC-89;
// ADR 0025 D2; the note under T105 and the owner's «تمام موافق» of 2026-11-17).
//
// The teacher's own releases only: one row per package or programme part (a recitation package; the
// ijazah half; the ijazah rest; a close's release), each with its amount and its state: `held`, with
// when it would fall due; `due`, awaiting the administrator; or `paid`, with its date. Two totals on
// top, held and paid. `deductions` is «عليه»: his own share of each refund recorded on his orders
// (the refund × the order's rate, rounded up, Q-6 as revised); 003:T127 (SRS DEC-98): once an
// enrollment's end release is written, only the share it took off, a later refund being the platform's. No order line and no student's name
// crosses here: no order, enrollment or student id either. Money crosses as `_piasters` integers
// (R-MONEY-1).
import { z } from 'zod';

/** A whole number of piasters (ERD §0). */
const amountPiasters = z.int().nonnegative();

/** Why a release falls due (ERD §7, `share_release_milestone`). */
export const shareReleaseMilestone = z.enum([
  'recitation_end',
  'ijazah_half',
  'ijazah_end',
  'teacher_dropout',
  'student_complaint_close',
  // 006:T003 (R-512, DEC-94; ERD changelog row 65): the assessment's release when the student does
  // not continue, and a programme closed by an approved stop; added, additively (R-API-9).
  'assessment',
  'programme_stopped',
  // 003:T125 (SRS DEC-104; ERD changelog row 77): an administrator's direct end on the student's stop,
  // a student's deletion by an administrator and a gender correction; added, additively (R-API-9).
  'direct_end',
  // 006:T032 (B-FA; SRS DEC-120; ERD changelog row 91): an administrator's excused release on a
  // recitation teacher's dropout; added, additively (R-API-9).
  'dropout_excused',
]);

/** Where a release stands: computed and not yet due, due and awaiting the mark, or marked paid. */
export const shareReleaseState = z.enum(['held', 'due', 'paid']);

/**
 * 006:T062 (SRS DEC-149; FR-814): the part of the amount the platform adds of its own, under a discount
 * it bears alone; absent where there is none. Additive (R-API-9).
 */
const addition = { addition_piasters: amountPiasters.optional() };

/**
 * 003:T149 (SRS DEC-162) and 003:T120 (DEC-85), additive (R-API-9), each absent where it is not so.
 * `absences_piasters`: what an end leaves out for the student's absences after the last lesson
 * delivered, beside the amount and not in it. `withdrawn`: a release `held` that will not be paid, the
 * teacher having left the ijazah programme; in no total.
 */
export const releaseEnding = {
  absences_piasters: amountPiasters.exactOptional(),
  withdrawn: z.literal(true).exactOptional(),
};

/** One of the teacher's releases, as «مستحقاتي» shows it. */
export const teacherDuesRelease = z.object({
  part: shareReleaseMilestone,
  amount_piasters: amountPiasters,
  state: shareReleaseState,
  /**
   * When it falls due: for `held`, when it would by its rule (after the last session's dispute
   * window, «لو مفيش شكوى»), absent while no session tells it; for `due` and `paid`, when it fell due.
   */
  fallsDueAt: z.iso.datetime().optional(),
  /** Whether an open case keeps a `held` release from falling due now. */
  waitsForCase: z.boolean(),
  /** When the administrator marked it paid; `paid` only. */
  paidAt: z.iso.datetime().optional(),
  ...addition,
  ...releaseEnding,
});

/**
 * 006:T062 (SRS DEC-149; FR-813): a release whose amount is set once what its payment brought is known:
 * no amount, and in no total. Why, the teacher is not told.
 */
export const teacherDuesUndetermined = teacherDuesRelease.pick({
  part: true,
  fallsDueAt: true,
  waitsForCase: true,
  addition_piasters: true,
});

/** One refund recorded on the teacher's orders: his own share of it, and the closing case's reason. */
export const teacherDuesDeduction = z.object({
  share_piasters: amountPiasters,
  /** The reason of the enrollment's closing case, when one closed it (one of the case reasons). */
  caseReason: z.string().max(64).optional(),
});

export const teacherDuesGetOutput = z.object({
  held_piasters: amountPiasters,
  paid_piasters: amountPiasters,
  releases: z.array(teacherDuesRelease),
  /** 006:T062: absent where every amount is known. Additive (R-API-9). */
  undetermined: z.array(teacherDuesUndetermined).optional(),
  deductions: z.array(teacherDuesDeduction),
  /**
   * The dispute window in hours (SRS §3.14, `dispute_window_hours`, 72 by default), read at this
   * request: what a held release with no date yet says («بعد آخر حصة بـ 72 ساعة»; the owner,
   * 2026-11-18). Added, additively (R-API-9).
   */
  disputeWindowHours: z.int().min(1),
});

export type ShareReleaseMilestone = z.infer<typeof shareReleaseMilestone>;
export type ShareReleaseState = z.infer<typeof shareReleaseState>;
export type TeacherDuesRelease = z.infer<typeof teacherDuesRelease>;
export type TeacherDuesUndetermined = z.infer<typeof teacherDuesUndetermined>;
export type TeacherDuesDeduction = z.infer<typeof teacherDuesDeduction>;
export type TeacherDuesGetOutput = z.infer<typeof teacherDuesGetOutput>;

// ---------------------------------------------------------------------------------------------
// 003:T142 (FR-419; SRS DEC-134, DEC-89 as amended): «وصلك», the teacher's paid releases newest
// first, 20 a load, read in pages of their own (`teacher.dues.paid`); `teacher.dues.get` is
// unchanged. Additive (R-API-9).

/** «وصلك» a load at a time (DEC-134: summary pages a fixed few, full pages 20; code constants). */
export const TEACHER_DUES_PAID_PAGE_SIZE = 20;

/**
 * The page's cursor, opaque to the phone: the server's own encoding of the last row's paid instant
 * and id, so the order is stable on ties (paid date, then id, newest first).
 */
export const teacherDuesPaidCursor = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

/** No cursor, the first page; nothing else, so no teacher or student is named (the caller's own). */
export const teacherDuesPaidInput = z.object({ cursor: teacherDuesPaidCursor.optional() }).strict();

/** One paid release: its part, its amount and when it was paid; no order line, no student. */
export const teacherDuesPaidItem = z
  .object({
    part: shareReleaseMilestone,
    amount_piasters: amountPiasters,
    paidAt: z.iso.datetime(),
    ...addition,
  })
  .strict();

/** A page, newest first; `nextCursor` while more follow. */
export const teacherDuesPaidOutput = z.object({
  items: z.array(teacherDuesPaidItem).max(TEACHER_DUES_PAID_PAGE_SIZE),
  nextCursor: teacherDuesPaidCursor.optional(),
});

export type TeacherDuesPaidInput = z.infer<typeof teacherDuesPaidInput>;
export type TeacherDuesPaidItem = z.infer<typeof teacherDuesPaidItem>;
export type TeacherDuesPaidOutput = z.infer<typeof teacherDuesPaidOutput>;
