// 005:T043 (batch A1; decisions 2 and 27; FR-794, FR-GENDER-2): whether the teacher may still edit the
// pair's assessment notes: the one rule of `programme.notes.update` and of the `canEdit` that
// `programme.get` answers. Not while the two genders differ (`gender_mismatch`), nor while a block
// placed by the student stands (`chat_blocked`); the teacher's own block stops nothing. The notes are
// the pair's and not one month's, so the chat read is their newest bought enrollment's, whichever
// month the edit names. What is written stays readable to both. The edit calls it holding both
// `users` rows, the read with no lock.
import type { ProgrammeNotesUpdateRefusal } from '@ijazah/contracts';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { ChatBlocks } from './chat-blocks.port.js';
import { gendersDiffer } from './pair-gender.js';
import { newestEnrollmentOf, type NotesPair } from './programmes.repository.js';

export type NotesClosed = (
  tx: Transaction,
  pair: NotesPair,
) => Promise<Exclude<ProgrammeNotesUpdateRefusal, 'notes_not_written'> | null>;

/** The rule over chat's blocks; none read where a caller binds none. */
export const notesClosedOver =
  (chatBlocks: Pick<ChatBlocks, 'standsBy'> | undefined): NotesClosed =>
  async (tx, pair) => {
    if (await gendersDiffer(tx, pair)) return 'gender_mismatch';
    if (chatBlocks === undefined) return null;
    const newest = await newestEnrollmentOf(tx, pair);
    return newest !== null && (await chatBlocks.standsBy(tx, newest, pair.studentUserId))
      ? 'chat_blocked'
      : null;
  };
