// 002:T248 (SRS DEC-163, FR-NOTIF-2 and 005 FR-632 as amended): the names and the times the rows of
// `notifications.list` say, built from the ids each row carries when the page is read. The push
// itself keeps carrying ids only (R-HONEST-5) and the stored row is unchanged: nothing here is
// written, and nothing here is logged.
//
// THE PORT. The notification centre declares `detailsOf` and imports no module; `main.ts` binds this
// reader to it (as it binds identity's zone), since booking already reads sessions, catalog and
// identity through their entries, and booking imports nothing of notifications: no cycle.
//
// WHOSE. A session or an enrollment is read by the viewer together (`notifiedSessionsOf`,
// `notifiedEnrollmentsOf`), so an id that is not the viewer's own yields nothing, like one that does
// not exist, and the row keeps the kind's fixed words. A kind this file does not know yields nothing.
//
// THE COUNT OF READS. One statement each for the page's sessions, enrollments, parties, subjects, move
// requests and first sessions, whatever the page's length; none for what no row of the page needs.
//
// THE PERSON is the enrollment's other party: his name, with his gender for the title before a
// teacher's name; `deleted` with no name for an account deleted (FR-141 erased it); no name and not
// deleted once an administrator's correction left the two of different genders (005:T044).
//
// THE MOVE REQUEST'S ROW names its own request, not merely the session's latest: the last one sent
// before the row was written, by the other party on `cancellation_requested`, by the viewer on its
// answer's two kinds. `answerBy` («رُدّ قبل…») is told only while the viewer may still answer: the
// request pending, its session scheduled, and before the lapse by sessions' own rule
// (`moveRequestLapsesAt`), the instant the answer is refused from.
//
// PAY BEFORE («ادفع قبل…») is told only while the payment may still be made: the hold of an enrollment
// awaiting its payment, or the rest of a programme offered, before its end; never for a teacher
// suspended, banned or deleted, nor for a pair of two genders, whose payment is refused.
//
// WHAT WAS BOUGHT (`purchase`) is told of a package only. A programme is paid in more than one order
// and the row names none of them, so its count and first session would be another order's.
import type { NotificationItem } from '@ijazah/contracts';
import { z } from 'zod';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { subjectSummariesOf } from '../catalog/index.js';
import { type SessionPartyRecord, sessionPartiesOf } from '../identity/index.js';
import {
  firstSessionStartsAmong,
  moveRequestLapsesAt,
  moveRequestsAmong,
  type NotifiedMoveRequestRow,
  notifiedSessionsOf,
  type NotifiedSessionRow,
  requestedStartOf,
} from '../sessions/index.js';
import { MOVE_REQUEST_NOTICE_SETTING } from './enrollment-lists.service.js';
import {
  type NotifiedEnrollmentRow,
  notifiedEnrollmentsOf,
} from './notification-details.repository.js';

/** A row of the page as the details are read for it. */
export interface NotifiedRow {
  readonly notificationId: string;
  readonly kind: string;
  readonly createdAt: Date;
  readonly enrollmentId?: string | undefined;
  readonly sessionId?: string | undefined;
}

/** What a row says beside its kind, every part optional (`notificationItem`). */
export type NotificationDetails = Pick<
  NotificationItem,
  'person' | 'track' | 'subject' | 'session' | 'move' | 'payBy' | 'purchase'
>;

/** The reads, each on the caller's transaction; a spec stands them in. */
export interface NotificationDetailsStore {
  readonly sessionsOf: typeof notifiedSessionsOf;
  readonly enrollmentsOf: typeof notifiedEnrollmentsOf;
  readonly partiesOf: typeof sessionPartiesOf;
  readonly subjectsOf: typeof subjectSummariesOf;
  readonly moveRequestsOf: typeof moveRequestsAmong;
  readonly firstSessionsOf: typeof firstSessionStartsAmong;
}

export const notificationDetailsStore: NotificationDetailsStore = {
  sessionsOf: notifiedSessionsOf,
  enrollmentsOf: notifiedEnrollmentsOf,
  partiesOf: sessionPartiesOf,
  subjectsOf: subjectSummariesOf,
  moveRequestsOf: moveRequestsAmong,
  firstSessionsOf: firstSessionStartsAmong,
};

/** Who sent the request a move row is about, seen from the row's own reader. */
const MOVE_KINDS: ReadonlyMap<string, 'other' | 'viewer'> = new Map([
  ['cancellation_requested', 'other'],
  ['cancellation_request_accepted', 'viewer'],
  ['cancellation_request_declined', 'viewer'],
]);

