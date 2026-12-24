// T029 of specs/004-sessions/tasks.md (FR-423, FR-468, FR-469; research R-311, "Booking a make-up";
// ADR 0018 D3; contracts/kernel.md, the row «make-up booking»; the note under `003:T026`, nit 5) —
// `createMakeupBooking` over a recorded store: the remedy read with no lock for its parties; both
// accounts (one call, id order) and the teacher's `lockKey('teacher-slots')`; the remedy read again
// for the counter's slot; the slots it touches in one call in id order (one when they are the same,
// L2); the enrollment, the session and the remedy; the remedy read again for the decision; another
// remedy's reserved time refused (R-320, Q7 (a): its own dropped); one `scheduled` session numbered
// after the last, `makeup_for_session_id`, the local date, start and zone as the fact and the instants
// from `packages/time`; the remedy `booked` at the database's clock; one `makeup_booked` row. An
// exclusion refusal answers `MAKEUP_REFUSED` naming the constraint for the caller (T032's A7 line),
// with one refusal line unless the sweep books (its own warn line, Q11 (a)). Over the real tables, the
// overlap, the slot edit's serialisation and the forced deadlock: `tests/db-integrity/makeup-booking.spec.ts`.
import { addMinutes, resolveLocalDateTime } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { isRefusalLogged } from '../../platform/errors/logged-refusal.js';
import { publisherOn } from '../../platform/live/live-publisher.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { EnrollmentTerms } from './enrollment-side.port.js';
import type { RemedyToBook } from './makeup-booking.repository.js';
import type { MakeupNotices } from './makeup-notices.js';
import type { MakeupOccurrence, MakeupReading } from './makeup-options.js';
import {
  createMakeupBooking,
  type MakeupBookingInput,
  type MakeupBookingStore,
  makeupRefusalOf,
} from './makeup-booking.service.js';

const tx = {} as Transaction;
const REMEDY = '0199d0a0-0000-7000-8000-0000000000f1';
const OTHER_REMEDY = '0199d0a0-0000-7000-8000-0000000000f2';
const SESSION = '0199d0a0-0000-7000-8000-000000000051';
const MAKEUP = '0199d0a0-0000-7000-8000-000000000059';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const TEACHER = '0199d0a0-0000-7000-8000-0000000000a1';
const STUDENT = '0199d0a0-0000-7000-8000-0000000000b1';
// The counter's slot sorts before the enrollment's, so «one call, id order» is seen.
const COUNTER_SLOT = '0199d0a0-0000-7000-8000-0000000000c1';
const ENROLLMENT_SLOT = '0199d0a0-0000-7000-8000-0000000000d1';
const AT = new Date('2026-11-10T09:00:00Z');
/** 003:T130: the teacher's two kept make-up times, A before B by id. */
const TIME_A = '0199d0a0-0000-7000-8000-0000000000a7';
const TIME_B = '0199d0a0-0000-7000-8000-0000000000a8';

const TERMS: EnrollmentTerms = {
  id: ENROLLMENT,
  status: 'confirmed',
  slotId: ENROLLMENT_SLOT,
  track: 'recitation',
  timezone: 'Africa/Cairo',
  durationMinutes: 60,
  sessionCount: 4,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
};

/** A Sunday in December, Cairo at +02:00: 09:00 local is 07:00Z. */
const PROPOSED = new Date('2026-12-06T00:00:00Z');
/** The counter: Tuesday 2026-12-08 at 10:30 in Cairo, 08:30Z. */
const COUNTER = {
  slotId: COUNTER_SLOT,
  date: new Date('2026-12-08T00:00:00Z'),
  startTimeLocal: new Date('1970-01-01T10:30:00Z'),
  timezone: 'Africa/Cairo',
};

type Status = RemedyToBook['status'];

function remedyIn(
  status: Status,
  counter = status === 'counter_proposed',
  // 003:T130 (rule d): the placement and the original's programme month every remedy now carries.
  extra: Partial<RemedyToBook> = {},
): RemedyToBook {
  return {
    id: REMEDY,
    sessionId: SESSION,
    enrollmentId: ENROLLMENT,
    studentUserId: STUDENT,
    teacherUserId: TEACHER,
    status,
    proposedDate: PROPOSED,
    counter: counter ? COUNTER : null,
    placement: 'proposal',
    programmeMonth: null,
    // Round 2 (Q-s2-1 (a); rule d): the session made up, read under the locks.
    sessionStatus: 'teacher_no_show',
    ...extra,
  };
}

interface Options {
  readonly first?: RemedyToBook | null;
  readonly decided?: RemedyToBook | null;
  readonly reserved?: readonly {
    remedyId: string;
    sessionId: string;
    startsAt: Date;
    endsAt: Date;
  }[];
  readonly insertThrows?: unknown;
  /** Whether another package keeps the counter's slot on its week (`slotWeekTaken`). */
  readonly slotTaken?: boolean;
  /** 006:T010: the weekly times of the student's other active programmes (`programmeTimesOf`). */
  readonly programme?: readonly { startsAt: Date; endsAt: Date }[];
  /** 003:T130: the remedy read under the locks from the second read on (`bookOnTime` reads twice). */
  readonly lockedFromRead?: number;
  /** 003:T130: the teacher's make-up times as the booking reads them under its locks. */
  readonly reading?: MakeupReading;
  /** 006:T039: the enrollment's terms (TERMS) and its weekly times' slots by id, when named. */
  readonly terms?: EnrollmentTerms;
  readonly slots?: ReadonlyMap<string, { dayOfWeek: number; startTimeLocal: string }>;
  /** 004:T111: the notifications' writer. */
  readonly notices?: MakeupNotices;
}

