// T049 — the lists (FR-390 to FR-393, FR-395) over a store faked in memory: what each list asks of
// the owners' entries and what it answers. The queries themselves, ownership against real rows and
// the folded search run on the database in `tests/db-integrity/enrollment-lists.spec.ts`.
//
//   - the student's active tab is ordered by next session, those with none after, newest first,
//     in one page; the ended tab pages by enrollment id, a cursor while more remain;
//   - upcoming, completed and remaining are derived from the sessions (FR-392);
//   - the teacher's search folds the student's name through the kernel's query over the tab's own
//     students only, in both tabs (FR-391);
//   - a detail that is not the caller's answers NOT_FOUND;
//   - «اليوم» is the teacher's local day in the teacher's zone (FR-393);
//   - every session carries its id (004:T020, FR-495: the phone opens its pre-session screen), its
//     local date, local start, zone, instants and status, a disputed one `disputed` with no frozen
//     outcome beside it (R-308);
//   - a party absent from identity's names (a deleted account) is answered deleted, with no name
//     and the deprecated name empty, on every list and detail (T007, FR-426);
//   - the teacher's student carries the student's user id, a deleted student's too, on «طلابي»,
//     the enrollment and «اليوم» (005:T021, Q-T4 (a));
//   - every session carries `pendingCancellation`, sessions' read of its sessions at the read's
//     instant (004:T021, FR-456, FR-495; contracts/app-surface.md, "Phase 2's lists");
//   - every session carries `disputed`, its status `disputed` (004:T026, FR-473, FR-495);
//   - each detail carries `ijazahRequest`, the enrollment's latest ijazah request read through
//     booking's port `EnrollmentIjazahRequests` in one call (005:T006, FR-608; the note under T006,
//     Q4 (a), Q-A3 (a)): the reason to the teacher only, null without a request; a revoked
//     ijazah's `revoked: true` to both parties (005:T010, Q-E2 (a); #146 Saif r1, Major 1).
import { addMinutes } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type {
  EnrollmentIjazahRequest,
  EnrollmentProgramme,
  ListedSession,
} from '@ijazah/contracts';

import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { EnrollmentCase } from '../moderation/index.js';
import type { DaySession, EnrollmentSessionRow, WindowDays } from '../sessions/index.js';
import {
  createEnrollmentListServices,
  type EnrollmentListsStore,
  type HomeProgrammeRow,
  type OpenTimeRequestRow,
  studentHomeOf,
  type ListedEnrollmentRow,
  type ListParty,
  programmeMarkersOver,
  studentEnrollmentOf,
  studentEnrollmentsOf,
  type WaitingClaim,
  teacherStudentOf,
  teacherHomeOf,
  teacherStudentsOf,
  teacherTodayOf,
} from './enrollment-lists.service.js';

const tx = {} as Transaction;
const NOW = new Date('2026-11-10T12:00:00Z');
const CLOCK = { now: NOW, pageSize: 2 };
/** 004:T074: both restore windows, 14 days, as the seed holds them (T069). */
const WINDOWS: WindowDays = async () => 14;

const STUDENT = '0199d0a0-0000-7000-8000-0000000000a1';
const OTHER_STUDENT = '0199d0a0-0000-7000-8000-0000000000a2';
const TEACHER = '0199d0a0-0000-7000-8000-0000000000b1';
const SUBJECT = '0199d0a0-0000-7000-8000-0000000000c1';
const E1 = '0199d0a0-0000-7000-8000-0000000000e1';
const E2 = '0199d0a0-0000-7000-8000-0000000000e2';
/** 003:T135: the package an enrollment was bought from; another for the second enrollment's cases. */
const PACKAGE = '0199d0a0-0000-7000-8000-0000000000f1';
const OTHER_PACKAGE = '0199d0a0-0000-7000-8000-0000000000f2';
const HAFS = {
  id: '01a1231c-0000-7000-8000-000000000210',
  nameAr: 'حفص عن عاصم',
  nameEn: 'Hafs from Asim',
};
const E3 = '0199d0a0-0000-7000-8000-0000000000e3';
const E4 = '0199d0a0-0000-7000-8000-0000000000e4';

const subject = { id: SUBJECT, nameAr: 'حفظ القرآن', nameEn: 'Quran memorisation' };

function row(id: string, overrides: Partial<ListedEnrollmentRow> = {}): ListedEnrollmentRow {
  return {
    id,
    studentUserId: STUDENT,
    teacherUserId: TEACHER,
    status: 'confirmed',
    // 003:T135 (rule d): the package, for the riwaya of the ijazah it names.
    packageId: PACKAGE,
    snapshotSubjectId: SUBJECT,
    snapshotTrack: 'recitation',
    snapshotSessionCount: 4,
    snapshotDurationMinutes: 60,
    // 004:T074: the closing's reason and its release, read for `paused`.
    cancellationReason: null,
    slotReleasedAt: null,
    // 004:T082: a direct end's reason, answered as `endedByAdmin`.
    adminEndReason: null,
    // 004:T098: no programme, so a ban's closing is paused while held.
    programme: null,
    ...overrides,
  };
}

/** A session's id, by its start: one per session of the spec. */
const sessionIdOf = (startsAt: string): string =>
  `0199d0a0-0000-7000-8000-${startsAt.slice(5, 16).replace(/D/g, '').padStart(12, '0')}`;

function session(
  sequenceNumber: number,
  startsAt: string,
  status: EnrollmentSessionRow['status'] = 'scheduled',
  values: Partial<EnrollmentSessionRow> = {},
): EnrollmentSessionRow {
  return {
    id: sessionIdOf(startsAt),
    sequenceNumber,
    localDate: startsAt.slice(0, 10),
    startTimeLocal: '14:00:00',
    timezone: 'Africa/Cairo',
    startsAt: new Date(startsAt),
    endsAt: new Date(addMinutes(new Date(startsAt), 60)),
    status,
    ...values,
  };
}

const LISTED = {
  sessionId: sessionIdOf('2026-11-17T12:00:00Z'),
  sequenceNumber: 2,
  localDate: '2026-11-17',
  startTimeLocal: '14:00',
  timezone: 'Africa/Cairo',
  startsAt: '2026-11-17T12:00:00.000Z',
  endsAt: '2026-11-17T13:00:00.000Z',
  status: 'scheduled',
  pendingCancellation: false,
  disputed: false,
  // 003:T140 B5: a scheduled session does not count.
  counts: false,
};

/** A live party's name as every list answers it (T007, FR-426): both fields, not deleted. */
const named = (name: string) => ({ displayName: name, displayNameOrNull: name, deleted: false });

/** A deleted party (T007, FR-426): no name, deleted, the deprecated field empty for an older phone. */
const DELETED = { displayName: '', displayNameOrNull: null, deleted: true };

/** The teacher's student (005:T021, Q-T4 (a)): the student's user id beside the name, deleted too. */
const studentOf = (studentId: string, name: string | null) => ({
  studentId,
  ...(name === null ? DELETED : named(name)),
});

interface Asked {
  readonly ended: { party: ListParty; page: unknown }[];
  readonly listed: { enrollmentId: string; party: ListParty }[];
  readonly prefix: { candidates: readonly string[]; typed: string }[];
  readonly day: { teacherUserId: string; from: string; to: string }[];
  /** 004:T021: the sessions and the instant `pendingCancellation` was read for. */
  readonly pending: { sessionIds: readonly string[]; at: string }[];
  /** 004:T074: each read of the cases, by the enrollments asked. */
  readonly cases: (readonly string[])[];
  /** 005:T006: each read of the ijazah requests, by the enrollments asked. */
  readonly ijazahRequests: (readonly string[])[];
  /** 006:T019, T020: each read of the programmes' markers, by the enrollments asked. */
  readonly programmes: (readonly string[])[];
  /** 006:T029 (Q-p9 (a)): each read of the agreed claims, by the enrollments asked. */
  readonly agreed: (readonly string[])[];
  /** 003:T135: each read of the packages' riwayas, by the packages asked. */
  readonly riwayas: (readonly string[])[];
  /** 003:T137: each read of the open weekly-time changes, by the enrollments and the sender asked. */
  readonly timeRequests: { enrollmentIds: readonly string[]; sentBy: string }[];
  /** 003:T137: each read of the students' active enrollments, by the student asked. */
  readonly activeOf: string[];
  /** R3 integration (Q-D1 (a)): each read of the months to pay by hand, by the enrollments asked. */
  readonly monthPayments: (readonly string[])[];
}

function storeOf(
  data: {
    active?: readonly ListedEnrollmentRow[];
    ended?: readonly ListedEnrollmentRow[];
    endedStudents?: readonly string[];
    listed?: ListedEnrollmentRow | null;
    sessions?: Record<string, readonly EnrollmentSessionRow[]>;
    day?: readonly DaySession[];
    names?: Record<string, string>;
    /** 005:T044: the accounts of the other gender than the reader's (an administrator's correction). */
    otherGender?: readonly string[];
    matches?: readonly string[];
    timezone?: string | null;
    /** 004:T021: the session ids with a request pending. */
    pending?: readonly string[];
    /** 004:T028: each session's remedy status. */
    remedies?: Record<string, 'awaiting_choice' | 'proposed' | 'frozen' | 'booked'>;
    /** 003:T112: each session's postponement, as sessions' entry answers it. */
    postponements?: Record<string, NonNullable<ListedSession['postponement']>>;
    /** 004:T060: the enrollments whose complaint is open. */
    complaints?: readonly string[];
    /** 004:T074: each enrollment's compensation cases, newest first (moderation's). */
    cases?: Record<string, readonly EnrollmentCase[]>;
    /** 005:T006: each enrollment's latest ijazah request (certification's, through the port). */
    ijazahRequests?: Record<string, EnrollmentIjazahRequest>;
    /** 005:T047: the student's oldest request waiting for their name (certification's). */
    awaitingName?: { readonly enrollmentId: string; readonly teacherUserId: string };
    /** 006:T019, T020: each programme's marker, as booking's composed entry answers it. */
    programmes?: Record<string, EnrollmentProgramme>;
    /** 006:T029 (Q-p9 (a)): the sessions whose «did not happen» claim was agreed. */
    agreed?: readonly string[];
    /** 003:T135: the riwaya of the approved ijazah each package names, as catalog answers it. */
    riwayas?: Record<string, typeof HAFS>;
    /** 003:T137: each programme's state, deadlines and assessment, as booking's rows hold them. */
    homeProgrammes?: Record<string, HomeProgrammeRow>;
    /** 003:T137: the open weekly-time changes, each with its sender. */
    timeRequests?: readonly (OpenTimeRequestRow & { sentBy: 'student' | 'teacher' })[];
    /** 003:T137: who asked to move each session with a request pending. */
    requesters?: Record<string, string>;
    /** R3 integration (004:T090's lapse): each pending request's new time, when one is chosen. */
    requestedTimes?: Record<string, { readonly startsAt: Date; readonly timezone: string }>;
    /** 003:T137: when each remedy's choice closes. */
    choiceCloses?: Record<string, Date>;
    /** R3 integration (Q-D1 (a)): each month open to pay by hand now, by its due point. */
    monthPayments?: Record<string, Date>;
    /** 004:T106: the «did not happen» claims not answered, as booking's columns hold them. */
    claims?: readonly WaitingClaim[];
  } = {},
): { store: EnrollmentListsStore; asked: Asked } {
  const asked: Asked = {
    ended: [],
    listed: [],
    prefix: [],
    day: [],
    pending: [],
    cases: [],
    ijazahRequests: [],
    programmes: [],
    agreed: [],
    riwayas: [],
    timeRequests: [],
    activeOf: [],
    monthPayments: [],
  };
  const store: EnrollmentListsStore = {
    activeOfStudent: async (_tx, studentUserId) => {
      asked.activeOf.push(studentUserId);
      return data.active ?? [];
    },
    activeOfTeacher: async () => data.active ?? [],
    endedPage: async (_tx, party, page) => {
      asked.ended.push({ party, page });
      return data.ended ?? [];
    },
    endedStudentIdsOf: async () => data.endedStudents ?? [],
    listedOf: async (_tx, enrollmentId, party) => {
      asked.listed.push({ enrollmentId, party });
      return data.listed ?? null;
    },
    teacherEnrollmentsAmong: async (_tx, _teacher, ids) =>
      (data.active ?? []).filter(({ id }) => ids.includes(id)),
    sessionsOf: async (_tx, ids) =>
      new Map(ids.flatMap((id) => (data.sessions?.[id] ? [[id, data.sessions[id]]] : []))),
    teacherDay: async (_tx, teacherUserId, window) => {
      asked.day.push({
        teacherUserId,
        from: window.from.toISOString(),
        to: window.to.toISOString(),
      });
      return data.day ?? [];
    },
    namesOf: async (_tx, ids) =>
      new Map(ids.flatMap((id) => (data.names?.[id] ? [[id, data.names[id]]] : []))),
    // 005:T044: one gender; the other is the database's (`programme-pair.spec.ts`).
    otherGenderAmong: async (_tx, _userId, otherIds) =>
      new Set(otherIds.filter((id) => (data.otherGender ?? []).includes(id))),
    subjectsOf: async (_tx, ids) => new Map(ids.map((id) => [id, { ...subject, id }])),
    namePrefixMatches: async (_tx, candidates, typed) => {
      asked.prefix.push({ candidates, typed });
      return data.matches ?? [];
    },
    timezoneOf: async () => (data.timezone === undefined ? 'Africa/Cairo' : data.timezone),
    pendingCancellationsOf: async (_tx, sessionIds, at) => {
      asked.pending.push({ sessionIds, at: at.toISOString() });
      return new Set(sessionIds.filter((id) => (data.pending ?? []).includes(id)));
    },
    remedyStatusesOf: async (_tx, sessionIds) =>
      new Map(
        sessionIds.flatMap((id) => {
          const status = data.remedies?.[id];
          return status === undefined ? [] : [[id, status] as const];
        }),
      ),
    // 003:T112.
    postponementsOf: async (_tx, sessionIds) =>
      new Map(
        sessionIds.flatMap((id) => {
          const postponement = data.postponements?.[id];
          return postponement === undefined ? [] : [[id, postponement] as const];
        }),
      ),
    // 004:T060.
    complaintOpenOf: async (_tx, enrollmentId) => (data.complaints ?? []).includes(enrollmentId),
    // 004:T074.
    casesAmong: async (_tx, enrollmentIds) => {
      asked.cases.push(enrollmentIds);
      return new Map(enrollmentIds.map((id) => [id, [...(data.cases?.[id] ?? [])]]));
    },
    // 005:T006.
    ijazahRequestsOf: async (_tx, enrollmentIds) => {
      asked.ijazahRequests.push(enrollmentIds);
      return new Map(
        enrollmentIds.flatMap((id) => {
          const request = data.ijazahRequests?.[id];
          return request === undefined ? [] : [[id, request] as const];
        }),
      );
    },
    // 005:T047.
    awaitingNameOf: async (_tx, studentUserId) => {
      expect(studentUserId).toBe(STUDENT);
      return data.awaitingName ?? null;
    },
    // 006:T029 (Q-p9 (a)).
    notHeldAgreedAmong: async (_tx, enrollmentIds) => {
      asked.agreed.push(enrollmentIds);
      return new Set(data.agreed ?? []);
    },
    // 003:T135.
    packageRiwayasOf: async (_tx, packageIds) => {
      asked.riwayas.push(packageIds);
      return new Map(
        packageIds.flatMap((id) => {
          const riwaya = data.riwayas?.[id];
          return riwaya === undefined ? [] : [[id, riwaya] as const];
        }),
      );
    },
    // 006:T019, T020.
    programmesOf: async (_tx, enrollmentIds) => {
      asked.programmes.push(enrollmentIds);
      return new Map(
        enrollmentIds.flatMap((id) => {
          const marker = data.programmes?.[id];
          return marker === undefined ? [] : [[id, marker] as const];
        }),
      );
    },
    // 003:T137.
    homeProgrammesOf: async (_tx, enrollmentIds) =>
      new Map(
        enrollmentIds.flatMap((id) => {
          const programme = data.homeProgrammes?.[id];
          return programme === undefined ? [] : [[id, programme] as const];
        }),
      ),
    openTimeRequestsOf: async (_tx, enrollmentIds, sentBy) => {
      asked.timeRequests.push({ enrollmentIds, sentBy });
      return (data.timeRequests ?? [])
        .filter((one) => one.sentBy === sentBy && enrollmentIds.includes(one.enrollmentId))
        .map(({ id, enrollmentId, answerDueAt }) => ({ id, enrollmentId, answerDueAt }));
    },
    pendingRequestsOf: async (_tx, sessionIds) =>
      new Map(
        sessionIds.flatMap((id) => {
          const requestedByUserId = data.requesters?.[id];
          const requested = data.requestedTimes?.[id] ?? null;
          return requestedByUserId === undefined
            ? []
            : [[id, { requestedByUserId, requested }] as const];
        }),
      ),
    remedyDeadlinesOf: async (_tx, sessionIds) =>
      new Map(
        sessionIds.flatMap((id) => {
          const closes = data.choiceCloses?.[id];
          return closes === undefined ? [] : [[id, closes] as const];
        }),
      ),
    // 004:T106: of the enrollments asked, that party's claims not answered.
    claimsWaitingOf: async (_tx, enrollmentIds, by) =>
      (data.claims ?? []).filter(
        ({ enrollmentId, claim }) => enrollmentIds.includes(enrollmentId) && claim.by === by,
      ),
    // R3 integration (Q-D1 (a)): the months to pay by hand, by programmes' own rule.
    monthPaymentsOf: async (_tx, enrollmentIds) => {
      asked.monthPayments.push(enrollmentIds);
      return new Map(
        enrollmentIds.flatMap((id) => {
          const due = data.monthPayments?.[id];
          return due === undefined ? [] : [[id, due] as const];
        }),
      );
    },
  };
  return { store, asked };
}

