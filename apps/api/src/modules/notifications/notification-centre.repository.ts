// T029 of specs/005-certification (FR-632; SRS DEC-142): the notification centre's queries over
// `notifications` (R-API-6). Every one names the account, so no query here can reach another's row.
//
// THE PAGE is ordered by `created_at` then `id`, both descending, and the cursor is the last row's
// id: the next page is what stands after that row's own pair, compared in the database, so rows written in
// one transaction (one `created_at`) are neither lost nor repeated, rows that arrive meanwhile stand
// before the cursor and move nothing, and no instant is rounded to the client's milliseconds. A
// cursor that names no row of the account's answers an empty page.
//
// WHAT IS NOT LISTED (005:T052; the owner, 2026-12-24, «ما تخلي الاشعار يتشال وخلاص»): that the other party
// waits in a session is true for minutes, so it is a push on the phone and never a row here: no page
// holds it, and it is neither counted nor marked.
//
// THE INDEX is `(user_id, read_at)` (ERD §14): the count finds its rows by it, and the page finds the
// account's rows by its first column and sorts them. `created_at` leads the order rather than `id`
// so that the primary key can never be walked backwards over everyone's rows to find one account's.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { NotificationKind } from './notification-writer.js';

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

/** 005:T052: the kinds that are a push on the phone and no row of the centre (the head). */
const PUSH_ONLY: NotificationKind[] = ['session_teacher_waiting', 'session_student_waiting'];

/** The account's rows the centre lists. */
const listedOf = (userId: string) => ({ userId, type: { notIn: PUSH_ONLY } });

/** A stored row as the list's: the column `type` is the kind. */
function centreRowOf({
  type,
  ...row
}: Omit<CentreRow, 'kind'> & { readonly type: string }): CentreRow {
  return { ...row, kind: type };
}

/** The account's notifications newest first, after the cursor's row; no lock. */
export async function centrePage(
  tx: Pick<Transaction, 'notification'>,
  { userId, cursor, take }: CentrePage,
): Promise<readonly CentreRow[]> {
  if (cursor === undefined) {
    const rows = await tx.notification.findMany({
      where: listedOf(userId),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      select: { id: true, type: true, payload: true, readAt: true, createdAt: true },
    });
    return rows.map(centreRowOf);
  }
  const own = await tx.notification.findFirst({
    where: { id: cursor, ...listedOf(userId) },
    select: { id: true },
  });
  if (own === null) return [];
  const rows = await tx.notification.findMany({
    where: listedOf(userId),
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    // The cursor's own row is the first answered, so it is passed over.
    cursor: { id: cursor },
    skip: 1,
    take,
    select: { id: true, type: true, payload: true, readAt: true, createdAt: true },
  });
  return rows.map(centreRowOf);
}

/** How many of the account's notifications are unread. */
export function unreadOf(tx: Pick<Transaction, 'notification'>, userId: string): Promise<number> {
  return tx.notification.count({ where: { ...listedOf(userId), readAt: null } });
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
    where: { ...listedOf(userId), readAt: null },
    data: { readAt: at },
  });
  return count;
}
