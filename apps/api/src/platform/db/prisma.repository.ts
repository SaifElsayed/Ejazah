// T102: the process's database client (note under T036; research R-5).
//
// Prisma 7 reaches Postgres only through a driver adapter, so the client is built here over
// `@prisma/adapter-pg` and a pg pool opened on DATABASE_URL: the APPLICATION role's connection
// string. The owner's never reaches this file; config.module.ts strips it from the configuration.
//
// ONE PER PROCESS, and one more for the settings. Each entrypoint (main.ts, worker.ts) opens one
// client at start and closes it at stop, and hands it to every repository it builds; a second, of
// `DATABASE_SETTINGS_POOL_MAX` connections, serves the settings reader alone (002:T217), because a
// setting read inside a transaction needs a second connection. The pool's size
// and the two session timeouts every connection carries come from the configuration (T172, review
// finding SC-5): `DATABASE_POOL_MAX`, `DATABASE_STATEMENT_TIMEOUT_MS` and
// `DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS`. pg sends the timeouts as startup parameters, so the
// server cuts a statement that runs past the first and a transaction that idles past the second,
// whatever the process is doing.
//
// SOFT DELETION (T148). The client is built with the extension of soft-delete.repository.ts: on
// users, sessions, enrollments and ijazahs every ordinary read, count and update leaves out a
// soft-deleted row, a hard delete is refused, and `database.includeDeleted` is the named opt-in
// for a read that wants deleted rows. Relations read through `include` or `select` are NOT
// filtered by the extension, so a repository that reads one filters it explicitly. `Database` and
// `Transaction` are the extended client's types.
//
// This file is a `*.repository.ts` because only such a file may name the client (R-API-2). The
// client's `$` members other than `$transaction` are refused outside `platform/db/` (R-API-6), which
// is why closing the client is a function here rather than a call in the entrypoints.
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { softDeletion } from './soft-delete.repository.js';

function extend(client: PrismaClient) {
  return client.$extends(softDeletion(client));
}

/** The process's client, extended for soft deletion (T148). */
export type Database = ReturnType<typeof extend>;

/** The client inside an interactive transaction: what a repository receives to write in one. */
export type Transaction = Parameters<Parameters<Database['$transaction']>[0]>[0];

// A database that is not there fails a query, or the readiness probe, in seconds rather than at
// the operating system's socket timeout.
const CONNECTION_TIMEOUT_MILLISECONDS = 5_000;

/** The pool and session limits the process opens its client with, from the configuration (T172). */
export interface DatabaseOptions {
  /** `DATABASE_POOL_MAX`: connections the pool holds at most. */
  readonly poolMax: number;
  /** `DATABASE_STATEMENT_TIMEOUT_MS`: the server cuts a statement that runs longer. */
  readonly statementTimeoutMs: number;
  /** `DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS`: the server ends a transaction that idles longer. */
  readonly idleInTransactionTimeoutMs: number;
}

export function openDatabase(url: string, options: DatabaseOptions): Database {
  const adapter = new PrismaPg({
    connectionString: url,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MILLISECONDS,
    max: options.poolMax,
    statement_timeout: options.statementTimeoutMs,
    idle_in_transaction_session_timeout: options.idleInTransactionTimeoutMs,
  });
  return extend(new PrismaClient({ adapter }));
}

export async function closeDatabase(database: Database): Promise<void> {
  // The extended client and `includeDeleted` share one engine, so one disconnect closes both.
  await database.$disconnect();
}
