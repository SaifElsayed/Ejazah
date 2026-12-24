// 006:T018 (FR-726, FR-727; app-surface.md `programme.get`, admin-surface.md `programmes.queue` and
// `programmes.get`) — the reads over stores stood in memory: what each answers and to whom.
//   - `programme.get`: the two parties only (anyone else NOT_FOUND, as an unknown id); the card to
//     the student alone and never its token (SC-707); `payeePending` as payments' entry answers it;
//     `payBlocked`, `teacherUnavailable`, `chargePending`, `renewOpen` and the due point derived from
//     the paid month's sessions;
//   - `programmes.queue`: oldest first in pages, a `no_offer` item with whether the assessment was
//     held, a `pay_blocked` one with whether the payout account is verified now;
//   - `programmes.get`: the orders by kind, the items with their reasons, `cardSaved` a boolean, and
//     whether the assessment was held on a closed programme with no `assessment` release.
// The rows against Postgres are `tests/db-integrity/programme-reads.spec.ts`'.
import { MAX_PROGRAMME_SESSION_COUNT, programmeGetOutput } from '@ijazah/contracts';
import { piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { assessmentOutcomeHeld } from './programme-close.service.js';
import {
  checkedProgrammeRenew,
  createProgrammeAdminReads,
  type ProgrammeAdminReadPayments,
  type ProgrammeAdminReadStore,
  type ProgrammeLog,
  type ProgrammeReadPayments,
  type PairNotes,
  type ProgrammeReadStore,
  type ProgrammeRenewStore,
  readProgramme,
} from './programmes.service.js';
import type {
  ProgrammeMonthRow,
  ProgrammeRequestView,
  ProgrammeView,
} from './programmes.repository.js';
import type { NotesClosed } from './pair-notes-closed.js';
import {
  type AutomaticOrderFacts,
  type MonthOrders,
  offerSessionCountMaxOf,
  type OfferTiming,
} from './programmes.rules.js';

const tx = {} as Transaction;
const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ENROLLMENT = id(1);
const STUDENT = id(2);
const TEACHER = id(3);
const STRANGER = id(4);
const NOW = new Date('2026-12-10T10:00:00Z');
/** Month 2's last session ends on 2026-12-12 at 18:00: the due point. */
const DUE = new Date('2026-12-12T18:00:00Z');
const EARLY_DAYS = 3;
/** §3.14: `programme_stop_request_days` (7) and `programme_pay_reminder_hours` (12, DEC-114). */
const STOP_DAYS = 7;
const REMINDER_HOURS = 12;
/** §3.14: `programme_offer_hours` (24); 006:T079: a limit of 24 hours too, unless a case opens it. */
const OFFER_TIMING: OfferTiming = { offerHours: 24, limitHours: 24, quietDays: 7 };
/** The assessment ended 2026-12-09 18:00: the offer is open to send until 2026-12-10 18:00. */
const ASSESSMENT_END = new Date('2026-12-09T18:00:00Z');
/** The reserved weekly time's length and the programme package's three prices. */
const OFFER_TERMS = {
  slotMinutes: 60,
  prices: {
    m30_piasters: piasters(25_000),
    m45_piasters: piasters(30_000),
    m60_piasters: piasters(35_000),
  },
};

/** 006:T035 (B-FA lane k, rule d; FR-765): the terms as the read shows them, with the offer's cap. */
// 006:T049: and the pair's notes, none here.
const OFFER_TERMS_SHOWN = { ...OFFER_TERMS, maxSessionCount: 200, lastNotes: null };

/** 006:T046 (SRS DEC-128): the teacher's «ملاحظات التقييم» at the offer. */
const NOTES = 'يحفظ جزء عم\nجاهز\nعشرة أشهر';

const VIEW: ProgrammeView = {
  enrollmentId: ENROLLMENT,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
  status: 'confirmed',
  state: 'active',
  offerDueAt: new Date('2026-10-02T10:00:00Z'),
  // 006:T079 (rule d): its time was open.
  offerClosesAt: null,
  payByAt: new Date('2026-10-03T10:00:00Z'),
  offer: {
    // 006:T046 (FR-794): the teacher's notes.
    assessmentNotes: NOTES,
    offeredAt: new Date('2026-10-01T10:00:00Z'),
    durationMinutes: 45,
    sessionCount: 40,
    total_piasters: piasters(1_000_000),
  },
  plan: 'monthly',
  monthsPaid: 2,
  monthCount: 10,
  pausedAt: null,
  closedAt: null,
  // 006:T028 (rule d): after a paid assessment.
  assessmentKind: 'paid',
  bookedAt: null,
  // B-FA lane x (rule d): the programme's track.
  track: 'ijazah_track',
};

const SESSIONS = [
  { programmeMonth: 1, endsAt: new Date('2026-11-14T18:00:00Z') },
  { programmeMonth: 2, endsAt: DUE },
  { programmeMonth: 2, endsAt: new Date('2026-12-05T18:00:00Z') },
];

const NO_ORDERS: MonthOrders = {
  cardSaved: false,
  payable: false,
  processing: false,
  automatic: null,
};

/** The month's automatic order, `created` and unexpired unless changed. */
function automaticOrder(change: Partial<AutomaticOrderFacts> = {}): AutomaticOrderFacts {
  return {
    paymentId: id(7),
    status: 'created',
    expiresAt: new Date('2026-12-10T10:05:00Z'),
    declineKind: null,
    attempt: 0,
    failedAt: null,
    ...change,
  };
}

/** The same programme as the renewal's check reads it. */
function monthRowOf(view: ProgrammeView): ProgrammeMonthRow {
  return {
    enrollmentId: view.enrollmentId,
    studentUserId: view.studentUserId,
    teacherUserId: view.teacherUserId,
    // 006:T028 (rule d): the programme's track (ADR 0027).
    track: 'ijazah_track',
    status: view.status,
    state: view.state,
    plan: view.plan,
    monthsPaid: view.monthsPaid,
    monthCount: view.monthCount,
    nextDueAt: null,
    firstFailureAt: null,
    retriesDone: 0,
    slotId: id(6),
    timezone: 'Africa/Cairo',
    offerSessionCount: 40,
    // 006:T040 (rule d; §H 52 (1)): the current weekly times.
    weeklyTimes: 1,
    offerTotal_piasters: piasters(1_000_000),
    // 006:T026 (W-1 (b), rule d).
    assessmentKind: 'paid',
    rates: { teacherSharePercent: 70, assessmentTeacherPercent: 70, halfReleasePercent: 25 },
  };
}

function readStoreOf(overrides: Partial<ProgrammeReadStore> = {}): ProgrammeReadStore {
  return {
    viewOf: async (_tx, enrollmentId) => (enrollmentId === ENROLLMENT ? VIEW : null),
    sessionsOf: async () => SESSIONS,
    payBlockedOpen: async () => false,
    standingOf: async () => ({
      accountStatus: 'active',
      teacher: { verificationStatus: 'approved', applicationStatus: 'approved' },
    }),
    clock: async () => NOW,
    openCaseOf: async () => null,
    // B-P4 round 2 (Q-B2 (a), Q-B3 (a)): the offer's window and terms, and an open stop.
    assessmentOutcome: async () => ({ kind: 'delivered', endsAt: ASSESSMENT_END }),
    lastExtendedAt: async () => null,
    // 006:T079 (rule d): no item of a late offer.
    openNoOfferItem: async () => null,
    offerTermsOf: async () => OFFER_TERMS,
    stopRequestOpen: async () => false,
    // B-FA lane x (rule d; Q-p3).
    refundRequestOpen: async () => false,
    // 006:T040 (rule d; §H 45): no swap, no free time unless a case names them.
    offerSwapsOf: async () => [],
    freeTimesOf: async () => [],
    // 006:T048 (rule d): no weekly time listed, nothing to stretch, unless a case names them.
    weeklyTimesOf: async () => [],
    stretchesOf: async () => new Map(),
    // 006:T049: the pair has no notes on the track unless a case says so.
    pairNotesOf: async () => null,
    // 006:T050 (rule d): a closed programme's offer did not lapse unless a case says so.
    offerLapsed: async () => false,
    ...overrides,
  } as ProgrammeReadStore;
}

function paymentsOf(overrides: Partial<ProgrammeReadPayments> = {}): ProgrammeReadPayments {
  return {
    payee: { unverifiedInLiveMode: async () => false },
    monthOrders: async () => ({ ...NO_ORDERS, cardSaved: true }),
    // B-MW lane h, Q-h2 (§H 68 (4)): the processed assessment order's gross, 500 EGP.
    assessmentPaidOf: async () => piasters(50_000),
    // A stand-in that knows more than it should say: the read hands on last4 and brand alone.
    cardOf: async () =>
      ({ last4: '4242', brand: 'Visa', token: 'placeholder-card-token' }) as {
        last4: string;
        brand: string;
      },
    ...overrides,
  };
}

/** B-MW lane h, round 7: a log that writes nowhere. */
const QUIET: ProgrammeLog = { info: () => undefined };

const read = (
  userId: string,
  {
    store = readStoreOf(),
    payments = paymentsOf(),
    enrollmentId = ENROLLMENT,
    log = QUIET,
    notesClosed = async () => null,
    offerTiming = OFFER_TIMING,
  }: {
    store?: ProgrammeReadStore;
    payments?: ProgrammeReadPayments;
    enrollmentId?: string;
    log?: ProgrammeLog;
    /** 005:T043: the notes' edit open unless a case says so. */
    notesClosed?: NotesClosed;
    offerTiming?: OfferTiming;
  } = {},
) =>
  readProgramme(tx, userId, enrollmentId, {
    payments,
    log,
    earlyDays: EARLY_DAYS,
    stopDays: STOP_DAYS,
    reminderHours: REMINDER_HOURS,
    offerTiming,
    // 006:T029 (rule d; Q-s10 (a)).
    answerHours: { answer: 48, lead: 12 },
    store,
    notesClosed,
  });

describe('programme.get (006:T018, FR-726)', () => {
  it('answers the student the programme, the offer, the months and the saved card', async () => {
    expect(await read(STUDENT)).toStrictEqual({
      state: 'active',
      offerDueAt: '2026-10-02T10:00:00.000Z',
      payBy: '2026-10-03T10:00:00.000Z',
      offer: {
        // 006:T046 (FR-794, FR-797): the notes, each old field carrying them.
        assessmentNotes: NOTES,
        level: NOTES,
        readiness: NOTES,
        expectedLength: NOTES,
        durationMinutes: 45,
        sessionCount: 40,
        total_piasters: piasters(1_000_000),
        sessionPrice_piasters: piasters(25_000),
        offeredAt: '2026-10-01T10:00:00.000Z',
        // 006:T048 (rule d): no weekly time in this double.
        times: [],
      },
      plan: 'monthly',
      monthsPaid: 2,
      monthCount: 10,
      nextDueAt: DUE.toISOString(),
      paused: null,
      renewOpen: false,
      chargePending: false,
      payeePending: false,
      payBlocked: false,
      teacherUnavailable: false,
      card: { last4: '4242', brand: 'Visa' },
      // 006:T019, T020 (B-P4): neither instant on an active programme.
      stopRequestFrom: null,
      payReminderFrom: null,
      // B-P4 round 2: the teacher's fields, never the student's.
      offerTerms: null,
      stopRequestOpen: false,
      // B-FA lane x (rule d; Q-p3).
      assessmentKind: 'paid',
      refundRequestOpen: false,
      // B-MW lane h, Q-h2 (rule d).
      assessmentPaid_piasters: piasters(50_000),
      // 006:T049: the pair has none on the track.
      notes: null,
    });
  });

  // B-P4 round 2 (the owner's delegation to the review session, 2026-11-25; Q-B2 (a)): the teacher's
  // offer form reads the reserved weekly time's length and the package's three prices from the
  // server while the offer is open to send: `awaiting_offer`, the enrollment `confirmed`, the
  // assessment delivered and the deadline not passed, `programme.offer`'s own window
  // (`offerWindowOf`: the assessment's end + 24 hours, or a later extension's). Null otherwise, and
  // always to the student. Example: the assessment ended Wed 9 Dec 18:00, the read Thu 10:00 → terms;
  // Thu 18:00:01 → null.
  describe('offerTerms (B-P4 round 2, Q-B2 (a))', () => {
    const awaiting: ProgrammeView = {
      ...VIEW,
      state: 'awaiting_offer',
      offer: null,
      plan: null,
      monthsPaid: 0,
      monthCount: null,
      payByAt: null,
    };

    it('answers the teacher the slot’s length and the three prices while the offer is open', async () => {
      const store = readStoreOf({ viewOf: async () => awaiting });
      expect((await read(TEACHER, { store })).offerTerms).toEqual(OFFER_TERMS_SHOWN);
    });

    it('answers the student null on the same programme', async () => {
      const store = readStoreOf({ viewOf: async () => awaiting });
      expect((await read(STUDENT, { store })).offerTerms).toBeNull();
    });

    it('answers null once the deadline passed, the last extension’s counted', async () => {
      const late = new Date('2026-12-10T18:00:01Z');
      const passed = readStoreOf({ viewOf: async () => awaiting, clock: async () => late });
      expect((await read(TEACHER, { store: passed })).offerTerms).toBeNull();
      const extended = readStoreOf({
        viewOf: async () => awaiting,
        clock: async () => late,
        lastExtendedAt: async () => new Date('2026-12-10T12:00:00Z'),
      });
      expect((await read(TEACHER, { store: extended })).offerTerms).toEqual(OFFER_TERMS_SHOWN);
    });

    it('answers null while the assessment is not delivered', async () => {
      for (const outcome of [
        { kind: 'waiting' },
        { kind: 'ended', endsAt: ASSESSMENT_END },
      ] as const) {
        const store = readStoreOf({
          viewOf: async () => awaiting,
          assessmentOutcome: async () => outcome,
        });
        expect((await read(TEACHER, { store })).offerTerms).toBeNull();
      }
    });

    it('answers null once the programme left awaiting_offer, or its enrollment is not confirmed', async () => {
      expect((await read(TEACHER)).offerTerms).toBeNull();
      const cancelled = readStoreOf({
        viewOf: async () => ({ ...awaiting, status: 'cancelled' }),
      });
      expect((await read(TEACHER, { store: cancelled })).offerTerms).toBeNull();
    });
  });

  // 006:T079 (the owner, 2026-12-23; SRS DEC-183): with no limit the teacher's form stays open past the
  // due instant, and the student reads from when they may report it, and their own report's instant.
  describe('the late offer (006:T079)', () => {
    const awaiting: ProgrammeView = {
      ...VIEW,
      state: 'awaiting_offer',
      offer: null,
      plan: null,
      monthsPaid: 0,
      monthCount: null,
      payByAt: null,
    };
    const OPEN: OfferTiming = { offerHours: 24, limitHours: 0, quietDays: 7 };
    const FROM = '2026-12-10T18:00:00.000Z';
    const late = async () => new Date('2026-12-15T10:00:00Z');

    it('keeps the teacher’s form open past the due instant, and tells them of no report', async () => {
      const store = readStoreOf({ viewOf: async () => awaiting, clock: late });
      const answer = await read(TEACHER, { store, offerTiming: OPEN });
      expect(answer.offerTerms).toEqual(OFFER_TERMS_SHOWN);
      expect(answer).not.toHaveProperty('offerReport');
      expect(answer).not.toHaveProperty('offerClosesAt');
    });

    it('answers the student from when they may report it, then the report’s instant', async () => {
      const store = readStoreOf({ viewOf: async () => awaiting });
      expect((await read(STUDENT, { store, offerTiming: OPEN })).offerReport).toEqual({
        from: FROM,
        reportedAt: null,
      });
      const reportedAt = new Date('2026-12-10T18:05:00Z');
      const reported = readStoreOf({
        viewOf: async () => awaiting,
        clock: late,
        openNoOfferItem: async () => ({ id: id(41), reportedAt }),
      });
      const answer = await read(STUDENT, { store: reported, offerTiming: OPEN });
      expect(answer.offerReport).toEqual({ from: FROM, reportedAt: reportedAt.toISOString() });
      expect(programmeGetOutput.parse(answer).offerReport).toEqual(answer.offerReport);
    });

    it('offers no report while the assessment is not delivered, nor once the offer is sent', async () => {
      const waiting = readStoreOf({
        viewOf: async () => awaiting,
        assessmentOutcome: async () => ({ kind: 'waiting' }),
      });
      expect(await read(STUDENT, { store: waiting, offerTiming: OPEN })).not.toHaveProperty(
        'offerReport',
      );
      expect(await read(STUDENT, { offerTiming: OPEN })).not.toHaveProperty('offerReport');
    });

    it('answers the limit’s instant where one is set', async () => {
      const closing = new Date('2026-12-11T18:00:00Z');
      const store = readStoreOf({ viewOf: async () => ({ ...awaiting, offerClosesAt: closing }) });
      expect((await read(STUDENT, { store })).offerClosesAt).toBe(closing.toISOString());
    });
  });

  // B-P4 round 2 (Q-B3 (a)): the teacher's stop button gives way to «request sent» while a `stop`
  // request is open; false to the student whatever is open.
  describe('stopRequestOpen (B-P4 round 2, Q-B3 (a))', () => {
    const paused: ProgrammeView = {
      ...VIEW,
      state: 'paused',
      pausedAt: new Date('2026-11-23T16:00:00Z'),
    };
    const open = readStoreOf({ viewOf: async () => paused, stopRequestOpen: async () => true });

    it('answers the teacher true while a stop request is open', async () => {
      expect((await read(TEACHER, { store: open })).stopRequestOpen).toBe(true);
    });

    it('answers the student false while one is open', async () => {
      expect((await read(STUDENT, { store: open })).stopRequestOpen).toBe(false);
    });

    it('answers the teacher false with none open', async () => {
      const none = readStoreOf({ viewOf: async () => paused });
      expect((await read(TEACHER, { store: none })).stopRequestOpen).toBe(false);
    });
  });

  // 006:T073 (PR #176 r2): why a paused month could not be charged, where no card can change it: the
  // gateway takes neither the student's currency nor the pound (ADR 0032).
  describe('paused.cause (006:T073)', () => {
    const since = '2026-11-23T16:00:00.000Z';
    const paused: ProgrammeView = { ...VIEW, state: 'paused', pausedAt: new Date(since) };
    const storeOf = (view: ProgrammeView) => readStoreOf({ viewOf: async () => view });
    const asked: string[] = [];
    const refusing = paymentsOf({
      chargeable: (currency) => {
        asked.push(currency);
        return false;
      },
    });

    it('is said to the student while the month cannot be charged', async () => {
      const answer = await read(STUDENT, { store: storeOf(paused), payments: refusing });
      expect(answer.paused).toEqual({ since, cause: 'currency_not_chargeable' });
      expect(programmeGetOutput.parse(answer).paused).toEqual(answer.paused);
      // An offer with no price in a currency is in pounds.
      expect(asked).toEqual(['EGP']);
    });

    it('is said neither to the teacher, nor where the gateway charges, nor where nothing says', async () => {
      const store = storeOf(paused);
      for (const [userId, payments] of [
        [TEACHER, refusing],
        [STUDENT, paymentsOf({ chargeable: () => true })],
        [STUDENT, paymentsOf()],
      ] as const) {
        expect((await read(userId, { store, payments })).paused).toEqual({ since });
      }
    });

    it('is not said where no month is left to pay, nor on a programme that runs', async () => {
      const paid = storeOf({ ...paused, monthsPaid: 10 });
      expect((await read(STUDENT, { store: paid, payments: refusing })).paused).toEqual({ since });
      expect((await read(STUDENT, { payments: refusing })).paused).toBeNull();
    });
  });

  // 006:T020 (B-P4's conflict check, Q-2 (a), the owner, 2026-11-25; SRS DEC-112): the teacher's stop
  // button shows from `paused_at` + `programme_stop_request_days` (7), `too_early`'s own rule; null
  // unless paused, and to the student. Example: paused Mon 23 Nov 18:00 Cairo → Mon 30 Nov 18:00.
  describe('stopRequestFrom (006:T020, Q-2 (a))', () => {
    const pausedAt = new Date('2026-11-23T16:00:00Z');
    const paused: ProgrammeView = { ...VIEW, state: 'paused', pausedAt };
    const store = readStoreOf({ viewOf: async () => paused });

    it('answers the teacher paused_at + 7 days on a paused programme', async () => {
      expect((await read(TEACHER, { store })).stopRequestFrom).toBe('2026-11-30T16:00:00.000Z');
    });

    it('answers the student null on the same programme', async () => {
      expect((await read(STUDENT, { store })).stopRequestFrom).toBeNull();
    });

    it('answers the teacher null on a programme not paused', async () => {
      expect((await read(TEACHER)).stopRequestFrom).toBeNull();
    });
  });

  // 006:T019 (Q-5 (b), SRS DEC-114, FR-708): the «pay before» line shows from `payBy` −
  // `programme_pay_reminder_hours` (12) while `offered`, to both parties; null otherwise. The
  // example: offer Mon 18:00, `payBy` Wed 25 Nov 18:00 Cairo, the line from Wed 06:00.
  describe('payReminderFrom (006:T019, Q-5 (b))', () => {
    const offered: ProgrammeView = {
      ...VIEW,
      state: 'offered',
      payByAt: new Date('2026-11-25T16:00:00Z'),
      plan: null,
      monthsPaid: 0,
    };
    const store = readStoreOf({ viewOf: async () => offered });

    it('answers payBy − 12 hours on an offered programme, to both parties', async () => {
      expect((await read(STUDENT, { store })).payReminderFrom).toBe('2026-11-25T04:00:00.000Z');
      expect((await read(TEACHER, { store })).payReminderFrom).toBe('2026-11-25T04:00:00.000Z');
    });

    it('takes the hours the setting holds, 47 its most', async () => {
      const answer = await readProgramme(tx, STUDENT, ENROLLMENT, {
        payments: paymentsOf(),
        // B-MW lane h, round 7 (rule d): the read's log.
        log: QUIET,
        earlyDays: EARLY_DAYS,
        stopDays: STOP_DAYS,
        reminderHours: 47,
        offerTiming: OFFER_TIMING,
        // 006:T029 (rule d; Q-s10 (a)).
        answerHours: { answer: 48, lead: 12 },
        store,
      });
      expect(answer.payReminderFrom).toBe('2026-11-23T17:00:00.000Z');
    });

    it('answers null once the programme left offered, its payBy kept', async () => {
      expect(VIEW.payByAt).not.toBeNull();
      expect((await read(STUDENT)).payReminderFrom).toBeNull();
    });
  });

  it('answers the teacher the same programme with no card (SC-707)', async () => {
    const answer = await read(TEACHER);
    expect(answer.card).toBeNull();
    expect(answer.nextDueAt).toBe(DUE.toISOString());
    expect(JSON.stringify(answer)).not.toMatch(/4242|Visa|placeholder-card-token/);
  });

  it('hands the student the last four digits and the brand only, never the token (SC-707)', async () => {
    expect(JSON.stringify(await read(STUDENT))).not.toMatch(/placeholder-card-token|token/);
  });

  it('answers NOT_FOUND to anyone but its two parties, as an unknown id', async () => {
    await expect(read(STRANGER)).rejects.toEqual(new DomainError('NOT_FOUND'));
    await expect(read(STUDENT, { enrollmentId: id(9) })).rejects.toEqual(
      new DomainError('NOT_FOUND'),
    );
  });

  it('says payeePending as payments answers it: true in live mode unverified, false in test mode', async () => {
    const live = paymentsOf({ payee: { unverifiedInLiveMode: async () => true } });
    expect((await read(STUDENT, { payments: live })).payeePending).toBe(true);
    const test = paymentsOf({ payee: { unverifiedInLiveMode: async () => false } });
    expect((await read(STUDENT, { payments: test })).payeePending).toBe(false);
  });

  it('says payBlocked while a pay_blocked item is open', async () => {
    const store = readStoreOf({ payBlockedOpen: async () => true });
    expect((await read(STUDENT, { store })).payBlocked).toBe(true);
  });

  it.each([
    ['gone', null, true],
    ['suspended', 'suspended', true],
    ['banned', 'banned', true],
    ['active', 'active', false],
  ] as const)(
    'says teacherUnavailable when the teacher is %s',
    async (_name, status, unavailable) => {
      const store = readStoreOf({
        standingOf: async (_tx, userId) => {
          expect(userId).toBe(TEACHER);
          return status === null
            ? null
            : { accountStatus: status, teacher: { verificationStatus: 'approved' } };
        },
      } as Partial<ProgrammeReadStore>);
      expect((await read(STUDENT, { store })).teacherUnavailable).toBe(unavailable);
    },
  );

  // Q-f2 (a), the owner, 2026-11-24: pending while the order is `created`, until the gateway
  // answers, expired or not. Example: 1,000 EGP charged at 18:00, expiring at 18:10 unanswered.
  it('says chargePending while the month’s automatic order is created, expired or not, until it is answered', async () => {
    for (const [status, expiresAt, pending] of [
      ['created', new Date('2026-12-10T10:05:00Z'), true],
      ['created', new Date('2026-12-10T09:50:00Z'), true],
      ['failed', new Date('2026-12-10T10:05:00Z'), false],
      ['expired', new Date('2026-12-10T09:50:00Z'), false],
    ] as const) {
      const payments = paymentsOf({
        monthOrders: async (_tx, enrollmentId, month) => {
          expect([enrollmentId, month]).toEqual([ENROLLMENT, 3]);
          return { ...NO_ORDERS, automatic: automaticOrder({ status, expiresAt }) };
        },
      });
      expect((await read(STUDENT, { payments })).chargePending).toBe(pending);
    }
  });

  // Q-f3 (a), the owner, 2026-11-24: `renewOpen` is «programme.renew would be accepted now». Each
  // branch is held against the renewal's own check (`checkedProgrammeRenew`) on the same facts, and
  // the read adds `payeePending` (the checkout's refusal before the gateway).
  describe('renewOpen is programme.renew’s own answer (Q-f3 (a))', () => {
    interface Branch {
      readonly name: string;
      readonly view?: ProgrammeView;
      readonly month?: MonthOrders;
      readonly now?: Date;
      readonly suspension?: string;
      readonly payeePending?: boolean;
      readonly open: boolean;
    }
    const card = { ...NO_ORDERS, cardSaved: true };
    const branches: readonly Branch[] = [
      { name: 'no card, from the early days before the due point: renew now', open: true },
      {
        name: 'no card, before the early days',
        now: new Date('2026-12-09T17:59:00Z'),
        open: false,
      },
      { name: 'a card saved and no failure', month: card, open: false },
      {
        name: 'a card saved after a failed charge: pay now, change card',
        month: { ...card, automatic: automaticOrder({ status: 'failed', declineKind: 'soft' }) },
        open: true,
      },
      {
        name: 'a card saved after an expired charge: pay now, change card',
        month: { ...card, automatic: automaticOrder({ status: 'expired' }) },
        open: true,
      },
      {
        name: 'a charge pending, expired and unanswered',
        month: {
          ...card,
          automatic: automaticOrder({ expiresAt: new Date('2026-12-10T09:50:00Z') }),
        },
        open: false,
      },
      { name: 'a suspension open', suspension: 'teacher_suspended', open: false },
      { name: 'payeePending, renew now otherwise', payeePending: true, open: false },
      { name: 'paid in full', view: { ...VIEW, plan: 'in_full', monthsPaid: 10 }, open: false },
      { name: 'every month paid', view: { ...VIEW, monthsPaid: 10 }, open: false },
      { name: 'closed', view: { ...VIEW, state: 'closed', closedAt: NOW }, open: false },
    ];

    it.each(branches)('$name', async (branch) => {
      const view = branch.view ?? VIEW;
      const month = branch.month ?? NO_ORDERS;
      const now = branch.now ?? NOW;
      const openCaseOf = async (_tx: Transaction, _id: string, reason: string) =>
        branch.suspension === reason ? id(8) : null;
      const answer = await read(STUDENT, {
        store: readStoreOf({ viewOf: async () => view, clock: async () => now, openCaseOf }),
        payments: paymentsOf({
          monthOrders: async () => month,
          cardOf: async () => (month.cardSaved ? { last4: '4242', brand: 'Visa' } : null),
          payee: { unverifiedInLiveMode: async () => branch.payeePending === true },
        }),
      });
      const renewStore: ProgrammeRenewStore = {
        programmeMonthOf: async () => monthRowOf(view),
        lockRows: async () => undefined,
        ownActiveHold: async () => null,
        activeHoldsByIds: async () => [],
        openCaseOf,
        clock: async () => now,
        sessionsOf: async () => SESSIONS,
      };
      const accepted = await checkedProgrammeRenew(
        tx,
        { studentUserId: STUDENT, enrollmentId: ENROLLMENT },
        {
          orders: async () => new Map(),
          monthOrders: async () => month,
          earlyDays: EARLY_DAYS,
          log: { info: () => undefined },
          store: renewStore,
        },
      ).then(
        () => true,
        () => false,
      );
      expect(answer.renewOpen).toBe(branch.open);
      expect(answer.renewOpen).toBe(accepted && branch.payeePending !== true);
    });
  });

  it('answers a programme awaiting its offer with no offer, no month and no due point', async () => {
    const awaiting: ProgrammeView = {
      ...VIEW,
      state: 'awaiting_offer',
      payByAt: null,
      offer: null,
      plan: null,
      monthsPaid: 0,
      monthCount: null,
    };
    const answer = await read(STUDENT, { store: readStoreOf({ viewOf: async () => awaiting }) });
    expect(answer).toMatchObject({
      state: 'awaiting_offer',
      offer: null,
      plan: null,
      monthsPaid: 0,
      monthCount: null,
      nextDueAt: null,
      renewOpen: false,
      chargePending: false,
    });
  });

  it('says since when a paused programme is paused', async () => {
    const paused = {
      ...VIEW,
      state: 'paused' as const,
      pausedAt: new Date('2026-12-13T09:00:00Z'),
    };
    const answer = await read(TEACHER, { store: readStoreOf({ viewOf: async () => paused }) });
    expect(answer.paused).toEqual({ since: '2026-12-13T09:00:00.000Z' });
  });
});

// ---------------------------------------------------------------------------------------------
// The administrator's reads.

const PAGE_SIZE = 2;
const settings: SettingsReader = {
  read: async (key, schema) => {
    // 006:T029 (rule d; Q-s10 (a)): the answer hours a claim holds the outcome for.
    if (key === 'assessment_not_held_answer_hours') return schema.parse(48);
    // 002:T247: the hours before a claim's new time its answer closes.
    if (key === 'first_session_lead_hours') return schema.parse(12);
    // 006:T079 (rule d): the offer's settings, its time open.
    if (key === 'programme_offer_hours') return schema.parse(24);
    if (key === 'programme_offer_limit_hours') return schema.parse(0);
    if (key === 'programme_offer_quiet_days') return schema.parse(7);
    if (key !== 'admin_list_page_size') throw new Error(`unexpected setting ${key}`);
    return schema.parse(PAGE_SIZE);
  },
};

const NAMES = new Map([
  [STUDENT, 'آمال'],
  [TEACHER, 'المعلمة سارة'],
]);

/** When the n-th item was created: the n-th of November at 10:00. */
const CREATED = ['2026-11-01T10:00:00Z', '2026-11-02T10:00:00Z', '2026-11-03T10:00:00Z'];

const item = (n: number, overrides: Partial<ProgrammeRequestView> = {}): ProgrammeRequestView => ({
  id: id(100 + n),
  enrollmentId: ENROLLMENT,
  kind: 'no_offer',
  reason: null,
  status: 'open',
  createdAt: new Date(CREATED[n - 1] ?? '2026-11-09T10:00:00Z'),
  decidedAt: null,
  reportedAt: null,
  ...overrides,
});

function adminStoreOf(overrides: Partial<ProgrammeAdminReadStore> = {}) {
  const asked: unknown[][] = [];
  const store: ProgrammeAdminReadStore = {
    viewOf: async (_tx, enrollmentId) => (enrollmentId === ENROLLMENT ? VIEW : null),
    sessionsOf: async () => SESSIONS,
    requestsOf: async () => [],
    openItemsPage: async (_tx, kind, after, take) => {
      asked.push(['openItemsPage', kind, after, take]);
      return [item(1, { kind }), item(2, { kind }), item(3, { kind })]
        .filter(({ id: itemId }) => after === undefined || itemId > after)
        .slice(0, take);
    },
    pausedPage: async (_tx, after, take) => {
      asked.push(['pausedPage', after, take]);
      return [{ enrollmentId: ENROLLMENT, pausedAt: new Date('2026-11-20T10:00:00Z') }];
    },
    programmesAmong: async (_tx, ids) =>
      new Map(
        ids.map((one) => [
          one,
          {
            enrollmentId: one,
            studentUserId: STUDENT,
            teacherUserId: TEACHER,
            state: 'paused' as const,
            pausedAt: new Date('2026-11-20T10:00:00Z'),
            assessmentKind: 'paid' as const,
          },
        ]),
      ),
    assessmentOutcome: async () => ({
      kind: 'delivered',
      endsAt: new Date('2026-09-30T10:30:00Z'),
    }),
    // 006:T079 (rule d): a paid assessment the student attended, with no dispute.
    assessmentWaitsFor: async () => null,
    feeOnClose: async () => 'returns',
    lastExtendedAt: async () => null,
    namesOf: async (_tx, ids) => {
      asked.push(['namesOf', [...ids].sort()]);
      return new Map(ids.flatMap((one) => (NAMES.has(one) ? [[one, NAMES.get(one)!]] : [])));
    },
    clock: async () => NOW,
    // B-FA lane x (rule d; Q-a1): no postponement, no claim, no free return.
    assessmentOf: async () => null,
    freeReturnOf: async () => null,
    monthTraceOf: async () => ({ renewalOpenedAt: null, weeklyTimeReleasedAt: null }),
    // 006:T049: the pair has no notes unless a case says so.
    pairNotesOf: async () => null,
    notesEditsOf: async () => [],
    // 006:T048 (rule d): no weekly time listed unless a case names them.
    weeklyTimesOf: async () => [],
    offerSwapsOf: async () => [],
    ...overrides,
  };
  return { store, asked };
}

function adminPaymentsOf(overrides: Partial<ProgrammeAdminReadPayments> = {}) {
  return {
    payee: { unverifiedInLiveMode: async () => true },
    // A stand-in that knows more than it should say: only whether a card is saved is read.
    monthOrders: async () =>
      ({
        ...NO_ORDERS,
        cardSaved: true,
        last4: '4242',
        token: 'placeholder-card-token',
      }) as MonthOrders,
    ordersOf: async () => [
      {
        id: id(11),
        kind: 'assessment' as const,
        instalmentMonth: null,
        status: 'paid' as const,
        automatic: false,
        declineKind: null,
        createdAt: new Date('2026-09-25T10:00:00Z'),
      },
      {
        id: id(12),
        kind: 'instalment' as const,
        instalmentMonth: 3,
        status: 'failed' as const,
        automatic: true,
        declineKind: 'hard' as const,
        createdAt: new Date('2026-12-12T18:01:00Z'),
      },
    ],
    assessmentReleased: async () => false,
    ...overrides,
  } satisfies ProgrammeAdminReadPayments;
}

const adminReads = (
  store: ProgrammeAdminReadStore,
  payments: ProgrammeAdminReadPayments = adminPaymentsOf(),
) =>
  createProgrammeAdminReads({
    settings,
    payments,
    store,
    // 003:T145 (rule d): the renewals' rule is `renewals.service.spec.ts`'s.
    renewals: { notOpenedOf: async () => 'time_taken' },
  });

describe('programmes.queue (006:T018, FR-727)', () => {
  it('lists the paused programmes longest paused first, with since when, one more read than the page', async () => {
    const { store, asked } = adminStoreOf();
    expect(await adminReads(store).queue(tx, { filter: 'paused' })).toEqual({
      items: [
        {
          enrollmentId: ENROLLMENT,
          teacher: { displayName: 'المعلمة سارة' },
          student: { displayName: 'آمال' },
          state: 'paused',
          pausedSince: '2026-11-20T10:00:00.000Z',
          request: null,
          payeeVerifiedNow: null,
        },
      ],
    });
    expect(asked[0]).toEqual(['pausedPage', undefined, PAGE_SIZE + 1]);
  });

  it('lists a kind’s open items oldest first, a cursor only while more follow', async () => {
    const { store, asked } = adminStoreOf();
    const reads = adminReads(store);
    const first = await reads.queue(tx, { filter: 'stop' });
    expect(first.items.map(({ request }) => request?.requestId)).toEqual([id(101), id(102)]);
    expect(first.nextCursor).toBe(id(102));
    const rest = await reads.queue(tx, { filter: 'stop', cursor: id(102) });
    expect(rest.items.map(({ request }) => request?.requestId)).toEqual([id(103)]);
    expect(rest).not.toHaveProperty('nextCursor');
    expect(asked.filter(([name]) => name === 'openItemsPage')).toEqual([
      ['openItemsPage', 'stop', undefined, PAGE_SIZE + 1],
      ['openItemsPage', 'stop', id(102), PAGE_SIZE + 1],
    ]);
  });

  it('says on a no_offer item whether the assessment was held, and on no other', async () => {
    const held = adminStoreOf();
    const offerItems = await adminReads(held.store).queue(tx, { filter: 'no_offer' });
    expect(offerItems.items[0]?.request).toMatchObject({ kind: 'no_offer', assessmentHeld: true });
    const ended = adminStoreOf({
      assessmentOutcome: async () => ({ kind: 'ended', endsAt: new Date('2026-09-30T10:30:00Z') }),
    });
    const notHeld = await adminReads(ended.store).queue(tx, { filter: 'no_offer' });
    expect(notHeld.items[0]?.request).toMatchObject({ assessmentHeld: false });
    // PR #187's third review, finding 2: its dispute open, nobody knows yet.
    const disputed = adminStoreOf({
      assessmentOutcome: async () => ({ kind: 'waiting' }),
      assessmentWaitsFor: async () => 'ruling',
    });
    const { items } = await adminReads(disputed.store).queue(tx, { filter: 'no_offer' });
    expect(items[0]?.request).toMatchObject({ assessmentDisputed: true });
    expect(items[0]?.request).not.toHaveProperty('assessmentHeld');
    const stops = await adminReads(held.store).queue(tx, { filter: 'stop' });
    expect(stops.items[0]?.request).not.toHaveProperty('assessmentHeld');
  });

  it('says on a pay_blocked item whether the payout account is verified now, and null on others', async () => {
    const { store } = adminStoreOf();
    const blocked = await adminReads(store).queue(tx, { filter: 'pay_blocked' });
    expect(blocked.items[0]?.payeeVerifiedNow).toBe(false);
    const verified = adminPaymentsOf({ payee: { unverifiedInLiveMode: async () => false } });
    const now = await adminReads(store, verified).queue(tx, { filter: 'pay_blocked' });
    expect(now.items[0]?.payeeVerifiedNow).toBe(true);
    const unknown = await adminReads(store).queue(tx, { filter: 'charge_unknown' });
    expect(unknown.items[0]).toMatchObject({
      request: { kind: 'charge_unknown' },
      payeeVerifiedNow: null,
    });
  });

  it('carries a stop’s reason as the teacher wrote it', async () => {
    const { store } = adminStoreOf({
      openItemsPage: async () => [item(1, { kind: 'stop', reason: 'الطالب متأخر منذ أسبوعين' })],
    });
    const answer = await adminReads(store).queue(tx, { filter: 'stop' });
    expect(answer.items[0]?.request).toEqual({
      requestId: id(101),
      kind: 'stop',
      reason: 'الطالب متأخر منذ أسبوعين',
      status: 'open',
      createdAt: '2026-11-01T10:00:00.000Z',
    });
  });
});

describe('programmes.get (006:T018, FR-727)', () => {
  it('answers the programme, its orders by kind, its items with their reasons and cardSaved', async () => {
    const decided = item(1, {
      reason: 'أرسل المعلم أن الطالب غير مستعد',
      status: 'extended',
      decidedAt: new Date('2026-11-02T10:00:00Z'),
    });
    const { store } = adminStoreOf({ requestsOf: async () => [decided] });
    expect(await adminReads(store).get(tx, ENROLLMENT)).toStrictEqual({
      enrollmentId: ENROLLMENT,
      teacher: { displayName: 'المعلمة سارة' },
      student: { displayName: 'آمال' },
      state: 'active',
      offerDueAt: '2026-10-02T10:00:00.000Z',
      payBy: '2026-10-03T10:00:00.000Z',
      offer: {
        // 006:T046 (FR-794, FR-797): the notes, each old field carrying them.
        assessmentNotes: NOTES,
        level: NOTES,
        readiness: NOTES,
        expectedLength: NOTES,
        durationMinutes: 45,
        sessionCount: 40,
        total_piasters: piasters(1_000_000),
        sessionPrice_piasters: piasters(25_000),
        offeredAt: '2026-10-01T10:00:00.000Z',
        // 006:T048 (rule d): no weekly time in this double.
        times: [],
      },
      plan: 'monthly',
      monthsPaid: 2,
      monthCount: 10,
      nextDueAt: DUE.toISOString(),
      pausedAt: null,
      closedAt: null,
      // 006:T047 (FR-754, FR-802): no renewal opened, its weekly time not given back.
      renewalOpenedAt: null,
      // 003:T145 (L6-10).
      renewalNotOpened: 'time_taken',
      weeklyTimeReleasedAt: null,
      orders: [
        {
          paymentId: id(11),
          kind: 'assessment',
          status: 'paid',
          automatic: false,
          createdAt: '2026-09-25T10:00:00.000Z',
        },
        {
          paymentId: id(12),
          kind: 'instalment',
          instalmentMonth: 3,
          status: 'failed',
          automatic: true,
          declineKind: 'hard',
          createdAt: '2026-12-12T18:01:00.000Z',
        },
      ],
      requests: [
        {
          requestId: id(101),
          kind: 'no_offer',
          reason: 'أرسل المعلم أن الطالب غير مستعد',
          status: 'extended',
          createdAt: '2026-11-01T10:00:00.000Z',
          decidedAt: '2026-11-02T10:00:00.000Z',
          assessmentHeld: true,
        },
      ],
      cardSaved: true,
      // B-FA lane x (rule d; Q-a1): a paid assessment, no return, no postponement, no claim.
      assessmentKind: 'paid',
      freeReturn: null,
      postponements: { studentPostponedAt: null, teacherPostponedAt: null },
      notHeld: null,
      // 006:T049: the pair has no notes.
      notes: null,
    });
  });

  it('says when the month’s renewal opened and when its weekly time was given back (006:T047)', async () => {
    const asked: string[] = [];
    const { store } = adminStoreOf({
      monthTraceOf: async (_tx, enrollmentId) => {
        asked.push(enrollmentId);
        return {
          renewalOpenedAt: new Date('2026-12-10T16:01:00Z'),
          weeklyTimeReleasedAt: new Date('2026-12-24T22:01:00Z'),
        };
      },
    });
    expect(await adminReads(store).get(tx, ENROLLMENT)).toMatchObject({
      renewalOpenedAt: '2026-12-10T16:01:00.000Z',
      weeklyTimeReleasedAt: '2026-12-24T22:01:00.000Z',
    });
    expect(asked).toEqual([ENROLLMENT]);
  });

  it('answers cardSaved as a boolean only, never a card detail (SC-707)', async () => {
    const { store } = adminStoreOf();
    const answer = await adminReads(store).get(tx, ENROLLMENT);
    expect(answer.cardSaved).toBe(true);
    expect(JSON.stringify(answer)).not.toMatch(/4242|placeholder-card-token|last4|token/);
  });

  it('says the assessment was not held on a closed programme with no assessment release', async () => {
    const closed: ProgrammeView = {
      ...VIEW,
      state: 'closed',
      closedAt: NOW,
      plan: null,
      monthsPaid: 0,
    };
    const { store } = adminStoreOf({
      viewOf: async () => closed,
      assessmentOutcome: async () => ({ kind: 'ended', endsAt: new Date('2026-09-30T10:30:00Z') }),
    });
    expect((await adminReads(store).get(tx, ENROLLMENT)).assessmentHeld).toBe(false);
    expect(await adminReads(store).get(tx, ENROLLMENT)).not.toHaveProperty('feeCaseOpen');
    // PR #187's third review, its second follow-up: a case already open on the fee is said.
    const { store: asked } = adminStoreOf({
      viewOf: async () => closed,
      assessmentOutcome: store.assessmentOutcome,
      feeOnClose: async () => 'asked_back',
    });
    expect(await adminReads(asked).get(tx, ENROLLMENT)).toMatchObject({
      assessmentHeld: false,
      feeCaseOpen: true,
    });
    // PR #188's third review, finding 2: in the review queue, nobody knows yet whether it was held.
    const { store: underReview } = adminStoreOf({
      viewOf: async () => closed,
      assessmentOutcome: store.assessmentOutcome,
      assessmentWaitsFor: async () => 'review',
      feeOnClose: async () => 'asked_back',
    });
    const waiting = await adminReads(underReview).get(tx, ENROLLMENT);
    for (const key of [
      'assessmentHeld',
      'assessmentDisputed',
      'assessmentUnderReview',
      'feeCaseOpen',
    ]) {
      expect(waiting).not.toHaveProperty(key);
    }
    const released = adminPaymentsOf({ assessmentReleased: async () => true });
    expect(await adminReads(store, released).get(tx, ENROLLMENT)).not.toHaveProperty(
      'assessmentHeld',
    );
    expect(await adminReads(asked, released).get(tx, ENROLLMENT)).not.toHaveProperty('feeCaseOpen');
    const { store: open } = adminStoreOf();
    expect(await adminReads(open).get(tx, ENROLLMENT)).not.toHaveProperty('assessmentHeld');
  });

  // PR #188's fourth review, Minor 1: the panel read the silence of both as a late offer.
  it('says of a no_offer item whose assessment waits in the review queue that it does, in the queue and on the page', async () => {
    const { store } = adminStoreOf({
      viewOf: async () => ({ ...VIEW, state: 'awaiting_offer', offer: null }),
      requestsOf: async () => [item(1), item(2, { kind: 'stop' })],
      assessmentOutcome: async () => ({ kind: 'ended', endsAt: ASSESSMENT_END }),
      assessmentWaitsFor: async () => 'review',
    });
    const [missing, stop] = (await adminReads(store).get(tx, ENROLLMENT)).requests;
    expect(missing).toMatchObject({ kind: 'no_offer', assessmentUnderReview: true });
    expect(stop).not.toHaveProperty('assessmentUnderReview');
    const queued = await adminReads(store).queue(tx, { filter: 'no_offer' });
    expect(queued.items[0]?.request).toMatchObject({ assessmentUnderReview: true });
    for (const key of ['assessmentHeld', 'assessmentDisputed']) {
      expect(missing).not.toHaveProperty(key);
      expect(queued.items[0]?.request).not.toHaveProperty(key);
    }
  });

  // 006:T079 (SRS DEC-183): what the administrator decides an open item on.
  it('says of an open no_offer item the student’s report, whether the offer may still come, and what becomes of the fee', async () => {
    const reportedAt = new Date('2026-12-10T18:05:00Z');
    const awaiting: ProgrammeView = { ...VIEW, state: 'awaiting_offer', offer: null };
    const { store } = adminStoreOf({
      viewOf: async () => awaiting,
      requestsOf: async () => [
        item(1, { reportedAt }),
        item(2, { status: 'extended', decidedAt: NOW }),
      ],
    });
    const [open, decided] = (await adminReads(store).get(tx, ENROLLMENT)).requests;
    expect(open).toMatchObject({
      reportedAt: reportedAt.toISOString(),
      offerStillOpen: true,
      feeOnClose: 'returns',
    });
    for (const key of ['reportedAt', 'offerStillOpen', 'feeOnClose']) {
      expect(decided).not.toHaveProperty(key);
    }
    const ended = adminStoreOf({
      viewOf: async () => awaiting,
      requestsOf: async () => [item(1)],
      assessmentOutcome: async () => ({ kind: 'ended', endsAt: ASSESSMENT_END }),
      feeOnClose: async () => null,
    });
    const [over] = (await adminReads(ended.store).get(tx, ENROLLMENT)).requests;
    expect(over).toMatchObject({ offerStillOpen: false });
    expect(over).not.toHaveProperty('feeOnClose');
  });

  // The review of PR #187, 1: a package booked again has no assessment, so nothing says it was not held.
  it('says of a package booked again no assessment held or not, and that its offer may still come', async () => {
    const again: ProgrammeView = {
      ...VIEW,
      state: 'awaiting_offer',
      offer: null,
      assessmentKind: 'none',
      bookedAt: NOW,
    };
    const { store } = adminStoreOf({
      viewOf: async () => again,
      requestsOf: async () => [item(1)],
      programmesAmong: async (_tx, ids) =>
        new Map(ids.map((one) => [one, { ...again, enrollmentId: one }])),
      // What sessions answer of a programme with no session 1.
      assessmentOutcome: async () => ({ kind: 'waiting' }),
      feeOnClose: async () => null,
    });
    const [open] = (await adminReads(store).get(tx, ENROLLMENT)).requests;
    expect(open).toMatchObject({ kind: 'no_offer', offerStillOpen: true });
    expect(open).not.toHaveProperty('assessmentHeld');
    const queued = await adminReads(store).queue(tx, { filter: 'no_offer' });
    expect(queued.items[0]?.request).not.toHaveProperty('assessmentHeld');
  });

  it('answers NOT_FOUND for an enrollment with no programme', async () => {
    const { store } = adminStoreOf();
    await expect(adminReads(store).get(tx, id(9))).rejects.toEqual(new DomainError('NOT_FOUND'));
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T029 (B-FA; SRS DEC-118; FR-756; the owner's Q-13 (a); the coordinator's Q-s10 (a) of
// 2026-12-01): `programme.get`'s offer window and the administrator's «was the assessment held» read
// session 1's outcome `waiting` while a «did not happen» claim waits, for at most
// `assessment_not_held_answer_hours` (48). The example: the assessment delivered 2026-12-09 18:00Z,
// the claim 2026-12-09 20:00Z, unanswered; an administrator's extension 2026-12-11 12:00Z keeps the
// offer open to 2026-12-12 12:00Z. At 47 h 59 min the claim holds; from 48 h it no longer does.

const CLAIMED_AT = new Date('2026-12-09T20:00:00Z');
const CLAIM_HOLDS_AT = new Date('2026-12-11T19:59:00Z');
const CLAIM_LAPSED_AT = new Date('2026-12-11T20:00:00Z');

/** The store's outcome read bound to the shared reader: the claim unanswered, its clock at `now`. */
function heldOutcomeAt(now: Date): ProgrammeReadStore['assessmentOutcome'] {
  return (readTx, enrollmentId, answerHours) =>
    assessmentOutcomeHeld(readTx, enrollmentId, answerHours, {
      claimOf: async () => ({
        by: 'teacher',
        at: CLAIMED_AT,
        reason: 'لم تتم',
        sessionId: id(8),
        answer: null,
        answeredAt: null,
      }),
      clock: async () => now,
      outcome: async (_tx, _id, context) =>
        context?.claimWaiting === true
          ? { kind: 'waiting' }
          : { kind: 'delivered', endsAt: ASSESSMENT_END },
    });
}

describe('a claim holds the outcome for at most the answer hours, per reader (006:T029, Q-s10 (a))', () => {
  describe('programme.get’s offer window (offerTerms)', () => {
    const awaiting: ProgrammeView = {
      ...VIEW,
      state: 'awaiting_offer',
      offer: null,
      plan: null,
      monthsPaid: 0,
      monthCount: null,
      payByAt: null,
    };
    const storeAt = (now: Date) =>
      readStoreOf({
        viewOf: async () => awaiting,
        clock: async () => now,
        assessmentOutcome: heldOutcomeAt(now),
        lastExtendedAt: async () => new Date('2026-12-11T12:00:00Z'),
      });

    it('answers the teacher null 47 h 59 min after the claim', async () => {
      expect((await read(TEACHER, { store: storeAt(CLAIM_HOLDS_AT) })).offerTerms).toBeNull();
    });

    it('answers the teacher the terms from 48 h on, within the extension', async () => {
      expect((await read(TEACHER, { store: storeAt(CLAIM_LAPSED_AT) })).offerTerms).toEqual(
        OFFER_TERMS_SHOWN,
      );
    });
  });

  describe('the administrator’s reads (held)', () => {
    const queueAt = async (now: Date) => {
      const { store } = adminStoreOf({ assessmentOutcome: heldOutcomeAt(now) });
      return (await adminReads(store).queue(tx, { filter: 'no_offer' })).items[0]?.request;
    };

    it('says on a no_offer item the assessment was not held 47 h 59 min after the claim', async () => {
      expect(await queueAt(CLAIM_HOLDS_AT)).toMatchObject({ assessmentHeld: false });
    });

    it('says it was held from 48 h on', async () => {
      expect(await queueAt(CLAIM_LAPSED_AT)).toMatchObject({ assessmentHeld: true });
    });
  });
});

// ---------------------------------------------------------------------------------------------
// B-FA lane x (T030, T031; the owner's approval of lanes p's and a's questions, «موافق», review
// session, 2026-12-01): the read fields the screens need, each read by the rule the procedure that
// acts on it enforces. Written before the fields, run red first, each case on its own assertion.
//   - Q-p3: `programme.get`'s assessment kind (both parties) and `refundRequestOpen` (the student's,
//     `programme.requestRefund`'s own read; false to the teacher);
//   - Q-a1: `programmes.get`'s assessment kind, free return, both postponements and the claim.

// B-MW lane h, Q-h2 (owner-decisions §H 66 (2), §H 68 (4); lane f's Q-f3): the assessment's fee as
// paid, which the offer and the months split deduct (SRS DEC-117: 10,000 − 500 = 9,500): the processed
// assessment order's gross where the assessment was paid, 0 where it was free or there was none (no
// such order, so none is asked for), to both parties.
describe('programme.get’s assessment fee as paid (Q-h2)', () => {
  const asked: string[] = [];
  const payments = paymentsOf({
    assessmentPaidOf: async (_tx, enrollmentId) => {
      asked.push(enrollmentId);
      return piasters(50_000);
    },
  });

  it('answers both parties the paid assessment order’s gross', async () => {
    asked.length = 0;
    expect((await read(STUDENT, { payments })).assessmentPaid_piasters).toBe(50_000);
    expect((await read(TEACHER, { payments })).assessmentPaid_piasters).toBe(50_000);
    expect(asked).toEqual([ENROLLMENT, ENROLLMENT]);
  });

  it.each(['free', 'none'] as const)(
    'answers 0 where the assessment was %s, asking payments nothing',
    async (kind) => {
      asked.length = 0;
      const store = readStoreOf({ viewOf: async () => ({ ...VIEW, assessmentKind: kind }) });
      expect((await read(STUDENT, { store, payments })).assessmentPaid_piasters).toBe(0);
      expect(asked).toEqual([]);
    },
  );

  // B-MW lane h, round 7 (the reviewer's ruling): a paid assessment whose order is not processed yet
  // (a late webhook) answers null, unknown, neither 0 nor a throw, the rest of the read intact; one
  // line of ids and a reason, no amount and no name.
  const PAYMENT = '0199d0a0-0000-7000-8000-00000000a5e1';
  const unprocessed = paymentsOf({ assessmentPaidOf: async () => ({ unprocessed: [PAYMENT] }) });
  const LINE = {
    enrollmentId: ENROLLMENT,
    programmeId: ENROLLMENT,
    paymentIds: [PAYMENT],
    reason: 'assessment_order_unprocessed',
  };

  it('answers null where the paid assessment has no processed order, the rest read, and warns', async () => {
    const lines: unknown[] = [];
    const log = {
      info: (fields: Readonly<Record<string, unknown>>) => lines.push(['info', fields]),
      warn: (fields: Readonly<Record<string, unknown>>) => lines.push(['warn', fields]),
    };
    const answer = await read(STUDENT, { payments: unprocessed, log });
    expect(answer.assessmentPaid_piasters).toBeNull();
    expect(answer).toMatchObject({ state: 'active', plan: 'monthly', monthsPaid: 2 });
    expect(lines).toEqual([['warn', LINE]]);
  });

  it('logs the same line at info where the caller binds no warn', async () => {
    const lines: unknown[] = [];
    const log = {
      info: (fields: Readonly<Record<string, unknown>>) => lines.push(['info', fields]),
    };
    expect(
      (await read(TEACHER, { payments: unprocessed, log })).assessmentPaid_piasters,
    ).toBeNull();
    expect(lines).toEqual([['info', LINE]]);
  });
});

describe('programme.get’s fee under review (006:T082, SRS DEC-199)', () => {
  const asked: string[] = [];
  const payments = paymentsOf({
    feeReviewOf: async (_tx, enrollmentId) => {
      asked.push(enrollmentId);
      return 'open';
    },
  });
  const closed = (assessmentKind: ProgrammeView['assessmentKind']) =>
    readStoreOf({ viewOf: async () => ({ ...VIEW, state: 'closed', assessmentKind }) });

  it('answers the student of a closed programme whose assessment was paid', async () => {
    asked.length = 0;
    expect((await read(STUDENT, { store: closed('paid'), payments })).feeReview).toBe('open');
    expect(asked).toEqual([ENROLLMENT]);
  });

  it('asks nothing for the teacher, a free assessment or a running programme', async () => {
    asked.length = 0;
    for (const answer of [
      await read(TEACHER, { store: closed('paid'), payments }),
      await read(STUDENT, { store: closed('free'), payments }),
      await read(STUDENT, { payments }),
    ]) {
      expect(answer).not.toHaveProperty('feeReview');
    }
    expect(asked).toEqual([]);
  });
});

describe('programme.get’s assessment fields (B-FA lane x, Q-p3)', () => {
  const awaiting: ProgrammeView = {
    ...VIEW,
    state: 'awaiting_offer',
    offer: null,
    plan: null,
    monthsPaid: 0,
    monthCount: null,
    payByAt: null,
    assessmentKind: 'free',
  };

  it('answers the student the assessment kind', async () => {
    const store = readStoreOf({ viewOf: async () => awaiting });
    expect((await read(STUDENT, { store })).assessmentKind).toBe('free');
  });

  it('answers the teacher the assessment kind too', async () => {
    const store = readStoreOf({ viewOf: async () => awaiting });
    expect((await read(TEACHER, { store })).assessmentKind).toBe('free');
  });

  it('answers the student refundRequestOpen as the refund’s own read says', async () => {
    const asked: string[] = [];
    const store = readStoreOf({
      viewOf: async () => awaiting,
      refundRequestOpen: async (_tx, enrollmentId) => {
        asked.push(enrollmentId);
        return true;
      },
    } as Partial<ProgrammeReadStore>);
    expect((await read(STUDENT, { store })).refundRequestOpen).toBe(true);
    expect(asked).toEqual([ENROLLMENT]);
  });

  it('answers the teacher refundRequestOpen false, never reading it', async () => {
    const asked: string[] = [];
    const store = readStoreOf({
      viewOf: async () => awaiting,
      refundRequestOpen: async (_tx, enrollmentId) => {
        asked.push(enrollmentId);
        return true;
      },
    } as Partial<ProgrammeReadStore>);
    expect((await read(TEACHER, { store })).refundRequestOpen).toBe(false);
    expect(asked).toEqual([]);
  });
});

// B-FA lane k, second run (the review session's decision, 2026-12-01; the owner's «شيل الخمسة»: the
// teacher's offer form shows the package price only): lane x's Q-p5 fields are removed, unreleased and
// read by no one, so the teacher's terms are the slot and the prices alone, whatever the assessment.
// Red first on the read that still added them.
describe('offerTerms carry the slot and the prices only (B-FA lane k, Q-p5 removed)', () => {
  const awaiting = (assessmentKind: ProgrammeView['assessmentKind']): ProgrammeView => ({
    ...VIEW,
    state: 'awaiting_offer',
    offer: null,
    plan: null,
    monthsPaid: 0,
    monthCount: null,
    payByAt: null,
    assessmentKind,
    track: 'ijazah_track',
  });

  it.each(['paid', 'free'] as const)(
    'answers no track and no fee for a %s assessment',
    async (kind) => {
      const store = readStoreOf({ viewOf: async () => awaiting(kind) });
      const terms = (await read(TEACHER, { store }))?.offerTerms;
      // 006:T035 (rule d): and the offer's cap; 006:T049 (rule d): and the pair's notes.
      expect(terms === null ? null : Object.keys(terms).sort()).toEqual([
        'lastNotes',
        'maxSessionCount',
        'prices',
        'slotMinutes',
      ]);
    },
  );
});

describe('programmes.get’s assessment lines (B-FA lane x, Q-a1)', () => {
  const CLAIM = {
    by: 'student' as const,
    at: new Date('2026-12-02T16:00:00Z'),
    reason: 'المعلم لم يدخل',
    sessionId: id(8),
    answer: 'agreed' as const,
    answeredAt: new Date('2026-12-03T09:00:00Z'),
  };
  const lines = (change: Record<string, unknown> = {}) =>
    adminStoreOf({
      viewOf: async () => ({ ...VIEW, assessmentKind: 'free' }),
      assessmentOf: async () => ({
        state: 'active',
        kind: 'free',
        studentPostponedAt: new Date('2026-12-01T08:00:00Z'),
        teacherPostponedAt: null,
        claim: CLAIM,
      }),
      freeReturnOf: async () => ({
        freeReturnedAt: new Date('2026-12-04T10:00:00Z'),
        freeReturnReason: 'teacher_absent',
      }),
      ...change,
    } as Partial<ProgrammeAdminReadStore>).store;

  it('answers the assessment kind', async () => {
    expect((await adminReads(lines()).get(tx, ENROLLMENT)).assessmentKind).toBe('free');
  });

  it('answers the free return, its instant and reason', async () => {
    expect((await adminReads(lines()).get(tx, ENROLLMENT)).freeReturn).toEqual({
      returnedAt: '2026-12-04T10:00:00.000Z',
      reason: 'teacher_absent',
    });
  });

  it('answers no free return as null', async () => {
    const store = lines({
      freeReturnOf: async () => ({ freeReturnedAt: null, freeReturnReason: null }),
    });
    expect((await adminReads(store).get(tx, ENROLLMENT)).freeReturn).toBeNull();
  });

  it('answers both postponement instants', async () => {
    expect((await adminReads(lines()).get(tx, ENROLLMENT)).postponements).toEqual({
      studentPostponedAt: '2026-12-01T08:00:00.000Z',
      teacherPostponedAt: null,
    });
  });

  it('answers the claim, the session it names, and its answer', async () => {
    expect((await adminReads(lines()).get(tx, ENROLLMENT)).notHeld).toEqual({
      by: 'student',
      reason: 'المعلم لم يدخل',
      claimedAt: '2026-12-02T16:00:00.000Z',
      sessionId: id(8),
      answer: 'agreed',
      answeredAt: '2026-12-03T09:00:00.000Z',
    });
  });

  it('answers no claim as null', async () => {
    const store = lines({
      assessmentOf: async () => ({
        state: 'active',
        kind: 'free',
        studentPostponedAt: null,
        teacherPostponedAt: null,
        claim: null,
      }),
    });
    expect((await adminReads(store).get(tx, ENROLLMENT)).notHeld).toBeNull();
  });
});

// 006:T035 (B-FA lane k; FR-765; the owner's «التسميع بيبقى بالشهر …», 2026-12-01): the teacher's offer
// read answers the offer's own cap, so the form shows it before a press: a recitation programme 4 (a
// month of its one weekly time), the ijazah track 200; equal to the rule the offer refuses by. Red
// first on the read before the field.
describe('offerTerms’ maxSessionCount (006:T035, FR-765)', () => {
  const awaiting = (track: ProgrammeView['track']): ProgrammeView => ({
    ...VIEW,
    state: 'awaiting_offer',
    offer: null,
    plan: null,
    monthsPaid: 0,
    monthCount: null,
    payByAt: null,
    assessmentKind: 'paid',
    track,
  });

  it.each([
    ['recitation', 4],
    ['ijazah_track', 200],
  ] as const)('answers the %s offer’s cap, %i, the offer’s own rule', async (track, cap) => {
    const store = readStoreOf({ viewOf: async () => awaiting(track) });
    const terms = (await read(TEACHER, { store }))?.offerTerms;
    expect(terms?.maxSessionCount).toBe(cap);
    expect(terms?.maxSessionCount).toBe(
      // 006:T040 (rule d): `WEEKLY_TIMES_PER_ENROLLMENT` is gone; terms with no times read as one.
      offerSessionCountMaxOf(track, 1, MAX_PROGRAMME_SESSION_COUNT),
    );
  });

  // 006:T040 (B-MW lane d; SRS DEC-122; FR-BOOK-14's note of 2026-12-02): the cap is 4 × N, N the
  // enrollment's current times as the offer's terms list them: three times, a recitation cap of 12.
  it('answers a recitation cap of 4 × N over the terms’ times: 12 for three (006:T040)', async () => {
    const times = [id(901), id(902), id(903)].map((slotId, index) => ({
      slotId,
      dayOfWeek: index * 2,
      startTimeLocal: '18:00',
      durationMinutes: 60,
    }));
    const store = readStoreOf({
      viewOf: async () => awaiting('recitation'),
      offerTermsOf: async () => ({ ...OFFER_TERMS, times }),
    });
    const terms = (await read(TEACHER, { store }))?.offerTerms;
    expect(terms?.maxSessionCount).toBe(12);
    expect(terms?.times).toEqual(times);
  });
});

// 006:T040 (B-MW lane d; owner-decisions §H 45, the owner's «تمام موافق» of 2026-12-03): the offer's
// swaps to both parties (the student sees «تم تبديل [old] بـ [new]»), and the teacher's free regular
// times the offer form may swap to, read only for the teacher while the offer is open.
describe('programme.get’s swaps and free times (006:T040, §H 45)', () => {
  const time = (slotId: string, dayOfWeek: number) => ({
    slotId,
    dayOfWeek,
    startTimeLocal: '18:00',
    durationMinutes: 60,
  });
  const SWAPS = [{ from: time(id(911), 0), to: time(id(912), 1) }];
  const occupancy = { bufferWeeks: async () => 0, windowDays: async () => 14 } as never;
  const readWith = (userId: string, store: ProgrammeReadStore) =>
    readProgramme(tx, userId, ENROLLMENT, {
      payments: paymentsOf(),
      // B-MW lane h, round 7 (rule d): the read's log.
      log: QUIET,
      earlyDays: EARLY_DAYS,
      stopDays: STOP_DAYS,
      reminderHours: REMINDER_HOURS,
      offerTiming: OFFER_TIMING,
      answerHours: { answer: 48, lead: 12 },
      occupancy,
      store,
    });

  it('shows both parties each swap the offer made, from the old time to the new', async () => {
    const asked: [string, string][] = [];
    const store = readStoreOf({
      offerSwapsOf: async (_tx, enrollmentId, offeredAt) => {
        asked.push([enrollmentId, offeredAt.toISOString()]);
        return SWAPS;
      },
    });
    expect((await readWith(STUDENT, store)).offer?.swaps).toEqual(SWAPS);
    expect((await readWith(TEACHER, store)).offer?.swaps).toEqual(SWAPS);
    expect(asked[0]).toEqual([ENROLLMENT, VIEW.offer?.offeredAt.toISOString()]);
  });

  it('leaves `swaps` out when the offer swapped nothing', async () => {
    const store = readStoreOf({ offerSwapsOf: async () => [] });
    expect(Object.keys((await readWith(STUDENT, store)).offer ?? {})).not.toContain('swaps');
  });

  it('answers the teacher his free regular times while the offer is open, the current times left out', async () => {
    const free = [time(id(913), 1), time(id(914), 3)];
    const asked: (readonly string[])[] = [];
    const awaiting: ProgrammeView = {
      ...VIEW,
      state: 'awaiting_offer',
      offer: null,
      plan: null,
      monthsPaid: 0,
      monthCount: null,
      payByAt: null,
    };
    const times = [time(id(901), 0), time(id(902), 2)];
    const store = readStoreOf({
      viewOf: async () => awaiting,
      offerTermsOf: async () => ({ ...OFFER_TERMS, times }),
      freeTimesOf: async (_tx, teacherUserId, except) => {
        expect(teacherUserId).toBe(TEACHER);
        asked.push(except);
        return free;
      },
    });
    expect((await readWith(TEACHER, store)).offerTerms?.freeTimes).toEqual(free);
    expect(asked).toEqual([[id(901), id(902)]]);
    expect(await readWith(STUDENT, store)).toMatchObject({ offerTerms: null });
    expect(asked).toHaveLength(1);
  });
});

// 006:T046 (SRS DEC-128; FR-796), as amended by 006:T049 (R4; SRS DEC-140, «a new offer prefills
// them»; FR-801): the pair's notes on the programme's own track. `programme.get` answers them to both
// parties at any time, the teacher alone told they may edit them; the teacher's offer form prefills
// them whatever the assessment was, one read for both. Never the other track's: the read is asked
// with the programme's own pair and track. The administrator reads them with every edit.
describe('the pair’s notes (006:T049, FR-796, FR-801)', () => {
  const STANDS = {
    id: id(77),
    text: 'يحفظ جزء عم، ونبدأ جزء تبارك',
    editedAt: new Date('2026-12-09T10:00:00Z'),
    hidden: null,
  };
  /** The same text, hidden by the administration, the reason no party reads. */
  const HIDE_REASON = 'ألفاظ مسيئة';
  const HIDDEN = {
    ...STANDS,
    hidden: { at: new Date('2026-12-10T10:00:00Z'), reason: HIDE_REASON },
  };
  const awaiting = (
    assessmentKind: ProgrammeView['assessmentKind'],
    track: ProgrammeView['track'],
  ): ProgrammeView => ({
    ...VIEW,
    state: 'awaiting_offer',
    offer: null,
    plan: null,
    monthsPaid: 0,
    monthCount: null,
    payByAt: null,
    assessmentKind,
    // A `none` programme counts its 24 hours from the booking (FR-761).
    bookedAt: ASSESSMENT_END,
    track,
  });
  const notesStore = (
    view: ProgrammeView,
    stands: PairNotes | null = STANDS,
    /** The texts replaced since, each with whether it last stood hidden. */
    replaced: Readonly<Record<string, boolean>> = {},
  ) => {
    const asked: unknown[] = [];
    const store = readStoreOf({
      viewOf: async () => view,
      pairNotesOf: async (_tx, pair) => {
        asked.push(pair);
        return stands;
      },
      lastStoodHidden: async (_tx, _notesId, text) => replaced[text] ?? false,
    });
    return { store, asked };
  };
  /** VIEW with its offer sent with `text`. */
  const sentWith = (text: string): ProgrammeView => ({
    ...VIEW,
    offer: { ...VIEW.offer!, assessmentNotes: text },
  });
  const OLD_FIELDS = ['assessmentNotes', 'level', 'readiness', 'expectedLength'] as const;

  it.each(['ijazah_track', 'recitation'] as const)(
    'answers both parties the text on the %s track and its last edit, the teacher alone may edit it',
    async (track) => {
      const { store, asked } = notesStore({ ...VIEW, track });
      const shown = { text: STANDS.text, track, editedAt: '2026-12-09T10:00:00.000Z' };
      expect((await read(TEACHER, { store })).notes).toStrictEqual({
        ...shown,
        canEdit: true,
        hidden: false,
      });
      expect((await read(STUDENT, { store })).notes).toStrictEqual({
        ...shown,
        canEdit: false,
        hidden: false,
      });
      const pair = { studentUserId: STUDENT, teacherUserId: TEACHER, track };
      expect(asked).toEqual([pair, pair]);
    },
  );

  it('takes the pen from the teacher while the edit is closed, the text still read; the student is never asked about (005:T043)', async () => {
    const { store } = notesStore(VIEW);
    const asked: unknown[] = [];
    const notesClosed: NotesClosed = async (_tx, { studentUserId, teacherUserId, track }) => {
      asked.push([studentUserId, teacherUserId, track]);
      return 'chat_blocked';
    };
    expect((await read(TEACHER, { store, notesClosed })).notes).toMatchObject({
      text: STANDS.text,
      canEdit: false,
    });
    expect((await read(STUDENT, { store, notesClosed })).notes?.text).toBe(STANDS.text);
    expect(asked).toEqual([[STUDENT, TEACHER, VIEW.track]]);
  });

  it('answers them on a closed programme too, beside the offer’s own copy as sent', async () => {
    const { store } = notesStore({ ...VIEW, state: 'closed', status: 'completed', closedAt: NOW });
    const answer = await read(STUDENT, { store });
    expect(answer.notes?.text).toBe(STANDS.text);
    expect(answer.offer?.assessmentNotes).toBe(NOTES);
  });

  it('answers null while the pair has none', async () => {
    const { store } = notesStore(VIEW, null);
    expect((await read(STUDENT, { store })).notes).toBeNull();
  });

  // The owner's «أ» of 2026-12-15: while the administration hides the text, the student reads it
  // nowhere, the deprecated fields included, and the teacher is told, with no reason.
  it('sends the student none of a hidden text, in the notes or in the offer sent with it', async () => {
    for (const view of [
      sentWith(STANDS.text),
      { ...sentWith(STANDS.text), state: 'closed', status: 'completed', closedAt: NOW },
    ] as ProgrammeView[]) {
      const { store } = notesStore(view, HIDDEN);
      const answer = await read(STUDENT, { store });
      expect(answer.notes).toBeNull();
      expect(answer.offer?.notesWithheld).toBe(true);
      for (const field of OLD_FIELDS) expect(answer.offer?.[field], field).toBe('—');
      expect(JSON.stringify(answer)).not.toContain(STANDS.text);
      expect(JSON.stringify(answer)).not.toContain(HIDE_REASON);
    }
  });

  it('tells the teacher it is hidden, the text still theirs to read and change, with no reason', async () => {
    const { store } = notesStore(sentWith(STANDS.text), HIDDEN);
    const answer = await read(TEACHER, { store });
    expect(answer.notes).toMatchObject({ text: STANDS.text, canEdit: true, hidden: true });
    expect(answer.offer).toMatchObject({ assessmentNotes: STANDS.text });
    expect(answer.offer).not.toHaveProperty('notesWithheld');
    expect(JSON.stringify(answer)).not.toContain(HIDE_REASON);
  });

  it('keeps an offer’s copy withheld after another text replaced the hidden one, which shows', async () => {
    const { store } = notesStore(sentWith('نص أُخفي ثم استُبدل'), STANDS, {
      'نص أُخفي ثم استُبدل': true,
    });
    const answer = await read(STUDENT, { store });
    expect(answer.notes?.text).toBe(STANDS.text);
    expect(answer.offer?.notesWithheld).toBe(true);
    expect(JSON.stringify(answer)).not.toContain('نص أُخفي ثم استُبدل');
  });

  it('shows the student the text again everywhere after the undo, the offer’s copy included', async () => {
    const { store } = notesStore(sentWith(STANDS.text), STANDS);
    const answer = await read(STUDENT, { store });
    expect(answer.notes?.text).toBe(STANDS.text);
    for (const field of OLD_FIELDS) expect(answer.offer?.[field], field).toBe(STANDS.text);
    expect(answer.offer).not.toHaveProperty('notesWithheld');
  });

  it('shows the student an offer’s own different text while the pair’s is hidden', async () => {
    const { store } = notesStore(VIEW, HIDDEN);
    expect((await read(STUDENT, { store })).offer?.assessmentNotes).toBe(NOTES);
  });

  it('never prefills a hidden text in a new offer', async () => {
    const { store } = notesStore(awaiting('none', 'recitation'), HIDDEN);
    expect((await read(TEACHER, { store })).offerTerms?.lastNotes).toBeNull();
  });

  it('reads no notes for anyone but the two parties', async () => {
    const { store, asked } = notesStore(VIEW);
    await expect(read(STRANGER, { store })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(asked).toEqual([]);
  });

  it.each(['none', 'paid', 'free'] as const)(
    'prefills the offer form with them, the assessment %s, in the one read',
    async (kind) => {
      const { store, asked } = notesStore(awaiting(kind, 'recitation'));
      expect((await read(TEACHER, { store })).offerTerms?.lastNotes).toBe(STANDS.text);
      expect(asked).toHaveLength(1);
    },
  );

  it('prefills nothing when the pair has none on that track, and never shows the form to the student', async () => {
    const none = notesStore(awaiting('paid', 'ijazah_track'), null);
    expect((await read(TEACHER, { store: none.store })).offerTerms?.lastNotes).toBeNull();
    const { store } = notesStore(awaiting('none', 'ijazah_track'));
    expect((await read(STUDENT, { store })).offerTerms).toBeNull();
  });

  it('answers the administrator the text, its hide and every edit, the newest first as read', async () => {
    const asked: unknown[] = [];
    const { store } = adminStoreOf({
      pairNotesOf: async (_tx, pair) => {
        asked.push(pair);
        return HIDDEN;
      },
      notesEditsOf: async (_tx, notesId) => {
        asked.push(notesId);
        return [
          {
            oldText: 'يحفظ جزء عم',
            oldHiddenAt: new Date('2026-12-08T10:00:00Z'),
            newText: STANDS.text,
            editedAt: STANDS.editedAt,
          },
          {
            oldText: null,
            oldHiddenAt: null,
            newText: 'يحفظ جزء عم',
            editedAt: new Date('2026-10-01T10:00:00Z'),
          },
        ];
      },
    });
    expect((await adminReads(store).get(tx, ENROLLMENT)).notes).toStrictEqual({
      text: STANDS.text,
      editedAt: '2026-12-09T10:00:00.000Z',
      hidden: { hiddenAt: '2026-12-10T10:00:00.000Z', reason: HIDE_REASON },
      edits: [
        {
          oldText: 'يحفظ جزء عم',
          oldHidden: true,
          newText: STANDS.text,
          editedAt: '2026-12-09T10:00:00.000Z',
        },
        {
          oldText: null,
          oldHidden: false,
          newText: 'يحفظ جزء عم',
          editedAt: '2026-10-01T10:00:00.000Z',
        },
      ],
    });
    expect(asked).toEqual([
      { studentUserId: STUDENT, teacherUserId: TEACHER, track: 'ijazah_track' },
      STANDS.id,
    ]);
  });
});

// 006:T048 (R4; SRS DEC-139, FR-BOOK-14's note; FR-799, FR-800): the offer form's times with the longer
// lengths each can stretch to, read only while the switch is on and the form is open, for the teacher
// alone; and the sent offer's times, stretched and swapped, to both parties and the administrator.
describe('the offer’s stretched times on the reads (006:T048)', () => {
  const at = (slotId: string, dayOfWeek: number, durationMinutes = 30) => ({
    slotId,
    dayOfWeek,
    startTimeLocal: '17:00',
    durationMinutes,
  });
  const SUNDAY = at(id(901), 0);
  const TUESDAY = at(id(902), 2, 60);
  const MONDAY = at(id(903), 1);
  const OLD = at(id(904), 4);
  const STRETCH = { durationMinutes: 60, addedMinutes: 30, free: true, blockedBy: null } as const;
  const AWAITING: ProgrammeView = {
    ...VIEW,
    state: 'awaiting_offer',
    offer: null,
    plan: null,
    monthsPaid: 0,
    monthCount: null,
    payByAt: null,
  };
  const occupancy = { bufferWeeks: async () => 0, windowDays: async () => 14 } as never;

  function formWorld(stretch: { readonly leadHours: number } | null) {
    const asked: unknown[][] = [];
    const store = readStoreOf({
      viewOf: async () => AWAITING,
      offerTermsOf: async () => ({ ...OFFER_TERMS, times: [SUNDAY, TUESDAY] }),
      freeTimesOf: async () => [MONDAY],
      stretchesOf: async (_tx, times, reads) => {
        asked.push([times, reads.at, reads.leadHours]);
        return new Map([
          [SUNDAY.slotId, [STRETCH]],
          [MONDAY.slotId, [{ ...STRETCH, free: false }]],
        ]);
      },
    });
    const get = (userId: string) =>
      readProgramme(tx, userId, ENROLLMENT, {
        payments: paymentsOf(),
        log: QUIET,
        earlyDays: EARLY_DAYS,
        stopDays: STOP_DAYS,
        reminderHours: REMINDER_HOURS,
        offerTiming: OFFER_TIMING,
        answerHours: { answer: 48, lead: 12 },
        occupancy,
        stretch: async () => stretch,
        store,
      });
    return { asked, get };
  }

  it('gives each of the student’s times and the free ones what it can stretch to, one read for all', async () => {
    const { asked, get } = formWorld({ leadHours: 12 });
    const { offerTerms } = await get(TEACHER);
    expect(offerTerms?.times).toEqual([
      { ...SUNDAY, stretches: [STRETCH] },
      { ...TUESDAY, stretches: [] },
    ]);
    expect(offerTerms?.freeTimes).toEqual([
      { ...MONDAY, stretches: [{ ...STRETCH, free: false }] },
    ]);
    expect(asked).toEqual([
      [
        {
          enrollmentId: ENROLLMENT,
          studentUserId: STUDENT,
          teacherUserId: TEACHER,
          ownSlotIds: [SUNDAY.slotId, TUESDAY.slotId],
          freeSlotIds: [MONDAY.slotId],
        },
        NOW,
        12,
      ],
    ]);
  });

  it('leaves `stretches` out, reading nothing, while the switch is off', async () => {
    const { asked, get } = formWorld(null);
    const { offerTerms } = await get(TEACHER);
    expect(offerTerms?.times).toEqual([SUNDAY, TUESDAY]);
    expect(offerTerms?.freeTimes).toEqual([MONDAY]);
    expect(asked).toEqual([]);
  });

  it('shows the student no terms, reading no stretch for him', async () => {
    const { asked, get } = formWorld({ leadHours: 12 });
    expect((await get(STUDENT)).offerTerms).toBeNull();
    expect(asked).toEqual([]);
  });

  const sent: ProgrammeView = { ...VIEW, offer: { ...VIEW.offer!, durationMinutes: 60 } };
  const TIMES = [
    { ...SUNDAY, stretchedMinutes: 30, swappedFrom: null },
    { ...TUESDAY, stretchedMinutes: null, swappedFrom: OLD },
  ];
  const sentTimes = {
    viewOf: async () => sent,
    weeklyTimesOf: async () => [SUNDAY, TUESDAY],
    offerSwapsOf: async () => [{ from: OLD, to: TUESDAY }],
  };

  it('shows both parties the sent offer’s times: the minutes added to one, the old time of the other', async () => {
    const store = readStoreOf(sentTimes);
    expect((await read(STUDENT, { store })).offer?.times).toEqual(TIMES);
    expect((await read(TEACHER, { store })).offer?.times).toEqual(TIMES);
  });

  it('shows the administrator the same times', async () => {
    const { store } = adminStoreOf(sentTimes);
    expect((await adminReads(store).get(tx, ENROLLMENT)).offer?.times).toEqual(TIMES);
  });
});

// 006:T050 (R4; the owner's approval of 2026-12-15): a programme closed because its offer was not paid
// in time says so to its student, whatever the assessment was, and never why another one closed.
describe('programme.get’s offerLapsed (006:T050)', () => {
  const CLOSED: ProgrammeView = { ...VIEW, state: 'closed', status: 'cancelled', closedAt: NOW };
  type Pair = { readonly teacherUserId: string; readonly track: ProgrammeView['track'] };
  const world = (view: ProgrammeView, lapsed: boolean, open = false) => {
    const asked: unknown[] = [];
    const store = readStoreOf({
      viewOf: async () => view,
      offerLapsed: async (_tx, enrollmentId, studentUserId) => {
        asked.push(['lapsed', enrollmentId, studentUserId]);
        return lapsed;
      },
    } as Partial<ProgrammeReadStore>);
    const bookAgainOpen = async (_tx: Transaction, pair: Pair) => {
      asked.push(['open', pair]);
      return open;
    };
    const answer = async (userId: string) =>
      (await readProgramme(tx, userId, ENROLLMENT, {
        payments: paymentsOf(),
        log: QUIET,
        earlyDays: EARLY_DAYS,
        stopDays: STOP_DAYS,
        reminderHours: REMINDER_HOURS,
        offerTiming: OFFER_TIMING,
        answerHours: { answer: 48, lead: 12 },
        store,
        bookAgainOpen,
      } as Parameters<typeof readProgramme>[3])) as { readonly offerLapsed?: unknown };
    return { asked, answer };
  };

  it.each(['paid', 'free', 'none'] as const)(
    'says it after a %s assessment, and whether booking again is open with that teacher on that track',
    async (assessmentKind) => {
      for (const open of [true, false]) {
        const { asked, answer } = world({ ...CLOSED, assessmentKind }, true, open);
        expect((await answer(STUDENT)).offerLapsed).toEqual({ bookAgainOpen: open });
        expect(asked).toEqual([
          ['lapsed', ENROLLMENT, STUDENT],
          ['open', { teacherUserId: TEACHER, track: 'ijazah_track' }],
        ]);
      }
    },
  );

  it('leaves it out of a programme closed for any other reason, asking nothing more', async () => {
    const { asked, answer } = world(CLOSED, false, true);
    expect(await answer(STUDENT)).not.toHaveProperty('offerLapsed');
    expect(asked).toEqual([['lapsed', ENROLLMENT, STUDENT]]);
  });

  it('never tells the teacher, and reads no reason for him or while the programme is not closed', async () => {
    const closed = world(CLOSED, true, true);
    expect(await closed.answer(TEACHER)).not.toHaveProperty('offerLapsed');
    expect(closed.asked).toEqual([]);
    for (const state of ['awaiting_offer', 'offered', 'active', 'paused'] as const) {
      const running = world({ ...VIEW, state }, true, true);
      expect(await running.answer(STUDENT)).not.toHaveProperty('offerLapsed');
      expect(running.asked).toEqual([]);
    }
  });
});