function world({
  first = remedyIn('proposed'),
  decided = first,
  reserved = [],
  insertThrows,
  slotTaken = false,
  programme = [],
  lockedFromRead = 3,
  reading = { kept: 0, minimum: 2, postponedAssessment: false, occurrences: [] },
  terms = TERMS,
  slots,
  notices,
}: Options) {
  const journal: string[] = [];
  const logged: { fields: Record<string, unknown>; message: string }[] = [];
  const inserted: unknown[] = [];
  let reads = 0;
  const store: MakeupBookingStore = {
    remedyToBook: async (_tx, remedyId) => {
      expect(remedyId).toBe(REMEDY);
      reads += 1;
      journal.push(`read ${String(reads)}`);
      return reads < lockedFromRead ? first : decided;
    },
    lockAccounts: async (_tx, ids) => {
      journal.push(`lock users ${ids.join(',')}`);
    },
    lockTeacherSlots: async (_tx, teacherUserId) => {
      journal.push(`lock teacher-slots ${teacherUserId}`);
    },
    lockSlots: async (_tx, ids) => {
      journal.push(`lock slots ${ids.join(',')}`);
    },
    lockSessions: async (_tx, ids) => {
      journal.push(`lock sessions ${ids.join(',')}`);
    },
    lockRemedies: async (_tx, ids) => {
      journal.push(`lock remedies ${ids.join(',')}`);
    },
    slotOf: async (_tx, slotId) => {
      const time = slots?.get(slotId);
      if (time === undefined) expect(slotId).toBe(ENROLLMENT_SLOT);
      return {
        id: slotId,
        dayOfWeek: time?.dayOfWeek ?? 0,
        startTimeLocal: time?.startTimeLocal ?? '09:00:00',
        durationMinutes: 60,
        timezone: 'Africa/Cairo',
        isActive: true,
        createdAt: new Date('2026-09-01T00:00:00Z'),
      };
    },
    reservedTimesOf: async (_tx, userIds, window) => {
      journal.push(
        `reservations ${userIds.join(',')} ${window.from.toISOString()}..${window.to.toISOString()}`,
      );
      return reserved;
    },
    lastSequenceOf: async (_tx, enrollmentId) => {
      expect(enrollmentId).toBe(ENROLLMENT);
      return 4;
    },
    insertMakeup: async (_tx, row) => {
      journal.push('insert');
      inserted.push(row);
      if (insertThrows !== undefined) throw insertThrows;
      return MAKEUP;
    },
    keptMakeupTimesOf: async (_tx, teacherUserId) => {
      journal.push(`kept times ${teacherUserId}`);
      return [TIME_B, TIME_A].map((id) => ({
        id,
        dayOfWeek: 3,
        startTimeLocal: '20:00:00',
        durationMinutes: 60,
        timezone: 'Africa/Cairo',
        createdAt: new Date('2026-11-01T00:00:00Z'),
      }));
    },
    lockMakeupTimes: async (_tx, ids) => {
      journal.push(`lock makeup times ${ids.join(',')}`);
    },
    markBooked: async (_tx, remedyId, from, at) => {
      journal.push(`booked ${remedyId} from ${from.join('|')}`);
      expect(at).toEqual(AT);
      return true;
    },
    recordEvents: async (_tx, events) => {
      journal.push(
        `events ${events.map((event) => `${event.kind}:${event.sessionId ?? ''}`).join(',')}`,
      );
      for (const event of events) {
        expect(event.enrollmentId).toBe(ENROLLMENT);
        expect(event.occurredAt).toEqual(AT);
      }
    },
  };
  const booking = createMakeupBooking({
    transactions: { run: (work) => work(tx) },
    enrollments: {
      enrollmentFor: async (_tx, id) => {
        expect(id).toBe(ENROLLMENT);
        return terms;
      },
      lockEnrollments: async (_tx, ids) => {
        journal.push(`lock enrollments ${ids.join(',')}`);
      },
      slotWeekTaken: async (_tx, slotId, localDate, enrollmentId) => {
        journal.push(`slot week ${slotId} ${localDate} ${enrollmentId}`);
        return slotTaken;
      },
      programmeTimesOf: async (_tx, students, window, except) => {
        journal.push(
          `programme ${students.join(',')} ${window.from.toISOString()}..${window.to.toISOString()} ${except}`,
        );
        return programme;
      },
    },
    log: {
      info: (...args: unknown[]) => {
        logged.push({ fields: args[0] as Record<string, unknown>, message: args[1] as string });
      },
      warn: (...args: unknown[]) => {
        logged.push({ fields: args[0] as Record<string, unknown>, message: args[1] as string });
      },
    } as unknown as Pick<Logger, 'info' | 'warn'>,
    clock: async () => {
      journal.push('clock');
      return AT;
    },
    store,
    occurrences: {
      readingOf: async (_tx, subject, now) => {
        journal.push(
          `reading ${subject.sessionId} ${String(subject.lengthMinutes)} ${now.toISOString()}`,
        );
        return reading;
      },
    },
    ...(notices === undefined ? {} : { notices }),
  });
  return { booking, journal, logged, inserted, store };
}

async function refusalOf(call: Promise<unknown>): Promise<DomainError> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError))
    throw new Error(`expected a DomainError: ${String(thrown)}`);
  expect(isRefusalLogged(thrown), `${thrown.code} marked «logged»`).toBe(true);
  return thrown;
}

/** The locks before the decision, with the slots `slots` names. */
const locksWith = (slots: string) => [
  'read 1',
  `lock users ${TEACHER},${STUDENT}`,
  `lock teacher-slots ${TEACHER}`,
  'read 2',
  `lock slots ${slots}`,
  `lock enrollments ${ENROLLMENT}`,
  `lock sessions ${SESSION}`,
  `lock remedies ${REMEDY}`,
  'read 3',
];

const PROPOSAL: MakeupBookingInput = {
  remedyId: REMEDY,
  booking: 'proposal',
  operation: 'sessions.remedy.accept',
};
const COUNTER_INPUT: MakeupBookingInput = {
  remedyId: REMEDY,
  booking: 'counter',
  operation: 'sessions.remedy.answerCounter',
};

