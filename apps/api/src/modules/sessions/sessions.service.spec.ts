// T011 of specs/004-sessions — `sessions.get` and `sessions.join` as the service decides them
// (FR-431, FR-432, FR-434, FR-435, FR-436, FR-482, FR-494, FR-499; R-GENDER-7, R-SESS-5;
// contracts/app-surface.md, "`sessions`"; contracts/kernel.md, the `sessions.join` row). Written
// before the service, and run red first.
//
// Over a store that records what it is asked, in order, beside the transaction's begin and commit
// and the video stand-in's calls, so the spec reads the order the kernel's row names: the session
// read to learn its two parties, both accounts locked in one call, the session and both accounts
// read again under the locks, the commit, then `createRoom` and `createSessionToken`. What the
// database refuses or writes is tests/db-integrity/session-join.spec.ts'.
//
//   - a party reads the session in its zone, its length, its join period and the counterparty's
//     user id (005:T021) and name or the deleted stand-in; a non-party, a nonexistent session and
//     a counterparty of the other gender by the server's records answer one NOT_FOUND;
//   - the join from `startsAt − early_join_lead_minutes` until `endsAt`, for a `scheduled` session,
//     both accounts active and the teacher approved, both of one gender, each refusal its code and
//     no video call, one log line with ids and the reason only;
//   - the room created after the commit with the two settings' timeouts, then the token bound to the
//     session and the caller until the scheduled end; a rejoin a new token; the token in no log line.
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';

import { MOVE_REQUEST_NO_REASON_TEXT, type SessionsGetOutput } from '@ijazah/contracts';
import { addMinutes, addSeconds } from '@ijazah/time';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { createLogger, type Logger } from '../../platform/logging/logger.js';
import {
  bindJoinToken,
  mediaKeyOf,
  type VideoPort,
} from '../../platform/ports/video/video.port.js';
import { SETTINGS_REGISTRY } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { AttendanceEvent } from './attendance.rules.js';
import type { CancellationRequestRow } from './cancellation.repository.js';
import type { DisputeView, SessionDisputeFields } from './dispute-view.js';
import type { EnrollmentSide, EnrollmentTerms } from './enrollment-side.port.js';
import type { PartySessionRow } from './sessions.repository.js';
import {
  createSessionsServices,
  type PartyStanding,
  type SessionsServices,
  type SessionsStore,
} from './sessions.service.js';
import type { RemedyViewRow } from './remedy-offer.repository.js';
import type { SessionEventRecord } from './session-events.repository.js';

const SESSION = '0199d0a0-0000-7000-8000-00000000a001';
const ENROLLMENT = '0199d0a0-0000-7000-8000-00000000e001';
const STUDENT = '0199d0a0-0000-7000-8000-00000000c001';
const TEACHER = '0199d0a0-0000-7000-8000-00000000c002';
const STRANGER = '0199d0a0-0000-7000-8000-00000000c003';
const NOWHERE = '0199d0a0-0000-7000-8000-00000000a0ff';
/** T084: another session of the same two parties. */
const NEXT_SESSION = '0199d0a0-0000-7000-8000-00000000a002';

/** Sunday 2026-11-08, 17:00 to 17:45 in Cairo (+02:00). */
const STARTS = new Date('2026-11-08T15:00:00.000Z');
const ENDS = new Date('2026-11-08T15:45:00.000Z');
/** `early_join_lead_minutes` 15: the join opens at 14:45Z. */
const OPENS = new Date('2026-11-08T14:45:00.000Z');

const SETTINGS: Record<string, number> = {
  early_join_lead_minutes: 15,
  // 004:T109: `sessions.get` says who is counted alone, by the attendance settings.
  join_window_minutes: 10,
  attendance_wait_minutes: 5,
  minimum_connection_seconds: 60,
  attendance_threshold_pct: 70,
  video_empty_timeout_seconds: 300,
  video_departure_timeout_seconds: 20,
  // B-FA lane x (rule d; Q-p1): the answer's window `notHeldClaim` reads.
  assessment_not_held_answer_hours: 48,
  // 002:T247 (rule d): the hours before a claim's new time its answer closes.
  first_session_lead_hours: 12,
  // B-FA lane k (rule d; Q-p10 (a)): the claim's window `notHeldClaimOpen` reads.
  assessment_not_held_claim_hours: 48,
  // 004:T090: a request lapses 12 hours before the earlier of its two times.
  move_request_notice_hours: 12,
};

/** B-FA lane k (Q-p10 (a)): the assessment's chain and an open dispute, as the claim reads them. */
let notHeldChainStatus: 'done' | 'scheduled' = 'done';
let notHeldDisputeOpen = false;

const settings: SettingsReader = {
  read: async (key, schema) => schema.parse(SETTINGS[key]),
};

const row = (overrides: Partial<PartySessionRow> = {}): PartySessionRow => ({
  id: SESSION,
  enrollmentId: ENROLLMENT,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
  sequenceNumber: 3,
  makeupForSequenceNumber: null,
  localDate: '2026-11-08',
  startTimeLocal: '17:00:00',
  timezone: 'Africa/Cairo',
  startsAt: STARTS,
  endsAt: ENDS,
  status: 'scheduled',
  ...overrides,
});

const active = (gender: 'male' | 'female', displayName: string): PartyStanding => ({
  gender,
  accountStatus: 'active',
  teacherApproved: false,
  displayName,
});

let trace: string[];
/** T084: the session events the store was asked to record, in order. */
let recorded: SessionEventRecord[];
let sessions: Map<string, PartySessionRow>;
let parties: Map<string, PartyStanding>;
/** Applied once the accounts are locked: what another transaction committed meanwhile. */
let underLock: (() => void) | undefined;
/** T021: each session's latest cancellation request, as `sessions.get` reads it. */
let cancellations: Map<string, CancellationRequestRow>;
/** T026: each viewer's dispute fields, as the dispute view answers them; none disputable by default. */
let disputeFields: Map<string, SessionDisputeFields>;
/** T026: what the dispute view was asked, in order. */
let disputeAsked: unknown[][];
/** The provider's address this spec's port answers with every token. */
const SERVER_URL = 'wss://video.spec.invalid';
/** T084: the secret this spec's port keys the session media keys under; a stand-in shape (R-SEC-1). */
const MEDIA_KEY_SECRET = Buffer.alloc(32, 4);
/** T084: a media key's shape, 32 bytes in base64. */
const BASE64_32 = /^[A-Za-z0-9+/]{43}=$/;

/**
 * The video port as this spec sees it: what it was asked, in order, and the trace beside the
 * transaction's steps; a room per session, idempotent; a fresh credential per token. A module's spec
 * names no adapter (R-API-4).
 */
class RecordingVideo implements VideoPort {
  readonly calls: { operation: string; args: unknown[] }[] = [];
  readonly #rooms = new Map<string, string>();

  createRoom(...args: Parameters<VideoPort['createRoom']>): Promise<string> {
    trace.push('createRoom');
    this.calls.push({ operation: 'createRoom', args });
    const [sessionId] = args;
    const room = this.#rooms.get(sessionId) ?? `room_${randomUUID()}`;
    this.#rooms.set(sessionId, room);
    return Promise.resolve(room);
  }

  createSessionToken(
    ...args: Parameters<VideoPort['createSessionToken']>
  ): ReturnType<VideoPort['createSessionToken']> {
    trace.push('createSessionToken');
    this.calls.push({ operation: 'createSessionToken', args });
    const [sessionId, participantUserId] = args;
    return Promise.resolve(
      bindJoinToken(
        sessionId,
        participantUserId,
        `credential_${randomUUID()}`,
        SERVER_URL,
        mediaKeyOf(MEDIA_KEY_SECRET, sessionId),
      ),
    );
  }

  verifyAndParseParticipantEvent(): ReturnType<VideoPort['verifyAndParseParticipantEvent']> {
    return Promise.reject(new Error('not reached by the join'));
  }

  endRoom(): Promise<void> {
    return Promise.reject(new Error('not reached by the join'));
  }

  roomOf(sessionId: string): string | undefined {
    return this.#rooms.get(sessionId);
  }
}

