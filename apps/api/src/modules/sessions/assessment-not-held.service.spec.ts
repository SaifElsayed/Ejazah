// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-756; the owner's Q-10 (a) and Q-13 (a) of
// 2026-12-01; kernel.md, «the assessment's "did not happen"») — `sessions.assessmentNotHeld.claim`
// and `.answer` as the service decides them, over a store and a booking side that record what they
// are asked, in order, beside the transaction's begin and commit. Written before the service, run
// red first. What the database refuses or serializes is tests/db-integrity/assessment-not-held.spec.ts'.
import { Writable } from 'node:stream';

import { addSeconds } from '@ijazah/time';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { isRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotentRequest } from '../../platform/idempotency/idempotency.service.js';
import { type LivePublisher, publisherOn } from '../../platform/live/live-publisher.js';
import { createLogger, type Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { AssessmentFacts, AssessmentSide, NotHeldClaim } from './assessment-not-held.port.js';
import type { ClaimedSession } from './assessment-not-held.repository.js';
import {
  type AssessmentNotHeld,
  type AssessmentNotHeldStore,
  createAssessmentNotHeld,
  notHeldClaimOpenOf,
} from './assessment-not-held.service.js';
import type { ChainSession } from './assessment-outcome.js';
import type { EnrollmentTerms } from './enrollment-side.port.js';
import type { MakeupOccurrence } from './makeup-options.js';
import type { Offered } from './remedy-offer.service.js';
import type { SessionEventRecord } from './session-events.repository.js';
import type { PartyStanding } from './sessions.service.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-00000000e001';
const STUDENT = '0199d0a0-0000-7000-8000-00000000c002';
const TEACHER = '0199d0a0-0000-7000-8000-00000000c001';
const STRANGER = '0199d0a0-0000-7000-8000-00000000c003';
const SLOT = '0199d0a0-0000-7000-8000-00000000b001';
const FIRST = '0199d0a0-0000-7000-8000-00000000a001';
const MAKEUP = '0199d0a0-0000-7000-8000-00000000a002';
const OTHER = '0199d0a0-0000-7000-8000-00000000a009';
const KEY = 'not-held-key-0199d0a0-0001';
const REASON = 'المعلم ما دخلش';

/** Session 1 ended Monday 2026-11-30 16:00 UTC; the claim's 48 h end Wednesday 16:00. */
const ENDED = new Date('2026-11-30T16:00:00.000Z');
const CLAIM_AT = new Date('2026-12-01T22:00:00.000Z');
const SETTINGS: Record<string, number> = {
  assessment_not_held_claim_hours: 48,
  assessment_not_held_answer_hours: 48,
  // 002:T247: the claim's new time: its window, its close and the remedy's snapshots.
  move_request_earliest_lead_hours: 24,
  assessment_reschedule_days: 7,
  first_session_lead_hours: 12,
  makeup_choice_window_days: 7,
  makeup_counter_answer_hours: 72,
};

/** 002:T247: Thursday 3 December 20:00 Cairo, a free occurrence of the teacher's make-up times. */
const THURSDAY: MakeupOccurrence = {
  makeupTimeId: '0199d0a0-0000-7000-8000-00000000d001',
  localDate: '2026-12-03',
  startTimeLocal: '20:00:00',
  timezone: 'Africa/Cairo',
  startsAt: new Date('2026-12-03T18:00:00.000Z'),
  endsAt: new Date('2026-12-03T18:30:00.000Z'),
  durationMinutes: 30,
  state: 'free',
};
const PICK = { makeupTimeId: THURSDAY.makeupTimeId, localDate: THURSDAY.localDate };
const REQUESTED = { ...PICK, startTimeLocal: '20:00:00', timezone: 'Africa/Cairo' };
const REDO = '0199d0a0-0000-7000-8000-00000000d003';

let trace: string[];
let now: Date;
let session: ClaimedSession | null;
let chain: ChainSession[];
let facts: AssessmentFacts | null;
let disputeOpen: boolean;
/** 006:T029 amended (B-FA lane k): when booking's window of the awaited offer closes; null for none. */
let offerCloses: Date | null;
let standings: Map<string, PartyStanding>;
let written: string[];
let events: SessionEventRecord[];
let keyed: IdempotentRequest[];
let lines: Record<string, unknown>[];
let published: { to: readonly string[]; event: unknown }[];
let offeredFor: string[];
let log: Logger;
let service: AssessmentNotHeld;
let free: MakeupOccurrence[];
let windows: { from: Date; to: Date }[];
let recorded: unknown[];
let makeupError: Error | null;

const tx = {} as Transaction;

const standing = (gender: 'male' | 'female' = 'female'): PartyStanding => ({
  gender,
  accountStatus: 'active',
  teacherApproved: true,
  displayName: 'اسم',
});

const terms: EnrollmentTerms = {
  id: ENROLLMENT,
  status: 'confirmed',
  slotId: SLOT,
  track: 'ijazah_track',
  timezone: 'Africa/Cairo',
  durationMinutes: 30,
  sessionCount: 1,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
};

const chainSession = (id: string, status: ChainSession['status'], change = {}): ChainSession => ({
  id,
  sequenceNumber: id === FIRST ? 1 : 2,
  status,
  endsAt: ENDED,
  makeupForSessionId: id === FIRST ? null : FIRST,
  remedyStatus: null,
  ...change,
});

const claim = (change: Partial<NotHeldClaim> = {}): NotHeldClaim => ({
  by: 'student',
  at: CLAIM_AT,
  reason: REASON,
  sessionId: FIRST,
  answer: null,
  answeredAt: null,
  ...change,
});

const store: AssessmentNotHeldStore = {
  partiesOf: async (_tx, userIds) => {
    trace.push('read parties');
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
  sessionOf: async () => {
    trace.push('read session');
    return session;
  },
  chainOf: async () => {
    trace.push('read chain');
    return chain;
  },
  disputeOpenOn: async (_tx, sessionId) => {
    trace.push(`read disputes of ${sessionId}`);
    return disputeOpen;
  },
  markNotHeldAgreed: async (_tx, sessionId) => {
    trace.push(`cancel by agreement ${sessionId}`);
    written.push(`session ${sessionId} cancelled_by_agreement`);
    return session?.status === 'done' || session?.status === 'student_no_show';
  },
  recordEvents: async (_tx, records) => {
    trace.push(`record ${records.map(({ kind }) => kind).join(',')}`);
    events.push(...records);
  },
};

const assessments: Pick<
  AssessmentSide,
  'assessmentOf' | 'recordClaim' | 'recordAnswer' | 'offerWindowClosesAt'
> = {
  assessmentOf: async () => {
    trace.push('read assessment');
    return facts;
  },
  recordClaim: async (_tx, enrollmentId, written_) => {
    trace.push(`write claim by ${written_.by} on ${written_.sessionId}`);
    written.push(`claim ${enrollmentId} ${written_.by} ${written_.sessionId}`);
    recorded.push(written_.requested);
    return facts?.claim === null;
  },
  // 006:T029 amended (B-FA lane k; FR-756's note; review 3, L2-3): the awaited offer's window.
  offerWindowClosesAt: async (_tx, enrollmentId) => {
    trace.push(`read offer window of ${enrollmentId}`);
    return offerCloses;
  },
  recordAnswer: async (_tx, enrollmentId, answer) => {
    trace.push(`write answer ${answer}`);
    written.push(`answer ${enrollmentId} ${answer}`);
    return facts?.claim?.answer === null;
  },
};

const settings: SettingsReader = {
  read: async (key, schema) => schema.parse(SETTINGS[key]),
} as SettingsReader;

/** 004:T111: what the writer was handed. */
let told: unknown[] = [];

const live: LivePublisher = { afterCommit: (to, event) => void published.push({ to, event }) };

beforeEach(() => {
  trace = [];
  now = new Date('2026-12-01T22:00:00.000Z');
  session = { id: FIRST, enrollmentId: ENROLLMENT, status: 'done', scheduledEndAt: ENDED };
  chain = [chainSession(FIRST, 'done')];
  facts = {
    state: 'awaiting_offer',
    kind: 'paid',
    studentPostponedAt: null,
    teacherPostponedAt: null,
    claim: null,
  };
  disputeOpen = false;
  offerCloses = null;
  standings = new Map([
    [STUDENT, standing()],
    [TEACHER, standing()],
    [STRANGER, standing()],
  ]);
  written = [];
  events = [];
  keyed = [];
  lines = [];
  published = [];
  offeredFor = [];
  told = [];
  free = [THURSDAY];
  windows = [];
  recorded = [];
  makeupError = null;
  log = createLogger({
    level: 'info',
    destination: new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(JSON.parse(chunk.toString('utf8')) as Record<string, unknown>);
        done();
      },
    }),
  });
  service = createAssessmentNotHeld({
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
      enrollmentFor: async () => {
        trace.push('read enrollment');
        return terms;
      },
      lockEnrollments: async (_tx, ids) =>
        void trace.push(`lock programmes+enrollments ${ids.join(',')}`),
    },
    assessments,
    settings,
    offer: {
      offerLocked: async (_tx, sessionId) => {
        trace.push(`offer make-up for ${sessionId}`);
        offeredFor.push(sessionId);
        return {
          remedyId: '0199d0a0-0000-7000-8000-0000000c0001',
          sessionId,
          enrollmentId: ENROLLMENT,
          status: 'proposed',
          proposedDate: '2026-12-07',
          reoffered: false,
          teacherUserId: TEACHER,
          placement: 'makeup_times',
          fallbackReason: null,
        } as Offered;
      },
    },
    store,
    clock: async () => {
      trace.push('clock');
      return now;
    },
    transactions: { run: (work) => work(tx) },
    // 004:T111: the writer, on the answer's transaction with the request's list bound to it.
    notices: {
      record: async (on, notice) => {
        expect(publisherOn(on)).toBe(live);
        told.push(notice);
      },
    },
    occurrences: {
      readingIn: async (_tx, _subject, window) => {
        trace.push('read times');
        windows.push(window);
        return {
          kept: 1,
          minimum: 2,
          postponedAssessment: false,
          occurrences: free.filter(
            ({ startsAt }) => startsAt >= window.from && startsAt < window.to,
          ),
        };
      },
    },
    pickStore: {
      lockSlots: async (_tx, ids) => void trace.push(`lock slots ${ids.join(',')}`),
      keptMakeupTimesOf: async () => [{ id: THURSDAY.makeupTimeId }] as never,
      lockMakeupTimes: async (_tx, ids) => void trace.push(`lock makeup times ${ids.join(',')}`),
    },
    moveBooking: {
      insertRemedy: async () => {
        written.push('remedy');
        return '0199d0a0-0000-7000-8000-00000000d002';
      },
      remedyToBook: async () => ({ programmeMonth: null }) as never,
      lastSequenceOf: async () => 1,
      insertMakeup: async (_tx, row) => {
        if (makeupError !== null) throw makeupError;
        written.push(`make-up at ${row.scheduledStartAt.toISOString()}`);
        return REDO;
      },
      markBooked: async () => true,
      recordEvents: async () => undefined,
    },
  });
});

