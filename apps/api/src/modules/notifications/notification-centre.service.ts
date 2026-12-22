// T029 of specs/005-certification (FR-NOTIF-2, FR-632; SRS DEC-142): the notification centre's rules.
//
// THE SWITCH. `notification_centre_enabled` is read first on every call; while it is 0 the four calls
// are refused `CONFLICT` `feature_off`, nothing read and nothing written, one log line each with the
// account's id. Only this file reads it: the writer and the push delivery go on as they are.
//
// THE GROUPS are the viewer's calendar days in the account's zone, by the database's clock: today, the 6
// days before it, and what is earlier. An instant on a midnight belongs to the day it starts.
//
// THE MARKS. A row is marked once, at the database's clock, and keeps its first instant; another
// account's row answers `NOT_FOUND` exactly as an id that does not exist, nothing written. Neither
// mark is keyed: a repeat answers the state it finds. No lock is taken beyond the marked rows' own,
// which reference nothing else (003:T005's order is untouched).
//
// THE NAMES AND TIMES (002:T248; SRS DEC-163) are `detailsOf`'s, a port this file declares and `main.ts`
// binds to booking's reader: the page's rows with their ids go in, once a page, and what each row says
// comes back by its id. A row it says nothing of keeps its kind and ids alone.
import {
  NOTIFICATIONS_DAYS_BEFORE_TODAY,
  NOTIFICATIONS_PAGE_SIZE,
  type NotificationGroup,
  type NotificationItem,
  type NotificationsListInput,
  type NotificationsListOutput,
  type NotificationsMarkAllReadOutput,
  type NotificationsMarkReadInput,
  type NotificationsMarkReadOutput,
  type NotificationsUnreadCountOutput,
} from '@ijazah/contracts';
import { localDateIn } from '@ijazah/time';
import { calendarDaysBefore } from '@ijazah/time/calendar';
import { z } from 'zod';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import { programmeEnabled } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type {
  centrePage,
  CentreRow,
  markAllReadOf,
  markOneRead,
  readAtOf,
  unreadOf,
} from './notification-centre.repository.js';

/** The centre's switch (SRS §3.14, DEC-142): 1 on, 0 off. */
export const NOTIFICATION_CENTRE_SETTING = 'notification_centre_enabled';

/** Where a refusal is told: ids and a reason (R-SEC-2). */
export interface CentreLog {
  info(fields: Readonly<Record<string, unknown>>, message: string): void;
}

export interface CentreCaller {
  readonly userId: string;
}

/** `notifications.*` as the router asks it (`AppServices.notifications`). */
export interface NotificationCentre {
  list(
    caller: CentreCaller,
    input: NotificationsListInput,
    log: CentreLog,
  ): Promise<NotificationsListOutput>;
  unreadCount(caller: CentreCaller, log: CentreLog): Promise<NotificationsUnreadCountOutput>;
  markRead(
    caller: CentreCaller,
    input: NotificationsMarkReadInput,
    log: CentreLog,
  ): Promise<NotificationsMarkReadOutput>;
  markAllRead(caller: CentreCaller, log: CentreLog): Promise<NotificationsMarkAllReadOutput>;
}

/** 002:T248: what a row says beside its kind and ids. */
export type CentreRowDetails = Pick<
  NotificationItem,
  'person' | 'track' | 'subject' | 'session' | 'move' | 'payBy' | 'purchase'
>;

/** 002:T248: a row of the page as its details are asked for: its ids, never its stored payload. */
export interface CentreRowIds {
  readonly notificationId: string;
  readonly kind: string;
  readonly createdAt: Date;
  readonly enrollmentId?: string | undefined;
  readonly sessionId?: string | undefined;
}

/** What the rules read and write, each on the call's transaction. */
export interface NotificationCentreStore {
  readonly centrePage: typeof centrePage;
  readonly unreadOf: typeof unreadOf;
  readonly readAtOf: typeof readAtOf;
  readonly markOneRead: typeof markOneRead;
  readonly markAllReadOf: typeof markAllReadOf;
  /** The account's zone; null for an account that is gone. */
  timezoneOf(tx: Transaction, userId: string): Promise<string | null>;
  /** The database's clock. */
  clock(tx: Transaction): Promise<Date>;
  /** 002:T248: the page's names and times, by notification, of what `viewerId` is a party of. */
  detailsOf(
    tx: Transaction,
    viewerId: string,
    rows: readonly CentreRowIds[],
    now: Date,
  ): Promise<ReadonlyMap<string, CentreRowDetails>>;
}

export interface NotificationCentreDependencies {
  readonly transactions: Transactions;
  readonly settings: SettingsReader;
  readonly store: NotificationCentreStore;
}

/** Whether the centre is turned on, read on every call; a missing row fails closed. */
export async function notificationCentreOn(settings: SettingsReader): Promise<boolean> {
  return (await settings.read(NOTIFICATION_CENTRE_SETTING, programmeEnabled)) === 1;
}

