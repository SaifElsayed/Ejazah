// T049 — the `enrollments` namespace as the user surface serves it (app-surface.md "`enrollments`
// and the teacher's lists"; FR-390, FR-392, FR-393, FR-395, M3).
//
// `enrollments.list` and `enrollments.get` are the student kind: an anonymous caller is
// UNAUTHENTICATED, a teacher FORBIDDEN, a suspended or banned student ACCOUNT_RESTRICTED, and none of
// them reaches the service. The service is handed the session's own account, never anything the
// input says, so a student asks only for their own enrollments; another student's enrollment is
// NOT_FOUND with no field. What the service answers is parsed by the output schema, which strips
// any field it does not name. The authorization gate (R-MOBILE-13, `pnpm check:authz`) reads these
// cases by path. What the lists answer is enrollment-lists.service.spec.ts's and the database's.
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { RateLimiter } from '../../platform/guards/rate-limit.guard.js';
import { createLogger } from '../../platform/logging/logger.js';
import { type AppServices, createAppContext, type UserSession } from '../../surfaces/context.js';
import {
  createAppCallerFactory,
  createAppRouter,
  toErrorShape,
} from '../../surfaces/procedures.js';
import {
  unusedCatalogServices,
  unusedCertificationServices,
  unusedModerationServices,
  unusedChatServices,
  unusedCheckoutServices,
  unusedDiscoveryServices,
  unusedIdentityServices,
  unusedSessionsServices,
  unusedTeacherProfileServices,
  unusedVerificationServices,
} from '../../surfaces/services.fixtures.js';
import { enrollmentsRouter } from './enrollments.router.js';
import type { BookingServices } from './index.js';

const CALLER = '0199d0a0-0000-7000-8000-0000000000e1';
const OWN = '0199d0a0-0000-7000-8000-0000000000e2';
const OTHERS = '0199d0a0-0000-7000-8000-0000000000e3';
const TEACHER = '0199d0a0-0000-7000-8000-0000000000e4';
const SUBJECT = '0199d0a0-0000-7000-8000-0000000000e5';

const surfaceRouter = createAppRouter({ enrollments: enrollmentsRouter });
const callerFor = createAppCallerFactory(surfaceRouter);
type Caller = ReturnType<typeof callerFor>;

type Who = 'student' | 'teacher' | 'suspended student' | 'banned student';

function sessionOf(who: Who, gender: 'male' | 'female' = 'female'): UserSession {
  const base = {
    userId: CALLER,
    sessionId: '0199d0a0-0000-7000-8000-0000000000e9',
    gender,
    preferredLanguage: 'ar' as const,
  };
  if (who === 'teacher') {
    return {
      ...base,
      role: 'teacher',
      accountStatus: 'active',
      teacher: {
        verificationStatus: 'approved',
        payoutVerified: true,
        applicationStatus: 'approved',
      },
    };
  }
  const accountStatus =
    who === 'suspended student' ? 'suspended' : who === 'banned student' ? 'banned' : 'active';
  return { ...base, role: 'student', accountStatus };
}

const item = {
  enrollmentId: OWN,
  teacher: {
    teacherId: TEACHER,
    displayName: 'أحمد سالم',
    displayNameOrNull: 'أحمد سالم',
    deleted: false,
  },
  summary: {
    subject: { id: SUBJECT, nameAr: 'حفظ القرآن', nameEn: 'Quran memorisation' },
    track: 'recitation' as const,
    sessionCount: 4,
    sessionDurationMinutes: 60 as const,
  },
  status: 'confirmed' as const,
  next: {
    sessionId: '0199d0a0-0000-7000-8000-000000000d01',
    sequenceNumber: 1,
    localDate: '2026-11-12',
    startTimeLocal: '09:00',
    timezone: 'Africa/Cairo',
    startsAt: '2026-11-12T07:00:00.000Z',
    endsAt: '2026-11-12T08:00:00.000Z',
    status: 'scheduled' as const,
    pendingCancellation: false,
    disputed: false,
  },
  upcoming: 4,
  completed: 0,
  remaining: 4,
  // 004:T074 (FR-506): additively, rule d.
  paused: false,
};

