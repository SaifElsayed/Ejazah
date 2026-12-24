// T028 of specs/004-sessions/tasks.md (FR-424, FR-462 to FR-464; research R-311, "Offering", "The
// proposal" and "Frozen"; plan.md decisions 5 and 9, H1; the notes under T028, Q8, Q10) — one offer
// over a recorded store and enrollment side: what is owed and when (the dispute window by the
// database's clock, a disputed or Student-No-Show session none, a Cancelled-By-Agreement session at
// once, a cleared suspension's only when T036 says so), on a confirmed enrollment only and never to a
// suspended student; the row's `offered_at`, `choice_closes_at` and A and L fixed then; its status by
// the debt; the proposal on the enrollment's slot at its local start in its zone, the first week after
// its last session and its other proposals, at or after C + A + L, skipping a week the slot is taken,
// a week over a session, a reservation or an open hold of either party, resolved per date across a
// DST change; a frozen remedy offered again as a new offer; one `remedy_offered` row; and the offer
// row's locks. Over the real tables: `tests/db-integrity/remedy-offer.spec.ts`.
import { addWeeks } from '@ijazah/time';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { EnrollmentSide, EnrollmentTerms, HeldTime } from './enrollment-side.port.js';
import type { MakeupOccurrence, MakeupReading } from './makeup-options.js';
import type { ExistingRemedy, OfferedRow, OfferSession } from './remedy-offer.repository.js';
import type { ReservedTime } from './reservations.service.js';
import {
  createRemedyOffer,
  type Offered,
  offeredLine,
  type RemedyOfferStore,
} from './remedy-offer.service.js';
import { remedyViewOf } from './remedy-offer.view.js';
import type { SessionEventRecord } from './session-events.repository.js';
import type { SessionTime } from './sessions.repository.js';

const tx = {} as Transaction;
const CAIRO = 'Africa/Cairo';
const SESSION = '0199d0a0-0000-7000-8000-0000000000d1';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const STUDENT = '0199d0a0-0000-7000-8000-0000000000a1';
const TEACHER = '0199d0a0-0000-7000-8000-0000000000a2';
const SLOT = '0199d0a0-0000-7000-8000-0000000000b1';
const REMEDY = '0199d0a0-0000-7000-8000-0000000000c1';

const SETTINGS: Record<string, number> = {
  dispute_window_hours: 72,
  makeup_choice_window_days: 7,
  makeup_counter_answer_hours: 72,
  first_session_lead_hours: 24,
};

let trace: string[];
let session: OfferSession;
/** 003:T130 (rule d): the placement and the deadline default to a proposal's when a case omits them. */
let existing:
  | (Omit<ExistingRemedy, 'placement' | 'choiceClosesAt'> &
      Partial<Pick<ExistingRemedy, 'placement' | 'choiceClosesAt'>>)
  | null;
/** 003:T130: the teacher's make-up times as the offer reads them; none kept by default. */
let reading: MakeupReading;
let switched: { remedyId: string; row: OfferedRow }[];
let terms: EnrollmentTerms | null;
let suspended: boolean;
/** T071: the teacher suspended, read under the locks (N2). */
let teacherSuspended: boolean;
let standingReads: string[];
let lastReached: Date | null;
let takenDates: Set<string>;
/** 006:T039: `<slot id>/<local date>` taken for that weekly time only. */
let takenSlotDates: Set<string>;
/** Every week of the slot taken: the bug the search's bound guards against. */
let everyWeekTaken: boolean;
let warnings: { readonly fields: unknown; readonly message: string }[];
let ownSessions: SessionTime[];
let held: HeldTime[];
/** 006:T005 (N-12): the student's active programmes' weekly times, and what each read asked. */
let programmeTimes: HeldTime[];
let programmeAsked: unknown[];
let reserved: ReservedTime[];
let now: Date;
let inserted: { sessionId: string; row: OfferedRow }[];
let reoffered: { remedyId: string; row: OfferedRow; fromCase?: string }[];
let events: SessionEventRecord[];

const store: RemedyOfferStore = {
  // 006:T029 (rule d): session 1's chain, read only for a programme's awaited assessment.
  assessmentChainOf: async () => [],
  offerSessionOf: async () => session,
  remedyOfSession: async () =>
    existing === null
      ? null
      : { placement: 'proposal', choiceClosesAt: new Date('2026-12-06T08:00:00Z'), ...existing },
  lockAccounts: async (_tx, ids) => void trace.push(`lock users ${ids.join(',')}`),
  lockTeacherSlots: async (_tx, teacher) => void trace.push(`lock key teacher-slots ${teacher}`),
  lockSessions: async (_tx, ids) => void trace.push(`lock sessions ${ids.join(',')}`),
  lockRemedyOfSession: async (_tx, id) => void trace.push(`lock remedies of ${id}`),
  studentSuspended: async () => suspended,
  teacherSuspended: async (_tx, userId) => {
    standingReads.push(userId);
    return teacherSuspended;
  },
  // Thursday 09:00 Cairo.
  slotOf: async () => ({
    id: SLOT,
    dayOfWeek: 4,
    startTimeLocal: '09:00:00',
    durationMinutes: 60,
    timezone: CAIRO,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  }),
  lastReachedDateOf: async () => lastReached,
  sessionsBetween: async (_tx, _parties, window) =>
    ownSessions.filter(({ startsAt, endsAt }) => startsAt < window.to && window.from < endsAt),
  reservedTimesOf: async (_tx, _users, window) =>
    reserved.filter(({ startsAt, endsAt }) => startsAt < window.to && window.from < endsAt),
  insertRemedy: async (_tx, sessionId, row) => {
    trace.push('insert remedy');
    inserted.push({ sessionId, row });
    return REMEDY;
  },
  reofferFrozen: async (_tx, remedyId, row, fromCase) => {
    trace.push('re-offer remedy');
    reoffered.push({ remedyId, row, ...(fromCase === undefined ? {} : { fromCase }) });
    return true;
  },
  switchToProposal: async (_tx, remedyId, row) => {
    trace.push('switch remedy');
    switched.push({ remedyId, row });
    return true;
  },
  recordEvents: async (_tx, records) => {
    trace.push(`record ${records.map(({ kind }) => kind).join(',')}`);
    events.push(...records);
  },
};

const enrollments = {
  enrollmentFor: async () => terms,
  lockEnrollments: async (_tx: Transaction, ids: readonly string[]) =>
    void trace.push(`lock enrollments ${ids.join(',')}`),
  slotWeekTaken: async (_tx: Transaction, slot: string, date: string) =>
    everyWeekTaken || takenDates.has(date) || takenSlotDates.has(`${slot}/${date}`),
  heldTimesOf: async (
    _tx: Transaction,
    _users: readonly string[],
    window: { from: Date; to: Date },
  ) => held.filter(({ startsAt, endsAt }) => startsAt < window.to && window.from < endsAt),
  programmeTimesOf: async (
    _tx: Transaction,
    students: readonly string[],
    window: { from: Date; to: Date },
    except: string,
  ) => {
    programmeAsked.push([students, except]);
    return programmeTimes.filter(
      ({ startsAt, endsAt }) => startsAt < window.to && window.from < endsAt,
    );
  },
} as unknown as EnrollmentSide;

let handOffs: unknown[] = [];
let told: unknown[] = [];
let toldAfter: string | undefined;