describe('the student’s enrollments (FR-390, FR-392)', () => {
  it('orders the active tab by next session, those with none after it, newest first, in one page', async () => {
    const { store, asked } = storeOf({
      active: [
        row(E1),
        row(E2, { status: 'pending_payment' }),
        row(E3),
        row(E4, { status: 'pending_payment' }),
      ],
      sessions: {
        [E1]: [session(1, '2026-11-24T12:00:00Z')],
        [E3]: [session(1, '2026-11-12T12:00:00Z')],
      },
      names: { [TEACHER]: 'أحمد سالم' },
    });
    const answer = await studentEnrollmentsOf(
      tx,
      store,
      STUDENT,
      { tab: 'active' },
      CLOCK,
      WINDOWS,
    );
    expect(answer.items.map(({ enrollmentId }) => enrollmentId)).toEqual([E3, E1, E4, E2]);
    expect(answer.nextCursor).toBeUndefined();
    expect(asked.ended).toEqual([]);
  });

  it('answers each item with its teacher, its package line, its status, its sessions and its derived counts', async () => {
    const { store } = storeOf({
      active: [row(E1)],
      sessions: {
        [E1]: [
          session(1, '2026-11-10T09:00:00Z', 'done'),
          session(2, '2026-11-17T12:00:00Z'),
          session(3, '2026-11-24T12:00:00Z'),
          session(4, '2026-12-01T12:00:00Z'),
        ],
      },
      names: { [TEACHER]: 'أحمد سالم' },
    });
    const [item] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'active' }, CLOCK, WINDOWS)
    ).items;
    expect(item).toEqual({
      enrollmentId: E1,
      teacher: { teacherId: TEACHER, ...named('أحمد سالم') },
      summary: { subject, track: 'recitation', sessionCount: 4, sessionDurationMinutes: 60 },
      status: 'confirmed',
      next: LISTED,
      last: {
        ...LISTED,
        sessionId: sessionIdOf('2026-12-01T12:00:00Z'),
        sequenceNumber: 4,
        localDate: '2026-12-01',
        startsAt: '2026-12-01T12:00:00.000Z',
        endsAt: '2026-12-01T13:00:00.000Z',
      },
      upcoming: 3,
      completed: 1,
      remaining: 3,
      paused: false,
    });
  });

  it('006:T005 (U-8): answers a one-session assessment as one of one, its 30 minutes, once delivered', async () => {
    const { store } = storeOf({
      active: [
        row(E1, {
          snapshotSessionCount: 1,
          snapshotDurationMinutes: 30,
          snapshotTrack: 'ijazah_track',
        }),
      ],
      sessions: { [E1]: [session(1, '2026-11-10T09:00:00Z', 'done')] },
      names: { [TEACHER]: 'أحمد سالم' },
    });
    const [item] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'active' }, CLOCK, WINDOWS)
    ).items;
    expect(item).toMatchObject({
      summary: { track: 'ijazah_track', sessionCount: 1, sessionDurationMinutes: 30 },
      upcoming: 0,
      completed: 1,
      remaining: 0,
    });
  });

  it('answers an enrollment awaiting payment with no session and the whole package remaining', async () => {
    const { store } = storeOf({
      active: [row(E1, { status: 'pending_payment' })],
      names: { [TEACHER]: 'أحمد سالم' },
    });
    const [item] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'active' }, CLOCK, WINDOWS)
    ).items;
    expect(item).toMatchObject({
      status: 'pending_payment',
      upcoming: 0,
      completed: 0,
      remaining: 4,
    });
    expect(item).not.toHaveProperty('next');
    expect(item).not.toHaveProperty('last');
  });

  it('pages the ended tab by enrollment id after the cursor, one row more than the page to know more remain', async () => {
    const { store, asked } = storeOf({
      ended: [row(E4, { status: 'completed' }), row(E3, { status: 'completed' }), row(E2)],
    });
    const answer = await studentEnrollmentsOf(
      tx,
      store,
      STUDENT,
      { tab: 'ended', cursor: E1 },
      CLOCK,
      WINDOWS,
    );
    expect(asked.ended).toEqual([
      { party: { studentUserId: STUDENT }, page: { after: E1, limit: 3 } },
    ]);
    expect(answer.items.map(({ enrollmentId }) => enrollmentId)).toEqual([E4, E3]);
    expect(answer.nextCursor).toBe(E3);
  });

  // 006:T052 (SRS DEC-146; FR-803): «احجز مجددًا مع الشيخ», one answer for the whole page.
  describe('whether booking again is open, on the ended items (006:T052, FR-803)', () => {
    const OTHER_TEACHER = '0199d0a0-0000-7000-8000-00000000f0f0';
    const ended = [
      row(E4, { status: 'completed' }),
      row(E3, { status: 'cancelled', teacherUserId: OTHER_TEACHER, snapshotTrack: 'ijazah_track' }),
      row(E2, { status: 'completed' }),
    ];

    it('asks once for the pairs of the page shown, and answers each item its own', async () => {
      const { store } = storeOf({ ended });
      const asked: unknown[] = [];
      const answer = await studentEnrollmentsOf(
        tx,
        store,
        STUDENT,
        { tab: 'ended' },
        CLOCK,
        WINDOWS,
        async (_tx, pairs) => {
          asked.push(pairs);
          return { has: ({ teacherUserId }) => teacherUserId === OTHER_TEACHER };
        },
      );
      // The page's two, never the row read only to know more remain.
      expect(asked).toEqual([
        [
          { teacherUserId: TEACHER, track: 'recitation' },
          { teacherUserId: OTHER_TEACHER, track: 'ijazah_track' },
        ],
      ]);
      expect(answer.items.map(({ bookAgainOpen }) => bookAgainOpen)).toEqual([false, true]);
    });

    it('is absent on the active tab, where nothing is asked, and where no rule was given', async () => {
      const { store } = storeOf({ active: [row(E1)], ended });
      const never = async () => {
        throw new Error('asked');
      };
      const active = await studentEnrollmentsOf(
        tx,
        store,
        STUDENT,
        { tab: 'active' },
        CLOCK,
        WINDOWS,
        never,
      );
      expect(active.items[0]).not.toHaveProperty('bookAgainOpen');
      const without = await studentEnrollmentsOf(
        tx,
        store,
        STUDENT,
        { tab: 'ended' },
        CLOCK,
        WINDOWS,
      );
      expect(without.items[0]).not.toHaveProperty('bookAgainOpen');
    });
  });

  it('writes no cursor on the last page of the ended tab', async () => {
    const { store } = storeOf({ ended: [row(E4, { status: 'terminated_no_show' })] });
    const answer = await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'ended' }, CLOCK, WINDOWS);
    expect(answer.items).toHaveLength(1);
    expect(answer.nextCursor).toBeUndefined();
  });

  // T007 (FR-426): a deleted account is absent from identity's names (its name erased, its row
  // left out by the client's extension), and the item says so, for the phone's stand-in.
  it('answers a deleted teacher deleted, with no name, the deprecated name empty, in both tabs', async () => {
    const { store } = storeOf({ active: [row(E1)], ended: [row(E2, { status: 'completed' })] });
    const [active] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'active' }, CLOCK, WINDOWS)
    ).items;
    expect(active?.teacher).toEqual({ teacherId: TEACHER, ...DELETED });
    const [ended] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'ended' }, CLOCK, WINDOWS)
    ).items;
    expect(ended?.teacher).toEqual({ teacherId: TEACHER, ...DELETED });
  });

  it('answers a deleted teacher deleted on the enrollment’s detail', async () => {
    const { store } = storeOf({ listed: row(E1) });
    const answer = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    expect(answer.teacher).toEqual({ teacherId: TEACHER, ...DELETED });
  });

  it('answers the student’s own enrollment with every session, asking for it as the student’s', async () => {
    const sessions = [
      session(1, '2026-11-10T09:00:00Z', 'done'),
      session(2, '2026-11-17T12:00:00Z'),
    ];
    const { store, asked } = storeOf({
      listed: row(E1),
      sessions: { [E1]: sessions },
      names: { [TEACHER]: 'أحمد سالم' },
    });
    const answer = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    expect(asked.listed).toEqual([{ enrollmentId: E1, party: { studentUserId: STUDENT } }]);
    expect(answer.sessions.map(({ sequenceNumber, status }) => [sequenceNumber, status])).toEqual([
      [1, 'done'],
      [2, 'scheduled'],
    ]);
    expect(answer.next).toEqual(LISTED);
  });

  it('answers each session by its id, a disputed one `disputed` with no frozen outcome (004:T020, R-308)', async () => {
    const { store } = storeOf({
      listed: row(E1),
      sessions: {
        [E1]: [
          session(1, '2026-11-03T09:00:00Z', 'disputed', {
            outcomeUnderDispute: 'student_no_show',
          }),
          session(2, '2026-11-10T09:00:00Z', 'teacher_no_show'),
        ],
      },
      names: { [TEACHER]: 'أحمد سالم' },
    });
    const answer = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    expect(answer.sessions.map(({ sessionId, status }) => [sessionId, status])).toEqual([
      [sessionIdOf('2026-11-03T09:00:00Z'), 'disputed'],
      [sessionIdOf('2026-11-10T09:00:00Z'), 'teacher_no_show'],
    ]);
    expect(answer.sessions[0]).not.toHaveProperty('outcomeUnderDispute');
    const teacher = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E1 }, NOW, WINDOWS);
    expect(teacher.sessions.map(({ sessionId }) => sessionId)).toEqual(
      answer.sessions.map(({ sessionId }) => sessionId),
    );
    expect(teacher.sessions[0]).not.toHaveProperty('outcomeUnderDispute');
  });

  it('answers NOT_FOUND for an enrollment that is not the student’s, or none', async () => {
    const { store } = storeOf({ listed: null });
    await expect(
      studentEnrollmentOf(tx, store, STUDENT, { enrollmentId: E2 }, NOW, WINDOWS),
    ).rejects.toEqual(new DomainError('NOT_FOUND'));
  });
});

describe('the teacher’s students (FR-391, FR-392, FR-395)', () => {
  const NAMES = { [STUDENT]: 'يوسف علي', [OTHER_STUDENT]: 'زياد حسن' };

  it('answers the active tab by next session, each named by the student’s display name alone', async () => {
    const { store, asked } = storeOf({
      active: [row(E1), row(E2, { studentUserId: OTHER_STUDENT })],
      sessions: {
        [E1]: [session(1, '2026-11-24T12:00:00Z')],
        [E2]: [session(1, '2026-11-12T12:00:00Z')],
      },
      names: NAMES,
    });
    const answer = await teacherStudentsOf(tx, store, TEACHER, { tab: 'active' }, CLOCK, WINDOWS);
    expect(answer.items.map(({ enrollmentId, student }) => [enrollmentId, student])).toEqual([
      [E2, studentOf(OTHER_STUDENT, 'زياد حسن')],
      [E1, studentOf(STUDENT, 'يوسف علي')],
    ]);
    expect(asked.prefix).toEqual([]);
    expect(Object.keys(answer.items[0] ?? {})).not.toContain('teacher');
  });

  it('narrows the active tab by the student’s name, folded by the kernel over the tab’s own students', async () => {
    const { store, asked } = storeOf({
      active: [row(E1), row(E2, { studentUserId: OTHER_STUDENT }), row(E3)],
      names: NAMES,
      matches: [STUDENT],
    });
    const answer = await teacherStudentsOf(
      tx,
      store,
      TEACHER,
      { tab: 'active', query: 'يوس' },
      CLOCK,
      WINDOWS,
    );
    expect(asked.prefix).toEqual([{ candidates: [STUDENT, OTHER_STUDENT], typed: 'يوس' }]);
    expect(answer.items.map(({ enrollmentId }) => enrollmentId).sort()).toEqual([E1, E3]);
  });

  it('narrows the ended tab by the student’s name over the tab’s own students, then pages', async () => {
    const { store, asked } = storeOf({
      endedStudents: [STUDENT, OTHER_STUDENT],
      matches: [OTHER_STUDENT],
      ended: [row(E2, { studentUserId: OTHER_STUDENT, status: 'completed' })],
      names: NAMES,
    });
    const answer = await teacherStudentsOf(
      tx,
      store,
      TEACHER,
      { tab: 'ended', query: 'زي', cursor: E4 },
      CLOCK,
      WINDOWS,
    );
    expect(asked.prefix).toEqual([{ candidates: [STUDENT, OTHER_STUDENT], typed: 'زي' }]);
    expect(asked.ended).toEqual([
      {
        party: { teacherUserId: TEACHER },
        page: { after: E4, limit: 3, studentUserIds: [OTHER_STUDENT] },
      },
    ]);
    expect(answer.items.map(({ enrollmentId }) => enrollmentId)).toEqual([E2]);
  });

  it('answers an empty ended tab, reading no page, when no student’s name matches', async () => {
    const { store, asked } = storeOf({ endedStudents: [STUDENT], matches: [] });
    const answer = await teacherStudentsOf(
      tx,
      store,
      TEACHER,
      { tab: 'ended', query: 'س' },
      CLOCK,
      WINDOWS,
    );
    expect(answer).toEqual({ items: [] });
    expect(asked.ended).toEqual([]);
  });

  it('answers the teacher’s own enrollment with every session, asking for it as the teacher’s', async () => {
    const { store, asked } = storeOf({
      listed: row(E1),
      sessions: { [E1]: [session(1, '2026-11-17T12:00:00Z')] },
      names: NAMES,
    });
    const answer = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E1 }, NOW, WINDOWS);
    expect(asked.listed).toEqual([{ enrollmentId: E1, party: { teacherUserId: TEACHER } }]);
    expect(answer.student).toEqual(studentOf(STUDENT, 'يوسف علي'));
    expect(answer.sessions).toHaveLength(1);
  });

  // T007 (FR-426): a deleted student, in either tab and on the detail.
  it('answers a deleted student deleted, with no name, the deprecated name empty, in both tabs and the detail', async () => {
    const { store } = storeOf({
      active: [row(E1), row(E2, { studentUserId: OTHER_STUDENT })],
      ended: [row(E3, { studentUserId: OTHER_STUDENT, status: 'completed' })],
      listed: row(E2, { studentUserId: OTHER_STUDENT }),
      names: { [STUDENT]: 'يوسف علي' },
    });
    const active = await teacherStudentsOf(tx, store, TEACHER, { tab: 'active' }, CLOCK, WINDOWS);
    expect(
      Object.fromEntries(active.items.map(({ enrollmentId, student }) => [enrollmentId, student])),
    ).toEqual({ [E1]: studentOf(STUDENT, 'يوسف علي'), [E2]: studentOf(OTHER_STUDENT, null) });
    const ended = await teacherStudentsOf(tx, store, TEACHER, { tab: 'ended' }, CLOCK, WINDOWS);
    expect(ended.items.map(({ student }) => student)).toEqual([studentOf(OTHER_STUDENT, null)]);
    const detail = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E2 }, NOW, WINDOWS);
    expect(detail.student).toEqual(studentOf(OTHER_STUDENT, null));
  });

  it('answers NOT_FOUND for an enrollment that is not the teacher’s', async () => {
    const { store } = storeOf({ listed: null });
    await expect(
      teacherStudentOf(tx, store, TEACHER, { enrollmentId: E2 }, NOW, WINDOWS),
    ).rejects.toEqual(new DomainError('NOT_FOUND'));
  });
});