describe("a make-up's booking (T029, FR-469)", () => {
  it.each<Status>(['awaiting_choice', 'proposed', 'counter_proposed'])(
    "books the proposal of a %s remedy in the kernel row's order, numbered after the last",
    async (status) => {
      const { booking, journal, inserted, logged } = world({ first: remedyIn(status) });
      const booked = await booking.bookOn(tx, PROPOSAL);
      expect(journal).toEqual([
        ...locksWith(ENROLLMENT_SLOT),
        `reservations ${TEACHER},${STUDENT} 2026-12-06T07:00:00.000Z..2026-12-06T08:00:00.000Z`,
        // 006:T010: the student's other active programmes' weekly times, its own left out.
        `programme ${STUDENT} 2026-12-06T07:00:00.000Z..2026-12-06T08:00:00.000Z ${ENROLLMENT}`,
        'clock',
        'insert',
        `booked ${REMEDY} from awaiting_choice|proposed|counter_proposed`,
        `events makeup_booked:${SESSION}`,
      ]);
      expect(inserted).toEqual([
        {
          enrollmentId: ENROLLMENT,
          teacherUserId: TEACHER,
          studentUserId: STUDENT,
          sequenceNumber: 5,
          makeupForSessionId: SESSION,
          scheduledDateLocal: new Date('2026-12-06T00:00:00Z'),
          scheduledStartTimeLocal: new Date('1970-01-01T09:00:00Z'),
          timezone: 'Africa/Cairo',
          scheduledStartAt: new Date('2026-12-06T07:00:00Z'),
          scheduledEndAt: new Date('2026-12-06T08:00:00Z'),
          // 003:T130 (rule d): on no make-up time, and the original's month (none here).
          makeupTimeId: null,
          programmeMonth: null,
        },
      ]);
      expect(booked).toEqual({
        remedyId: REMEDY,
        sessionId: SESSION,
        enrollmentId: ENROLLMENT,
        makeupSessionId: MAKEUP,
        startsAt: new Date('2026-12-06T07:00:00Z'),
        endsAt: new Date('2026-12-06T08:00:00Z'),
      });
      expect(logged).toEqual([]);
    },
  );

  it('books a pending counter on its own date, start and zone, both slots locked in one call', async () => {
    const { booking, journal, inserted } = world({ first: remedyIn('counter_proposed') });
    await booking.bookOn(tx, COUNTER_INPUT);
    expect(journal.slice(0, 9)).toEqual(locksWith(`${COUNTER_SLOT},${ENROLLMENT_SLOT}`));
    expect(journal).toContain(`booked ${REMEDY} from counter_proposed`);
    expect(inserted).toEqual([
      expect.objectContaining({
        scheduledDateLocal: new Date('2026-12-08T00:00:00Z'),
        scheduledStartTimeLocal: new Date('1970-01-01T10:30:00Z'),
        timezone: 'Africa/Cairo',
        scheduledStartAt: new Date('2026-12-08T08:30:00Z'),
        scheduledEndAt: new Date('2026-12-08T09:30:00Z'),
      }),
    ]);
  });

  it("reads the counter's week on its slot after the reservations, its own enrollment left out", async () => {
    const { booking, journal } = world({ first: remedyIn('counter_proposed') });
    await booking.bookOn(tx, COUNTER_INPUT);
    expect(journal.slice(9, 11)).toEqual([
      `reservations ${TEACHER},${STUDENT} 2026-12-08T08:30:00.000Z..2026-12-08T09:30:00.000Z`,
      `slot week ${COUNTER_SLOT} 2026-12-08 ${ENROLLMENT}`,
    ]);
  });

  it("refuses a counter on a week another package keeps its slot MAKEUP_REFUSED, cause slot_taken, one line, nothing written (the owner's rule of 2026-11-10)", async () => {
    const { booking, journal, logged } = world({
      first: remedyIn('counter_proposed'),
      slotTaken: true,
    });
    const refused = await refusalOf(booking.bookOn(tx, COUNTER_INPUT));
    expect(refused.code).toBe('MAKEUP_REFUSED');
    expect(makeupRefusalOf(refused)).toEqual({ cause: 'slot_taken' });
    expect(journal).not.toContain('insert');
    expect(journal.some((entry) => entry.startsWith('booked') || entry.startsWith('events'))).toBe(
      false,
    );
    expect(logged).toEqual([
      {
        fields: {
          remedyId: REMEDY,
          sessionId: SESSION,
          enrollmentId: ENROLLMENT,
          operation: 'sessions.remedy.answerCounter',
          errorCode: 'MAKEUP_REFUSED',
          reason: 'slot_taken',
        },
        message: 'A make-up booking was refused',
      },
    ]);
  });

  it("never reads the slot's week for the proposal: its week was read at its offer (T028)", async () => {
    const { booking, journal } = world({ slotTaken: true });
    await booking.bookOn(tx, PROPOSAL);
    expect(journal.some((entry) => entry.startsWith('slot week'))).toBe(false);
    expect(journal).toContain('insert');
  });

  // 006:T010 (PR #156 r1 Follow-up 1; the owner's rule of 2026-11-05): a make-up placed before the
  // programme existed is never booked onto the weekly time the programme now keeps.
  it.each([
    ['proposal', PROPOSAL, remedyIn('proposed'), '2026-12-06T07:30:00Z', '2026-12-06T08:30:00Z'],
    [
      'counter',
      COUNTER_INPUT,
      remedyIn('counter_proposed'),
      '2026-12-08T09:00:00Z',
      '2026-12-08T10:00:00Z',
    ],
  ] as const)(
    "red first: refuses a %s booked onto the student's programme time MAKEUP_REFUSED, cause programme_time, one line, nothing written (006:T010)",
    async (_kind, input, first, starts, ends) => {
      const { booking, journal, logged } = world({
        first,
        programme: [{ startsAt: new Date(starts), endsAt: new Date(ends) }],
      });
      const refused = await refusalOf(booking.bookOn(tx, input));
      expect(refused.code).toBe('MAKEUP_REFUSED');
      expect(makeupRefusalOf(refused)).toEqual({ cause: 'programme_time' });
      expect(journal.some((entry) => entry.startsWith(`programme ${STUDENT} `))).toBe(true);
      expect(journal).not.toContain('insert');
      expect(
        journal.some((entry) => entry.startsWith('booked') || entry.startsWith('events')),
      ).toBe(false);
      expect(logged).toEqual([
        {
          fields: {
            remedyId: REMEDY,
            sessionId: SESSION,
            enrollmentId: ENROLLMENT,
            operation: input.operation,
            errorCode: 'MAKEUP_REFUSED',
            reason: 'programme_time',
          },
          message: 'A make-up booking was refused',
        },
      ]);
    },
  );

  it('books beside a programme time that does not overlap the make-up (006:T010)', async () => {
    const { booking, journal } = world({
      programme: [
        { startsAt: new Date('2026-12-06T08:00:00Z'), endsAt: new Date('2026-12-06T09:00:00Z') },
      ],
    });
    await booking.bookOn(tx, PROPOSAL);
    expect(journal).toContain('insert');
  });

  it("locks one slot when the counter's slot is the enrollment's own", async () => {
    const first = {
      ...remedyIn('counter_proposed'),
      counter: { ...COUNTER, slotId: ENROLLMENT_SLOT },
    };
    const { booking, journal } = world({ first });
    await booking.bookOn(tx, COUNTER_INPUT);
    expect(journal).toContain(`lock slots ${ENROLLMENT_SLOT}`);
  });

  it("drops its own remedy's reserved times and books", async () => {
    const own = {
      remedyId: REMEDY,
      sessionId: SESSION,
      startsAt: new Date('2026-12-06T07:00:00Z'),
      endsAt: new Date('2026-12-06T08:00:00Z'),
    };
    const { booking, journal } = world({ reserved: [own] });
    await booking.bookOn(tx, PROPOSAL);
    expect(journal).toContain('insert');
  });

  it('refuses a time another remedy reserves MAKEUP_REFUSED, one line, nothing written', async () => {
    const other = {
      remedyId: OTHER_REMEDY,
      sessionId: '0199d0a0-0000-7000-8000-000000000052',
      startsAt: new Date('2026-12-06T07:30:00Z'),
      endsAt: new Date('2026-12-06T08:30:00Z'),
    };
    const { booking, journal, logged } = world({ reserved: [other] });
    const refused = await refusalOf(booking.bookOn(tx, PROPOSAL));
    expect(refused.code).toBe('MAKEUP_REFUSED');
    expect(makeupRefusalOf(refused)).toEqual({ cause: 'reserved' });
    expect(journal).not.toContain('insert');
    expect(journal.some((entry) => entry.startsWith('booked') || entry.startsWith('events'))).toBe(
      false,
    );
    expect(logged).toEqual([
      {
        fields: {
          remedyId: REMEDY,
          sessionId: SESSION,
          enrollmentId: ENROLLMENT,
          operation: 'sessions.remedy.accept',
          errorCode: 'MAKEUP_REFUSED',
          reason: 'reserved',
        },
        message: 'A make-up booking was refused',
      },
    ]);
  });

  it.each(['sessions_teacher_no_overlap', 'sessions_student_no_overlap'] as const)(
    'answers an exclusion refusal by %s MAKEUP_REFUSED naming it, nothing written after the insert',
    async (constraint) => {
      const { booking, journal, logged } = world({ insertThrows: exclusion(constraint) });
      const refused = await refusalOf(booking.bookOn(tx, PROPOSAL));
      expect(refused.code).toBe('MAKEUP_REFUSED');
      expect(makeupRefusalOf(refused)).toEqual({ cause: 'overlap', constraint });
      expect(journal.at(-1)).toBe('insert');
      expect(logged).toEqual([
        {
          fields: {
            remedyId: REMEDY,
            sessionId: SESSION,
            enrollmentId: ENROLLMENT,
            operation: 'sessions.remedy.accept',
            errorCode: 'MAKEUP_REFUSED',
            reason: 'overlap',
            constraint,
          },
          message: 'A make-up booking was refused',
        },
      ]);
    },
  );

  it("writes no refusal line when the sweep books: its retry's warn line is T032's (Q11 (a))", async () => {
    const { booking, logged } = world({
      insertThrows: exclusion('sessions_teacher_no_overlap'),
    });
    const refused = await refusalOf(
      booking.bookOn(tx, { ...PROPOSAL, operation: 'advance-remedies' }),
    );
    expect(makeupRefusalOf(refused)).toEqual({
      cause: 'overlap',
      constraint: 'sessions_teacher_no_overlap',
    });
    expect(logged).toEqual([]);
  });

  it('rethrows any other failure of the insert unchanged', async () => {
    const failure = new Error('the connection dropped');
    const { booking } = world({ insertThrows: failure });
    await expect(booking.bookOn(tx, PROPOSAL)).rejects.toBe(failure);
  });

  it.each<[MakeupBookingInput, Status]>([
    [PROPOSAL, 'frozen'],
    [PROPOSAL, 'booked'],
    [PROPOSAL, 'refund_case'],
    [PROPOSAL, 'lapsed'],
    [COUNTER_INPUT, 'proposed'],
    [COUNTER_INPUT, 'awaiting_choice'],
  ])(
    'refuses the %o booking of a remedy %s under the locks REMEDY_NOT_OPEN, nothing written',
    async (input, status) => {
      const { booking, journal, logged } = world({
        first: remedyIn('counter_proposed'),
        decided: remedyIn(status, false),
      });
      const refused = await refusalOf(booking.bookOn(tx, input));
      expect(refused.code).toBe('REMEDY_NOT_OPEN');
      expect(journal.at(-1)).toBe('read 3');
      expect(logged).toEqual([
        {
          fields: {
            remedyId: REMEDY,
            sessionId: SESSION,
            enrollmentId: ENROLLMENT,
            operation: input.operation,
            errorCode: 'REMEDY_NOT_OPEN',
            reason: 'not_open',
          },
          message: 'A make-up booking was refused',
        },
      ]);
    },
  );

  it('refuses a remedy that does not exist NOT_FOUND, no lock taken', async () => {
    const { booking, journal, logged } = world({ first: null });
    const refused = await refusalOf(booking.bookOn(tx, PROPOSAL));
    expect(refused.code).toBe('NOT_FOUND');
    expect(journal).toEqual(['read 1']);
    expect(logged).toEqual([
      {
        fields: {
          remedyId: REMEDY,
          operation: 'sessions.remedy.accept',
          errorCode: 'NOT_FOUND',
          reason: 'not_found',
        },
        message: 'A make-up booking was refused',
      },
    ]);
  });
});