/** The kinds a deadline to pay follows. */
const PAYABLE_KINDS: ReadonlySet<string> = new Set([
  'payment_failed',
  'programme_offer_received',
  // 005:T054 (SRS DEC-201): an opened renewal.
  'renewal_opened',
]);

const PURCHASE_KIND = 'payment_confirmed';

/** The kinds a row says more of; any other keeps its fixed words. */
const TOLD_KINDS: ReadonlySet<string> = new Set([
  ...MOVE_KINDS.keys(),
  ...PAYABLE_KINDS,
  PURCHASE_KIND,
  'session_reminder',
  'payment_expired',
  'certificate_name_requested',
  // 006:T079 (SRS DEC-183): the teacher's two of an awaited offer, naming the student.
  'programme_offer_requested',
  'programme_offer_late',
  // 005:T053 (SRS DEC-194): the session a make-up is owed for, the make-up booked, the changed one.
  'makeup_proposed',
  'makeup_booked',
  'session_time_changed',
  // 005:T054 (SRS DEC-201): a weekly-time request, naming who sent it.
  'time_request_received',
]);

const wholeHours = z.int().positive();

const unique = (ids: readonly (string | undefined)[]): string[] => [
  ...new Set(ids.filter((id) => id !== undefined)),
];

/** The enrollment's other party as the viewer reads it, and whether a payment to it may stand. */
function personOf(
  row: NotifiedEnrollmentRow,
  viewerId: string,
  parties: ReadonlyMap<string, SessionPartyRecord>,
): { readonly person: NonNullable<NotificationDetails['person']>; readonly stands: boolean } {
  const isStudent = row.studentUserId === viewerId;
  const role = isStudent ? 'teacher' : 'student';
  const other = parties.get(isStudent ? row.teacherUserId : row.studentUserId);
  if (other === undefined) {
    return { person: { role, displayNameOrNull: null, deleted: true }, stands: false };
  }
  const own = parties.get(viewerId)?.gender;
  if (own !== undefined && own !== other.gender) {
    return { person: { role, displayNameOrNull: null, deleted: false }, stands: false };
  }
  return {
    person: { role, displayNameOrNull: other.displayName, deleted: false, gender: other.gender },
    stands: other.accountStatus !== 'suspended' && other.accountStatus !== 'banned',
  };
}

/** The request the row is about: the last one its sender sent before the row was written. */
function requestOf(
  row: NotifiedRow,
  sentBy: 'other' | 'viewer',
  viewerId: string,
  requests: readonly NotifiedMoveRequestRow[],
): NotifiedMoveRequestRow | undefined {
  return requests.findLast(
    (request) =>
      request.sessionId === row.sessionId &&
      (request.requestedByUserId === viewerId) === (sentBy === 'viewer') &&
      request.createdAt.getTime() <= row.createdAt.getTime(),
  );
}

/** Until when the enrollment may still be paid; null once it may not. */
function payableUntil(row: NotifiedEnrollmentRow, now: Date): Date | null {
  const until =
    row.status === 'pending_payment'
      ? row.heldUntil
      : row.status === 'confirmed' && row.programme?.state === 'offered'
        ? row.programme.payByAt
        : null;
  return until !== null && until.getTime() > now.getTime() ? until : null;
}

export interface NotificationDetailsReader {
  /** The details of the viewer's own rows, by notification; a row that says no more is absent. */
  detailsOf(
    tx: Transaction,
    viewerId: string,
    rows: readonly NotifiedRow[],
    now: Date,
  ): Promise<ReadonlyMap<string, NotificationDetails>>;
}

