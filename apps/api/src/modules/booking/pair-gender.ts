// 003:T144 (batch A1; decision 1; FR-GENDER-2, FR-GENDER-7): whether a pair's two declared genders
// differ, an administrator's correction of one (005:T014) being the one way they come to. The one
// comparison of a renewal (`partiesRefusal`), of `programme.pay` and of the confirm job: each calls it
// on its own transaction holding both `users` rows, which the correction takes first, so neither
// gender moves until it commits. An account no longer live is no mismatch: the standing's refusal.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { declaredGenderOf } from '../identity/index.js';

/** The two parties of an enrollment. */
export interface GenderPair {
  readonly studentUserId: string;
  readonly teacherUserId: string;
}

export async function gendersDiffer(
  tx: Transaction,
  { studentUserId, teacherUserId }: GenderPair,
): Promise<boolean> {
  // One query at a time on the one transaction.
  const student = await declaredGenderOf(tx, studentUserId);
  const teacher = await declaredGenderOf(tx, teacherUserId);
  return student !== null && teacher !== null && student !== teacher;
}