describe("the booking's transaction (T029, L5: runRetryingDeadlockOnce)", () => {
  it('retries once on a deadlock with the operation and the remedy, and keeps the second', async () => {
    const lines: { fields: unknown; message: unknown }[] = [];
    let attempts = 0;
    const booking = createMakeupBooking({
      transactions: {
        run: async (work) => {
          attempts += 1;
          if (attempts === 1) throw deadlock();
          return work(tx);
        },
      },
      enrollments: {
        enrollmentFor: async () => TERMS,
        lockEnrollments: async () => undefined,
        slotWeekTaken: async () => false,
        programmeTimesOf: async () => [],
      },
      log: {
        info: () => undefined,
        warn: (...args: unknown[]) => {
          lines.push({ fields: args[0], message: args[1] });
        },
      } as unknown as Pick<Logger, 'info' | 'warn'>,
      clock: async () => AT,
      store: world({}).store,
    });
    await booking.book(PROPOSAL);
    expect(attempts).toBe(2);
    expect(lines).toEqual([
      {
        fields: { operation: 'sessions.remedy.accept', attempt: 1, remedyId: REMEDY },
        message: 'Transaction deadlocked',
      },
    ]);
  });

  it('answers a second deadlock MAKEUP_REFUSED, its cause the deadlock, with T002 lines only', async () => {
    const lines: { fields: unknown; message: unknown }[] = [];
    const booking = createMakeupBooking({
      transactions: {
        run: async () => {
          throw deadlock();
        },
      },
      enrollments: {
        enrollmentFor: async () => TERMS,
        lockEnrollments: async () => undefined,
        slotWeekTaken: async () => false,
        programmeTimesOf: async () => [],
      },
      log: {
        info: (...args: unknown[]) => {
          lines.push({ fields: args[0], message: args[1] });
        },
        warn: (...args: unknown[]) => {
          lines.push({ fields: args[0], message: args[1] });
        },
      } as unknown as Pick<Logger, 'info' | 'warn'>,
      clock: async () => AT,
    });
    const refused = await refusalOf(booking.book(COUNTER_INPUT));
    expect(refused.code).toBe('MAKEUP_REFUSED');
    expect(makeupRefusalOf(refused)).toEqual({ cause: 'deadlock' });
    expect(lines).toEqual([
      {
        fields: { operation: 'sessions.remedy.answerCounter', attempt: 1, remedyId: REMEDY },
        message: 'Transaction deadlocked',
      },
      {
        fields: { operation: 'sessions.remedy.answerCounter', attempt: 2, remedyId: REMEDY },
        message: 'Transaction deadlocked',
      },
      {
        fields: { operation: 'sessions.remedy.answerCounter', attempts: 2, remedyId: REMEDY },
        message: 'Refused after a second deadlock',
      },
    ]);
  });

  it('reads no refusal from an error that is not a make-up refusal', () => {
    expect(makeupRefusalOf(new DomainError('REMEDY_NOT_OPEN'))).toBeNull();
    expect(makeupRefusalOf(new Error('other'))).toBeNull();
  });
});