let video: RecordingVideo;
let lines: Record<string, unknown>[];
let log: Logger;
let now: Date;
/** The database's clock as `get` reads it on its transaction (`clockTimestamp` in production). */
let databaseNow: Date;
let remedies: Map<string, RemedyViewRow>;
/** 003:T112: each session's postponement, as sessions' read answers it. */
let postponed: Map<string, { by: 'teacher' | 'student'; reason: string; at: string }>;
/** T065: `${sessionId} ${userId}` for each person the presence read says is in the session's room. */
let inRoom: Set<string>;
/** T109: the session's recorded joins and leaves. */
let attendanceEvents: AttendanceEvent[];
let services: SessionsServices;

const tx = {} as Transaction;

const transactions: Transactions = {
  run: async (work) => {
    trace.push('begin');
    try {
      const answer = await work(tx);
      trace.push('commit');
      return answer;
    } catch (error) {
      trace.push('rollback');
      throw error;
    }
  },
};

const store: SessionsStore = {
  sessionOfParty: async (_tx, sessionId, userId) => {
    trace.push(`read session as ${userId}`);
    const found = sessions.get(sessionId);
    return found !== undefined && (found.studentUserId === userId || found.teacherUserId === userId)
      ? found
      : null;
  },
  lockAccounts: async (_tx, userIds) => {
    trace.push(`lock users ${[...userIds].join(',')}`);
    underLock?.();
  },
  partiesOf: async (_tx, userIds) => {
    trace.push(`read parties ${[...userIds].join(',')}`);
    return new Map(
      userIds.flatMap((id) => {
        const party = parties.get(id);
        return party === undefined ? [] : [[id, party] as const];
      }),
    );
  },
  latestCancellationOf: async (_tx, sessionId) => {
    trace.push(`read cancellation of ${sessionId}`);
    return cancellations.get(sessionId) ?? null;
  },
  // T028: the session's remedy and the enrollment's slot's local start.
  remedyOf: async (_tx, sessionId) => {
    trace.push(`read remedy of ${sessionId}`);
    return remedies.get(sessionId) ?? null;
  },
  slotOf: async (_tx, slotId) => {
    trace.push(`read slot ${slotId}`);
    // 006:T039: a second weekly time, Sunday 19:00; every other slot a Thursday 16:30.
    if (slotId === MONDAY_SLOT) return { startTimeLocal: '18:00:00', dayOfWeek: 1 };
    return slotId === SUNDAY_SLOT
      ? { startTimeLocal: '19:00:00', dayOfWeek: 0 }
      : { startTimeLocal: '16:30:00', dayOfWeek: 4 };
  },
  // T084: the enrollment's lock and the events' writer.
  lockEnrollment: async (_tx, enrollmentId) => {
    trace.push(`lock enrollment ${enrollmentId}`);
  },
  recordEvents: async (_tx, events) => {
    trace.push('record events');
    recorded.push(...events);
  },
  // 003:T112.
  postponementsOf: async (_tx, sessionIds) =>
    new Map(
      sessionIds.flatMap((id) => {
        const found = postponed.get(id);
        return found === undefined ? [] : [[id, found] as const];
      }),
    ),
};

/** 006:T039: the enrollment's weekly times, when a case gives it more than its one slot. */
const SUNDAY_SLOT = '0199d0a0-0000-7000-8000-00000000f0b9';
let weeklySlotIds: readonly string[] | undefined;
/** 006:T041 (Q-e1-2): a replaced weekly time, Monday 18:00, held while a session stands on it. */
const MONDAY_SLOT = '0199d0a0-0000-7000-8000-00000000f0ba';
let heldSlotIds: readonly string[] | undefined;

const terms: EnrollmentTerms = {
  id: ENROLLMENT,
  status: 'confirmed',
  slotId: '0199d0a0-0000-7000-8000-00000000f001',
  track: 'recitation',
  timezone: 'Africa/Cairo',
  durationMinutes: 45,
  sessionCount: 8,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
};

/** T026: the dispute view (`dispute-view.ts`) as this spec fakes it; what it reads is its own spec's. */
const disputeView: DisputeView = {
  ofSessions: async (_tx, asked, viewerUserId) => {
    trace.push(`read disputes of ${asked.map(({ id }) => id).join(',')} for ${viewerUserId}`);
    disputeAsked.push([asked, viewerUserId]);
    return new Map(
      asked.map(({ id }) => [id, disputeFields.get(viewerUserId) ?? { canRaiseDispute: false }]),
    );
  },
};

/** 006:T029 (rule d): the programme's claim `sessions.get` reads; none unless a case sets it. */
/** 006:T029: the programme's assessment facts `sessions.get` reads; null for no programme. */
let assessmentFacts: Awaited<ReturnType<EnrollmentSide['assessmentOf']>> = null;
let assessmentClaim: NonNullable<Awaited<ReturnType<EnrollmentSide['assessmentOf']>>>['claim'] =
  null;

let offerCloses: Date | null = null;

const enrollmentSide = {
  enrollmentFor: async (_tx: Transaction, id: string) =>
    id === ENROLLMENT
      ? {
          ...terms,
          ...(weeklySlotIds === undefined ? {} : { slotIds: weeklySlotIds }),
          ...(heldSlotIds === undefined ? {} : { heldSlotIds }),
        }
      : null,
  // B-FA lane x (rule d; Q-p2): no cancel's instant unless a case sets one.
  noTimeCancelOpensAt: async () => null,
  // Review 3, L2-3: no offer window unless a case sets one.
  offerWindowClosesAt: async () => offerCloses,
  // 006:T029: no programme unless a case sets a claim or the facts.
  assessmentOf: async () =>
    assessmentFacts ??
    (assessmentClaim === null
      ? null
      : {
          state: 'offered',
          kind: 'paid',
          studentPostponedAt: null,
          teacherPostponedAt: null,
          claim: assessmentClaim,
        }),
} as unknown as EnrollmentSide;

beforeEach(() => {
  assessmentClaim = null;
  assessmentFacts = null;
  offerCloses = null;
  notHeldChainStatus = 'done';
  notHeldDisputeOpen = false;
  trace = [];
  recorded = [];
  sessions = new Map([[SESSION, row()]]);
  parties = new Map([
    [STUDENT, active('female', 'يُسْرى عليّ')],
    [TEACHER, { ...active('female', 'المعلمة سارة'), teacherApproved: true }],
    [STRANGER, active('female', 'زينب حسن')],
  ]);
  underLock = undefined;
  cancellations = new Map();
  remedies = new Map();
  postponed = new Map();
  inRoom = new Set();
  attendanceEvents = [];
  disputeFields = new Map();
  disputeAsked = [];
  video = new RecordingVideo();
  lines = [];
  log = createLogger({
    level: 'info',
    destination: new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(JSON.parse(chunk.toString('utf8')) as Record<string, unknown>);
        done();
      },
    }),
  });
  now = new Date('2026-11-08T14:50:00.000Z');
  databaseNow = now;
  services = createSessionsServices({
    transactions,
    settings,
    video,
    enrollmentSide,
    store,
    // T021 and T026: no cancellation is requested and no dispute is raised here.
    idempotency: {
      run: () => Promise.reject(new Error('no cancellation or dispute is keyed here')),
      // 003:T130 (rule d): `sessions.remedy.book` keys on its booking's transaction.
      runOn: () => Promise.reject(new Error('no booking is keyed here')),
    },
    // 005:T016: and so no cancellation's push is recorded.
    notifications: { record: () => Promise.reject(new Error('no push is recorded here')) },
    disputeView,
    now: () => now,
    clock: async () => databaseNow,
    // T065: the presence read as this spec fakes it; R-304's rule over the rows is the DB spec's.
    attendanceEvents: async (_tx, sessionId) => {
      trace.push(`read attendance of ${sessionId}`);
      return attendanceEvents;
    },
    inRoom: async (_tx, sessionId, userId) => {
      trace.push(`read presence of ${userId} in ${sessionId}`);
      return inRoom.has(`${sessionId} ${userId}`);
    },
    // B-FA lane k (rule d; Q-p10 (a)): the session as the assessment's session 1.
    notHeldReads: {
      chainOf: async () => [
        {
          id: SESSION,
          sequenceNumber: 1,
          status: notHeldChainStatus,
          endsAt: ENDS,
          makeupForSessionId: null,
          remedyStatus: null,
        },
      ],
      disputeOpenOn: async () => notHeldDisputeOpen,
    },
  });
});

