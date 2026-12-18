// 002:T230 (FR-ADMIN-22 as amended 2026-12-18; PR #179 r1 follow-up 5): `users.delete` for a current
// code of the caller's own second factor, as `admins.disable` asks it (T149). The code is judged
// before the deletion, so a missing, wrong or spent one deletes nothing (`CODE_INVALID`, its line
// written by the admins service); it is spent after the deletion, on the same transaction, so a
// refused deletion spends none. The person's `users` row is locked first, the administrator's row
// written after it. The code stays out of the key's input: a resend asks a new one.
import type { AdministratorDeletion } from '../identity/index.js';
import type { AdminsService } from './admins.service.js';

type Deletion = AdministratorDeletion['deleteByAdministrator'];

/** Identity's deletion behind the caller's fresh code. */
export function deletionForFreshCode(
  admins: Pick<AdminsService, 'freshCode'>,
  deletion: Deletion,
): Deletion {
  return async (tx, adminId, { code, ...input }) => {
    const spend = await admins.freshCode(tx, adminId, code);
    const answer = await deletion(tx, adminId, input);
    await spend();
    return answer;
  };
}
