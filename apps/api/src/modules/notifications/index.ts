// PUBLIC ENTRY of the notifications module (T017). Other modules import this file and nothing below it (R-API-3).
//
// T005 of specs/005-certification (R-406): the writer the producers record on (handed to them by
// `main.ts`), and the store `deliver-notification` reads and marks (handed in by `worker.ts`).
import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Database } from '../../platform/db/prisma.repository.js';
import { transactionsOver } from '../../platform/db/transaction.repository.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  centrePage,
  markAllReadOf,
  markOneRead,
  readAtOf,
  unreadOf,
} from './notification-centre.repository.js';
import {
  createCentre,
  type NotificationCentre,
  type NotificationCentreStore,
} from './notification-centre.service.js';
import {
  NotificationWriter,
  type NotificationLog,
  type NotificationQueue,
} from './notification-writer.js';
import { NotificationsRepository, type NotificationDelivery } from './notifications.repository.js';

export {
  bodyKeyOf,
  NOTIFICATION_KINDS,
  NotificationWriter,
  titleKeyOf,
  type NotificationKind,
  type NotificationLog,
  type NotificationPayload,
  type NotificationQueue,
  type NotificationRecord,
} from './notification-writer.js';
export type { NotificationDelivery } from './notifications.repository.js';

/** The one writer of `notifications`, over this module's repository. */
export function createNotificationWriter({
  database,
  queue,
  log,
}: {
  readonly database: Pick<Database, 'notification'>;
  readonly queue: NotificationQueue;
  readonly log: NotificationLog;
}): NotificationWriter {
  return new NotificationWriter({ repository: new NotificationsRepository(database), queue, log });
}

/** What `deliver-notification` reads and marks, over this module's repository (R-API-6). */
export function createNotificationDeliveries(database: Pick<Database, 'notification'>): {
  find(notificationId: string): Promise<NotificationDelivery | null>;
  markPushed(notificationId: string, at: Date): Promise<void>;
} {
  const repository = new NotificationsRepository(database);
  return {
    find: (notificationId) => repository.find(notificationId),
    markPushed: (notificationId, at) => repository.markPushed(notificationId, at),
  };
}

// ---------------------------------------------------------------------------------------------
// 005:T017 (FR-619, FR-622; research R-407; SRS DEC-74): what `send-reminder` reads and writes, each
// on the sweep's transaction: the `session_reminders` rows of some sessions, one row written after
// its notification (the primary key refusing a second, so a rerun or a concurrent run records
// nothing), and a page of the notifications whose push was never marked, for the re-send.
export {
  insertSessionReminder,
  remindersOf,
  type SessionReminderKey,
  type SessionReminderRow,
  unpushedCreatedWithin,
} from './notifications.repository.js';

// ---------------------------------------------------------------------------------------------
// 005:T029 (FR-NOTIF-2, FR-632; SRS DEC-142): the notification centre, `notifications.*` of the user
// surface (`AppServices.notifications`), mounted by `app.router.ts`; `platform.publicConfig` answers its
// switch. The account's zone is identity's, handed in by `main.ts` (`accountTimezone`), so this module
// still imports no other. 002:T248 (SRS DEC-163): so are the rows' names and times (`detailsOf`),
// booking's `createNotificationDetails`.
export { notificationsRouter } from './notifications.router.js';
export {
  type CentreLog,
  type CentreRowDetails,
  type CentreRowIds,
  NOTIFICATION_CENTRE_SETTING,
  type NotificationCentre,
  notificationCentreOn,
} from './notification-centre.service.js';

/** The centre over the process's client and settings. */
export function createNotificationCentre({
  database,
  settings,
  timezoneOf,
  detailsOf,
}: {
  readonly database: Database;
  readonly settings: SettingsReader;
  readonly timezoneOf: NotificationCentreStore['timezoneOf'];
  readonly detailsOf: NotificationCentreStore['detailsOf'];
}): NotificationCentre {
  return createCentre({
    transactions: transactionsOver(database),
    settings,
    store: {
      centrePage,
      unreadOf,
      readAtOf,
      markOneRead,
      markAllReadOf,
      timezoneOf,
      detailsOf,
      clock: clockTimestamp,
    },
  });
}