// 003:T135 (FR-358 as amended; the owner's «أ», 2026-12-14): each line names the riwaya of the approved
// ijazah its package names, read once per list for every package in it.
describe('the package line’s riwaya (003:T135)', () => {
  const twoPackages = () => ({
    active: [row(E1), row(E2, { packageId: OTHER_PACKAGE, studentUserId: OTHER_STUDENT })],
    riwayas: { [PACKAGE]: HAFS },
  });

  it('answers the riwaya on the student’s list item, one batched read, and none on a package naming none', async () => {
    const { store, asked } = storeOf(twoPackages());
    const { items } = await studentEnrollmentsOf(
      tx,
      store,
      STUDENT,
      { tab: 'active' },
      CLOCK,
      WINDOWS,
    );
    expect(items.map(({ enrollmentId, summary }) => [enrollmentId, summary.riwaya])).toEqual(
      expect.arrayContaining([
        [E1, HAFS],
        [E2, undefined],
      ]),
    );
    expect('riwaya' in (items.find(({ enrollmentId }) => enrollmentId === E2)?.summary ?? {})).toBe(
      false,
    );
    expect(asked.riwayas.map((ids) => [...ids].sort())).toEqual([[PACKAGE, OTHER_PACKAGE].sort()]);
  });

  it('answers the riwaya on the teacher’s detail and day', async () => {
    const detail = storeOf({ listed: row(E1), riwayas: { [PACKAGE]: HAFS } });
    const answer = await teacherStudentOf(
      tx,
      detail.store,
      TEACHER,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    expect(answer.summary.riwaya).toEqual(HAFS);
    const day = storeOf({
      ...twoPackages(),
      day: [
        { enrollmentId: E1, ...session(1, '2026-11-10T13:00:00Z') },
        { enrollmentId: E2, ...session(1, '2026-11-10T15:00:00Z') },
      ],
    });
    const today = await teacherTodayOf(tx, day.store, TEACHER, NOW, WINDOWS);
    expect(
      today.sessions.map(({ enrollmentId, summary }) => [enrollmentId, summary.riwaya]),
    ).toEqual([
      [E1, HAFS],
      [E2, undefined],
    ]);
    expect(day.asked.riwayas).toHaveLength(1);
  });
});

describe('«اليوم» (FR-391, FR-393)', () => {
  it('reads the teacher’s local day in the teacher’s zone: Cairo’s 9 November at 00:30 local', async () => {
    const lateEvening = new Date('2026-11-08T22:30:00Z');
    const day: DaySession[] = [
      { enrollmentId: E1, ...session(3, '2026-11-09T07:00:00Z') },
      { enrollmentId: E2, ...session(1, '2026-11-09T09:00:00Z', 'done') },
    ];
    const { store, asked } = storeOf({
      active: [row(E1), row(E2, { studentUserId: OTHER_STUDENT })],
      day,
      names: { [STUDENT]: 'يوسف علي', [OTHER_STUDENT]: 'زياد حسن' },
    });
    const answer = await teacherTodayOf(tx, store, TEACHER, lateEvening, WINDOWS);
    expect(asked.day).toEqual([
      { teacherUserId: TEACHER, from: '2026-11-08T22:00:00.000Z', to: '2026-11-09T22:00:00.000Z' },
    ]);
    expect(answer.localDate).toBe('2026-11-09');
    expect(answer.timezone).toBe('Africa/Cairo');
    expect(
      answer.sessions.map((one) => [one.enrollmentId, one.student, one.sequenceNumber, one.status]),
    ).toEqual([
      [E1, studentOf(STUDENT, 'يوسف علي'), 3, 'scheduled'],
      [E2, studentOf(OTHER_STUDENT, 'زياد حسن'), 1, 'done'],
    ]);
    expect(answer.sessions.map(({ sessionId }) => sessionId)).toEqual([
      sessionIdOf('2026-11-09T07:00:00Z'),
      sessionIdOf('2026-11-09T09:00:00Z'),
    ]);
    expect(answer.sessions[0]).toMatchObject({
      localDate: '2026-11-09',
      startTimeLocal: '14:00',
      startsAt: '2026-11-09T07:00:00.000Z',
      summary: { subject, track: 'recitation', sessionCount: 4, sessionDurationMinutes: 60 },
    });
  });

  it('answers a deleted student of the day deleted, with no name, the deprecated name empty (T007)', async () => {
    const { store } = storeOf({
      active: [row(E1, { studentUserId: OTHER_STUDENT })],
      day: [{ enrollmentId: E1, ...session(3, '2026-11-09T07:00:00Z') }],
    });
    const answer = await teacherTodayOf(
      tx,
      store,
      TEACHER,
      new Date('2026-11-09T06:00:00Z'),
      WINDOWS,
    );
    expect(answer.sessions.map(({ student }) => student)).toEqual([studentOf(OTHER_STUDENT, null)]);
  });

  it('reads the day in another zone the teacher lives by', async () => {
    const { store, asked } = storeOf({ timezone: 'America/New_York' });
    const answer = await teacherTodayOf(
      tx,
      store,
      TEACHER,
      new Date('2026-11-09T03:00:00Z'),
      WINDOWS,
    );
    expect(answer.localDate).toBe('2026-11-08');
    expect(asked.day[0]).toMatchObject({ from: '2026-11-08T05:00:00.000Z' });
  });
});

// 004:T021 (FR-456, FR-495; contracts/app-surface.md, "Phase 2's lists, widened additively"): each
// session's `pendingCancellation`, read from sessions' entry for the sessions the list answers, at
// the read's instant; sessions decides what is pending (a stored request, its session scheduled and
// not started).
describe('pendingCancellation (004:T021)', () => {
  const NEXT = session(2, '2026-11-17T12:00:00Z');
  const LATER = session(3, '2026-11-24T12:00:00Z');

  it('marks the student’s sessions with a request pending, in a list item and in a detail', async () => {
    const { store, asked } = storeOf({
      active: [row(E1)],
      listed: row(E1),
      sessions: { [E1]: [session(1, '2026-11-10T09:00:00Z', 'done'), NEXT, LATER] },
      names: { [TEACHER]: 'أحمد سالم' },
      pending: [NEXT.id],
    });
    const [item] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'active' }, CLOCK, WINDOWS)
    ).items;
    expect(item?.next).toEqual({ ...LISTED, pendingCancellation: true });
    expect(item?.last?.pendingCancellation).toBe(false);
    const detail = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    expect(detail.sessions.map(({ pendingCancellation }) => pendingCancellation)).toEqual([
      false,
      true,
      false,
    ]);
    expect(asked.pending).toEqual([
      {
        sessionIds: [sessionIdOf('2026-11-10T09:00:00Z'), NEXT.id, LATER.id],
        at: NOW.toISOString(),
      },
      {
        sessionIds: [sessionIdOf('2026-11-10T09:00:00Z'), NEXT.id, LATER.id],
        at: NOW.toISOString(),
      },
    ]);
  });

  it('marks the teacher’s students’ sessions and the day’s sessions', async () => {
    const { store } = storeOf({
      active: [row(E1)],
      listed: row(E1),
      sessions: { [E1]: [NEXT, LATER] },
      day: [{ enrollmentId: E1, ...NEXT }],
      names: { [STUDENT]: 'يوسف علي' },
      pending: [NEXT.id],
    });
    const [item] = (await teacherStudentsOf(tx, store, TEACHER, { tab: 'active' }, CLOCK, WINDOWS))
      .items;
    expect(item?.next?.pendingCancellation).toBe(true);
    const detail = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E1 }, NOW, WINDOWS);
    expect(detail.sessions.map(({ pendingCancellation }) => pendingCancellation)).toEqual([
      true,
      false,
    ]);
    const today = await teacherTodayOf(tx, store, TEACHER, NOW, WINDOWS);
    expect(today.sessions.map(({ pendingCancellation }) => pendingCancellation)).toEqual([true]);
  });

  it('answers false on every session when none has a request pending', async () => {
    const { store } = storeOf({
      listed: row(E1),
      sessions: { [E1]: [NEXT, LATER] },
      names: { [TEACHER]: 'أحمد سالم' },
    });
    const detail = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    expect(detail.sessions.every(({ pendingCancellation }) => !pendingCancellation)).toBe(true);
  });
});

// 004:T026 (FR-473, FR-495; contracts/app-surface.md, "Phase 2's lists, widened additively"): each
// session's `disputed`, its status `disputed` (sessions' `isDisputed`), joined at B37's integration.
describe('disputed (004:T026)', () => {
  it('marks a disputed session and no other: the next session in a list item, the student’s and the teacher’s details', async () => {
    const DISPUTED = session(1, '2026-11-10T09:00:00Z', 'disputed');
    const NEXT = session(2, '2026-11-17T12:00:00Z');
    const { store } = storeOf({
      active: [row(E1)],
      listed: row(E1),
      sessions: { [E1]: [DISPUTED, NEXT] },
      names: { [TEACHER]: 'أحمد سالم', [STUDENT]: 'يوسف علي' },
    });
    const [item] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'active' }, CLOCK, WINDOWS)
    ).items;
    expect(item?.next).toEqual(LISTED);
    const detail = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    expect(detail.sessions.map(({ disputed }) => disputed)).toEqual([true, false]);
    const taught = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E1 }, NOW, WINDOWS);
    expect(taught.sessions.map(({ disputed }) => disputed)).toEqual([true, false]);
  });
});

// The follow-up under 004:T021 (PR #131's review, round 2; the owner's decision of 2026-11-10): the
// lists read `pendingCancellation`, and `sessionProgress` beside it, at the database's clock on the
// read's transaction, as `sessions.get` and every decision path do, never the process clock: around
// the start, a list must not show pending what every path refuses `CANCELLATION_EXPIRED`.
describe('the lists’ instant is the database’s clock on the read’s transaction (004:T021’s follow-up)', () => {
  // A session starting long after the process clock; the database's clock is at its end, so it has
  // started (its request expired) and is over (no longer next).
  const STARTS = '2099-01-01T10:00:00Z';
  const AT_END = new Date('2099-01-01T11:00:00Z');
  const FAR = session(1, STARTS);

  function services() {
    const { store, asked } = storeOf({
      active: [row(E1)],
      listed: row(E1),
      sessions: { [E1]: [FAR] },
      day: [{ enrollmentId: E1, ...FAR }],
      names: { [TEACHER]: 'أحمد سالم', [STUDENT]: 'يوسف علي' },
      pending: [FAR.id],
    });
    const clocked: Transaction[] = [];
    const lists = createEnrollmentListServices({
      database: { $transaction: async (work: (tx: Transaction) => unknown) => work(tx) } as never,
      settings: { read: async (_key, schema) => schema.parse(2) },
      // 005:T006: the port, which these cases never reach (no detail is asked).
      ijazahRequests: { of: async () => new Map(), awaitingName: async () => null },
      clock: async (on: Transaction) => {
        clocked.push(on);
        return AT_END;
      },
      store,
    });
    return { lists, asked, clocked };
  }

  it('reads every list’s and detail’s pendingCancellation at the database’s clock, never the process clock', async () => {
    const { lists, asked, clocked } = services();
    await lists.enrollments(STUDENT, { tab: 'active' });
    await lists.enrollment(STUDENT, { enrollmentId: E1 });
    await lists.students(TEACHER, { tab: 'active' });
    await lists.student(TEACHER, { enrollmentId: E1 });
    await lists.today(TEACHER);
    // 003:T139: `today` reads the pending requests of its day and of the teacher's enrollments, both
    // at the one instant it read.
    expect(new Set(asked.pending.map(({ at }) => at))).toEqual(new Set([AT_END.toISOString()]));
    expect(asked.pending.length).toBeGreaterThanOrEqual(5);
    expect(clocked).toEqual(Array(5).fill(tx));
  });

  it('feeds sessionProgress the same instant: a session the database’s clock has seen end is no longer next', async () => {
    const { lists } = services();
    const [item] = (await lists.enrollments(STUDENT, { tab: 'active' })).items;
    expect(item?.next).toBeUndefined();
    expect(item?.last?.sessionId).toBe(FAR.id);
  });
  // 003:T137: the home reads its instant on its own transaction too, and `early_join_lead_minutes`.
  it('reads the home at the database’s clock, and its join period by early_join_lead_minutes', async () => {
    const asked: string[] = [];
    const { store } = storeOf({
      active: [row(E1)],
      sessions: { [E1]: [FAR] },
      names: { [TEACHER]: 'أحمد سالم' },
    });
    const lists = createEnrollmentListServices({
      database: { $transaction: async (work: (tx: Transaction) => unknown) => work(tx) } as never,
      settings: {
        read: async (key, schema) => {
          asked.push(key);
          return schema.parse(key === 'early_join_lead_minutes' ? 10 : 2);
        },
      },
      ijazahRequests: { of: async () => new Map(), awaitingName: async () => null },
      clock: async () => new Date('2099-01-01T10:30:00Z'),
      store,
    });
    const home = await lists.home(STUDENT);
    expect(asked).toContain('early_join_lead_minutes');
    // R3 integration (lane D's item 5): the move request's lapse reads its setting, both homes.
    expect(asked).toContain('move_request_notice_hours');
    // 003:T139: the teacher's hero reads the same lead.
    asked.length = 0;
    await lists.today(TEACHER);
    expect(asked).toContain('early_join_lead_minutes');
    expect(asked).toContain('move_request_notice_hours');
    expect(home.hero?.join).toEqual({
      opensAt: '2099-01-01T09:50:00.000Z',
      closesAt: '2099-01-01T11:00:00.000Z',
    });
  });
});

// 004:T028 (FR-495; contracts/app-surface.md, "Phase 2's lists, widened additively"): each session's
// `remedyStatus`, sessions' read of its remedy through its entry (R-API-6), absent when it has none
// (or a lapsed one, which sessions never answers).
describe('remedyStatus (004:T028)', () => {
  // The highest sequence number, so it is the item's `last`: a make-up's place, made up for later.
  const OWED = session(3, '2026-11-10T09:00:00Z', 'teacher_no_show');
  const NEXT = session(2, '2026-11-17T12:00:00Z');

  it('marks a session with a remedy by its status, on a list item, a detail and the day, and leaves the others without it', async () => {
    const { store } = storeOf({
      active: [row(E1)],
      listed: row(E1),
      sessions: { [E1]: [OWED, NEXT] },
      day: [{ enrollmentId: E1, ...OWED }],
      names: { [TEACHER]: 'أحمد سالم', [STUDENT]: 'يوسف علي' },
      remedies: { [OWED.id]: 'awaiting_choice' },
    });
    const [item] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'active' }, CLOCK, WINDOWS)
    ).items;
    expect(item?.last?.remedyStatus).toBe('awaiting_choice');
    expect(item?.next).toEqual(LISTED);
    const detail = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    expect(detail.sessions.map(({ remedyStatus }) => remedyStatus)).toEqual([
      'awaiting_choice',
      undefined,
    ]);
    const taught = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E1 }, NOW, WINDOWS);
    expect(taught.sessions[0]?.remedyStatus).toBe('awaiting_choice');
    const today = await teacherTodayOf(tx, store, TEACHER, NOW, WINDOWS);
    expect(today.sessions[0]?.remedyStatus).toBe('awaiting_choice');
  });
});