/** The group of an instant for a viewer in `timezone` whose now is `now`. */
export function groupOf(createdAt: Date, now: Date, timezone: string): NotificationGroup {
  const today = localDateIn(now, timezone);
  const day = localDateIn(createdAt, timezone);
  if (day >= today) return 'today';
  return day >= calendarDaysBefore(today, NOTIFICATIONS_DAYS_BEFORE_TODAY)
    ? 'last_7_days'
    : 'earlier';
}

/** A payload's identifier; anything that is not one is not told (R-HONEST-5). */
const identifier = z.uuid().optional().catch(undefined);
const storedPayload = z.object({ enrollment_id: identifier, session_id: identifier }).catch({});

/** The identifiers a stored row names. */
function idsOf(row: CentreRow): CentreRowIds {
  const { enrollment_id: enrollmentId, session_id: sessionId } = storedPayload.parse(row.payload);
  return {
    notificationId: row.id,
    kind: row.kind,
    createdAt: row.createdAt,
    enrollmentId,
    sessionId,
  };
}

function itemOf(
  row: CentreRow,
  { enrollmentId, sessionId }: CentreRowIds,
  details: CentreRowDetails | undefined,
  now: Date,
  timezone: string,
): NotificationItem {
  return {
    notificationId: row.id,
    kind: row.kind,
    group: groupOf(row.createdAt, now, timezone),
    read: row.readAt !== null,
    createdAt: row.createdAt.toISOString(),
    ...(enrollmentId === undefined ? {} : { enrollmentId }),
    ...(sessionId === undefined ? {} : { sessionId }),
    ...details,
  };
}

/** A refusal, logged once where it is decided: the ids and the reason only. */
function refusal(
  log: CentreLog,
  ids: Readonly<Record<string, string>>,
  errorCode: 'CONFLICT' | 'NOT_FOUND',
  reason: 'feature_off' | 'not_found',
): DomainError {
  log.info({ ...ids, errorCode, reason }, 'A notification centre call was refused');
  return markRefusalLogged(
    new DomainError(
      errorCode,
      undefined,
      reason === 'feature_off' ? { details: [{ path: 'cause', code: reason }] } : {},
    ),
  );
}

export function createCentre({
  transactions,
  settings,
  store,
}: NotificationCentreDependencies): NotificationCentre {
  /** The switch, before anything is read. */
  async function mustBeOn(userId: string, operation: string, log: CentreLog): Promise<void> {
    if (await notificationCentreOn(settings)) return;
    throw refusal(log, { userId, operation }, 'CONFLICT', 'feature_off');
  }

  return {
    list: async ({ userId }, { cursor }, log) => {
      const operation = 'notifications.list';
      await mustBeOn(userId, operation, log);
      return transactions.run(async (tx) => {
        const timezone = await store.timezoneOf(tx, userId);
        if (timezone === null) throw refusal(log, { userId, operation }, 'NOT_FOUND', 'not_found');
        // One row more than the page tells whether another follows.
        const take = NOTIFICATIONS_PAGE_SIZE + 1;
        const rows = await store.centrePage(tx, { userId, cursor, take });
        const now = await store.clock(tx);
        const page = rows
          .slice(0, NOTIFICATIONS_PAGE_SIZE)
          .map((row) => ({ row, ids: idsOf(row) }));
        const last = page.at(-1);
        const details = await store.detailsOf(
          tx,
          userId,
          page.map(({ ids }) => ids),
          now,
        );
        return {
          items: page.map(({ row, ids }) => itemOf(row, ids, details.get(row.id), now, timezone)),
          ...(rows.length > page.length && last !== undefined ? { nextCursor: last.row.id } : {}),
          timezone,
          answeredAt: now.toISOString(),
        };
      });
    },

    unreadCount: async ({ userId }, log) => {
      await mustBeOn(userId, 'notifications.unreadCount', log);
      return { unread: await transactions.run((tx) => store.unreadOf(tx, userId)) };
    },

    markRead: async ({ userId }, { notificationId }, log) => {
      const operation = 'notifications.markRead';
      await mustBeOn(userId, operation, log);
      return transactions.run(async (tx) => {
        await store.markOneRead(tx, userId, notificationId, await store.clock(tx));
        // Read after the mark, so a mark that waited on another answers the first one's instant.
        const readAt = await store.readAtOf(tx, userId, notificationId);
        if (readAt === undefined || readAt === null) {
          throw refusal(log, { userId, notificationId, operation }, 'NOT_FOUND', 'not_found');
        }
        return { notificationId, readAt: readAt.toISOString() };
      });
    },

    markAllRead: async ({ userId }, log) => {
      await mustBeOn(userId, 'notifications.markAllRead', log);
      return transactions.run(async (tx) => ({
        marked: await store.markAllReadOf(tx, userId, await store.clock(tx)),
      }));
    },
  };
}