/** The refusal's code and cause, after checking it wrote nothing and logged one line. */
async function refused(call: Promise<unknown>): Promise<{ code: string; cause?: string }> {
  const error = await call.then(
    () => {
      throw new Error('expected a refusal');
    },
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(DomainError);
  const domain = error as DomainError;
  expect(isRefusalLogged(domain)).toBe(true);
  expect(written).toEqual([]);
  expect(published).toEqual([]);
  expect(trace.at(-1)).toBe('rollback');
  expect(lines).toHaveLength(1);
  expect(JSON.stringify(lines[0])).not.toContain(REASON);
  const cause = domain.details?.find(({ path }) => path === 'cause')?.code;
  return cause === undefined ? { code: domain.code } : { code: domain.code, cause };
}

const claimOf = (userId: string, sessionId = FIRST) =>
  service.claim({ userId }, { sessionId, reason: REASON, idempotencyKey: KEY }, log, live);
const answerOf = (userId: string, answer: 'agreed' | 'refused' = 'agreed', sessionId = FIRST) =>
  service.answer({ userId }, { sessionId, answer, idempotencyKey: KEY }, log, live);

describe('sessions.assessmentNotHeld.claim (FR-756)', () => {
  it('writes the claim under kernel.md’s locks and answers its instant and the answer’s deadline', async () => {
    await expect(claimOf(STUDENT)).resolves.toStrictEqual({
      sessionId: FIRST,
      claimedAt: '2026-12-01T22:00:00.000Z',
      answerBy: '2026-12-03T22:00:00.000Z',
    });
    expect(written).toEqual([`claim ${ENROLLMENT} student ${FIRST}`]);
    const order = [
      `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
      `lock key teacher-slots ${TEACHER}`,
      `lock programmes+enrollments ${ENROLLMENT}`,
      `lock sessions ${FIRST}`,
      `lock remedies of ${FIRST}`,
      'read assessment',
      `read disputes of ${FIRST}`,
      `write claim by student on ${FIRST}`,
    ];
    const at = order.map((step) => trace.indexOf(step));
    expect(at.every((index) => index >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((one, other) => one - other));
    expect(keyed[0]?.scope).toBe('sessions.assessmentNotHeld.claim');
    expect(published.map(({ to }) => to)).toContainEqual([TEACHER]);
    expect(lines.at(-1)).toMatchObject({ enrollmentId: ENROLLMENT, sessionId: FIRST });
    expect(JSON.stringify(lines)).not.toContain(REASON);
  });

  it('takes the teacher’s claim on the make-up too, the chain’s session', async () => {
    session = {
      id: MAKEUP,
      enrollmentId: ENROLLMENT,
      status: 'student_no_show',
      scheduledEndAt: ENDED,
    };
    chain = [chainSession(FIRST, 'teacher_no_show'), chainSession(MAKEUP, 'student_no_show')];
    await claimOf(TEACHER, MAKEUP);
    expect(written).toEqual([`claim ${ENROLLMENT} teacher ${MAKEUP}`]);
  });

  it('admits the claim up to the 48th hour, and refuses it from then: not_held_window_passed', async () => {
    now = new Date('2026-12-02T15:59:59.999Z');
    await claimOf(STUDENT);
    written = [];
    published = [];
    lines = [];
    facts = { ...facts!, claim: null };
    now = new Date('2026-12-02T16:00:00.000Z');
    await expect(refused(claimOf(STUDENT))).resolves.toEqual({
      code: 'CONFLICT',
      cause: 'not_held_window_passed',
    });
  });

  it('refuses a second claim on the assessment, by either party: not_held_once', async () => {
    facts = { ...facts!, claim: claim({ answer: 'refused', answeredAt: CLAIM_AT }) };
    await expect(refused(claimOf(TEACHER))).resolves.toEqual({
      code: 'CONFLICT',
      cause: 'not_held_once',
    });
  });

  it('refuses a claim while a dispute of the session is open: not_held_dispute_open', async () => {
    disputeOpen = true;
    await expect(refused(claimOf(STUDENT))).resolves.toEqual({
      code: 'CONFLICT',
      cause: 'not_held_dispute_open',
    });
  });

  it('refuses a claim once the offer is sent: not_held_window_passed', async () => {
    facts = { ...facts!, state: 'offered' };
    await expect(refused(claimOf(STUDENT))).resolves.toEqual({
      code: 'CONFLICT',
      cause: 'not_held_window_passed',
    });
  });

  // Review 3, L2-3. The example: the lesson ended Monday 18:00 in Cairo and the offer's 24 hours end
  // Tuesday 18:00; a claim Wednesday 00:00 could never be agreed to, and one made an hour before the
  // window's end may be answered for that hour, not for 48.
  it('refuses a claim from the offer’s window’s end: not_held_window_passed, nothing written', async () => {
    offerCloses = now;
    await expect(refused(claimOf(STUDENT))).resolves.toEqual({
      code: 'CONFLICT',
      cause: 'not_held_window_passed',
    });
    expect(lines[0]).toMatchObject({ reason: 'offer_window_passed' });
  });

  it('answers the offer’s window’s end as the answer’s, when it is before the 48 hours', async () => {
    offerCloses = new Date('2026-12-01T23:00:00.000Z');
    await expect(claimOf(STUDENT)).resolves.toMatchObject({
      answerBy: '2026-12-01T23:00:00.000Z',
    });
    // Read again after the claim: one on a `student_no_show` holds the outcome, so no window runs.
    expect(trace.lastIndexOf(`read offer window of ${ENROLLMENT}`)).toBeGreaterThan(
      trace.indexOf(`write claim by student on ${FIRST}`),
    );
  });

  it('answers NOT_FOUND to a stranger, the other gender, a session of no assessment, or none', async () => {
    await expect(refused(claimOf(STRANGER))).resolves.toEqual({ code: 'NOT_FOUND' });
    lines = [];
    trace = [];
    standings.set(TEACHER, standing('male'));
    await expect(refused(claimOf(STUDENT))).resolves.toEqual({ code: 'NOT_FOUND' });
    lines = [];
    standings.set(TEACHER, standing());
    session = { id: OTHER, enrollmentId: ENROLLMENT, status: 'done', scheduledEndAt: ENDED };
    await expect(refused(claimOf(STUDENT, OTHER))).resolves.toEqual({ code: 'NOT_FOUND' });
    lines = [];
    session = { id: FIRST, enrollmentId: ENROLLMENT, status: 'done', scheduledEndAt: ENDED };
    facts = null;
    await expect(refused(claimOf(STUDENT))).resolves.toEqual({ code: 'NOT_FOUND' });
  });

  it('answers NOT_FOUND on a session that is no held one (the teacher absent: already owed its make-up)', async () => {
    session = {
      id: FIRST,
      enrollmentId: ENROLLMENT,
      status: 'teacher_no_show',
      scheduledEndAt: ENDED,
    };
    chain = [chainSession(FIRST, 'teacher_no_show')];
    await expect(refused(claimOf(STUDENT))).resolves.toEqual({ code: 'NOT_FOUND' });
  });
});

// 002:T247 (batch DC-B; SRS DEC-118 as amended): the claim's new time, held until the answer. The
// example: the claim Wednesday 2 December 00:00 Cairo asks for Thursday 20:00; the answer closes
// Thursday 08:00, before the claim's 48 hours.
describe('the claim’s new time (002:T247)', () => {
  const claimAt = (userId: string, time: Partial<typeof PICK>) =>
    service.claim(
      { userId },
      { sessionId: FIRST, reason: REASON, ...time, idempotencyKey: KEY },
      log,
      live,
    );

  it('is read free under the locks, in bookOnTime’s order, and written with the claim', async () => {
    await expect(claimAt(STUDENT, PICK)).resolves.toStrictEqual({
      sessionId: FIRST,
      claimedAt: '2026-12-01T22:00:00.000Z',
      answerBy: '2026-12-03T06:00:00.000Z',
    });
    expect(recorded).toEqual([REQUESTED]);
    // From 24 hours after the claim to its 7th day.
    expect(windows).toEqual([
      { from: new Date('2026-12-02T22:00:00.000Z'), to: new Date('2026-12-08T22:00:00.000Z') },
    ]);
    const order = [
      `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
      `lock key teacher-slots ${TEACHER}`,
      `lock slots ${SLOT}`,
      `lock makeup times ${THURSDAY.makeupTimeId}`,
      `lock programmes+enrollments ${ENROLLMENT}`,
      `lock sessions ${FIRST}`,
      `lock remedies of ${FIRST}`,
      'read times',
      `write claim by student on ${FIRST}`,
    ];
    expect(trace.filter((step) => order.includes(step))).toEqual(order);
  });

  it('refuses one field alone, and a time that is not free: nothing written', async () => {
    const { localDate, makeupTimeId } = PICK;
    for (const half of [{ localDate }, { makeupTimeId }]) {
      const error = (await claimAt(STUDENT, half).catch(
        (caught: unknown) => caught,
      )) as DomainError;
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.details).toEqual([{ path: 'makeupTimeId', code: 'required' }]);
    }
    expect(lines.map(({ reason }) => reason)).toEqual(['time_required', 'time_required']);
    lines = [];
    free = [];
    await expect(refused(claimAt(STUDENT, PICK))).resolves.toEqual({ code: 'SLOT_NOT_OFFERED' });
  });

  it('never offers a time whose answer would already be closed', async () => {
    const lead = SETTINGS.first_session_lead_hours;
    SETTINGS.first_session_lead_hours = 44;
    try {
      const asked = service.options({ userId: STUDENT }, { sessionId: FIRST }, log);
      await expect(asked).resolves.toEqual({ times: [], windowDays: 7 });
      await expect(refused(claimAt(STUDENT, PICK))).resolves.toEqual({ code: 'SLOT_NOT_OFFERED' });
    } finally {
      SETTINGS.first_session_lead_hours = lead!;
    }
  });

  it('offers the free times to either party of an admitted claim, and none otherwise', async () => {
    const optionsOf = (userId: string) => service.options({ userId }, { sessionId: FIRST }, log);
    const times = [
      {
        ...PICK,
        startTimeLocal: '20:00',
        timezone: 'Africa/Cairo',
        startsAt: THURSDAY.startsAt.toISOString(),
        durationMinutes: 30,
      },
    ];
    for (const userId of [STUDENT, TEACHER]) {
      await expect(optionsOf(userId)).resolves.toEqual({ times, windowDays: 7 });
    }
    facts = { ...facts!, state: 'offered' };
    await expect(optionsOf(STUDENT)).resolves.toEqual({ times: [], windowDays: 7 });
    await expect(optionsOf(STRANGER)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    standings.set(TEACHER, standing('male'));
    await expect(optionsOf(STUDENT)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(trace.some((step) => step.startsWith('lock'))).toBe(false);
  });

  describe('answered', () => {
    beforeEach(() => {
      facts = { ...facts!, claim: claim({ requested: REQUESTED }) };
      now = new Date('2026-12-02T09:00:00.000Z');
    });

    it('agreed: booked on it, no remedy offered for a choice, and the answer says it', async () => {
      await expect(answerOf(TEACHER)).resolves.toStrictEqual({
        sessionId: FIRST,
        answer: 'agreed',
        answeredAt: '2026-12-02T09:00:00.000Z',
        makeup: { makeupSessionId: REDO, startsAt: THURSDAY.startsAt.toISOString() },
      });
      expect(offeredFor).toEqual([]);
      // 004:T111 (SRS DEC-194): booked at once, told to both.
      expect(told).toEqual(
        [STUDENT, TEACHER].sort().map((userId) => ({
          userId,
          type: 'makeup_booked',
          payload: { sessionId: REDO, enrollmentId: ENROLLMENT },
        })),
      );
      // The answer first: the claim's own hold is then none to the reading of its time.
      expect(written).toEqual([
        `session ${FIRST} cancelled_by_agreement`,
        `answer ${ENROLLMENT} agreed`,
        'remedy',
        `make-up at ${THURSDAY.startsAt.toISOString()}`,
      ]);
    });

    it('agreed with the time no longer free: offered as without one, said and logged', async () => {
      free = [];
      await expect(answerOf(TEACHER)).resolves.toStrictEqual({
        sessionId: FIRST,
        answer: 'agreed',
        answeredAt: '2026-12-02T09:00:00.000Z',
        timeUnavailable: true,
      });
      expect(offeredFor).toEqual([FIRST]);
      expect(told).toEqual([]);
      expect(lines.filter(({ reason }) => reason === 'time_unavailable')).toEqual([
        expect.objectContaining({
          sessionId: FIRST,
          enrollmentId: ENROLLMENT,
          makeupTimeId: THURSDAY.makeupTimeId,
        }),
      ]);
    });

    it('a time whose start was edited since is not the one held', async () => {
      free = [{ ...THURSDAY, startTimeLocal: '20:30:00' }];
      await expect(answerOf(TEACHER)).resolves.toMatchObject({ timeUnavailable: true });
    });

    it('refuses the answer from 12 hours before the time: not_held_window_passed', async () => {
      now = new Date('2026-12-03T06:00:00.000Z');
      await expect(refused(answerOf(TEACHER))).resolves.toEqual({
        code: 'CONFLICT',
        cause: 'not_held_window_passed',
      });
      now = new Date('2026-12-03T05:59:59.999Z');
      await expect(answerOf(TEACHER, 'refused')).resolves.toMatchObject({ answer: 'refused' });
    });

    it('answers the database’s exclusion MAKEUP_REFUSED, rolled back, logged once', async () => {
      makeupError = Object.assign(new Error('exclusion'), {
        name: 'DriverAdapterError',
        cause: {
          originalCode: '23P01',
          originalMessage:
            'conflicting key value violates exclusion constraint "sessions_teacher_no_overlap"',
        },
      });
      const error = (await answerOf(TEACHER).catch((caught: unknown) => caught)) as DomainError;
      expect(error.code).toBe('MAKEUP_REFUSED');
      expect(trace.at(-1)).toBe('rollback');
      expect(lines.filter(({ reason }) => reason === 'makeup_refused')).toHaveLength(1);
      makeupError = new Error('another failure');
      await expect(answerOf(TEACHER)).rejects.toBe(makeupError);
    });
  });
});

describe('sessions.assessmentNotHeld.answer (FR-756, Q-10 (a))', () => {
  beforeEach(() => {
    facts = { ...facts!, claim: claim() };
    now = new Date('2026-12-02T09:00:00.000Z');
  });

  it('agreed: the session cancelled by agreement, its event, the make-up offered, the answer written', async () => {
    await expect(answerOf(TEACHER)).resolves.toStrictEqual({
      sessionId: FIRST,
      answer: 'agreed',
      answeredAt: '2026-12-02T09:00:00.000Z',
    });
    expect(written).toEqual([
      `session ${FIRST} cancelled_by_agreement`,
      `answer ${ENROLLMENT} agreed`,
    ]);
    expect(events.map(({ kind, sessionId }) => [kind, sessionId])).toEqual([
      ['cancellation_accepted', FIRST],
    ]);
    expect(offeredFor).toEqual([FIRST]);
    expect(trace.indexOf(`lock remedies of ${FIRST}`)).toBeLessThan(
      trace.indexOf(`offer make-up for ${FIRST}`),
    );
    expect(keyed[0]?.scope).toBe('sessions.assessmentNotHeld.answer');
    expect(published.map(({ to }) => to)).toContainEqual([STUDENT]);
  });

  it('refused: only the answer written; the session, its money and its count stay', async () => {
    await answerOf(TEACHER, 'refused');
    expect(written).toEqual([`answer ${ENROLLMENT} refused`]);
    expect(events).toEqual([]);
    expect(offeredFor).toEqual([]);
  });

  it('refuses the claimant answering their own claim: not_held_not_yours', async () => {
    await expect(refused(answerOf(STUDENT))).resolves.toEqual({
      code: 'CONFLICT',
      cause: 'not_held_not_yours',
    });
  });

  it('refuses a second answer: not_held_once', async () => {
    facts = { ...facts!, claim: claim({ answer: 'refused', answeredAt: CLAIM_AT }) };
    await expect(refused(answerOf(TEACHER))).resolves.toEqual({
      code: 'CONFLICT',
      cause: 'not_held_once',
    });
  });

  it('admits the answer up to the 48th hour after the claim, and refuses it from then', async () => {
    now = new Date('2026-12-03T22:00:00.000Z');
    await expect(refused(answerOf(TEACHER))).resolves.toEqual({
      code: 'CONFLICT',
      cause: 'not_held_window_passed',
    });
  });

  it('refuses an agreement while a dispute of the session is open', async () => {
    disputeOpen = true;
    await expect(refused(answerOf(TEACHER))).resolves.toEqual({
      code: 'CONFLICT',
      cause: 'not_held_dispute_open',
    });
  });

  it('answers NOT_FOUND where no claim names this session', async () => {
    facts = { ...facts!, claim: claim({ sessionId: MAKEUP }) };
    await expect(refused(answerOf(TEACHER))).resolves.toEqual({ code: 'NOT_FOUND' });
  });
});

// 006:T029 amended (B-FA lane k; SRS DEC-118's note of 2026-12-01, the owner's «موافق على كله»; the
// review session's rule; FR-756's note; kernel.md's row): an «agreed» answer is admitted only while
// the programme still awaits its offer and its 24 h have not passed (booking's `offerWindowClosesAt`,
// asked under the locks); once the offer is sent it is refused `not_held_offer_sent`, once the
// programme closed or the 24 h passed `not_held_window_passed` (review 3, L2-3: «sent» only of an
// offer that was), and nothing is written. A «refused» answer stays allowed once it is sent. The
// example: claimed Monday 20:00, the offer sent Tuesday 10:00, a later «موافق»
// changes nothing. Written before the rule, run red first.
describe('sessions.assessmentNotHeld.answer past the offer’s stage (006:T029 amended)', () => {
  beforeEach(() => {
    facts = { ...facts!, claim: claim() };
    now = new Date('2026-12-02T09:00:00.000Z');
  });

  it('refuses an agreement once the offer is sent: not_held_offer_sent, nothing written', async () => {
    facts = { ...facts!, state: 'offered' };
    await expect(refused(answerOf(TEACHER))).resolves.toEqual({
      code: 'CONFLICT',
      cause: 'not_held_offer_sent',
    });
    expect(offeredFor).toEqual([]);
    expect(events).toEqual([]);
  });

  it('refuses either answer once the offer’s 24 h passed with none sent: not_held_window_passed', async () => {
    offerCloses = now;
    for (const answer of ['agreed', 'refused'] as const) {
      lines = [];
      await expect(refused(answerOf(TEACHER, answer))).resolves.toEqual({
        code: 'CONFLICT',
        cause: 'not_held_window_passed',
      });
    }
    offerCloses = new Date(addSeconds(now, 1));
    await expect(answerOf(TEACHER)).resolves.toMatchObject({ answer: 'agreed' });
  });

  it('refuses an agreement once the programme closed: not_held_window_passed, never «sent»', async () => {
    facts = { ...facts!, state: 'closed' };
    await expect(refused(answerOf(TEACHER))).resolves.toEqual({
      code: 'CONFLICT',
      cause: 'not_held_window_passed',
    });
  });

  it('asks the offer’s window under the locks, before any write', async () => {
    await answerOf(TEACHER);
    const asked = trace.indexOf(`read offer window of ${ENROLLMENT}`);
    expect(asked).toBeGreaterThan(trace.indexOf(`lock programmes+enrollments ${ENROLLMENT}`));
    expect(asked).toBeGreaterThan(trace.indexOf('clock'));
    expect(asked).toBeLessThan(trace.indexOf(`cancel by agreement ${FIRST}`));
  });

  it('still takes a refusal once the offer is sent', async () => {
    facts = { ...facts!, state: 'offered' };
    await answerOf(TEACHER, 'refused');
    expect(written).toEqual([`answer ${ENROLLMENT} refused`]);
  });
});

// 006:T029 (B-FA lane k, second run; the owner's «أيوة الاتنين» on lane p's Q-p10 (a), 2026-12-01; the
// review session's specs): `sessions.get`'s `notHeldClaimOpen`, the claim's own rules read with no lock
// (`notHeldClaimOpenOf`, over the same `claimRefusalOf` the claim decides by). At each boundary the read
// and the procedure agree: the read is true exactly where the claim is admitted. The session ended
// Monday 16:00 UTC: open at Wednesday 15:59:59.999, closed from 16:00. Written before the read, run red
// first.
describe('notHeldClaimOpen agrees with the claim (006:T029, Q-p10 (a))', () => {
  const openNow = () =>
    notHeldClaimOpenOf(
      tx,
      { session: session!, facts, partiesActive: true },
      { store, at: now, claimHours: 48, offerWindowClosesAt: async () => offerCloses },
    );
  /** Whether the claim is admitted now: the procedure's own answer, its writes rolled back here. */
  const admitted = async () => {
    const outcome = await claimOf(STUDENT).then(
      () => true,
      (error: unknown) => {
        if (error instanceof DomainError) return false;
        throw error;
      },
    );
    written = [];
    published = [];
    lines = [];
    return outcome;
  };
  const agree = async () => {
    const read = await openNow();
    expect(read).toBe(await admitted());
    return read;
  };

  it('is true at 47:59:59.999 after the end, and false from 48:00', async () => {
    now = new Date('2026-12-02T15:59:59.999Z');
    expect(await agree()).toBe(true);
    now = new Date('2026-12-02T16:00:00.000Z');
    expect(await agree()).toBe(false);
  });

  it('is false while a claim waits, after a refused one and after an agreed one', async () => {
    for (const answered of [
      claim(),
      claim({ answer: 'refused', answeredAt: CLAIM_AT }),
      claim({ answer: 'agreed', answeredAt: CLAIM_AT }),
    ]) {
      facts = { ...facts!, claim: answered };
      expect(await agree()).toBe(false);
    }
  });

  it('is false from the offer’s window’s end (review 3, L2-3)', async () => {
    offerCloses = new Date(addSeconds(now, 1));
    expect(await agree()).toBe(true);
    offerCloses = now;
    expect(await agree()).toBe(false);
  });

  it('is false once the offer is sent', async () => {
    facts = { ...facts!, state: 'offered' };
    expect(await agree()).toBe(false);
  });

  it('is false while a dispute of the session is open', async () => {
    disputeOpen = true;
    expect(await agree()).toBe(false);
  });

  it('is false on a session that is no held one, or no assessment', async () => {
    session = { ...session!, status: 'teacher_no_show' };
    chain = [chainSession(FIRST, 'teacher_no_show')];
    expect(await openNow()).toBe(false);
    session = { ...session, id: OTHER, status: 'done' };
    chain = [chainSession(FIRST, 'done')];
    expect(await openNow()).toBe(false);
    facts = null;
    expect(await openNow()).toBe(false);
  });

  it('is false while either account is not active', async () => {
    expect(
      await notHeldClaimOpenOf(
        tx,
        { session: session!, facts, partiesActive: false },
        { store, at: now, claimHours: 48, offerWindowClosesAt: async () => offerCloses },
      ),
    ).toBe(false);
  });
});
