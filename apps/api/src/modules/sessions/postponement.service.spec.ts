// 003:T112 (SRS §3.8.6, FR-POSTPONE-1 to FR-POSTPONE-5, DEC-86, DEC-90; the note under T112, Q-1 (a)
// to Q-3 (a); contracts/kernel.md, «a postponement») — `sessions.postpone` as the service decides it.
// Written before the service, and run red first.
//
// The pure rules: the week (now + the notice to now + 7 days, Q-1 (a)), a week as seven days of 24
// hours, and the interval per party per enrollment from that party's last request (Q-3 (a)). Then
// the service over a store that records what it is asked, in order, beside the transaction's begin
// and commit, so the spec reads kernel.md's order: `users` (both, one call), the teacher's
// `lockKey('teacher-slots')`, `enrollments`, the clock and the interval read under them, `sessions`,
// `session_remedies`, then the insert. Each refusal answers its code, writes nothing and one info
// line of ids and a reason, never the text. What the database refuses or writes is
// tests/db-integrity/session-postponements.spec.ts'.
import { Writable } from 'node:stream';

import { beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { isRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotentRequest } from '../../platform/idempotency/idempotency.service.js';
import { type LivePublisher, publisherOn } from '../../platform/live/live-publisher.js';
import { createLogger, type Logger } from '../../platform/logging/logger.js';
import type { AssessmentFacts, AssessmentSide } from './assessment-not-held.port.js';
import type { EnrollmentTerms } from './enrollment-side.port.js';
import type { NewMakeupRow, RemedyToBook } from './makeup-booking.repository.js';
import type { MoveBookingStore } from './makeup-booking.service.js';
import type { MakeupOccurrence } from './makeup-options.js';
import type { PostponementWeek, WeekSession } from './postponement.repository.js';
import {
  createPostponement,
  intervalPassed,
  type Postponement,
  type PostponementStore,
  postponementWeek,
  weeksAfter,
} from './postponement.service.js';
import type { Offered } from './remedy-offer.service.js';
import type { SessionEventRecord } from './session-events.repository.js';
import type { PartyStanding } from './sessions.service.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-00000000e001';
const STUDENT = '0199d0a0-0000-7000-8000-00000000c002';
const TEACHER = '0199d0a0-0000-7000-8000-00000000c001';
const STRANGER = '0199d0a0-0000-7000-8000-00000000c003';
const SLOT = '0199d0a0-0000-7000-8000-00000000b001';
const POSTPONEMENT = '0199d0a0-0000-7000-8000-00000000f001';
const FIRST = '0199d0a0-0000-7000-8000-00000000a001';
const SECOND = '0199d0a0-0000-7000-8000-00000000a002';
const NEAR = '0199d0a0-0000-7000-8000-00000000a003';
const LATER = '0199d0a0-0000-7000-8000-00000000a004';
const KEY = 'postpone-key-0199d0a0-0001';
const REASON = 'سفر طارئ';

/** Thursday 2026-11-19 10:00 UTC, the request (Q-1 (a)'s example). */
const NOW = new Date('2026-11-19T10:00:00.000Z');

const SETTINGS: Record<string, number> = {
  postponement_notice_hours: 12,
  postponement_interval_weeks: 4,
  // 003:T138: the switch on, so T112's cases run as before; its own cases turn it off.
  postponement_enabled: 1,
  // 002:T247: the named time's window and the remedy's snapshots.
  first_session_lead_hours: 12,
  assessment_reschedule_days: 7,
  makeup_choice_window_days: 7,
  makeup_counter_answer_hours: 72,
};

describe('the week and the interval, pure (Q-1 (a), Q-3 (a))', () => {
  // Q-A (a): `packages/time`'s `addWeeks`, whose instants are whole seconds (`addSeconds`).
  it('counts a week as seven days of 24 hours, and whole weeks from an instant, to the second', () => {
    expect(weeksAfter(NOW, 1)).toEqual(new Date('2026-11-26T10:00:00.000Z'));
    expect(weeksAfter(NOW, 4)).toEqual(new Date('2026-12-17T10:00:00.000Z'));
    expect(weeksAfter(new Date('2026-12-30T23:59:59Z'), 1)).toEqual(
      new Date('2027-01-06T23:59:59.000Z'),
    );
  });

  it('covers from now + the notice to now + 7 days: 19/11 10:00 covers 19/11 22:00 to 26/11 10:00', () => {
    expect(postponementWeek(NOW, 12)).toEqual({
      from: new Date('2026-11-19T22:00:00.000Z'),
      to: new Date('2026-11-26T10:00:00.000Z'),
    });
  });

  it('opens the next postponement 4 weeks after the last: from 17/12 10:00, not a millisecond before', () => {
    expect(intervalPassed(null, NOW, 4)).toBe(true);
    expect(intervalPassed(NOW, new Date('2026-12-17T09:59:59.999Z'), 4)).toBe(false);
    expect(intervalPassed(NOW, new Date('2026-12-17T10:00:00.000Z'), 4)).toBe(true);
  });
});

let trace: string[];
let terms: EnrollmentTerms | null;
let termsUnderLock: EnrollmentTerms | null | undefined;
let standings: Map<string, PartyStanding>;
let sessions: WeekSession[];
let lastAt: Date | null;
let written: string[];
let events: SessionEventRecord[];
let keyed: IdempotentRequest[];
let lines: Record<string, unknown>[];
let published: { to: readonly string[]; event: unknown }[];
let weeksAsked: PostponementWeek[];
let log: Logger;
let service: Postponement;

const tx = {} as Transaction;

const standing = (gender: 'male' | 'female' = 'female'): PartyStanding => ({
  gender,
  accountStatus: 'active',
  teacherApproved: true,
  displayName: 'اسم',
});

const enrollment = (overrides: Partial<EnrollmentTerms> = {}): EnrollmentTerms => ({
  id: ENROLLMENT,
  status: 'confirmed',
  slotId: SLOT,
  track: 'recitation',
  timezone: 'Africa/Cairo',
  durationMinutes: 45,
  sessionCount: 8,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
  ...overrides,
});

const store: PostponementStore = {
  partiesOf: async (_tx, userIds) => {
    trace.push(`read parties ${[...userIds].join(',')}`);
    return new Map(
      userIds.flatMap((id) => {
        const found = standings.get(id);
        return found === undefined ? [] : [[id, found] as const];
      }),
    );
  },
  lockAccounts: async (_tx, userIds) => void trace.push(`lock users ${[...userIds].join(',')}`),
  lockTeacherSlots: async (_tx, teacher) => void trace.push(`lock key teacher-slots ${teacher}`),
  lockSessions: async (_tx, ids) => void trace.push(`lock sessions ${[...ids].join(',')}`),
  lockRemediesOf: async (_tx, sessionId) => void trace.push(`lock remedies of ${sessionId}`),
  lastPostponementAt: async (_tx, enrollmentId, userId) => {
    trace.push(`read last postponement of ${userId} on ${enrollmentId}`);
    return lastAt;
  },
  weekSessionsOf: async (_tx, _enrollmentId, week, among) => {
    trace.push(among === undefined ? 'read week' : `read week among ${among.join(',')}`);
    weeksAsked.push(week);
    return sessions.filter(
      ({ id, startsAt }) =>
        startsAt >= week.from && startsAt <= week.to && (among === undefined || among.includes(id)),
    );
  },
  insertPostponement: async (_tx, row) => {
    trace.push(`insert postponement by ${row.requestedByUserId}`);
    written.push(`postponement ${row.enrollmentId} ${row.reason}`);
    return POSTPONEMENT;
  },
  postponeSessions: async (_tx, ids, postponementId) => {
    trace.push(`postpone ${ids.join(',')}`);
    written.push(`postponed ${ids.join(',')} by ${postponementId}`);
    return ids.length;
  },
  recordEvents: async (_tx, records) => {
    trace.push(`record ${records.map(({ kind }) => kind).join(',')}`);
    events.push(...records);
  },
};

const offered = (sessionId: string): Offered => ({
  remedyId: `0199d0a0-0000-7000-8000-0000000c0${sessionId.slice(-3)}`,
  sessionId,
  enrollmentId: ENROLLMENT,
  status: 'proposed',
  proposedDate: '2027-01-14',
  reoffered: false,
  // 003:T130 (rule d): where the remedy is placed, which every offer answers now.
  teacherUserId: '0199d0a0-0000-7000-8000-0000000000a2',
  placement: 'proposal',
  fallbackReason: null,
});

const live: LivePublisher = {
  afterCommit: (to, event) => void published.push({ to, event }),
};

/** 003:T138: whether the switch was read under the enrollment's lock. */
let switchReadLocked = false;

beforeEach(() => {
  SETTINGS['postponement_enabled'] = 1;
  switchReadLocked = false;
  trace = [];
  terms = enrollment();
  termsUnderLock = undefined;
  standings = new Map([
    [STUDENT, standing()],
    [TEACHER, standing()],
    [STRANGER, standing()],
  ]);
  sessions = [
    // 11 hours ahead: nearer than the 12-hour notice, it stands (FR-POSTPONE-3).
    { id: NEAR, startsAt: new Date('2026-11-19T21:00:00.000Z') },
    { id: FIRST, startsAt: new Date('2026-11-22T15:00:00.000Z') },
    // A make-up inside the week, postponed with it (Q-1 (a): make-ups included).
    { id: SECOND, startsAt: new Date('2026-11-26T10:00:00.000Z') },
    // A millisecond past the week.
    { id: LATER, startsAt: new Date('2026-11-26T10:00:00.001Z') },
  ];
  lastAt = null;
  written = [];
  events = [];
  keyed = [];
  lines = [];
  published = [];
  weeksAsked = [];
  log = createLogger({
    level: 'info',
    destination: new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(JSON.parse(chunk.toString('utf8')) as Record<string, unknown>);
        done();
      },
    }),
  });
  service = createPostponement({
    idempotency: {
      run: async <T>(keyedRequest: IdempotentRequest, effect: (on: Transaction) => Promise<T>) => {
        keyed.push(keyedRequest);
        trace.push('begin');
        try {
          const answer = await effect(tx);
          trace.push('commit');
          return answer;
        } catch (error) {
          trace.push('rollback');
          throw error;
        }
      },
    },
    enrollments: {
      enrollmentFor: async () => {
        const locked = trace.some((step) => step.startsWith('lock enrollments'));
        trace.push('read enrollment');
        return locked && termsUnderLock !== undefined ? termsUnderLock : terms;
      },
      lockEnrollments: async (_tx, ids) => void trace.push(`lock enrollments ${ids.join(',')}`),
    },
    settings: {
      read: async (key, schema) => {
        if (key === 'postponement_enabled') {
          switchReadLocked = trace.includes(`lock enrollments ${ENROLLMENT}`);
        }
        return schema.parse(SETTINGS[key]);
      },
    },
    offer: {
      offerLocked: async (_tx, sessionId) => {
        trace.push(`offer ${sessionId}`);
        return offered(sessionId);
      },
    },
    store,
    clock: async () => {
      trace.push('clock');
      return NOW;
    },
  });
});

