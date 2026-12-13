// T002 of specs/004-sessions (contracts/kernel.md, "Locks and refusals"; FR-422): the instant a
// case or a dispute closes is the database's clock when the closing update runs,
// `clock_timestamp()`, never the transaction's `now()`, which is the instant the transaction began:
// a closing that waited on the enrollment's lock is later than its transaction's start, and the
// covering rule compares a paid order with it (ERD §10, `disputes.resolved_at`). Raw SQL, so it
// lives in the kernel (R-API-6).
//
// R1 (PR #172, the type-aware lint's 19 errors, the owner's «موافق» of 2026-12-13): `transactionTimestamp`
// is the transaction's `now()`, for a write dated where the statement used to say `now()` itself
// (`settings.update`'s `updated_at`); both take any client that can run a tagged query, a
// transaction or the database, so a spec reads the clock through the kernel too.
import type { Database, Transaction } from './prisma.repository.js';

type Client = Pick<Database, '$queryRaw'> | Pick<Transaction, '$queryRaw'>;

/** The database's clock now, `SELECT clock_timestamp()`, on the caller's client. */
export async function clockTimestamp(tx: Client): Promise<Date> {
  const [row] = await tx.$queryRaw<{ at: Date }[]>`SELECT clock_timestamp() AS at`;
  if (row === undefined) throw new Error('clock_timestamp() answered no row');
  return row.at;
}

/** The instant the caller's transaction began, `SELECT now()`; a statement's own outside one. */
export async function transactionTimestamp(tx: Client): Promise<Date> {
  const [row] = await tx.$queryRaw<{ at: Date }[]>`SELECT now() AS at`;
  if (row === undefined) throw new Error('now() answered no row');
  return row.at;
}
