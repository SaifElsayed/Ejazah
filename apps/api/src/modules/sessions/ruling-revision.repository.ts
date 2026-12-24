// 004:T113 of specs/004-sessions/tasks.md (SRS DEC-196): when an administrator settled a session's
// outcome, read from sessions' own table (`admin_settled_at`, ERD §15 rule 40). No lock: the caller
// holds the enrollment, which every writer of a session's outcome takes first.
import type { Transaction } from '../../platform/db/prisma.repository.js';

/** A session whose outcome an administrator settled last. */
export interface AdminSettledSession {
  readonly id: string;
  readonly scheduledEndAt: Date;
  readonly adminSettledAt: Date;
}

/** The enrollment's sessions an administrator settled, by sequence; bounded by its sessions. */
export async function adminSettledSessionsOf(
  tx: Pick<Transaction, 'session'>,
  enrollmentId: string,
): Promise<readonly AdminSettledSession[]> {
  const rows = await tx.session.findMany({
    where: { enrollmentId, adminSettledAt: { not: null } },
    orderBy: { sequenceNumber: 'asc' },
    select: { id: true, scheduledEndAt: true, adminSettledAt: true },
  });
  return rows.flatMap(({ id, scheduledEndAt, adminSettledAt }) =>
    adminSettledAt === null ? [] : [{ id, scheduledEndAt, adminSettledAt }],
  );
}

/** When an administrator last settled the session's outcome; null where none did. */
export async function adminSettledAtOf(
  tx: Pick<Transaction, 'session'>,
  sessionId: string,
): Promise<Date | null> {
  const row = await tx.session.findUnique({
    where: { id: sessionId },
    select: { adminSettledAt: true },
  });
  return row?.adminSettledAt ?? null;
}