/** The adapter's refusal under Prisma's `meta`, as a write throws it. */
function adapterError(code: string, message: string): Error {
  return Object.assign(new Error(`Code: \`${code}\`.`), {
    name: 'PrismaClientKnownRequestError',
    code: 'P2010',
    meta: {
      driverAdapterError: {
        name: 'DriverAdapterError',
        cause: { originalCode: code, originalMessage: message, kind: 'postgres', code },
      },
    },
  });
}

function exclusion(constraint: string): Error {
  return adapterError(
    '23P01',
    `conflicting key value violates exclusion constraint "${constraint}"`,
  );
}

function deadlock(): Error {
  return adapterError('40P01', 'deadlock detected');
}

// 003:T130 of specs/003-booking (Q-12 (a)): a make-up of a programme session copies its original's
// month (`sessions.prisma`: «A make-up or a postponed session's new row copies its original's»), which
// `programmes.rules.ts` counts it in; the insert before B-MK never wrote it.
describe("a make-up's programme month (003:T130, Q-12 (a))", () => {
  it("copies its original's programme_month onto the proposal's make-up", async () => {
    const { booking, inserted } = world({
      first: remedyIn('proposed', false, { programmeMonth: 3 }),
    });
    await booking.bookOn(tx, PROPOSAL);
    expect(inserted).toEqual([expect.objectContaining({ programmeMonth: 3, makeupTimeId: null })]);
  });

  it('copies it onto a make-up booked on a make-up time too', async () => {
    const remedy = remedyIn('proposed', false, { placement: 'makeup_times', programmeMonth: 2 });
    const { booking, inserted } = world({
      first: remedy,
      lockedFromRead: 2,
      reading: {
        kept: 2,
        minimum: 2,
        postponedAssessment: false,
        occurrences: [free(TIME_A, '2026-11-18')],
      },
    });
    await booking.bookOnTime(tx, PICK);
    expect(inserted).toEqual([expect.objectContaining({ programmeMonth: 2 })]);
  });
});

/** An occurrence of a make-up time in Cairo, 20:00 local (18:00Z), an hour long. */
function free(
  makeupTimeId: string,
  localDate: string,
  state: MakeupOccurrence['state'] = 'free',
): MakeupOccurrence {
  const startsAt = new Date(
    resolveLocalDateTime({ localDate, localTime: '20:00:00', timezone: 'Africa/Cairo' }).startsAt,
  );
  return {
    makeupTimeId,
    localDate,
    startTimeLocal: '20:00:00',
    timezone: 'Africa/Cairo',
    startsAt,
    endsAt: new Date(addMinutes(startsAt, 60)),
    durationMinutes: 60,
    state,
  };
}

const PICK = {
  remedyId: REMEDY,
  occurrence: { makeupTimeId: TIME_A, localDate: '2026-11-18' },
  operation: 'sessions.remedy.book',
} as const;

const onTimes = (extra: Partial<RemedyToBook> = {}) =>
  remedyIn('proposed', false, { placement: 'makeup_times', proposedDate: null, ...extra });