function offerOf(change: Partial<RemedyOfferStore> = {}) {
  return createRemedyOffer({
    // 004:T091 (B2 (a)): the case a Teacher-No-Show with no free make-up time opens.
    cases: {
      handOff: async (_tx, input) => {
        trace.push('hand off');
        handOffs.push(input);
        return {
          ...input,
          sessionId: SESSION,
          enrollmentId: ENROLLMENT,
          caseId: '0199d0a0-0000-7000-8000-0000000000ca',
          caseOpened: true,
          kind: 'makeup',
        };
      },
    },
    enrollments,
    settings: { read: async (key, schema) => schema.parse(SETTINGS[key]) },
    clock: async () => now,
    store: { ...store, ...change },
    occurrences: {
      readingOf: async () => {
        trace.push('read make-up times');
        return reading;
      },
    },
    // T111: the writer, each record with the last step before it.
    notices: {
      record: async (_tx, notice) => {
        told.push(notice);
        toldAfter = trace.at(-1);
      },
    },
    log: {
      warn: (fields: unknown, message: string) => void warnings.push({ fields, message }),
    } as unknown as NonNullable<Parameters<typeof createRemedyOffer>[0]['log']>,
  });
}

beforeEach(() => {
  trace = [];
  handOffs = [];
  told = [];
  // The last of four Thursdays, 2026-11-26 09:00 Cairo, a Teacher-No-Show.
  session = {
    id: SESSION,
    enrollmentId: ENROLLMENT,
    studentUserId: STUDENT,
    teacherUserId: TEACHER,
    status: 'teacher_no_show',
    scheduledEndAt: new Date('2026-11-26T08:00:00Z'),
  };
  existing = null;
  terms = {
    id: ENROLLMENT,
    status: 'confirmed',
    slotId: SLOT,
    track: 'recitation',
    timezone: CAIRO,
    durationMinutes: 60,
    sessionCount: 4,
    studentUserId: STUDENT,
    teacherUserId: TEACHER,
  };
  suspended = false;
  teacherSuspended = false;
  standingReads = [];
  lastReached = new Date('2026-11-26T00:00:00Z');
  takenDates = new Set();
  takenSlotDates = new Set();
  everyWeekTaken = false;
  warnings = [];
  ownSessions = [];
  held = [];
  programmeTimes = [];
  programmeAsked = [];
  reserved = [];
  // The dispute window's close: the scheduled end plus 72 hours.
  now = new Date('2026-11-29T08:00:00Z');
  inserted = [];
  reoffered = [];
  events = [];
  reading = { kept: 0, minimum: 2, postponedAssessment: false, occurrences: [] };
  switched = [];
});