// 003:T112 (FR-POSTPONE-5; the coordinator's Q1 (a) and the owner's Q-D (a)): each session the lists
// answer carries the postponement that moved it, read through sessions' entry. Written before the
// read, run red first.
describe('postponement (003:T112)', () => {
  const MOVED = session(3, '2026-11-24T09:00:00Z', 'postponed');
  const NEXT = session(2, '2026-11-17T12:00:00Z');
  const BY_TEACHER = { by: 'teacher', reason: 'سفر طارئ', at: '2026-11-19T10:00:00.000Z' } as const;

  it('answers a postponed session’s postponement on a list item, both details and the day, and none on the others', async () => {
    const { store } = storeOf({
      active: [row(E1)],
      listed: row(E1),
      sessions: { [E1]: [MOVED, NEXT] },
      day: [{ enrollmentId: E1, ...MOVED }],
      names: { [TEACHER]: 'أحمد سالم', [STUDENT]: 'يوسف علي' },
      postponements: { [MOVED.id]: BY_TEACHER },
    });
    const [item] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'active' }, CLOCK, WINDOWS)
    ).items;
    expect(item?.last?.postponement).toEqual(BY_TEACHER);
    expect(item?.next?.postponement).toBeUndefined();
    const detail = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    expect(detail.sessions.map(({ postponement }) => postponement)).toEqual([
      BY_TEACHER,
      undefined,
    ]);
    const taught = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E1 }, NOW, WINDOWS);
    expect(taught.sessions[0]?.postponement).toEqual(BY_TEACHER);
    const today = await teacherTodayOf(tx, store, TEACHER, NOW, WINDOWS);
    expect(today.sessions[0]?.postponement).toEqual(BY_TEACHER);
  });
});

// 006:T029 (B-FA lane k; the owner's Q-p9 (a), «موافق», 2026-12-01; SRS DEC-118, Q-10 (a)): each
// session the lists answer carries `notHeldAgreed: true` where its «did not happen» claim was agreed,
// by `sessions.get`'s own rule (`notHeldAgreedOf`, booking's `notHeldAgreedAmong`), absent on every
// other; one read for the list's enrollments, never one per session. Written before the field, run
// red first.
describe('notHeldAgreed (006:T029, Q-p9 (a))', () => {
  const AGREED = session(1, '2026-11-10T09:00:00Z', 'cancelled_by_agreement');
  const NEXT = session(2, '2026-11-24T12:00:00Z');

  function agreedWorld() {
    return storeOf({
      active: [row(E1)],
      listed: row(E1),
      sessions: { [E1]: [AGREED, NEXT] },
      day: [{ enrollmentId: E1, ...AGREED }],
      names: { [TEACHER]: 'أحمد سالم', [STUDENT]: 'يوسف علي' },
      agreed: [AGREED.id],
    });
  }

  it('answers it on the agreed session in the details, the teacher’s view and the day, and on no other', async () => {
    const { store } = agreedWorld();
    const [item] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'active' }, CLOCK, WINDOWS)
    ).items;
    // The item's next is the scheduled session; a cancelled one is never its next or last.
    expect(item?.next?.sessionId).toBe(NEXT.id);
    expect(item?.next).not.toHaveProperty('notHeldAgreed');
    const detail = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    expect(detail.sessions.map(({ notHeldAgreed }) => notHeldAgreed)).toEqual([true, undefined]);
    const taught = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E1 }, NOW, WINDOWS);
    expect(taught.sessions[0]?.notHeldAgreed).toBe(true);
    const today = await teacherTodayOf(tx, store, TEACHER, NOW, WINDOWS);
    expect(today.sessions[0]?.notHeldAgreed).toBe(true);
  });

  it('reads the agreed claims once for the list’s enrollments', async () => {
    const { store, asked } = storeOf({
      active: [row(E1), row(E2)],
      sessions: { [E1]: [AGREED], [E2]: [NEXT] },
      names: { [TEACHER]: 'أحمد سالم' },
    });
    await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'active' }, CLOCK, WINDOWS);
    expect(asked.agreed).toEqual([[E1, E2]]);
  });
});

describe('complaintOpen (004:T060, FR-452)', () => {
  it('answers the enrollment’s detail complaintOpen while its complaint is open, read through moderation’s entry', async () => {
    const open = storeOf({ listed: row(E1), names: { [TEACHER]: 'أحمد سالم' }, complaints: [E1] });
    expect(
      (await studentEnrollmentOf(tx, open.store, STUDENT, { enrollmentId: E1 }, NOW, WINDOWS))
        .complaintOpen,
    ).toBe(true);
    const none = storeOf({ listed: row(E1), names: { [TEACHER]: 'أحمد سالم' }, complaints: [E2] });
    expect(
      (await studentEnrollmentOf(tx, none.store, STUDENT, { enrollmentId: E1 }, NOW, WINDOWS))
        .complaintOpen,
    ).toBe(false);
  });
});

// 004:T074 (FR-506; DEC-69, Q11 (a); the note under T074, Q-O1 (a), Q-R7 (a), N3, N4): an enrollment
// paused by a teacher's suspension (`confirmed`, its `teacher_suspended` case open), or closed by a
// ban or a revocation while its slot is held (the one closing rule's `student_banned` or
// `teacher_ended` closing, its case open, `slot_released_at` NULL, the read's instant before
// `restorableUntil`), is answered `paused: true` with no session: no `next`, no `last`, the detail's
// `sessions` empty, the three counts kept, the tab and the status unchanged. Every other enrollment
// is `paused: false`. The cases are read through moderation's `compensationCasesAmong` once per read;
// «اليوم» leaves a paused enrollment's sessions out.
describe('paused (004:T074, FR-506)', () => {
  /** A case opened five days before NOW: its ban window (14 days) still running. */
  const OPENED = new Date('2026-11-05T12:00:00Z');
  /** A case opened 20 days before NOW: its window over. */
  const LONG_AGO = new Date('2026-10-21T12:00:00Z');
  const caseOf = (
    caseId: string,
    reason: string,
    status: EnrollmentCase['status'] = 'open',
    createdAt = OPENED,
  ): EnrollmentCase => ({ caseId, reason, status, createdAt });
  const C1 = '0199d0a0-0000-7000-8000-0000000000f1';
  const C2 = '0199d0a0-0000-7000-8000-0000000000f2';
  const C3 = '0199d0a0-0000-7000-8000-0000000000f3';
  const C4 = '0199d0a0-0000-7000-8000-0000000000f4';
  const DONE = session(1, '2026-11-03T12:00:00Z', 'done');
  const CANCELLED = session(2, '2026-11-17T12:00:00Z', 'cancelled_by_admin');
  const LATER = session(3, '2026-11-24T12:00:00Z', 'cancelled_by_admin');
  const SESSIONS = [DONE, CANCELLED, LATER];
  // Sessions still scheduled, so a paused item's missing next and last are the rule's, not the data's.
  const AHEAD = [DONE, session(2, '2026-11-17T12:00:00Z'), session(3, '2026-11-24T12:00:00Z')];
  const banned = (id: string, values: Partial<ListedEnrollmentRow> = {}) =>
    row(id, { status: 'cancelled', cancellationReason: 'admin', ...values });

  it('answers a confirmed enrollment with an open teacher_suspended case paused, no next or last, its counts kept; another not paused; the cases read once', async () => {
    const { store, asked } = storeOf({
      active: [row(E1), row(E2)],
      sessions: { [E1]: AHEAD, [E2]: [session(1, '2026-11-17T12:00:00Z')] },
      names: { [TEACHER]: 'أحمد سالم' },
      cases: { [E1]: [caseOf(C1, 'teacher_suspended')] },
    });
    const { items } = await studentEnrollmentsOf(
      tx,
      store,
      STUDENT,
      { tab: 'active' },
      CLOCK,
      WINDOWS,
    );
    const byId = new Map(items.map((item) => [item.enrollmentId, item]));
    const paused = byId.get(E1);
    expect(paused).toMatchObject({ status: 'confirmed', paused: true, completed: 1 });
    expect(paused).not.toHaveProperty('next');
    expect(paused).not.toHaveProperty('last');
    expect(paused?.upcoming).toBe(2);
    expect(paused?.remaining).toBe(3);
    expect(byId.get(E2)).toMatchObject({ paused: false, next: { sequenceNumber: 1 } });
    expect(asked.cases).toEqual([[E1, E2]]);
  });

  it('answers a closed teacher_suspended case, or another open case, not paused', async () => {
    const { store } = storeOf({
      active: [row(E1), row(E2)],
      sessions: { [E1]: SESSIONS, [E2]: SESSIONS },
      names: { [TEACHER]: 'أحمد سالم' },
      cases: {
        [E1]: [caseOf(C1, 'teacher_suspended', 'resolved')],
        [E2]: [caseOf(C2, 'student_suspended')],
      },
    });
    const { items } = await studentEnrollmentsOf(
      tx,
      store,
      STUDENT,
      { tab: 'active' },
      CLOCK,
      WINDOWS,
    );
    expect(items.map(({ paused }) => paused)).toEqual([false, false]);
    expect(items.every((item) => item.last !== undefined)).toBe(true);
  });

  it('on the ended tab: a ban’s held closing paused; its window over, its slot released or an absence’s held closing not paused', async () => {
    const { store, asked } = storeOf({
      ended: [
        banned(E4),
        banned(E3, { slotReleasedAt: new Date('2026-11-06T12:00:00Z') }),
        banned(E2),
        row(E1, { status: 'terminated_no_show' }),
      ],
      sessions: { [E1]: SESSIONS, [E2]: SESSIONS, [E3]: SESSIONS, [E4]: SESSIONS },
      names: { [TEACHER]: 'أحمد سالم' },
      cases: {
        [E4]: [caseOf(C4, 'student_banned')],
        [E3]: [caseOf(C3, 'student_banned')],
        [E2]: [caseOf(C2, 'student_banned', 'open', LONG_AGO)],
        [E1]: [caseOf(C1, 'absence_termination')],
      },
    });
    const { items } = await studentEnrollmentsOf(
      tx,
      store,
      STUDENT,
      { tab: 'ended' },
      { now: NOW, pageSize: 4 },
      WINDOWS,
    );
    expect(items.map(({ enrollmentId, status, paused }) => [enrollmentId, status, paused])).toEqual(
      [
        [E4, 'cancelled', true],
        [E3, 'cancelled', false],
        [E2, 'cancelled', false],
        [E1, 'terminated_no_show', false],
      ],
    );
    expect(items[0]).not.toHaveProperty('last');
    expect(items[1]).toHaveProperty('last');
    expect(asked.cases).toEqual([[E4, E2]]);
  });

  it('answers a ban’s closing whose case was closed not paused', async () => {
    const { store } = storeOf({
      ended: [banned(E1)],
      sessions: { [E1]: SESSIONS },
      names: { [TEACHER]: 'أحمد سالم' },
      cases: { [E1]: [caseOf(C1, 'student_banned', 'resolved')] },
    });
    const [item] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'ended' }, CLOCK, WINDOWS)
    ).items;
    expect(item).toMatchObject({ paused: false, last: { sequenceNumber: 3 } });
  });

  // 003:T125, Q-A1 (a): a direct end «المعلم وقف» (`teacher_ended` beside `admin`) is no ban's
  // closing: held, never paused, as `admin_ended` is. Run red first under mutant A-10.
  it('answers a direct end «المعلم وقف» held (cancelled admin, teacher_ended open) not paused', async () => {
    const { store } = storeOf({
      ended: [banned(E1)],
      sessions: { [E1]: SESSIONS },
      names: { [TEACHER]: 'أحمد سالم' },
      cases: { [E1]: [caseOf(C1, 'teacher_ended')] },
    });
    const [item] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'ended' }, CLOCK, WINDOWS)
    ).items;
    expect(item).toMatchObject({ paused: false, last: { sequenceNumber: 3 } });
  });

  it('answers a fault’s held closing (cancelled admin, student_fault_confirmed open) not paused: only a ban’s or a revocation’s', async () => {
    const { store } = storeOf({
      ended: [banned(E1)],
      sessions: { [E1]: SESSIONS },
      names: { [TEACHER]: 'أحمد سالم' },
      cases: { [E1]: [caseOf(C1, 'student_fault_confirmed')] },
    });
    const [item] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'ended' }, CLOCK, WINDOWS)
    ).items;
    expect(item).toMatchObject({ paused: false, last: { sequenceNumber: 3 } });
  });

  it('reads the window of the closing’s kind: a ban’s held closing paused until the case’s opening plus ban_restore_window_days, then not', async () => {
    const settingsAsked: string[] = [];
    const windows: WindowDays = async (setting) => {
      settingsAsked.push(setting);
      return 3;
    };
    const { store } = storeOf({
      ended: [banned(E1)],
      sessions: { [E1]: SESSIONS },
      names: { [TEACHER]: 'أحمد سالم' },
      cases: { [E1]: [caseOf(C1, 'student_banned')] },
    });
    // Opened 5 days before NOW: a 3 days' window over, a 14 days' still running.
    const [over] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'ended' }, CLOCK, windows)
    ).items;
    expect(over?.paused).toBe(false);
    expect(settingsAsked).toEqual(['ban_restore_window_days']);
    const [held] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'ended' }, CLOCK, WINDOWS)
    ).items;
    expect(held?.paused).toBe(true);
  });

  it('after a lift: the enrollment confirmed again, its ban case dismissed, not paused', async () => {
    const { store } = storeOf({
      active: [row(E1)],
      sessions: { [E1]: [...SESSIONS, session(4, '2026-12-01T12:00:00Z')] },
      names: { [TEACHER]: 'أحمد سالم' },
      cases: { [E1]: [caseOf(C1, 'student_banned', 'dismissed')] },
    });
    const [item] = (
      await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'active' }, CLOCK, WINDOWS)
    ).items;
    expect(item).toMatchObject({ paused: false, next: { sequenceNumber: 4 } });
  });

  it('answers the student’s detail of a paused enrollment with no session, its complaint still read', async () => {
    const { store } = storeOf({
      listed: banned(E1),
      sessions: { [E1]: SESSIONS },
      names: { [TEACHER]: 'أحمد سالم' },
      complaints: [E1],
      cases: { [E1]: [caseOf(C1, 'student_banned')] },
    });
    const detail = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    expect(detail).toMatchObject({ paused: true, sessions: [], complaintOpen: true, completed: 1 });
    expect(detail).not.toHaveProperty('next');
  });

  it('answers the teacher a student’s ban held paused in the ended tab and the detail, and a teacher’s ban or revocation (teacher_ended) the same way', async () => {
    const { store, asked } = storeOf({
      ended: [
        banned(E2),
        row(E1, { status: 'cancelled', cancellationReason: 'teacher_suspended' }),
      ],
      listed: banned(E2),
      sessions: { [E1]: SESSIONS, [E2]: AHEAD },
      names: { [STUDENT]: 'يوسف علي' },
      cases: {
        [E2]: [caseOf(C2, 'student_banned')],
        [E1]: [caseOf(C1, 'teacher_ended')],
      },
    });
    const ended = await teacherStudentsOf(
      tx,
      store,
      TEACHER,
      { tab: 'ended' },
      { now: NOW, pageSize: 4 },
      WINDOWS,
    );
    expect(ended.items.map(({ enrollmentId, paused }) => [enrollmentId, paused])).toEqual([
      [E2, true],
      [E1, true],
    ]);
    expect(ended.items.every((item) => item.last === undefined)).toBe(true);
    const detail = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E2 }, NOW, WINDOWS);
    expect(detail).toMatchObject({ paused: true, sessions: [], upcoming: 2 });
    expect(asked.cases).toEqual([[E2, E1], [E2]]);
  });

  it('answers the teacher’s active tab with a paused enrollment paused, and every other not', async () => {
    const { store } = storeOf({
      active: [row(E1), row(E2, { studentUserId: OTHER_STUDENT })],
      sessions: { [E1]: SESSIONS, [E2]: SESSIONS },
      names: { [STUDENT]: 'يوسف علي', [OTHER_STUDENT]: 'زياد حسن' },
      cases: { [E1]: [caseOf(C1, 'teacher_suspended')] },
    });
    const { items } = await teacherStudentsOf(
      tx,
      store,
      TEACHER,
      { tab: 'active' },
      CLOCK,
      WINDOWS,
    );
    expect(
      Object.fromEntries(items.map(({ enrollmentId, paused }) => [enrollmentId, paused])),
    ).toEqual({ [E1]: true, [E2]: false });
  });

  it('leaves a paused enrollment’s sessions out of «اليوم», reading the cases once', async () => {
    const day: DaySession[] = [
      { enrollmentId: E1, ...session(3, '2026-11-09T07:00:00Z', 'cancelled_by_admin') },
      { enrollmentId: E2, ...session(1, '2026-11-09T09:00:00Z') },
    ];
    const { store, asked } = storeOf({
      active: [row(E1), row(E2, { studentUserId: OTHER_STUDENT })],
      day,
      names: { [STUDENT]: 'يوسف علي', [OTHER_STUDENT]: 'زياد حسن' },
      cases: { [E1]: [caseOf(C1, 'teacher_suspended')] },
    });
    const answer = await teacherTodayOf(
      tx,
      store,
      TEACHER,
      new Date('2026-11-09T06:00:00Z'),
      WINDOWS,
    );
    expect(answer.sessions.map(({ enrollmentId }) => enrollmentId)).toEqual([E2]);
    expect(asked.cases).toEqual([[E1, E2]]);
  });

  it('reads no case when no enrollment of the read could be paused (awaiting payment, completed)', async () => {
    const { store, asked } = storeOf({
      active: [row(E1, { status: 'pending_payment' })],
      ended: [row(E2, { status: 'completed' })],
      names: { [TEACHER]: 'أحمد سالم' },
    });
    const active = await studentEnrollmentsOf(
      tx,
      store,
      STUDENT,
      { tab: 'active' },
      CLOCK,
      WINDOWS,
    );
    const ended = await studentEnrollmentsOf(tx, store, STUDENT, { tab: 'ended' }, CLOCK, WINDOWS);
    expect([...active.items, ...ended.items].map(({ paused }) => paused)).toEqual([false, false]);
    expect(asked.cases).toEqual([]);
  });
});