/** The refusal `call` ends in, as its code and details. */
async function refusalOf(call: Promise<unknown>): Promise<DomainError> {
  try {
    await call;
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error('answered where it must be refused');
}

/** The log lines that name a refusal, without the logger's own fields. */
function refusalLines(): Record<string, unknown>[] {
  return lines
    .filter((line) => typeof line['errorCode'] === 'string')
    .map(({ sessionId, userId, errorCode, reason }) => ({ sessionId, userId, errorCode, reason }));
}

const studentSees: SessionsGetOutput = {
  sessionId: SESSION,
  enrollmentId: ENROLLMENT,
  sequenceNumber: 3,
  localDate: '2026-11-08',
  startTimeLocal: '17:00',
  timezone: 'Africa/Cairo',
  startsAt: STARTS.toISOString(),
  endsAt: ENDS.toISOString(),
  lengthMinutes: 45,
  status: 'scheduled',
  counterparty: { userId: TEACHER, displayName: 'المعلمة سارة', deleted: false },
  join: { opensAt: OPENS.toISOString(), closesAt: ENDS.toISOString() },
  canRaiseDispute: false,
  counterpartyInRoom: false,
  // T109: the join window's end, and the 5 minutes after it.
  attendance: {
    entryUntil: '2026-11-08T15:10:00.000Z',
    stayUntil: '2026-11-08T15:15:00.000Z',
    enteredInTime: false,
    countsIfMet: false,
    stayed: false,
    met: false,
  },
};

describe('sessions.get (FR-434, FR-494, R-HONEST-4)', () => {
  it('answers the student the session in its zone, its length, its join period and the teacher', async () => {
    expect(await services.get({ userId: STUDENT }, { sessionId: SESSION }, log)).toEqual(
      studentSees,
    );
  });

  it('answers the teacher the same session naming the student, and nothing else of them', async () => {
    const seen = await services.get({ userId: TEACHER }, { sessionId: SESSION }, log);
    expect(seen).toEqual({
      ...studentSees,
      counterparty: { userId: STUDENT, displayName: 'يُسْرى عليّ', deleted: false },
    });
  });

  it('names the session a make-up is for', async () => {
    sessions.set(SESSION, row({ makeupForSequenceNumber: 2 }));
    const seen = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect(seen.makeupFor).toEqual({ sequenceNumber: 2 });
  });

  it('answers a session in any status, as stored', async () => {
    sessions.set(SESSION, row({ status: 'cancelled_by_admin' }));
    const seen = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect(seen.status).toBe('cancelled_by_admin');
  });

  it('names a deleted counterparty with the stand-in, as T007 answers it (FR-426)', async () => {
    parties.delete(TEACHER);
    const seen = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect(seen.counterparty).toEqual({ userId: TEACHER, displayName: null, deleted: true });
  });

  it('answers a non-party, a nonexistent session and the other gender with one NOT_FOUND (R-GENDER-2)', async () => {
    const stranger = await refusalOf(
      services.get({ userId: STRANGER }, { sessionId: SESSION }, log),
    );
    const nowhere = await refusalOf(services.get({ userId: STUDENT }, { sessionId: NOWHERE }, log));
    parties.set(TEACHER, { ...active('male', 'المعلم'), teacherApproved: true });
    const otherGender = await refusalOf(
      services.get({ userId: STUDENT }, { sessionId: SESSION }, log),
    );
    for (const refusal of [stranger, nowhere, otherGender]) {
      expect({ code: refusal.code, message: refusal.message, details: refusal.details }).toEqual({
        code: 'NOT_FOUND',
        message: new DomainError('NOT_FOUND').message,
        details: undefined,
      });
    }
    expect(refusalLines()).toEqual([
      { sessionId: SESSION, userId: STRANGER, errorCode: 'NOT_FOUND', reason: 'not_a_party' },
      { sessionId: NOWHERE, userId: STUDENT, errorCode: 'NOT_FOUND', reason: 'not_a_party' },
      { sessionId: SESSION, userId: STUDENT, errorCode: 'NOT_FOUND', reason: 'gender_differs' },
    ]);
  });

  it('reads and locks nothing beyond its one read transaction', async () => {
    await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect(trace).toEqual([
      'begin',
      `read session as ${STUDENT}`,
      `read parties ${STUDENT},${TEACHER}`,
      `read cancellation of ${SESSION}`,
      `read disputes of ${SESSION} for ${STUDENT}`,
      // T028: the remedy, on the same transaction.
      `read remedy of ${SESSION}`,
      // T065: the counterparty's presence, on the same transaction, with no lock.
      `read presence of ${TEACHER} in ${SESSION}`,
      // T109: what is recorded of the two, on the same transaction, with no lock.
      `read attendance of ${SESSION}`,
      'commit',
    ]);
  });
});

// T065: `counterpartyInRoom` (app-surface.md, `sessions.get`; research R-324, item 6): the presence
// read asked for the counterparty, never the caller, on the read's own transaction, and answered as
// it says; no provider call (the video stand-in asked nothing). R-304's per-connection rule over the
// recorded events is tests/db-integrity/session-join.spec.ts'.
describe('sessions.get: the counterparty’s presence (T065)', () => {
  it('answers each party whether the other is in the room, never whether they are', async () => {
    inRoom.add(`${SESSION} ${TEACHER}`);
    const byStudent = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    const byTeacher = await services.get({ userId: TEACHER }, { sessionId: SESSION }, log);
    expect(byStudent).toEqual({ ...studentSees, counterpartyInRoom: true });
    expect(byTeacher.counterpartyInRoom).toBe(false);
    expect(trace.filter((step) => step.startsWith('read presence'))).toEqual([
      `read presence of ${TEACHER} in ${SESSION}`,
      `read presence of ${STUDENT} in ${SESSION}`,
    ]);
    expect(video.calls).toEqual([]);
  });

  it('reads no presence for a refused read', async () => {
    await refusalOf(services.get({ userId: STRANGER }, { sessionId: SESSION }, log));
    parties.set(TEACHER, { ...active('male', 'المعلم'), teacherApproved: true });
    await refusalOf(services.get({ userId: STUDENT }, { sessionId: SESSION }, log));
    expect(trace.filter((step) => step.startsWith('read presence'))).toEqual([]);
  });
});

// T109 (SRS DEC-189): what the room tells a party who is alone: the evaluation's own rules over what
// is recorded so far, each caller's own standing, and nothing once the session is not `scheduled`.
describe('sessions.get: who is counted alone (T109)', () => {
  const minute = (value: number) => new Date(addMinutes(STARTS, value));
  const entered = (userId: string, at: number): AttendanceEvent => ({
    kind: 'joined',
    userId,
    connectionRef: `${userId}-${String(at)}`,
    occurredAt: minute(at),
  });

  it('answers each party their own standing, read at the service’s clock', async () => {
    attendanceEvents = [entered(TEACHER, 2)];
    now = minute(14);
    const read = async (userId: string) =>
      (await services.get({ userId }, { sessionId: SESSION }, log)).attendance;
    expect(await read(TEACHER)).toMatchObject({ enteredInTime: true, stayed: false, met: false });
    now = minute(15);
    expect(await read(TEACHER)).toMatchObject({ enteredInTime: true, stayed: true, met: false });
    expect(await read(STUDENT)).toMatchObject({ enteredInTime: false, stayed: false, met: false });
    attendanceEvents = [entered(TEACHER, 2), entered(STUDENT, 9)];
    expect(await read(STUDENT)).toMatchObject({ enteredInTime: true, stayed: true, met: true });
    // T110 (SRS DEC-193): in after the window, by minute 15.
    attendanceEvents = [entered(TEACHER, 2), entered(STUDENT, 14)];
    expect(await read(STUDENT)).toMatchObject({
      enteredInTime: false,
      countsIfMet: true,
      stayed: false,
      met: true,
    });
  });

  it('answers nothing, and reads nothing, once the session is settled', async () => {
    sessions.set(SESSION, row({ status: 'done' }));
    const seen = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect(seen).not.toHaveProperty('attendance');
    expect(trace).not.toContain(`read attendance of ${SESSION}`);
  });
});

// 003:T112 (FR-POSTPONE-5; the owner's Q-D (a)): the postponement that moved the session, who
// postponed it, its reason and when, to both parties; none on a session no postponement moved.
// Written before the read, run red first.
describe('sessions.get: the postponement (003:T112)', () => {
  it('answers both parties who postponed the session, its reason and when, and nothing when none did', async () => {
    const postponement = {
      by: 'teacher',
      reason: 'سفر طارئ',
      at: '2026-11-19T10:00:00.000Z',
    } as const;
    expect(
      (await services.get({ userId: STUDENT }, { sessionId: SESSION }, log)).postponement,
    ).toBeUndefined();
    postponed.set(SESSION, postponement);
    const byStudent = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    const byTeacher = await services.get({ userId: TEACHER }, { sessionId: SESSION }, log);
    expect(byStudent).toEqual({ ...studentSees, postponement });
    expect(byTeacher.postponement).toEqual(postponement);
  });
});

// T021: `cancellation`, the session's latest request as each party reads it (FR-456, FR-458,
// FR-495; app-surface.md, `sessions.get`). A stored `pending` reads as `expired` from the start
// and once the session is no longer `scheduled` (the owner's decision of 2026-11-06 on PR #126's
// review, follow-up 3), its expiry the session's start; the reason is shown to both parties.
describe('sessions.get: the cancellation request (T021)', () => {
  const REQUEST = '0199d0a0-0000-7000-8000-00000000d001';
  const pending = (overrides: Partial<CancellationRequestRow> = {}): CancellationRequestRow => ({
    id: REQUEST,
    sessionId: SESSION,
    requestedByUserId: STUDENT,
    reason: 'سفر طارئ',
    status: 'pending',
    requested: null,
    createdAt: new Date('2026-11-07T10:00:00.000Z'),
    ...overrides,
  });
  /** 004:T090: the lapse, 12 hours before the session (no new time, or a later one). */
  const LAPSE = new Date('2026-11-08T03:00:00.000Z');
  const statusSeenBy = async (userId: string) =>
    (await services.get({ userId }, { sessionId: SESSION }, log)).cancellation?.status;

  it('answers no cancellation on a session with no request', async () => {
    const seen = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect('cancellation' in seen).toBe(false);
  });

  it('answers the pending request to its requester and to the counterparty, expiring at its lapse (004:T090)', async () => {
    cancellations.set(SESSION, pending());
    databaseNow = new Date('2026-11-08T02:00:00.000Z');
    const shown = {
      requestId: REQUEST,
      reason: 'سفر طارئ',
      status: 'pending',
      expiresAt: LAPSE.toISOString(),
    };
    const byStudent = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    const byTeacher = await services.get({ userId: TEACHER }, { sessionId: SESSION }, log);
    expect(byStudent.cancellation).toEqual({ ...shown, requestedByMe: true });
    expect(byTeacher.cancellation).toEqual({ ...shown, requestedByMe: false });
  });

  it('reads a pending request as pending one millisecond before its lapse, and expired at it (FR-458; 004:T090)', async () => {
    cancellations.set(SESSION, pending());
    databaseNow = new Date('2026-11-08T02:59:59.999Z');
    expect(await statusSeenBy(TEACHER)).toBe('pending');
    databaseNow = LAPSE;
    expect(await statusSeenBy(TEACHER)).toBe('expired');
  });

  // 004:T090 (SRS DEC-132; FR-495 as amended): the new time («القديم ← الجديد») and the lapse at the
  // earlier of the two times less the notice; the fixed reason text when none was sent (the owner's (أ)
  // of 12/14, R-API-9).
  it('answers the new time, its lapse 12 hours before an earlier one, and the fixed reason when none was sent', async () => {
    cancellations.set(
      SESSION,
      pending({
        reason: null,
        requested: {
          makeupTimeId: '0199d0a0-0000-7000-8000-00000000f0a1',
          localDate: '2026-11-07' as never,
          startTimeLocal: '17:00:00' as never,
          timezone: 'Africa/Cairo',
        },
      }),
    );
    databaseNow = new Date('2026-11-06T20:00:00.000Z');
    const seen = await services.get({ userId: TEACHER }, { sessionId: SESSION }, log);
    expect(seen.cancellation).toEqual({
      requestId: REQUEST,
      requestedByMe: false,
      reason: MOVE_REQUEST_NO_REASON_TEXT,
      status: 'pending',
      expiresAt: '2026-11-07T03:00:00.000Z',
      requested: {
        localDate: '2026-11-07',
        startTimeLocal: '17:00',
        timezone: 'Africa/Cairo',
        startsAt: '2026-11-07T15:00:00.000Z',
      },
    });
  });

  // PR #131's review, round 1, nit 2: the answer reads the request at the database's clock, as the
  // dispute fields beside it and every decision path read it, never the process's.
  it('reads the request at the database clock: expired at its lapse though the process clock is before it', async () => {
    cancellations.set(SESSION, pending());
    now = new Date('2026-11-08T02:59:59.999Z');
    databaseNow = LAPSE;
    expect(await statusSeenBy(TEACHER)).toBe('expired');
    now = LAPSE;
    databaseNow = new Date('2026-11-08T02:59:59.999Z');
    expect(await statusSeenBy(TEACHER)).toBe('pending');
  });

  it.each(['cancelled_by_admin', 'done'] as const)(
    'reads a pending request on a session %s as over: expired',
    async (status) => {
      sessions.set(SESSION, row({ status }));
      cancellations.set(SESSION, pending());
      expect(await statusSeenBy(TEACHER)).toBe('expired');
    },
  );

  it.each(['accepted', 'declined', 'expired'] as const)(
    'answers a request %s as stored',
    async (status) => {
      cancellations.set(SESSION, pending({ status }));
      expect(await statusSeenBy(STUDENT)).toBe(status);
    },
  );
});

describe('sessions.join: admitted (FR-431, FR-435, R-GENDER-7)', () => {
  it('locks the two accounts in id order whichever is the student (kernel.md, rule 2)', async () => {
    // A teacher whose id sorts before the student's.
    const earlier = '0199d0a0-0000-7000-8000-00000000b001';
    sessions.set(SESSION, row({ teacherUserId: earlier }));
    parties.set(earlier, { ...active('female', 'المعلمة هدى'), teacherApproved: true });
    await services.join({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect(trace.filter((step) => step.startsWith('lock'))).toEqual([
      `lock users ${earlier},${STUDENT}`,
    ]);
  });

  it('locks both accounts in one call, reads under the locks, commits, then creates the room and mints', async () => {
    const joined = await services.join({ userId: STUDENT }, { sessionId: SESSION }, log);

    expect(trace).toEqual([
      'begin',
      `read session as ${STUDENT}`,
      `lock users ${STUDENT},${TEACHER}`,
      `read session as ${STUDENT}`,
      `read parties ${STUDENT},${TEACHER}`,
      'commit',
      'createRoom',
      'createSessionToken',
    ]);
    const [room, token] = video.calls;
    expect(room).toEqual({
      operation: 'createRoom',
      args: [SESSION, { emptyTimeoutSeconds: 300, departureTimeoutSeconds: 20 }],
    });
    expect(token).toEqual({
      operation: 'createSessionToken',
      args: [SESSION, STUDENT, { validUntil: ENDS }],
    });
    expect(joined).toEqual({
      sessionId: SESSION,
      serverUrl: SERVER_URL,
      token: expect.stringMatching(/^credential_/) as unknown,
      validUntil: ENDS.toISOString(),
      // T084: the session's media key, as the port minted it with the token.
      mediaKey: mediaKeyOf(MEDIA_KEY_SECRET, SESSION),
    });
  });

  it('opens at startsAt − the lead and stays open until just before endsAt', async () => {
    now = OPENS;
    await expect(
      services.join({ userId: TEACHER }, { sessionId: SESSION }, log),
    ).resolves.toMatchObject({ sessionId: SESSION });
    now = new Date('2026-11-08T15:44:59.999Z');
    await expect(
      services.join({ userId: STUDENT }, { sessionId: SESSION }, log),
    ).resolves.toMatchObject({ sessionId: SESSION });
  });

  it('answers a rejoin with a new token for the same room (FR-435)', async () => {
    const first = await services.join({ userId: STUDENT }, { sessionId: SESSION }, log);
    const again = await services.join({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect(again.token).not.toBe(first.token);
    // `createRoom` is asked each time and answers the one room, as the port promises (idempotent).
    const rooms = video.calls.filter(({ operation }) => operation === 'createRoom');
    expect(rooms.map(({ args }) => args[0])).toEqual([SESSION, SESSION]);
    expect(video.roomOf(SESSION)).toBeDefined();
  });

  it('mints each party a token bound to themselves, never the other’s (R-GENDER-7)', async () => {
    const student = await services.join({ userId: STUDENT }, { sessionId: SESSION }, log);
    const teacher = await services.join({ userId: TEACHER }, { sessionId: SESSION }, log);
    expect(teacher.token).not.toBe(student.token);
    const minted = video.calls
      .filter(({ operation }) => operation === 'createSessionToken')
      .map(({ args }) => args.slice(0, 2));
    expect(minted).toEqual([
      [SESSION, STUDENT],
      [SESSION, TEACHER],
    ]);
  });

  // 004:T084 (SRS DEC-102, NFR-SEC-13): both participants of one session are handed one key, and
  // another session's participants another; the key is never in a log line (R-SEC-2).
  it('hands both parties of one session the same media key, and another session another (T084)', async () => {
    const student = await services.join({ userId: STUDENT }, { sessionId: SESSION }, log);
    const teacher = await services.join({ userId: TEACHER }, { sessionId: SESSION }, log);
    sessions.set(NEXT_SESSION, row({ id: NEXT_SESSION }));
    const next = await services.join({ userId: STUDENT }, { sessionId: NEXT_SESSION }, log);

    expect(student.mediaKey).toMatch(BASE64_32);
    expect(teacher.mediaKey).toBe(student.mediaKey);
    expect(next.mediaKey).toMatch(BASE64_32);
    expect(next.mediaKey).not.toBe(student.mediaKey);
  });

  it('writes the media key in no log line (T084, R-SEC-2)', async () => {
    const joined = await services.join({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect(joined.mediaKey).toMatch(BASE64_32);
    expect(JSON.stringify(lines)).not.toContain(joined.mediaKey);
  });

  it('writes the token and its credential in no log line (R-SEC-2)', async () => {
    const joined = await services.join({ userId: STUDENT }, { sessionId: SESSION }, log);
    const written = JSON.stringify(lines);
    expect(written).not.toContain(joined.token);
    expect(lines.map(({ msg, sessionId, userId }) => ({ msg, sessionId, userId }))).toEqual([
      { msg: 'A join token was issued', sessionId: SESSION, userId: STUDENT },
    ]);
  });
});

describe('sessions.join: refused, with no video call (FR-431, FR-432, FR-482, R-SESS-5)', () => {
  async function refused(userId: string, sessionId = SESSION): Promise<DomainError> {
    const refusal = await refusalOf(services.join({ userId }, { sessionId }, log));
    expect(video.calls, 'no room and no token for a refused join').toEqual([]);
    return refusal;
  }

  it('answers a non-party and a nonexistent session NOT_FOUND before any lock', async () => {
    expect((await refused(STRANGER)).code).toBe('NOT_FOUND');
    expect((await refused(STUDENT, NOWHERE)).code).toBe('NOT_FOUND');
    expect(trace.filter((step) => step.startsWith('lock'))).toEqual([]);
  });

  it('answers a counterparty of the other gender NOT_FOUND, as a nonexistent session', async () => {
    parties.set(TEACHER, { ...active('male', 'المعلم'), teacherApproved: true });
    const refusal = await refused(STUDENT);
    expect({ code: refusal.code, details: refusal.details }).toEqual({
      code: 'NOT_FOUND',
      details: undefined,
    });
  });

  it('reads the gender under the accounts’ locks, never from before them (K2)', async () => {
    // The join's own first read saw one gender; a correction committed while it waited on the
    // locks is what the read under them answers.
    underLock = () => {
      parties.set(TEACHER, { ...active('male', 'المعلم'), teacherApproved: true });
    };
    expect((await refused(STUDENT)).code).toBe('NOT_FOUND');
    expect(refusalLines()).toEqual([
      { sessionId: SESSION, userId: STUDENT, errorCode: 'NOT_FOUND', reason: 'gender_differs' },
    ]);
  });

  it('refuses ACCOUNT_RESTRICTED when either account is not active or the teacher not approved', async () => {
    const cases: [string, () => void][] = [
      [
        'teacher suspended',
        () => parties.set(TEACHER, { ...parties.get(TEACHER)!, accountStatus: 'suspended' }),
      ],
      [
        'teacher banned',
        () => parties.set(TEACHER, { ...parties.get(TEACHER)!, accountStatus: 'banned' }),
      ],
      [
        'teacher revoked',
        () => parties.set(TEACHER, { ...parties.get(TEACHER)!, teacherApproved: false }),
      ],
      [
        'student under an identity request',
        () =>
          parties.set(STUDENT, {
            ...parties.get(STUDENT)!,
            accountStatus: 'verification_required',
          }),
      ],
      [
        'student suspended',
        () => parties.set(STUDENT, { ...parties.get(STUDENT)!, accountStatus: 'suspended' }),
      ],
      ['teacher deleted', () => parties.delete(TEACHER)],
    ];
    const healthy = new Map(parties);
    for (const [, restrict] of cases) {
      parties = new Map(healthy);
      restrict();
      for (const caller of [STUDENT, TEACHER]) {
        if (!parties.has(caller)) continue;
        const refusal = await refused(caller);
        expect({ code: refusal.code, details: refusal.details }).toEqual({
          code: 'ACCOUNT_RESTRICTED',
          details: undefined,
        });
      }
    }
    expect(new Set(refusalLines().map(({ reason }) => reason))).toEqual(
      new Set(['party_not_active', 'teacher_not_approved']),
    );
  });

  it('refuses a session no longer scheduled SESSION_NOT_SCHEDULED', async () => {
    for (const status of [
      'cancelled_by_admin',
      'cancelled_by_agreement',
      'done',
      'disputed',
    ] as const) {
      sessions.set(SESSION, row({ status }));
      expect((await refused(STUDENT)).code).toBe('SESSION_NOT_SCHEDULED');
    }
  });

  it('refuses before the lead JOIN_NOT_OPEN with opensAt, and from endsAt JOIN_CLOSED', async () => {
    now = new Date('2026-11-08T14:44:59.999Z');
    const early = await refused(STUDENT);
    expect({ code: early.code, details: early.details }).toEqual({
      code: 'JOIN_NOT_OPEN',
      details: [{ path: 'opensAt', code: OPENS.toISOString() }],
    });
    now = ENDS;
    expect((await refused(TEACHER)).code).toBe('JOIN_CLOSED');
    expect(refusalLines()).toEqual([
      { sessionId: SESSION, userId: STUDENT, errorCode: 'JOIN_NOT_OPEN', reason: 'before_open' },
      { sessionId: SESSION, userId: TEACHER, errorCode: 'JOIN_CLOSED', reason: 'after_end' },
    ]);
  });

  it('rolls the transaction back on every refusal, so nothing it read is acted on', async () => {
    now = ENDS;
    await refused(STUDENT);
    expect(trace.at(-1)).toBe('rollback');
  });
});

// 004:T092 (SRS DEC-144; FR-431 as amended; Q8 (a)): with `early_join_lead_minutes` at the registry's
// default, 2, the join is refused 3 minutes before the start and admitted 2 minutes before it.
describe('sessions.join at the default early-join lead (004:T092)', () => {
  const lead = SETTINGS_REGISTRY['early_join_lead_minutes']?.default;
  const before = (minutes: number) => new Date(addMinutes(STARTS, -minutes));

  beforeEach(() => {
    SETTINGS['early_join_lead_minutes'] = lead as number;
  });
  afterEach(() => {
    SETTINGS['early_join_lead_minutes'] = 15;
  });

  it('is 2 minutes by default', () => {
    expect(lead).toBe(2);
  });

  it('refuses 3 minutes before the start JOIN_NOT_OPEN, the opening at 2 minutes before', async () => {
    now = before(3);
    const early = await refusalOf(services.join({ userId: STUDENT }, { sessionId: SESSION }, log));
    expect({ code: early.code, details: early.details }).toEqual({
      code: 'JOIN_NOT_OPEN',
      details: [{ path: 'opensAt', code: before(2).toISOString() }],
    });
    expect(video.calls).toEqual([]);
  });

  it('admits both parties from 2 minutes before the start', async () => {
    now = before(2);
    await expect(
      services.join({ userId: STUDENT }, { sessionId: SESSION }, log),
    ).resolves.toMatchObject({ sessionId: SESSION });
    await expect(
      services.join({ userId: TEACHER }, { sessionId: SESSION }, log),
    ).resolves.toMatchObject({ sessionId: SESSION });
  });
});

// T026: `dispute`, `canRaiseDispute` and `disputeClosesAt` (FR-473, FR-495; app-surface.md,
// `sessions.get`), read for the caller through the dispute view in the read's own transaction, after
// the cancellation; what the view decides (the window, the latest dispute, a cancelled session's
// none) is `dispute-view.spec.ts`'.
describe('sessions.get: the dispute (T026)', () => {
  const CLOSES = '2026-11-11T15:45:00.000Z';

  it('asks the view for the session as stored and the caller, and answers each party its own fields', async () => {
    sessions.set(SESSION, row({ status: 'disputed' }));
    disputeFields.set(STUDENT, {
      dispute: { status: 'open', raisedByMe: true, closesAt: CLOSES },
      canRaiseDispute: false,
      disputeClosesAt: CLOSES,
    });
    disputeFields.set(TEACHER, {
      dispute: { status: 'open', raisedByMe: false, closesAt: CLOSES },
      canRaiseDispute: false,
      disputeClosesAt: CLOSES,
    });
    const byStudent = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    const byTeacher = await services.get({ userId: TEACHER }, { sessionId: SESSION }, log);
    // T109: `attendance` is a scheduled session's alone.
    const { attendance: _attendance, ...settled } = studentSees;
    expect(byStudent).toEqual({
      ...settled,
      status: 'disputed',
      ...disputeFields.get(STUDENT),
    });
    expect(byTeacher.dispute).toEqual({ status: 'open', raisedByMe: false, closesAt: CLOSES });
    // 003:T131 (Q-8c; rule d): with its teacher, whose joining of a make-up's room ends his raise.
    expect(disputeAsked).toEqual([
      [[{ id: SESSION, status: 'disputed', endsAt: ENDS, teacherUserId: TEACHER }], STUDENT],
      [[{ id: SESSION, status: 'disputed', endsAt: ENDS, teacherUserId: TEACHER }], TEACHER],
    ]);
  });

  it('answers a session the caller may dispute now with its window, and no dispute', async () => {
    sessions.set(SESSION, row({ status: 'done' }));
    disputeFields.set(STUDENT, { canRaiseDispute: true, disputeClosesAt: CLOSES });
    const seen = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect(seen.canRaiseDispute).toBe(true);
    expect(seen.disputeClosesAt).toBe(CLOSES);
    expect('dispute' in seen).toBe(false);
  });

  it('asks nothing of the view for a session refused NOT_FOUND', async () => {
    await refusalOf(services.get({ userId: STRANGER }, { sessionId: SESSION }, log));
    expect(disputeAsked).toEqual([]);
  });
});

// T028 (FR-463, FR-464, FR-494; contracts/app-surface.md, `RemedyView`): `sessions.get`'s `remedy`,
// read on the same transaction: the proposal at the enrollment's slot's local start in the
// enrollment's zone, a pending counter with its `answerClosesAt` (D1), the refund offered while
// `awaiting_choice`, a frozen one with no proposal, and a lapsed one never shown.
describe('sessions.get: the remedy (T028)', () => {
  const offered = (values: Partial<RemedyViewRow>): RemedyViewRow => ({
    id: '0199d0a0-0000-7000-8000-00000000c001',
    status: 'awaiting_choice',
    kind: 'makeup',
    offeredAt: new Date('2026-11-12T08:00:00Z'),
    choiceClosesAt: new Date('2026-11-19T08:00:00Z'),
    proposedDate: new Date('2026-12-03T00:00:00Z'),
    counterDate: null,
    counterStartTimeLocal: null,
    counterTimezone: null,
    counterProposedAt: null,
    snapshotAnswerWindowHours: 72,
    makeupSessionId: null,
    // 003:T130 (rule d): where the make-up is placed.
    placement: 'proposal',
    fallbackReason: null,
    ...values,
  });

  it('answers no remedy on a session with none, and reads no slot', async () => {
    const answer = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect(answer.remedy).toBeUndefined();
    expect(trace.some((step) => step.startsWith('read slot'))).toBe(false);
  });

  // T111 of specs/003-booking (DEC-84): an `awaiting_choice` row offered before the change shows no
  // refund's choice any more.
  it('answers a remedy awaiting the choice: the proposal in the enrollment’s zone, no refund offered (T111)', async () => {
    remedies.set(SESSION, offered({}));
    const answer = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect(answer.remedy).toEqual({
      status: 'awaiting_choice',
      kind: 'makeup',
      offeredAt: '2026-11-12T08:00:00.000Z',
      choiceClosesAt: '2026-11-19T08:00:00.000Z',
      proposal: {
        localDate: '2026-12-03',
        startTimeLocal: '16:30',
        timezone: 'Africa/Cairo',
        startsAt: '2026-12-03T14:30:00Z',
      },
      canChooseRefund: false,
      // 003:T130 (rule d): where the make-up is placed.
      placement: 'proposal',
    });
    expect(trace).toContain(`read slot ${terms.slotId}`);
  });

  it('answers a pending counter with its answer window’s close, and no refund once proposed', async () => {
    remedies.set(
      SESSION,
      offered({
        status: 'counter_proposed',
        counterDate: new Date('2026-12-06T00:00:00Z'),
        counterStartTimeLocal: new Date('1970-01-01T18:00:00Z'),
        counterTimezone: 'Africa/Cairo',
        counterProposedAt: new Date('2026-11-13T09:30:00Z'),
      }),
    );
    const answer = await services.get({ userId: TEACHER }, { sessionId: SESSION }, log);
    expect(answer.remedy?.counter).toEqual({
      localDate: '2026-12-06',
      startTimeLocal: '18:00',
      timezone: 'Africa/Cairo',
      startsAt: '2026-12-06T16:00:00Z',
      answerClosesAt: '2026-11-16T09:30:00.000Z',
    });
    expect(answer.remedy?.canChooseRefund).toBe(false);
  });

  it('shows a frozen remedy with no proposal, a booked one with its make-up, and never a lapsed one', async () => {
    remedies.set(SESSION, offered({ status: 'frozen' }));
    const frozen = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect(frozen.remedy?.status).toBe('frozen');
    expect(frozen.remedy?.proposal).toBeUndefined();
    remedies.set(
      SESSION,
      offered({ status: 'booked', makeupSessionId: '0199d0a0-0000-7000-8000-00000000d009' }),
    );
    const booked = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect(booked.remedy?.makeupSessionId).toBe('0199d0a0-0000-7000-8000-00000000d009');
    remedies.set(SESSION, offered({ status: 'lapsed' }));
    expect(
      (await services.get({ userId: STUDENT }, { sessionId: SESSION }, log)).remedy,
    ).toBeUndefined();
  });

  // 006:T039 of specs/006-programme (ADR 0028 D1; ERD §15 rule 95): with N weekly times the proposal
  // shows the start of the time its date falls on, read by its weekday.
  it('shows a Sunday proposal at the Sunday time’s start, the Thursday time first (006:T039)', async () => {
    weeklySlotIds = [terms.slotId, SUNDAY_SLOT];
    try {
      remedies.set(SESSION, offered({ proposedDate: new Date('2026-12-06T00:00:00Z') }));
      const answer = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
      expect(answer.remedy?.proposal).toEqual({
        localDate: '2026-12-06',
        startTimeLocal: '19:00',
        timezone: 'Africa/Cairo',
        startsAt: '2026-12-06T17:00:00Z',
      });
    } finally {
      weeklySlotIds = undefined;
    }
  });

  // 006:T041 (Q-e1-2; owner-decisions §H 59 group 3, §H 61): a swap replaced Monday, held while a
  // session stands on it; Thursday and Sunday are current. A Monday proposal shows the held time.
  it('shows a Monday proposal at the held Monday time’s start after a swap (006:T041)', async () => {
    weeklySlotIds = [terms.slotId, SUNDAY_SLOT];
    heldSlotIds = [MONDAY_SLOT];
    try {
      remedies.set(SESSION, offered({ proposedDate: new Date('2026-12-07T00:00:00Z') }));
      const answer = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
      expect(answer.remedy?.proposal).toEqual({
        localDate: '2026-12-07',
        startTimeLocal: '18:00',
        timezone: 'Africa/Cairo',
        startsAt: '2026-12-07T16:00:00Z',
      });
    } finally {
      weeklySlotIds = undefined;
      heldSlotIds = undefined;
    }
  });
});

// 004:T084 (SRS DEC-105, FR-SESS-2, FR-ADMIN-20 (a); the note under T084, (3), Q-5 (a)):
// `sessions.encryptionFailed`, a participant's phone that could not set the session's media key or
// turn its encryption on. FR-SESS-2's checks as the join makes them: a non-party and a nonexistent
// session, and a counterparty of the other gender, answer one NOT_FOUND and write nothing. Locks
// (contracts/kernel.md, rule 2 and the general rule): both accounts in one call, in id order, then the
// enrollment (a `session_events` insert takes it), the session and the parties read again under them;
// then one `encryption_failed` row naming the caller's side and the database's instant, and, after
// the commit, one line of ids and a reason code.
describe('sessions.encryptionFailed (T084, DEC-105)', () => {
  it('records one encryption_failed event naming the student’s side and the database’s instant', async () => {
    databaseNow = new Date('2026-11-08T15:05:00.000Z');
    await services.encryptionFailed({ userId: STUDENT }, { sessionId: SESSION }, log);

    expect(recorded).toEqual([
      {
        enrollmentId: ENROLLMENT,
        sessionId: SESSION,
        kind: 'encryption_failed',
        party: 'student',
        occurredAt: databaseNow,
      },
    ]);
  });

  it('names the teacher’s side when the teacher’s phone failed', async () => {
    await services.encryptionFailed({ userId: TEACHER }, { sessionId: SESSION }, log);

    expect(recorded.map(({ party }) => party)).toEqual(['teacher']);
  });

  it('locks both accounts in id order, then the enrollment, reads under the locks, then writes and commits', async () => {
    await services.encryptionFailed({ userId: TEACHER }, { sessionId: SESSION }, log);

    expect(trace).toEqual([
      'begin',
      `read session as ${TEACHER}`,
      `lock users ${STUDENT},${TEACHER}`,
      `lock enrollment ${ENROLLMENT}`,
      `read session as ${TEACHER}`,
      `read parties ${STUDENT},${TEACHER}`,
      'record events',
      'commit',
    ]);
  });

  it('answers a non-party and a nonexistent session NOT_FOUND, as the join does, and writes nothing', async () => {
    for (const [userId, sessionId] of [
      [STRANGER, SESSION],
      [STUDENT, NOWHERE],
    ] as const) {
      const refused = await refusalOf(services.encryptionFailed({ userId }, { sessionId }, log));
      expect(refused.code).toBe('NOT_FOUND');
      expect(refused.details).toBeUndefined();
    }
    expect(recorded).toEqual([]);
    expect(trace.filter((step) => step.startsWith('lock'))).toEqual([]);
  });

  it('answers a counterparty of the other gender NOT_FOUND (FR-SESS-2), writing nothing', async () => {
    parties.set(TEACHER, { ...active('male', 'المعلم سامي'), teacherApproved: true });
    const refused = await refusalOf(
      services.encryptionFailed({ userId: STUDENT }, { sessionId: SESSION }, log),
    );

    expect(refused.code).toBe('NOT_FOUND');
    expect(recorded).toEqual([]);
    expect(trace.at(-1)).toBe('rollback');
  });

  it('writes one line of ids and a reason code, after the commit', async () => {
    await services.encryptionFailed({ userId: STUDENT }, { sessionId: SESSION }, log);

    expect(
      lines.map(({ msg, sessionId, userId, reason }) => ({ msg, sessionId, userId, reason })),
    ).toEqual([
      {
        msg: 'A participant could not encrypt the session',
        sessionId: SESSION,
        userId: STUDENT,
        reason: 'encryption_failed',
      },
    ]);
    // Beyond the logger's own fields (level, time, pid, hostname, msg), the ids and the reason only.
    expect(Object.keys(lines[0] ?? {}).sort()).toEqual(
      ['hostname', 'level', 'msg', 'pid', 'reason', 'sessionId', 'time', 'userId'].sort(),
    );
  });

  it('writes no such line when the record is not committed', async () => {
    const failing = createSessionsServices({
      transactions,
      settings,
      video,
      enrollmentSide,
      store: {
        ...store,
        recordEvents: () => Promise.reject(new Error('the insert failed')),
      },
      idempotency: {
        run: () => Promise.reject(new Error('nothing is keyed here')),
        // 003:T130 (rule d).
        runOn: () => Promise.reject(new Error('nothing is keyed here')),
      },
      notifications: { record: () => Promise.reject(new Error('no push is recorded here')) },
      clock: async () => databaseNow,
    });

    await expect(
      failing.encryptionFailed({ userId: STUDENT }, { sessionId: SESSION }, log),
    ).rejects.toThrow('the insert failed');
    expect(trace.at(-1)).toBe('rollback');
    expect(lines).toEqual([]);
  });
});

// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; Q-10 (a)): an agreed «did not happen» on the
// session reaches both parties as `notHeldAgreed` (who claimed, the reason, when it was agreed), the
// label's data; a claim on another session, or one refused or waiting, carries nothing.
describe('sessions.get: the agreed «did not happen» (006:T029, Q-10 (a))', () => {
  const claimOn = (sessionId: string, answer: 'agreed' | 'refused' | null) => ({
    by: 'student' as const,
    at: new Date('2026-11-08T18:00:00Z'),
    reason: 'المعلم لم يدخل',
    sessionId,
    answer,
    answeredAt: answer === null ? null : new Date('2026-11-09T09:00:00Z'),
  });

  it('carries the agreed claim on this session to the caller', async () => {
    assessmentClaim = claimOn(SESSION, 'agreed');
    const got = await services.get({ userId: STUDENT }, { sessionId: SESSION }, log);
    expect(got.notHeldAgreed).toEqual({
      by: 'student',
      reason: 'المعلم لم يدخل',
      answeredAt: '2026-11-09T09:00:00.000Z',
    });
  });

  it('carries nothing for a refused or waiting claim, or a claim on another session', async () => {
    for (const claim of [
      claimOn(SESSION, 'refused'),
      claimOn(SESSION, null),
      claimOn('0199d0a0-0000-7000-8000-0000000000ff', 'agreed'),
    ]) {
      assessmentClaim = claim;
      expect(
        (await services.get({ userId: STUDENT }, { sessionId: SESSION }, log)).notHeldAgreed,
      ).toBeUndefined();
    }
  });
});

// 006:T029 (the coordinator's word for lane p): `assessmentPostponeOpen`, whether the caller's party
// may still postpone the programme's assessment; absent where the programme no longer awaits its offer
// or there is none. Written before the field, run red first.
describe('sessions.get: assessmentPostponeOpen (006:T029)', () => {
  const facts = (
    studentPostponedAt: Date | null,
    state: 'awaiting_offer' | 'offered' = 'awaiting_offer',
  ) => ({
    state,
    kind: 'paid' as const,
    studentPostponedAt,
    teacherPostponedAt: null,
    claim: null,
  });
  const read = async (userId: string) =>
    (await services.get({ userId }, { sessionId: SESSION }, log)).assessmentPostponeOpen;

  it('is true for each party that has not postponed, false for one that has', async () => {
    assessmentFacts = facts(new Date('2026-11-01T10:00:00Z'));
    expect(await read(STUDENT)).toBe(false);
    expect(await read(TEACHER)).toBe(true);
  });

  it('is absent once the offer is sent, and with no programme', async () => {
    assessmentFacts = facts(null, 'offered');
    expect(await read(STUDENT)).toBeUndefined();
    assessmentFacts = null;
    expect(await read(STUDENT)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------------------------
// B-FA lane x (T030; Q-p1, Q-p2, the owner's «موافق», 2026-12-01): two read fields for the phone.
//   - `notHeldClaim`: the claim on this session still waiting for its answer, to both parties, with
//     the answer's deadline (`answerClosesAtOf`, the answer's own window: the claim + 48 h); null
//     once answered, from that deadline, or on another session. The example: a teacher's claim Sun
//     2026-11-08 20:00 Cairo, answerable until Tue 2026-11-10 20:00 Cairo.
//   - `noTimeCancelOpensAt`: to the student of an assessment awaiting its offer, booking's own read
//     (`noTimeCancelOpensAtFor`, the cancel's rule) through the side; null to the teacher, absent
//     once the offer is sent. Written before the fields, run red first.
describe('sessions.get: the waiting «did not happen» claim (B-FA lane x, Q-p1)', () => {
  const CLAIMED = new Date('2026-11-08T18:00:00Z');
  const ANSWER_BY = '2026-11-10T18:00:00.000Z';
  const waiting = (change: Record<string, unknown> = {}) => ({
    state: 'awaiting_offer' as const,
    kind: 'paid' as const,
    studentPostponedAt: null,
    teacherPostponedAt: null,
    claim: {
      by: 'teacher' as const,
      at: CLAIMED,
      reason: 'الطالب لم يدخل',
      sessionId: SESSION,
      answer: null,
      answeredAt: null,
      ...change,
    },
  });
  const claimOf = async (userId: string) =>
    (await services.get({ userId }, { sessionId: SESSION }, log)).notHeldClaim;

  it('reaches the other party with who, the reason, when and the answer’s deadline', async () => {
    assessmentFacts = waiting();
    expect(await claimOf(STUDENT)).toEqual({
      by: 'teacher',
      reason: 'الطالب لم يدخل',
      claimedAt: '2026-11-08T18:00:00.000Z',
      answerBy: ANSWER_BY,
    });
  });

  it('reaches the claimant too', async () => {
    assessmentFacts = waiting();
    expect((await claimOf(TEACHER))?.by).toBe('teacher');
  });

  it('is null once answered', async () => {
    assessmentFacts = waiting({ answer: 'refused', answeredAt: new Date('2026-11-09T09:00:00Z') });
    expect(await claimOf(STUDENT)).toBeNull();
  });

  it('is null from the answer’s deadline (the answer refused from it too)', async () => {
    assessmentFacts = waiting();
    databaseNow = new Date(ANSWER_BY);
    expect(await claimOf(STUDENT)).toBeNull();
  });

  it('is still waiting one second before the deadline', async () => {
    assessmentFacts = waiting();
    databaseNow = new Date(addSeconds(new Date(ANSWER_BY), -1));
    expect((await claimOf(STUDENT))?.answerBy).toBe(ANSWER_BY);
  });

  // Review 3, L2-3: the claim is answered inside the offer's window only.
  it('says the offer’s window’s end when it is earlier, and is null from it and once the offer is sent', async () => {
    assessmentFacts = waiting();
    offerCloses = new Date('2026-11-09T15:45:00.000Z');
    databaseNow = new Date('2026-11-09T15:44:59.000Z');
    expect((await claimOf(STUDENT))?.answerBy).toBe('2026-11-09T15:45:00.000Z');
    databaseNow = offerCloses;
    expect(await claimOf(STUDENT)).toBeNull();
    offerCloses = null;
    assessmentFacts = { ...waiting(), state: 'offered' };
    expect(await claimOf(STUDENT)).toBeNull();
  });

  it('is null for a claim on another session', async () => {
    assessmentFacts = waiting({ sessionId: '0199d0a0-0000-7000-8000-0000000000ff' });
    expect(await claimOf(STUDENT)).toBeNull();
  });
});

describe('sessions.get: noTimeCancelOpensAt (B-FA lane x, Q-p2)', () => {
  const OPENS_AT = new Date('2026-12-03T22:00:00Z');
  const awaiting = (state: 'awaiting_offer' | 'offered' = 'awaiting_offer') => ({
    state,
    kind: 'paid' as const,
    studentPostponedAt: null,
    teacherPostponedAt: new Date('2026-11-30T08:00:00Z'),
    claim: null,
  });
  const asked: string[] = [];
  const opensAtOf = async (userId: string) => {
    asked.length = 0;
    (enrollmentSide as { noTimeCancelOpensAt?: unknown }).noTimeCancelOpensAt = async (
      _tx: Transaction,
      enrollmentId: string,
    ) => {
      asked.push(enrollmentId);
      return OPENS_AT;
    };
    return (await services.get({ userId }, { sessionId: SESSION }, log)).noTimeCancelOpensAt;
  };

  it('answers the student booking’s instant for the enrollment', async () => {
    assessmentFacts = awaiting();
    expect(await opensAtOf(STUDENT)).toBe('2026-12-03T22:00:00.000Z');
    expect(asked).toEqual([ENROLLMENT]);
  });

  it('answers the teacher null, never asking', async () => {
    assessmentFacts = awaiting();
    expect(await opensAtOf(TEACHER)).toBeNull();
    expect(asked).toEqual([]);
  });

  it('is absent once the offer is sent, never asking', async () => {
    assessmentFacts = awaiting('offered');
    expect(await opensAtOf(STUDENT)).toBeUndefined();
    expect(asked).toEqual([]);
  });
});

// B-FA lane k, second run (006:T029; the owner's «أيوة الاتنين» on lane p's Q-p10 (a), 2026-12-01):
// `sessions.get`'s `notHeldClaimOpen`, the claim's own rule (`notHeldClaimOpenOf`) for the caller,
// on a programme's session only; the rule's boundaries are `assessment-not-held.service.spec.ts`'.
// The session ended Sunday 15:45Z: open until Tuesday 15:44:59.999Z. Red first.
describe('sessions.get: notHeldClaimOpen (B-FA lane k, Q-p10 (a))', () => {
  const awaiting = {
    state: 'awaiting_offer' as const,
    kind: 'paid' as const,
    studentPostponedAt: null,
    teacherPostponedAt: null,
    claim: null,
  };
  const openOf = async (userId: string) =>
    (await services.get({ userId }, { sessionId: SESSION }, log)).notHeldClaimOpen;

  beforeEach(() => {
    sessions = new Map([[SESSION, row({ status: 'done' })]]);
    databaseNow = new Date('2026-11-09T10:00:00.000Z');
  });

  it('is true to both parties on a held assessment awaiting its offer, inside the 48 h', async () => {
    assessmentFacts = awaiting;
    expect(await openOf(STUDENT)).toBe(true);
    expect(await openOf(TEACHER)).toBe(true);
  });

  it('is false from the 48th hour, once a claim was made, and once the offer is sent', async () => {
    assessmentFacts = awaiting;
    databaseNow = new Date('2026-11-10T15:45:00.000Z');
    expect(await openOf(STUDENT)).toBe(false);
    databaseNow = new Date('2026-11-09T10:00:00.000Z');
    assessmentFacts = {
      ...awaiting,
      claim: {
        by: 'teacher',
        at: new Date('2026-11-08T18:00:00Z'),
        reason: 'لم تتم',
        sessionId: SESSION,
        answer: 'refused',
        answeredAt: new Date('2026-11-09T08:00:00Z'),
      },
    };
    expect(await openOf(STUDENT)).toBe(false);
    assessmentFacts = { ...awaiting, state: 'offered' };
    expect(await openOf(STUDENT)).toBe(false);
  });

  it('is false from the offer’s window’s end (review 3, L2-3)', async () => {
    assessmentFacts = awaiting;
    offerCloses = databaseNow;
    expect(await openOf(STUDENT)).toBe(false);
  });

  it('is false while the counterparty’s account is not active', async () => {
    assessmentFacts = awaiting;
    parties.set(TEACHER, { ...active('female', 'المعلمة سارة'), accountStatus: 'suspended' });
    expect(await openOf(STUDENT)).toBe(false);
  });

  it('is absent on a session of no programme', async () => {
    expect(await openOf(STUDENT)).toBeUndefined();
  });
});