const postpone = (userId: string, reason = REASON) =>
  service.postpone(
    { userId },
    { enrollmentId: ENROLLMENT, reason, idempotencyKey: KEY },
    log,
    live,
  );

/** The refusal `call` threw, marked «logged» where it was logged (PR #130's review, Minor 4). */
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

/** The log lines without the logger's own fields. */
const fieldsOf = (wanted: (line: Record<string, unknown>) => boolean) =>
  lines
    .filter(wanted)
    .map(({ msg: _msg, level: _level, time: _time, pid: _pid, hostname: _host, ...rest }) => rest);

describe('sessions.postpone: the postponement (FR-POSTPONE-1, FR-POSTPONE-2)', () => {
  it('postpones the caller’s sessions of the week, make-ups included, keyed, and answers them', async () => {
    expect(await postpone(TEACHER)).toEqual({
      postponementId: POSTPONEMENT,
      sessionIds: [FIRST, SECOND],
    });
    expect(keyed).toEqual([
      {
        scope: 'sessions.postpone',
        key: KEY,
        actorId: TEACHER,
        input: { enrollmentId: ENROLLMENT, reason: REASON },
      },
    ]);
    expect(written).toEqual([
      `postponement ${ENROLLMENT} ${REASON}`,
      `postponed ${FIRST},${SECOND} by ${POSTPONEMENT}`,
    ]);
    expect(events).toEqual([
      { enrollmentId: ENROLLMENT, sessionId: FIRST, kind: 'postponed', occurredAt: NOW },
      { enrollmentId: ENROLLMENT, sessionId: SECOND, kind: 'postponed', occurredAt: NOW },
    ]);
  });

  it('leaves a session nearer than the notice standing, and reads the week from the clock under the locks', async () => {
    await postpone(STUDENT);
    expect(weeksAsked[0]).toEqual({
      from: new Date('2026-11-19T22:00:00.000Z'),
      to: new Date('2026-11-26T10:00:00.000Z'),
    });
    expect(written.join(' ')).not.toContain(NEAR);
    expect(written.join(' ')).not.toContain(LATER);
  });

  it('takes kernel.md’s order: users, the teacher’s slots, the enrollment, then the sessions and their remedies, before the insert', async () => {
    await postpone(STUDENT);
    expect(trace).toEqual([
      'begin',
      'read enrollment',
      `lock users ${TEACHER},${STUDENT}`,
      `lock key teacher-slots ${TEACHER}`,
      `lock enrollments ${ENROLLMENT}`,
      'read enrollment',
      `read parties ${TEACHER},${STUDENT}`,
      'clock',
      `read last postponement of ${STUDENT} on ${ENROLLMENT}`,
      'read week',
      `lock sessions ${FIRST},${SECOND}`,
      `lock remedies of ${FIRST}`,
      `lock remedies of ${SECOND}`,
      `read week among ${FIRST},${SECOND}`,
      `insert postponement by ${STUDENT}`,
      `postpone ${FIRST},${SECOND}`,
      'record postponed,postponed',
      `offer ${FIRST}`,
      `offer ${SECOND}`,
      'commit',
    ]);
  });

  it('owes each postponed session its make-up at once, under the same locks (FR-POSTPONE-2)', async () => {
    await postpone(TEACHER);
    expect(trace.filter((step) => step.startsWith('offer '))).toEqual([
      `offer ${FIRST}`,
      `offer ${SECOND}`,
    ]);
  });

  it('tells the other party on the live channel, each session and the enrollment, no push of an ordinary one (FR-POSTPONE-5)', async () => {
    await postpone(TEACHER);
    expect(published).toEqual([
      { to: [STUDENT], event: { type: 'session', sessionId: FIRST, enrollmentId: ENROLLMENT } },
      { to: [STUDENT], event: { type: 'session', sessionId: SECOND, enrollmentId: ENROLLMENT } },
      { to: [STUDENT], event: { type: 'enrollment', enrollmentId: ENROLLMENT } },
    ]);
  });

  it('writes one info line of ids after the commit, never the reason, and each offer’s line', async () => {
    await postpone(STUDENT);
    expect(fieldsOf((line) => line['postponementId'] !== undefined)).toEqual([
      {
        postponementId: POSTPONEMENT,
        enrollmentId: ENROLLMENT,
        userId: STUDENT,
        sessionIds: [FIRST, SECOND],
      },
    ]);
    expect(fieldsOf((line) => line['action'] === 'offered')).toHaveLength(2);
    expect(JSON.stringify(lines)).not.toContain(REASON);
  });
});