// 004:T082 (FR-513; SRS FR-CANCEL-10, DEC-68): an enrollment an administrator ended directly answers
// `endedByAdmin` with the reason both parties are shown (`admin_end_reason`), to the student and the
// teacher, in the lists and the details; never paused (N4); any other enrollment answers none.
describe('endedByAdmin (004:T082, FR-513)', () => {
  const REASON = 'تعذر استمرار الاشتراك';
  const ended = (id: string) =>
    row(id, { status: 'cancelled', cancellationReason: 'admin', adminEndReason: REASON });
  const C1 = '0199d0a0-0000-7000-8000-0000000000f1';
  const directEnd: EnrollmentCase = {
    caseId: C1,
    reason: 'admin_ended',
    status: 'open',
    createdAt: new Date('2026-11-09T12:00:00Z'),
  };

  it('answers the student the reason in the ended tab and the detail, not paused; another enrollment none', async () => {
    const { store } = storeOf({
      ended: [ended(E2), row(E1, { status: 'cancelled', cancellationReason: 'admin' })],
      listed: ended(E2),
      names: { [TEACHER]: 'أحمد سالم' },
      cases: { [E2]: [directEnd] },
    });
    const { items } = await studentEnrollmentsOf(
      tx,
      store,
      STUDENT,
      { tab: 'ended' },
      CLOCK,
      WINDOWS,
    );
    expect(items[0]).toMatchObject({ endedByAdmin: { reason: REASON }, paused: false });
    expect(items[1]).not.toHaveProperty('endedByAdmin');
    const detail = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E2 },
      NOW,
      WINDOWS,
    );
    expect(detail.endedByAdmin).toEqual({ reason: REASON });
  });

  it('answers the teacher the same reason in the ended tab and the detail', async () => {
    const { store } = storeOf({
      ended: [ended(E2)],
      listed: ended(E2),
      names: { [STUDENT]: 'يوسف علي' },
      cases: { [E2]: [directEnd] },
    });
    const { items } = await teacherStudentsOf(
      tx,
      store,
      TEACHER,
      { tab: 'ended' },
      { now: NOW, pageSize: 4 },
      WINDOWS,
    );
    expect(items[0]).toMatchObject({ endedByAdmin: { reason: REASON }, paused: false });
    const detail = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E2 }, NOW, WINDOWS);
    expect(detail.endedByAdmin).toEqual({ reason: REASON });
  });
});

// 005:T006 (FR-608; contracts/app-surface.md, «Enrollment reads gain»; the note under T006, Q4 (a),
// Q-A3 (a)): each detail's ijazah request, through booking's port in one call.
describe("the details' ijazah request (005:T006)", () => {
  const RIWAYA = 'حفص عن عاصم';
  const REJECTED: EnrollmentIjazahRequest = {
    status: 'rejected',
    riwaya: RIWAYA,
    reason: 'سبب الرفض',
  };

  it('answers the teacher the request with its reason, asked once for the enrollment', async () => {
    const { store, asked } = storeOf({ listed: row(E1), ijazahRequests: { [E1]: REJECTED } });
    const detail = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E1 }, NOW, WINDOWS);
    expect(detail.ijazahRequest).toEqual(REJECTED);
    expect(asked.ijazahRequests).toEqual([[E1]]);
  });

  it('answers the student the request without the reason', async () => {
    const { store, asked } = storeOf({ listed: row(E1), ijazahRequests: { [E1]: REJECTED } });
    const detail = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    // 002:T240: with its riwaya, as the details print it.
    expect(detail.ijazahRequest).toEqual({ status: 'rejected', riwaya: RIWAYA });
    expect(asked.ijazahRequests).toEqual([[E1]]);
  });

  it('answers an approved request with its ijazah, and null without a request', async () => {
    const IJAZAH = '0199d0a0-0000-7000-8000-0000000000b9';
    const { store } = storeOf({
      listed: row(E1),
      ijazahRequests: { [E1]: { status: 'approved', ijazahId: IJAZAH } },
    });
    expect(
      (await studentEnrollmentOf(tx, store, STUDENT, { enrollmentId: E1 }, NOW, WINDOWS))
        .ijazahRequest,
    ).toEqual({ status: 'approved', ijazahId: IJAZAH });
    const none = storeOf({ listed: row(E1) });
    expect(
      (await teacherStudentOf(tx, none.store, TEACHER, { enrollmentId: E1 }, NOW, WINDOWS))
        .ijazahRequest,
    ).toBeNull();
  });

  // #146 Saif r1, Major 1 (the follow-up under T010; Q-E2 (a), R-HONEST-6): a revoked ijazah is
  // never shown to the student as issued, so the flag survives the reason's removal.
  it('answers the student a revoked ijazah as revoked, as the teacher', async () => {
    const IJAZAH = '0199d0a0-0000-7000-8000-0000000000b9';
    const REVOKED: EnrollmentIjazahRequest = {
      status: 'approved',
      ijazahId: IJAZAH,
      revoked: true,
    };
    const { store } = storeOf({ listed: row(E1), ijazahRequests: { [E1]: REVOKED } });
    expect(
      (await studentEnrollmentOf(tx, store, STUDENT, { enrollmentId: E1 }, NOW, WINDOWS))
        .ijazahRequest,
    ).toEqual({ status: 'approved', ijazahId: IJAZAH, revoked: true });
    expect(
      (await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E1 }, NOW, WINDOWS))
        .ijazahRequest,
    ).toEqual(REVOKED);
  });
});

// 006:T019, T020 (B-P4's conflict check, Q-3 (a), Q-5 (b), the owner, 2026-11-25; SRS DEC-114): a
// programme's enrollment carries `programme: { state, payBy, payReminderFrom }` on the four reads,
// read once per read for every enrollment it answers (no read per item); an enrollment that is no
// programme carries none. Example: offer Mon 23 Nov 18:00 Cairo, `payBy` Wed 25 Nov 18:00, the line
// from Wed 06:00 (12 hours before).
describe('006:T019, T020: the programme marker on the enrollment reads (Q-3 (a))', () => {
  const OFFERED: EnrollmentProgramme = {
    state: 'offered',
    payBy: '2026-11-25T16:00:00.000Z',
    payReminderFrom: '2026-11-25T04:00:00.000Z',
  };
  const programmeRow = row(E1, { snapshotTrack: 'ijazah_track', snapshotSessionCount: 61 });

  it('marks the programme on the student’s list, once for every item, and leaves the other bare', async () => {
    const { store, asked } = storeOf({
      active: [programmeRow, row(E2)],
      programmes: { [E1]: OFFERED },
      names: { [TEACHER]: 'أحمد سالم' },
    });
    const { items } = await studentEnrollmentsOf(
      tx,
      store,
      STUDENT,
      { tab: 'active' },
      CLOCK,
      WINDOWS,
    );
    const byId = new Map(items.map((item) => [item.enrollmentId, item]));
    expect(byId.get(E1)?.programme).toEqual(OFFERED);
    expect(byId.get(E1)?.summary.sessionCount).toBe(61);
    expect(byId.get(E2)).not.toHaveProperty('programme');
    expect(asked.programmes).toEqual([[E1, E2]]);
  });

  it('marks it on the student’s detail, the teacher’s list and the teacher’s detail', async () => {
    const { store } = storeOf({
      listed: programmeRow,
      active: [programmeRow],
      programmes: { [E1]: OFFERED },
    });
    const student = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    const list = await teacherStudentsOf(tx, store, TEACHER, { tab: 'active' }, CLOCK, WINDOWS);
    const teacher = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E1 }, NOW, WINDOWS);
    expect(student.programme).toEqual(OFFERED);
    expect(list.items[0]?.programme).toEqual(OFFERED);
    expect(teacher.programme).toEqual(OFFERED);
  });
});

// 006:T019 (Q-5 (b), SRS DEC-114): the marker composed over booking's `programmes` rows and
// `programme_pay_reminder_hours`, read only when an `offered` programme with a `payBy` is answered.
describe('006:T019: programmeMarkersOver (Q-5 (b), DEC-114)', () => {
  const payByAt = new Date('2026-11-25T16:00:00Z');

  function settingsOf(hours: number, read: string[]): SettingsReader {
    return {
      read: async (key, schema) => {
        read.push(key);
        return schema.parse(hours);
      },
    };
  }

  it('answers payBy − the hours on an offered programme, null on the others, the setting read once', async () => {
    const read: string[] = [];
    const markersOf = programmeMarkersOver(
      async () =>
        new Map([
          [E1, { state: 'offered', payByAt }],
          [E2, { state: 'active', payByAt }],
          [E3, { state: 'awaiting_offer', payByAt: null }],
        ] as const),
      settingsOf(12, read),
    );
    const markers = await markersOf(tx, [E1, E2, E3, E4]);
    expect(Object.fromEntries(markers)).toEqual({
      [E1]: {
        state: 'offered',
        payBy: '2026-11-25T16:00:00.000Z',
        payReminderFrom: '2026-11-25T04:00:00.000Z',
      },
      [E2]: { state: 'active', payBy: '2026-11-25T16:00:00.000Z', payReminderFrom: null },
      [E3]: { state: 'awaiting_offer', payBy: null, payReminderFrom: null },
    });
    expect(read).toEqual(['programme_pay_reminder_hours']);
  });

  it('reads no setting when no programme is offered', async () => {
    const read: string[] = [];
    const markersOf = programmeMarkersOver(
      async () => new Map([[E2, { state: 'paused', payByAt: null }]] as const),
      settingsOf(12, read),
    );
    expect((await markersOf(tx, [E2])).get(E2)?.payReminderFrom).toBeNull();
    expect(read).toEqual([]);
  });
});

// 003:T140 (SRS DEC-134; FR-390, FR-391 as amended; the notes item 50أ2 b6): each session the details
// answer carries `attendedSeconds`, sessions' evaluated `simultaneous_connected_seconds`, on its own
// party's read only (the reads' scoping, unchanged); absent before the evaluation, and on a disputed
// session, whose outcome stays unanswered (R-308). Written before the field, run red first.
describe('attendedSeconds (003:T140)', () => {
  const HELD = session(1, '2026-11-03T12:00:00Z', 'done', { attendedSeconds: 2640 });
  const DISPUTED = session(2, '2026-11-05T12:00:00Z', 'disputed', {
    outcomeUnderDispute: 'student_no_show',
    attendedSeconds: 600,
  });
  const NEXT = session(3, '2026-11-24T12:00:00Z');

  function attendedWorld() {
    return storeOf({
      listed: row(E1),
      sessions: { [E1]: [HELD, DISPUTED, NEXT] },
      names: { [TEACHER]: 'أحمد سالم', [STUDENT]: 'يوسف علي' },
    });
  }

  it('answers an evaluated session’s attended time on the student’s and the teacher’s details', async () => {
    const { store } = attendedWorld();
    const detail = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    expect(detail.sessions[0]?.attendedSeconds).toBe(2640);
    const taught = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E1 }, NOW, WINDOWS);
    expect(taught.sessions[0]?.attendedSeconds).toBe(2640);
  });

  it('answers none on a disputed session, nor on one not yet evaluated', async () => {
    const { store } = attendedWorld();
    const detail = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    expect(detail.sessions[1]).not.toHaveProperty('attendedSeconds');
    expect(detail.sessions[2]).not.toHaveProperty('attendedSeconds');
    const taught = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E1 }, NOW, WINDOWS);
    expect(taught.sessions[1]).not.toHaveProperty('attendedSeconds');
  });
});

// 003:T140 B5 (the owner's (ب) of 2026-12-13): each session the details answer says whether it counts,
// by sessions' one rule (`sessionConsumed`): a disputed session by its frozen outcome, as `completed`
// and `remaining` already count it to both parties, so the flag reveals nothing they do not.
describe('counts (003:T140 B5)', () => {
  const HELD = session(1, '2026-11-03T12:00:00Z', 'done');
  const KEPT = session(2, '2026-11-05T12:00:00Z', 'disputed', { outcomeUnderDispute: 'done' });
  const LOST = session(3, '2026-11-07T12:00:00Z', 'disputed', {
    outcomeUnderDispute: 'teacher_no_show',
  });
  const NEXT = session(4, '2026-11-24T12:00:00Z');

  function countedWorld() {
    return storeOf({
      listed: row(E1),
      sessions: { [E1]: [HELD, KEPT, LOST, NEXT] },
      names: { [TEACHER]: 'أحمد سالم', [STUDENT]: 'يوسف علي' },
    });
  }

  it('answers counts as completed counts, on the student’s and the teacher’s details', async () => {
    const { store } = countedWorld();
    const detail = await studentEnrollmentOf(
      tx,
      store,
      STUDENT,
      { enrollmentId: E1 },
      NOW,
      WINDOWS,
    );
    expect(detail.sessions.map(({ counts }) => counts)).toEqual([true, true, false, false]);
    expect(detail.completed).toBe(2);
    const taught = await teacherStudentOf(tx, store, TEACHER, { enrollmentId: E1 }, NOW, WINDOWS);
    expect(taught.sessions.map(({ counts }) => counts)).toEqual([true, true, false, false]);
    expect(taught.completed).toBe(2);
  });

  // 002:T258 (FR-390 as amended): both details' bar «تمت {n} من {m}» reads `completed`, once the
  // enrollment has ended too.
  it('keeps what was completed once the enrollment has ended, on both details', async () => {
    const CANCELLED = session(4, '2026-11-24T12:00:00Z', 'cancelled_by_admin');
    const { store } = storeOf({
      listed: row(E1, { status: 'terminated_no_show' }),
      sessions: { [E1]: [HELD, KEPT, LOST, CANCELLED] },
      names: { [TEACHER]: 'أحمد سالم', [STUDENT]: 'يوسف علي' },
    });
    const read = { enrollmentId: E1 };
    const detail = await studentEnrollmentOf(tx, store, STUDENT, read, NOW, WINDOWS);
    const taught = await teacherStudentOf(tx, store, TEACHER, read, NOW, WINDOWS);
    expect(detail).toMatchObject({ status: 'terminated_no_show', completed: 2 });
    expect(taught).toMatchObject({ status: 'terminated_no_show', completed: 2 });
  });
});