let calls: unknown[][];
/** What `enrollments.get`'s service answers in a spec that sets it, else the own enrollment. */
let enrollmentAnswer: Awaited<ReturnType<BookingServices['enrollment']>> | undefined;

const unreached = (name: string) => () => Promise.reject(new Error(`${name} is not reached here`));

const booking: BookingServices = {
  slots: unreached('booking.slots'),
  // 006:T041 (rule d): the time requests, which no case here reaches.
  timeRequests: {
    send: unreached('programme.timeRequests.send'),
    edit: unreached('programme.timeRequests.edit'),
    withdraw: unreached('programme.timeRequests.withdraw'),
    accept: unreached('programme.timeRequests.accept'),
    refuse: unreached('programme.timeRequests.refuse'),
    get: unreached('programme.timeRequests.get'),
    options: unreached('programme.timeRequests.options'),
    // 006:T042 (rule d): the next month's, which no case here reaches either.
    sendNext: unreached('programme.timeRequests.sendNext'),
    nextOptions: unreached('programme.timeRequests.nextOptions'),
    nextMonth: unreached('programme.timeRequests.nextMonth'),
    nextLeaving: unreached('programme.timeRequests.nextLeaving'),
  },
  // 006:T007 (rule d): the programme's services, which no case here reaches.
  // 006:T008 (rule d): `programme.cancel` and `programme.request` too.
  programme: {
    offer: unreached('programme.offer'),
    cancel: unreached('programme.cancel'),
    // 006:T079 (rule d): the report of a late offer.
    reportLateOffer: unreached('programme.reportLateOffer'),
    request: unreached('programme.request'),
    // 006:T018 (rule d): `programme.get`.
    get: unreached('programme.get'),
    // 006:T016 (rule d): `programme.autoRenewOff` too.
    autoRenewOff: unreached('programme.autoRenewOff'),
    // 006:T029 (rule d): the assessment's two ends.
    noSuitableTime: unreached('programme.noSuitableTime'),
    requestRefund: unreached('programme.requestRefund'),
    // B-FA lane r2 (rule d): `programme.setRenewal` too.
    setRenewal: unreached('programme.setRenewal'),
    // R4 006:T049 (rule d).
    updateNotes: unreached('programme.notes.update'),
  },
  enrollments: async (...args) => {
    calls.push(['enrollments', ...args]);
    // A field no schema names, as a careless service might add it: stripped (R-HONEST-4).
    return { items: [{ ...item, price_piasters: 100_000 }] } as never;
  },
  enrollment: async (...args) => {
    calls.push(['enrollment', ...args]);
    if (args[1].enrollmentId !== OWN) throw new DomainError('NOT_FOUND');
    return (
      enrollmentAnswer ?? {
        ...item,
        sessions: [item.next],
        complaintOpen: false,
        ijazahRequest: null,
      }
    );
  },
  // 003:T137: the student's home; a field no schema names, as a careless service might add it.
  home: async (...args) => {
    calls.push(['home', ...args]);
    return {
      enrolled: true,
      required: [],
      upcoming: [{ ...item.next, enrollmentId: OWN, teacher: item.teacher, summary: item.summary }],
      price_piasters: 100_000,
    } as never;
  },
  students: unreached('teacher.students.list'),
  student: unreached('teacher.students.get'),
  today: unreached('teacher.today'),
};

beforeEach(() => {
  calls = [];
  enrollmentAnswer = undefined;
});

function callerAs(session: UserSession | null): Caller {
  const services: AppServices = {
    settings: { read: async () => Promise.reject(new Error('no setting in this spec')) },
    publicConfig: { supportEmail: 'support@ijazah.invalid' },
    subjects: { listActive: async () => [] },
    identity: unusedIdentityServices,
    verification: unusedVerificationServices,
    teacherProfile: unusedTeacherProfileServices,
    catalog: unusedCatalogServices,
    discovery: unusedDiscoveryServices,
    booking,
    checkout: unusedCheckoutServices,
    sessions: unusedSessionsServices,
    chat: unusedChatServices,
    certification: unusedCertificationServices,
    moderation: unusedModerationServices,
  };
  const log = createLogger({ level: 'info', destination: { write: () => undefined } });
  const rateLimiter = { check: vi.fn(async () => undefined) } as unknown as RateLimiter;
  return callerFor(
    createAppContext({ session, log, rateLimiter, clientAddress: '203.0.113.9', services }),
  );
}

