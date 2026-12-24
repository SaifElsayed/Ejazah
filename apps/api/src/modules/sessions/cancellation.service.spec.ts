// T021 of specs/004-sessions — `sessions.cancellation.request` and `.answer` as the service decides
// them (FR-456, FR-457, FR-458, FR-461, FR-485, FR-495; SC-411; research R-310; contracts/
// app-surface.md, "`sessions.cancellation`"; contracts/kernel.md, the rows «cancellation request, a
// decline» and «cancellation accepted»). Written before the service, and run red first.
//
// Over a store that records what it is asked, in order, beside the transaction's begin and commit,
// so the spec reads the order the kernel's rows name: the accounts (both, one call), for an
// acceptance the teacher's slots' key, the enrollment, the session, for an acceptance the session's
// remedies, then the request; the session, the request and the accounts read again under the locks,
// and the database's clock read after them. What the database refuses or writes is
// tests/db-integrity/cancellation-requests.spec.ts'.
//
//   - a party requests a scheduled session not yet started, keyed by the kernel's idempotency; a
//     non-party, a nonexistent session and the other gender answer one NOT_FOUND; a session no
//     longer scheduled SESSION_NOT_SCHEDULED; at or after the start CANCELLATION_EXPIRED, one
//     millisecond before it admitted (no minimum notice, decision 14 (ii)); an open request
//     CANCELLATION_PENDING with its id;
//   - the counterparty answers: accept cancels the session by agreement, decline leaves it; the
//     requester, a non-party and the other gender NOT_FOUND; a session no longer scheduled
//     SESSION_NOT_SCHEDULED and at or after the start CANCELLATION_EXPIRED, each read under the
//     locks, nothing written; a request no longer pending CONFLICT;
//   - one `session_events` row per request and answer, at the clock read under the locks;
//   - every refusal one info line with the ids, the code and the reason, nothing else;
//   - 005:T016 (FR-619; the note under T016, Q-N3 (a)): a request records `cancellation_requested`
//     to the other party, an answer `cancellation_request_accepted` or `_declined` to the
//     requester, each last on its transaction with the request's list bound to it; a refusal and a
//     replay record nothing. That each commits with its row is
//     tests/db-integrity/cancellation-notices.spec.ts'.
//
// 004:T090 of specs/004-sessions (SRS DEC-132; FR-456 to FR-459 as amended, FR-515): the move
// request on this machinery. The cases above run 24 hours before the session (`move_request_notice
// _hours` 12, so the request lapses at 03:00Z, the session's start less 12 hours); the student names
// the free later time «Tue 11/10 17:00 Cairo», the teacher none; a request of before T090 (no time)
// is accepted as before, its make-up offered. The occurrences and the move's booking are faked
// (`makeup-options.spec.ts` and `makeup-booking.service.spec.ts` read them); the cases at the end
// read the switch, the notice, the week, the earliest time, the hold and the acceptance's booking.
import { Writable } from 'node:stream';