// 003:T130 (SRS DEC-111, FR-MAKEUP-3 and FR-MAKEUP-4 as amended; B-MK's conflict check §2.3): a
// remedy on the make-up times booked at once, under the locks kernel.md's row names, the occurrence
// read again under them as a free one.
describe('a make-up booked at once on a make-up time (003:T130)', () => {
  it("books the student's free pick in the kernel row's order, on the time's date, start and zone", async () => {
    const { booking, journal, inserted, logged } = world({
      first: onTimes(),
      lockedFromRead: 2,
      reading: {
        kept: 2,
        minimum: 2,
        postponedAssessment: false,
        occurrences: [free(TIME_B, '2026-11-14', 'taken'), free(TIME_A, '2026-11-18')],
      },
    });
    const made = await booking.bookOnTime(tx, PICK);
    expect(journal).toEqual([
      'read 1',
      `lock users ${TEACHER},${STUDENT}`,
      `lock teacher-slots ${TEACHER}`,
      `lock slots ${ENROLLMENT_SLOT}`,
      `kept times ${TEACHER}`,
      `lock makeup times ${TIME_A},${TIME_B}`,
      `lock enrollments ${ENROLLMENT}`,
      `lock sessions ${SESSION}`,
      `lock remedies ${REMEDY}`,
      'read 2',
      'clock',
      `reading ${SESSION} 60 ${AT.toISOString()}`,
      'insert',
      `booked ${REMEDY} from proposed`,
      `events makeup_booked:${SESSION}`,
    ]);
    expect(inserted).toEqual([
      {
        enrollmentId: ENROLLMENT,
        teacherUserId: TEACHER,
        studentUserId: STUDENT,
        sequenceNumber: 5,
        makeupForSessionId: SESSION,
        scheduledDateLocal: new Date('2026-11-18T00:00:00Z'),
        scheduledStartTimeLocal: new Date('1970-01-01T20:00:00Z'),
        timezone: 'Africa/Cairo',
        scheduledStartAt: new Date('2026-11-18T18:00:00Z'),
        scheduledEndAt: new Date('2026-11-18T19:00:00Z'),
        makeupTimeId: TIME_A,
        programmeMonth: null,
      },
    ]);
    expect(made).toEqual({
      outcome: 'booked',
      booked: {
        remedyId: REMEDY,
        sessionId: SESSION,
        enrollmentId: ENROLLMENT,
        makeupSessionId: MAKEUP,
        startsAt: new Date('2026-11-18T18:00:00Z'),
        endsAt: new Date('2026-11-18T19:00:00Z'),
      },
    });
    expect(logged).toEqual([]);
  });

  it.each<MakeupOccurrence['state']>(['taken', 'busy'])(
    'refuses a %s occurrence SLOT_NOT_OFFERED, one line, nothing written',
    async (state) => {
      const { booking, journal, logged } = world({
        first: onTimes(),
        lockedFromRead: 2,
        reading: {
          kept: 2,
          minimum: 2,
          postponedAssessment: false,
          occurrences: [free(TIME_A, '2026-11-18', state)],
        },
      });
      const refused = await refusalOf(booking.bookOnTime(tx, PICK));
      expect(refused.code).toBe('SLOT_NOT_OFFERED');
      expect(journal).not.toContain('insert');
      expect(logged).toEqual([
        {
          fields: {
            remedyId: REMEDY,
            sessionId: SESSION,
            enrollmentId: ENROLLMENT,
            operation: 'sessions.remedy.book',
            errorCode: 'SLOT_NOT_OFFERED',
            reason: 'not_offered',
          },
          message: 'A make-up booking was refused',
        },
      ]);
    },
  );

  it('refuses an occurrence the reading does not show (inside the lead, or another date) SLOT_NOT_OFFERED', async () => {
    const { booking, journal } = world({
      first: onTimes(),
      lockedFromRead: 2,
      reading: {
        kept: 2,
        minimum: 2,
        postponedAssessment: false,
        occurrences: [free(TIME_A, '2026-11-25')],
      },
    });
    expect((await refusalOf(booking.bookOnTime(tx, PICK))).code).toBe('SLOT_NOT_OFFERED');
    expect(journal).not.toContain('insert');
  });

  it.each([
    ['a proposal remedy', remedyIn('proposed')],
    ['a booked one', onTimes({ status: 'booked' })],
    ['a held one', onTimes({ status: 'held' })],
  ] as const)(
    'refuses %s REMEDY_NOT_OPEN, read under the locks, nothing written',
    async (_name, decided) => {
      const { booking, journal } = world({
        first: onTimes(),
        decided,
        lockedFromRead: 2,
        reading: {
          kept: 2,
          minimum: 2,
          postponedAssessment: false,
          occurrences: [free(TIME_A, '2026-11-18')],
        },
      });
      expect((await refusalOf(booking.bookOnTime(tx, PICK))).code).toBe('REMEDY_NOT_OPEN');
      expect(journal).not.toContain('insert');
    },
  );

  // The owner's «موافق» on Q-s2-1 (a), 2026-11-29: a disputed session's remedy books nothing until
  // the ruling, the student's pick refused, the deadline left for a later run.
  // T096 of specs/004-sessions (V4): nor while it waits for the review after an outage.
  const WAITING = [
    ['disputed', 'session_disputed'],
    ['provider_outage', 'session_provider_outage'],
  ] as const;
  it.each(WAITING)(
    'refuses a pick while the session is %s REMEDY_NOT_OPEN, read under the locks, one line',
    async (sessionStatus, reason) => {
      const { booking, journal, logged } = world({
        first: onTimes(),
        decided: onTimes({ sessionStatus }),
        lockedFromRead: 2,
        reading: {
          kept: 2,
          minimum: 2,
          postponedAssessment: false,
          occurrences: [free(TIME_A, '2026-11-18')],
        },
      });
      expect((await refusalOf(booking.bookOnTime(tx, PICK))).code).toBe('REMEDY_NOT_OPEN');
      expect(journal).not.toContain('insert');
      expect(logged.map(({ fields }) => fields['reason'])).toEqual([reason]);
    },
  );

  it.each(WAITING)(
    'answers not_due at the deadline while the session is %s, nothing written',
    async (sessionStatus) => {
      const { booking, journal } = world({
        first: onTimes(),
        decided: onTimes({ sessionStatus }),
        lockedFromRead: 2,
        reading: {
          kept: 2,
          minimum: 2,
          postponedAssessment: false,
          occurrences: [free(TIME_A, '2026-11-18')],
        },
      });
      expect(
        await booking.bookOnTime(tx, {
          remedyId: REMEDY,
          occurrence: 'nearest_at_deadline',
          operation: 'advance-remedies',
        }),
      ).toEqual({ outcome: 'not_due' });
      expect(journal).not.toContain('insert');
    },
  );

  it("answers the database's exclusion MAKEUP_REFUSED, its cause the constraint", async () => {
    const { booking } = world({
      first: onTimes(),
      lockedFromRead: 2,
      insertThrows: exclusion('sessions_student_no_overlap'),
      reading: {
        kept: 2,
        minimum: 2,
        postponedAssessment: false,
        occurrences: [free(TIME_A, '2026-11-18')],
      },
    });
    const refused = await refusalOf(booking.bookOnTime(tx, PICK));
    expect(refused.code).toBe('MAKEUP_REFUSED');
    expect(makeupRefusalOf(refused)).toEqual({
      cause: 'overlap',
      constraint: 'sessions_student_no_overlap',
    });
  });

  it('books the nearest free occurrence at the deadline, none chosen by the student', async () => {
    const { booking, inserted } = world({
      first: onTimes(),
      lockedFromRead: 2,
      reading: {
        kept: 2,
        minimum: 2,
        postponedAssessment: false,
        occurrences: [
          free(TIME_B, '2026-11-14', 'busy'),
          free(TIME_A, '2026-11-18'),
          free(TIME_B, '2026-11-21'),
        ],
      },
    });
    const made = await booking.bookOnTime(tx, {
      remedyId: REMEDY,
      occurrence: 'nearest_at_deadline',
      operation: 'advance-remedies',
    });
    expect(made.outcome).toBe('booked');
    expect(inserted).toEqual([
      expect.objectContaining({
        makeupTimeId: TIME_A,
        scheduledStartAt: new Date('2026-11-18T18:00:00Z'),
      }),
    ]);
  });

  it('answers none_free at the deadline with nothing free, and not_due once no longer open, nothing written', async () => {
    const deadline = {
      remedyId: REMEDY,
      occurrence: 'nearest_at_deadline',
      operation: 'advance-remedies',
    } as const;
    const none = world({
      first: onTimes(),
      lockedFromRead: 2,
      reading: {
        kept: 2,
        minimum: 2,
        postponedAssessment: false,
        occurrences: [free(TIME_A, '2026-11-18', 'taken')],
      },
    });
    expect(await none.booking.bookOnTime(tx, deadline)).toEqual({
      outcome: 'none_free',
      postponedAssessment: false,
      endPlacementOff: false,
    });
    const settled = world({
      first: onTimes(),
      decided: onTimes({ status: 'booked' }),
      lockedFromRead: 2,
    });
    expect(await settled.booking.bookOnTime(tx, deadline)).toEqual({ outcome: 'not_due' });
    expect([...none.journal, ...settled.journal]).not.toContain('insert');
    expect([...none.logged, ...settled.logged]).toEqual([]);
  });

  // PR #165 r1, Saif's Major 2: `none_free` carries the reading's `postponedAssessment`, so the
  // deadline never places a postponed assessment on the weekly time (`remedy.service.ts`). Written
  // before the field, run red first.
  it('answers none_free with the reading’s postponed assessment, nothing written', async () => {
    const postponed = world({
      first: onTimes(),
      lockedFromRead: 2,
      reading: {
        kept: 1,
        minimum: 2,
        postponedAssessment: true,
        occurrences: [free(TIME_A, '2026-11-18', 'busy')],
      },
    });
    expect(
      await postponed.booking.bookOnTime(tx, {
        remedyId: REMEDY,
        occurrence: 'nearest_at_deadline',
        operation: 'advance-remedies',
      }),
    ).toEqual({ outcome: 'none_free', postponedAssessment: true, endPlacementOff: false });
    expect(postponed.journal).not.toContain('insert');
    expect(postponed.logged).toEqual([]);
  });

  // 004:T091: `none_free` carries the reading's end placement turned off, so the window's end places
  // nothing on the weekly time (`remedy.service.ts`).
  it('answers none_free with the end placement off, as the reading read it, nothing written', async () => {
    const off = world({
      first: onTimes(),
      lockedFromRead: 2,
      reading: {
        kept: 3,
        minimum: 2,
        postponedAssessment: false,
        endPlacementOff: true,
        occurrences: [free(TIME_A, '2026-11-18', 'busy')],
      },
    });
    expect(
      await off.booking.bookOnTime(tx, {
        remedyId: REMEDY,
        occurrence: 'nearest_at_deadline',
        operation: 'advance-remedies',
      }),
    ).toEqual({ outcome: 'none_free', postponedAssessment: false, endPlacementOff: true });
    expect(off.journal).not.toContain('insert');
  });
});