describe('remedy offer: what is owed and when (FR-462, G1, A2, C1, C3)', () => {
  // 003:T130 (SRS DEC-111, FR-MAKEUP-1 as amended, decision 6; rule d: the case was «offers nothing
  // inside the dispute window» before it): owed as soon as settled.
  it.each(['teacher_no_show', 'both_no_show'])(
    'offers a %s at once, inside its dispute window (003:T130)',
    async (status) => {
      session = { ...session, status };
      // The scheduled end 2026-11-26 08:00Z, a minute before.
      now = new Date('2026-11-26T08:01:00Z');
      expect(await offerOf().offerLocked(tx, SESSION)).toMatchObject({ remedyId: REMEDY });
      expect(inserted.map(({ row }) => row.offeredAt)).toEqual([now]);
    },
  );

  it.each(['disputed', 'student_no_show', 'done', 'scheduled', 'cancelled_by_admin'])(
    'offers nothing for a session %s',
    async (status) => {
      session = { ...session, status };
      expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
      expect(inserted).toEqual([]);
    },
  );

  it('offers a Cancelled-By-Agreement session at once, with no window to wait (decision 5)', async () => {
    session = { ...session, status: 'cancelled_by_agreement' };
    now = new Date('2026-11-26T08:00:00Z');
    expect(await offerOf().offerLocked(tx, SESSION)).toMatchObject({ status: 'proposed' });
  });

  // 003:T112 (SRS FR-POSTPONE-2, DEC-90; the note under T112): a postponed session is owed its
  // make-up at once, as a Cancelled-By-Agreement one, whoever postponed it.
  it('offers a postponed session at once, with no window to wait (003:T112)', async () => {
    session = { ...session, status: 'postponed' };
    now = new Date('2026-11-26T08:00:00Z');
    expect(await offerOf().offerLocked(tx, SESSION)).toMatchObject({ status: 'proposed' });
    expect(inserted.map(({ row }) => row.status)).toEqual(['proposed']);
  });

  // T111 of specs/003-booking (DEC-84, FR-ADMIN-5 as amended): a cleared suspension's session is
  // owed a make-up only, `proposed` on recitation too.
  it('offers a cancelled_by_admin session only for T036’s cleared suspension, proposed on recitation (T111)', async () => {
    session = { ...session, status: 'cancelled_by_admin' };
    expect(await offerOf().offerLocked(tx, SESSION, { clearedSuspension: true })).toMatchObject({
      status: 'proposed',
    });
    expect(inserted.map(({ row }) => row.status)).toEqual(['proposed']);
  });

  it('offers nothing on an enrollment no longer confirmed, nor to a suspended student', async () => {
    terms = terms === null ? null : { ...terms, status: 'completed' };
    expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
    terms = terms === null ? null : { ...terms, status: 'confirmed' };
    suspended = true;
    expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
    expect(inserted).toEqual([]);
  });

  // T071 (N2): a paused enrollment’s frozen remedy, or any session of it, waits for the teacher’s
  // reinstatement; the sweep tries it again each run.
  it('offers nothing while the teacher is suspended, reading the teacher’s standing, a frozen remedy included (T071, N2)', async () => {
    teacherSuspended = true;
    expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
    existing = { id: REMEDY, status: 'frozen', kind: 'makeup', caseId: null };
    expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
    expect(standingReads).toEqual([TEACHER, TEACHER]);
    expect(inserted).toEqual([]);
    expect(reoffered).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('offers nothing to a session that already has an open or settled remedy', async () => {
    existing = { id: REMEDY, status: 'proposed', kind: 'makeup', caseId: null };
    expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
    expect([inserted, reoffered]).toEqual([[], []]);
  });
});

describe('remedy offer: the row (I3, A1, Q8)', () => {
  // T111 of specs/003-booking (DEC-84; ADR 0025 D5): the default session is a Teacher-No-Show on a
  // recitation enrollment, offered `proposed`: a make-up only, never a refund's choice.
  it('writes offered_at at the clock, the choice window from it, A and L as read, one remedy_offered row', async () => {
    const offered = await offerOf().offerLocked(tx, SESSION);
    expect(inserted).toEqual([
      {
        sessionId: SESSION,
        row: {
          status: 'proposed',
          proposedDate: new Date('2026-12-17T00:00:00Z'),
          offeredAt: now,
          choiceClosesAt: new Date('2026-12-06T08:00:00Z'),
          snapshotAnswerWindowHours: 72,
          snapshotFirstSessionLeadHours: 24,
          // 003:T130 (rule d): the teacher keeps no make-up time in this file's default.
          placement: 'proposal',
          fallbackReason: 'too_few_times',
        },
      },
    ]);
    expect(events).toEqual([
      { enrollmentId: ENROLLMENT, sessionId: SESSION, kind: 'remedy_offered', occurredAt: now },
    ]);
    expect(offered).toEqual({
      remedyId: REMEDY,
      sessionId: SESSION,
      enrollmentId: ENROLLMENT,
      teacherUserId: TEACHER,
      status: 'proposed',
      proposedDate: '2026-12-17',
      reoffered: false,
      placement: 'proposal',
      fallbackReason: 'too_few_times',
    });
  });

  it('is proposed after a Teacher-No-Show on recitation, a make-up only (T111, DEC-84)', async () => {
    expect([terms?.track, session.status]).toEqual(['recitation', 'teacher_no_show']);
    expect((await offerOf().offerLocked(tx, SESSION))?.status).toBe('proposed');
    expect(inserted.map(({ row }) => row.status)).toEqual(['proposed']);
  });

  it('is proposed after a Both-No-Show, and on the ijazah track after a Teacher-No-Show', async () => {
    session = { ...session, status: 'both_no_show' };
    expect((await offerOf().offerLocked(tx, SESSION))?.status).toBe('proposed');
    session = { ...session, status: 'teacher_no_show' };
    terms = terms === null ? null : { ...terms, track: 'ijazah_track' };
    expect((await offerOf().offerLocked(tx, SESSION))?.status).toBe('proposed');
  });

  it('offers a frozen remedy again as a new offer: a new offered_at, a full choice window, a new proposal', async () => {
    existing = { id: REMEDY, status: 'frozen', kind: 'makeup', caseId: null };
    now = new Date('2027-01-05T10:00:00Z');
    const offered = await offerOf().offerLocked(tx, SESSION);
    expect(offered).toMatchObject({ reoffered: true, proposedDate: '2027-01-21' });
    expect(reoffered).toEqual([
      expect.objectContaining({
        remedyId: REMEDY,
        row: expect.objectContaining({
          offeredAt: now,
          choiceClosesAt: new Date('2027-01-12T10:00:00Z'),
        }),
      }),
    ]);
    expect(inserted).toEqual([]);
  });
});

describe('remedy offer: the proposal (H1, F5, R-TIME-2)', () => {
  it('moves past C + A + L when the unconsumed session was among the last: Dec 3 and Dec 10 start before it', async () => {
    // C = 12-06 08:00Z; C + A + L = 12-10 08:00Z; Thursday 12-10 09:00 Cairo is 07:00Z.
    expect((await offerOf().offerLocked(tx, SESSION))?.proposedDate).toBe('2026-12-17');
  });

  it('is the first week after the last session when the bound is earlier, a make-up or a proposal included', async () => {
    now = new Date('2026-11-08T08:00:00Z');
    session = { ...session, scheduledEndAt: new Date('2026-11-05T08:00:00Z') };
    expect((await offerOf().offerLocked(tx, SESSION))?.proposedDate).toBe('2026-12-03');
    lastReached = new Date('2026-12-03T00:00:00Z');
    expect((await offerOf().offerLocked(tx, SESSION))?.proposedDate).toBe('2026-12-10');
  });

  it('skips a week the slot is taken, one over a session, one over a reservation or a hold of either party', async () => {
    // Four weeks, the snapshot's count: only the week the slot is taken counts toward the bound
    // (PR #132's review, round 1, Minor 2; the owner's amendment of 2026-11-11 under T028).
    takenDates = new Set(['2026-12-17']);
    ownSessions = [
      { startsAt: new Date('2026-12-24T07:30:00Z'), endsAt: new Date('2026-12-24T08:30:00Z') },
    ];
    reserved = [
      {
        remedyId: 'another',
        sessionId: 'another',
        startsAt: new Date('2026-12-31T07:00:00Z'),
        endsAt: new Date('2026-12-31T08:00:00Z'),
      },
    ];
    held = [
      { startsAt: new Date('2027-01-07T06:30:00Z'), endsAt: new Date('2027-01-07T07:30:00Z') },
    ];
    expect((await offerOf().offerLocked(tx, SESSION))?.proposedDate).toBe('2027-01-14');
  });

  // The decision under T028 (the owner's, 2026-11-10): a guard against bugs only, the slot being kept
  // until the package is completed. Four weeks from H1 (the snapshot's count), then nothing now.
  it('stops after the snapshot’s count of weeks from H1 and offers nothing now, with one warn line', async () => {
    everyWeekTaken = true;
    expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
    expect([inserted, reoffered, events]).toEqual([[], [], []]);
    expect(warnings).toEqual([
      {
        fields: { sessionId: SESSION, enrollmentId: ENROLLMENT, reason: 'no_free_week' },
        message: expect.any(String),
      },
    ]);
    everyWeekTaken = false;
    takenDates = new Set(['2026-12-17', '2026-12-24', '2026-12-31']);
    expect((await offerOf().offerLocked(tx, SESSION))?.proposedDate).toBe('2027-01-07');
  }, 3_000);

  // PR #132's review, round 1, Minor 2 (the owner's amendment of 2026-11-11 under T028): the student
  // on another teacher's package at the same weekly time. Weeks its sessions block are stepped over
  // without counting toward the bound: they are finite, a slot taken on every date is not.
  it('steps over the weeks other sessions block without counting them, past the snapshot’s count, and writes no warn line', async () => {
    ownSessions = [
      { startsAt: new Date('2026-12-17T07:00:00Z'), endsAt: new Date('2026-12-17T08:00:00Z') },
      { startsAt: new Date('2026-12-24T07:00:00Z'), endsAt: new Date('2026-12-24T08:00:00Z') },
      { startsAt: new Date('2026-12-31T07:00:00Z'), endsAt: new Date('2026-12-31T08:00:00Z') },
      { startsAt: new Date('2027-01-07T07:00:00Z'), endsAt: new Date('2027-01-07T08:00:00Z') },
      { startsAt: new Date('2027-01-14T07:00:00Z'), endsAt: new Date('2027-01-14T08:00:00Z') },
    ];
    expect((await offerOf().offerLocked(tx, SESSION))?.proposedDate).toBe('2027-01-21');
    expect(warnings).toEqual([]);
  });

  it('takes a week a hold only touches, end to start', async () => {
    held = [
      { startsAt: new Date('2026-12-17T08:00:00Z'), endsAt: new Date('2026-12-17T09:00:00Z') },
    ];
    expect((await offerOf().offerLocked(tx, SESSION))?.proposedDate).toBe('2026-12-17');
  });

  it("resolves each week on its own date across Cairo's April change: 09:00 is 07:00Z before it and 06:00Z after", async () => {
    // Summer time from Friday 2027-04-30. Bound: 04-22 + 7 days + 96 hours = 05-03 → Thursday 05-06.
    now = new Date('2027-04-22T06:00:00Z');
    session = { ...session, scheduledEndAt: new Date('2027-04-15T08:00:00Z') };
    lastReached = new Date('2027-04-15T00:00:00Z');
    held = [
      { startsAt: new Date('2027-05-06T06:00:00Z'), endsAt: new Date('2027-05-06T07:00:00Z') },
    ];
    // The week over the hold at 06:00Z is skipped: the occurrence was resolved at summer time.
    expect((await offerOf().offerLocked(tx, SESSION))?.proposedDate).toBe('2027-05-13');
  });
});

describe('remedy offer: the student’s own programme’s weekly time (006:T005; N-12, U-1)', () => {
  it('skips a week over the weekly time of another active programme of the student', async () => {
    // C + A + L lands on 12-17 (the first test above); the programme's Thursday 09:00 there.
    programmeTimes = [
      { startsAt: new Date('2026-12-17T07:30:00Z'), endsAt: new Date('2026-12-17T08:30:00Z') },
    ];
    expect((await offerOf().offerLocked(tx, SESSION))?.proposedDate).toBe('2026-12-24');
  });

  // PR #156 r1 Major 2: a programme's weekly time recurs on every week, as a taken slot does, so
  // its weeks count toward the bound (PROBE-P3).
  it('counts a week over a programme time toward the bound: over every week, it ends with none', async () => {
    programmeTimes = Array.from({ length: 600 }, (_, week) => ({
      startsAt: new Date(addWeeks(new Date('2026-12-17T07:30:00Z'), week)),
      endsAt: new Date(addWeeks(new Date('2026-12-17T08:30:00Z'), week)),
    }));
    expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
    expect(programmeAsked.length).toBeLessThanOrEqual(4);
  }, 3_000);

  it('counts programme weeks and taken weeks together: two of each reach the bound of four', async () => {
    programmeTimes = [
      { startsAt: new Date('2026-12-17T07:30:00Z'), endsAt: new Date('2026-12-17T08:30:00Z') },
      { startsAt: new Date('2026-12-31T07:30:00Z'), endsAt: new Date('2026-12-31T08:30:00Z') },
    ];
    takenDates = new Set(['2026-12-24', '2027-01-07']);
    expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
  });

  it('asks for the student’s programmes alone, this enrollment’s own left out', async () => {
    await offerOf().offerLocked(tx, SESSION);
    expect(programmeAsked).toContainEqual([[STUDENT], ENROLLMENT]);
    expect(
      programmeAsked.every(
        (asked) => JSON.stringify(asked) === JSON.stringify([[STUDENT], ENROLLMENT]),
      ),
    ).toBe(true);
  });
});

describe('remedy offer: the locks (kernel.md, the offer row)', () => {
  it('offer takes users (both, one call), the teacher’s slots’ key, the enrollment, the session, then its remedies, and decides after', async () => {
    await offerOf().offer(tx, SESSION);
    expect(trace).toEqual([
      `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
      `lock key teacher-slots ${TEACHER}`,
      `lock enrollments ${ENROLLMENT}`,
      `lock sessions ${SESSION}`,
      `lock remedies of ${SESSION}`,
      // 003:T130 (rule d): the make-up times read under the locks, before the write.
      'read make-up times',
      'insert remedy',
      'record remedy_offered',
    ]);
  });

  it('takes no lock for a session of an enrollment no longer confirmed', async () => {
    terms = terms === null ? null : { ...terms, status: 'cancelled' };
    expect(await offerOf().offer(tx, SESSION)).toBeNull();
    expect(trace).toEqual([]);
  });
});

describe('remedy offer: a settings change after the offer moves no bound of it (I1, D1)', () => {
  it('keeps the offer’s A and L and choice window on the row, and the counter’s answer window reads the row', async () => {
    await offerOf().offerLocked(tx, SESSION);
    const [first] = inserted;
    SETTINGS['makeup_counter_answer_hours'] = 48;
    SETTINGS['first_session_lead_hours'] = 12;
    SETTINGS['makeup_choice_window_days'] = 3;
    try {
      expect(first?.row).toMatchObject({
        choiceClosesAt: new Date('2026-12-06T08:00:00Z'),
        snapshotAnswerWindowHours: 72,
        snapshotFirstSessionLeadHours: 24,
      });
      const view = remedyViewOf(
        {
          id: REMEDY,
          status: 'counter_proposed',
          kind: 'makeup',
          offeredAt: now,
          choiceClosesAt: first?.row.choiceClosesAt ?? now,
          proposedDate: first?.row.proposedDate ?? null,
          counterDate: new Date('2026-12-20T00:00:00Z'),
          counterStartTimeLocal: new Date('1970-01-01T18:00:00Z'),
          counterTimezone: CAIRO,
          counterProposedAt: new Date('2026-11-30T10:00:00Z'),
          snapshotAnswerWindowHours: first?.row.snapshotAnswerWindowHours ?? 0,
          makeupSessionId: null,
          placement: 'proposal',
          fallbackReason: null,
        },
        { startTimeLocal: '09:00:00', timezone: CAIRO },
      );
      expect(view?.counter?.answerClosesAt).toBe('2026-12-03T10:00:00.000Z');
    } finally {
      SETTINGS['makeup_counter_answer_hours'] = 72;
      SETTINGS['first_session_lead_hours'] = 24;
      SETTINGS['makeup_choice_window_days'] = 7;
    }
  });
});

// T061 of specs/004-sessions (FR-455; research R-322, «The restore»; R-320's two rows of 2026-11-05;
// B40's conflict check, F8): a remedy the closing's case held (`refund_case`, kind `makeup`) offered
// again by a restore as a frozen remedy is at reinstatement: a new offer with a full choice window, A
// and L read again, a new proposal after the latest of the enrollment's sessions (the recreated ones),
// `case_id` and `decided_at` cleared by the re-offer, one `remedy_offered` row with no case. Any other
// remedy, or one of another case, is offered nothing.
describe('remedy offer: a remedy a restore offers again (T061)', () => {
  const CLOSING = '0199d0a0-0000-7000-8000-0000000000c9';

  it('offers the closing case’s refund_case make-up again: a new offer, a full window, a proposal after the recreated sessions, the case cleared', async () => {
    existing = { id: REMEDY, status: 'refund_case', kind: 'makeup', caseId: CLOSING };
    now = new Date('2027-01-05T10:00:00Z');
    // The last recreated session: Thursday 2027-02-04.
    lastReached = new Date('2027-02-04T00:00:00Z');
    const offered = await offerOf().offerLocked(tx, SESSION, { restoredCase: CLOSING });
    expect(offered).toEqual({
      remedyId: REMEDY,
      sessionId: SESSION,
      enrollmentId: ENROLLMENT,
      teacherUserId: TEACHER,
      status: 'proposed',
      proposedDate: '2027-02-11',
      reoffered: true,
      placement: 'proposal',
      fallbackReason: 'too_few_times',
    });
    expect(reoffered).toEqual([
      {
        remedyId: REMEDY,
        fromCase: CLOSING,
        row: {
          status: 'proposed',
          proposedDate: new Date('2027-02-11T00:00:00Z'),
          offeredAt: now,
          choiceClosesAt: new Date('2027-01-12T10:00:00Z'),
          snapshotAnswerWindowHours: 72,
          snapshotFirstSessionLeadHours: 24,
          placement: 'proposal',
          fallbackReason: 'too_few_times',
        },
      },
    ]);
    expect(inserted).toEqual([]);
    expect(events).toEqual([
      { enrollmentId: ENROLLMENT, sessionId: SESSION, kind: 'remedy_offered', occurredAt: now },
    ]);
  });

  // T111 of specs/003-booking (DEC-84): a restored remedy is a make-up only, `proposed` on recitation
  // for a Teacher-No-Show and a cleared suspension's session alike.
  it('is proposed after a Both-No-Show, a Teacher-No-Show and a cleared suspension’s session on recitation (T111)', async () => {
    existing = { id: REMEDY, status: 'refund_case', kind: 'makeup', caseId: CLOSING };
    session = { ...session, status: 'both_no_show' };
    expect(await offerOf().offerLocked(tx, SESSION, { restoredCase: CLOSING })).toMatchObject({
      status: 'proposed',
    });
    session = { ...session, status: 'teacher_no_show' };
    expect(await offerOf().offerLocked(tx, SESSION, { restoredCase: CLOSING })).toMatchObject({
      status: 'proposed',
    });
    session = { ...session, status: 'cancelled_by_admin' };
    expect(await offerOf().offerLocked(tx, SESSION, { restoredCase: CLOSING })).toMatchObject({
      status: 'proposed',
    });
    expect(reoffered.map(({ row }) => row.status)).toEqual(['proposed', 'proposed', 'proposed']);
  });

  it.each([
    ['of another case', { id: REMEDY, status: 'refund_case', kind: 'makeup', caseId: REMEDY }],
    ['of kind refund', { id: REMEDY, status: 'refund_case', kind: 'refund', caseId: CLOSING }],
    ['booked', { id: REMEDY, status: 'booked', kind: 'makeup', caseId: null }],
    ['none', null],
  ] as const)('offers nothing for a remedy %s, writing nothing', async (_name, remedy) => {
    existing = remedy === null ? null : { ...remedy };
    expect(await offerOf().offerLocked(tx, SESSION, { restoredCase: CLOSING })).toBeNull();
    expect([inserted, reoffered, events]).toEqual([[], [], []]);
  });

  it('offers a refund_case remedy nothing without a restore', async () => {
    existing = { id: REMEDY, status: 'refund_case', kind: 'makeup', caseId: CLOSING };
    expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
    expect([inserted, reoffered]).toEqual([[], []]);
  });
});

// T111 of specs/003-booking (DEC-84; ADR 0025 D5): no remedy is shown with a refund's choice, an
// `awaiting_choice` row offered before the change included; its make-up stays open to it.
describe('remedy view: no refund is offered (T111)', () => {
  it.each(['awaiting_choice', 'proposed'] as const)(
    'answers canChooseRefund false for a %s remedy',
    (status) => {
      const view = remedyViewOf(
        {
          id: REMEDY,
          status,
          kind: 'makeup',
          offeredAt: now,
          choiceClosesAt: new Date('2026-12-06T08:00:00Z'),
          proposedDate: new Date('2026-12-17T00:00:00Z'),
          counterDate: null,
          counterStartTimeLocal: null,
          counterTimezone: null,
          counterProposedAt: null,
          snapshotAnswerWindowHours: 72,
          makeupSessionId: null,
          placement: 'proposal',
          fallbackReason: null,
        },
        { startTimeLocal: '09:00:00', timezone: CAIRO },
      );
      expect(view).toMatchObject({ status, canChooseRefund: false });
    },
  );
});

// 003:T130 of specs/003-booking (SRS DEC-111, FR-MAKEUP-3 as amended; B-MK's conflict check §2.3;
// the owner's Q-5 and Q-9 (a) of 2026-11-29): where the remedy is placed. The teacher's reading
// decides: at least the minimum kept and one free occurrence places it on the make-up times, booked
// at once later; else today's proposal, with its fallback's reason and one warn line.
describe('remedy offer: the placement on the make-up times (003:T130)', () => {
  const TIME = '0199d0a0-0000-7000-8000-0000000000f1';
  const occurrence = (state: MakeupOccurrence['state']): MakeupOccurrence => ({
    makeupTimeId: TIME,
    localDate: '2026-11-25',
    startTimeLocal: '20:00:00',
    timezone: CAIRO,
    startsAt: new Date('2026-11-25T18:00:00Z'),
    endsAt: new Date('2026-11-25T19:00:00Z'),
    durationMinutes: 60,
    state,
  });

  it('places it on the make-up times with the minimum and one free occurrence: no proposal date', async () => {
    reading = {
      kept: 2,
      minimum: 2,
      postponedAssessment: false,
      occurrences: [occurrence('taken'), occurrence('free')],
    };
    const offered = await offerOf().offerLocked(tx, SESSION);
    expect(inserted).toEqual([
      {
        sessionId: SESSION,
        row: {
          status: 'proposed',
          proposedDate: null,
          offeredAt: now,
          // The student's deadline (Q-4 (a)): the offer + 7 days.
          choiceClosesAt: new Date('2026-12-06T08:00:00Z'),
          snapshotAnswerWindowHours: 72,
          snapshotFirstSessionLeadHours: 24,
          placement: 'makeup_times',
          fallbackReason: null,
        },
      },
    ]);
    expect(offered).toMatchObject({
      placement: 'makeup_times',
      fallbackReason: null,
      proposedDate: null,
    });
  });

  it.each([
    ['too_few_times', { kept: 1, minimum: 2, free: true }],
    ['no_free_occurrence', { kept: 3, minimum: 2, free: false }],
  ] as const)('falls back to the proposal, %s', async (reason, { kept, minimum, free }) => {
    reading = {
      kept,
      minimum,
      postponedAssessment: false,
      occurrences: [occurrence(free ? 'free' : 'busy')],
    };
    const offered = await offerOf().offerLocked(tx, SESSION);
    expect(
      inserted.map(({ row }) => [row.placement, row.fallbackReason, row.proposedDate]),
    ).toEqual([['proposal', reason, new Date('2026-12-17T00:00:00Z')]]);
    expect(offered).toMatchObject({ placement: 'proposal', fallbackReason: reason });
  });

  it('writes the fallback’s one warn line beside the info line, ids and the reason only', () => {
    const lines: { level: string; fields: unknown }[] = [];
    const log = {
      info: (fields: unknown) => void lines.push({ level: 'info', fields }),
      warn: (fields: unknown) => void lines.push({ level: 'warn', fields }),
    };
    const offered: Offered = {
      remedyId: REMEDY,
      sessionId: SESSION,
      enrollmentId: ENROLLMENT,
      teacherUserId: TEACHER,
      status: 'proposed',
      proposedDate: '2026-12-17',
      reoffered: false,
      placement: 'proposal',
      fallbackReason: 'no_free_occurrence',
    };
    offeredLine(log as never, offered);
    offeredLine(log as never, { ...offered, placement: 'makeup_times', fallbackReason: null });
    const info = {
      level: 'info',
      fields: { remedyId: REMEDY, sessionId: SESSION, enrollmentId: ENROLLMENT, action: 'offered' },
    };
    expect(lines).toEqual([
      info,
      {
        level: 'warn',
        fields: {
          remedyId: REMEDY,
          sessionId: SESSION,
          enrollmentId: ENROLLMENT,
          teacherUserId: TEACHER,
          reason: 'no_free_occurrence',
        },
      },
      info,
    ]);
  });

  it('reads the make-up times under the offer’s locks, after the session and its remedy', async () => {
    await offerOf().offer(tx, SESSION);
    expect(trace.indexOf('read make-up times')).toBeGreaterThan(
      trace.indexOf(`lock remedies of ${SESSION}`),
    );
    expect(trace.at(-2)).toBe('insert remedy');
  });

  // Q-5 (a): every remedy is placed so, the cleared suspension's and the postponement's included.
  it.each([
    ['postponed', {}],
    ['cancelled_by_agreement', {}],
    ['cancelled_by_admin', { clearedSuspension: true }],
  ] as const)('places a %s session’s remedy on the make-up times too', async (status, options) => {
    session = { ...session, status };
    reading = {
      kept: 2,
      minimum: 2,
      postponedAssessment: false,
      occurrences: [occurrence('free')],
    };
    await offerOf().offerLocked(tx, SESSION, options);
    expect(inserted.map(({ row }) => row.placement)).toEqual(['makeup_times']);
  });

  // 003:T131 (Q-8a): a `held` remedy, its make-up withdrawn by the teacher's dispute, is offered
  // again once the ruling leaves its session owing, with a fresh horizon.
  it('offers a held remedy again as a new offer once the session owes', async () => {
    existing = { id: REMEDY, status: 'held', kind: 'makeup', caseId: null };
    reading = {
      kept: 2,
      minimum: 2,
      postponedAssessment: false,
      occurrences: [occurrence('free')],
    };
    const offered = await offerOf().offerLocked(tx, SESSION);
    expect(offered).toMatchObject({ reoffered: true, placement: 'makeup_times' });
    expect(reoffered.map(({ remedyId, row }) => [remedyId, row.offeredAt])).toEqual([
      [REMEDY, now],
    ]);
  });

  it('offers a held remedy nothing while its session is disputed', async () => {
    existing = { id: REMEDY, status: 'held', kind: 'makeup', caseId: null };
    session = { ...session, status: 'disputed' };
    expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
    expect(reoffered).toEqual([]);
  });
});

// 003:T130 (FR-MAKEUP-3 as amended, «every occurrence becomes busy before a pick»; the sweep's
// check): a remedy on the make-up times with no free occurrence left is switched to the proposal.
describe('remedy offer: the sweep’s check of a make-up times remedy (003:T130)', () => {
  const TIME = '0199d0a0-0000-7000-8000-0000000000f1';
  const busy: MakeupOccurrence = {
    makeupTimeId: TIME,
    localDate: '2026-12-02',
    startTimeLocal: '20:00:00',
    timezone: CAIRO,
    startsAt: new Date('2026-12-02T18:00:00Z'),
    endsAt: new Date('2026-12-02T19:00:00Z'),
    durationMinutes: 60,
    state: 'busy',
    withOtherTeacher: true,
  };

  beforeEach(() => {
    existing = {
      id: REMEDY,
      status: 'proposed',
      kind: 'makeup',
      caseId: null,
      placement: 'makeup_times',
      choiceClosesAt: new Date('2026-12-06T08:00:00Z'),
    };
  });

  it('switches it to the proposal with a fresh choice window when none is free, under the offer’s locks', async () => {
    reading = { kept: 2, minimum: 2, postponedAssessment: false, occurrences: [busy] };
    const done = await offerOf().recheck(tx, SESSION);
    expect(done).toMatchObject({
      outcome: 'switched',
      offered: { remedyId: REMEDY, placement: 'proposal', fallbackReason: 'no_free_occurrence' },
    });
    expect(switched).toEqual([
      {
        remedyId: REMEDY,
        row: expect.objectContaining({
          proposedDate: new Date('2026-12-17T00:00:00Z'),
          choiceClosesAt: new Date('2026-12-06T08:00:00Z'),
          placement: 'proposal',
          fallbackReason: 'no_free_occurrence',
        }),
      },
    ]);
    expect(trace.slice(0, 5)).toEqual([
      `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
      `lock key teacher-slots ${TEACHER}`,
      `lock enrollments ${ENROLLMENT}`,
      `lock sessions ${SESSION}`,
      `lock remedies of ${SESSION}`,
    ]);
  });

  it('keeps it while one occurrence is free, and writes nothing', async () => {
    reading = {
      kept: 2,
      minimum: 2,
      postponedAssessment: false,
      occurrences: [busy, { ...busy, state: 'free' }],
    };
    expect(await offerOf().recheck(tx, SESSION)).toEqual({ outcome: 'kept' });
    expect(switched).toEqual([]);
  });

  it('keeps it past its deadline, which the choice window’s end books', async () => {
    reading = { kept: 2, minimum: 2, postponedAssessment: false, occurrences: [busy] };
    now = new Date('2026-12-06T08:00:00Z');
    expect(await offerOf().recheck(tx, SESSION)).toEqual({ outcome: 'kept' });
    expect(switched).toEqual([]);
  });

  it('leaves a proposal remedy, or one no longer proposed, as it is', async () => {
    reading = { kept: 2, minimum: 2, postponedAssessment: false, occurrences: [busy] };
    existing = {
      id: REMEDY,
      status: 'proposed',
      kind: 'makeup',
      caseId: null,
      placement: 'proposal',
    };
    expect(await offerOf().recheck(tx, SESSION)).toEqual({ outcome: 'not_open' });
    existing = {
      id: REMEDY,
      status: 'booked',
      kind: 'makeup',
      caseId: null,
      placement: 'makeup_times',
    };
    expect(await offerOf().recheck(tx, SESSION)).toEqual({ outcome: 'not_open' });
    expect(switched).toEqual([]);
  });
});

// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; the owner's Q-11 (a) and lane s's Q-s7 (a) of
// 2026-12-01): a programme's assessment both absent a second time along session 1's chain follows the
// student-absent rule, so no make-up is owed for it; the first time is owed one, and a both-absent
// session of an enrollment that is no programme awaiting its offer is owed as before. Written before
// the rule, run red first.
describe('remedy offer: the assessment both absent a second time (006:T029, Q-11 (a))', () => {
  const FIRST = '0199d0a0-0000-7000-8000-0000000000c1';
  const awaiting = () => {
    terms =
      terms === null
        ? null
        : {
            ...terms,
            programme: {
              state: 'awaiting_offer',
              monthCount: null,
              monthsPaid: 0,
              paymentPlan: null,
            },
          };
  };
  const chainWith = (first: string) => [
    {
      id: FIRST,
      sequenceNumber: 1,
      status: first,
      endsAt: new Date('2026-11-23T08:00:00Z'),
      makeupForSessionId: null,
      remedyStatus: 'booked',
    },
    {
      id: SESSION,
      sequenceNumber: 2,
      status: 'both_no_show',
      endsAt: new Date('2026-11-26T08:00:00Z'),
      makeupForSessionId: FIRST,
      remedyStatus: null,
    },
  ];

  it('offers nothing for the make-up both absent after session 1 both absent', async () => {
    awaiting();
    session = { ...session, status: 'both_no_show' };
    now = new Date('2026-11-26T08:01:00Z');
    const offers = offerOf({ assessmentChainOf: async () => chainWith('both_no_show') as never });
    expect(await offers.offerLocked(tx, SESSION)).toBeNull();
    expect(inserted).toEqual([]);
  });

  it('still offers the make-up when session 1 was the teacher’s absence, or with no programme', async () => {
    awaiting();
    session = { ...session, status: 'both_no_show' };
    now = new Date('2026-11-26T08:01:00Z');
    const once = offerOf({ assessmentChainOf: async () => chainWith('teacher_no_show') as never });
    expect(await once.offerLocked(tx, SESSION)).toMatchObject({ remedyId: REMEDY });
  });
});

// PR #165 r1, Saif's Major 2 (the owner's Q-s3 (b): «مواعيد التعويض بس»; SRS DEC-118's note, FR-755's
// note): a postponed assessment (the reading's `postponedAssessment`, decided in `makeup-options.ts`)
// gets its new time from the teacher's make-up times only, within the 7 days. Where an ordinary
// remedy falls back to the enrollment's weekly time, its offer writes nothing and logs nothing (the
// next run of `advance-remedies` tries again), and the sweep's check keeps it; an ordinary remedy in
// the same state still gets its proposal (the guards). Written before the rule, run red first on the
// cut's code.
describe('remedy offer: a postponed assessment never falls back to the weekly time (PR #165 r1 Major 2)', () => {
  const TIME = '0199d0a0-0000-7000-8000-0000000000f1';
  const occurrence = (state: MakeupOccurrence['state']): MakeupOccurrence => ({
    makeupTimeId: TIME,
    localDate: '2026-12-02',
    startTimeLocal: '20:00:00',
    timezone: CAIRO,
    startsAt: new Date('2026-12-02T18:00:00Z'),
    endsAt: new Date('2026-12-02T19:00:00Z'),
    durationMinutes: 60,
    state,
  });
  /** The ordinary remedy's two fallbacks (the guards). */
  const STATES = [
    ['too few times kept (one, free)', { kept: 1, state: 'free' }],
    ['kept times but none free', { kept: 3, state: 'busy' }],
  ] as const;
  /** A postponed assessment's states with nothing to offer (Q2 answered: no minimum for it). */
  const NOTHING_FREE = [
    ['one kept time, none free', { kept: 1, state: 'busy' }],
    ['kept times but none free', { kept: 3, state: 'busy' }],
  ] as const;

  beforeEach(() => {
    session = { ...session, status: 'postponed' };
  });

  it.each(NOTHING_FREE)(
    'offers nothing for %s: no remedy, no event, no warn',
    async (_case, { kept, state }) => {
      reading = { kept, minimum: 2, postponedAssessment: true, occurrences: [occurrence(state)] };
      expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
      expect(inserted).toEqual([]);
      expect(events).toEqual([]);
      expect(warnings).toEqual([]);
    },
  );

  it.each(NOTHING_FREE)(
    'writes no warn line for %s even when no week of the weekly time is free',
    async (_case, { kept, state }) => {
      everyWeekTaken = true;
      reading = { kept, minimum: 2, postponedAssessment: true, occurrences: [occurrence(state)] };
      expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
      expect(warnings).toEqual([]);
    },
  );

  // Q2, answered (the owner's «س١ أ», 2026-12-02): no minimum for a postponed assessment.
  it('places it on the make-up times with one kept time, free, under the minimum', async () => {
    reading = { kept: 1, minimum: 2, postponedAssessment: true, occurrences: [occurrence('free')] };
    expect(await offerOf().offerLocked(tx, SESSION)).toMatchObject({
      placement: 'makeup_times',
      proposedDate: null,
    });
    expect(inserted.map(({ row }) => [row.placement, row.fallbackReason])).toEqual([
      ['makeup_times', null],
    ]);
  });

  it('still places it on the make-up times once one is free with the minimum kept', async () => {
    reading = {
      kept: 2,
      minimum: 2,
      postponedAssessment: true,
      occurrences: [occurrence('busy'), occurrence('free')],
    };
    const offered = await offerOf().offerLocked(tx, SESSION);
    expect(offered).toMatchObject({ placement: 'makeup_times', proposedDate: null });
    expect(inserted.map(({ row }) => row.placement)).toEqual(['makeup_times']);
  });

  it.each(STATES)(
    'guard: an ordinary postponed remedy with %s still gets its proposal',
    async (_case, { kept, state }) => {
      reading = { kept, minimum: 2, postponedAssessment: false, occurrences: [occurrence(state)] };
      expect(await offerOf().offerLocked(tx, SESSION)).toMatchObject({ placement: 'proposal' });
      expect(inserted.map(({ row }) => row.proposedDate)).toEqual([
        new Date('2026-12-17T00:00:00Z'),
      ]);
    },
  );

  describe('the sweep’s check', () => {
    beforeEach(() => {
      existing = {
        id: REMEDY,
        status: 'proposed',
        kind: 'makeup',
        caseId: null,
        placement: 'makeup_times',
        choiceClosesAt: new Date('2026-12-06T08:00:00Z'),
      };
    });

    it('keeps a postponed assessment’s make-up times remedy with nothing free, and writes nothing', async () => {
      reading = {
        kept: 2,
        minimum: 2,
        postponedAssessment: true,
        occurrences: [occurrence('busy')],
      };
      expect(await offerOf().recheck(tx, SESSION)).toEqual({ outcome: 'kept' });
      expect(switched).toEqual([]);
      expect(warnings).toEqual([]);
    });

    it('guard: an ordinary one with nothing free is still switched to the proposal', async () => {
      reading = {
        kept: 2,
        minimum: 2,
        postponedAssessment: false,
        occurrences: [occurrence('busy')],
      };
      expect(await offerOf().recheck(tx, SESSION)).toMatchObject({ outcome: 'switched' });
      expect(switched.map(({ row }) => row.placement)).toEqual(['proposal']);
    });
  });
});

// 006:T039 of specs/006-programme (ADR 0028 D1; SRS DEC-121; owner-decisions §F: a make-up stays per
// session): the proposal is the first free week of any of the enrollment's weekly times, each time's
// weeks checked on that time.
describe('remedy offer: the proposal over N weekly times (006:T039)', () => {
  const SUNDAY_SLOT = '0199d0a0-0000-7000-8000-0000000000b2';
  const slots = new Map([
    [SLOT, { dayOfWeek: 4, startTimeLocal: '09:00:00' }],
    [SUNDAY_SLOT, { dayOfWeek: 0, startTimeLocal: '18:00:00' }],
  ]);
  const twoTimes = () =>
    offerOf({
      slotOf: async (_tx, id) => {
        const time = slots.get(id);
        return time === undefined
          ? null
          : {
              id,
              ...time,
              durationMinutes: 60,
              timezone: CAIRO,
              isActive: true,
              createdAt: new Date('2026-01-01T00:00:00Z'),
            };
      },
    });

  beforeEach(() => {
    if (terms !== null) terms = { ...terms, slotIds: [SLOT, SUNDAY_SLOT] };
  });

  it('proposes the earliest free week of any time: Sunday 12-13 before Thursday 12-17', async () => {
    // The bound is 2026-12-10 08:00Z; Thursday 12-10 09:00 Cairo is before it.
    expect((await twoTimes().offerLocked(tx, SESSION))?.proposedDate).toBe('2026-12-13');
  });

  it('reads each week on its own time: the Sunday taken, the Thursday proposed', async () => {
    takenSlotDates = new Set([`${SUNDAY_SLOT}/2026-12-13`]);
    expect((await twoTimes().offerLocked(tx, SESSION))?.proposedDate).toBe('2026-12-17');
  });

  it('never reads the Thursday as taken for the Sunday’s week', async () => {
    takenSlotDates = new Set([`${SLOT}/2026-12-13`]);
    expect((await twoTimes().offerLocked(tx, SESSION))?.proposedDate).toBe('2026-12-13');
  });
});

// 004:T091 of specs/004-sessions (SRS DEC-111's fallback behind `makeup_end_placement_enabled`, off
// by default; R6, R7 (a)): off, the offer and the sweep's check never place a proposal: a reading
// with a free occurrence (past the horizon included) is placed on the make-up times; with none,
// nothing is written and one warn line says so; a make-up times remedy is never switched.
describe('remedy offer: the placement at the package’s end turned off (004:T091)', () => {
  const TIME = '0199d0a0-0000-7000-8000-0000000000f1';
  const occurrence = (state: MakeupOccurrence['state']): MakeupOccurrence => ({
    makeupTimeId: TIME,
    localDate: '2026-12-16',
    startTimeLocal: '20:00:00',
    timezone: CAIRO,
    startsAt: new Date('2026-12-16T18:00:00Z'),
    endsAt: new Date('2026-12-16T19:00:00Z'),
    durationMinutes: 60,
    state,
    ...(state === 'busy' ? { withOtherTeacher: true } : {}),
  });

  it('places it on the make-up times with fewer kept times than the minimum, one free', async () => {
    reading = {
      kept: 1,
      minimum: 2,
      postponedAssessment: false,
      endPlacementOff: true,
      occurrences: [occurrence('free')],
    };
    const offered = await offerOf().offerLocked(tx, SESSION);
    expect(
      inserted.map(({ row }) => [row.placement, row.fallbackReason, row.proposedDate]),
    ).toEqual([['makeup_times', null, null]]);
    expect(offered).toMatchObject({ placement: 'makeup_times', proposedDate: null });
  });

  // 004:T112 (SRS DEC-195): a case whatever owed the make-up, recorded against nobody unless the
  // teacher was the one absent.
  it.each([
    ['both absent', 'both_no_show'],
    ['an agreed «did not happen»', 'cancelled_by_agreement'],
  ])(
    'after %s with none free: a case opened, no fallback against the teacher, one warn line',
    async (_name, status) => {
      session = { ...session, status };
      reading = {
        kept: 3,
        minimum: 2,
        postponedAssessment: false,
        endPlacementOff: true,
        occurrences: [occurrence('busy')],
      };
      expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
      expect(
        inserted.map(({ row }) => [
          row.status,
          row.placement,
          row.fallbackReason,
          row.proposedDate,
        ]),
      ).toEqual([['proposed', 'makeup_times', null, null]]);
      expect(handOffs).toEqual([{ remedyId: REMEDY, reason: 'no_free_makeup_time' }]);
      expect(trace.slice(-2)).toEqual(['record remedy_offered', 'hand off']);
      expect(warnings).toEqual([
        {
          fields: {
            remedyId: REMEDY,
            sessionId: SESSION,
            enrollmentId: ENROLLMENT,
            teacherUserId: TEACHER,
            reason: 'no_free_makeup_time',
          },
          message: 'A remedy found no free make-up time and went to a case',
        },
      ]);
    },
  );

  it('a held remedy whose ruling still owes, none free: the same row handed to the case (004:T112)', async () => {
    session = { ...session, status: 'both_no_show' };
    existing = { id: REMEDY, status: 'held', kind: 'makeup', caseId: null };
    reading = {
      kept: 3,
      minimum: 2,
      postponedAssessment: false,
      endPlacementOff: true,
      occurrences: [],
    };
    expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
    expect(reoffered.map(({ remedyId }) => remedyId)).toEqual([REMEDY]);
    expect(handOffs).toEqual([{ remedyId: REMEDY, reason: 'no_free_makeup_time' }]);
  });

  it('a postponed assessment’s with none free still writes nothing and opens no case (004:T112)', async () => {
    session = { ...session, status: 'postponed' };
    reading = { kept: 3, minimum: 2, postponedAssessment: true, occurrences: [occurrence('busy')] };
    expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
    expect(inserted).toEqual([]);
    expect(handOffs).toEqual([]);
  });

  // 004:T091 (R3; the owner's B2 (a) of 2026-12-14; R6 (a)): after a Teacher-No-Show with no free
  // make-up time at all, the remedy is recorded against the teacher (`fallback_reason`
  // `teacher_absent_none_free`) and handed at once to a case for the administrator
  // (`no_free_makeup_time`); one warn line with the teacher; nothing for the sweep to retry.
  it('after a Teacher-No-Show with none free: the fallback against the teacher, a case opened, one warn line', async () => {
    reading = {
      kept: 3,
      minimum: 2,
      postponedAssessment: false,
      endPlacementOff: true,
      occurrences: [occurrence('busy')],
    };
    expect(await offerOf().offerLocked(tx, SESSION)).toBeNull();
    expect(
      inserted.map(({ row }) => [row.status, row.placement, row.fallbackReason, row.proposedDate]),
    ).toEqual([['proposed', 'makeup_times', 'teacher_absent_none_free', null]]);
    expect(events.map(({ kind }) => kind)).toEqual(['remedy_offered']);
    expect(handOffs).toEqual([{ remedyId: REMEDY, reason: 'no_free_makeup_time' }]);
    expect(trace).toContain('insert remedy');
    expect(trace.slice(-2)).toEqual(['record remedy_offered', 'hand off']);
    expect(warnings).toEqual([
      {
        fields: {
          remedyId: REMEDY,
          sessionId: SESSION,
          enrollmentId: ENROLLMENT,
          teacherUserId: TEACHER,
          reason: 'teacher_absent_none_free',
        },
        message: 'A remedy found no free make-up time and went to a case',
      },
    ]);
  });

  // T097 (the owner's decision 9 of 2026-12-16): a cleared suspension's session goes to a case where no
  // make-up time is long enough or free, so the reinstatement is never refused for it.
  it.each([
    ['with none free at all', { endPlacementOff: true as const, postponedAssessment: false }],
    ['a postponed assessment’s, the end placement on', { postponedAssessment: true }],
  ])(
    'a cleared suspension’s session %s: its remedy written and handed to a case, answered',
    async (_name, read) => {
      session = { ...session, status: 'cancelled_by_admin' };
      reading = { kept: 3, minimum: 2, occurrences: [occurrence('busy')], ...read };
      expect(await offerOf().offerLocked(tx, SESSION, { clearedSuspension: true })).toMatchObject({
        remedyId: REMEDY,
        sessionId: SESSION,
        enrollmentId: ENROLLMENT,
        reason: 'no_free_makeup_time',
      });
      // Recorded against nobody: the suspension cancelled it.
      expect(
        inserted.map(({ row }) => [
          row.status,
          row.placement,
          row.fallbackReason,
          row.proposedDate,
        ]),
      ).toEqual([['proposed', 'makeup_times', null, null]]);
      expect(handOffs).toEqual([{ remedyId: REMEDY, reason: 'no_free_makeup_time' }]);
      expect(trace.slice(-2)).toEqual(['record remedy_offered', 'hand off']);
      expect(warnings).toEqual([]);
    },
  );

  it('never switches a make-up times remedy to the proposal: kept, nothing written', async () => {
    existing = {
      id: REMEDY,
      status: 'proposed',
      kind: 'makeup',
      caseId: null,
      placement: 'makeup_times',
      choiceClosesAt: new Date('2026-12-06T08:00:00Z'),
    };
    reading = {
      kept: 2,
      minimum: 2,
      postponedAssessment: false,
      endPlacementOff: true,
      occurrences: [occurrence('busy')],
    };
    expect(await offerOf().recheck(tx, SESSION)).toEqual({ outcome: 'kept' });
    expect(switched).toEqual([]);
  });
});

// 004:T111 (SRS DEC-194): the student is told a make-up is theirs to choose, once per act.
describe('the push of an offer (T111)', () => {
  const FREE_ONE = {
    kept: 2,
    minimum: 2,
    postponedAssessment: false,
    occurrences: [{ state: 'free' }],
  } as unknown as typeof reading;

  it('one makeup_proposed to the student, the session the one owed, after the offer is written', async () => {
    reading = FREE_ONE;
    await offerOf().offer({} as Transaction, SESSION);
    expect(told).toEqual([
      {
        userId: STUDENT,
        type: 'makeup_proposed',
        payload: { sessionId: SESSION, enrollmentId: ENROLLMENT },
      },
    ]);
    expect(toldAfter).toBe('record remedy_offered');
  });

  it('several sessions offered on one transaction: the first alone is told; another transaction tells again', async () => {
    reading = FREE_ONE;
    const offer = offerOf();
    const act = {} as Transaction;
    await offer.offerLocked(act, SESSION);
    await offer.offerLocked(act, SESSION);
    expect(told).toHaveLength(1);
    await offer.offerLocked({} as Transaction, SESSION);
    expect(told).toHaveLength(2);
  });

  it('a remedy handed to a case, or nothing owed, tells nobody', async () => {
    reading = { ...FREE_ONE, occurrences: [], endPlacementOff: true };
    await offerOf().offer({} as Transaction, SESSION);
    expect(handOffs).toHaveLength(1);
    session = { ...session!, status: 'done' };
    await offerOf().offer({} as Transaction, SESSION);
    expect(told).toEqual([]);
  });

  it('a postponed assessment’s make-up brings no push to choose it', async () => {
    reading = { ...FREE_ONE, postponedAssessment: true };
    session = { ...session!, status: 'postponed' };
    expect(await offerOf().offer({} as Transaction, SESSION)).not.toBeNull();
    expect(told).toEqual([]);
  });
});