// 003:T137 (SRS DEC-134; FR-390, FR-415, FR-416 as amended and new; the notes items 15, 16, 47, 53,
// 54): `enrollments.home`, the student's home in one read over the student's own active enrollments.
//
//   - the hero is the one nearest session of all of them, scheduled and not yet ended, so it turns to
//     the next when it ends; it carries its enrollment's sessions (T140's count reads them) and its
//     join period (`sessions.get`'s: `early_join_lead_minutes` before the start, to the end);
//   - «مواعيدك القادمة» is the next 3 after it, a code constant;
//   - «مطلوب منك» is every row waiting on the student, a payment first, then by the nearest real
//     deadline: the rest after the assessment, a renewal, a make-up to pick, the teacher's move request
//     and the teacher's weekly-time change; a passed deadline is no row, the student's own request is
//     none, a paused enrollment has none (004:T074's rule: it shows nothing);
//   - with no active enrollment, the first-time home: `enrolled` false and nothing else.
describe('003:T137: the student’s home (FR-390, FR-415, FR-416)', () => {
  // R3 integration: `move_request_notice_hours`, the move request's lapse (004:T090), at 6 here.
  // 004:T106: `assessment_not_held_answer_hours`, the answer's window, at 48 here.
  const HOME_CLOCK = {
    now: NOW,
    joinLeadMinutes: 15,
    moveNoticeHours: 6,
    notHeldAnswerHours: { answer: 48, lead: 12 },
  };
  const at = (iso: string) => new Date(iso);
  const hoursFromNow = (hours: number) => new Date(addMinutes(NOW, hours * 60));
  const DONE = session(1, '2026-11-03T12:00:00Z', 'done');
  // In progress at NOW (11:30 to 12:30): the nearest, until it ends.
  const UNDER_WAY = session(2, '2026-11-10T11:30:00Z');
  const E1_LATER = [session(3, '2026-11-17T12:00:00Z'), session(4, '2026-11-24T12:00:00Z')];
  const E2_SESSIONS = [session(1, '2026-11-12T12:00:00Z'), session(2, '2026-11-19T12:00:00Z')];
  const twoEnrollments = () =>
    storeOf({
      active: [row(E1), row(E2)],
      sessions: { [E1]: [DONE, UNDER_WAY, ...E1_LATER], [E2]: E2_SESSIONS },
      names: { [TEACHER]: 'أحمد سالم' },
    });

  it('answers the nearest session as the hero, with its enrollment’s sessions and its join period', async () => {
    const { store, asked } = twoEnrollments();
    const home = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
    expect(asked.activeOf).toEqual([STUDENT]);
    expect(home.enrolled).toBe(true);
    expect(home.hero).toMatchObject({
      enrollmentId: E1,
      sessionId: UNDER_WAY.id,
      startsAt: '2026-11-10T11:30:00.000Z',
      teacher: { teacherId: TEACHER, ...named('أحمد سالم') },
      summary: { track: 'recitation', sessionCount: 4 },
      join: { opensAt: '2026-11-10T11:15:00.000Z', closesAt: '2026-11-10T12:30:00.000Z' },
    });
    expect(home.hero?.placed).toEqual([
      { startsAt: '2026-11-03T12:00:00.000Z', status: 'done', counts: true },
      { startsAt: '2026-11-10T11:30:00.000Z', status: 'scheduled', counts: false },
      { startsAt: '2026-11-17T12:00:00.000Z', status: 'scheduled', counts: false },
      { startsAt: '2026-11-24T12:00:00.000Z', status: 'scheduled', counts: false },
    ]);
  });

  it('answers the next 3 after the hero, of every enrollment, by start', async () => {
    const { store } = twoEnrollments();
    const home = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
    expect(home.upcoming.map(({ startsAt, enrollmentId }) => [startsAt, enrollmentId])).toEqual([
      ['2026-11-12T12:00:00.000Z', E2],
      ['2026-11-17T12:00:00.000Z', E1],
      ['2026-11-19T12:00:00.000Z', E2],
    ]);
  });

  it('turns the hero to the next session once the nearest has ended', async () => {
    const { store } = twoEnrollments();
    const ended = { ...HOME_CLOCK, now: at('2026-11-10T12:31:00Z') };
    const home = await studentHomeOf(tx, store, STUDENT, ended, WINDOWS);
    expect(home.hero).toMatchObject({ enrollmentId: E2, startsAt: '2026-11-12T12:00:00.000Z' });
    expect(home.upcoming.map(({ startsAt }) => startsAt)).toEqual([
      '2026-11-17T12:00:00.000Z',
      '2026-11-19T12:00:00.000Z',
      '2026-11-24T12:00:00.000Z',
    ]);
  });

  it('answers the first-time home with no active enrollment: nothing required, no hero, no session', async () => {
    const { store } = storeOf({});
    expect(await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS)).toEqual({
      enrolled: false,
      required: [],
      upcoming: [],
    });
  });

  // 005:T047: a request comes once the enrollment is over, so the home has often no enrollment.
  it('names the ijazah waiting for the student’s name, with an enrollment running or none', async () => {
    const awaitingName = { enrollmentId: E2, teacherUserId: TEACHER };
    const wanted = {
      enrollmentId: E2,
      teacher: { teacherId: TEACHER, ...named('أحمد سالم') },
    };
    const names = { [TEACHER]: 'أحمد سالم' };
    const ended = storeOf({ awaitingName, names });
    expect(await studentHomeOf(tx, ended.store, STUDENT, HOME_CLOCK, WINDOWS)).toEqual({
      enrolled: false,
      certificateNameWanted: wanted,
      required: [],
      upcoming: [],
    });
    const running = storeOf({ active: [row(E1)], awaitingName, names });
    expect(await studentHomeOf(tx, running.store, STUDENT, HOME_CLOCK, WINDOWS)).toMatchObject({
      enrolled: true,
      certificateNameWanted: wanted,
      required: [],
    });
  });

  // 004:T106 (decision 7; M7): a field of its own, as T047's, never a row kind (an installed app
  // stops at a kind it does not know); the window is `assessment_not_held_answer_hours`, sessions' own.
  describe('004:T106: the teacher’s claim that the assessment did not happen, waiting on the student', () => {
    const claim = (hoursAgo: number, of: Partial<WaitingClaim['claim']> = {}) => ({
      enrollmentId: E1,
      claim: {
        by: 'teacher' as const,
        at: hoursFromNow(-hoursAgo),
        reason: 'انقطع الاتصال',
        sessionId: DONE.id,
        answer: null,
        answeredAt: null,
        ...of,
      },
    });
    const AWAITING: HomeProgrammeRow = {
      state: 'awaiting_offer',
      payByAt: null,
      offerDueAt: null,
      offerClosesAt: null,
      offerReportedAt: null,
      assessmentKind: 'paid',
    };
    const homeWith = (
      claims: readonly WaitingClaim[],
      programme: HomeProgrammeRow = AWAITING,
      held = DONE,
    ) =>
      storeOf({
        active: [row(E1)],
        sessions: { [E1]: [held, UNDER_WAY] },
        names: { [TEACHER]: 'أحمد سالم' },
        homeProgrammes: { [E1]: programme },
        claims,
      });

    it('names the claim, its session and until when the student may answer', async () => {
      const { store } = homeWith([claim(2)]);
      const home = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
      expect(home.assessmentClaimWaiting).toEqual({
        enrollmentId: E1,
        sessionId: DONE.id,
        startsAt: '2026-11-03T12:00:00.000Z',
        teacher: { teacherId: TEACHER, ...named('أحمد سالم') },
        answerBy: '2026-11-12T10:00:00.000Z',
      });
      expect(home.required).toEqual([]);
    });

    it('answers none once the answer’s window has passed, and none for an answered or the student’s own claim', async () => {
      for (const one of [
        claim(48),
        claim(2, { answer: 'refused', answeredAt: hoursFromNow(-1) }),
        claim(2, { by: 'student' }),
      ]) {
        const { store } = homeWith([one]);
        const home = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
        expect(home).not.toHaveProperty('assessmentClaimWaiting');
      }
    });

    // Review 3, L2-3: answered inside the offer's window only.
    it('says the offer’s window’s end when it is earlier; none from it, once sent, or on a disputed session', async () => {
      const homeOf = async (...asked: Parameters<typeof homeWith>) =>
        (await studentHomeOf(tx, homeWith(...asked).store, STUDENT, HOME_CLOCK, WINDOWS))
          .assessmentClaimWaiting;
      const due = hoursFromNow(5);
      expect(
        (await homeOf([claim(2)], { ...AWAITING, offerDueAt: due, offerClosesAt: due }))?.answerBy,
      ).toBe(due.toISOString());
      expect(
        await homeOf([claim(2)], { ...AWAITING, offerDueAt: NOW, offerClosesAt: NOW }),
      ).toBeUndefined();
      expect(await homeOf([claim(2)], { ...AWAITING, state: 'offered' })).toBeUndefined();
      const disputed = { ...DONE, status: 'disputed' as const };
      expect(await homeOf([claim(2)], AWAITING, disputed)).toBeUndefined();
      // A claim on a `student_no_show` holds the outcome: the offer's time does not end it.
      const absent = { ...DONE, status: 'student_no_show' as const };
      expect(
        (await homeOf([claim(2)], { ...AWAITING, offerDueAt: NOW, offerClosesAt: NOW }, absent))
          ?.answerBy,
      ).toBe('2026-11-12T10:00:00.000Z');
    });

    it('answers none on a paused enrollment (004:T074: it shows nothing)', async () => {
      const { store } = storeOf({
        active: [row(E1)],
        sessions: { [E1]: [DONE] },
        cases: {
          [E1]: [
            {
              caseId: '0199d0a0-0000-7000-8000-0000000000f1',
              reason: 'teacher_suspended',
              status: 'open',
              createdAt: at('2026-11-05T12:00:00Z'),
            },
          ],
        },
        homeProgrammes: { [E1]: AWAITING },
        claims: [claim(2)],
      });
      const home = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
      expect(home).not.toHaveProperty('assessmentClaimWaiting');
    });
  });

  // 002:T233 (diff A G10; the owner's yes, round 2, 1): the programme waiting on the teacher's offer
  // and its due instant, a field of its own, as T047's; the one due first; none once due, none for
  // another state, none of a paused enrollment.
  describe('002:T233: the programme waiting on the teacher’s offer', () => {
    const awaiting = (
      offerDueAt: Date | null,
      state: 'awaiting_offer' | 'offered' | 'active' = 'awaiting_offer',
      // 006:T079 (rule d): a limit at the due instant, unless a case opens the time.
      {
        closesAt = offerDueAt,
        reportedAt = null,
      }: Partial<Record<'closesAt' | 'reportedAt', Date | null>> = {},
    ) => ({
      state,
      payByAt: null,
      offerDueAt,
      offerClosesAt: closesAt,
      offerReportedAt: reportedAt,
      assessmentKind: 'paid' as const,
    });
    const named2 = { [TEACHER]: 'أحمد سالم' };

    it('names the programme and the instant its offer is due by, the one due first', async () => {
      const { store } = storeOf({
        active: [row(E1), row(E2)],
        sessions: { [E1]: [DONE], [E2]: [DONE] },
        names: named2,
        homeProgrammes: { [E1]: awaiting(hoursFromNow(30)), [E2]: awaiting(hoursFromNow(20)) },
      });
      const home = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
      expect(home.awaitingOffer).toEqual({
        enrollmentId: E2,
        teacher: { teacherId: TEACHER, ...named('أحمد سالم') },
        offerDueAt: hoursFromNow(20).toISOString(),
        offerClosesAt: hoursFromNow(20).toISOString(),
      });
      expect(home.required).toEqual([]);
    });

    // 006:T079 (the owner, 2026-12-23; SRS DEC-183): late, it waits still, with the student's report.
    it('keeps a late one while its time is open, with the instant of the student’s report', async () => {
      const homeOf = async (programme: HomeProgrammeRow, held = [DONE]) => {
        const { store } = storeOf({
          active: [row(E1)],
          sessions: { [E1]: held },
          names: named2,
          homeProgrammes: { [E1]: programme },
        });
        return (await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS)).awaitingOffer;
      };
      const late = awaiting(hoursFromNow(-1), 'awaiting_offer', { closesAt: null });
      expect(await homeOf(late)).toEqual({
        enrollmentId: E1,
        teacher: { teacherId: TEACHER, ...named('أحمد سالم') },
        offerDueAt: hoursFromNow(-1).toISOString(),
      });
      const reported = awaiting(hoursFromNow(-3), 'awaiting_offer', {
        closesAt: null,
        reportedAt: hoursFromNow(-2),
      });
      expect(await homeOf(reported)).toMatchObject({ reportedAt: hoursFromNow(-2).toISOString() });
      // An assessment that ended held by nobody is the administration's, no offer to wait for.
      expect(await homeOf(late, [{ ...DONE, status: 'cancelled_by_admin' }])).toBeUndefined();
      expect(await homeOf(late, [{ ...DONE, status: 'student_no_show' }])).toBeDefined();
      // Both absent: owed one make-up, then as the student's own absence (sessions' `assessmentOutcomeOf`).
      const missed = { ...DONE, status: 'both_no_show' as const };
      expect(await homeOf(late, [missed])).toBeUndefined();
      expect(await homeOf(late, [missed, { ...missed, sequenceNumber: 2 }])).toBeDefined();
      expect(await homeOf({ ...late, assessmentKind: 'none' }, [])).toBeDefined();
    });

    it('answers none once the offer is due, for another state, with no due instant, and of a paused enrollment', async () => {
      for (const programme of [
        awaiting(NOW),
        awaiting(hoursFromNow(-1)),
        awaiting(null),
        awaiting(hoursFromNow(20), 'offered'),
        awaiting(hoursFromNow(20), 'active'),
      ]) {
        const { store } = storeOf({
          active: [row(E1)],
          sessions: { [E1]: [DONE] },
          names: named2,
          homeProgrammes: { [E1]: programme },
        });
        const home = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
        expect(home).not.toHaveProperty('awaitingOffer');
      }
      const paused = storeOf({
        active: [row(E1)],
        sessions: { [E1]: [DONE] },
        names: named2,
        cases: {
          [E1]: [
            {
              caseId: '0199d0a0-0000-7000-8000-0000000000f1',
              reason: 'teacher_suspended',
              status: 'open',
              createdAt: at('2026-11-05T12:00:00Z'),
            },
          ],
        },
        homeProgrammes: { [E1]: awaiting(hoursFromNow(20)) },
      });
      const home = await studentHomeOf(tx, paused.store, STUDENT, HOME_CLOCK, WINDOWS);
      expect(home).not.toHaveProperty('awaitingOffer');
    });
  });

  it('answers an enrollment awaiting payment enrolled, with no hero and no session', async () => {
    const { store } = storeOf({ active: [row(E1, { status: 'pending_payment' })] });
    const home = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
    expect(home).toEqual({ enrolled: true, required: [], upcoming: [] });
  });

  it('shows nothing of a paused enrollment: no session, no row (004:T074)', async () => {
    const { store } = storeOf({
      active: [row(E1)],
      sessions: { [E1]: [UNDER_WAY, ...E1_LATER] },
      names: { [TEACHER]: 'أحمد سالم' },
      cases: {
        [E1]: [
          {
            caseId: '0199d0a0-0000-7000-8000-0000000000f1',
            reason: 'teacher_suspended',
            status: 'open',
            createdAt: at('2026-11-05T12:00:00Z'),
          },
        ],
      },
      homeProgrammes: {
        [E1]: {
          state: 'offered',
          payByAt: hoursFromNow(24),
          offerDueAt: null,
          offerClosesAt: null,
          offerReportedAt: null,
          assessmentKind: 'paid',
        },
      },
      timeRequests: [
        { id: 'r1', enrollmentId: E1, answerDueAt: hoursFromNow(24), sentBy: 'teacher' },
      ],
    });
    const home = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
    expect(home).toEqual({ enrolled: true, required: [], upcoming: [] });
  });

  describe('«مطلوب منك» (FR-415)', () => {
    const MOVED = session(1, '2026-11-11T00:00:00Z');
    const OWN_MOVE = session(2, '2026-11-18T00:00:00Z');
    const OWED = session(3, '2026-11-08T12:00:00Z', 'postponed');
    const LAPSED = session(4, '2026-11-01T12:00:00Z', 'teacher_no_show');
    const world = () =>
      storeOf({
        active: [row(E1), row(E2), row(E3), row(E4)],
        sessions: { [E3]: [MOVED, OWN_MOVE, OWED, LAPSED] },
        names: { [TEACHER]: 'أحمد سالم' },
        homeProgrammes: {
          [E1]: {
            state: 'offered',
            payByAt: hoursFromNow(72),
            offerDueAt: null,
            offerClosesAt: null,
            offerReportedAt: null,
            assessmentKind: 'paid',
          },
          [E2]: {
            state: 'offered',
            payByAt: hoursFromNow(120),
            offerDueAt: null,
            offerClosesAt: null,
            offerReportedAt: null,
            assessmentKind: 'none',
          },
          // Its window passed: no row.
          [E4]: {
            state: 'offered',
            payByAt: hoursFromNow(-1),
            offerDueAt: null,
            offerClosesAt: null,
            offerReportedAt: null,
            assessmentKind: 'paid',
          },
        },
        pending: [MOVED.id, OWN_MOVE.id],
        requesters: { [MOVED.id]: TEACHER, [OWN_MOVE.id]: STUDENT },
        remedies: { [OWED.id]: 'awaiting_choice', [LAPSED.id]: 'proposed' },
        choiceCloses: { [OWED.id]: hoursFromNow(24), [LAPSED.id]: hoursFromNow(-2) },
        timeRequests: [
          { id: 'r1', enrollmentId: E3, answerDueAt: hoursFromNow(48), sentBy: 'teacher' },
          { id: 'r2', enrollmentId: E3, answerDueAt: hoursFromNow(1), sentBy: 'student' },
          { id: 'r3', enrollmentId: E4, answerDueAt: hoursFromNow(-3), sentBy: 'teacher' },
        ],
      });

    it('orders a payment first, then by the nearest deadline, each row with its real deadline', async () => {
      const { store } = world();
      const home = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
      expect(
        home.required.map(({ kind, enrollmentId, dueAt }) => [kind, enrollmentId, dueAt]),
      ).toEqual([
        ['pay_offer', E1, hoursFromNow(72).toISOString()],
        ['pay_renewal', E2, hoursFromNow(120).toISOString()],
        // The teacher's request, no new time chosen yet: 6 hours before the session (004:T090).
        ['answer_move', E3, '2026-11-10T18:00:00.000Z'],
        ['pick_makeup', E3, hoursFromNow(24).toISOString()],
        ['answer_time_change', E3, hoursFromNow(48).toISOString()],
      ]);
    });

    it('names the session a move request and a make-up are about, and each row’s teacher and package', async () => {
      const { store } = world();
      const { required } = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
      const byKind = new Map(required.map((one) => [one.kind, one]));
      expect(byKind.get('answer_move')?.session?.sessionId).toBe(MOVED.id);
      expect(byKind.get('pick_makeup')?.session?.sessionId).toBe(OWED.id);
      expect(byKind.get('pay_offer')?.session).toBeUndefined();
      expect(byKind.get('answer_time_change')?.session).toBeUndefined();
      for (const one of required) {
        expect(one.teacher).toEqual({ teacherId: TEACHER, ...named('أحمد سالم') });
        expect(one.summary.subject.id).toBe(SUBJECT);
      }
    });

    it('leaves out the student’s own move request and asks only for the teacher’s time changes', async () => {
      const { store, asked } = world();
      const { required } = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
      expect(required.filter(({ kind }) => kind === 'answer_move')).toHaveLength(1);
      expect(asked.timeRequests).toEqual([{ enrollmentIds: [E1, E2, E3, E4], sentBy: 'teacher' }]);
    });

    it('answers no row whose deadline has passed', async () => {
      const { store } = world();
      const { required } = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
      expect(required.some(({ enrollmentId }) => enrollmentId === E4)).toBe(false);
      expect(required.some(({ session: one }) => one?.sessionId === LAPSED.id)).toBe(false);
    });

    it('answers a programme awaiting the offer, or one paid, no row', async () => {
      const { store } = storeOf({
        active: [row(E1), row(E2)],
        names: { [TEACHER]: 'أحمد سالم' },
        homeProgrammes: {
          [E1]: {
            state: 'awaiting_offer',
            payByAt: null,
            offerDueAt: hoursFromNow(5),
            offerClosesAt: hoursFromNow(5),
            offerReportedAt: null,
            assessmentKind: 'paid',
          },
          [E2]: {
            state: 'active',
            payByAt: null,
            offerDueAt: null,
            offerClosesAt: null,
            offerReportedAt: null,
            assessmentKind: 'paid',
          },
        },
      });
      const { required } = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
      expect(required).toEqual([]);
    });

    it('reads a renewal by renewals’ own rule: offered, no assessment, recitation', async () => {
      const { store } = storeOf({
        active: [row(E1, { snapshotTrack: 'ijazah_track' }), row(E2)],
        names: { [TEACHER]: 'أحمد سالم' },
        homeProgrammes: {
          [E1]: {
            state: 'offered',
            payByAt: hoursFromNow(5),
            offerDueAt: null,
            offerClosesAt: null,
            offerReportedAt: null,
            assessmentKind: 'none',
          },
          [E2]: {
            state: 'offered',
            payByAt: hoursFromNow(6),
            offerDueAt: null,
            offerClosesAt: null,
            offerReportedAt: null,
            assessmentKind: 'none',
          },
        },
      });
      const { required } = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
      expect(required.map(({ kind, enrollmentId }) => [kind, enrollmentId])).toEqual([
        ['pay_offer', E1],
        ['pay_renewal', E2],
      ]);
    });

    // R3 integration (Q-D1 (a), the owner's word): «a month's instalment», the first payment T137
    // names, by programmes' own rule (`programme.get`'s `renewOpen`), asked in the same read for the
    // running programmes only, its deadline the month's due point.
    const monthly = () =>
      storeOf({
        active: [row(E1), row(E2), row(E3)],
        names: { [TEACHER]: 'أحمد سالم' },
        homeProgrammes: {
          [E1]: {
            state: 'active',
            payByAt: null,
            offerDueAt: null,
            offerClosesAt: null,
            offerReportedAt: null,
            assessmentKind: 'paid',
          },
          [E2]: {
            state: 'paused',
            payByAt: null,
            offerDueAt: null,
            offerClosesAt: null,
            offerReportedAt: null,
            assessmentKind: 'paid',
          },
          [E3]: {
            state: 'offered',
            payByAt: hoursFromNow(72),
            offerDueAt: null,
            offerClosesAt: null,
            offerReportedAt: null,
            assessmentKind: 'paid',
          },
        },
        monthPayments: { [E1]: hoursFromNow(30), [E3]: hoursFromNow(2) },
        timeRequests: [
          { id: 'r1', enrollmentId: E2, answerDueAt: hoursFromNow(5), sentBy: 'teacher' },
        ],
      });

    it('answers a month to pay by hand as a payment, first, by its due point', async () => {
      const { store } = monthly();
      const { required } = await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
      expect(required.map(({ kind, enrollmentId, dueAt }) => [kind, enrollmentId, dueAt])).toEqual([
        ['pay_month', E1, hoursFromNow(30).toISOString()],
        ['pay_offer', E3, hoursFromNow(72).toISOString()],
        ['answer_time_change', E2, hoursFromNow(5).toISOString()],
      ]);
      expect(required[0]?.session).toBeUndefined();
    });

    it('asks the months to pay of the running programmes only, in the one read', async () => {
      const { store, asked } = monthly();
      await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS);
      expect(asked.monthPayments).toEqual([[E1, E2]]);
    });

    it('answers no month row whose due point has passed', async () => {
      const { store } = storeOf({
        active: [row(E1)],
        homeProgrammes: {
          [E1]: {
            state: 'active',
            payByAt: null,
            offerDueAt: null,
            offerClosesAt: null,
            offerReportedAt: null,
            assessmentKind: 'paid',
          },
        },
        monthPayments: { [E1]: hoursFromNow(-1) },
      });
      expect((await studentHomeOf(tx, store, STUDENT, HOME_CLOCK, WINDOWS)).required).toEqual([]);
    });
  });

  // R3 integration (lane D's item 5): the move request's row by 004:T090's lapse
  // (`moveRequestLapsesAt`): `move_request_notice_hours` before the earlier of the session's time and
  // the new time; a request lapsed by then is no row.
  it('answers the teacher’s move request by its lapse, the notice before the earlier time, and none once lapsed', async () => {
    const MOVED = session(1, '2026-11-11T00:00:00Z');
    const world = (moveNoticeHours: number) =>
      studentHomeOf(
        tx,
        storeOf({
          active: [row(E1)],
          sessions: { [E1]: [MOVED] },
          pending: [MOVED.id],
          requesters: { [MOVED.id]: TEACHER },
          requestedTimes: {
            [MOVED.id]: { startsAt: at('2026-11-10T20:00:00Z'), timezone: 'Africa/Cairo' },
          },
        }).store,
        STUDENT,
        { ...HOME_CLOCK, moveNoticeHours },
        WINDOWS,
      );
    expect((await world(2)).required.map(({ kind, dueAt }) => [kind, dueAt])).toEqual([
      ['answer_move', '2026-11-10T18:00:00.000Z'],
    ]);
    // 12 hours before 20:00 is 08:00, before NOW (12:00): lapsed, no row.
    expect((await world(12)).required).toEqual([]);
  });
});

