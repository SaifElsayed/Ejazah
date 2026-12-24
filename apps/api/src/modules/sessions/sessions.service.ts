// T011 of specs/004-sessions: `sessions.get` and `sessions.join` (FR-431, FR-432, FR-434, FR-435,
// FR-436, FR-482, FR-494, FR-499; R-GENDER-7, R-SESS-5, R-HONEST-4, R-SEC-2; contracts/app-surface.md,
// "`sessions`"; contracts/kernel.md, the `sessions.join` row).
//
// WHO MAY READ OR JOIN (FR-432, R-GENDER-2). The caller's own id finds the session together with its
// party, so another person's session and a nonexistent one answer the same `NOT_FOUND`. The two
// accounts are then read from identity's records, and a counterparty of the other gender answers
// that `NOT_FOUND` too: the server's record, never the caller's session or input (R-GENDER-4). A
// deleted counterparty has no record to compare and is named by the stand-in, as T007 names a
// deleted party (`{ displayName: null, deleted: true }`, FR-426).
//
// THE READ (FR-434, FR-494). One read transaction, no lock: the session's local date, local start
// and zone beside its instants, its length from the enrollment's snapshot through `EnrollmentSide`
// (FR-424; sessions reads no booking table), the join period, and the counterparty's display name
// and nothing else of them (R-HONEST-4): no date of birth, minor flag, document or dispute history is
// read. `cancellation`, `remedy`, `dispute`, `canRaiseDispute` and `disputeClosesAt` are T021's,
// T028's and T026's. T021: `cancellation` is the session's latest request, read on the same
// transaction, a stored `pending` answered `expired` from the start and once the session is no
// longer `scheduled` (`cancellation.service.ts`, `cancellationViewOf`). T026 (joined at B37's
// integration, after T021's): `dispute`, `canRaiseDispute` and `disputeClosesAt` for the caller, read
// on the same transaction through the dispute view (`dispute-view.ts`), with no lock. T028: `remedy`,
// the session's remedy read on the same transaction (`remedy-offer.view.ts`), its proposal at the
// enrollment's slot's local start (catalog's entry) in the enrollment's zone; a lapsed one is absent.
// T065: `counterpartyInRoom`, the counterparty's presence by R-304's per-connection rule over the
// recorded participant events (`participant-events.repository.ts`, `inRoomOf`), on the same
// transaction with no lock and no provider call; a hint, never a decision.
//
// T021: `sessions.cancellation.request` and `.answer` are `cancellation.service.ts`', composed here
// so the surface reaches them as `services.sessions.cancellation`. T031: `sessions.remedy.*` are
// `remedy.service.ts`', composed here as `services.sessions.remedy`, over the same transactions,
// idempotency, enrollment side and clock. 003:T112: `sessions.postpone` is `postponement.service.ts`',
// composed here as `services.sessions.postpone`, over the same idempotency, enrollment side, settings,
// offer and clock.
//
// THE JOIN (FR-431, FR-432, FR-482, R-SESS-5; kernel.md, the `sessions.join` row: `users` (both, one
// call) only, no `sessions` row locked and none written). The session is read once to learn its
// parties, both accounts are locked in one `lockRows(tx, 'users', …)` call, and the session and both
// accounts are read again under the locks (T005's rule 1), so a suspension, a ban, a revocation or
// a gender correction committed before the lock is what the join reads (K2). Then, in this order:
// the other gender `NOT_FOUND`; either account not active, deleted, or the teacher's approval not
// standing `ACCOUNT_RESTRICTED` (no details: which party it is stays the server's); a session no
// longer `scheduled` `SESSION_NOT_SCHEDULED`; before `startsAt − early_join_lead_minutes`
// `JOIN_NOT_OPEN` with `opensAt`; from `endsAt` `JOIN_CLOSED`. Each refusal throws inside the
// transaction, which rolls back, and writes one info line with the session's and the caller's ids,
// the code and the reason, nothing else, its error marked «logged» (`markRefusalLogged`) so the
// handler's one-place refusal log writes no second line (PR #130's review, Minor 4). The transaction writes nothing: no attendance, no
// `provider_room_id` (the room is named for the session's id; M1).
//
// After the commit, never holding a lock across a provider call: `createRoom` with the timeouts the
// settings `video_empty_timeout_seconds` and `video_departure_timeout_seconds` give (idempotent: a
// rejoin finds the room), then `createSessionToken` bound to the session and the caller until the
// scheduled end (R-GENDER-7, R-302). A rejoin is the same call again (FR-435). The token and its
// credential are answered and never logged: the one line an issued token writes is the two ids.
// 004:T084 (SRS DEC-102, NFR-SEC-13): the answer also carries the session's media key, which the
// port minted with the token (`video.port.ts`, `mediaKeyOf`), only to the party the checks above
// admitted; it is never logged, audited, published, pushed or stored (the join is not keyed).
//
// THE FAILURE'S RECORD (004:T084; SRS DEC-105, FR-ADMIN-20 (a); the note under T084, (3), Q-5 (a)):
// `sessions.encryptionFailed`, a participant's phone that could not set the session's media key or
// turn its encryption on. FR-SESS-2's checks as the join makes them: a non-party and a nonexistent
// session, and a counterparty of the other gender, answer one NOT_FOUND, each with its one refusal
// line, and nothing is written. One transaction: the session read once for its parties, both accounts
// locked in one call in id order, then the enrollment (`session-events.repository.ts`: a
// `session_events` insert always takes it, contracts/kernel.md's general rule), the session and the
// parties read again under the locks; then one `encryption_failed` row naming the caller's side,
// `party`, and the database's instant, nothing else. After the commit, one line of the two ids and a
// reason code. The session is evaluated as today: nothing else reads the row but the monitor.
import type {
  SessionsEncryptionFailedInput,
  SessionsGetInput,
  SessionsGetOutput,
  SessionsJoinInput,
  SessionsJoinOutput,
} from '@ijazah/contracts';
import { addMinutes, calendarDateOf } from '@ijazah/time';
import { z } from 'zod';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import {
  DomainError,
  type ErrorCode,
  type FieldIssue,
} from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { VideoPort } from '../../platform/ports/video/video.port.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { readSlot } from '../catalog/index.js';
import { sessionPartiesOf } from '../identity/index.js';
import { type AbsenceComplaint, createAbsenceComplaint } from './absence-complaint.service.js';
import { type CancellationRequestRow, latestRequestOf } from './cancellation.repository.js';
import { attendanceStandingOf } from './attendance.rules.js';
import {
  type CancellationNotices,
  type CancellationServices,
  type CancellationStore,
  cancellationViewOf,
  createCancellationServices,
} from './cancellation.service.js';
import {
  createDisputeRaise,
  type DisputeRaise,
  type DisputeRaiseStore,
} from './dispute-raise.service.js';
import { createDisputeView, type DisputeView } from './dispute-view.js';
import type { EnrollmentSide, EnrollmentTerms } from './enrollment-side.port.js';
import { attendanceEventsOf } from './evaluation.repository.js';
import { attendanceSettingsOf } from './evaluation.service.js';
import type { MakeupNotices } from './makeup-notices.js';
import { createMakeupOccurrences, type MoveOccurrences } from './makeup-options.js';
import { MOVE_REQUEST_NOTICE_SETTING, moveRequestHours } from './move-request.js';
import { inRoomOf } from './participant-events.repository.js';
import { postponementsAmong } from './postponement.repository.js';
import {
  createPostponement,
  type Postponement,
  type PostponementStore,
} from './postponement.service.js';
import { type RemedyViewRow, remedyViewRowOf } from './remedy-offer.repository.js';
import { createRemedyOffer, type RemedyOffer } from './remedy-offer.service.js';
import {
  type AssessmentNotHeld,
  type AssessmentNotHeldStore,
  assessmentNotHeldStore,
  createAssessmentNotHeld,
  notHeldAgreedOf,
  notHeldClaimOpenOf,
  readClaimHours,
  waitingClaimOf,
} from './assessment-not-held.service.js';
import { readAnswerHours } from './not-held-deadline.js';
import { remedyViewOf } from './remedy-offer.view.js';
import { heldTimesOf, weeklyTimeOn, weeklyTimesOf } from './remedy-weekly-times.js';
import { createRemedyServices, type RemedyServices, type RemedyStore } from './remedy.service.js';
import {
  lockEventsEnrollment,
  recordSessionEvents,
  type SessionEventRecord,
} from './session-events.repository.js';
import { lockSessionParties, type PartySessionRow, sessionOfParty } from './sessions.repository.js';

