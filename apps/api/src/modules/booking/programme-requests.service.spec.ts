// 006:T017 of specs/006-programme (FR-723, FR-725, FR-727; R-513; SRS DEC-112 (3); contracts/
// app-surface.md `programme.request`, admin-surface.md `programmes.decide`; kernel.md, 006:T017's
// row) — the teacher's stop request and an administrator's decision on it, over a recorded store:
// - `programme.request` `stop`: refused `too_early` before `paused_at` + `programme_stop_request_days`
//   (7) on the database's clock, `request_open` while a stop is open, `not_paused` while the programme
//   is not paused; otherwise the open `stop` with the teacher's reason, its teacher the enrollment's;
//   the locks in kernel.md's order before any read that decides; one line of ids and a reason, never
//   the reason's text; `enrollment` to both parties after the commit;
// - `programmes.decide` on a `stop`: `decline` closes the item and ends nothing; `extend` is refused
//   `decision_not_allowed`; approving it while the programme is no longer paused is refused
//   `not_open`; approving it ends the programme `programme_stopped` through booking's own end.
// The rows over the real tables, the release and the races are `tests/db-integrity/
// programme-stop.spec.ts`'.
import type { ProgrammeRequestInput } from '@ijazah/contracts';
import type { ProgrammesDecideInput, ProgrammesHideNotesInput } from '@ijazah/contracts/admin';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { DomainError } from '../../platform/errors/domain-error.js';
import { bindToTransaction, type LivePublisher } from '../../platform/live/live-publisher.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { SessionPartyRecord } from '../identity/index.js';
import type { TeacherWeek } from './offer-stretch.service.js';
import { assessmentOutcomeHeld, type ProgrammeEndStore } from './programme-close.service.js';
import type { ProgrammeRequestRow } from './programme-requests.repository.js';
import type { AutomaticOrderFacts } from './programmes.rules.js';
import {
  createProgrammeDecisions,
  type ProgrammeChargeDecisionPayments,
  type ProgrammeChargeDecisionStore,
  type ProgrammeDecisionStore,
  type ProgrammeNotesHideStore,
  type ProgrammeReopenStore,
  type ProgrammeRequestStore,
  requestProgramme,
  type StoppedProgrammeRow,
} from './programme-requests.service.js';
import type {
  OfferEnrollment,
  PairNotes,
  ProgrammeFacts,
  ProgrammeState,
} from './programmes.repository.js';

const TEACHER = '0199d0a0-0000-7000-8000-0000000017a1';
const STUDENT = '0199d0a0-0000-7000-8000-0000000017a2';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000017a3';
const REQUEST = '0199d0a0-0000-7000-8000-0000000017a4';
const ADMIN = '0199d0a0-0000-7000-8000-0000000017a5';
const OTHER_TEACHER = '0199d0a0-0000-7000-8000-0000000017a6';
const REASON = 'الطالب متأخر عن السداد منذ أسبوعين';
const PAUSED_AT = new Date('2026-11-10T16:00:00Z');
/** `paused_at` + 7 days of 24 hours: the first instant a stop is taken. */
const SEVEN_DAYS_ON = new Date('2026-11-17T16:00:00Z');
const tx = {} as Transaction;

function settingsOf(values: Record<string, unknown>, read: string[] = []): SettingsReader {
  return {
    read: async (key, schema) => {
      read.push(key);
      return schema.parse(values[key]);
    },
  };
}

function factsOf(state: ProgrammeState, status: ProgrammeFacts['status'] = 'confirmed') {
  return {
    enrollmentId: ENROLLMENT,
    studentUserId: STUDENT,
    teacherUserId: TEACHER,
    status,
    state,
    offerDueAt: null,
    // 006:T079 (rule d): its time open, the teacher not told yet.
    offerClosesAt: null,
    offerAskedAt: null,
    offerRemindedAt: null,
    payByAt: null,
    // 006:T028 (rule d): after a paid assessment.
    assessmentKind: 'paid',
    bookedAt: null,
  } satisfies ProgrammeFacts;
}

interface RequestWorld {
  readonly state?: ProgrammeState;
  readonly status?: ProgrammeFacts['status'];
  readonly pausedAt?: Date | null;
  readonly now?: Date;
  readonly open?: boolean;
  readonly days?: number;
  readonly caller?: string;
}

function requestWorld({
  state = 'paused',
  status = 'confirmed',
  pausedAt = PAUSED_AT,
  now = SEVEN_DAYS_ON,
  open = false,
  days = 7,
  caller = TEACHER,
}: RequestWorld = {}) {
  const calls: string[] = [];
  const inserted: unknown[] = [];
  const lines: [Readonly<Record<string, unknown>>, string][] = [];
  const signals: [readonly string[], unknown][] = [];
  const read: string[] = [];
  const store: ProgrammeRequestStore = {
    programmeFactsOf: async () => {
      calls.push('facts');
      return factsOf(state, status);
    },
    lockAccount: async (_tx, userId) => {
      calls.push(`lock users ${userId}`);
    },
    lockProgramme: async (_tx, id) => {
      calls.push(`lock programmes ${id}`);
    },
    lockEnrollment: async (_tx, id) => {
      calls.push(`lock enrollments ${id}`);
    },
    pausedAtOf: async () => {
      calls.push('paused_at');
      return state === 'paused' ? pausedAt : null;
    },
    openRequestExists: async (_tx, _id, kind) => {
      calls.push(`open ${kind}`);
      return open;
    },
    insertRequest: async (_tx, item) => {
      calls.push('insert');
      inserted.push(item);
      return REQUEST;
    },
  };
  const ask = (input: Partial<Omit<ProgrammeRequestInput, 'idempotencyKey'>> = {}) =>
    requestProgramme(
      tx,
      caller,
      { enrollmentId: ENROLLMENT, kind: 'stop', reason: REASON, ...input },
      { afterCommit: (users, signal) => signals.push([users, signal]) },
      {
        log: { info: (fields, message) => lines.push([fields, message]) },
        settings: settingsOf({ programme_stop_request_days: days }, read),
        clock: async () => now,
        store,
      },
    );
  return { calls, inserted, lines, signals, read, ask };
}

async function causeOf(call: Promise<unknown>): Promise<string> {
  try {
    return `answered ${JSON.stringify(await call)}`;
  } catch (error: unknown) {
    const { code, details } = error as DomainError;
    return details?.[0]?.code ?? code ?? String(error);
  }
}