const refused = (code: string) =>
  expect.objectContaining({ cause: expect.objectContaining({ code }) });

const calls$ = {
  list: (caller: Caller) => caller.enrollments.list({ tab: 'active' }),
  get: (caller: Caller) => caller.enrollments.get({ enrollmentId: OWN }),
  home: (caller: Caller) => caller.enrollments.home({}),
};

// 003:T137 (FR-390, FR-415, FR-416): the student's home is the student kind, over the session's own
// account; the input names nothing, so another student's or a teacher's home cannot be asked for.
describe("'enrollments.home' (003:T137)", () => {
  it("refuses an anonymous caller UNAUTHENTICATED before the service: 'enrollments.home'", async () => {
    await expect(calls$.home(callerAs(null))).rejects.toEqual(refused('UNAUTHENTICATED'));
    expect(calls).toEqual([]);
  });

  it("refuses a teacher FORBIDDEN before the service: 'enrollments.home'", async () => {
    await expect(calls$.home(callerAs(sessionOf('teacher')))).rejects.toEqual(refused('FORBIDDEN'));
    expect(calls).toEqual([]);
  });

  it("refuses a suspended or a banned student ACCOUNT_RESTRICTED before the service: 'enrollments.home'", async () => {
    for (const who of ['suspended student', 'banned student'] as const) {
      await expect(calls$.home(callerAs(sessionOf(who))), who).rejects.toEqual(
        refused('ACCOUNT_RESTRICTED'),
      );
    }
    expect(calls).toEqual([]);
  });

  it('refuses an input naming another student VALIDATION_FAILED before the service, in both directions', async () => {
    for (const gender of ['female', 'male'] as const) {
      const thrown: unknown = await callerAs(sessionOf('student', gender))
        .enrollments.home({ studentUserId: OTHERS } as never)
        .catch((error: unknown) => error);
      expect(toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body.code).toBe(
        'VALIDATION_FAILED',
      );
    }
    expect(calls).toEqual([]);
  });

  it('hands the service the session’s own account and strips a field the schema does not name', async () => {
    const answer = await calls$.home(callerAs(sessionOf('student')));
    expect(calls).toEqual([['home', CALLER]]);
    expect(answer).not.toHaveProperty('price_piasters');
    expect(answer.upcoming[0]?.enrollmentId).toBe(OWN);
  });
});

describe("'enrollments.list' (T049)", () => {
  it("refuses an anonymous caller UNAUTHENTICATED before the service: 'enrollments.list'", async () => {
    await expect(calls$.list(callerAs(null))).rejects.toEqual(refused('UNAUTHENTICATED'));
    expect(calls).toEqual([]);
  });

  it("refuses a teacher FORBIDDEN before the service: 'enrollments.list'", async () => {
    await expect(calls$.list(callerAs(sessionOf('teacher')))).rejects.toEqual(refused('FORBIDDEN'));
    expect(calls).toEqual([]);
  });

  it("refuses a suspended or a banned student ACCOUNT_RESTRICTED before the service: 'enrollments.list'", async () => {
    for (const who of ['suspended student', 'banned student'] as const) {
      await expect(calls$.list(callerAs(sessionOf(who))), who).rejects.toEqual(
        refused('ACCOUNT_RESTRICTED'),
      );
    }
    expect(calls).toEqual([]);
  });

  it("hands the service the session's own account, whatever the input says, in both directions", async () => {
    for (const gender of ['female', 'male'] as const) {
      await callerAs(sessionOf('student', gender)).enrollments.list({
        tab: 'ended',
        cursor: OWN,
        userId: OTHERS,
        studentUserId: OTHERS,
        gender: gender === 'female' ? 'male' : 'female',
      } as never);
    }
    expect(calls).toEqual([
      // 006:T052 (FR-803): each with its own session's gender, for `bookAgainOpen`'s predicate.
      ['enrollments', CALLER, { tab: 'ended', cursor: OWN }, 'female'],
      ['enrollments', CALLER, { tab: 'ended', cursor: OWN }, 'male'],
    ]);
  });

  it('answers the items parsed by the output schema, which strips a field it does not name', async () => {
    const answer = await calls$.list(callerAs(sessionOf('student')));
    expect(answer).toEqual({ items: [item] });
  });

  it('refuses a tab it does not know VALIDATION_FAILED before the service', async () => {
    const thrown: unknown = await callerAs(sessionOf('student'))
      .enrollments.list({ tab: 'cancelled' } as never)
      .catch((error: unknown) => error);
    expect(toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body.code).toBe(
      'VALIDATION_FAILED',
    );
    expect(calls).toEqual([]);
  });
});

