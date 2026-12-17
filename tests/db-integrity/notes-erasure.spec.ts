// 005:T045 (batch A1; the owner's decision 22; ERD §15 rule 125), over `programme-world.ts`: a
// student's erasure blanks every text the teacher wrote of them, the rows kept, and nothing of
// another student's; the database refuses a blanked row with no instant and an edit rewritten.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { lockAccount } from '../../apps/api/src/modules/identity/index.js';
import type { Transaction } from '../../apps/api/src/platform/db/prisma.repository.js';
import { acts, key, type One } from './programme-acts.js';
import { seedWorld } from './programme-seams-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
let world: Awaited<ReturnType<typeof seedWorld>>;
let admin = '';
let act: ReturnType<typeof acts>;

const FIRST = 'يحفظ جزء عم';
const SECOND = 'يحفظ جزء تبارك أيضًا';
const THIRD = 'وقف عند سورة الملك';

/** A programme of the pair with its notes written at the offer, then edited twice. */
async function noted(index: number): Promise<One> {
  const one = await act.active(index, 'recitation');
  for (const text of [SECOND, THIRD]) {
    await world.as(one.on.who).programme.notes.update({
      enrollmentId: one.id,
      text,
      idempotencyKey: key(),
    } as never);
  }
  return one;
}
const notesOf = ({ s, on }: One) =>
  world.database.assessmentNote.findFirstOrThrow({
    where: { studentUserId: s.userId, teacherUserId: on.who.userId },
    include: { edits: { orderBy: { id: 'asc' } } },
  });
const offerOf = async ({ id }: One) =>
  (
    await world.database.programme.findUniqueOrThrow({
      where: { enrollmentId: id },
      select: { assessmentNotes: true },
    })
  ).assessmentNotes;
/** The account's end as the erasure's transaction runs it: its lock, then the consequences. */
const erased = (userId: string, cause: 'account_deleted' | 'banned' = 'account_deleted') =>
  world.database.$transaction(
    async (tx: Transaction) => {
      await lockAccount(tx, userId);
      await world.consequences.onAccountTerminated(tx, userId, cause, {
        adminId: admin,
      });
    },
    { timeout: 30_000 },
  );
/** The database's refusal, the write undone with it. */
const refusal = (write: (tx: Transaction) => Promise<unknown>) =>
  world.database
    .$transaction(async (tx: Transaction) => {
      await write(tx);
      throw new Error('it was taken');
    })
    .then(
      () => 'done',
      (error: unknown) => String(error),
    );

beforeAll(async () => {
  if (!requested) return;
  world = await seedWorld();
  admin = await world.administrator();
  act = acts(world as never, () => admin);
}, 60_000);
afterAll(async () => {
  if (requested) await world.close();
}, 60_000);

describe.skipIf(!requested)('005:T045: a student’s erasure and the notes about him', () => {
  it('blanks the notes, the hide, the edits and the offer’s copy, and no other student’s', async () => {
    const one = await noted(0);
    const other = await noted(1);
    const { id: notesId } = await notesOf(one);
    await world.database.assessmentNote.update({
      where: { id: notesId },
      data: { hiddenAt: new Date(), hiddenByAdminId: admin, hideReason: 'ذكر اسم الطالب' },
    });
    const kept = await notesOf(other);

    await erased(one.s.userId);

    const blank = await notesOf(one);
    expect(blank).toMatchObject({
      id: notesId,
      notes: '',
      hiddenAt: null,
      hiddenByAdminId: null,
      hideReason: null,
      erasedAt: expect.any(Date),
    });
    expect(blank.edits.length).toBeGreaterThanOrEqual(2);
    for (const edit of blank.edits) {
      expect(edit.newNotes).toBe('');
      expect(edit.oldNotes ?? '').toBe('');
      expect(edit.erasedAt).toEqual(blank.erasedAt);
    }
    expect(await offerOf(one)).toBeNull();
    expect(await notesOf(other)).toEqual(kept);
    expect(await offerOf(other)).toBe(FIRST);

    // The teacher and the administrator still read the programme, and no text of the pair.
    const teacher = await world.as(one.on.who).programme.get({ enrollmentId: one.id });
    const panel = await world.database.$transaction((tx: Transaction) =>
      world.adminReads.get(tx, one.id),
    );
    expect(teacher.notes).toBeNull();
    expect(teacher.offer?.sessionCount).toBe(4);
    expect(JSON.stringify([teacher, panel])).not.toMatch(
      new RegExp([FIRST, SECOND, THIRD, 'ذكر اسم'].join('|')),
    );
    // A second run finds nothing left.
    await erased(one.s.userId);
    expect(await notesOf(one)).toEqual(blank);
  });

  it('leaves them when the teacher’s account is the one deleted, or the student is banned', async () => {
    const one = await noted(2);
    const before = await notesOf(one);
    await erased(one.s.userId, 'banned');
    expect(await notesOf(one)).toEqual(before);
    await erased(one.on.who.userId);
    expect(await notesOf(one)).toEqual(before);
  });

  it('the database refuses a blanked row with no instant, and an edit rewritten', async () => {
    const one = await noted(3);
    const { id, edits } = await notesOf(one);
    const edit = edits.at(-1)!.id;
    expect(
      await refusal((tx) => tx.assessmentNote.update({ where: { id }, data: { notes: '' } })),
    ).toContain('assessment_notes_notes_check');
    for (const data of [{ newNotes: 'نص آخر' }, { oldNotes: '', newNotes: '' }]) {
      expect(
        await refusal((tx) => tx.assessmentNoteEdit.update({ where: { id: edit }, data })),
      ).toContain('its erasure alone');
    }
    expect(
      await refusal((tx) =>
        tx.assessmentNoteEdit.update({
          where: { id: edit },
          data: { newNotes: 'نص آخر', erasedAt: new Date() },
        }),
      ),
    ).toContain('assessment_note_edits_texts_check');
  });
});