describe('sessions.postpone: the refusals (FR-POSTPONE-1, FR-POSTPONE-3, FR-POSTPONE-4)', () => {
  /** What every refusal leaves: nothing written, nothing told, one line of ids and its reason. */
  function expectRefused(error: DomainError, code: string, reason: string, cause?: string) {
    expect(error.code).toBe(code);
    expect(error.details).toEqual(
      cause === undefined ? undefined : [{ path: 'cause', code: cause }],
    );
    expect(written).toEqual([]);
    expect(events).toEqual([]);
    expect(published).toEqual([]);
    expect(trace).toContain('rollback');
    expect(fieldsOf((line) => typeof line['errorCode'] === 'string')).toEqual([
      expect.objectContaining({ enrollmentId: ENROLLMENT, errorCode: code, reason }),
    ]);
    expect(JSON.stringify(lines)).not.toContain(REASON);
  }

  it('answers NOT_FOUND to a person who is not a party, before any lock, and to an enrollment that does not exist', async () => {
    expectRefused(await refusalOf(postpone(STRANGER)), 'NOT_FOUND', 'not_a_party');
    expect(trace.filter((step) => step.startsWith('lock '))).toEqual([]);
    lines = [];
    trace = [];
    terms = null;
    expectRefused(await refusalOf(postpone(STUDENT)), 'NOT_FOUND', 'not_a_party');
  });

  it('answers NOT_FOUND when the other party is of the other gender by the server’s records', async () => {
    standings.set(TEACHER, standing('male'));
    expectRefused(await refusalOf(postpone(STUDENT)), 'NOT_FOUND', 'gender_differs');
  });

  it('refuses ACCOUNT_RESTRICTED while either account is not active, read under the locks', async () => {
    standings.set(TEACHER, { ...standing(), accountStatus: 'suspended' });
    expectRefused(await refusalOf(postpone(STUDENT)), 'ACCOUNT_RESTRICTED', 'party_not_active');
  });

  it('refuses CONFLICT enrollment_not_confirmed when the enrollment is no longer confirmed under the lock', async () => {
    termsUnderLock = enrollment({ status: 'cancelled' });
    expectRefused(
      await refusalOf(postpone(STUDENT)),
      'CONFLICT',
      'enrollment_not_confirmed',
      'enrollment_not_confirmed',
    );
  });

  it('refuses CONFLICT interval_not_passed inside 4 weeks of the caller’s last postponement, read under the locks', async () => {
    lastAt = new Date('2026-10-22T10:00:01.000Z');
    expectRefused(
      await refusalOf(postpone(TEACHER)),
      'CONFLICT',
      'interval_not_passed',
      'interval_not_passed',
    );
  });

  it('admits a postponement exactly 4 weeks after the last', async () => {
    lastAt = new Date('2026-10-22T10:00:00.000Z');
    expect((await postpone(TEACHER)).sessionIds).toEqual([FIRST, SECOND]);
  });

  // 003:T138 (SRS DEC-132, FR-418): off, a new postponement is refused, read under its locks.
  it('refuses CONFLICT feature_off while the switch is off, read under the locks, nothing written', async () => {
    SETTINGS['postponement_enabled'] = 0;
    expectRefused(await refusalOf(postpone(STUDENT)), 'CONFLICT', 'feature_off', 'feature_off');
    expect(switchReadLocked).toBe(true);
  });

  it('refuses CONFLICT no_session_in_week when no session is left in the week', async () => {
    sessions = sessions.filter(({ id }) => id === NEAR || id === LATER);
    expectRefused(
      await refusalOf(postpone(STUDENT)),
      'CONFLICT',
      'no_session_in_week',
      'no_session_in_week',
    );
  });
});

// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-755; the conflict check's §2.4 and §2.6;
// kernel.md's postponement row, the assessment's branch): a programme's assessment (session 1 or its
// make-up, the programme awaiting its offer) is postponed once per party, the 4-week interval not
// applying; the party's instant written on the programme (`*_postponed_at`) through booking's side,
// under the programme's lock (`lockEnrollments` takes `programmes` then `enrollments`). Written
// before the branch, run red first.
describe('sessions.postpone: the assessment, once per party (006:T029, FR-755)', () => {
  let assessment: AssessmentFacts;
  let marked: string[];
  let assessed: Postponement;
  // 002:T247 (F1, F2): the named time's fakes: what is free, what is written, what refuses it.
  let makeups: NewMakeupRow[];
  let makeupError: Error | null;
  /** Review 3, L2-2: the teacher's free occurrences, and the window they were read in. */
  let free: MakeupOccurrence[];
  let read: { readonly from: Date; readonly to: Date }[];

  /** Monday 23/11 18:00 UTC, one free occurrence of the teacher's make-up times. */
  const MONDAY: MakeupOccurrence = {
    makeupTimeId: '0199d0a0-0000-7000-8000-00000000d001',
    localDate: '2026-11-23',
    startTimeLocal: '20:00:00',
    timezone: 'Africa/Cairo',
    startsAt: new Date('2026-11-23T18:00:00.000Z'),
    endsAt: new Date('2026-11-23T18:45:00.000Z'),
    durationMinutes: 45,
    state: 'free',
  };
  const REMEDY = '0199d0a0-0000-7000-8000-00000000d002';
  const MAKEUP = '0199d0a0-0000-7000-8000-00000000d003';
  const moveBooking: MoveBookingStore = {
    insertRemedy: async () => REMEDY,
    remedyToBook: async () => ({ programmeMonth: null }) as unknown as RemedyToBook,
    lastSequenceOf: async () => 1,
    insertMakeup: async (_tx, row) => {
      if (makeupError !== null) throw makeupError;
      makeups.push(row);
      return MAKEUP;
    },
    markBooked: async () => true,
    recordEvents: async () => undefined,
  };

  const assessmentSide: Pick<AssessmentSide, 'assessmentOf' | 'markPostponed'> = {
    assessmentOf: async () => {
      trace.push('read assessment');
      return assessment;
    },
    markPostponed: async (_tx, enrollmentId, party, at) => {
      trace.push(`mark ${party} postponed`);
      marked.push(`${enrollmentId} ${party} ${at.toISOString()}`);
      return true;
    },
  };

  /** 004:T111: what the writer was handed. */
  let told: unknown[];

  beforeEach(() => {
    told = [];
    marked = [];
    makeups = [];
    makeupError = null;
    free = [MONDAY];
    read = [];
    // The assessment's week holds session 1 alone.
    sessions = [{ id: FIRST, startsAt: new Date('2026-11-22T15:00:00.000Z') }];
    assessment = {
      state: 'awaiting_offer',
      kind: 'paid',
      studentPostponedAt: null,
      teacherPostponedAt: null,
      claim: null,
    };
    assessed = createPostponement({
      idempotency: {
        run: async <T>(request: IdempotentRequest, effect: (on: Transaction) => Promise<T>) => {
          keyed.push(request);
          trace.push('begin');
          try {
            const answer = await effect(tx);
            trace.push('commit');
            return answer;
          } catch (error) {
            trace.push('rollback');
            throw error;
          }
        },
      },
      enrollments: {
        enrollmentFor: async () => terms,
        lockEnrollments: async (_tx, ids) => void trace.push(`lock enrollments ${ids.join(',')}`),
      },
      settings: { read: async (key, schema) => schema.parse(SETTINGS[key]) },
      offer: { offerLocked: async (_tx, sessionId) => offered(sessionId) },
      assessments: assessmentSide,
      store,
      clock: async () => NOW,
      occurrences: {
        readingIn: async (_tx, _subject, window) => {
          read.push(window);
          return { kept: 1, minimum: 1, occurrences: free, postponedAssessment: false };
        },
      },
      pickStore: {
        lockSlots: async () => undefined,
        keptMakeupTimesOf: async () => [],
        lockMakeupTimes: async () => undefined,
      },
      moveBooking,
      transactions: { run: (work) => work(tx) },
      notices: {
        record: async (on, notice) => {
          expect(publisherOn(on)).toBe(live);
          told.push(notice);
        },
      },
    });
  });

  const PICK = { makeupTimeId: MONDAY.makeupTimeId, localDate: MONDAY.localDate };
  const postponeAssessment = (userId: string, pick: Partial<typeof PICK> = PICK) =>
    assessed.postpone(
      { userId },
      { enrollmentId: ENROLLMENT, reason: REASON, ...pick, idempotencyKey: KEY },
      log,
      live,
    );

  it('writes the party’s postponement on the programme, under the programme’s lock', async () => {
    await postponeAssessment(STUDENT);
    expect(marked).toEqual([`${ENROLLMENT} student ${NOW.toISOString()}`]);
    expect(trace.indexOf(`lock enrollments ${ENROLLMENT}`)).toBeLessThan(
      trace.indexOf('read assessment'),
    );
    expect(trace.indexOf('mark student postponed')).toBeLessThan(trace.indexOf('commit'));
  });

  // 004:T111 (SRS DEC-194).
  it.each([
    ['student', STUDENT, TEACHER],
    ['teacher', TEACHER, STUDENT],
  ])('tells the other party session_time_changed when the %s postpones it', async (_n, by, to) => {
    await postponeAssessment(by);
    expect(told).toEqual([
      {
        userId: to,
        type: 'session_time_changed',
        payload: { sessionId: FIRST, enrollmentId: ENROLLMENT },
      },
    ]);
  });

  it('tells nothing on a refusal, nor of a postponement that is no assessment’s (T111)', async () => {
    assessment = { ...assessment, studentPostponedAt: new Date('2026-11-17T10:00:00.000Z') };
    await refusalOf(postponeAssessment(STUDENT));
    assessment = { ...assessment, state: 'offered' };
    await postponeAssessment(TEACHER, {});
    expect(told).toEqual([]);
  });

  it('refuses the same party’s second postponement: assessment_postponed_once, nothing written', async () => {
    assessment = { ...assessment, studentPostponedAt: new Date('2026-11-17T10:00:00.000Z') };
    const error = await refusalOf(postponeAssessment(STUDENT));
    expect(error.code).toBe('CONFLICT');
    expect(error.details?.find(({ path }) => path === 'cause')?.code).toBe(
      'assessment_postponed_once',
    );
    expect(written).toEqual([]);
    expect(marked).toEqual([]);
  });

  it('lets the other party postpone once after the first party did', async () => {
    assessment = { ...assessment, studentPostponedAt: new Date('2026-11-17T10:00:00.000Z') };
    await postponeAssessment(TEACHER);
    expect(marked).toEqual([`${ENROLLMENT} teacher ${NOW.toISOString()}`]);
  });

  // 003:T138: the assessment's own postponement (FR-755) is not the switch's.
  it('postpones the assessment while the postponement switch is off', async () => {
    SETTINGS['postponement_enabled'] = 0;
    await postponeAssessment(STUDENT);
    expect(marked).toEqual([`${ENROLLMENT} student ${NOW.toISOString()}`]);
  });

  it('never applies the 4-week interval to the assessment', async () => {
    lastAt = new Date('2026-11-18T10:00:00.000Z');
    await postponeAssessment(TEACHER);
    expect(marked).toHaveLength(1);
  });

  it('keeps the interval, and writes nothing on the programme, once the offer is sent', async () => {
    assessment = { ...assessment, state: 'offered' };
    lastAt = new Date('2026-11-18T10:00:00.000Z');
    const error = await refusalOf(postponeAssessment(TEACHER, {}));
    expect(error.details?.find(({ path }) => path === 'cause')?.code).toBe('interval_not_passed');
    lastAt = null;
    await postponeAssessment(TEACHER, {});
    expect(marked).toEqual([]);
  });

  // 002:T247's follow-ups (PR #181): F1, the named time's two refusals; F2, no time named.
  it('books the make-up on the named time (002:T247)', async () => {
    const answer = await postponeAssessment(STUDENT);
    expect(answer.makeup).toEqual({
      makeupSessionId: MAKEUP,
      startsAt: MONDAY.startsAt.toISOString(),
    });
    expect(makeups.map(({ makeupTimeId }) => makeupTimeId)).toEqual([MONDAY.makeupTimeId]);
  });

  // Review 3, L2-2 (the owner, 2026-12-23). The example: the assessment stands Sunday 22/11 15:00 UTC,
  // asked Thursday 19/11: Friday's time and the booked one itself are never offered nor taken, by
  // either party; Monday's is, and the 7 days end the next Sunday 15:00.
  it('offers and takes only a time after the booked start, the days counted from it', async () => {
    const at = (iso: string, id: string): MakeupOccurrence => ({
      ...MONDAY,
      makeupTimeId: id,
      localDate: iso.slice(0, 10),
      startsAt: new Date(iso),
    });
    const friday = at('2026-11-20T15:00:00.000Z', '0199d0a0-0000-7000-8000-00000000d011');
    const booked = at('2026-11-22T15:00:00.000Z', '0199d0a0-0000-7000-8000-00000000d012');
    free = [friday, booked, MONDAY];
    for (const userId of [TEACHER, STUDENT]) {
      const { times } = await assessed.options({ userId }, { enrollmentId: ENROLLMENT }, log);
      expect(times.map(({ makeupTimeId }) => makeupTimeId)).toEqual([MONDAY.makeupTimeId]);
      for (const { makeupTimeId, localDate } of [friday, booked]) {
        const error = await refusalOf(postponeAssessment(userId, { makeupTimeId, localDate }));
        expect(error.code).toBe('SLOT_NOT_OFFERED');
      }
    }
    expect(written).toEqual([]);
    expect(makeups).toEqual([]);
    // From now + the 12 hours' notice, to the booked start + 7 days.
    expect(
      new Set(read.map(({ from, to }) => `${from.toISOString()} ${to.toISOString()}`)),
    ).toEqual(new Set(['2026-11-19T22:00:00.000Z 2026-11-29T15:00:00.000Z']));
  });

  it('refuses a time named on a postponement that is no assessment’s: time_not_allowed, nothing written (F1)', async () => {
    assessment = { ...assessment, state: 'offered' };
    const error = await refusalOf(postponeAssessment(STUDENT));
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.details).toEqual([{ path: 'makeupTimeId', code: 'not_allowed' }]);
    expect(written).toEqual([]);
    expect(makeups).toEqual([]);
    expect(lines.filter(({ reason }) => reason === 'time_not_allowed')).toHaveLength(1);
  });

  it('answers the database’s exclusion on the make-up MAKEUP_REFUSED, logged once; any other failure as it is (F1)', async () => {
    makeupError = Object.assign(new Error('exclusion'), {
      name: 'DriverAdapterError',
      cause: {
        originalCode: '23P01',
        originalMessage:
          'conflicting key value violates exclusion constraint "sessions_teacher_no_overlap"',
      },
    });
    const error = await refusalOf(postponeAssessment(STUDENT));
    expect(error.code).toBe('MAKEUP_REFUSED');
    expect(trace.at(-1)).toBe('rollback');
    expect(lines.filter(({ reason }) => reason === 'makeup_refused')).toHaveLength(1);
    makeupError = new Error('another failure');
    await expect(postponeAssessment(STUDENT)).rejects.toBe(makeupError);
  });

  it('refuses the assessment’s postponement that names no time: time_required, nothing written (F2)', async () => {
    const error = await refusalOf(postponeAssessment(TEACHER, {}));
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.details).toEqual([{ path: 'makeupTimeId', code: 'required' }]);
    expect(written).toEqual([]);
    expect(marked).toEqual([]);
    expect(lines.filter(({ reason }) => reason === 'time_required')).toHaveLength(1);
  });
});
