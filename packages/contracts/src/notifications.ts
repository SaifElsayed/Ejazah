// T029 of specs/005-certification (FR-NOTIF-2, FR-632; SRS DEC-142): the `notifications` namespace of
// the user surface, the notification centre: the caller's own rows, their unread count and their
// read marks.
//
// The caller names nobody (R-GENDER-4): every procedure answers the signed-in account's own rows, and
// a row of another account answers `NOT_FOUND` as one that does not exist. A row carries its kind,
// its instants and the identifiers its screen opens by, never a title, a name or any free text
// (R-HONEST-5): the phone writes the kind's fixed words in the person's language (FR-NOTIF-3). The
// kind is a plain string, so an app that does not know a later release's kind still lists the row.
// Additive only once merged (R-API-9).
import { z } from 'zod';

import { emptyInput } from './empty-input.js';

/** A full page of the list (the owner's count; FR-632). */
export const NOTIFICATIONS_PAGE_SIZE = 20;

/** The calendar days before today that «آخر 7 أيام» holds; with today they are 7 (FR-632, SRS DEC-142). */
export const NOTIFICATIONS_DAYS_BEFORE_TODAY = 6;

/** Where a row falls in the viewer's own zone: today, the 6 calendar days before it, or earlier. */
export const notificationGroup = z.enum(['today', 'last_7_days', 'earlier']);

/** One notification of the caller's. */
export const notificationItem = z.object({
  notificationId: z.uuid(),
  /** A member of `notification_type`; one the app does not know is still listed. */
  kind: z.string(),
  group: notificationGroup,
  read: z.boolean(),
  createdAt: z.iso.datetime(),
  /** What the row opens: the session when it names one, else the enrollment. */
  enrollmentId: z.uuid().optional(),
  sessionId: z.uuid().optional(),
});

/** A page of the caller's notifications, newest first, after the one `cursor` names. */
export const notificationsListInput = z.object({ cursor: z.uuid().optional() }).strict();

export const notificationsListOutput = z.object({
  items: z.array(notificationItem),
  /** While older ones follow. */
  nextCursor: z.uuid().optional(),
  /** The caller's zone, the one the groups were taken in. */
  timezone: z.string(),
  /** The server's instant of the answer, which «منذ ساعة» is counted to. */
  answeredAt: z.iso.datetime(),
});

export const notificationsUnreadCountInput = emptyInput;

export const notificationsUnreadCountOutput = z.object({ unread: z.int().nonnegative() });

/** The row the person opened. Not keyed: a second mark keeps the first one's instant. */
export const notificationsMarkReadInput = z.object({ notificationId: z.uuid() }).strict();

export const notificationsMarkReadOutput = z.object({
  notificationId: z.uuid(),
  readAt: z.iso.datetime(),
});

export const notificationsMarkAllReadInput = emptyInput;

/** How many rows turned read: 0 when none was unread. */
export const notificationsMarkAllReadOutput = z.object({ marked: z.int().nonnegative() });

export type NotificationGroup = z.infer<typeof notificationGroup>;
export type NotificationItem = z.infer<typeof notificationItem>;
export type NotificationsListInput = z.infer<typeof notificationsListInput>;
export type NotificationsListOutput = z.infer<typeof notificationsListOutput>;
export type NotificationsUnreadCountOutput = z.infer<typeof notificationsUnreadCountOutput>;
export type NotificationsMarkReadInput = z.infer<typeof notificationsMarkReadInput>;
export type NotificationsMarkReadOutput = z.infer<typeof notificationsMarkReadOutput>;
export type NotificationsMarkAllReadOutput = z.infer<typeof notificationsMarkAllReadOutput>;
