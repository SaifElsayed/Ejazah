// T029 of specs/005-certification (FR-NOTIF-2, FR-632; SRS DEC-142): the `notifications` namespace of
// the user surface, the notification centre: the caller's own rows, their unread count and their
// read marks.
//
// The caller names nobody (R-GENDER-4): every procedure answers the signed-in account's own rows, and
// a row of another account answers `NOT_FOUND` as one that does not exist. A row carries its kind,
// its instants and the identifiers its screen opens by, never a title or any free text (R-HONEST-5):
// the phone writes the kind's words in the person's language (FR-NOTIF-3). The kind is a plain
// string, so an app that does not know a later release's kind still lists the row. Additive only once
// merged (R-API-9).
//
// 002:T248 (SRS DEC-163; was «never a name»): a row also answers what its words name, the other
// person, the track and subject and the times, built from its ids when the page is read and only from
// a session or an enrollment the caller is a party of. Each is optional: a row with none (a kind the
// server does not know, an id that is not the caller's) keeps the kind's fixed words. The push itself
// still carries ids only (R-HONEST-5).
import { z } from 'zod';

import { subjectSummary } from './catalog.js';
import { emptyInput } from './empty-input.js';
import { gender, role } from './onboarding.js';
import { packageTrack } from './packages.js';

/** A full page of the list (the owner's count; FR-632). */
export const NOTIFICATIONS_PAGE_SIZE = 20;

/** The calendar days before today that «آخر 7 أيام» holds; with today they are 7 (FR-632, SRS DEC-142). */
export const NOTIFICATIONS_DAYS_BEFORE_TODAY = 6;

/** Where a row falls in the viewer's own zone: today, the 6 calendar days before it, or earlier. */
export const notificationGroup = z.enum(['today', 'last_7_days', 'earlier']);

/** 002:T248: the enrollment's other party, as the row names him. */
export const notificationPerson = z.object({
  /** Which party he is: the caller's teacher, or the caller's student. */
  role,
  /** His name; null for a deleted account, and once a correction left the two of different genders. */
  displayNameOrNull: z.string().nullable(),
  /** The account was deleted: «معلم محذوف» or «طالب محذوف», by `role`. */
  deleted: z.boolean(),
  /** For the title before a teacher's name; absent when no name is told. */
  gender: gender.optional(),
});

/** 002:T248: the session the row is about. */
export const notificationSession = z.object({
  startsAt: z.iso.datetime(),
  /** Still planned: false once it was held, missed, postponed, moved or cancelled. */
  scheduled: z.boolean(),
});

/** 002:T248: the move request the row is about. */
export const notificationMove = z.object({
  /** The session's own time. */
  from: z.iso.datetime(),
  /** The time asked for; absent on a teacher's request until the student picks one. */
  to: z.iso.datetime().optional(),
  /** «رُدّ قبل…»: only while the caller may still answer the request. */
  answerBy: z.iso.datetime().optional(),
});

/** 002:T248: the package a `payment_confirmed` row is about; absent for a programme. */
export const notificationPurchase = z.object({
  sessionCount: z.int().positive(),
  /** Its weekly times: «كل يوم السبت» is true of one only. */
  weeklyTimes: z.int().positive(),
  /** The first session's time, which gives the weekday, the hour and the date. */
  firstSessionStartsAt: z.iso.datetime().optional(),
});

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
  person: notificationPerson.optional(),
  track: packageTrack.optional(),
  subject: subjectSummary.optional(),
  session: notificationSession.optional(),
  /** On the three kinds of a move request. */
  move: notificationMove.optional(),
  /**
   * «ادفع قبل…», on `payment_failed`, `programme_offer_received` and 005:T054's `renewal_opened`: only
   * while still payable.
   */
  payBy: z.iso.datetime().optional(),
  purchase: notificationPurchase.optional(),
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