// PR #164 r1 Minor 2 (a) (the owner's «تمام موافق», 2026-11-29; FR-MAKEUP-1 as amended): a disputed
// session's proposal, or its pending counter, books nothing until the ruling, as its make-up time
// does (Q-s2-1 (a)): `accept`, `answerCounter` and the sweep's two bookings all reach `bookOn`.
describe.each([
  ['disputed', 'session_disputed'],
  // T096 of specs/004-sessions (V4).
  ['provider_outage', 'session_provider_outage'],
])('a booking while the session made up is %s (PR #164 r1 Minor 2)', (sessionStatus, reason) => {
  it.each<[string, MakeupBookingInput, RemedyToBook, string]>([
    ['the proposal', PROPOSAL, remedyIn('proposed'), ENROLLMENT_SLOT],
    [
      'the counter',
      COUNTER_INPUT,
      remedyIn('counter_proposed'),
      [ENROLLMENT_SLOT, COUNTER_SLOT].sort().join(','),
    ],
  ])(
    'refuses %s REMEDY_NOT_OPEN, read under the locks, nothing written, one info line',
    async (_name, input, first, slots) => {
      const { booking, journal, logged } = world({
        first,
        decided: { ...first, sessionStatus },
      });
      expect((await refusalOf(booking.bookOn(tx, input))).code).toBe('REMEDY_NOT_OPEN');
      expect(journal).toEqual(locksWith(slots));
      expect(logged).toEqual([
        {
          fields: {
            remedyId: REMEDY,
            sessionId: SESSION,
            enrollmentId: ENROLLMENT,
            operation: input.operation,
            errorCode: 'REMEDY_NOT_OPEN',
            reason,
          },
          message: 'A make-up booking was refused',
        },
      ]);
    },
  );
});

