// R1 T205 as amended (the owner's Q1 (a) of 2026-12-13; SRS FR-AUTH-11, DEC-143; ERD §2 `users`, the
// migration `20261213140000_terms_notice_mail`; the reviewer's refinements (2) of 2026-12-13): the
// Terms notice's queries on identity's tables, for the sweep (`terms-notice.sweep.ts`) and the panel's
// outlook (`settings.list`'s `termsNotice`, through `index.ts`).
//
// DUE. A live account (`deleted_at` null), neither banned nor stopped (`suspended`), so any other
// standing is mailed, a gender review's `verification_required` among them (lane D4's Q-e, the
// reviewer's exclusion list), with no deletion pending (`deletion_requested_at` null, never in its
// grace), an address, no acceptance of the version (so a person who signed up after the raise,
// accepting the version in force, is never mailed) and not already mailed for it. One predicate, `DUE`, for the page, the claim and the count.
//
// THE CLAIM. One conditional UPDATE of the account's row writes the version and `now()` to the
// millisecond (the database's clock, read back exactly as a JS date, for the release) only while the
// account is still due, and answers the values it replaced; two runs never claim one account twice
// for a version (the row's lock and the predicate re-evaluated under it; no other lock: one row, one
// statement, no explicit transaction, so 003:T005's order has nothing to order). A release writes the
// replaced values back only while the row still holds this claim.
//
// THE DAY. Today's mails, for the daily cap, are the rows mailed since the UTC day's start on the
// database's clock, whatever their version and standing now.
//
// Bounded: a page reads at most `take` rows by the primary key after a cursor; the counts are one
// statement each. No index (R-DB-9).
import { Prisma } from '@prisma/client';

import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import type {
  TermsNoticeCandidate,
  TermsNoticeClaim,
  TermsNoticeStore,
} from './terms-notice.sweep.js';

type Client = Pick<Database | Transaction, '$queryRaw' | '$executeRaw'>;

/** The panel's view of a version's notice (`settings.list`'s `termsNotice`). */
export interface TermsNoticeOutlook {
  /** Live accounts mailed for the version. */
  readonly mailed: number;
  /** Accounts the notice is still due to. */
  readonly toMail: number;
  /** Whole days, rounded up, until the version takes effect; 0 once it has. */
  readonly daysLeft: number;
  /** The sweep's next run by its schedule (`TERMS_NOTICE_SCHEDULE`), on the database's clock. */
  readonly nextRunAt: Date;
}

/** The accounts the notice of `version` is due to (`u` is `users`). */
function due(version: string): Prisma.Sql {
  return Prisma.sql`u.deleted_at IS NULL
    AND u.account_status NOT IN ('banned', 'suspended')
    AND u.deletion_requested_at IS NULL
    AND u.email IS NOT NULL
    AND u.terms_notice_version IS DISTINCT FROM ${version}
    AND NOT EXISTS (
      SELECT 1 FROM terms_acceptances t WHERE t.user_id = u.id AND t.terms_version = ${version}
    )`;
}

export class TermsNoticeRepository implements TermsNoticeStore {
  readonly #database: Client;

  constructor(database: Client) {
    this.#database = database;
  }

  /** At most `take` accounts due, by id, after `after`. */
  async duePage(
    version: string,
    { after, take }: { readonly after: string | null; readonly take: number },
  ): Promise<readonly TermsNoticeCandidate[]> {
    const cursor = after === null ? Prisma.empty : Prisma.sql`AND u.id > ${after}::uuid`;
    return this.#database.$queryRaw<TermsNoticeCandidate[]>`
      SELECT u.id::text AS "userId", u.email::text AS email, u.timezone
        FROM users u
       WHERE ${due(version)} ${cursor}
       ORDER BY u.id
       LIMIT ${take}`;
  }

  /** The notice mails claimed since the UTC day began, on the database's clock. */
  async mailedToday(): Promise<number> {
    const [row] = await this.#database.$queryRaw<[{ count: number }]>`
      SELECT count(*)::int AS count
        FROM users
       WHERE terms_notice_mailed_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`;
    return row.count;
  }

  /** Writes `version` and now on `userId` while it is still due; null when it is not. */
  async claim(userId: string, version: string): Promise<TermsNoticeClaim | null> {
    const [row] = await this.#database.$queryRaw<
      {
        mailedAt: Date;
        previousVersion: string | null;
        previousMailedAt: Date | null;
      }[]
    >`
      UPDATE users u
         SET terms_notice_version = ${version}, terms_notice_mailed_at = date_trunc('milliseconds', now())
        FROM (SELECT id, terms_notice_version, terms_notice_mailed_at FROM users WHERE id = ${userId}::uuid) before
       WHERE u.id = before.id AND ${due(version)}
   RETURNING u.terms_notice_mailed_at AS "mailedAt",
             before.terms_notice_version AS "previousVersion",
             before.terms_notice_mailed_at AS "previousMailedAt"`;
    if (row === undefined) return null;
    return {
      userId,
      version,
      mailedAt: row.mailedAt,
      previous: { version: row.previousVersion, mailedAt: row.previousMailedAt },
    };
  }

  /** Writes back what `claim` replaced, while the row still holds that claim. */
  async release({ userId, version, mailedAt, previous }: TermsNoticeClaim): Promise<void> {
    await this.#database.$executeRaw`
      UPDATE users
         SET terms_notice_version = ${previous.version}, terms_notice_mailed_at = ${previous.mailedAt}
       WHERE id = ${userId}::uuid
         AND terms_notice_version = ${version}
         AND terms_notice_mailed_at = ${mailedAt}`;
  }
}

/**
 * The panel's outlook of `version`'s notice, in one statement on the database's clock: the live
 * accounts mailed for it, those it is still due to, the whole days left until `effectiveOn` (0 once
 * passed) and the next run of `schedule` (a cron pattern whose minute field is a number, the hour
 * every hour; `TERMS_NOTICE_SCHEDULE`).
 */
export async function termsNoticeOutlook(
  database: Client,
  {
    version,
    effectiveOn,
    schedule,
  }: { readonly version: string; readonly effectiveOn: string; readonly schedule: string },
): Promise<TermsNoticeOutlook> {
  const [row] = await database.$queryRaw<[TermsNoticeOutlook]>`
    WITH slot AS (
      SELECT date_trunc('hour', now()) + make_interval(mins => split_part(${schedule}, ' ', 1)::int) AS at
    )
    SELECT
      (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND terms_notice_version = ${version}) AS mailed,
      (SELECT count(*)::int FROM users u WHERE ${due(version)}) AS "toMail",
      GREATEST(0, CEIL(EXTRACT(EPOCH FROM (${effectiveOn}::timestamptz - now())) / 86400))::int AS "daysLeft",
      (SELECT CASE WHEN at > now() THEN at ELSE at + interval '1 hour' END FROM slot) AS "nextRunAt"`;
  return row;
}
