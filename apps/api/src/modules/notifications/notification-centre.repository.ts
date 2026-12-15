// T029 of specs/005-certification (FR-632; SRS DEC-142): the notification centre's queries over
// `notifications` (R-API-6). Every one names the account, so no query here can reach another's row.
//
// THE PAGE is ordered by `created_at` then `id`, both descending, and the cursor is the last row's
// id: the next page is what stands after that row's own pair, read in the database, so rows written in
// one transaction (one `created_at`) are neither lost nor repeated, rows that arrive meanwhile stand
// before the cursor and move nothing, and no instant is rounded to the client's milliseconds. A
// cursor that names no row of the account's compares with nothing and answers an empty page.
//
// THE INDEX is `(user_id, read_at)` (ERD §14): the count is read from it alone, and the page finds the
// account's rows by its first column and sorts them. `created_at` leads the order rather than `id`
// so that the primary key can never be walked backwards over everyone's rows to find one account's.
import { Prisma } from '@prisma/client';

import type { Transaction } from '../../platform/db/prisma.repository.js';

/** A row as the list shows it; the payload as stored. */
export interface CentreRow {
  readonly id: string;
  readonly kind: string;
  readonly payload: unknown;
  readonly readAt: Date | null;
  readonly createdAt: Date;
}

export interface CentrePage {
  readonly userId: string;
  /** The last row of the page before. */
  readonly cursor: string | undefined;
  readonly take: number;
}

/** The account's notifications newest first, after the cursor's row; no lock. */
export function centrePage(
  tx: Pick<Transaction, '$queryRaw'>,
  { userId, cursor, take }: CentrePage,
): Promise<readonly CentreRow[]> {
  const after =
    cursor === undefined
      ? Prisma.empty
      : Prisma.sql`AND (n.created_at, n.id) < (
          SELECT c.created_at, c.id
          FROM notifications c
          WHERE c.id = ${cursor}::uuid AND c.user_id = ${userId}::uuid
        )`;
  return tx.$queryRaw<CentreRow[]>`
    SELECT n.id, n.type::text AS kind, n.payload, n.read_at AS "readAt", n.created_at AS "createdAt"
    FROM notifications n
    WHERE n.user_id = ${userId}::uuid ${after}
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT ${take}`;
}

/** How many of the account's notifications are unread. */
export function unreadOf(tx: Pick<Transaction, 'notification'>, userId: string): Promise<number> {
  return tx.notification.count({ where: { userId, readAt: null } });
}

/** When the account's own notification was read: null while unread, undefined when it has no such row. */
export async function readAtOf(
  tx: Pick<Transaction, 'notification'>,
  userId: string,
  notificationId: string,
): Promise<Date | null | undefined> {
  const row = await tx.notification.findFirst({
    where: { id: notificationId, userId },
    select: { readAt: true },
  });
  return row?.readAt;
}

/** Marks the account's own unread row read at `at`; a row already read keeps its instant. */
export async function markOneRead(
  tx: Pick<Transaction, 'notification'>,
  userId: string,
  notificationId: string,
  at: Date,
): Promise<void> {
  await tx.notification.updateMany({
    where: { id: notificationId, userId, readAt: null },
    data: { readAt: at },
  });
}

/** Marks every unread row of the account read at `at`; how many it marked. */
export async function markAllReadOf(
  tx: Pick<Transaction, 'notification'>,
  userId: string,
  at: Date,
): Promise<number> {
  const { count } = await tx.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: at },
  });
  return count;
}
