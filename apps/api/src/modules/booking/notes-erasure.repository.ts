// 005:T045 (batch A1; the owner's decision 22; SRS FR-AUTH-14; ERD §15 rule 125) ⚠️ automatic and
// final: a student's erasure blanks every text the teachers wrote of them: the pair's notes with
// their hide, the notes' edits, and each offer's copy. The rows stay. On the erasure's transaction,
// from `termination.subscriber.ts`.
//
// THE LOCKS. The caller holds the student's `users` row and the holds it will release. This takes
// every programme of the student (the ended ones too, one call, id order), the place `programmes` has
// in the one order, so the subscriber's own call after it waits on none. Then the student's notes
// rows, before the enrollments: every writer of them holds the student's account first, and an
// administrator's hide takes that one row and no other, so neither can wait on this in a circle.
import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockRows } from '../../platform/db/row-lock.js';

/** What was blanked, counts only. */
export interface NotesErased {
  readonly offers: number;
  readonly notes: number;
  readonly edits: number;
}

/** Blanks them (this file's head); a second call finds nothing left. */
export async function eraseNotesAbout(
  tx: Transaction,
  studentUserId: string,
): Promise<NotesErased> {
  const programmes = await tx.programme.findMany({
    where: { enrollment: { studentUserId } },
    orderBy: { enrollmentId: 'asc' },
    select: { enrollmentId: true },
  });
  const enrollmentIds = programmes.map(({ enrollmentId }) => enrollmentId);
  if (enrollmentIds.length > 0) await lockRows(tx, 'programmes', enrollmentIds);
  const offers = await tx.programme.updateMany({
    where: { enrollmentId: { in: enrollmentIds }, assessmentNotes: { not: null } },
    data: { assessmentNotes: null },
  });
  const standing = await tx.assessmentNote.findMany({
    where: { studentUserId, erasedAt: null },
    orderBy: { id: 'asc' },
    select: { id: true },
  });
  const ids = standing.map(({ id }) => id);
  if (ids.length === 0) return { offers: offers.count, notes: 0, edits: 0 };
  await lockRows(tx, 'assessment_notes', ids);
  const erasedAt = await clockTimestamp(tx);
  const notes = await tx.assessmentNote.updateMany({
    where: { id: { in: ids }, erasedAt: null },
    data: { notes: '', hiddenAt: null, hiddenByAdminId: null, hideReason: null, erasedAt },
  });
  // The first edit has no old text, and keeps none.
  const edits = { assessmentNoteId: { in: ids }, erasedAt: null };
  const first = await tx.assessmentNoteEdit.updateMany({
    where: { ...edits, oldNotes: null },
    data: { newNotes: '', erasedAt },
  });
  const later = await tx.assessmentNoteEdit.updateMany({
    where: { ...edits, oldNotes: { not: null } },
    data: { oldNotes: '', newNotes: '', erasedAt },
  });
  return { offers: offers.count, notes: notes.count, edits: first.count + later.count };
}