import { addMinutes, addSeconds } from '@ijazah/time';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { isRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotentRequest } from '../../platform/idempotency/idempotency.service.js';
import type { LiveBus, LiveMessage } from '../../platform/live/live-bus.js';
import {
  type LivePublisher,
  publisherOn,
  RequestLive,
} from '../../platform/live/live-publisher.js';
import { createLogger, type Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { CancellationRequestRow, RequestedTime } from './cancellation.repository.js';
import {
  type CancellationDependencies,
  type CancellationServices,
  type CancellationStore,
  createCancellationServices,
} from './cancellation.service.js';
import type { EnrollmentTerms } from './enrollment-side.port.js';
import type { NewMakeupRow } from './makeup-booking.repository.js';
import type { MoveBookingStore } from './makeup-booking.service.js';
import type { MakeupOccurrence, MoveOccurrences } from './makeup-options.js';
import type { Offered } from './remedy-offer.service.js';
import type { SessionEventRecord } from './session-events.repository.js';
import type { PartySessionRow } from './sessions.repository.js';

const SESSION = '0199d0a0-0000-7000-8000-00000000a001';
const ENROLLMENT = '0199d0a0-0000-7000-8000-00000000e001';
const STUDENT = '0199d0a0-0000-7000-8000-00000000c001';
const TEACHER = '0199d0a0-0000-7000-8000-00000000c002';
const STRANGER = '0199d0a0-0000-7000-8000-00000000c003';
const REQUEST = '0199d0a0-0000-7000-8000-00000000d001';
const OTHER_REQUEST = '0199d0a0-0000-7000-8000-00000000d002';
const NEW_REQUEST = '0199d0a0-0000-7000-8000-00000000d0ff';
const OTHER_SESSION = '0199d0a0-0000-7000-8000-00000000a002';
const NOWHERE = '0199d0a0-0000-7000-8000-00000000a0ff';
const KEY = 'cancel-key-0199d0a0-0001';

/** Sunday 2026-11-08, 17:00 to 17:45 in Cairo (+02:00). */
const STARTS = new Date('2026-11-08T15:00:00.000Z');
const ENDS = new Date('2026-11-08T15:45:00.000Z');
/** 004:T090: the lapse of a request with no new time or a later one, 12 hours before the start. */
const LAPSE = new Date('2026-11-08T03:00:00.000Z');
/** T114: the latest sending, the time to answer (6 hours) before the lapse. */
const SENDABLE_UNTIL = new Date('2026-11-07T21:00:00.000Z');
/** One millisecond before the lapse. */
const JUST_BEFORE = new Date('2026-11-08T02:59:59.999Z');
/** 004:T090: the teacher's make-up-only time and the occurrences read of it. */
const MAKEUP_TIME = '0199d0a0-0000-7000-8000-00000000f0a1';
const MOVE_REMEDY = '0199d0a0-0000-7000-8000-00000000c0e1';
const MOVED_SESSION = '0199d0a0-0000-7000-8000-00000000a0e1';
const occurrence = (
  localDate: string,
  startTimeLocal: string,
  startsAt: string,
  overrides: Partial<MakeupOccurrence> = {},
): MakeupOccurrence => ({
  makeupTimeId: MAKEUP_TIME,
  localDate: localDate as MakeupOccurrence['localDate'],
  startTimeLocal: startTimeLocal as MakeupOccurrence['startTimeLocal'],
  timezone: 'Africa/Cairo',
  startsAt: new Date(startsAt),
  endsAt: new Date(addMinutes(new Date(startsAt), 45)),
  durationMinutes: 45,
  state: 'free',
  ...overrides,
});
/** Tue 2026-11-10 17:00 Cairo, a later time. */
const LATER = occurrence('2026-11-10', '17:00:00', '2026-11-10T15:00:00.000Z');
const LATER_TIME: RequestedTime = {
  makeupTimeId: MAKEUP_TIME,
  localDate: LATER.localDate,
  startTimeLocal: LATER.startTimeLocal,
  timezone: 'Africa/Cairo',
};
const PICK = { makeupTimeId: MAKEUP_TIME, localDate: '2026-11-10' };

const session = (overrides: Partial<PartySessionRow> = {}): PartySessionRow => ({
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

const request = (overrides: Partial<CancellationRequestRow> = {}): CancellationRequestRow => ({
  id: REQUEST,
  sessionId: SESSION,
  requestedByUserId: STUDENT,
  reason: 'سفر طارئ',
  status: 'pending',
  // A request of before 004:T090 unless a case names its time.
  requested: null,
  createdAt: new Date('2026-10-01T00:00:00.000Z'),
  ...overrides,
});

let trace: string[];
let sessions: Map<string, PartySessionRow>;
let requests: Map<string, CancellationRequestRow>;
let genders: Map<string, 'male' | 'female'>;
let events: SessionEventRecord[];
let written: string[];
/** Applied once the request's own lock is taken: what another transaction committed meanwhile. */
let underLock: (() => void) | undefined;
/** What the insert does instead of inserting, when a spec makes the database refuse it. */
let insertRefusal: Error | undefined;
let now: Date;
let keyed: IdempotentRequest[];
let lines: Record<string, unknown>[];
/** T028: what the offer at an acceptance answers. */
let offerAnswer: Offered | null;
const REMEDY = '0199d0a0-0000-7000-8000-00000000c0de';
let log: Logger;
let services: CancellationServices;
/** 004:T090: the occurrences the reading answers, the settings, the previous session's end. */
let offered: MakeupOccurrence[];
let settingValues: Record<string, number>;
let previousEndsAt: Date | null;
/** 004:T090: what the move's booking inserted, and what its insert throws instead. */
let booked: NewMakeupRow[];
let makeupRefusal: Error | undefined;

const tx = {} as Transaction;

/** 005:T016: a push as the service hands it, with the list bound to its transaction then. */
interface Notice {
  readonly userId: string;
  readonly type: string;
  readonly payload: unknown;
  readonly bound: LivePublisher | undefined;
}
let notices: Notice[];

/** 005:T016: the writer as the service sees it (`NotificationWriter.record`, bound by `main.ts`). */
const notifications = {
  record: async (
    on: Transaction,
    notice: { readonly userId: string; readonly type: string; readonly payload: unknown },
  ) => {
    trace.push(`notify ${notice.type} for ${notice.userId}`);
    notices.push({ ...notice, bound: publisherOn(on) });
    return { notificationId: '0199d0a0-0000-7000-8000-00000000f001' };
  },
};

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

/** The kernel's idempotency as the service sees it: the key recorded, the effect in a transaction. */
const idempotency = {
  run: <T>(keyedRequest: IdempotentRequest, effect: (tx: Transaction) => Promise<T>) => {
    keyed.push(keyedRequest);
    return transactions.run(effect);
  },
};

const partyOf = (row: PartySessionRow, userId: string) =>
  row.studentUserId === userId || row.teacherUserId === userId;

const store: CancellationStore = {
  sessionOfParty: async (_tx, sessionId, userId) => {
    trace.push(`read session as ${userId}`);
    const found = sessions.get(sessionId);
    return found !== undefined && partyOf(found, userId) ? found : null;
  },
  requestOfParty: async (_tx, requestId, userId) => {
    trace.push(`read request as ${userId}`);
    const found = requests.get(requestId);
    const its = found === undefined ? undefined : sessions.get(found.sessionId);
    return found !== undefined && its !== undefined && partyOf(its, userId) ? found : null;
  },
  partiesOf: async (_tx, userIds) => {
    trace.push(`read parties ${[...userIds].join(',')}`);
    return new Map(
      userIds.flatMap((id) => {
        const gender = genders.get(id);
        return gender === undefined ? [] : [[id, { gender }] as const];
      }),
    );
  },
  lockAccounts: async (_tx, userIds) => {
    trace.push(`lock users ${[...userIds].join(',')}`);
  },
  lockTeacherSlots: async (_tx, teacherUserId) => {
    trace.push(`lock key teacher-slots ${teacherUserId}`);
  },
  lockSlots: async (_tx, ids) => {
    trace.push(`lock slots ${[...ids].join(',')}`);
  },
  keptMakeupTimesOf: async (_tx, teacherUserId) => {
    trace.push(`read kept makeup times of ${teacherUserId}`);
    return [{ id: MAKEUP_TIME }] as never;
  },
  lockMakeupTimes: async (_tx, ids) => {
    trace.push(`lock makeup times ${[...ids].join(',')}`);
  },
  previousSessionEndOf: async () => {
    trace.push('read previous session end');
    return previousEndsAt;
  },
  partyRequestsSince: async (_tx, enrollmentId, userId, since) => {
    trace.push(`count requests of ${userId} since ${since.toISOString()}`);
    return [...requests.values()]
      .filter(
        (row) =>
          sessions.get(row.sessionId)?.enrollmentId === enrollmentId &&
          row.requestedByUserId === userId &&
          row.createdAt.getTime() > since.getTime(),
      )
      .map(({ status, createdAt, requested, sessionId }) => ({
        status,
        createdAt,
        requested,
        sessionStartsAt: sessions.get(sessionId)?.startsAt ?? STARTS,
      }));
  },
  lockSessions: async (_tx, ids) => {
    trace.push(`lock sessions ${[...ids].join(',')}`);
  },
  lockRemediesOf: async (_tx, sessionId) => {
    trace.push(`lock remedies of ${sessionId}`);
  },
  lockRequests: async (_tx, ids) => {
    trace.push(`lock requests ${[...ids].join(',')}`);
    underLock?.();
  },
  pendingRequestOf: async (_tx, sessionId) => {
    trace.push(`read pending of ${sessionId}`);
    return (
      [...requests.values()].find((row) => row.sessionId === sessionId && row.status === 'pending')
        ?.id ?? null
    );
  },
  requestById: async (_tx, id) => {
    trace.push(`read request ${id}`);
    return requests.get(id) ?? null;
  },
  insertRequest: async (_tx, row) => {
    trace.push(`insert request on ${row.sessionId} by ${row.requestedByUserId}`);
    if (insertRefusal !== undefined) throw insertRefusal;
    written.push(`request ${row.reason}`);
    if (row.requested) {
      written.push(`requested ${row.requested.localDate} ${row.requested.startTimeLocal}`);
    }
    requests.set(NEW_REQUEST, { id: NEW_REQUEST, ...row, status: 'pending', createdAt: now });
    return NEW_REQUEST;
  },
  answerRequest: async (_tx, id, answer, at, picked) => {
    trace.push(`answer ${id} ${answer}`);
    const found = requests.get(id);
    if (found?.status !== 'pending') return false;
    written.push(`answer ${id} ${answer} at ${at.toISOString()}`);
    if (picked) written.push(`picked ${picked.localDate} ${picked.startTimeLocal}`);
    requests.set(id, { ...found, status: answer, ...(picked ? { requested: picked } : {}) });
    return true;
  },
  cancelByAgreement: async (_tx, sessionId) => {
    trace.push(`cancel session ${sessionId}`);
    const found = sessions.get(sessionId);
    if (found?.status !== 'scheduled') return false;
    written.push(`session ${sessionId} cancelled_by_agreement`);
    sessions.set(sessionId, { ...found, status: 'cancelled_by_agreement' });
    return true;
  },
  recordEvents: async (_tx, records) => {
    trace.push(`record ${records.map(({ kind }) => kind).join(',')}`);
    events.push(...records);
  },
};

const SLOT = '0199d0a0-0000-7000-8000-00000000b0a1';
const enrollments: CancellationDependencies['enrollments'] = {
  lockEnrollments: async (_tx: Transaction, ids: readonly string[]) => {
    trace.push(`lock enrollments ${[...ids].join(',')}`);
  },
  // 004:T090: the enrollment's weekly slot, locked before the make-up times at an acceptance.
  enrollmentFor: async () => {
    trace.push('read enrollment terms');
    return { slotId: SLOT } as unknown as EnrollmentTerms;
  },
  heldTimesOf: async () => {
    throw new Error('read by the occurrences, faked here');
  },
  programmeTimesOf: async () => {
    throw new Error('read by the occurrences, faked here');
  },
};

/** 004:T090: the settings as `settings` holds them, an unknown key a fault. */
const settings: SettingsReader = {
  read: async (key, schema) => {
    const value = settingValues[key];
    if (value === undefined) throw new Error(`unexpected setting ${key}`);
    return schema.parse(value);
  },
};

/** 004:T090: the occurrences in the window, the held time of `exceptRequestId` left out. */
const occurrences: MoveOccurrences = {
  readingIn: async (_tx, _subject, window, _now, exceptRequestId) => {
    trace.push(`read occurrences except ${exceptRequestId ?? '-'}`);
    return {
      kept: 1,
      minimum: 0,
      postponedAssessment: false,
      occurrences: offered.filter(
        ({ startsAt }) =>
          startsAt.getTime() >= window.from.getTime() && startsAt.getTime() < window.to.getTime(),
      ),
    };
  },
};

/** 004:T090: an accepted move's booking writes. */
const moveBooking: MoveBookingStore = {
  insertRemedy: async (_tx, sessionId, row) => {
    trace.push(`insert remedy on ${sessionId} ${row.status} ${row.placement ?? '-'}`);
    return MOVE_REMEDY;
  },
  remedyToBook: async (_tx, remedyId) => ({
    id: remedyId,
    sessionId: SESSION,
    enrollmentId: ENROLLMENT,
    studentUserId: STUDENT,
    teacherUserId: TEACHER,
    status: 'proposed',
    proposedDate: null,
    counter: null,
    placement: 'makeup_times',
    programmeMonth: 2,
    sessionStatus: 'cancelled_by_agreement',
  }),
  lastSequenceOf: async () => 7,
  insertMakeup: async (_tx, row) => {
    trace.push(`insert makeup at ${row.scheduledStartAt.toISOString()}`);
    if (makeupRefusal !== undefined) throw makeupRefusal;
    booked.push(row);
    return MOVED_SESSION;
  },
  markBooked: async (_tx, remedyId, from) => {
    trace.push(`book remedy ${remedyId} from ${from.join(',')}`);
    return true;
  },
  recordEvents: async (_tx, records) => {
    trace.push(`record ${records.map(({ kind }) => kind).join(',')}`);
    events.push(...records);
  },
};

/** The services over this file's fakes, `overrides` replacing what a case changes. */
const build = (overrides: Partial<CancellationDependencies> = {}): CancellationServices =>
  createCancellationServices({
    transactions,
    idempotency,
    enrollments,
    settings,
    store,
    notifications,
    occurrences,
    moveBooking,
    // T028: the make-up a request of before T090 owes, offered on its transaction under its locks.
    offer: {
      offerLocked: async (_tx, sessionId) => {
        trace.push(`offer ${sessionId}`);
        return offerAnswer;
      },
    },
    clock: async () => {
      trace.push('clock');
      return now;
    },
    ...overrides,
  });

beforeEach(() => {
  trace = [];
  sessions = new Map([[SESSION, session()]]);
  requests = new Map();
  genders = new Map([
    [STUDENT, 'female'],
    [TEACHER, 'female'],
    [STRANGER, 'female'],
  ]);
  events = [];
  notices = [];
  written = [];
  underLock = undefined;
  insertRefusal = undefined;
  // 004:T090: a day before the session, so the notice (12 hours) is kept.
  now = new Date('2026-11-07T15:00:00.000Z');
  offered = [LATER];
  settingValues = {
    move_request_enabled: 1,
    move_request_notice_hours: 12,
    // T114 (SRS DEC-197): the other party's time to answer.
    move_request_answer_hours: 6,
    move_request_earliest_lead_hours: 24,
    move_requests_per_week: 1,
    first_session_lead_hours: 0,
    makeup_time_horizon_days: 14,
    makeup_choice_window_days: 3,
    makeup_counter_answer_hours: 24,
  };
  previousEndsAt = null;
  booked = [];
  makeupRefusal = undefined;
  keyed = [];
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
  offerAnswer = {
    remedyId: REMEDY,
    sessionId: SESSION,
    enrollmentId: ENROLLMENT,
    status: 'proposed',
    proposedDate: '2026-12-03',
    reoffered: false,
    // 003:T130 (rule d): where the remedy is placed, which every offer answers now.
    teacherUserId: '0199d0a0-0000-7000-8000-0000000000a2',
    placement: 'proposal',
    fallbackReason: null,
  };
  services = build();
});

/**
 * The refusal `call` threw, each one marked «logged» where it was logged, so `onError` writes no
 * second line (PR #130's review, round 1, Minor 4).
 */
async function refusalOf(call: Promise<unknown>): Promise<DomainError> {
  try {
    await call;
  } catch (error) {
    if (error instanceof DomainError) {
      expect(isRefusalLogged(error), `${error.code} marked «logged»`).toBe(true);
      return error;
    }
    throw error;
  }
  throw new Error('answered where it must be refused');
}

/** The log lines that name a refusal, without the logger's own fields. */
function refusalLines(): Record<string, unknown>[] {
  return lines
    .filter((line) => typeof line['errorCode'] === 'string')
    .map(({ msg: _msg, level: _level, time: _time, pid: _pid, hostname: _host, ...rest }) => rest);
}

/** T066: the request's after-commit list, for a case that reads no event. */
const quiet: LivePublisher = { afterCommit: () => undefined };

/** 004:T090: the student names the free later time, the teacher none, unless a case says. */
const ask = (
  userId: string,
  sessionId = SESSION,
  live: LivePublisher = quiet,
  named: { readonly makeupTimeId?: string; readonly localDate?: string } | null = userId === STUDENT
    ? PICK
    : null,
) =>
  services.request(
    { userId },
    { sessionId, reason: 'سفر طارئ', ...named, idempotencyKey: KEY },
    log,
    live,
  );

const answer = (
  userId: string,
  accept: boolean,
  requestId = REQUEST,
  live: LivePublisher = quiet,
  picked: { readonly makeupTimeId?: string; readonly localDate?: string } = {},
) => services.answer({ userId }, { requestId, accept, ...picked }, log, live);

describe('sessions.cancellation.request: admitted (FR-456, R-310)', () => {
  it('a party asks, keyed by the kernel under the request without its key, and is answered pending until its lapse (004:T090)', async () => {
    expect(await ask(STUDENT)).toEqual({
      requestId: NEW_REQUEST,
      status: 'pending',
      expiresAt: LAPSE.toISOString(),
    });
    expect(keyed).toEqual([
      {
        scope: 'sessions.cancellation.request',
        key: KEY,
        actorId: STUDENT,
        input: { sessionId: SESSION, reason: 'سفر طارئ', ...PICK },
      },
    ]);
    expect(written).toEqual(['request سفر طارئ', 'requested 2026-11-10 17:00:00']);
  });

  it('the teacher asks as well (either participant)', async () => {
    expect((await ask(TEACHER)).status).toBe('pending');
    expect(requests.get(NEW_REQUEST)?.requestedByUserId).toBe(TEACHER);
  });

  it('locks the accounts, the key, the kept make-up times, the enrollment, the session, then reads again under them (kernel.md, «cancellation request, a decline»; 004:T090)', async () => {
    await ask(STUDENT);
    expect(trace).toEqual([
      'begin',
      `read session as ${STUDENT}`,
      `lock users ${STUDENT},${TEACHER}`,
      `lock key teacher-slots ${TEACHER}`,
      `read kept makeup times of ${TEACHER}`,
      `lock makeup times ${MAKEUP_TIME}`,
      `lock enrollments ${ENROLLMENT}`,
      `lock sessions ${SESSION}`,
      `read pending of ${SESSION}`,
      `read session as ${STUDENT}`,
      `read parties ${STUDENT},${TEACHER}`,
      'clock',
      `count requests of ${STUDENT} since 2026-10-31T15:00:00.000Z`,
      'read previous session end',
      'read occurrences except -',
      `insert request on ${SESSION} by ${STUDENT}`,
      'record cancellation_requested',
      // 005:T016: the push, last on the transaction.
      `notify cancellation_requested for ${TEACHER}`,
      'commit',
    ]);
  });

  it('locks the two accounts in id order whichever is the student (rule 2)', async () => {
    const earlier = '0199d0a0-0000-7000-8000-00000000b001';
    sessions.set(SESSION, session({ teacherUserId: earlier }));
    genders.set(earlier, 'female');
    await ask(STUDENT);
    expect(trace).toContain(`lock users ${earlier},${STUDENT}`);
  });

  it('writes one cancellation_requested row at the clock read under the locks (FR-495)', async () => {
    await ask(STUDENT);
    expect(events).toEqual([
      {
        enrollmentId: ENROLLMENT,
        sessionId: SESSION,
        kind: 'cancellation_requested',
        occurredAt: now,
      },
    ]);
  });

  it('admits a request 18 hours before the start, the notice and the time to answer (004:T090, T114)', async () => {
    now = SENDABLE_UNTIL;
    expect((await ask(STUDENT)).status).toBe('pending');
  });

  it('admits a new request once an earlier one was declined', async () => {
    requests.set(OTHER_REQUEST, request({ id: OTHER_REQUEST, status: 'declined' }));
    expect((await ask(TEACHER)).requestId).toBe(NEW_REQUEST);
  });
});

describe('sessions.cancellation.request: refused, nothing written', () => {
  it('a non-party, a nonexistent session and the other gender answer one NOT_FOUND, locking nothing for the first two (R-GENDER-2)', async () => {
    const stranger = await refusalOf(ask(STRANGER));
    const nowhere = await refusalOf(ask(STUDENT, NOWHERE));
    expect(trace.filter((step) => step.startsWith('lock'))).toEqual([]);
    genders.set(TEACHER, 'male');
    const otherGender = await refusalOf(ask(STUDENT));
    for (const refusal of [stranger, nowhere, otherGender]) {
      expect({ code: refusal.code, message: refusal.message, details: refusal.details }).toEqual({
        code: 'NOT_FOUND',
        message: new DomainError('NOT_FOUND').message,
        details: undefined,
      });
    }
    expect(written).toEqual([]);
    expect(events).toEqual([]);
    expect(refusalLines()).toEqual([
      { sessionId: SESSION, userId: STRANGER, errorCode: 'NOT_FOUND', reason: 'not_a_party' },
      { sessionId: NOWHERE, userId: STUDENT, errorCode: 'NOT_FOUND', reason: 'not_a_party' },
      { sessionId: SESSION, userId: STUDENT, errorCode: 'NOT_FOUND', reason: 'gender_differs' },
    ]);
  });

  it.each(['cancelled_by_admin', 'cancelled_by_agreement', 'done'] as const)(
    'a session %s is SESSION_NOT_SCHEDULED',
    async (status) => {
      sessions.set(SESSION, session({ status }));
      expect((await refusalOf(ask(STUDENT))).code).toBe('SESSION_NOT_SCHEDULED');
      expect(written).toEqual([]);
      expect(refusalLines()).toEqual([
        {
          sessionId: SESSION,
          userId: STUDENT,
          errorCode: 'SESSION_NOT_SCHEDULED',
          reason: 'not_scheduled',
        },
      ]);
    },
  );

  it.each([
    ['11 h 59 min before the start', new Date('2026-11-08T03:01:00.000Z')],
    ['one millisecond after the notice', new Date('2026-11-08T03:00:00.001Z')],
    ['at the start', STARTS],
    ['after the start', new Date('2026-11-08T15:01:00.000Z')],
  ])('%s is CANCELLATION_EXPIRED (FR-458; 004:T090)', async (_name, at) => {
    now = at;
    expect((await refusalOf(ask(STUDENT))).code).toBe('CANCELLATION_EXPIRED');
    expect(written).toEqual([]);
    expect(refusalLines()).toEqual([
      {
        sessionId: SESSION,
        userId: STUDENT,
        errorCode: 'CANCELLATION_EXPIRED',
        reason: 'too_late',
      },
    ]);
  });

  it.each([
    ['the counterparty', TEACHER],
    ['the caller', STUDENT],
  ])(
    'an open request of %s is CANCELLATION_PENDING with its id, locked and read again first',
    async (_name, by) => {
      requests.set(REQUEST, request({ requestedByUserId: by }));
      const refusal = await refusalOf(ask(STUDENT));
      expect({ code: refusal.code, details: refusal.details }).toEqual({
        code: 'CANCELLATION_PENDING',
        details: [{ path: 'requestId', code: REQUEST }],
      });
      expect(trace.slice(trace.indexOf(`read pending of ${SESSION}`))).toEqual([
        `read pending of ${SESSION}`,
        `lock requests ${REQUEST}`,
        `read pending of ${SESSION}`,
        `read session as ${STUDENT}`,
        `read parties ${STUDENT},${TEACHER}`,
        'clock',
        'rollback',
      ]);
      expect(written).toEqual([]);
      expect(refusalLines()).toEqual([
        {
          sessionId: SESSION,
          userId: STUDENT,
          errorCode: 'CANCELLATION_PENDING',
          reason: 'request_pending',
          requestId: REQUEST,
        },
      ]);
    },
  );

  it('the database refusing a second pending request (rule 45) is CANCELLATION_PENDING', async () => {
    // The adapter's error as `db-errors.ts` reads it (its own spec reads a real one).
    insertRefusal = Object.assign(new Error('unique'), {
      meta: {
        driverAdapterError: {
          name: 'DriverAdapterError',
          cause: {
            originalCode: '23505',
            originalMessage: '',
            constraint: { index: 'cancellation_requests_one_pending_key' },
          },
        },
      },
    });
    const refusal = await refusalOf(ask(STUDENT));
    expect({ code: refusal.code, details: refusal.details }).toEqual({
      code: 'CANCELLATION_PENDING',
      details: undefined,
    });
    expect(refusalLines()).toEqual([
      {
        sessionId: SESSION,
        userId: STUDENT,
        errorCode: 'CANCELLATION_PENDING',
        reason: 'request_pending',
      },
    ]);
  });

  it('any other failure of the insert is thrown as it is', async () => {
    insertRefusal = new Error('the database is down');
    await expect(ask(STUDENT)).rejects.toBe(insertRefusal);
  });
});

describe('sessions.cancellation.answer: admitted (FR-457, FR-458, R-310)', () => {
  beforeEach(() => {
    requests.set(REQUEST, request());
  });

  it('the counterparty declines: the request declined, the session standing, one cancellation_declined row', async () => {
    expect(await answer(TEACHER, false)).toEqual({
      requestId: REQUEST,
      status: 'declined',
      sessionStatus: 'scheduled',
    });
    expect(written).toEqual([`answer ${REQUEST} declined at ${now.toISOString()}`]);
    expect(events).toEqual([
      {
        enrollmentId: ENROLLMENT,
        sessionId: SESSION,
        kind: 'cancellation_declined',
        occurredAt: now,
      },
    ]);
  });

  it("a decline takes kernel.md's «cancellation request, a decline» row: users, enrollments, sessions, the request", async () => {
    await answer(TEACHER, false);
    expect(trace).toEqual([
      'begin',
      `read request as ${TEACHER}`,
      `read session as ${TEACHER}`,
      `lock users ${STUDENT},${TEACHER}`,
      `lock enrollments ${ENROLLMENT}`,
      `lock sessions ${SESSION}`,
      `lock requests ${REQUEST}`,
      `read request ${REQUEST}`,
      `read session as ${TEACHER}`,
      `read parties ${STUDENT},${TEACHER}`,
      'clock',
      `answer ${REQUEST} declined`,
      'record cancellation_declined',
      // 005:T016: the push, last on the transaction.
      `notify cancellation_request_declined for ${STUDENT}`,
      'commit',
    ]);
  });

  it('the counterparty accepts: the request accepted, the session cancelled by agreement, no penalty, one cancellation_accepted row (FR-457, FR-485)', async () => {
    expect(await answer(TEACHER, true)).toEqual({
      requestId: REQUEST,
      status: 'accepted',
      sessionStatus: 'cancelled_by_agreement',
    });
    expect(written).toEqual([
      `answer ${REQUEST} accepted at ${now.toISOString()}`,
      `session ${SESSION} cancelled_by_agreement`,
    ]);
    expect(events).toEqual([
      {
        enrollmentId: ENROLLMENT,
        sessionId: SESSION,
        kind: 'cancellation_accepted',
        occurredAt: now,
      },
    ]);
  });

  it("an acceptance takes kernel.md's «cancellation accepted» row: users, the teacher's slots' key, the weekly slots, the kept make-up times, enrollments, sessions, remedies, the request (004:T090)", async () => {
    await answer(TEACHER, true);
    expect(trace).toEqual([
      'begin',
      `read request as ${TEACHER}`,
      `read session as ${TEACHER}`,
      `lock users ${STUDENT},${TEACHER}`,
      `lock key teacher-slots ${TEACHER}`,
      'read enrollment terms',
      `lock slots ${SLOT}`,
      `read kept makeup times of ${TEACHER}`,
      `lock makeup times ${MAKEUP_TIME}`,
      `lock enrollments ${ENROLLMENT}`,
      `lock sessions ${SESSION}`,
      `lock remedies of ${SESSION}`,
      `lock requests ${REQUEST}`,
      `read request ${REQUEST}`,
      `read session as ${TEACHER}`,
      `read parties ${STUDENT},${TEACHER}`,
      'clock',
      `answer ${REQUEST} accepted`,
      `cancel session ${SESSION}`,
      'record cancellation_accepted',
      // T028: the make-up it owes, offered in its transaction, under the same locks.
      `offer ${SESSION}`,
      // 005:T016: the push, last on the transaction.
      `notify cancellation_request_accepted for ${STUDENT}`,
      'commit',
    ]);
  });

  it('an acceptance offers the make-up it owes in its transaction and writes one line after the commit (T028, decision 5, Q11)', async () => {
    await answer(TEACHER, true);
    const offeredLines = lines
      .filter(({ msg }) => msg === 'Remedy offered')
      .map(({ remedyId, sessionId, enrollmentId, action }) => ({
        remedyId,
        sessionId,
        enrollmentId,
        action,
      }));
    expect(offeredLines).toEqual([
      { remedyId: REMEDY, sessionId: SESSION, enrollmentId: ENROLLMENT, action: 'offered' },
    ]);
  });

  it('an acceptance that owes nothing yet (a suspended student) writes no offer line, and a decline offers nothing (T028)', async () => {
    offerAnswer = null;
    await answer(TEACHER, true);
    expect(lines.filter(({ msg }) => msg === 'Remedy offered')).toEqual([]);
    requests.set(REQUEST, request());
    trace = [];
    await answer(TEACHER, false).catch(() => undefined);
    expect(trace.some((step) => step.startsWith('offer'))).toBe(false);
  });

  it("the student answers the teacher's request, picking its new time (004:T090)", async () => {
    requests.set(REQUEST, request({ requestedByUserId: TEACHER }));
    expect((await answer(STUDENT, true, REQUEST, quiet, PICK)).status).toBe('accepted');
  });

  it('an answer one millisecond before the lapse is admitted', async () => {
    now = JUST_BEFORE;
    expect((await answer(TEACHER, true)).status).toBe('accepted');
  });
});

describe('sessions.cancellation.answer: refused, nothing written', () => {
  beforeEach(() => {
    requests.set(REQUEST, request());
  });

  it('the requester answering their own request, a non-party, a nonexistent request and the other gender answer one NOT_FOUND', async () => {
    const own = await refusalOf(answer(STUDENT, true));
    const stranger = await refusalOf(answer(STRANGER, true));
    const nowhere = await refusalOf(answer(TEACHER, true, NOWHERE));
    expect(trace.filter((step) => step.startsWith('lock'))).toEqual([]);
    genders.set(STUDENT, 'male');
    const otherGender = await refusalOf(answer(TEACHER, false));
    for (const refusal of [own, stranger, nowhere, otherGender]) {
      expect({ code: refusal.code, message: refusal.message, details: refusal.details }).toEqual({
        code: 'NOT_FOUND',
        message: new DomainError('NOT_FOUND').message,
        details: undefined,
      });
    }
    expect(written).toEqual([]);
    expect(events).toEqual([]);
    expect(refusalLines()).toEqual([
      { requestId: REQUEST, userId: STUDENT, errorCode: 'NOT_FOUND', reason: 'own_request' },
      { requestId: REQUEST, userId: STRANGER, errorCode: 'NOT_FOUND', reason: 'not_a_party' },
      { requestId: NOWHERE, userId: TEACHER, errorCode: 'NOT_FOUND', reason: 'not_a_party' },
      {
        requestId: REQUEST,
        sessionId: SESSION,
        userId: TEACHER,
        errorCode: 'NOT_FOUND',
        reason: 'gender_differs',
      },
    ]);
  });

  describe.each([true, false])('accept %s', (accept) => {
    it.each(['cancelled_by_admin', 'cancelled_by_agreement', 'done'] as const)(
      'a session %s is SESSION_NOT_SCHEDULED, the request left as it is',
      async (status) => {
        sessions.set(SESSION, session({ status }));
        expect((await refusalOf(answer(TEACHER, accept))).code).toBe('SESSION_NOT_SCHEDULED');
        expect(written).toEqual([]);
        expect(events).toEqual([]);
        expect(requests.get(REQUEST)?.status).toBe('pending');
        expect(refusalLines()).toEqual([
          {
            requestId: REQUEST,
            sessionId: SESSION,
            userId: TEACHER,
            errorCode: 'SESSION_NOT_SCHEDULED',
            reason: 'not_scheduled',
          },
        ]);
      },
    );

    it('a session cancelled by another path committed before the locks is read under them: SESSION_NOT_SCHEDULED', async () => {
      underLock = () => sessions.set(SESSION, session({ status: 'cancelled_by_admin' }));
      expect((await refusalOf(answer(TEACHER, accept))).code).toBe('SESSION_NOT_SCHEDULED');
      expect(written).toEqual([]);
    });

    it.each([
      ['at the lapse', LAPSE, 0],
      ['at the start', STARTS, 0],
      ['after the start', STARTS, 60],
    ])(
      '%s is CANCELLATION_EXPIRED, the session unchanged (SC-411; 004:T090)',
      async (_name, from, after) => {
        now = new Date(addSeconds(from, after));
        expect((await refusalOf(answer(TEACHER, accept))).code).toBe('CANCELLATION_EXPIRED');
        expect(written).toEqual([]);
        expect(sessions.get(SESSION)?.status).toBe('scheduled');
        expect(refusalLines()).toEqual([
          {
            requestId: REQUEST,
            sessionId: SESSION,
            userId: TEACHER,
            errorCode: 'CANCELLATION_EXPIRED',
            reason: 'lapsed',
          },
        ]);
      },
    );

    it.each(['declined', 'accepted', 'expired'] as const)(
      'a request already %s is CONFLICT with details.cause not_pending (an addition to the contract)',
      async (status) => {
        requests.set(REQUEST, request({ status }));
        const refusal = await refusalOf(answer(TEACHER, accept));
        expect({ code: refusal.code, details: refusal.details }).toEqual({
          code: 'CONFLICT',
          details: [{ path: 'cause', code: 'not_pending' }],
        });
        expect(written).toEqual([]);
        expect(refusalLines()).toEqual([
          {
            requestId: REQUEST,
            sessionId: SESSION,
            userId: TEACHER,
            errorCode: 'CONFLICT',
            reason: 'not_pending',
          },
        ]);
      },
    );

    // The owner's order of 2026-11-10 (B37, Q2): NOT_FOUND, CANCELLATION_EXPIRED,
    // SESSION_NOT_SCHEDULED, then CONFLICT.
    it.each(['cancelled_by_admin', 'cancelled_by_agreement', 'done'] as const)(
      'a session %s whose start has passed is CANCELLATION_EXPIRED: the start is read before the status',
      async (status) => {
        sessions.set(SESSION, session({ status }));
        now = STARTS;
        expect((await refusalOf(answer(TEACHER, accept))).code).toBe('CANCELLATION_EXPIRED');
        expect(written).toEqual([]);
      },
    );

    it('a request no longer pending on a session no longer scheduled is SESSION_NOT_SCHEDULED before CONFLICT', async () => {
      sessions.set(SESSION, session({ status: 'cancelled_by_agreement' }));
      requests.set(REQUEST, request({ status: 'accepted' }));
      expect((await refusalOf(answer(TEACHER, accept))).code).toBe('SESSION_NOT_SCHEDULED');
    });

    it('a request no longer pending whose session has started is CANCELLATION_EXPIRED before CONFLICT', async () => {
      requests.set(REQUEST, request({ status: 'declined' }));
      now = STARTS;
      expect((await refusalOf(answer(TEACHER, accept))).code).toBe('CANCELLATION_EXPIRED');
    });

    it('a request answered by another transaction committed before the lock is read under it: CONFLICT', async () => {
      underLock = () => requests.set(REQUEST, request({ status: 'declined' }));
      expect((await refusalOf(answer(TEACHER, accept))).code).toBe('CONFLICT');
      expect(written).toEqual([]);
    });
  });
});

// T066 of specs/004-sessions — the cancellation's live events (FR-427, FR-496; research R-324,
// item 6; contracts/app-surface.md, `LiveEvent`; the note under T066, Q3 (a)): a request sends
// `session` to the counterparty, an answer to the requester, each addressed from the session the
// call read under its locks. The request adds its event inside the keyed effect, so a replay, which
// runs no effect, adds none; the answer, not keyed, inside its own transaction. The user kind sends
// the list once the handler resolves and drops it when it throws (`surfaces/procedures.ts`,
// emulated here by `asUserKind`).
describe('sessions.cancellation: the live events (T066)', () => {
  /** The user kind's after-commit point as `procedures.ts` runs it: flushed on an answer, dropped on a throw. */
  async function asUserKind<T>(call: (live: LivePublisher) => Promise<T>) {
    const published: LiveMessage[] = [];
    const bus: LiveBus = {
      publish: (message) => {
        trace.push('publish');
        published.push(message);
      },
      subscribe: () => () => undefined,
    };
    const live = new RequestLive(bus, { warn: () => undefined });
    const tracing: LivePublisher = {
      afterCommit: (to, event, scope) => {
        trace.push(`add ${event.type} for ${[...to].join(',')}`);
        live.afterCommit(to, event, scope);
      },
    };
    try {
      const answered = await call(tracing);
      live.flush();
      return { answered, error: undefined, published };
    } catch (error: unknown) {
      live.drop();
      return { answered: undefined, error, published };
    }
  }

  const changed = { type: 'session', sessionId: SESSION, enrollmentId: ENROLLMENT } as const;

  it.each([
    ['the student', STUDENT, TEACHER],
    ['the teacher', TEACHER, STUDENT],
  ])(
    'a request by %s sends session to the counterparty only, added before the commit and sent after it',
    async (_name, asker, counterparty) => {
      const { published } = await asUserKind((live) => ask(asker, SESSION, live));
      expect(published).toEqual([{ to: [counterparty], event: changed }]);
      expect(trace.indexOf(`add session for ${counterparty}`)).toBeLessThan(
        trace.indexOf('commit'),
      );
      expect(trace.indexOf('publish')).toBeGreaterThan(trace.indexOf('commit'));
    },
  );

  it.each([
    ['accepted', true],
    ['declined', false],
  ])(
    'an answer (%s) sends session to the requester only, after the commit',
    async (_name, accept) => {
      requests.set(REQUEST, request({ requestedByUserId: STUDENT }));
      const { published } = await asUserKind((live) => answer(TEACHER, accept, REQUEST, live));
      expect(published).toEqual([{ to: [STUDENT], event: changed }]);
      expect(trace.indexOf(`add session for ${STUDENT}`)).toBeLessThan(trace.indexOf('commit'));
      expect(trace.indexOf('publish')).toBeGreaterThan(trace.indexOf('commit'));
    },
  );

  it('the teacher’s request answered by the student reaches the teacher', async () => {
    requests.set(REQUEST, request({ requestedByUserId: TEACHER }));
    const { published } = await asUserKind((live) => answer(STUDENT, false, REQUEST, live));
    expect(published).toEqual([{ to: [TEACHER], event: changed }]);
  });

  it('a refused request or answer sends nothing: nothing added, the transaction rolled back', async () => {
    sessions.set(SESSION, session({ status: 'cancelled_by_admin' }));
    const refusedAsk = await asUserKind((live) => ask(STUDENT, SESSION, live));
    expect(refusedAsk.error).toBeInstanceOf(DomainError);
    requests.set(REQUEST, request());
    const refusedAnswer = await asUserKind((live) => answer(TEACHER, true, REQUEST, live));
    expect(refusedAnswer.error).toBeInstanceOf(DomainError);
    expect([...refusedAsk.published, ...refusedAnswer.published]).toEqual([]);
    expect(trace.some((step) => step.startsWith('add'))).toBe(false);
  });

  it('a stranger’s request and answer send nothing (NOT_FOUND)', async () => {
    requests.set(REQUEST, request());
    const asked = await asUserKind((live) => ask(STRANGER, SESSION, live));
    const answered = await asUserKind((live) => answer(STRANGER, true, REQUEST, live));
    expect([asked.error, answered.error].every((error) => error instanceof DomainError)).toBe(true);
    expect([...asked.published, ...answered.published]).toEqual([]);
    expect(trace.some((step) => step.startsWith('add'))).toBe(false);
  });

  it('a transaction that fails after the event was added sends nothing: the list is dropped', async () => {
    const failing = build({
      transactions: {
        run: (work) =>
          transactions.run(async (open) => {
            await work(open);
            throw new Error('the commit failed');
          }),
      },
      idempotency: {
        run: <T>(_request: IdempotentRequest, effect: (tx: Transaction) => Promise<T>) =>
          transactions.run(async (open) => {
            await effect(open);
            throw new Error('the commit failed');
          }),
      },
      clock: async () => now,
    });
    const asked = await asUserKind((live) =>
      failing.request(
        { userId: STUDENT },
        { sessionId: SESSION, reason: 'سفر', ...PICK, idempotencyKey: KEY },
        log,
        live,
      ),
    );
    requests.set(REQUEST, request());
    const answered = await asUserKind((live) =>
      failing.answer({ userId: TEACHER }, { requestId: REQUEST, accept: false }, log, live),
    );
    expect(trace.filter((step) => step.startsWith('add'))).toEqual([
      `add session for ${TEACHER}`,
      `add session for ${STUDENT}`,
    ]);
    expect([...asked.published, ...answered.published]).toEqual([]);
  });

  it('a replay of the same request key runs no effect and sends nothing', async () => {
    const outcomes = new Map<string, unknown>();
    const replaying = build({
      idempotency: {
        run: async <T>(
          keyedRequest: IdempotentRequest,
          effect: (tx: Transaction) => Promise<T>,
        ) => {
          if (outcomes.has(keyedRequest.key)) return outcomes.get(keyedRequest.key) as T;
          const outcome = await transactions.run(effect);
          outcomes.set(keyedRequest.key, outcome);
          return outcome;
        },
      },
      clock: async () => now,
    });
    const call = (live: LivePublisher) =>
      replaying.request(
        { userId: STUDENT },
        { sessionId: SESSION, reason: 'سفر', ...PICK, idempotencyKey: KEY },
        log,
        live,
      );
    expect((await asUserKind(call)).published).toEqual([{ to: [TEACHER], event: changed }]);
    const replay = await asUserKind(call);
    expect(replay.answered).toMatchObject({ requestId: NEW_REQUEST, status: 'pending' });
    expect(replay.published).toEqual([]);
  });

  it('writes no reason in any log line', async () => {
    sessions.set(SESSION, session({ status: 'cancelled_by_admin' }));
    await asUserKind((live) => ask(STUDENT, SESSION, live));
    expect(lines.length).toBeGreaterThan(0);
    expect(JSON.stringify(lines)).not.toContain('سفر طارئ');
  });
});

describe('sessions.cancellation: the pushes (005:T016, FR-619; SRS DEC-71)', () => {
  /** The user kind's list (`ctx.live`), which takes work after the commit. */
  const listed = (): RequestLive =>
    new RequestLive({ publish: () => undefined }, { warn: () => undefined });

  const ids = { sessionId: SESSION, enrollmentId: ENROLLMENT };

  it.each([
    ['the student', STUDENT, TEACHER],
    ['the teacher', TEACHER, STUDENT],
  ])(
    'a request by %s records cancellation_requested to the counterparty, ids only, last on its transaction with the request’s list bound',
    async (_name, asker, counterparty) => {
      const live = listed();
      await ask(asker, SESSION, live);
      expect(notices).toEqual([
        { userId: counterparty, type: 'cancellation_requested', payload: ids, bound: live },
      ]);
      expect(trace.slice(-2)).toEqual([
        `notify cancellation_requested for ${counterparty}`,
        'commit',
      ]);
      expect(publisherOn(tx), 'unbound once the transaction ends').toBeUndefined();
    },
  );

  it.each([
    ['accepted', 'cancellation_request_accepted', true],
    ['declined', 'cancellation_request_declined', false],
  ])(
    'an answer (%s) records %s to the requester, ids only, last on its transaction with the request’s list bound',
    async (_name, type, accept) => {
      requests.set(REQUEST, request({ requestedByUserId: STUDENT }));
      const live = listed();
      await answer(TEACHER, accept, REQUEST, live);
      expect(notices).toEqual([{ userId: STUDENT, type, payload: ids, bound: live }]);
      expect(trace.slice(-2)).toEqual([`notify ${String(type)} for ${STUDENT}`, 'commit']);
      expect(publisherOn(tx), 'unbound once the transaction ends').toBeUndefined();
    },
  );

  it('the teacher’s request answered by the student is told to the teacher', async () => {
    requests.set(REQUEST, request({ requestedByUserId: TEACHER }));
    await answer(STUDENT, false, REQUEST, listed());
    expect(notices.map(({ userId, type }) => [userId, type])).toEqual([
      [TEACHER, 'cancellation_request_declined'],
    ]);
  });

  it('a refused request or answer records nothing, and leaves no list bound', async () => {
    sessions.set(SESSION, session({ status: 'cancelled_by_admin' }));
    await refusalOf(ask(STUDENT, SESSION, listed()));
    requests.set(REQUEST, request());
    await refusalOf(answer(TEACHER, true, REQUEST, listed()));
    await refusalOf(answer(STUDENT, true, REQUEST, listed()));
    expect(notices).toEqual([]);
    expect(publisherOn(tx)).toBeUndefined();
  });

  it('a replay of the same request key runs no effect and records nothing', async () => {
    const outcomes = new Map<string, unknown>();
    const replaying = build({
      idempotency: {
        run: async <T>(
          keyedRequest: IdempotentRequest,
          effect: (tx: Transaction) => Promise<T>,
        ) => {
          if (outcomes.has(keyedRequest.key)) return outcomes.get(keyedRequest.key) as T;
          const outcome = await transactions.run(effect);
          outcomes.set(keyedRequest.key, outcome);
          return outcome;
        },
      },
      clock: async () => now,
    });
    const call = () =>
      replaying.request(
        { userId: STUDENT },
        { sessionId: SESSION, reason: 'سفر', ...PICK, idempotencyKey: KEY },
        log,
        listed(),
      );
    await call();
    await call();
    expect(notices.map(({ userId, type }) => [userId, type])).toEqual([
      [TEACHER, 'cancellation_requested'],
    ]);
  });
});

// 004:T090 of specs/004-sessions (SRS DEC-132, DEC-111; FR-456 to FR-459 as amended, FR-462,
// FR-515; the task's line): the move request.
describe('sessions.cancellation.request: the move request (004:T090)', () => {
  /** The refusal's one line, with the session and the caller. */
  const lineOf = (userId: string, errorCode: string, reason: string) => ({
    sessionId: SESSION,
    userId,
    errorCode,
    reason,
  });

  it('the teacher asks naming no time, the reason optional: stored with neither, pending until the session less the notice', async () => {
    const asked = await services.request(
      { userId: TEACHER },
      { sessionId: SESSION, idempotencyKey: KEY },
      log,
      quiet,
    );
    expect(asked).toEqual({
      requestId: NEW_REQUEST,
      status: 'pending',
      expiresAt: LAPSE.toISOString(),
    });
    expect(requests.get(NEW_REQUEST)).toMatchObject({ reason: null, requested: null });
  });

  it("the student's earlier time lapses the request 12 hours before it", async () => {
    // Fri 11/06 15:00Z; the earlier time Sat 11/07 17:00 Cairo (15:00Z), 24 hours on.
    now = new Date('2026-11-06T15:00:00.000Z');
    offered = [occurrence('2026-11-07', '17:00:00', '2026-11-07T15:00:00.000Z'), LATER];
    const asked = await ask(STUDENT, SESSION, quiet, { ...PICK, localDate: '2026-11-07' });
    expect(asked.expiresAt).toBe('2026-11-07T03:00:00.000Z');
  });

  it('an earlier time 23 hours on is not offered (SLOT_NOT_OFFERED); 24 hours on is', async () => {
    now = new Date('2026-11-06T16:00:00.000Z');
    offered = [occurrence('2026-11-07', '17:00:00', '2026-11-07T15:00:00.000Z'), LATER];
    const refusal = await refusalOf(
      ask(STUDENT, SESSION, quiet, { ...PICK, localDate: '2026-11-07' }),
    );
    expect(refusal.code).toBe('SLOT_NOT_OFFERED');
    expect(written).toEqual([]);
    expect(refusalLines()).toEqual([lineOf(STUDENT, 'SLOT_NOT_OFFERED', 'not_offered')]);
    now = new Date('2026-11-06T15:00:00.000Z');
    expect((await ask(STUDENT, SESSION, quiet, { ...PICK, localDate: '2026-11-07' })).status).toBe(
      'pending',
    );
  });

  it('an earlier time leaves the notice and the time to answer where they are longer than the lead (T114)', async () => {
    settingValues['move_request_earliest_lead_hours'] = 12;
    now = new Date('2026-11-06T21:00:01.000Z');
    offered = [occurrence('2026-11-07', '17:00:00', '2026-11-07T15:00:00.000Z'), LATER];
    const earlier = { ...PICK, localDate: '2026-11-07' };
    expect((await refusalOf(ask(STUDENT, SESSION, quiet, earlier))).code).toBe('SLOT_NOT_OFFERED');
    now = new Date('2026-11-06T21:00:00.000Z');
    expect((await ask(STUDENT, SESSION, quiet, earlier)).status).toBe('pending');
  });

  it("an earlier time before the end of the enrollment's previous session is not offered", async () => {
    now = new Date('2026-11-06T15:00:00.000Z');
    previousEndsAt = new Date('2026-11-07T15:30:00.000Z');
    offered = [occurrence('2026-11-07', '17:00:00', '2026-11-07T15:00:00.000Z'), LATER];
    expect(
      (await refusalOf(ask(STUDENT, SESSION, quiet, { ...PICK, localDate: '2026-11-07' }))).code,
    ).toBe('SLOT_NOT_OFFERED');
  });

  it('a time read taken or busy is not offered', async () => {
    offered = [
      { ...LATER, state: 'taken' },
      occurrence('2026-11-11', '17:00:00', '2026-11-11T15:00:00.000Z'),
    ];
    expect((await refusalOf(ask(STUDENT))).code).toBe('SLOT_NOT_OFFERED');
  });

  it('no free occurrence is CONFLICT no_makeup_time, for the teacher as well', async () => {
    offered = [{ ...LATER, state: 'busy' }];
    for (const asker of [STUDENT, TEACHER]) {
      const refusal = await refusalOf(ask(asker));
      expect({ code: refusal.code, details: refusal.details }).toEqual({
        code: 'CONFLICT',
        details: [{ path: 'cause', code: 'no_makeup_time' }],
      });
    }
    expect(written).toEqual([]);
    expect(refusalLines()).toEqual([
      lineOf(STUDENT, 'CONFLICT', 'no_makeup_time'),
      lineOf(TEACHER, 'CONFLICT', 'no_makeup_time'),
    ]);
  });

  it('the switch off is CONFLICT feature_off, nothing written; a session no longer scheduled is read first', async () => {
    settingValues['move_request_enabled'] = 0;
    const refusal = await refusalOf(ask(STUDENT));
    expect({ code: refusal.code, details: refusal.details }).toEqual({
      code: 'CONFLICT',
      details: [{ path: 'cause', code: 'feature_off' }],
    });
    expect(written).toEqual([]);
    expect(refusalLines()).toEqual([lineOf(STUDENT, 'CONFLICT', 'feature_off')]);
    sessions.set(SESSION, session({ status: 'done' }));
    expect((await refusalOf(ask(STUDENT))).code).toBe('SESSION_NOT_SCHEDULED');
  });

  it('the party’s request on the enrollment within the week before is CONFLICT weekly_limit, a declined one counted', async () => {
    requests.set(
      OTHER_REQUEST,
      request({
        id: OTHER_REQUEST,
        status: 'declined',
        createdAt: new Date('2026-10-31T15:00:00.001Z'),
      }),
    );
    const refusal = await refusalOf(ask(STUDENT));
    expect({ code: refusal.code, details: refusal.details }).toEqual({
      code: 'CONFLICT',
      details: [{ path: 'cause', code: 'weekly_limit' }],
    });
    expect(refusalLines()).toEqual([lineOf(STUDENT, 'CONFLICT', 'weekly_limit')]);
  });

  // T114 (SRS DEC-197): the other party never answered it, so it is not the sender's one.
  it.each([
    ['expired', 'expired' as const],
    ['past its lapse, still written pending', 'pending' as const],
  ])('a request %s is not counted in the week', async (_name, status) => {
    sessions.set(
      OTHER_SESSION,
      session({ id: OTHER_SESSION, startsAt: new Date('2026-11-07T20:00:00.000Z') }),
    );
    requests.set(
      OTHER_REQUEST,
      request({
        id: OTHER_REQUEST,
        sessionId: OTHER_SESSION,
        status,
        createdAt: new Date('2026-11-06T15:00:00.000Z'),
      }),
    );
    expect((await ask(STUDENT)).status).toBe('pending');
  });

  it('a request sent seven days before or earlier is not counted, nor the other party’s', async () => {
    requests.set(
      OTHER_REQUEST,
      request({
        id: OTHER_REQUEST,
        status: 'declined',
        createdAt: new Date('2026-10-31T15:00:00.000Z'),
      }),
    );
    expect((await ask(STUDENT)).status).toBe('pending');
    requests.clear();
    requests.set(
      OTHER_REQUEST,
      request({
        id: OTHER_REQUEST,
        status: 'declined',
        createdAt: now,
        requestedByUserId: TEACHER,
      }),
    );
    trace = [];
    expect((await ask(STUDENT)).status).toBe('pending');
  });

  it('two a week when the setting says two', async () => {
    settingValues['move_requests_per_week'] = 2;
    requests.set(OTHER_REQUEST, request({ id: OTHER_REQUEST, status: 'declined', createdAt: now }));
    expect((await ask(STUDENT)).status).toBe('pending');
  });

  it.each([
    ['the student naming none', STUDENT, null, 'time_required'],
    [
      'the student naming a time without its date',
      STUDENT,
      { makeupTimeId: MAKEUP_TIME },
      'time_required',
    ],
    ['the teacher naming one', TEACHER, PICK, 'time_not_allowed'],
  ] as const)('%s is VALIDATION_FAILED, nothing written', async (_name, asker, named, reason) => {
    const refusal = await refusalOf(ask(asker, SESSION, quiet, named));
    expect(refusal.code).toBe('VALIDATION_FAILED');
    expect(written).toEqual([]);
    expect(refusalLines()).toEqual([lineOf(asker, 'VALIDATION_FAILED', reason)]);
  });

  it('a stranger and the other gender are NOT_FOUND before any time is read', async () => {
    await refusalOf(ask(STRANGER, SESSION, quiet, PICK));
    genders.set(TEACHER, 'male');
    await refusalOf(ask(STUDENT));
    expect(trace.some((step) => step.startsWith('read occurrences'))).toBe(false);
  });
});

describe('sessions.cancellation.answer: the move request (004:T090)', () => {
  const studentMove = () =>
    requests.set(REQUEST, request({ requested: LATER_TIME, createdAt: now }));

  it("accepting the student's move cancels the session and books its make-up on the held time, in one transaction under bookOnTime's locks", async () => {
    studentMove();
    expect(await answer(TEACHER, true)).toEqual({
      requestId: REQUEST,
      status: 'accepted',
      sessionStatus: 'cancelled_by_agreement',
    });
    expect(trace).toEqual([
      'begin',
      `read request as ${TEACHER}`,
      `read session as ${TEACHER}`,
      `lock users ${STUDENT},${TEACHER}`,
      `lock key teacher-slots ${TEACHER}`,
      'read enrollment terms',
      `lock slots ${SLOT}`,
      `read kept makeup times of ${TEACHER}`,
      `lock makeup times ${MAKEUP_TIME}`,
      `lock enrollments ${ENROLLMENT}`,
      `lock sessions ${SESSION}`,
      `lock remedies of ${SESSION}`,
      `lock requests ${REQUEST}`,
      `read request ${REQUEST}`,
      `read session as ${TEACHER}`,
      `read parties ${STUDENT},${TEACHER}`,
      'clock',
      // The held time read again under the locks, its own hold left out.
      `read occurrences except ${REQUEST}`,
      `answer ${REQUEST} accepted`,
      `cancel session ${SESSION}`,
      `insert remedy on ${SESSION} proposed makeup_times`,
      'insert makeup at 2026-11-10T15:00:00.000Z',
      `book remedy ${MOVE_REMEDY} from proposed`,
      'record makeup_booked',
      'record cancellation_accepted',
      `notify cancellation_request_accepted for ${STUDENT}`,
      'commit',
    ]);
  });

  it("the moved session's make-up keeps its time, its length and its original's month; no remedy is offered for a choice", async () => {
    studentMove();
    await answer(TEACHER, true);
    expect(booked).toEqual([
      expect.objectContaining({
        enrollmentId: ENROLLMENT,
        makeupForSessionId: SESSION,
        sequenceNumber: 8,
        makeupTimeId: MAKEUP_TIME,
        timezone: 'Africa/Cairo',
        scheduledStartAt: LATER.startsAt,
        scheduledEndAt: LATER.endsAt,
        programmeMonth: 2,
      }),
    ]);
    expect(trace.some((step) => step.startsWith('offer'))).toBe(false);
    expect(lines.filter(({ msg }) => msg === 'Remedy offered')).toEqual([]);
  });

  it('a held time no longer free under the locks is SLOT_NOT_OFFERED, nothing written', async () => {
    studentMove();
    offered = [{ ...LATER, state: 'taken' }];
    expect((await refusalOf(answer(TEACHER, true))).code).toBe('SLOT_NOT_OFFERED');
    expect(written).toEqual([]);
    expect(booked).toEqual([]);
  });

  it('the database refusing the make-up (an exclusion) is MAKEUP_REFUSED, the acceptance rolled back', async () => {
    studentMove();
    makeupRefusal = Object.assign(new Error('Code: `23P01`.'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2010',
      meta: {
        driverAdapterError: {
          name: 'DriverAdapterError',
          cause: {
            originalCode: '23P01',
            originalMessage:
              'conflicting key value violates exclusion constraint "sessions_student_no_overlap"',
            kind: 'postgres',
            code: '23P01',
          },
        },
      },
    });
    expect((await refusalOf(answer(TEACHER, true))).code).toBe('MAKEUP_REFUSED');
    expect(trace.at(-1)).toBe('rollback');
    expect(notices).toEqual([]);
  });

  it("the student accepting the teacher's request picks a free time; it is stored on the request and booked", async () => {
    requests.set(REQUEST, request({ requestedByUserId: TEACHER, createdAt: now }));
    await answer(STUDENT, true, REQUEST, quiet, PICK);
    expect(written).toEqual([
      `answer ${REQUEST} accepted at ${now.toISOString()}`,
      'picked 2026-11-10 17:00:00',
      `session ${SESSION} cancelled_by_agreement`,
    ]);
    expect(booked.map(({ scheduledStartAt }) => scheduledStartAt)).toEqual([LATER.startsAt]);
    expect(trace).toContain(`read occurrences except ${REQUEST}`);
  });

  it.each([
    ['without a time', {}, 'VALIDATION_FAILED'],
    ['with a time not offered', { ...PICK, localDate: '2026-11-11' }, 'SLOT_NOT_OFFERED'],
  ] as const)(
    "the student accepting the teacher's request %s is refused, nothing written",
    async (_name, picked, code) => {
      requests.set(REQUEST, request({ requestedByUserId: TEACHER, createdAt: now }));
      expect((await refusalOf(answer(STUDENT, true, REQUEST, quiet, picked))).code).toBe(code);
      expect(written).toEqual([]);
    },
  );

  it("no free time at the teacher's request's acceptance is CONFLICT no_makeup_time", async () => {
    requests.set(REQUEST, request({ requestedByUserId: TEACHER, createdAt: now }));
    offered = [];
    const refusal = await refusalOf(answer(STUDENT, true, REQUEST, quiet, PICK));
    expect(refusal.details).toEqual([{ path: 'cause', code: 'no_makeup_time' }]);
  });

  it('the teacher naming a time at an acceptance, or anyone at a decline, is VALIDATION_FAILED', async () => {
    studentMove();
    expect((await refusalOf(answer(TEACHER, true, REQUEST, quiet, PICK))).code).toBe(
      'VALIDATION_FAILED',
    );
    expect((await refusalOf(answer(TEACHER, false, REQUEST, quiet, PICK))).code).toBe(
      'VALIDATION_FAILED',
    );
    expect(written).toEqual([]);
  });

  it('a decline frees the held time with its status, the session standing, nothing booked', async () => {
    studentMove();
    expect((await answer(TEACHER, false)).sessionStatus).toBe('scheduled');
    expect(requests.get(REQUEST)?.status).toBe('declined');
    expect(booked).toEqual([]);
  });

  it('a request with an earlier time lapses 12 hours before it: an answer then is CANCELLATION_EXPIRED', async () => {
    const earlier = occurrence('2026-11-07', '17:00:00', '2026-11-07T15:00:00.000Z');
    requests.set(
      REQUEST,
      request({
        requested: { ...LATER_TIME, localDate: earlier.localDate },
        createdAt: new Date('2026-11-06T10:00:00.000Z'),
      }),
    );
    now = new Date('2026-11-07T03:00:00.000Z');
    expect((await refusalOf(answer(TEACHER, true))).code).toBe('CANCELLATION_EXPIRED');
    now = new Date('2026-11-07T02:59:59.999Z');
    offered = [earlier];
    expect((await answer(TEACHER, true)).status).toBe('accepted');
  });
});

describe('sessions.cancellation.moveOptions (004:T090)', () => {
  /** The sheet's two numbers, from their settings. */
  const NUMBERS = { noticeHours: 18, perWeek: 1 };
  const NONE = { available: false, options: [], ...NUMBERS };
  const options = (userId: string, sessionId = SESSION) =>
    services.moveOptions({ userId }, { sessionId }, log);

  it('the student reads the free times with their states, the teacher only whether one is free', async () => {
    expect(await options(STUDENT)).toEqual({
      available: true,
      options: [
        {
          makeupTimeId: MAKEUP_TIME,
          localDate: '2026-11-10',
          startTimeLocal: '17:00',
          timezone: 'Africa/Cairo',
          startsAt: LATER.startsAt.toISOString(),
          durationMinutes: 45,
          state: 'free',
        },
      ],
      ...NUMBERS,
    });
    expect(await options(TEACHER)).toEqual({ available: true, options: [], ...NUMBERS });
  });

  it('none free, the switch off, or a session no longer scheduled: not available', async () => {
    offered = [{ ...LATER, state: 'taken' }];
    expect(await options(STUDENT)).toEqual({ ...NONE, unavailable: 'no_makeup_time' });
    offered = [LATER];
    settingValues['move_request_enabled'] = 0;
    expect(await options(TEACHER)).toEqual({ ...NONE, unavailable: 'feature_off' });
    settingValues['move_request_enabled'] = 1;
    sessions.set(SESSION, session({ status: 'cancelled_by_agreement' }));
    expect(await options(STUDENT)).toEqual(NONE);
  });

  // T114 (SRS DEC-197): why the button is off, in the sending's own order.
  it('past the notice and the time to answer: too_late, for both; at it, available', async () => {
    now = SENDABLE_UNTIL;
    expect((await options(STUDENT)).available).toBe(true);
    now = new Date(addSeconds(SENDABLE_UNTIL, 1));
    for (const who of [STUDENT, TEACHER]) {
      expect(await options(who)).toEqual({ ...NONE, unavailable: 'too_late' });
    }
  });

  it('the week’s one sent: weekly_limit with when another may be, the other party’s own still open', async () => {
    requests.set(
      OTHER_REQUEST,
      request({
        id: OTHER_REQUEST,
        status: 'declined',
        createdAt: new Date('2026-11-05T10:00:00.000Z'),
      }),
    );
    expect(await options(STUDENT)).toEqual({
      ...NONE,
      unavailable: 'weekly_limit',
      nextRequestAt: '2026-11-12T10:00:00.000Z',
    });
    expect((await options(TEACHER)).available).toBe(true);
  });

  it('a pending request’s times are listed to its answer, past the sending’s time and with the week’s one sent', async () => {
    now = JUST_BEFORE;
    requests.set(OTHER_REQUEST, request({ id: OTHER_REQUEST, requestedByUserId: TEACHER }));
    expect(await options(STUDENT)).toMatchObject({ available: true, options: [{ state: 'free' }] });
    requests.set(
      REQUEST,
      request({ status: 'declined', createdAt: new Date('2026-11-05T10:00:00.000Z') }),
    );
    expect((await options(STUDENT)).available).toBe(true);
  });

  it('a stranger, a nonexistent session and the other gender answer NOT_FOUND, no time read (R-GENDER-2)', async () => {
    expect((await refusalOf(options(STRANGER))).code).toBe('NOT_FOUND');
    expect((await refusalOf(options(STUDENT, NOWHERE))).code).toBe('NOT_FOUND');
    genders.set(STUDENT, 'male');
    expect((await refusalOf(options(TEACHER))).code).toBe('NOT_FOUND');
    expect(trace.some((step) => step.startsWith('read occurrences'))).toBe(false);
  });
});