export function createNotificationDetails({
  settings,
  store = notificationDetailsStore,
}: {
  readonly settings: SettingsReader;
  readonly store?: NotificationDetailsStore;
}): NotificationDetailsReader {
  return {
    detailsOf: async (tx, viewerId, page, now) => {
      const rows = page.filter(({ kind }) => TOLD_KINDS.has(kind));
      if (rows.length === 0) return new Map();
      // One query at a time on the one transaction.
      const sessions = new Map(
        (await store.sessionsOf(tx, viewerId, unique(rows.map((row) => row.sessionId)))).map(
          (session): [string, NotifiedSessionRow] => [session.id, session],
        ),
      );
      const sessionOf = (row: NotifiedRow) =>
        row.sessionId === undefined ? undefined : sessions.get(row.sessionId);
      /** The session's own enrollment, else the one the row names. */
      const enrollmentIdOf = (row: NotifiedRow) => sessionOf(row)?.enrollmentId ?? row.enrollmentId;

      const enrollments = new Map(
        (await store.enrollmentsOf(tx, viewerId, unique(rows.map(enrollmentIdOf)))).map(
          (enrollment): [string, NotifiedEnrollmentRow] => [enrollment.id, enrollment],
        ),
      );
      if (enrollments.size === 0) return new Map();
      const read = [...enrollments.values()];
      const parties = await store.partiesOf(
        tx,
        unique(read.flatMap((row) => [row.studentUserId, row.teacherUserId])),
      );
      const subjects = await store.subjectsOf(tx, unique(read.map((row) => row.subjectId)));
      const requests = await store.moveRequestsOf(
        tx,
        unique(rows.map((row) => (MOVE_KINDS.has(row.kind) ? sessionOf(row)?.id : undefined))),
      );
      const isBought = ({ kind }: NotifiedRow, enrollment: NotifiedEnrollmentRow) =>
        kind === PURCHASE_KIND && enrollment.programme === null;
      const firsts = await store.firstSessionsOf(
        tx,
        unique(
          rows.map((row) => {
            const enrollment = enrollments.get(enrollmentIdOf(row) ?? '');
            return enrollment !== undefined && isBought(row, enrollment)
              ? enrollment.id
              : undefined;
          }),
        ),
      );
      const isAnswered = (row: NotifiedRow, request: NotifiedMoveRequestRow | undefined) =>
        MOVE_KINDS.get(row.kind) !== 'other' ||
        request?.status !== 'pending' ||
        sessionOf(row)?.scheduled !== true;
      const requestFor = (row: NotifiedRow) => {
        const sentBy = MOVE_KINDS.get(row.kind);
        return sentBy === undefined ? undefined : requestOf(row, sentBy, viewerId, requests);
      };
      // Read only while a request of the page may still be answered (R-MONEY-12).
      const noticeHours = rows.some((row) => !isAnswered(row, requestFor(row)))
        ? await settings.read(MOVE_REQUEST_NOTICE_SETTING, wholeHours)
        : null;

      const moveOf = (
        row: NotifiedRow,
        session: NotifiedSessionRow,
      ): NotificationDetails['move'] => {
        if (!MOVE_KINDS.has(row.kind)) return undefined;
        const request = requestFor(row);
        const to = request === undefined ? null : requestedStartOf(request.requested);
        const lapsesAt =
          noticeHours === null || isAnswered(row, request)
            ? null
            : moveRequestLapsesAt(session.startsAt, to, noticeHours);
        return {
          from: session.startsAt.toISOString(),
          ...(to === null ? {} : { to: to.toISOString() }),
          ...(lapsesAt === null || lapsesAt.getTime() <= now.getTime()
            ? {}
            : { answerBy: lapsesAt.toISOString() }),
        };
      };

      return new Map(
        rows.flatMap((row): [string, NotificationDetails][] => {
          const enrollment = enrollments.get(enrollmentIdOf(row) ?? '');
          if (enrollment === undefined) return [];
          const { person, stands } = personOf(enrollment, viewerId, parties);
          const subject = subjects.get(enrollment.subjectId);
          const session = sessionOf(row);
          const move = session === undefined ? undefined : moveOf(row, session);
          const payBy =
            stands && PAYABLE_KINDS.has(row.kind) ? payableUntil(enrollment, now) : null;
          const first = firsts.get(enrollment.id);
          return [
            [
              row.notificationId,
              {
                person,
                track: enrollment.track,
                ...(subject === undefined ? {} : { subject }),
                ...(session === undefined
                  ? {}
                  : {
                      session: {
                        startsAt: session.startsAt.toISOString(),
                        scheduled: session.scheduled,
                      },
                    }),
                ...(move === undefined ? {} : { move }),
                ...(payBy === null ? {} : { payBy: payBy.toISOString() }),
                ...(isBought(row, enrollment)
                  ? {
                      purchase: {
                        sessionCount: enrollment.sessionCount,
                        weeklyTimes: enrollment.weeklyTimes,
                        ...(first === undefined
                          ? {}
                          : { firstSessionStartsAt: first.toISOString() }),
                      },
                    }
                  : {}),
              },
            ],
          ];
        }),
      );
    },
  };
}