// 003:T139 (SRS DEC-134; FR-391, FR-415 as amended and new; the notes items 16, 17, 50ح, 55): the
// teacher's «اليوم» over the same reads as the day (`teacherTodayOf`) and the students' tab
// (`contextOf` over `activeOfTeacher`):
//   - «مطلوب منك»: a student's move request, a student's weekly-time change and the offer to write
//     after the assessment (`awaiting_offer` with its deadline), the nearest deadline first; a passed
//     deadline is no row, the teacher's own request is none, a paused enrollment has none;
//   - the hero: the session of the day under way or the nearest, with its join period;
//   - with none left today: the next session of all; and on every day exactly the 3 after it.
describe('003:T139: the teacher’s «اليوم» (FR-391, FR-415)', () => {
  // R3 integration: `move_request_notice_hours`, the move request's lapse (004:T090), at 6 here.
  const CLOCK = {
    now: NOW,
    joinLeadMinutes: 15,
    moveNoticeHours: 6,
    notHeldAnswerHours: { answer: 48, lead: 12 },
  };
  const hoursFromNow = (hours: number) => new Date(addMinutes(NOW, hours * 60));
  const NAMES = { [STUDENT]: 'يوسف علي', [OTHER_STUDENT]: 'زياد حسن' };
  // The day, Cairo's 10 November: one done, one under way at NOW (11:30 to 12:30), six later.
  const EARLY = session(1, '2026-11-10T06:00:00Z', 'done');
  const UNDER_WAY = session(2, '2026-11-10T11:30:00Z');
  const LATER = [13, 14, 15, 16, 17, 18].map((hour, index) =>
    session(3 + index, `2026-11-10T${hour}:00:00Z`),
  );
  const DAY = [EARLY, UNDER_WAY, ...LATER];
  const dayOf = (sessions: readonly EnrollmentSessionRow[]): DaySession[] =>
    sessions.map((one) => ({ enrollmentId: E1, ...one }));
  // Ahead on other days, for the empty day.
  const AHEAD = ['2026-11-12T12:00:00Z', '2026-11-13T12:00:00Z', '2026-11-14T12:00:00Z'];
  const E2_AHEAD = [session(1, '2026-11-11T12:00:00Z'), session(2, '2026-11-15T12:00:00Z')];

  it('answers every session of the day, the hero the one under way, with its join period', async () => {
    const { store } = storeOf({
      active: [row(E1)],
      sessions: { [E1]: DAY },
      day: dayOf(DAY),
      names: NAMES,
    });
    const today = await teacherHomeOf(tx, store, TEACHER, CLOCK, WINDOWS);
    expect(today.sessions).toHaveLength(8);
    expect(today.hero).toMatchObject({
      sessionId: UNDER_WAY.id,
      enrollmentId: E1,
      student: studentOf(STUDENT, 'يوسف علي'),
      join: { opensAt: '2026-11-10T11:15:00.000Z', closesAt: '2026-11-10T12:30:00.000Z' },
    });
    expect(today.next).toBeUndefined();
    // 002:T282 (SRS DEC-185): the 3 after the hero, not the rest of the day.
    expect(today.upcoming?.map(({ sessionId }) => sessionId)).toEqual(
      LATER.slice(0, 3).map(({ id }) => id),
    );
  });

  it('goes on to later days, of every enrollment, where today has fewer than 3 after the hero', async () => {
    const { store } = storeOf({
      active: [row(E1), row(E2, { studentUserId: OTHER_STUDENT })],
      sessions: { [E1]: [EARLY, UNDER_WAY, session(3, '2026-11-10T18:00:00Z')], [E2]: E2_AHEAD },
      day: dayOf([EARLY, UNDER_WAY, session(3, '2026-11-10T18:00:00Z')]),
      names: NAMES,
    });
    const today = await teacherHomeOf(tx, store, TEACHER, CLOCK, WINDOWS);
    expect(today.hero?.sessionId).toBe(UNDER_WAY.id);
    expect(today.upcoming?.map(({ startsAt, enrollmentId }) => [startsAt, enrollmentId])).toEqual([
      ['2026-11-10T18:00:00.000Z', E1],
      ['2026-11-11T12:00:00.000Z', E2],
      ['2026-11-15T12:00:00.000Z', E2],
    ]);
  });

  it('answers the next day’s session, its place and the 3 after it once today’s are over', async () => {
    const { store } = storeOf({
      active: [row(E1), row(E2, { studentUserId: OTHER_STUDENT })],
      sessions: { [E1]: [EARLY], [E2]: E2_AHEAD },
      day: dayOf([EARLY]),
      names: NAMES,
    });
    const today = await teacherHomeOf(tx, store, TEACHER, CLOCK, WINDOWS);
    expect(today.sessions).toHaveLength(1);
    expect(today.hero).toBeUndefined();
    expect(today.next).toMatchObject({ enrollmentId: E2, startsAt: '2026-11-11T12:00:00.000Z' });
    expect(today.next?.placed).toHaveLength(E2_AHEAD.length);
    expect(today.upcoming?.map(({ startsAt }) => startsAt)).toEqual(['2026-11-15T12:00:00.000Z']);
  });

  // 002:T243 (diff D, #12): «الحلقة n من m» reads the enrollment's sessions by time and by what
  // counts, as the student's hero does (003:T140), from the reads the day already makes.
  it('answers each session of the day, the hero and the next session with what their place is counted from', async () => {
    const PLACED = DAY.map((one) => ({
      startsAt: one.startsAt.toISOString(),
      status: one.status,
      counts: one.status === 'done',
    }));
    const { store } = storeOf({ active: [row(E1)], sessions: { [E1]: DAY }, day: dayOf(DAY) });
    const today = await teacherHomeOf(tx, store, TEACHER, CLOCK, WINDOWS);
    expect(today.sessions.map(({ placed }) => placed)).toEqual(DAY.map(() => PLACED));
    expect(today.hero?.placed).toEqual(PLACED);

    const empty = storeOf({ active: [row(E2)], sessions: { [E2]: E2_AHEAD }, day: [] });
    const ahead = await teacherHomeOf(tx, empty.store, TEACHER, CLOCK, WINDOWS);
    expect(ahead.next?.placed).toEqual(
      E2_AHEAD.map((one) => ({
        startsAt: one.startsAt.toISOString(),
        status: 'scheduled',
        counts: false,
      })),
    );
  });

  // PR #186's third review, m1: Cairo's midnight is 22:00 UTC.
  it('keeps a session that runs over midnight as the hero, before the new day’s own', async () => {
    const OVER = session(9, '2026-11-10T21:45:00Z');
    const NEXT = session(10, '2026-11-11T15:00:00Z');
    const { store } = storeOf({
      active: [row(E1)],
      sessions: { [E1]: [EARLY, OVER, NEXT] },
      day: dayOf([NEXT]),
      names: NAMES,
    });
    const home = (now: string) =>
      teacherHomeOf(tx, store, TEACHER, { ...CLOCK, now: new Date(now) }, WINDOWS);
    const over = await home('2026-11-10T22:15:00Z');
    expect(over.hero).toMatchObject({
      sessionId: OVER.id,
      join: { opensAt: '2026-11-10T21:30:00.000Z' },
    });
    expect(over.next).toBeUndefined();
    expect(over.upcoming?.map(({ sessionId }) => sessionId)).toEqual([NEXT.id]);
    // Once it ends, the day's own.
    expect((await home('2026-11-10T22:46:00Z')).hero?.sessionId).toBe(NEXT.id);
  });

  it('makes a session of the new day the hero from the instant its room opens before midnight', async () => {
    const SOON = session(9, '2026-11-10T22:05:00Z');
    const { store } = storeOf({
      active: [row(E1)],
      sessions: { [E1]: [EARLY, SOON] },
      day: dayOf([EARLY]),
      names: NAMES,
    });
    const home = (now: string) =>
      teacherHomeOf(tx, store, TEACHER, { ...CLOCK, now: new Date(now) }, WINDOWS);
    const early = await home('2026-11-10T21:49:59Z');
    expect(early.hero).toBeUndefined();
    expect(early.next?.sessionId).toBe(SOON.id);
    expect((await home('2026-11-10T21:50:00Z')).hero?.sessionId).toBe(SOON.id);
  });

  it('turns the hero to the next of the day once one ends, and answers none when the day is over', async () => {
    const { store } = storeOf({ active: [row(E1)], sessions: { [E1]: DAY }, day: dayOf(DAY) });
    const after = await teacherHomeOf(
      tx,
      store,
      TEACHER,
      { ...CLOCK, now: new Date('2026-11-10T12:31:00Z') },
      WINDOWS,
    );
    expect(after.hero?.sessionId).toBe(LATER[0]?.id);
    const over = await teacherHomeOf(
      tx,
      store,
      TEACHER,
      { ...CLOCK, now: new Date('2026-11-10T19:30:00Z') },
      WINDOWS,
    );
    expect(over.hero).toBeUndefined();
    expect(over.next).toBeUndefined();
  });

  it('on a day with no session: the next session of all enrollments and exactly the 3 after it', async () => {
    const { store } = storeOf({
      active: [row(E1), row(E2, { studentUserId: OTHER_STUDENT })],
      sessions: {
        [E1]: [EARLY, ...AHEAD.map((at, index) => session(3 + index, at))],
        [E2]: E2_AHEAD,
      },
      day: [],
      names: NAMES,
    });
    const today = await teacherHomeOf(tx, store, TEACHER, CLOCK, WINDOWS);
    expect(today.sessions).toEqual([]);
    expect(today.hero).toBeUndefined();
    expect(today.next).toMatchObject({
      enrollmentId: E2,
      startsAt: '2026-11-11T12:00:00.000Z',
      student: studentOf(OTHER_STUDENT, 'زياد حسن'),
    });
    expect(today.upcoming?.map(({ startsAt }) => startsAt)).toEqual([
      '2026-11-12T12:00:00.000Z',
      '2026-11-13T12:00:00.000Z',
      '2026-11-14T12:00:00.000Z',
    ]);
  });

  // Review 3, L3-1: the lists' rule (005:T044) on the day too.
  it('names no student whose gender was corrected, on the day', async () => {
    const { store } = storeOf({
      active: [row(E1)],
      sessions: { [E1]: DAY },
      day: dayOf(DAY),
      names: NAMES,
      otherGender: [STUDENT],
    });
    const today = await teacherHomeOf(tx, store, TEACHER, CLOCK, WINDOWS);
    expect(new Set(today.sessions.map(({ student }) => student.displayNameOrNull))).toEqual(
      new Set([null]),
    );
    expect(today.hero?.student.displayNameOrNull).toBeNull();
    expect(JSON.stringify(today)).not.toContain(NAMES[STUDENT]);
  });

  // Review 3, L2-1 (the owner, 2026-12-23): the students' claims that the assessment did not happen,
  // waiting on the teacher: a field of its own, as the student's `assessmentClaimWaiting`.
  describe('the students’ claims waiting on the teacher', () => {
    const HELD = session(1, '2026-11-09T12:00:00Z', 'done');
    const claim = (
      enrollmentId: string,
      hoursAgo: number,
      of: Partial<WaitingClaim['claim']> = {},
    ): WaitingClaim => ({
      enrollmentId,
      claim: {
        by: 'student',
        at: hoursFromNow(-hoursAgo),
        reason: 'لم يحضر المعلم',
        sessionId: HELD.id,
        answer: null,
        answeredAt: null,
        ...of,
      },
    });
    const programme = (change: Partial<HomeProgrammeRow> = {}): HomeProgrammeRow => ({
      state: 'awaiting_offer',
      payByAt: null,
      offerDueAt: hoursFromNow(1),
      offerClosesAt: hoursFromNow(1),
      offerReportedAt: null,
      assessmentKind: 'paid',
      ...change,
    });
    const waitingOf = async (data: Parameters<typeof storeOf>[0]) => {
      const { store } = storeOf({
        active: [row(E1), row(E2, { studentUserId: OTHER_STUDENT })],
        sessions: { [E1]: [HELD], [E2]: [HELD] },
        day: [],
        names: NAMES,
        homeProgrammes: { [E1]: programme(), [E2]: programme() },
        ...data,
      });
      return (await teacherHomeOf(tx, store, TEACHER, CLOCK, WINDOWS)).assessmentClaimsWaiting;
    };

    it('answers each with its student, its session and until when, the nearest first, on a day with sessions or none', async () => {
      const claims = [claim(E1, 2), claim(E2, 3)];
      const homeProgrammes = {
        [E1]: programme({ offerDueAt: hoursFromNow(5), offerClosesAt: hoursFromNow(5) }),
        [E2]: programme({ offerDueAt: hoursFromNow(1), offerClosesAt: hoursFromNow(1) }),
      };
      const expected = [
        {
          enrollmentId: E2,
          sessionId: HELD.id,
          startsAt: HELD.startsAt.toISOString(),
          student: studentOf(OTHER_STUDENT, 'زياد حسن'),
          answerBy: hoursFromNow(1).toISOString(),
        },
        {
          enrollmentId: E1,
          sessionId: HELD.id,
          startsAt: HELD.startsAt.toISOString(),
          student: studentOf(STUDENT, 'يوسف علي'),
          answerBy: hoursFromNow(5).toISOString(),
        },
      ];
      expect(await waitingOf({ claims, homeProgrammes })).toEqual(expected);
      expect(await waitingOf({ claims, homeProgrammes, day: dayOf(DAY) })).toEqual(expected);
    });

    it('answers none once an agreement would be refused, and none for his own claim or an answered one', async () => {
      const gone: Parameters<typeof storeOf>[0][] = [
        {},
        { claims: [claim(E1, 2)], homeProgrammes: { [E1]: programme({ state: 'offered' }) } },
        { claims: [claim(E1, 2)], homeProgrammes: { [E1]: programme({ state: 'closed' }) } },
        {
          claims: [claim(E1, 2)],
          homeProgrammes: { [E1]: programme({ offerDueAt: NOW, offerClosesAt: NOW }) },
        },
        {
          claims: [claim(E1, 48)],
          homeProgrammes: { [E1]: programme({ offerDueAt: null, offerClosesAt: null }) },
        },
        { claims: [claim(E1, 2)], sessions: { [E1]: [{ ...HELD, status: 'disputed' }] } },
        { claims: [claim(E1, 2, { by: 'teacher' })] },
        { claims: [claim(E1, 2, { answer: 'refused', answeredAt: NOW })] },
      ];
      for (const data of gone) expect(await waitingOf(data)).toBeUndefined();
      expect(await waitingOf({ claims: [claim(E1, 2)] })).toHaveLength(1);
    });
  });

  describe('«مطلوب منك»', () => {
    const MOVED = session(3, '2026-11-17T12:00:00Z');
    const OWN = session(4, '2026-11-24T12:00:00Z');
    const OTHERS_MOVE = session(1, '2026-11-12T12:00:00Z');
    /** 006:T079 (rule d): an assessment held, so an offer is owed on it. */
    const ASSESSED = session(2, '2026-11-09T12:00:00Z', 'done');

    it('answers a student’s move, a student’s time change and the offer to write, by the nearest deadline', async () => {
      const { store, asked } = storeOf({
        active: [row(E1), row(E2, { studentUserId: OTHER_STUDENT, snapshotTrack: 'ijazah_track' })],
        sessions: { [E1]: [MOVED, OWN], [E2]: [ASSESSED, OTHERS_MOVE] },
        day: [],
        names: NAMES,
        pending: [MOVED.id, OWN.id],
        requesters: { [MOVED.id]: STUDENT, [OWN.id]: TEACHER },
        // The student's new time, earlier than the session (004:T090).
        requestedTimes: {
          [MOVED.id]: { startsAt: new Date('2026-11-12T09:00:00Z'), timezone: 'Asia/Riyadh' },
        },
        homeProgrammes: {
          [E2]: {
            state: 'awaiting_offer',
            payByAt: null,
            offerDueAt: hoursFromNow(10),
            offerClosesAt: hoursFromNow(10),
            offerReportedAt: null,
            assessmentKind: 'paid',
          },
        },
        timeRequests: [
          { id: 'r1', enrollmentId: E1, answerDueAt: hoursFromNow(30), sentBy: 'student' },
          { id: 'r2', enrollmentId: E2, answerDueAt: hoursFromNow(5), sentBy: 'teacher' },
        ],
      });
      const today = await teacherHomeOf(tx, store, TEACHER, CLOCK, WINDOWS);
      expect(
        today.required?.map(({ kind, enrollmentId, dueAt, session }) => [
          kind,
          enrollmentId,
          dueAt,
          session?.sessionId,
        ]),
      ).toEqual([
        ['write_offer', E2, hoursFromNow(10).toISOString(), undefined],
        ['answer_time_change', E1, hoursFromNow(30).toISOString(), undefined],
        // 6 hours before the earlier of the two times, the new one (004:T090's lapse).
        ['answer_move', E1, '2026-11-12T03:00:00.000Z', MOVED.id],
      ]);
      // R3 integration (lane D's item 5): the move row carries the new time the student chose.
      expect(today.required?.[2]?.requested).toEqual({
        startsAt: '2026-11-12T09:00:00.000Z',
        timezone: 'Asia/Riyadh',
      });
      expect(today.required?.[0]?.requested).toBeUndefined();
      expect(today.required?.[0]?.student).toEqual(studentOf(OTHER_STUDENT, 'زياد حسن'));
      expect(today.required?.[0]?.summary).toMatchObject({ track: 'ijazah_track' });
      expect(asked.timeRequests).toEqual([{ enrollmentIds: [E1, E2], sentBy: 'student' }]);
    });

    it('answers no row whose deadline has passed, and no offer row before its deadline is set', async () => {
      const { store } = storeOf({
        active: [row(E1), row(E2, { studentUserId: OTHER_STUDENT })],
        sessions: { [E1]: [ASSESSED], [E2]: [ASSESSED] },
        day: [],
        homeProgrammes: {
          [E1]: {
            state: 'awaiting_offer',
            payByAt: null,
            offerDueAt: hoursFromNow(-1),
            offerClosesAt: hoursFromNow(-1),
            offerReportedAt: null,
            assessmentKind: 'paid',
          },
          [E2]: {
            state: 'awaiting_offer',
            payByAt: null,
            offerDueAt: null,
            offerClosesAt: null,
            offerReportedAt: null,
            assessmentKind: 'paid',
          },
        },
        timeRequests: [
          { id: 'r1', enrollmentId: E1, answerDueAt: hoursFromNow(-2), sentBy: 'student' },
        ],
      });
      expect((await teacherHomeOf(tx, store, TEACHER, CLOCK, WINDOWS)).required).toEqual([]);
    });

    // 006:T079 (SRS DEC-183): with no limit the offer stays to be written, late or not, and says so.
    it('keeps the offer to write while its time is open, past its due instant', async () => {
      const { store } = storeOf({
        active: [row(E1), row(E2, { studentUserId: OTHER_STUDENT })],
        sessions: { [E1]: [ASSESSED], [E2]: [] },
        day: [],
        homeProgrammes: {
          [E1]: {
            state: 'awaiting_offer',
            payByAt: null,
            offerDueAt: hoursFromNow(-30),
            offerClosesAt: null,
            offerReportedAt: hoursFromNow(-2),
            assessmentKind: 'paid',
          },
          // Held by nobody: the administration's.
          [E2]: {
            state: 'awaiting_offer',
            payByAt: null,
            offerDueAt: hoursFromNow(-30),
            offerClosesAt: null,
            offerReportedAt: null,
            assessmentKind: 'paid',
          },
        },
      });
      const { required } = await teacherHomeOf(tx, store, TEACHER, CLOCK, WINDOWS);
      expect(required).toMatchObject([
        {
          kind: 'write_offer',
          enrollmentId: E1,
          dueAt: hoursFromNow(-30).toISOString(),
          openEnded: true,
        },
      ]);
      // The student's report is theirs and the administration's, never the teacher's home's.
      expect(required?.[0]).not.toHaveProperty('reportedAt');
    });

    it('answers no offer row once the offer is sent or the programme runs', async () => {
      const { store } = storeOf({
        active: [row(E1), row(E2, { studentUserId: OTHER_STUDENT })],
        sessions: { [E1]: [], [E2]: [] },
        day: [],
        homeProgrammes: {
          [E1]: {
            state: 'offered',
            payByAt: hoursFromNow(24),
            offerDueAt: hoursFromNow(10),
            offerClosesAt: hoursFromNow(10),
            offerReportedAt: null,
            assessmentKind: 'paid',
          },
          [E2]: {
            state: 'active',
            payByAt: null,
            offerDueAt: hoursFromNow(10),
            offerClosesAt: hoursFromNow(10),
            offerReportedAt: null,
            assessmentKind: 'paid',
          },
        },
      });
      expect((await teacherHomeOf(tx, store, TEACHER, CLOCK, WINDOWS)).required).toEqual([]);
    });

    it('answers nothing of a paused enrollment (004:T074)', async () => {
      const { store } = storeOf({
        active: [row(E1)],
        sessions: { [E1]: [MOVED] },
        day: [],
        pending: [MOVED.id],
        requesters: { [MOVED.id]: STUDENT },
        cases: {
          [E1]: [
            {
              caseId: '0199d0a0-0000-7000-8000-0000000000f1',
              reason: 'teacher_suspended',
              status: 'open',
              createdAt: new Date('2026-11-05T12:00:00Z'),
            },
          ],
        },
        timeRequests: [
          { id: 'r1', enrollmentId: E1, answerDueAt: hoursFromNow(30), sentBy: 'student' },
        ],
      });
      const today = await teacherHomeOf(tx, store, TEACHER, CLOCK, WINDOWS);
      expect(today.required).toEqual([]);
      expect(today.next).toBeUndefined();
    });
  });
});