/** Minutes before a session's start its join opens (FR-431; SRS §3.14). */
export const EARLY_JOIN_LEAD_SETTING = 'early_join_lead_minutes';
/** Seconds a room waits for its first participant (R-302). */
export const VIDEO_EMPTY_TIMEOUT_SETTING = 'video_empty_timeout_seconds';
/** Seconds a room waits after its last participant leaves (R-302). */
export const VIDEO_DEPARTURE_TIMEOUT_SETTING = 'video_departure_timeout_seconds';

const wholeMinutes = z.int().nonnegative();
const positiveSeconds = z.int().positive();

/** The account's standing (ERD §2, `users.account_status`). */
export type PartyAccountStatus = 'active' | 'suspended' | 'verification_required' | 'banned';

/** What the server's records say of one live party of a session (FR-432). */
export interface PartyStanding {
  readonly gender: 'male' | 'female';
  readonly accountStatus: PartyAccountStatus;
  /** Whether the account's teacher approval stands (`verification_status = 'approved'`). */
  readonly teacherApproved: boolean;
  readonly displayName: string;
}

/** What the session read and the join read, each on the caller's transaction; faked in a spec. */
export interface SessionsStore {
  /** The session when `userId` is one of its two parties, else null; no lock. */
  sessionOfParty(
    tx: Transaction,
    sessionId: string,
    userId: string,
  ): Promise<PartySessionRow | null>;
  /** Both accounts, `FOR UPDATE`, in one call (kernel.md, the `sessions.join` row). */
  lockAccounts(tx: Transaction, userIds: readonly string[]): Promise<void>;
  /** The live accounts of `userIds` from identity's records; a deleted one is absent. */
  partiesOf(
    tx: Transaction,
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, PartyStanding>>;
  /** T021: the session's latest cancellation request, whatever its status, else null; no lock. */
  latestCancellationOf(tx: Transaction, sessionId: string): Promise<CancellationRequestRow | null>;
  /** T028: the session's remedy with its booked make-up, else null; no lock. */
  remedyOf(tx: Transaction, sessionId: string): Promise<RemedyViewRow | null>;
  /** T028: the enrollment's slot's local start, `HH:MM:SS` (catalog's entry). */
  slotOf(
    tx: Transaction,
    slotId: string,
  ): Promise<{ readonly startTimeLocal: string; readonly dayOfWeek: number } | null>;
  /** 003:T112: of `sessionIds`, the postponement that moved each; no lock. */
  postponementsOf(
    tx: Transaction,
    sessionIds: readonly string[],
  ): Promise<ReadonlyMap<string, NonNullable<SessionsGetOutput['postponement']>>>;
  /** 004:T084: the session's enrollment, `FOR UPDATE`, before its event is recorded. */
  lockEnrollment(tx: Transaction, enrollmentId: string): Promise<void>;
  /** 004:T084: the events, one row each, on the caller's transaction. */
  recordEvents(tx: Transaction, events: readonly SessionEventRecord[]): Promise<void>;
}

/** The store over this module's reads and lock and identity's accounts (R-API-6), as `main.ts` binds it. */
export const sessionsStore: SessionsStore = {
  sessionOfParty,
  lockAccounts: lockSessionParties,
  partiesOf: sessionPartiesOf,
  latestCancellationOf: latestRequestOf,
  remedyOf: remedyViewRowOf,
  slotOf: readSlot,
  lockEnrollment: lockEventsEnrollment,
  recordEvents: recordSessionEvents,
  postponementsOf: postponementsAmong,
};

/** The person asking, from the server-held session. */
export interface SessionsCaller {
  readonly userId: string;
}

/** `sessions.get` and `sessions.join`, each one transaction on the process's client. */
export interface SessionsServices extends DisputeRaise {
  get(caller: SessionsCaller, input: SessionsGetInput, log: Logger): Promise<SessionsGetOutput>;
  join(caller: SessionsCaller, input: SessionsJoinInput, log: Logger): Promise<SessionsJoinOutput>;
  /** T021: `sessions.cancellation.request` and `.answer`. */
  readonly cancellation: CancellationServices;
  /** T031: `sessions.remedy.choose`, `.accept`, `.counterOptions` and `.counter`; T032 `.answerCounter`. */
  readonly remedy: RemedyServices;
  /** T060: `sessions.complaint.raise`, the student's complaint of the teacher's absence. */
  readonly complaint: AbsenceComplaint;
  /** 003:T112: `sessions.postpone`, a party's one-week postponement. */
  readonly postpone: Postponement['postpone'];
  /** 002:T247: `sessions.assessmentPostponeOptions`, the times the assessment's postponement offers. */
  readonly assessmentPostponeOptions: Postponement['options'];
  /** 006:T029: `sessions.assessmentNotHeld.claim` and `.answer`. */
  readonly assessmentNotHeld: AssessmentNotHeld;
  /** 004:T084: `sessions.encryptionFailed`, a participant's phone that could not encrypt. */
  encryptionFailed(
    caller: SessionsCaller,
    input: SessionsEncryptionFailedInput,
    log: Logger,
  ): Promise<void>;
}

export interface SessionsDependencies {
  readonly transactions: Transactions;
  readonly settings: SettingsReader;
  readonly video: VideoPort;
  readonly enrollmentSide: EnrollmentSide;
  readonly store: SessionsStore;
  /**
   * The kernel's idempotency, which keys `sessions.cancellation.request` (T021) and runs
   * `sessions.dispute.raise` in its transaction (T026).
   */
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run' | 'runOn'>;
  /** T021: the cancellation's store; the module's unless a spec fakes it. */
  readonly cancellationStore?: CancellationStore;
  /** 004:T090: the move request's occurrences; the module's unless a spec fakes them. */
  readonly cancellationOccurrences?: MoveOccurrences;
  /**
   * 005:T016: where a cancellation request and its answer record their push (FR-619), bound by
   * `main.ts` to the notifications module's `NotificationWriter`; since T111 (SRS DEC-194) a make-up's
   * and a changed time's too.
   */
  readonly notifications: CancellationNotices & MakeupNotices;
  /** T026: the raise's store; `disputeRaiseStore` unless a spec narrows it. */
  readonly disputeStore?: DisputeRaiseStore;
  /** T026: `sessions.get`'s dispute fields; `createDisputeView({ settings })` unless a spec fakes it. */
  readonly disputeView?: DisputeView;
  readonly now?: () => Date;
  /** `sessions.get`'s `cancellation` read at the database's clock (`clockTimestamp`), as decided. */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  /**
   * T028: the offer an accepted cancellation makes on its transaction;
   * `createRemedyOffer({ enrollments: enrollmentSide, settings, log })` unless a spec fakes it.
   */
  readonly remedyOffer?: Pick<RemedyOffer, 'offerLocked'>;
  /**
   * R3 PR #174 r1 (B nit 2): the process's logger, bound by `main.ts`, so the default offer writes
   * its no-free-time warn line at the first attempt (`remedy-offer.service.ts`).
   */
  readonly log?: Pick<Logger, 'warn'>;
  /** T031: the remedy procedures' store; `remedyStore` unless a spec narrows it. */
  readonly remedyStore?: RemedyStore;
  /**
   * T065: whether a person is in the session's room by the recorded participant events, on the
   * read's transaction with no lock; `inRoomOf` (`participant-events.repository.ts`) unless a spec
   * fakes it.
   */
  readonly inRoom?: (tx: Transaction, sessionId: string, userId: string) => Promise<boolean>;
  /** T109: the session's recorded events, as the evaluation reads them, unless a spec fakes them. */
  readonly attendanceEvents?: typeof attendanceEventsOf;
  /** 003:T112: the postponement's store; `postponementStore` unless a spec fakes it. */
  readonly postponementStore?: PostponementStore;
  /**
   * B-FA lane k (006:T029; Q-p10 (a)): the claim's own reads `sessions.get`'s `notHeldClaimOpen`
   * takes (the assessment's chain, an open dispute); the claim's store unless a spec fakes them.
   */
  readonly notHeldReads?: Pick<AssessmentNotHeldStore, 'chainOf' | 'disputeOpenOn'>;
}

/** Why a read or a join was refused, as its one log line names it. */
type RefusalReason =
  | 'not_a_party'
  | 'gender_differs'
  | 'party_not_active'
  | 'teacher_not_approved'
  | 'not_scheduled'
  | 'before_open'
  | 'after_end';

/** The seconds a `time` column's local time carries, which the contract's `HH:MM` leaves out. */
const SECONDS = ':00';

/** The line a refusal writes, by what was refused (T084 adds the failure's report). */
const REFUSED = {
  readOrJoin: 'A session read or join was refused',
  encryptionFailure: 'A report that a session could not be encrypted was refused',
} as const;

/**
 * Logs the refusal with ids and its reason only, and answers the error to throw, marked as logged so
 * the handler's one-place refusal log writes no second line (PR #130's review, Minor 4).
 */
function refusal(
  log: Logger,
  ids: { readonly sessionId: string; readonly userId: string },
  errorCode: ErrorCode,
  reason: RefusalReason,
  // The shape of DomainError's own options (`domain-error.ts:144`), written out so no literal index is.
  details?: { readonly details?: readonly FieldIssue[]; readonly cause?: unknown },
  message: string = REFUSED.readOrJoin,
): DomainError {
  log.info({ ...ids, errorCode, reason }, message);
  return markRefusalLogged(new DomainError(errorCode, undefined, details));
}

/** The session and its two parties as the server's records hold them, or the refusal. */
interface Seen {
  readonly session: PartySessionRow;
  readonly counterpartyId: string;
  readonly counterparty: PartyStanding | undefined;
  readonly own: PartyStanding | undefined;
}

/** The session's two parties, read; the other gender refused as a nonexistent session. */
async function partiesSeen(
  tx: Transaction,
  store: SessionsStore,
  session: PartySessionRow,
  userId: string,
  log: Logger,
  message: string = REFUSED.readOrJoin,
): Promise<Seen> {
  const counterpartyId =
    session.studentUserId === userId ? session.teacherUserId : session.studentUserId;
  const parties = await store.partiesOf(tx, [session.studentUserId, session.teacherUserId]);
  const own = parties.get(userId);
  const counterparty = parties.get(counterpartyId);
  const ids = { sessionId: session.id, userId };
  if (own === undefined) throw refusal(log, ids, 'NOT_FOUND', 'not_a_party', undefined, message);
  if (counterparty !== undefined && counterparty.gender !== own.gender) {
    throw refusal(log, ids, 'NOT_FOUND', 'gender_differs', undefined, message);
  }
  return { session, counterpartyId, counterparty, own };
}

export function createSessionsServices({
  transactions,
  settings,
  video,
  enrollmentSide,
  store,
  idempotency,
  cancellationStore,
  cancellationOccurrences,
  notifications,
  disputeStore,
  disputeView = createDisputeView({ settings }),
  now = () => new Date(),
  clock = clockTimestamp,
  log: offerLog,
  remedyOffer = createRemedyOffer({
    enrollments: enrollmentSide,
    settings,
    notices: notifications,
    ...(offerLog === undefined ? {} : { log: offerLog }),
  }),
  remedyStore,
  inRoom = inRoomOf,
  attendanceEvents = attendanceEventsOf,
  postponementStore,
  notHeldReads = assessmentNotHeldStore,
}: SessionsDependencies): SessionsServices {
  const leadMinutes = () => settings.read(EARLY_JOIN_LEAD_SETTING, wholeMinutes);
  const opensAtOf = (session: PartySessionRow, lead: number) =>
    new Date(addMinutes(session.startsAt, -lead));
  // T026: `sessions.dispute.raise` (`dispute-raise.service.ts`).
  const { raiseDispute } = createDisputeRaise({
    idempotency,
    settings,
    enrollments: enrollmentSide,
    ...(disputeStore === undefined ? {} : { store: disputeStore }),
  });

  /** T028: the session's remedy as its parties read it, absent when none or lapsed. */
  const remedyOf = async (
    tx: Transaction,
    sessionId: string,
    terms: Pick<EnrollmentTerms, 'slotId' | 'slotIds' | 'heldSlotIds' | 'timezone'>,
  ) => {
    const row = await store.remedyOf(tx, sessionId);
    if (row === null) return undefined;
    // 006:T039 (ADR 0028 D1): the proposal at the time its date falls on (ERD §15 rule 95).
    const [slots, held] = await Promise.all([
      weeklyTimesOf(tx, terms, store.slotOf),
      // 006:T041 (Q-e1-2): a date on a replaced time still held reads it.
      heldTimesOf(tx, terms, store.slotOf),
    ]);
    const slot =
      row.proposedDate === null
        ? slots[0]
        : weeklyTimeOn(slots, calendarDateOf(row.proposedDate), held);
    if (slot === undefined) throw new Error('sessions: an enrollment without its slot');
    return remedyViewOf(row, { startTimeLocal: slot.startTimeLocal, timezone: terms.timezone });
  };

  // 002:T247: the teacher's make-up occurrences, the postponement's and the claim's new times.
  const occurrences = createMakeupOccurrences({ enrollments: enrollmentSide, settings });
  // 003:T112: `sessions.postpone` (`postponement.service.ts`), each session's make-up offered on its
  // transaction under its locks by the same offer an accepted cancellation makes. 002:T247: the
  // assessment's new time named in the request, booked on it under the same locks.
  const postponing = createPostponement({
    idempotency,
    transactions,
    enrollments: enrollmentSide,
    settings,
    offer: remedyOffer,
    // 006:T029 (Q-s1 (a)): the programme's assessment, once per party, through the side.
    assessments: enrollmentSide,
    occurrences,
    notices: notifications,
    clock,
    ...(postponementStore === undefined ? {} : { store: postponementStore }),
  });

  return {
    raiseDispute,
    // T060: `sessions.complaint.raise` (`absence-complaint.service.ts`), over the same transactions.
    complaint: createAbsenceComplaint({ transactions, enrollments: enrollmentSide }),
    get: async ({ userId }, { sessionId }, log) => {
      const lead = await leadMinutes();
      return transactions.run(async (tx) => {
        const session = await store.sessionOfParty(tx, sessionId, userId);
        if (session === null) {
          throw refusal(log, { sessionId, userId }, 'NOT_FOUND', 'not_a_party');
        }
        const { counterparty, counterpartyId, own } = await partiesSeen(
          tx,
          store,
          session,
          userId,
          log,
        );
        const terms = await enrollmentSide.enrollmentFor(tx, session.enrollmentId);
        // `sessions.enrollment_id` is a foreign key to the enrollment (ERD `sessions`).
        if (terms === null) throw new Error('sessions: a session without its enrollment');
        const request = await store.latestCancellationOf(tx, session.id);
        const { id, status, endsAt, teacherUserId } = session;
        // 003:T131 (Q-8c): with its teacher, whose joining of a make-up's room ends his raise.
        const disputes = await disputeView.ofSessions(
          tx,
          [{ id, status, endsAt, teacherUserId }],
          userId,
        );
        const remedy = await remedyOf(tx, session.id, terms);
        // T065: the counterparty's, never the caller's; a hint from the recorded events.
        const counterpartyInRoom = await inRoom(tx, session.id, counterpartyId);
        // T109, T110 (DEC-189, DEC-193): what the room tells the caller of their attendance, while the
        // session may still be held.
        const attendance =
          session.status === 'scheduled'
            ? attendanceStandingOf(
                await attendanceEvents(tx, session.id),
                session,
                await attendanceSettingsOf(settings),
                userId,
                now(),
              )
            : undefined;
        // 003:T112 (FR-POSTPONE-5): the postponement that moved it, to both parties.
        const postponement = (await store.postponementsOf(tx, [session.id])).get(session.id);
        // 006:T029 (Q-10 (a)): an agreed «did not happen» on this session, the label's data.
        const assessment = await enrollmentSide.assessmentOf(tx, session.enrollmentId);
        const claim = assessment?.claim ?? null;
        // 006:T029 (FR-755): whether the caller's party may still postpone the awaited assessment.
        const postponedAt =
          userId === terms.studentUserId
            ? assessment?.studentPostponedAt
            : assessment?.teacherPostponedAt;
        const assessmentPostponeOpen =
          assessment?.state === 'awaiting_offer' ? postponedAt === null : undefined;
        const notHeldAgreed = notHeldAgreedOf(claim, session.id);
        // B-FA lane x (Q-p1): a claim on this session still waiting, by the answer's own window.
        const notHeldClaim =
          assessment === null
            ? undefined
            : claim?.sessionId === session.id && claim.answer === null
              ? waitingClaimOf(
                  claim,
                  session.id,
                  await clock(tx),
                  await readAnswerHours(settings),
                  {
                    state: assessment.state,
                    offerWindowClosesAt: await enrollmentSide.offerWindowClosesAt(
                      tx,
                      session.enrollmentId,
                    ),
                  },
                )
              : null;
        // B-FA lane k (006:T029; Q-p10 (a)): whether the caller's claim would be admitted now, by the
        // claim's own rule (`notHeldClaimOpenOf`); on a programme's session only.
        const notHeldClaimOpen =
          assessment === null
            ? undefined
            : await notHeldClaimOpenOf(
                tx,
                {
                  session: {
                    id: session.id,
                    enrollmentId: session.enrollmentId,
                    status: session.status,
                    scheduledEndAt: session.endsAt,
                  },
                  facts: assessment,
                  partiesActive:
                    own?.accountStatus === 'active' && counterparty?.accountStatus === 'active',
                },
                {
                  store: notHeldReads,
                  at: await clock(tx),
                  claimHours: await readClaimHours(settings),
                  offerWindowClosesAt: () =>
                    enrollmentSide.offerWindowClosesAt(tx, session.enrollmentId),
                },
              );
        // B-FA lane x (Q-p2): the student's cancel's instant, booking's own rule; null to the teacher.
        const noTimeCancelOpensAt =
          assessment?.state !== 'awaiting_offer'
            ? undefined
            : userId === terms.studentUserId
              ? await enrollmentSide.noTimeCancelOpensAt(tx, session.enrollmentId)
              : null;
        return {
          sessionId: session.id,
          enrollmentId: session.enrollmentId,
          sequenceNumber: session.sequenceNumber,
          ...(session.makeupForSequenceNumber === null
            ? {}
            : { makeupFor: { sequenceNumber: session.makeupForSequenceNumber } }),
          localDate: session.localDate,
          startTimeLocal: session.startTimeLocal.slice(0, -SECONDS.length),
          timezone: session.timezone,
          startsAt: session.startsAt.toISOString(),
          endsAt: session.endsAt.toISOString(),
          lengthMinutes: terms.durationMinutes as SessionsGetOutput['lengthMinutes'],
          status: session.status,
          // 005:T021 (Q-T4 (a)): the counterparty's user id for the report sheet, deleted or not.
          counterparty:
            counterparty === undefined
              ? { userId: counterpartyId, displayName: null, deleted: true }
              : { userId: counterpartyId, displayName: counterparty.displayName, deleted: false },
          join: {
            opensAt: opensAtOf(session, lead).toISOString(),
            closesAt: session.endsAt.toISOString(),
          },
          ...(request === null
            ? {}
            : {
                // 004:T090: the lapse, the notice before the earlier of the two times.
                cancellation: cancellationViewOf(
                  request,
                  session,
                  userId,
                  await clock(tx),
                  await settings.read(MOVE_REQUEST_NOTICE_SETTING, moveRequestHours),
                ),
              }),
          ...disputes.get(session.id),
          ...(remedy === undefined ? {} : { remedy }),
          counterpartyInRoom,
          ...(attendance === undefined
            ? {}
            : {
                attendance: {
                  ...attendance,
                  entryUntil: attendance.entryUntil.toISOString(),
                  stayUntil: attendance.stayUntil.toISOString(),
                },
              }),
          ...(postponement === undefined ? {} : { postponement }),
          ...(notHeldAgreed === null ? {} : { notHeldAgreed }),
          ...(assessmentPostponeOpen === undefined ? {} : { assessmentPostponeOpen }),
          ...(notHeldClaim === undefined ? {} : { notHeldClaim }),
          ...(notHeldClaimOpen === undefined ? {} : { notHeldClaimOpen }),
          ...(noTimeCancelOpensAt === undefined
            ? {}
            : { noTimeCancelOpensAt: noTimeCancelOpensAt?.toISOString() ?? null }),
        };
      });
    },

    cancellation: createCancellationServices({
      transactions,
      idempotency,
      enrollments: enrollmentSide,
      // 004:T090: the move request's settings and its switch.
      settings,
      notifications,
      offer: remedyOffer,
      clock,
      ...(cancellationStore === undefined ? {} : { store: cancellationStore }),
      ...(cancellationOccurrences === undefined ? {} : { occurrences: cancellationOccurrences }),
    }),

    // 003:T112 (the composition above).
    postpone: postponing.postpone,
    // 002:T247: the times «تأجيل حلقة التقييم» offers.
    assessmentPostponeOptions: postponing.options,

    // 006:T029 (SRS DEC-118, FR-756): «الجلسة لم تتم», the claim and its answer
    // (`assessment-not-held.service.ts`), the agreed session's make-up offered by the same offer.
    assessmentNotHeld: createAssessmentNotHeld({
      idempotency,
      enrollments: enrollmentSide,
      assessments: enrollmentSide,
      settings,
      offer: remedyOffer,
      transactions,
      occurrences,
      notices: notifications,
      clock,
    }),

    remedy: createRemedyServices({
      transactions,
      idempotency,
      enrollments: enrollmentSide,
      clock,
      // 003:T130: the make-up times' settings (`sessions.remedy.makeupOptions` and `.book`).
      settings,
      notices: notifications,
      ...(remedyStore === undefined ? {} : { store: remedyStore }),
    }),

    join: async ({ userId }, { sessionId }, log) => {
      const lead = await leadMinutes();
      const at = now();
      const session = await transactions.run(async (tx) => {
        const seen = await store.sessionOfParty(tx, sessionId, userId);
        if (seen === null) throw refusal(log, { sessionId, userId }, 'NOT_FOUND', 'not_a_party');
        // Both in one call, in id order (kernel.md, the `sessions.join` row; row-lock.ts, rule 2).
        await store.lockAccounts(tx, [seen.studentUserId, seen.teacherUserId].sort());
        const locked = await store.sessionOfParty(tx, sessionId, userId);
        if (locked === null) {
          throw refusal(log, { sessionId, userId }, 'NOT_FOUND', 'not_a_party');
        }
        const ids = { sessionId, userId };
        const { counterparty, own, counterpartyId } = await partiesSeen(
          tx,
          store,
          locked,
          userId,
          log,
        );
        const parties = [
          [userId, own],
          [counterpartyId, counterparty],
        ] as const;
        if (parties.some(([, party]) => party?.accountStatus !== 'active')) {
          throw refusal(log, ids, 'ACCOUNT_RESTRICTED', 'party_not_active');
        }
        const teacher = parties.find(([id]) => id === locked.teacherUserId)?.[1];
        if (teacher?.teacherApproved !== true) {
          throw refusal(log, ids, 'ACCOUNT_RESTRICTED', 'teacher_not_approved');
        }
        if (locked.status !== 'scheduled') {
          throw refusal(log, ids, 'SESSION_NOT_SCHEDULED', 'not_scheduled');
        }
        const opensAt = opensAtOf(locked, lead);
        if (at.getTime() < opensAt.getTime()) {
          throw refusal(log, ids, 'JOIN_NOT_OPEN', 'before_open', {
            details: [{ path: 'opensAt', code: opensAt.toISOString() }],
          });
        }
        if (at.getTime() >= locked.endsAt.getTime()) {
          throw refusal(log, ids, 'JOIN_CLOSED', 'after_end');
        }
        return locked;
      });

      const [emptyTimeoutSeconds, departureTimeoutSeconds] = await Promise.all([
        settings.read(VIDEO_EMPTY_TIMEOUT_SETTING, positiveSeconds),
        settings.read(VIDEO_DEPARTURE_TIMEOUT_SETTING, positiveSeconds),
      ]);
      await video.createRoom(session.id, { emptyTimeoutSeconds, departureTimeoutSeconds });
      const token = await video.createSessionToken(session.id, userId, {
        validUntil: session.endsAt,
      });
      log.info({ sessionId: session.id, userId }, 'A join token was issued');
      return {
        sessionId: token.sessionId,
        serverUrl: token.serverUrl,
        token: token.credential,
        validUntil: session.endsAt.toISOString(),
        // 004:T084 (SRS DEC-102, NFR-SEC-13): the session's media key, only in this answer, beside
        // the token; never in the line above or any other (R-SEC-2).
        mediaKey: token.mediaKey,
      };
    },

    // 004:T084 (SRS DEC-105, FR-SESS-2, FR-ADMIN-20 (a); the note under T084, (3)): this file's
    // «THE FAILURE'S RECORD».
    encryptionFailed: async ({ userId }, { sessionId }, log) => {
      const refused = (ids: { readonly sessionId: string; readonly userId: string }) =>
        refusal(log, ids, 'NOT_FOUND', 'not_a_party', undefined, REFUSED.encryptionFailure);
      await transactions.run(async (tx) => {
        const seen = await store.sessionOfParty(tx, sessionId, userId);
        if (seen === null) throw refused({ sessionId, userId });
        // Both accounts in one call, in id order, then the enrollment the row references (kernel.md,
        // rule 2 and the general rule); the session and the parties read again under them.
        await store.lockAccounts(tx, [seen.studentUserId, seen.teacherUserId].sort());
        await store.lockEnrollment(tx, seen.enrollmentId);
        const locked = await store.sessionOfParty(tx, sessionId, userId);
        if (locked === null) throw refused({ sessionId, userId });
        await partiesSeen(tx, store, locked, userId, log, REFUSED.encryptionFailure);
        await store.recordEvents(tx, [
          {
            enrollmentId: locked.enrollmentId,
            sessionId: locked.id,
            kind: 'encryption_failed',
            party: locked.studentUserId === userId ? 'student' : 'teacher',
            occurredAt: await clock(tx),
          },
        ]);
      });
      log.info(
        { sessionId, userId, reason: 'encryption_failed' },
        'A participant could not encrypt the session',
      );
    },
  };
}