describe('programme.request stop (006:T017, FR-723, R-513)', () => {
  it('takes a stop from paused_at + 7 days: the open stop with the reason, its teacher the enrollment’s', async () => {
    const { ask, inserted, read } = requestWorld();
    await expect(ask()).resolves.toStrictEqual({ requestId: REQUEST });
    expect(inserted).toEqual([
      { enrollmentId: ENROLLMENT, teacherUserId: TEACHER, kind: 'stop', reason: REASON },
    ]);
    expect(read).toEqual(['programme_stop_request_days']);
  });

  it('takes the locks in kernel.md’s order before the reads that decide, the insert last', async () => {
    const { ask, calls } = requestWorld();
    await ask();
    expect(calls).toEqual([
      'facts',
      `lock users ${TEACHER}`,
      `lock programmes ${ENROLLMENT}`,
      `lock enrollments ${ENROLLMENT}`,
      'facts',
      'paused_at',
      'open stop',
      'insert',
    ]);
  });

  it('refuses too_early one second before paused_at + 7 days, writing nothing', async () => {
    const { ask, inserted } = requestWorld({ now: new Date('2026-11-17T15:59:59Z') });
    expect(await causeOf(ask())).toBe('too_early');
    expect(inserted).toEqual([]);
  });

  it('counts the days from the setting: 3 days takes a stop on day 3', async () => {
    const { ask } = requestWorld({ days: 3, now: new Date('2026-11-13T16:00:00Z') });
    await expect(ask()).resolves.toStrictEqual({ requestId: REQUEST });
  });

  it('refuses request_open while a stop is open, writing nothing', async () => {
    const { ask, inserted } = requestWorld({ open: true });
    expect(await causeOf(ask())).toBe('request_open');
    expect(inserted).toEqual([]);
  });

  it.each(['active', 'offered', 'awaiting_offer', 'closed'] as const)(
    'refuses not_paused on a programme %s, writing nothing',
    async (state) => {
      const { ask, inserted } = requestWorld({ state });
      expect(await causeOf(ask())).toBe('not_paused');
      expect(inserted).toEqual([]);
    },
  );

  it('refuses not_paused once the enrollment is no longer confirmed', async () => {
    const { ask, inserted } = requestWorld({ status: 'cancelled' });
    expect(await causeOf(ask())).toBe('not_paused');
    expect(inserted).toEqual([]);
  });

  it('answers another teacher’s programme NOT_FOUND before any lock', async () => {
    const { ask, calls } = requestWorld({ caller: OTHER_TEACHER });
    expect(await causeOf(ask())).toBe('NOT_FOUND');
    expect(calls).toEqual(['facts']);
  });

  it('logs one line of ids and a reason, never the teacher’s words; a refusal its cause', async () => {
    const taken = requestWorld();
    await taken.ask();
    expect(taken.lines).toEqual([
      [
        { teacherUserId: TEACHER, enrollmentId: ENROLLMENT, requestId: REQUEST, reason: 'stop' },
        'A programme stop was requested',
      ],
    ]);
    const early = requestWorld({ now: PAUSED_AT });
    await causeOf(early.ask());
    expect(early.lines).toEqual([
      [
        { teacherUserId: TEACHER, enrollmentId: ENROLLMENT, reason: 'too_early' },
        'A programme request was refused',
      ],
    ]);
    expect(JSON.stringify([...taken.lines, ...early.lines])).not.toContain(REASON);
  });

  it('sends `enrollment` to both parties after the commit, and nothing on a refusal', async () => {
    const taken = requestWorld();
    await taken.ask();
    expect(taken.signals).toEqual([
      [[STUDENT, TEACHER], { type: 'enrollment', enrollmentId: ENROLLMENT }],
    ]);
    const early = requestWorld({ now: PAUSED_AT });
    await causeOf(early.ask());
    expect(early.signals).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// The decision on a stop.

function decisionWorld(state: ProgrammeState = 'paused', { pending = false } = {}) {
  const decided: unknown[] = [];
  const ended: string[] = [];
  const pendingRead: string[] = [];
  const item: ProgrammeRequestRow = {
    id: REQUEST,
    enrollmentId: ENROLLMENT,
    teacherUserId: TEACHER,
    kind: 'stop',
    status: 'open',
    reason: REASON,
  };
  const store: ProgrammeDecisionStore = {
    requestById: async () => item,
    lockProgramme: async () => undefined,
    lockEnrollment: async () => undefined,
    programmeFactsOf: async () => factsOf(state),
    decideRequest: async (_tx, requestId, decision) => {
      decided.push({ requestId, ...decision });
      return true;
    },
    assessmentOutcome: async () => {
      throw new Error('a stop reads no assessment');
    },
    writeOfferDue: async () => {
      throw new Error('a stop writes no offer deadline');
    },
    // 006:T079 (rule d): only a no_offer item's approval asks for the fee's return.
    feeOnClose: async () => {
      throw new Error('a stop returns no assessment fee');
    },
    openRefundCase: async () => {
      throw new Error('a stop opens no refund case');
    },
    writePayBy: async () => {
      throw new Error('a stop writes no pay-by');
    },
    sessionsPending: async (_tx, id) => {
      pendingRead.push(id);
      return pending;
    },
  };
  // Booking's own end, stood in; the close hook's rows are the DB spec's.
  const end: ProgrammeEndStore = {
    moveToCancelled: async (_tx, id, reason) => {
      ended.push(`cancelled ${id} ${reason}`);
      return true;
    },
    cancelRemainingSessions: async (_tx, id) => {
      ended.push(`sessions ${id}`);
    },
    recordCancelled: async (_tx, id, reason) => {
      ended.push(`event ${id} ${reason}`);
    },
  };
  // The close hook's two writes, on a stand-in transaction.
  const hookTx = {
    programme: {
      findMany: async () => [{ enrollmentId: ENROLLMENT }],
      updateMany: async () => ({ count: 1 }),
    },
    programmeRequest: { updateMany: async () => ({ count: 0 }) },
    // 006:T057: the hook reads the programme's discount uses, none here.
    discountUse: { findMany: async () => [] },
  } as unknown as Transaction;
  const decisions = createProgrammeDecisions({
    idempotency: {
      runOn: async (keyed, _request, effect) => ({ outcome: await effect(keyed), replayed: false }),
    },
    settings: settingsOf({}),
    deleteProgrammeCard: async (_tx, id) => {
      ended.push(`card ${id}`);
    },
    log: { info: () => undefined },
    clock: async () => SEVEN_DAYS_ON,
    store,
    end,
  });
  const decide = (decision: ProgrammesDecideInput['decision']) =>
    decisions.decide(hookTx, ADMIN, {
      requestId: REQUEST,
      decision,
      idempotencyKey: 'stop-decision-0001',
    });
  return { decided, ended, pendingRead, decide };
}

describe('programmes.decide on a stop (006:T017, FR-725, R-513)', () => {
  it('approving it ends the programme programme_stopped through booking’s own end and the close hook', async () => {
    const { decide, decided, ended } = decisionWorld();
    await expect(decide('approve')).resolves.toMatchObject({ answer: { status: 'approved' } });
    expect(decided).toEqual([
      { requestId: REQUEST, status: 'approved', adminId: ADMIN, at: SEVEN_DAYS_ON },
    ]);
    expect(ended).toEqual([
      `cancelled ${ENROLLMENT} programme_stopped`,
      `sessions ${ENROLLMENT}`,
      `event ${ENROLLMENT} programme_stopped`,
      `card ${ENROLLMENT}`,
    ]);
  });

  it('declining it closes the item declined and ends nothing', async () => {
    const { decide, decided, ended } = decisionWorld();
    await expect(decide('decline')).resolves.toMatchObject({ answer: { status: 'declined' } });
    expect(decided).toEqual([
      { requestId: REQUEST, status: 'declined', adminId: ADMIN, at: SEVEN_DAYS_ON },
    ]);
    expect(ended).toEqual([]);
  });

  it('refuses extending a stop decision_not_allowed, writing nothing', async () => {
    const { decide, decided, ended } = decisionWorld();
    expect(await causeOf(decide('extend'))).toBe('decision_not_allowed');
    expect([...decided, ...ended]).toEqual([]);
  });

  it.each(['active', 'closed'] as const)(
    'refuses approving a stop not_open once the programme is %s, writing nothing',
    async (state) => {
      const { decide, decided, ended } = decisionWorld(state);
      expect(await causeOf(decide('approve'))).toBe('not_open');
      expect([...decided, ...ended]).toEqual([]);
    },
  );

  // Q-e4 (b), the owner's worked example: month 1 is 4 × 250 EGP; session 5, a teacher's no-show,
  // has its make-up set for 12/03; the administrator approves the stop on 11/30: refused, so the
  // student never loses the 250 EGP session to a stop.
  it('refuses approving a stop sessions_pending while a session is scheduled or a remedy open, writing nothing', async () => {
    const { decide, decided, ended, pendingRead } = decisionWorld('paused', { pending: true });
    expect(await causeOf(decide('approve'))).toBe('sessions_pending');
    expect([...decided, ...ended]).toEqual([]);
    expect(pendingRead).toEqual([ENROLLMENT]);
  });

  it('still takes a decline while a session is pending', async () => {
    const { decide, decided } = decisionWorld('paused', { pending: true });
    await expect(decide('decline')).resolves.toMatchObject({ answer: { status: 'declined' } });
    expect(decided).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T021 (B-P4's conflict check, Q-1 (a) amended, the owner, 2026-11-25; SRS DEC-113; kernel.md,
// 006:T021's row; PR #160 r1 FU1): the decision on a `charge_unknown` item. Approve and extend only
// (no «confirm paid»: a payment is confirmed only by the gateway). Under the programme's row, then the
// enrollment's, then the month's automatic order's (payments' entry), the order's status is read:
// still `created` → approve writes it `expired` through payments' entry (a soft decline, no gateway
// call) and marks the month's first failure at the decision's instant, so the retries start from it;
// extend writes the item `extended` and nothing else. An order already answered (or none) → refused
// `charge_answered`, nothing written, one line of ids and the cause. Example: month 3, 1,000 EGP,
// charged Thu 18:31, the item at 19:31; Fri 10:00 the administrator finds nothing in Paymob and
// approves: the order expired, retry 1 Sat 10:00.
const PAYMENT = '0199d0a0-0000-7000-8000-0000000017b1';
const FRIDAY_1000 = new Date('2026-11-27T08:00:00Z');
/** The decision's idempotency key, a plain label (no secret). */
const CHARGE_DECISION = 'charge-decision-0001';

function chargeWorld({
  seen = 'created',
  locked = seen,
  automatic = true,
}: {
  readonly seen?: AutomaticOrderFacts['status'];
  readonly locked?: string | null;
  readonly automatic?: boolean;
} = {}) {
  const calls: string[] = [];
  const decided: unknown[] = [];
  const lines: [Readonly<Record<string, unknown>>, string][] = [];
  const item: ProgrammeRequestRow = {
    id: REQUEST,
    enrollmentId: ENROLLMENT,
    teacherUserId: TEACHER,
    kind: 'charge_unknown',
    status: 'open',
    reason: null,
  };
  const store: ProgrammeDecisionStore = {
    requestById: async () => item,
    lockProgramme: async (_tx, id) => {
      calls.push(`lock programmes ${id}`);
    },
    lockEnrollment: async (_tx, id) => {
      calls.push(`lock enrollments ${id}`);
    },
    programmeFactsOf: async () => factsOf('active'),
    decideRequest: async (_tx, requestId, decision) => {
      calls.push('decide item');
      decided.push({ requestId, ...decision });
      return true;
    },
    assessmentOutcome: async () => {
      throw new Error('a charge decision reads no assessment');
    },
    writeOfferDue: async () => {
      throw new Error('a charge decision writes no offer deadline');
    },
    feeOnClose: async () => {
      throw new Error('a charge decision returns no assessment fee');
    },
    openRefundCase: async () => {
      throw new Error('a charge decision opens no refund case');
    },
    writePayBy: async () => {
      throw new Error('a charge decision writes no pay-by');
    },
    sessionsPending: async () => {
      throw new Error('a charge decision reads no session');
    },
  };
  const chargeStore: ProgrammeChargeDecisionStore = {
    monthsPaidOf: async (_tx, id) => {
      calls.push(`months paid ${id}`);
      return 2;
    },
    writeFirstFailure: async (_tx, id, at) => {
      calls.push(`first failure ${id} ${at.toISOString()}`);
      return true;
    },
  };
  const charges: ProgrammeChargeDecisionPayments = {
    monthOrders: async (_tx, id, month) => {
      calls.push(`month ${String(month)} of ${id}`);
      return {
        cardSaved: true,
        payable: false,
        processing: false,
        automatic: automatic
          ? {
              paymentId: PAYMENT,
              status: seen,
              expiresAt: new Date('2026-11-26T16:41:00Z'),
              declineKind: null,
              attempt: 0,
              failedAt: null,
            }
          : null,
      };
    },
    lockOrder: async (_tx, ref) => {
      calls.push(`lock payments ${ref.paymentId} of ${ref.enrollmentId}`);
      return locked;
    },
    expireOrder: async (_tx, paymentId) => {
      calls.push(`expire ${paymentId}`);
      return true;
    },
  };
  const decisions = createProgrammeDecisions({
    idempotency: {
      runOn: async (keyed, _request, effect) => ({ outcome: await effect(keyed), replayed: false }),
    },
    settings: settingsOf({}),
    deleteProgrammeCard: async () => {
      throw new Error('a charge decision deletes no card');
    },
    log: { info: (fields, message) => lines.push([fields, message]) },
    clock: async () => FRIDAY_1000,
    store,
    chargeStore,
    charges,
  });
  const decide = (decision: ProgrammesDecideInput['decision']) =>
    decisions.decide(tx, ADMIN, {
      requestId: REQUEST,
      decision,
      idempotencyKey: CHARGE_DECISION,
    });
  return { calls, decided, lines, decide };
}

describe('programmes.decide on a charge_unknown item (006:T021, Q-1 (a) amended)', () => {
  it('approving it, the order still created: the locks in kernel.md’s order, the order expired, the first failure at the decision', async () => {
    const { decide, decided, calls } = chargeWorld();
    await expect(decide('approve')).resolves.toMatchObject({ answer: { status: 'approved' } });
    expect(calls).toEqual([
      `lock programmes ${ENROLLMENT}`,
      `lock enrollments ${ENROLLMENT}`,
      `months paid ${ENROLLMENT}`,
      `month 3 of ${ENROLLMENT}`,
      `lock payments ${PAYMENT} of ${ENROLLMENT}`,
      'decide item',
      `expire ${PAYMENT}`,
      `first failure ${ENROLLMENT} ${FRIDAY_1000.toISOString()}`,
    ]);
    expect(decided).toEqual([
      { requestId: REQUEST, status: 'approved', adminId: ADMIN, at: FRIDAY_1000 },
    ]);
  });

  it('extending it, the order still created: the item extended, the order and the month untouched', async () => {
    const { decide, decided, calls } = chargeWorld();
    await expect(decide('extend')).resolves.toMatchObject({ answer: { status: 'extended' } });
    expect(decided).toEqual([
      { requestId: REQUEST, status: 'extended', adminId: ADMIN, at: FRIDAY_1000 },
    ]);
    expect(calls.filter((call) => /^(expire|first failure)/.test(call))).toEqual([]);
  });

  it('refuses a decline decision_not_allowed: approve and extend only, no «confirm paid»', async () => {
    const { decide, decided, calls } = chargeWorld();
    expect(await causeOf(decide('decline'))).toBe('decision_not_allowed');
    expect(decided).toEqual([]);
    expect(calls.filter((call) => /^(expire|first failure)/.test(call))).toEqual([]);
  });

  it.each([
    ['paid', 'paid', 'approve'],
    ['failed', 'failed', 'extend'],
    ['expired', 'expired', 'approve'],
  ] as const)(
    'refuses charge_answered once the order is %s, writing nothing (%s, %s)',
    async (seen, locked, decision) => {
      const { decide, decided, calls, lines } = chargeWorld({ seen, locked });
      expect(await causeOf(decide(decision))).toBe('charge_answered');
      expect(decided).toEqual([]);
      expect(calls.filter((call) => /^(expire|first failure|decide)/.test(call))).toEqual([]);
      expect(lines).toEqual([
        [
          {
            adminId: ADMIN,
            requestId: REQUEST,
            enrollmentId: ENROLLMENT,
            reason: 'charge_answered',
          },
          'A programme decision was refused',
        ],
      ]);
    },
  );

  it('refuses charge_answered when the gateway answered between the read and the order’s lock', async () => {
    const { decide, decided, calls } = chargeWorld({ seen: 'created', locked: 'paid' });
    expect(await causeOf(decide('approve'))).toBe('charge_answered');
    expect(decided).toEqual([]);
    expect(calls).toContain(`lock payments ${PAYMENT} of ${ENROLLMENT}`);
    expect(calls.filter((call) => /^(expire|first failure|decide)/.test(call))).toEqual([]);
  });

  // PR #160 r1 FU1: the last month recorded paid leaves the next month with no automatic order.
  it('refuses charge_answered when the month has no automatic order any more', async () => {
    const { decide, decided } = chargeWorld({ automatic: false });
    expect(await causeOf(decide('extend'))).toBe('charge_answered');
    expect(decided).toEqual([]);
  });

  it('logs one line of ids and the decision, never an amount or a card detail', async () => {
    const { decide, lines } = chargeWorld();
    await decide('approve');
    expect(lines).toEqual([
      [
        {
          adminId: ADMIN,
          requestId: REQUEST,
          enrollmentId: ENROLLMENT,
          kind: 'charge_unknown',
          paymentId: PAYMENT,
          reason: 'approved',
        },
        'A programme item was decided',
      ],
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T017 — `programmes.reopen` (FR-725, FR-727; R-513; admin-surface.md `programmes.reopen`;
// kernel.md, 006:T017's row): a `programme_stopped` programme back to `paused`, `paused_at` the
// reopen's instant, under the slot's lock (both accounts, the teacher's slots' key, the slot, then
// the programme and the enrollment, kernel.md's order), refused as restore is: `party_restricted`
// (an account not active, the teacher's approval gone), `gender_mismatch` (either direction),
// `slot_taken` (another hold or enrollment uses the weekly time); and the owner's additions of
// 2026-11-24: `not_stopped`, `slot_inactive`, `time_taken` (another booking of a party over the
// weekly time's coming weeks); a refusal writes nothing.

const SLOT = '0199d0a0-0000-7000-8000-0000000017a7';
const REOPENED_AT = new Date('2026-11-26T10:00:00Z');
const ADMIN_REASON = 'سدد الطالب المتأخرات خارج التطبيق';

interface ReopenWorld {
  readonly student?: Partial<SessionPartyRecord>;
  readonly teacher?: Partial<SessionPartyRecord>;
  /** Another hold or enrollment on the time: every time (`true`) or the times named. */
  readonly taken?: boolean | readonly string[];
  readonly replayed?: boolean;
  /** The programme's row as read, a stopped one by default. */
  readonly closing?: Partial<StoppedProgrammeRow>;
  /** The weekly time: active by default; `inactive` or `gone`. */
  readonly slot?: 'active' | 'inactive' | 'gone';
  /** 006:T040 (the review of 2026-12-03): times deactivated since the stop, the others active. */
  readonly inactive?: readonly string[];
  /** The parties' busy times the store answers. */
  readonly busy?: readonly { readonly startsAt: Date; readonly endsAt: Date }[];
  /** 006:T040: the enrollment's current weekly times, 09:00 each; Thursday alone by default. */
  readonly times?: readonly { readonly slotId: string; readonly dayOfWeek: number }[];
  /** 006:T048: each weekly time's own length, an hour by default. */
  readonly slotMinutes?: number;
  /** 006:T048: the teacher's week, the enrollment's own uses left out; empty by default. */
  readonly week?: TeacherWeek;
}

const party = (overrides: Partial<SessionPartyRecord> = {}): SessionPartyRecord => ({
  gender: 'male',
  accountStatus: 'active',
  teacherApproved: false,
  displayName: 'Probe',
  ...overrides,
});

function reopenWorld({
  student = {},
  teacher = {},
  taken = false,
  replayed = false,
  closing = {},
  slot = 'active',
  busy = [],
  times = [{ slotId: SLOT, dayOfWeek: 4 }],
  inactive = [],
  slotMinutes = 60,
  week = { slots: [], occupancy: new Map(), makeupTimes: [] },
}: ReopenWorld = {}) {
  const calls: string[] = [];
  const lines: [Readonly<Record<string, unknown>>, string][] = [];
  const signals: [readonly string[], unknown][] = [];
  const windows: { from: Date; to: Date }[] = [];
  const stopped: StoppedProgrammeRow = {
    enrollmentId: ENROLLMENT,
    studentUserId: STUDENT,
    teacherUserId: TEACHER,
    slotId: SLOT,
    status: 'cancelled',
    cancellationReason: 'programme_stopped',
    state: 'closed',
    timezone: 'Africa/Cairo',
    // 40 sessions, month 1 paid: 36 weekly sessions to come.
    monthsPaid: 1,
    offerSessionCount: 40,
    // 006:T048 (rule d): the offer's lesson.
    lessonMinutes: 60,
    ...closing,
  };
  const reopenStore: ProgrammeReopenStore = {
    programmeOf: async () => {
      calls.push('programme');
      return stopped;
    },
    lockAccounts: async (_tx, ids) => {
      calls.push(`lock users ${ids.join(',')}`);
    },
    lockTeacherSlots: async (_tx, id) => {
      calls.push(`lock teacher-slots ${id}`);
    },
    lockSlots: async (_tx, ids) => {
      calls.push(`lock availability_slots ${ids.join(',')}`);
    },
    lockProgramme: async (_tx, id) => {
      calls.push(`lock programmes ${id}`);
    },
    lockEnrollment: async (_tx, id) => {
      calls.push(`lock enrollments ${id}`);
    },
    partiesOf: async () => {
      calls.push('parties');
      return new Map([
        [STUDENT, party(student)],
        [TEACHER, party({ teacherApproved: true, ...teacher })],
      ]);
    },
    // 006:T040: the current times' slot ids, and each time's slot.
    timesOf: async () => times.map(({ slotId }) => slotId),
    slotOf: async (_tx, slotId) => {
      calls.push('slot');
      return slot === 'gone'
        ? null
        : {
            id: slotId,
            dayOfWeek: times.find((time) => time.slotId === slotId)?.dayOfWeek ?? 4,
            startTimeLocal: '09:00:00',
            durationMinutes: slotMinutes,
            timezone: 'Africa/Cairo',
            isActive: slot === 'active' && !inactive.includes(slotId),
            createdAt: PAUSED_AT,
          };
    },
    slotTaken: async (_tx, slotId, at) => {
      calls.push(`occupancy at ${at.toISOString()}`);
      return taken === true || (taken !== false && taken.includes(slotId));
    },
    teacherWeekOf: async (_tx, teacherUserId, enrollmentId) => {
      calls.push(`week ${teacherUserId} except ${enrollmentId}`);
      return week;
    },
    busyTimesOf: async (_tx, parties, window) => {
      calls.push(`busy ${parties.studentUserId},${parties.teacherUserId}`);
      windows.push(window);
      return busy;
    },
    reopenEnrollment: async (_tx, id) => {
      calls.push(`write enrollment ${id}`);
      return true;
    },
    reopenProgramme: async (_tx, id, pausedAt) => {
      calls.push(`write programme ${id} paused ${pausedAt.toISOString()}`);
      return true;
    },
    recordReopened: async (_tx, id, occurredAt) => {
      calls.push(`event ${id} ${occurredAt.toISOString()}`);
    },
  };
  const keyed: unknown[] = [];
  const decisions = createProgrammeDecisions({
    idempotency: {
      runOn: async (on, request, effect) => {
        keyed.push(request);
        return replayed
          ? { outcome: { state: 'paused' } as never, replayed: true }
          : { outcome: await effect(on), replayed: false };
      },
    },
    settings: settingsOf({}),
    deleteProgrammeCard: async () => {
      throw new Error('a reopen deletes no card');
    },
    log: { info: (fields, message) => lines.push([fields, message]) },
    clock: async () => REOPENED_AT,
    reopenStore,
  });
  const reopenTx = {} as Transaction;
  bindToTransaction(reopenTx, {
    afterCommit: (users: readonly string[], signal: unknown) => signals.push([users, signal]),
  } as unknown as LivePublisher);
  const reopen = () =>
    decisions.reopen(reopenTx, ADMIN, {
      enrollmentId: ENROLLMENT,
      reason: ADMIN_REASON,
      idempotencyKey: 'programme-reopen-0001',
    });
  const writes = () => calls.filter((call) => /^(write|event)/.test(call));
  return { calls, lines, signals, keyed, windows, reopen, writes };
}

/**
 * The 36 coming Thursdays 09:00–10:00 Cairo after the reopen (Thursday 2026-11-26 12:00 Cairo):
 * the first 2026-12-03 (UTC+2, 07:00Z), the last 2027-08-05 (Egypt's summer time, UTC+3, 06:00Z),
 * each resolved on its own date.
 */
const FIRST_WEEK = {
  startsAt: new Date('2026-12-03T07:00:00Z'),
  endsAt: new Date('2026-12-03T08:00:00Z'),
};
const LAST_WEEK_END = new Date('2027-08-05T07:00:00Z');

describe('programmes.reopen: the refusals the owner added (006:T017; Q-e2 (a), Q-e3 (b), Q-e6)', () => {
  it.each([
    [
      'still paused',
      { state: 'paused' as const, status: 'confirmed' as const, cancellationReason: null },
    ],
    ['closed by a lapse', { cancellationReason: 'offer_lapsed' as const }],
    ['closed by an administrator’s end', { cancellationReason: 'admin' as const }],
  ])('refuses not_stopped on a programme %s, writing nothing', async (_name, closing) => {
    const { reopen, writes } = reopenWorld({ closing });
    expect(await causeOf(reopen())).toBe('not_stopped');
    expect(writes()).toEqual([]);
  });

  it.each([
    ['deactivated', 'inactive' as const],
    ['removed', 'gone' as const],
  ])(
    'refuses slot_inactive with the weekly time %s since the stop, writing nothing',
    async (_name, slot) => {
      const { reopen, writes } = reopenWorld({ slot });
      expect(await causeOf(reopen())).toBe('slot_inactive');
      expect(writes()).toEqual([]);
    },
  );

  it('reads both parties’ busy times over the 36 coming weeks of the weekly time, each resolved on its own date', async () => {
    const { reopen, windows, calls } = reopenWorld();
    await reopen();
    expect(calls).toContain(`busy ${STUDENT},${TEACHER}`);
    expect(windows).toEqual([{ from: FIRST_WEEK.startsAt, to: LAST_WEEK_END }]);
  });

  it('refuses time_taken when another booking of a party overlaps one coming week, writing nothing', async () => {
    const { reopen, writes } = reopenWorld({
      busy: [
        { startsAt: new Date('2027-02-04T07:30:00Z'), endsAt: new Date('2027-02-04T08:30:00Z') },
      ],
    });
    expect(await causeOf(reopen())).toBe('time_taken');
    expect(writes()).toEqual([]);
  });

  it('reopens when a booking only touches a coming week (a range holds its start, not its end)', async () => {
    const { reopen, writes } = reopenWorld({
      busy: [{ startsAt: new Date('2026-12-03T06:00:00Z'), endsAt: FIRST_WEEK.startsAt }],
    });
    await expect(reopen()).resolves.toMatchObject({ answer: { state: 'paused' } });
    expect(writes()).toHaveLength(3);
  });

  // 006:T040 (B-MW lane d; SRS DEC-122): a paid month is 4 × N sessions, so the sessions still to come
  // are the offer's count less 4N a paid month, over every current time merged in instant order. 40
  // sessions at N = 2 with month 1 paid: 32 to come, 16 Sundays and 16 Thursdays, the first Sunday
  // 2026-11-29 09:00 Cairo (07:00Z), the last Thursday 2027-03-18 09:00–10:00 Cairo (UTC+2).
  it('reads the busy times over the 32 sessions still to come at N = 2, both times merged (006:T040)', async () => {
    const { reopen, windows } = reopenWorld({
      times: [
        { slotId: SLOT, dayOfWeek: 4 },
        { slotId: '0199d0a0-0000-7000-8000-0000000017a8', dayOfWeek: 0 },
      ],
    });
    await reopen();
    expect(windows).toEqual([
      { from: new Date('2026-11-29T07:00:00Z'), to: new Date('2027-03-18T08:00:00Z') },
    ]);
  });
});

// 006:T040 (the review of 2026-12-03, the coordinator's item 2): the reopen locks every current time
// in one id-ordered call, as the confirm job does since 006:T039, and checks each: inactive or used
// by another hold or enrollment, refused with the time's slot id, so the panel names it.
describe('programmes.reopen over every current weekly time (006:T040)', () => {
  const SUNDAY = '0199d0a0-0000-7000-8000-0000000017a8';
  const both = [
    { slotId: SUNDAY, dayOfWeek: 0 },
    { slotId: SLOT, dayOfWeek: 4 },
  ];

  function refusalOf(call: Promise<unknown>): Promise<unknown> {
    return call.then(
      () => 'answered',
      (error: unknown) => (error as DomainError).details,
    );
  }

  it('locks both times in one call in id order, after the teacher’s slots key and before the programme', async () => {
    const { reopen, calls } = reopenWorld({ times: both });
    await reopen();
    const locks = calls.filter((call) => call.startsWith('lock '));
    expect(locks).toEqual([
      `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
      `lock teacher-slots ${TEACHER}`,
      `lock availability_slots ${[SLOT, SUNDAY].sort().join(',')}`,
      `lock programmes ${ENROLLMENT}`,
      `lock enrollments ${ENROLLMENT}`,
    ]);
  });

  it('refuses slot_taken naming the second time another student now uses, writing nothing, logged with it', async () => {
    const { reopen, writes, lines } = reopenWorld({ times: both, taken: [SUNDAY] });
    expect(await refusalOf(reopen())).toEqual([
      { path: 'cause', code: 'slot_taken' },
      { path: 'slotId', code: SUNDAY },
      // §H 59 group 1 (a): the time's day and start, for the panel to name it.
      { path: 'dayOfWeek', code: '0' },
      { path: 'startTimeLocal', code: '09:00:00' },
    ]);
    expect(writes()).toEqual([]);
    expect(lines).toEqual([
      [
        { adminId: ADMIN, enrollmentId: ENROLLMENT, slotId: SUNDAY, reason: 'slot_taken' },
        'A programme reopen was refused',
      ],
    ]);
  });

  it('refuses slot_inactive naming the second time the teacher deactivated, writing nothing', async () => {
    const { reopen, writes } = reopenWorld({ times: both, inactive: [SUNDAY] });
    expect(await refusalOf(reopen())).toEqual([
      { path: 'cause', code: 'slot_inactive' },
      { path: 'slotId', code: SUNDAY },
      { path: 'dayOfWeek', code: '0' },
      { path: 'startTimeLocal', code: '09:00:00' },
    ]);
    expect(writes()).toEqual([]);
  });

  it('refuses slot_inactive with the slot id alone when the time was removed (no row to read)', async () => {
    const { reopen } = reopenWorld({ slot: 'gone' });
    expect(await refusalOf(reopen())).toEqual([
      { path: 'cause', code: 'slot_inactive' },
      { path: 'slotId', code: SLOT },
    ]);
  });
});

// 006:T048 (R4; SRS DEC-139; FR-799): a stop frees the minutes a stretched time had, so the reopen
// takes them back only when they are free again, at the lesson's length. Thursday 09:00 for 30
// minutes, the lesson an hour.
describe('programmes.reopen of a stretched time (006:T048)', () => {
  const NEXT = '0199d0a0-0000-7000-8000-0000000017a9';
  const thursday = (id: string, startTimeLocal: string) => ({
    id,
    dayOfWeek: 4,
    startTimeLocal,
    durationMinutes: 30,
    timezone: 'Africa/Cairo',
    isActive: true,
    createdAt: PAUSED_AT,
  });
  const week: TeacherWeek = {
    slots: [thursday(SLOT, '09:00:00'), thursday(NEXT, '09:30:00')],
    occupancy: new Map([[NEXT, { kind: 'taken' as const }]]),
    makeupTimes: [],
  };

  it('reads the busy times at the lesson’s length, and reopens while the minutes are free', async () => {
    const { reopen, windows, calls } = reopenWorld({ slotMinutes: 30 });
    await expect(reopen()).resolves.toMatchObject({ answer: { state: 'paused' } });
    expect(windows).toEqual([{ from: FIRST_WEEK.startsAt, to: LAST_WEEK_END }]);
    expect(calls).toContain(`week ${TEACHER} except ${ENROLLMENT}`);
  });

  it('refuses time_taken while another student has the time after it, writing nothing', async () => {
    const { reopen, writes } = reopenWorld({ slotMinutes: 30, week });
    expect(await causeOf(reopen())).toBe('time_taken');
    expect(writes()).toEqual([]);
  });

  it('reads no week for a time as long as its lesson', async () => {
    const { reopen, calls } = reopenWorld({ week });
    await reopen();
    expect(calls.some((call) => call.startsWith('week'))).toBe(false);
  });
});

describe('programmes.reopen (006:T017, FR-725, R-513)', () => {
  it('reopens a stopped programme paused since the reopen’s instant, answering paused', async () => {
    const { reopen, writes } = reopenWorld();
    await expect(reopen()).resolves.toStrictEqual({
      answer: { state: 'paused' },
      replayed: false,
      enrollmentId: ENROLLMENT,
    });
    expect(writes()).toEqual([
      `write enrollment ${ENROLLMENT}`,
      `write programme ${ENROLLMENT} paused ${REOPENED_AT.toISOString()}`,
      `event ${ENROLLMENT} ${REOPENED_AT.toISOString()}`,
    ]);
  });

  it('takes the locks in kernel.md’s order, the slot’s before the programme’s, then reads under them', async () => {
    const { reopen, calls } = reopenWorld();
    await reopen();
    const [first, second] = [STUDENT, TEACHER].sort();
    expect(calls.slice(0, 7)).toEqual([
      'programme',
      `lock users ${first},${second}`,
      `lock teacher-slots ${TEACHER}`,
      `lock availability_slots ${SLOT}`,
      `lock programmes ${ENROLLMENT}`,
      `lock enrollments ${ENROLLMENT}`,
      'programme',
    ]);
  });

  it.each([
    ['the student suspended', { student: { accountStatus: 'suspended' as const } }],
    ['the student banned', { student: { accountStatus: 'banned' as const } }],
    ['the teacher suspended', { teacher: { accountStatus: 'suspended' as const } }],
    ['the teacher’s approval gone', { teacher: { teacherApproved: false } }],
  ])('refuses party_restricted with %s, writing nothing', async (_name, world) => {
    const { reopen, writes } = reopenWorld(world);
    expect(await causeOf(reopen())).toBe('party_restricted');
    expect(writes()).toEqual([]);
  });

  it.each([
    ['a female student with a male teacher', { student: { gender: 'female' as const } }],
    ['a male student with a female teacher', { teacher: { gender: 'female' as const } }],
  ])('refuses gender_mismatch for %s, writing nothing', async (_name, world) => {
    const { reopen, writes } = reopenWorld(world);
    expect(await causeOf(reopen())).toBe('gender_mismatch');
    expect(writes()).toEqual([]);
  });

  it('refuses slot_taken while another hold or enrollment uses the weekly time, writing nothing', async () => {
    const { reopen, writes, calls } = reopenWorld({ taken: true });
    expect(await causeOf(reopen())).toBe('slot_taken');
    expect(writes()).toEqual([]);
    expect(calls).toContain(`occupancy at ${REOPENED_AT.toISOString()}`);
  });

  it('is keyed on the call’s transaction (programmes.reopen, the administrator as actor); a replay writes nothing', async () => {
    const { reopen, keyed, writes } = reopenWorld({ replayed: true });
    await expect(reopen()).resolves.toMatchObject({ replayed: true, enrollmentId: ENROLLMENT });
    expect(keyed).toEqual([
      {
        scope: 'programmes.reopen',
        key: 'programme-reopen-0001',
        actorId: ADMIN,
        input: { enrollmentId: ENROLLMENT, reason: ADMIN_REASON },
      },
    ]);
    expect(writes()).toEqual([]);
  });

  it('logs one line of ids and a reason, never the administrator’s words, and signals both parties', async () => {
    const done = reopenWorld();
    await done.reopen();
    expect(done.lines).toEqual([
      [
        { adminId: ADMIN, enrollmentId: ENROLLMENT, reason: 'reopened' },
        'A programme was reopened',
      ],
    ]);
    expect(done.signals).toEqual([
      [[STUDENT, TEACHER], { type: 'enrollment', enrollmentId: ENROLLMENT }],
    ]);
    const taken = reopenWorld({ taken: true });
    await causeOf(taken.reopen());
    expect(taken.lines).toEqual([
      [
        { adminId: ADMIN, enrollmentId: ENROLLMENT, slotId: SLOT, reason: 'slot_taken' },
        'A programme reopen was refused',
      ],
    ]);
    expect(taken.signals).toEqual([]);
    expect(JSON.stringify([...done.lines, ...taken.lines])).not.toContain(ADMIN_REASON);
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T029 (B-FA; SRS DEC-118; FR-756; the owner's Q-13 (a); the coordinator's Q-s10 (a) of
// 2026-12-01): the decision on a `no_offer` item reads session 1's outcome `waiting` while a «did not
// happen» claim waits, for at most `assessment_not_held_answer_hours` (48), at both its sites: the
// extension's derived deadline and the approval's make-up check. The example: session 1 delivered
// Monday 18:00 Cairo (16:00Z), the claim Tuesday 12:00 Cairo (10:00Z), unanswered; at 47 h 59 min
// (Thursday 11:59) it holds, from 48 h (Thursday 12:00) it no longer does.
const ASSESSMENT_DELIVERED = new Date('2026-11-23T16:00:00Z');
const CLAIMED_AT = new Date('2026-11-24T10:00:00Z');
const CLAIM_HOLDS_AT = new Date('2026-11-26T09:59:00Z');
const CLAIM_LAPSED_AT = new Date('2026-11-26T10:00:00Z');

function noOfferWorld(
  now: Date,
  /** 006:T079: the offer's limit (0: open), what becomes of the fee, and how it was assessed. */
  {
    limitHours = 0,
    feeOnClose = 'returns',
    assessmentKind = 'paid',
  }: {
    limitHours?: number;
    feeOnClose?: 'returns' | 'asked_back' | 'kept' | 'awaits_ruling' | null;
    assessmentKind?: 'paid' | 'none';
  } = {},
) {
  const dues: (Date | null)[] = [];
  const closes: (Date | null)[] = [];
  const ended: string[] = [];
  const item: ProgrammeRequestRow = {
    id: REQUEST,
    enrollmentId: ENROLLMENT,
    teacherUserId: TEACHER,
    kind: 'no_offer',
    status: 'open',
    reason: null,
  };
  const store: ProgrammeDecisionStore = {
    requestById: async () => item,
    lockProgramme: async () => undefined,
    lockEnrollment: async () => undefined,
    programmeFactsOf: async () => ({
      ...factsOf('awaiting_offer'),
      assessmentKind,
      bookedAt: ASSESSMENT_DELIVERED,
    }),
    decideRequest: async () => true,
    assessmentOutcome: (readTx, enrollmentId, answerHours) =>
      assessmentOutcomeHeld(readTx, enrollmentId, answerHours, {
        claimOf: async () => ({
          by: 'student',
          at: CLAIMED_AT,
          reason: 'لم تتم',
          sessionId: REQUEST,
          answer: null,
          answeredAt: null,
        }),
        clock: async () => now,
        outcome: async (_tx, _id, context) =>
          context?.claimWaiting === true
            ? { kind: 'waiting' }
            : { kind: 'delivered', endsAt: ASSESSMENT_DELIVERED },
      }),
    writeOfferDue: async (_tx, _id, offerDueAt, offerClosesAt) => {
      dues.push(offerDueAt);
      closes.push(offerClosesAt);
    },
    feeOnClose: async () => feeOnClose,
    openRefundCase: async (_tx, id) => {
      ended.push(`refund case ${id}`);
    },
    writePayBy: async () => {
      throw new Error('a no_offer decision writes no pay-by');
    },
    sessionsPending: async () => {
      throw new Error('a no_offer decision reads no session');
    },
  };
  const end: ProgrammeEndStore = {
    moveToCancelled: async (_tx, id, reason) => {
      ended.push(`cancelled ${id} ${reason}`);
      return true;
    },
    cancelRemainingSessions: async () => undefined,
    recordCancelled: async () => undefined,
  };
  const hookTx = {
    programme: {
      findMany: async () => [{ enrollmentId: ENROLLMENT }],
      updateMany: async () => ({ count: 1 }),
    },
    programmeRequest: { updateMany: async () => ({ count: 0 }) },
    // 006:T057: the hook reads the programme's discount uses, none here.
    discountUse: { findMany: async () => [] },
  } as unknown as Transaction;
  const decisions = createProgrammeDecisions({
    idempotency: {
      runOn: async (keyed, _request, effect) => ({ outcome: await effect(keyed), replayed: false }),
    },
    settings: settingsOf({
      programme_offer_hours: 24,
      programme_offer_limit_hours: limitHours,
      programme_offer_quiet_days: 7,
      assessment_not_held_answer_hours: 48,
      first_session_lead_hours: 12,
    }),
    deleteProgrammeCard: async () => undefined,
    log: { info: () => undefined },
    clock: async () => now,
    store,
    end,
  });
  const decide = (decision: ProgrammesDecideInput['decision']) =>
    decisions.decide(hookTx, ADMIN, {
      requestId: REQUEST,
      decision,
      reason: 'أرسل المعلم أن الجلسة لم تتم',
      idempotencyKey: 'no-offer-decision-0001',
    });
  return { dues, closes, ended, decide };
}

describe('a claim holds the no_offer decision’s outcome for at most the answer hours (006:T029, Q-s10 (a))', () => {
  it('an extension 47 h 59 min after the claim derives no deadline', async () => {
    const { decide, dues } = noOfferWorld(CLAIM_HOLDS_AT);
    await expect(decide('extend')).resolves.toMatchObject({ answer: { status: 'extended' } });
    expect(dues).toEqual([null]);
  });

  it('an extension from 48 h on derives the deadline 24 h after the decision', async () => {
    const { decide, dues, closes } = noOfferWorld(CLAIM_LAPSED_AT);
    await expect(decide('extend')).resolves.toMatchObject({ answer: { status: 'extended' } });
    expect(dues).toEqual([new Date('2026-11-27T10:00:00Z')]);
    // 006:T079 (SRS DEC-183): and no limit, the offer's time open.
    expect(closes).toEqual([null]);
  });

  it('an extension under a limit of 36 hours closes the offer 36 h after the decision (006:T079)', async () => {
    const { decide, closes } = noOfferWorld(CLAIM_LAPSED_AT, { limitHours: 36 });
    await decide('extend');
    expect(closes).toEqual([new Date('2026-11-27T22:00:00Z')]);
  });

  it('an approval 47 h 59 min after the claim is refused makeup_pending, ending nothing', async () => {
    const { decide, ended } = noOfferWorld(CLAIM_HOLDS_AT);
    expect(await causeOf(decide('approve'))).toBe('makeup_pending');
    expect(ended).toEqual([]);
  });

  it('an approval from 48 h on ends the programme assessment_refused', async () => {
    const { decide, ended } = noOfferWorld(CLAIM_LAPSED_AT);
    await expect(decide('approve')).resolves.toMatchObject({ answer: { status: 'approved' } });
    expect(ended).toEqual([
      `cancelled ${ENROLLMENT} assessment_refused`,
      // 006:T079 (the owner, 2026-12-23): the fee of an assessment no offer followed goes back.
      `refund case ${ENROLLMENT}`,
    ]);
  });

  it.each(['asked_back', 'kept', null] as const)(
    'an approval opens no refund case where the fee is %s (006:T079)',
    async (feeOnClose) => {
      const { decide, ended } = noOfferWorld(CLAIM_LAPSED_AT, { feeOnClose });
      await decide('approve');
      expect(ended).toEqual([`cancelled ${ENROLLMENT} assessment_refused`]);
    },
  );

  // The second review of PR #187, 1: closed as missed, a dispute won afterwards gave nothing back.
  it('an approval while the assessment is under dispute is refused dispute_open, ending nothing', async () => {
    const { decide, ended } = noOfferWorld(CLAIM_LAPSED_AT, { feeOnClose: 'awaits_ruling' });
    expect(await causeOf(decide('approve'))).toBe('dispute_open');
    expect(ended).toEqual([]);
    await expect(decide('extend')).resolves.toMatchObject({ answer: { status: 'extended' } });
  });

  // The review of PR #187, 1: with no session 1 the outcome reads `waiting` for ever.
  it('an approval on a package booked again ends it: it waits for no assessment', async () => {
    const { decide, ended } = noOfferWorld(CLAIM_HOLDS_AT, {
      assessmentKind: 'none',
      feeOnClose: null,
    });
    await expect(decide('approve')).resolves.toMatchObject({ answer: { status: 'approved' } });
    expect(ended).toEqual([`cancelled ${ENROLLMENT} assessment_refused`]);
  });
});

// 006:T028 of specs/006-programme (B-FA; SRS DEC-116, FR-761; lane r's Q-r4, approved 2026-12-01): a
// programme with no assessment (`none`, `bookAgain` or a renewal) has no session 1, so sessions answer
// `waiting`; an administrator's extension of its `no_offer` item derives the deadline from its booking
// and the decision, never nothing.
describe('the extension of a `none` programme’s no_offer item (006:T028, Q-r4)', () => {
  it('derives the deadline 24 h after the decision, from the booking, with no session 1', async () => {
    const now = new Date('2026-12-02T10:00:00Z');
    const dues: (Date | null)[] = [];
    const item: ProgrammeRequestRow = {
      id: REQUEST,
      enrollmentId: ENROLLMENT,
      teacherUserId: TEACHER,
      kind: 'no_offer',
      status: 'open',
      reason: null,
    };
    const store: ProgrammeDecisionStore = {
      requestById: async () => item,
      lockProgramme: async () => undefined,
      lockEnrollment: async () => undefined,
      programmeFactsOf: async () => ({
        ...factsOf('awaiting_offer'),
        assessmentKind: 'none',
        bookedAt: new Date('2026-12-01T08:00:00Z'),
      }),
      decideRequest: async () => true,
      assessmentOutcome: async () => ({ kind: 'waiting' }),
      writeOfferDue: async (_tx, _id, offerDueAt) => {
        dues.push(offerDueAt);
      },
      feeOnClose: async () => null,
      openRefundCase: async () => undefined,
      writePayBy: async () => {
        throw new Error('a no_offer decision writes no pay-by');
      },
      sessionsPending: async () => {
        throw new Error('a no_offer decision reads no session');
      },
    };
    const decisions = createProgrammeDecisions({
      idempotency: {
        runOn: async (keyed, _request, effect) => ({
          outcome: await effect(keyed),
          replayed: false,
        }),
      },
      settings: settingsOf({
        programme_offer_hours: 24,
        programme_offer_limit_hours: 0,
        programme_offer_quiet_days: 7,
        assessment_not_held_answer_hours: 48,
        first_session_lead_hours: 12,
      }),
      deleteProgrammeCard: async () => undefined,
      log: { info: () => undefined },
      clock: async () => now,
      store,
    });
    await expect(
      decisions.decide({} as Transaction, ADMIN, {
        requestId: REQUEST,
        decision: 'extend',
        reason: 'أرسل المعلم أنه سيرسل العرض',
        idempotencyKey: 'no-offer-none-0001',
      }),
    ).resolves.toMatchObject({ answer: { status: 'extended' } });
    expect(dues).toEqual([new Date('2026-12-03T10:00:00Z')]);
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T049 (R4; FR-795, FR-801; the owner's «أ» of 2026-12-15; admin-surface.md
// `programmes.hideNotes`, `programmes.showNotes`; kernel.md, the notes' row): an administrator hides
// the pair's notes from the student, with a reason, and undoes it. Over a recording store: the notes
// row's lock, the text read again under it and compared with the one the administrator saw, each
// refusal `CONFLICT` with its cause, nothing written and one line of ids. The audit is the
// router's; the rows and the races are `tests/db-integrity/assessment-notes-pair.spec.ts`'.
describe('programmes.hideNotes and programmes.showNotes (006:T049)', () => {
  const NOTES_ROW = '0199d0a0-0000-7000-8000-0000000017b1';
  const EDITED_AT = new Date('2026-12-09T10:00:00Z');
  const HIDDEN_AT = new Date('2026-12-15T10:00:00Z');
  const STANDS: PairNotes = {
    id: NOTES_ROW,
    text: 'نص الملاحظات',
    editedAt: EDITED_AT,
    hidden: null,
  };
  const HIDDEN: PairNotes = { ...STANDS, hidden: { at: EDITED_AT, reason: 'سبب سابق' } };
  const INPUT: ProgrammesHideNotesInput = {
    enrollmentId: ENROLLMENT,
    textRead: STANDS.text,
    reason: 'ألفاظ مسيئة',
    idempotencyKey: 'notes-hide-key-000001',
  };

  function notesWorld({
    stands = STANDS,
    underLock,
    unknown = false,
    replayed = false,
  }: {
    readonly stands?: PairNotes | null;
    /** The notes as read again under the row's lock, when an edit committed before it. */
    readonly underLock?: PairNotes;
    readonly unknown?: boolean;
    readonly replayed?: boolean;
  } = {}) {
    const calls: string[] = [];
    const keyed: unknown[] = [];
    const lines: unknown[] = [];
    const signals: unknown[] = [];
    let locked = false;
    const tx = {} as Transaction;
    const live: Pick<LivePublisher, 'afterCommit'> = {
      afterCommit: (userIds, event) => void signals.push([userIds, event]),
    };
    bindToTransaction(tx, live as LivePublisher);
    const notesStore: ProgrammeNotesHideStore = {
      enrollmentOf: async () =>
        unknown
          ? null
          : ({
              id: ENROLLMENT,
              studentUserId: STUDENT,
              teacherUserId: TEACHER,
              track: 'recitation',
            } as OfferEnrollment),
      pairNotesOf: async (_tx, { track }) => {
        calls.push(`notes ${track}`);
        return locked && underLock !== undefined ? underLock : stands;
      },
      lockNotes: async (_tx, id) => {
        calls.push(`lock assessment_notes ${id}`);
        locked = true;
      },
      hidePairNotes: async (_tx, id, hide) => {
        calls.push(`hide ${id}`);
        expect(hide).toEqual({ at: HIDDEN_AT, adminId: ADMIN, reason: INPUT.reason });
      },
      showPairNotes: async (_tx, id) => {
        calls.push(`show ${id}`);
      },
    };
    const decisions = createProgrammeDecisions({
      idempotency: {
        runOn: async (on, request, effect) => {
          keyed.push(request);
          return { outcome: await effect(on), replayed };
        },
      },
      settings: settingsOf({}),
      deleteProgrammeCard: async () => undefined,
      log: { info: (fields, message) => void lines.push([fields, message]) },
      clock: async () => HIDDEN_AT,
      notesStore,
    });
    return {
      calls,
      keyed,
      lines,
      signals,
      hide: () => decisions.hideNotes(tx, ADMIN, INPUT),
      show: () => decisions.showNotes(tx, ADMIN, INPUT),
    };
  }

  it('hides the text the administrator saw, under the row’s lock, with the instant and the reason', async () => {
    const { hide, calls, keyed, lines, signals } = notesWorld();
    await expect(hide()).resolves.toEqual({
      answer: { hidden: true },
      replayed: false,
      enrollmentId: ENROLLMENT,
    });
    expect(calls).toEqual([
      'notes recitation',
      `lock assessment_notes ${NOTES_ROW}`,
      'notes recitation',
      `hide ${NOTES_ROW}`,
    ]);
    const { idempotencyKey, ...input } = INPUT;
    expect(keyed).toEqual([
      { scope: 'programmes.hideNotes', key: idempotencyKey, actorId: ADMIN, input },
    ]);
    expect(signals).toEqual([
      [[STUDENT, TEACHER], { type: 'enrollment', enrollmentId: ENROLLMENT }],
    ]);
    expect(lines).toEqual([
      [
        { adminId: ADMIN, enrollmentId: ENROLLMENT, reason: 'notes_hidden' },
        'The assessment notes were hidden from the student',
      ],
    ]);
  });

  it('shows a hidden text again, under the row’s lock', async () => {
    const { show, calls, keyed, lines } = notesWorld({ stands: HIDDEN });
    await expect(show()).resolves.toMatchObject({ answer: { hidden: false } });
    expect(calls.at(-1)).toBe(`show ${NOTES_ROW}`);
    expect(calls).toContain(`lock assessment_notes ${NOTES_ROW}`);
    expect(keyed).toEqual([expect.objectContaining({ scope: 'programmes.showNotes' })]);
    expect(lines).toEqual([
      [
        { adminId: ADMIN, enrollmentId: ENROLLMENT, reason: 'notes_shown' },
        'The assessment notes were shown to the student again',
      ],
    ]);
  });

  it.each([
    ['hide', 'notes_changed', { underLock: { ...STANDS, text: 'نص آخر', editedAt: HIDDEN_AT } }],
    [
      'show',
      'notes_changed',
      { underLock: { ...STANDS, text: 'نص آخر', editedAt: HIDDEN_AT }, stands: HIDDEN },
    ],
    ['hide', 'already_hidden', { stands: HIDDEN }],
    ['show', 'not_hidden', {}],
  ] as const)(
    'refuses a %s %s: nothing written or signalled, one line of ids',
    async (which, cause, change) => {
      const world = notesWorld(change);
      expect(await causeOf(world[which]())).toBe(cause);
      expect(world.calls.some((call) => /^(hide|show) /.test(call))).toBe(false);
      expect(world.signals).toEqual([]);
      expect(world.lines).toEqual([
        [
          { adminId: ADMIN, enrollmentId: ENROLLMENT, reason: cause },
          which === 'hide'
            ? 'A hide of the assessment notes was refused'
            : 'An undo of the assessment notes’ hide was refused',
        ],
      ]);
    },
  );

  it('answers NOT_FOUND for no programme, and for a pair with no notes', async () => {
    for (const change of [{ unknown: true }, { stands: null }]) {
      for (const which of ['hide', 'show'] as const) {
        const world = notesWorld(change);
        await expect(world[which]()).rejects.toMatchObject({ code: 'NOT_FOUND' });
        expect(world.calls.some((call) => /^(hide|show|lock) /.test(call))).toBe(false);
      }
    }
  });

  it('says a replay is one', async () => {
    await expect(notesWorld({ replayed: true }).hide()).resolves.toMatchObject({ replayed: true });
  });
});