describe("'enrollments.get' (T049)", () => {
  it("refuses an anonymous caller UNAUTHENTICATED before the service: 'enrollments.get'", async () => {
    await expect(calls$.get(callerAs(null))).rejects.toEqual(refused('UNAUTHENTICATED'));
    expect(calls).toEqual([]);
  });

  it("refuses a teacher FORBIDDEN before the service: 'enrollments.get'", async () => {
    await expect(calls$.get(callerAs(sessionOf('teacher')))).rejects.toEqual(refused('FORBIDDEN'));
    expect(calls).toEqual([]);
  });

  it("refuses a suspended or a banned student ACCOUNT_RESTRICTED before the service: 'enrollments.get'", async () => {
    for (const who of ['suspended student', 'banned student'] as const) {
      await expect(calls$.get(callerAs(sessionOf(who))), who).rejects.toEqual(
        refused('ACCOUNT_RESTRICTED'),
      );
    }
    expect(calls).toEqual([]);
  });

  it('answers the student’s own enrollment with its sessions, asked as the session’s account', async () => {
    const answer = await calls$.get(callerAs(sessionOf('student')));
    expect(answer.sessions).toEqual([item.next]);
    expect(calls).toEqual([['enrollment', CALLER, { enrollmentId: OWN }]]);
  });

  it('answers a deleted teacher deleted, with no name, the deprecated name empty (T007, FR-426)', async () => {
    const deleted = { teacherId: TEACHER, displayName: '', displayNameOrNull: null, deleted: true };
    enrollmentAnswer = {
      ...item,
      teacher: deleted,
      sessions: [item.next],
      complaintOpen: false,
      ijazahRequest: null,
    };
    const answer = await calls$.get(callerAs(sessionOf('student')));
    expect(answer.teacher).toEqual(deleted);
  });

  // 006:T019 (B-P4's conflict check, Q-4 (a), Q-3 (a), the owner, 2026-11-25): a programme of a
  // 60-session offer holds 61 sessions with its assessment; the output schema's old cap of 52 failed
  // the whole read. The marker passes the output schema to the phone.
  it('answers a 60-session offer’s programme (61 sessions) with its programme marker (006, Q-4 (a))', async () => {
    const programme = {
      state: 'offered' as const,
      payBy: '2026-11-25T16:00:00.000Z',
      payReminderFrom: '2026-11-25T04:00:00.000Z',
    };
    enrollmentAnswer = {
      ...item,
      summary: { ...item.summary, track: 'ijazah_track', sessionCount: 61 },
      programme,
      sessions: [item.next],
      complaintOpen: false,
      ijazahRequest: null,
    };
    const answer = await calls$.get(callerAs(sessionOf('student')));
    expect(answer.summary.sessionCount).toBe(61);
    expect(answer.programme).toEqual(programme);
  });

  it('sends another student’s enrollment NOT_FOUND with no field: the code and its message alone', async () => {
    const thrown: unknown = await callerAs(sessionOf('student'))
      .enrollments.get({ enrollmentId: OTHERS })
      .catch((error: unknown) => error);
    expect(toErrorShape(thrown as Parameters<typeof toErrorShape>[0])).toEqual({
      status: 404,
      body: { code: 'NOT_FOUND', message: 'Not found.' },
      unexpected: false,
    });
  });

  it('refuses an enrollment id that is not a UUID VALIDATION_FAILED before the service', async () => {
    const thrown: unknown = await callerAs(sessionOf('student'))
      .enrollments.get({ enrollmentId: 'not-an-id' })
      .catch((error: unknown) => error);
    expect(toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body.code).toBe(
      'VALIDATION_FAILED',
    );
    expect(calls).toEqual([]);
  });
});