// 006:T039 of specs/006-programme (ADR 0028 D1, D6; SRS DEC-121; owner-decisions §F): an enrollment
// of two weekly times, Sunday 09:00 and Tuesday 17:00. The booking locks every time with a counter's
// slot in one call, and books a proposal at the start of the time its date falls on.
describe("a make-up's booking over N weekly times (006:T039)", () => {
  const TUESDAY_SLOT = '0199d0a0-0000-7000-8000-0000000000d2';
  const twoTimes = {
    terms: { ...TERMS, slotIds: [ENROLLMENT_SLOT, TUESDAY_SLOT] },
    slots: new Map([
      [ENROLLMENT_SLOT, { dayOfWeek: 0, startTimeLocal: '09:00:00' }],
      [TUESDAY_SLOT, { dayOfWeek: 2, startTimeLocal: '17:00:00' }],
    ]),
  };

  it('books a proposal on the Tuesday at the Tuesday time’s start, every time locked in one call', async () => {
    const { booking, journal } = world({
      ...twoTimes,
      // Tuesday 2026-12-08, Cairo at +02:00: 17:00 local is 15:00Z.
      first: remedyIn('proposed', false, { proposedDate: new Date('2026-12-08T00:00:00Z') }),
    });
    const booked = await booking.bookOn(tx, PROPOSAL);
    expect(journal.slice(0, 9)).toEqual(locksWith([ENROLLMENT_SLOT, TUESDAY_SLOT].join(',')));
    expect([booked.startsAt, booked.endsAt]).toEqual([
      new Date('2026-12-08T15:00:00Z'),
      new Date('2026-12-08T16:00:00Z'),
    ]);
  });

  it('books a proposal on the Sunday at the Sunday time’s start', async () => {
    const { booking } = world(twoTimes);
    expect((await booking.bookOn(tx, PROPOSAL)).startsAt).toEqual(new Date('2026-12-06T07:00:00Z'));
  });

  // 006:T041 (Q-e1-2; owner-decisions §H 59 group 3, §H 61): a swap replaced Monday 18:00, held
  // while a session stands on it; a Monday proposal books at the held time's start.
  it('books a proposal on the Monday at the held Monday time’s start after a swap (006:T041)', async () => {
    const MONDAY_SLOT = '0199d0a0-0000-7000-8000-0000000000d9';
    const { booking } = world({
      terms: { ...twoTimes.terms, heldSlotIds: [MONDAY_SLOT] },
      slots: new Map([
        ...twoTimes.slots,
        [MONDAY_SLOT, { dayOfWeek: 1, startTimeLocal: '18:00:00' }],
      ]),
      // Monday 2026-12-07, Cairo at +02:00: 18:00 local is 16:00Z.
      first: remedyIn('proposed', false, { proposedDate: new Date('2026-12-07T00:00:00Z') }),
    });
    const booked = await booking.bookOn(tx, PROPOSAL);
    expect([booked.startsAt, booked.endsAt]).toEqual([
      new Date('2026-12-07T16:00:00Z'),
      new Date('2026-12-07T17:00:00Z'),
    ]);
  });

  it('locks a counter’s slot with every time, in one call, id order', async () => {
    const { booking, journal } = world({ ...twoTimes, first: remedyIn('counter_proposed') });
    await booking.bookOn(tx, COUNTER_INPUT);
    expect(journal).toContain(
      `lock slots ${[COUNTER_SLOT, ENROLLMENT_SLOT, TUESDAY_SLOT].join(',')}`,
    );
  });

  it('locks every time before a make-up time is booked', async () => {
    const { booking, journal } = world({
      ...twoTimes,
      first: onTimes(),
      lockedFromRead: 2,
      reading: {
        kept: 2,
        minimum: 2,
        postponedAssessment: false,
        occurrences: [free(TIME_A, '2026-11-18')],
      },
    });
    await booking.bookOnTime(tx, PICK);
    expect(journal).toContain(`lock slots ${[ENROLLMENT_SLOT, TUESDAY_SLOT].join(',')}`);
  });
});

// 004:T111 (SRS DEC-194): a booking tells both parties, the session the make-up, on its transaction,
// the push sent once it has committed.
describe('the pushes of a booking (T111)', () => {
  /** The writer as a booking sees it: refused without the transaction's after-commit list. */
  function recorder() {
    const recorded: unknown[] = [];
    const sent: string[] = [];
    return {
      recorded,
      sent,
      notices: {
        record: async (on: Transaction, notice: { readonly userId: string }) => {
          const list = publisherOn(on);
          if (list?.afterCommitDo === undefined) throw new Error('no after-commit list bound');
          recorded.push(notice);
          list.afterCommitDo(() => void sent.push(notice.userId));
        },
      },
    };
  }
  const toldOf = (userId: string) => ({
    userId,
    type: 'makeup_booked',
    payload: { sessionId: MAKEUP, enrollmentId: ENROLLMENT },
  });

  it('a proposal booked: makeup_booked to both, sent after the commit', async () => {
    const { recorded, sent, notices } = recorder();
    const { booking } = world({ first: remedyIn('proposed'), notices });
    await booking.run(PROPOSAL, async (on) => {
      await booking.bookOn(on, PROPOSAL);
      expect(sent).toEqual([]);
    });
    expect(recorded).toEqual([toldOf(TEACHER), toldOf(STUDENT)]);
    expect(sent).toEqual([TEACHER, STUDENT]);
  });

  it('a transaction that fails after the booking sends none', async () => {
    const { sent, notices } = recorder();
    const { booking } = world({ first: remedyIn('proposed'), notices });
    await expect(
      booking.run(PROPOSAL, async (on) => {
        await booking.bookOn(on, PROPOSAL);
        throw new Error('probe: after the booking');
      }),
    ).rejects.toThrow('probe');
    expect(sent).toEqual([]);
  });

  it('a refused booking records none', async () => {
    const { recorded, notices } = recorder();
    const { booking } = world({ first: remedyIn('booked'), notices });
    await refusalOf(booking.book(PROPOSAL));
    expect(recorded).toEqual([]);
  });
});
