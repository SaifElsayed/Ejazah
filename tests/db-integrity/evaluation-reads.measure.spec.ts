// 004:T103 (3) (R-DB-9; specs/004-sessions/tasks.md, «Not scheduled» (10)) — the evaluation sweep's two
// reads over 100,000 sessions, planned and timed by the database: 97 % settled, 2 % still ahead, 1 %
// cancelled, each settled one with its `room_ended` event. An index is added only if one of them passes
// 100 ms. Run by hand, never by the suites:
//
//   IJAZAH_DB_SPECS=1 IJAZAH_MEASURE=1 pnpm exec vitest run tests/db-integrity/evaluation-reads.measure.spec.ts
//
// Everything is in one transaction that is rolled back. The reads are the sweep's own
// (`evaluationStore`), so the SQL explained is the SQL Prisma writes; the rows and the EXPLAINs go
// through the same connection, which the spec takes from the driver. As the owner role, since ANALYZE
// needs the table's owner: the planner must know the rows it is asked about.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  closeDatabase,
  type Database,
  openDatabase,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { evaluationStore } from '../../apps/api/src/modules/sessions/index.js';
import { addMinutes } from '../../packages/time/src/index.js';
import { type Db, makeEnrollment } from './harness';

const LIMIT_MS = 100;
const SESSIONS = 100_000;
const TIMEOUT_MS = 600_000;
/** The day the sweep runs at: far from every other spec's, inside the rows below. */
const AT = new Date('2041-06-01T10:30:00Z');

class RollBack extends Error {}

interface Statement {
  readonly text: string;
  readonly values: unknown[];
}

let database: Database;

describe.runIf(process.env['IJAZAH_MEASURE'] === '1')('the evaluation’s reads (T103)', () => {
  beforeAll(() => {
    database = openDatabase(specDatabaseUrl('DATABASE_URL_OWNER'), {
      poolMax: 1,
      statementTimeoutMs: TIMEOUT_MS,
      idleInTransactionTimeoutMs: TIMEOUT_MS,
    });
  });

  afterAll(async () => {
    await closeDatabase(database);
  });

  it(
    `each reads ${String(SESSIONS)} sessions within ${String(LIMIT_MS)} ms`,
    async () => {
      const query = pg.Client.prototype.query;
      let connection: Db | undefined;
      const statements: Statement[] = [];
      const spied = vi.spyOn(pg.Client.prototype, 'query').mockImplementation(function (
        this: Db,
        ...args: unknown[]
      ) {
        connection = this;
        const [first, second] = args as [string | { text: string; values?: unknown[] }, unknown];
        statements.push(
          typeof first === 'string'
            ? { text: first, values: Array.isArray(second) ? second : [] }
            : { text: first.text, values: first.values ?? [] },
        );
        return Reflect.apply(query, this, args) as never;
      });
      const figures: Record<string, number> = {};
      try {
        await database.$transaction(
          async (tx) => {
            await tx.session.findFirst({ select: { id: true } });
            if (connection === undefined) throw new Error('the driver’s connection was not seen');
            const db = connection;
            const before = await fill(db);
            const explained = async (name: string, read: () => Promise<readonly unknown[]>) => {
              statements.length = 0;
              const found = await read();
              const [statement] = statements;
              if (statement === undefined) throw new Error('the read sent no statement');
              const { rows } = await db.query<{ 'QUERY PLAN': string }>(
                `EXPLAIN (ANALYZE, BUFFERS) ${statement.text}`,
                statement.values,
              );
              const plan = rows.map((row) => row['QUERY PLAN']).join('\n');
              figures[name] = Number(/Execution Time: ([\d.]+) ms/.exec(plan)?.[1]);
              process.stdout.write(`\n== ${name}: ${String(found.length)} rows\n${plan}\n`);
            };
            await explained('dueForEvaluation', () =>
              evaluationStore.dueForEvaluation(tx, AT, before, 500),
            );
            await explained('cancelledInJoinPeriod', () =>
              evaluationStore.cancelledInJoinPeriod(tx, AT, new Date(addMinutes(AT, 15))),
            );
            throw new RollBack();
          },
          { timeout: TIMEOUT_MS, maxWait: TIMEOUT_MS },
        );
      } catch (error: unknown) {
        if (!(error instanceof RollBack)) throw error;
      } finally {
        spied.mockRestore();
      }
      process.stdout.write(`\n${JSON.stringify(figures)}\n`);
      for (const figure of Object.values(figures)) expect(figure).toBeLessThan(LIMIT_MS);
      expect(Object.keys(figures)).toHaveLength(2);
    },
    TIMEOUT_MS,
  );
});

/**
 * One pair’s sessions, an hour each: the settled, five due, then the ones still ahead. Answers an id
 * below all of theirs and above every older row's (uuidv7), so the read walks these alone: the database
 * may hold another spec's due sessions, at which it would stop early.
 */
async function fill(db: Db): Promise<string> {
  const { enrollmentId, studentId, teacherId } = await makeEnrollment(db);
  await db.query(
    `INSERT INTO sessions
       (enrollment_id, teacher_user_id, student_user_id, sequence_number, scheduled_date_local,
        scheduled_start_time_local, timezone, scheduled_start_at, scheduled_end_at, status,
        evaluated_at, updated_at)
     SELECT $1, $2, $3, n, (start_at AT TIME ZONE 'UTC')::date, (start_at AT TIME ZONE 'UTC')::time(0),
            'UTC', start_at, start_at + interval '1 hour',
            (CASE WHEN n % 100 = 0 THEN 'cancelled_by_agreement'
                  WHEN n > $4 * 0.98 - 5 THEN 'scheduled' ELSE 'done' END)::session_status,
            CASE WHEN n % 100 <> 0 AND n <= $4 * 0.98 - 5 THEN start_at + interval '62 minutes' END, now()
       FROM generate_series(1, $4::int) AS n,
            LATERAL (SELECT date_trunc('hour', $5::timestamptz)
                              + (n - round($4 * 0.98)) * interval '1 hour' AS start_at) AS at`,
    [enrollmentId, teacherId, studentId, SESSIONS, AT],
  );
  await db.query(
    `INSERT INTO session_participant_events
       (session_id, event_type, occurred_at, provider_event_id)
     SELECT id, 'room_ended', scheduled_end_at, 'measure-' || id
       FROM sessions WHERE enrollment_id = $1 AND status = 'done'`,
    [enrollmentId],
  );
  await db.query('ANALYZE sessions');
  await db.query('ANALYZE session_participant_events');
  return enrollmentId;
}
