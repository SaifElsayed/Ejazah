// R1 T206 (SRS DEC-136; FR-AUTH-14, FR-AUTH-15 as amended; ADR 0015 as amended; ERD §2 `users`,
// `deletion_requested_at`): the pending deletion's instant, the one column the grace adds.
//
// - `closeAccount` writes it once on a live account and removes the account's push tokens; a second
//   confirmation while it is set writes nothing (the first instant stands).
// - `reopenAccount` clears it on a live account («إلغاء الحذف», the person's or an administrator's).
// - `readPendingDeletion` reads it on a live account, under the account's lock its caller holds.
// - `dueDeletionsPage` is the sweep's page: the live accounts whose instant is at or before
//   `dueBefore`, in id order after `after`. No index covers it (R-DB-9): once a day, over `users`.
//
// Each caller takes the account's lock (`lockAccount`) first and reads again under it (003:T005,
// rule 1); the updates are conditional too, so a write racing another finds its precondition gone.
import { addDays } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';

/** The §3.14 row «Account deletion grace (days)» (SRS DEC-136). */
export const DELETION_GRACE_SETTING = 'account_deletion_grace_days';

type Users = Pick<Transaction, 'user'>;

/** Sets the pending instant on the live account and removes its push tokens; whether it did. */
export async function closeAccount(
  tx: Pick<Transaction, 'user' | 'devicePushToken'>,
  userId: string,
  at: Date,
): Promise<boolean> {
  const { count } = await tx.user.updateMany({
    where: { id: userId, deletedAt: null, deletionRequestedAt: null },
    data: { deletionRequestedAt: at },
  });
  if (count !== 1) return false;
  await tx.devicePushToken.deleteMany({ where: { userId } });
  return true;
}

/** Clears the pending instant on the live account; whether there was one. */
export async function reopenAccount(tx: Users, userId: string): Promise<boolean> {
  const { count } = await tx.user.updateMany({
    where: { id: userId, deletedAt: null, deletionRequestedAt: { not: null } },
    data: { deletionRequestedAt: null },
  });
  return count === 1;
}

/** The live account's pending instant; null for none, or for an account no longer live. */
export async function readPendingDeletion(tx: Users, userId: string): Promise<Date | null> {
  const user = await tx.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: { deletionRequestedAt: true },
  });
  return user?.deletionRequestedAt ?? null;
}

/** A page of the live accounts whose pending instant is at or before `dueBefore`, in id order. */
export async function dueDeletionsPage(
  tx: Users,
  {
    dueBefore,
    after,
    take,
  }: { readonly dueBefore: Date; readonly after?: string; readonly take: number },
): Promise<readonly string[]> {
  const rows = await tx.user.findMany({
    where: {
      deletedAt: null,
      deletionRequestedAt: { lte: dueBefore },
      ...(after === undefined ? {} : { id: { gt: after } }),
    },
    orderBy: { id: 'asc' },
    take,
    select: { id: true },
  });
  return rows.map(({ id }) => id);
}

/** When the account may be erased: the pending instant plus the grace's days (UTC instants). */
export function erasesAtOf(requestedAt: Date, graceDays: number): string {
  return addDays(requestedAt, graceDays);
}

/**
 * Whether a pending deletion may be erased at `now`: from the instant the person was told
 * (`erasesAtOf`, in whole seconds), never a moment before it.
 */
export function isDue(requestedAt: Date, graceDays: number, now: Date): boolean {
  return Date.parse(erasesAtOf(requestedAt, graceDays)) <= now.getTime();
}

/**
 * The sweep's bound for its candidates: `now` less the grace's days, in whole seconds. An account
 * within the second past it waits for the next run; each candidate is judged again by `isDue`.
 */
export function dueBeforeOf(now: Date, graceDays: number): Date {
  return new Date(addDays(now, -graceDays));
}
