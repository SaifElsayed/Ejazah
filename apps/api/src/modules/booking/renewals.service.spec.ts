// 006:T028 of specs/006-programme, PR #165 r1 (Saif's Major 1, Minor 1 and Follow-up 1; the owner's
// «موافق» on the one-minute gap and «س٢ أ» on Follow-up 1, 2026-12-02; kernel.md's renewal-at-the-end
// row): `renewals.openAtEnd`, the `advance-programmes` sweep's step, over a store and the payee stood
// in. Red first against a stub that writes nothing, logs nothing and answers `not_completed`.
//   - the locks in `programme.setRenewal`'s order, through the one shared function: `users` (the
//     teacher and the student, id order), the weekly slot, its live holds, the programme, the
//     enrollment; every decision read after them;
//   - opened: the renewal's INSERTs (its count, length and price now, `pay_by_at` = the opening + 5
//     days, the switch copied) and one `renewal_opened` line;
//   - each refusal on its own, nothing written and no line (the sweep logs it, once per row and reason
//     where a later minute can clear it, the review session's decision 3 (b)): `not_completed`,
//     `switch_off` (the switch read again under the locks), `already_renewed`, Follow-up 1's
//     `package_inactive`, `payee_unverified` and `party_suspended` (either party), `time_taken`;
//   - Minor 1 (Saif's example): Sunday 18:00 Cairo, opened Thu 3 Dec 2026 10:00 Cairo, the lead 12 h:
//     the quote is Sun 6 Dec, not Sun 13 Dec (the old rule from `pay_by_at`); a payment on Fri 4 Dec
//     12:00 then starts on Sun 6 Dec too (the confirm step's rule, `programmeMonthStartOf` with no
//     session before), so the enrollment-status read shows no `firstSessionMoved`.
import { piasters } from '@ijazah/money';
import { addDays, type DayOfWeek, firstOccurrenceAfter } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { EnrollmentTime } from './enrollment-slots.repository.js';
import type { NewRenewal, RenewalSource } from './renewals.repository.js';
import { createRenewals, type RenewalStore } from './renewals.service.js';
import type { AcceptedNextRow, TimeRequestClose } from './time-requests.repository.js';

const tx = {} as Transaction;
const TEACHER = '0199d0a0-0000-7000-8000-00000000b001';
const STUDENT = '0199d0a0-0000-7000-8000-00000000a001';
const ENDED = '0199d0a0-0000-7000-8000-00000000e001';
const RENEWAL = '0199d0a0-0000-7000-8000-00000000e002';
const PACKAGE = '0199d0a0-0000-7000-8000-00000000f001';
const SLOT = '0199d0a0-0000-7000-8000-00000000c001';
const HOLD = '0199d0a0-0000-7000-8000-00000000d001';
/** Thu 3 Dec 2026 10:00 Cairo (UTC+2), the database's clock at the step. */
const NOW = new Date('2026-12-03T08:00:00Z');
/** The package ended a minute before. */
const ENDED_AT = new Date('2026-12-03T07:59:00Z');
/** A millisecond after `NOW`, and after the 7 late-open days of `ENDED_AT` (003:T046's boundary). */
const JUST_AFTER_NOW = new Date('2026-12-03T08:00:00.001Z');
const JUST_PAST_THE_DAYS = new Date('2026-12-10T07:59:00.001Z');
const CAIRO = 'Africa/Cairo';

const SOURCE: RenewalSource = {
  enrollmentId: ENDED,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
  packageId: PACKAGE,
  slotId: SLOT,
  subjectId: '0199d0a0-0000-7000-8000-00000000f002',
  timezone: CAIRO,
  snapshotSessionCount: 5,
  durationMinutes: 45,
  assessmentKind: 'paid',
  // 006:T046 (rule d): the notes in place of the three.
  assessmentNotes: 'يحفظ جزء عم',
  track: 'recitation',
  status: 'completed',
  renewalEnabled: true,
};

/** Sunday 18:00 Cairo, an hour long. */
const SLOT_ROW = {
  id: SLOT,
  dayOfWeek: 0,
  startTimeLocal: '18:00:00',
  durationMinutes: 60,
  timezone: CAIRO,
  isActive: true,
  createdAt: new Date('2026-09-01T00:00:00Z'),
};

/** 006:T042: the teacher's other regular times, Cairo, an hour long. */
const TUE = '0199d0a0-0000-7000-8000-00000000c002';
const SAT = '0199d0a0-0000-7000-8000-00000000c003';
const MON = '0199d0a0-0000-7000-8000-00000000c004';
const THU = '0199d0a0-0000-7000-8000-00000000c005';
const FRI = '0199d0a0-0000-7000-8000-00000000c006';
const REQUEST = '0199d0a0-0000-7000-8000-00000000d101';
const SLOT_ROWS = new Map<string, typeof SLOT_ROW>(
  (
    [
      [SLOT, 0],
      [MON, 1],
      [TUE, 2],
      [THU, 4],
      [FRI, 5],
      [SAT, 6],
    ] as const
  ).map(([id, dayOfWeek]) => [id, { ...SLOT_ROW, id, dayOfWeek }]),
);

const SETTINGS: Record<string, unknown> = {
  renewal_pay_days: 5,
  renewal_late_open_days: 7,
  first_session_lead_hours: 12,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 70,
};

interface World {
  /** The ended enrollment as read again under the locks; the first read is `SOURCE`. */
  readonly underLocks?: Partial<RenewalSource> | null;
  readonly renewedSince?: boolean;
  readonly packageActive?: boolean;
  /** 003:T145: the package deleted since (catalog's read finds none). */
  readonly packageGone?: boolean;
  /** 003:T144: one gender corrected since. */
  readonly gendersDiffer?: boolean;
  readonly payeeUnverified?: boolean;
  readonly student?: 'active' | 'suspended';
  readonly teacher?: 'active' | 'banned';
  readonly timeTaken?: boolean;
  /**
   * 006:T042: the ended enrollment's current weekly times (none: its `slot_id` alone); `true` third
   * when the student marked it leaving (`leaves_at`, §H 59 (1)).
   */
  readonly current?: readonly (readonly [string, number, boolean?])[];
  readonly accepted?: readonly AcceptedNextRow[];
  readonly cap?: number;
  readonly openRequests?: readonly string[];
  /** 006:T042: the weekly times another enrollment or hold takes. */
  readonly takenSlots?: readonly string[];
  readonly inactive?: boolean;
  /** 006:T047: the month's end and the database's clock at the step. */
  readonly endedAt?: Date | null;
  readonly now?: Date;
  /** 005:T054: no writer of pushes bound. */
  readonly unbound?: boolean;
}

function worldOf({
  underLocks = {},
  renewedSince = false,
  packageActive = true,
  packageGone = false,
  gendersDiffer = false,
  payeeUnverified = false,
  student = 'active',
  teacher = 'active',
  timeTaken = false,
  current = [],
  accepted = [],
  cap = 7,
  openRequests = [],
  takenSlots = [],
  inactive = false,
  endedAt = ENDED_AT,
  now = NOW,
  unbound = false,
}: World = {}) {
  const calls: string[] = [];
  const closed: [string, TimeRequestClose][] = [];
  const settings: SettingsReader = {
    read: async (key, schema) =>
      schema.parse(key === 'weekly_times_cap_recitation' ? cap : SETTINGS[key]),
  };
  const inserted: NewRenewal[] = [];
  const lines: Record<string, unknown>[] = [];
  const told: unknown[] = [];
  const locked = () => calls.includes('lock:enrollments:' + ENDED);
  const read = (what: string) => calls.push(locked() ? what : `${what} BEFORE THE LOCKS`);
  const store: RenewalStore = {
    writeOfferTotal: async () => Promise.reject(new Error('no quote is priced again in this spec')),
    sourceOf: async () => {
      calls.push(locked() ? 'source' : 'source (no lock)');
      if (!locked()) return SOURCE;
      return underLocks === null ? null : { ...SOURCE, ...underLocks };
    },
    lockRows: async (_tx, table, ids) => {
      calls.push(`lock:${table}:${ids.join(',')}`);
    },
    activeHoldIdsOnSlot: async (_tx, slotId) => (slotId === SLOT ? [HOLD] : []),
    // 006:T042 (rule d): the slots and the open requests the opening locks.
    slotIdsOf: async () => {
      return [
        SLOT,
        ...current.map(([slotId]) => slotId),
        ...accepted.map(({ proposedSlotId }) => proposedSlotId),
      ];
    },
    openRequestIdsOf: async () => openRequests,
    currentTimes: async () => {
      read('currentTimes');
      return current.map(([slotId, position, leaving], index): EnrollmentTime => ({
        id: `row-${index}`,
        enrollmentId: ENDED,
        slotId,
        dayOfWeek: SLOT_ROWS.get(slotId)?.dayOfWeek ?? 0,
        position,
        replacedAt: null,
        heldUntilAt: null,
        leavesAt: leaving === true ? new Date('2026-11-30T17:00:00Z') : null,
      }));
    },
    acceptedNextChanges: async () => {
      read('acceptedNextChanges');
      return accepted;
    },
    closeRequest: async (_tx, requestId, close) => {
      closed.push([requestId, close]);
      return true;
    },
    clock: async () => now,
    monthEndOf: async () => {
      read('monthEnd');
      return endedAt;
    },
    renewedAfter: async () => {
      read('renewedAfter');
      return renewedSince;
    },
    // T047's follow-up (8): the reads without them are `recitation-renewal.spec.ts`'s.
    pairMonthsTo: async (_tx, { enrollmentId }) => [enrollmentId],
    slotTakenExcept: async (_tx, slotId) => {
      read('slotTaken');
      return timeTaken || takenSlots.includes(slotId);
    },
    // 006:T047 (PR #175 r1 A1): an empty week; what stands in one is `recitation-renewal.spec.ts`'s.
    teacherWeekOf: async () => {
      read('teacherWeek');
      return { slots: [], occupancy: new Map(), makeupTimes: [] };
    },
    packageOf: async () => {
      read('package');
      if (packageGone) return null;
      return {
        id: PACKAGE,
        subject: { id: SOURCE.subjectId, nameAr: 'تسميع', nameEn: 'Recitation' },
        isActive: packageActive,
        track: 'recitation',
        isProgramme: true,
        prices: {
          m30_piasters: piasters(20_000),
          m45_piasters: piasters(25_000),
          m60_piasters: piasters(30_000),
        },
      };
    },
    slotOf: async (_tx, slotId) => {
      const row = SLOT_ROWS.get(slotId);
      return row === undefined ? null : { ...row, isActive: !inactive };
    },
    standingOf: async (_tx, userId) => {
      read(`standing ${userId === STUDENT ? 'student' : 'teacher'}`);
      return {
        accountStatus: userId === STUDENT ? student : teacher,
        teacher: null,
      };
    },
    gendersDiffer: async (_tx, { studentUserId, teacherUserId }) => {
      expect([studentUserId, teacherUserId]).toEqual([STUDENT, TEACHER]);
      read('genders');
      return gendersDiffer;
    },
    insertRenewal: async (_tx, renewal) => {
      inserted.push(renewal);
      return RENEWAL;
    },
  };
  const renewals = createRenewals({
    settings,
    log: { info: (fields) => lines.push(fields) },
    payee: {
      unverifiedInLiveMode: async () => {
        read('payee');
        return payeeUnverified;
      },
    },
    store,
    // 005:T054 (rule d): the notifications' writer; the renewal's row is written before its push.
    ...(unbound
      ? {}
      : {
          notices: {
            record: async (on, notice) => {
              expect(on).toBe(tx);
              expect(inserted).toHaveLength(1);
              told.push(notice);
            },
          },
        }),
  });
  return {
    calls,
    inserted,
    lines,
    told,
    closed,
    openAtEnd: () => renewals.openAtEnd(tx, ENDED),
    openLate: (source: RenewalSource) => renewals.openLate(tx, source, now),
    lateOpenOf: (source: RenewalSource) => renewals.lateOpenOf(tx, source, now),
  };
}

describe('renewals.openAtEnd, the sweep’s step (PR #165 r1 Major 1; kernel.md’s row)', () => {
  it('takes setRenewal’s locks in order, then reads every decision under them', async () => {
    const world = worldOf();
    await world.openAtEnd();
    const firstLock = world.calls.findIndex((call) => call.startsWith('lock:'));
    expect(world.calls.slice(firstLock, firstLock + 5)).toEqual([
      `lock:users:${[TEACHER, STUDENT].sort().join(',')}`,
      `lock:availability_slots:${SLOT}`,
      `lock:slot_holds:${HOLD}`,
      `lock:programmes:${ENDED}`,
      `lock:enrollments:${ENDED}`,
    ]);
    expect(world.calls.filter((call) => call.includes('BEFORE THE LOCKS'))).toEqual([]);
    expect(world.calls).toEqual(
      expect.arrayContaining([
        'source',
        'monthEnd',
        'renewedAfter',
        'package',
        'payee',
        'standing student',
        'standing teacher',
        'slotTaken',
      ]),
    );
  });

  it('opens the renewal: its count (4) at the 45 minutes’ price now (4 × 250 EGP), 5 days to pay from the opening, the switch copied, one line', async () => {
    const world = worldOf();
    await expect(world.openAtEnd()).resolves.toBe('renewal_opened');
    expect(world.inserted).toHaveLength(1);
    const [renewal] = world.inserted;
    expect(renewal).toMatchObject({
      sessionCount: 4,
      total_piasters: piasters(100_000),
      openedAt: NOW,
      payByAt: new Date(addDays(NOW, 5)),
      renewalEnabled: true,
    });
    expect(world.lines).toEqual([
      {
        endedEnrollmentId: ENDED,
        enrollmentId: RENEWAL,
        packageId: PACKAGE,
        reason: 'renewal_opened',
      },
    ]);
  });

  it.each([
    // 006:T047 (rule d): the month's end in place of the completion (`not_completed`).
    [
      'month_not_ended: closed under the locks',
      { underLocks: { status: 'cancelled' } },
      'month_not_ended',
    ],
    ['month_not_ended: gone under the locks', { underLocks: null }, 'month_not_ended'],
    [
      'switch_off: the switch read again under the locks',
      { underLocks: { renewalEnabled: false } },
      'switch_off',
    ],
    [
      'already_renewed: an enrollment of the pair on the package since the end',
      { renewedSince: true },
      'already_renewed',
    ],
    ['package_inactive: deleted (003:T145)', { packageGone: true }, 'package_inactive'],
    ['payee_unverified (Follow-up 1)', { payeeUnverified: true }, 'payee_unverified'],
    ['party_suspended: the student (Follow-up 1)', { student: 'suspended' }, 'party_suspended'],
    ['party_suspended: the teacher (Follow-up 1)', { teacher: 'banned' }, 'party_suspended'],
    ['gender_mismatch (003:T144)', { gendersDiffer: true }, 'gender_mismatch'],
    [
      'time_taken: another enrollment of the weekly time (the one-minute gap)',
      { timeTaken: true },
      'time_taken',
    ],
  ] as const)('%s: nothing written, no line of its own', async (_name, world, reason) => {
    const { inserted, lines, told, openAtEnd } = worldOf(world as World);
    await expect(openAtEnd()).resolves.toBe(reason);
    expect(inserted).toEqual([]);
    expect(lines).toEqual([]);
    // 005:T054: a renewal not opened tells nobody.
    expect(told).toEqual([]);
  });

  it('003:T145: a hidden package renews, at the end and at the late turn-on', async () => {
    const hidden = worldOf({ packageActive: false });
    await expect(hidden.openAtEnd()).resolves.toBe('renewal_opened');
    expect(hidden.inserted).toHaveLength(1);
    const late = await worldOf({ packageActive: false }).lateOpenOf({
      ...SOURCE,
      renewalEnabled: false,
    });
    expect(late?.state).toBe('can_open');
  });
});

// 005:T054 (SRS DEC-201): the student is told of a renewal open for payment, whichever path opened it.
describe('005:T054 renewal_opened', () => {
  const TOLD = [{ userId: STUDENT, type: 'renewal_opened', payload: { enrollmentId: RENEWAL } }];

  it('at the month’s end: the student, once, naming the new enrollment', async () => {
    const world = worldOf();
    await world.openAtEnd();
    expect(world.told).toEqual(TOLD);
  });

  it('at the teacher’s late turn-on: the same', async () => {
    const world = worldOf();
    await world.openLate({ ...SOURCE, renewalEnabled: false });
    expect(world.told).toEqual(TOLD);
  });

  it('with no writer bound the renewal opens all the same', async () => {
    const world = worldOf({ unbound: true });
    await expect(world.openAtEnd()).resolves.toBe('renewal_opened');
    expect(world.told).toEqual([]);
  });
});

describe('the renewal’s quoted first session (PR #165 r1 Minor 1; T035’s rule)', () => {
  it('quotes the first weekly time at least the lead after the opening: Sun 6 Dec, not Sun 13 Dec', async () => {
    const world = worldOf();
    await world.openAtEnd();
    expect(world.inserted[0]?.quotedFirstSessionLocalDate).toBe('2026-12-06');
  });

  it('a payment on Fri 4 Dec 12:00 Cairo starts on the quoted date: no firstSessionMoved', async () => {
    const world = worldOf();
    await world.openAtEnd();
    // The confirm step's start (`programmeMonthStartOf` with no session before: the payment and the
    // lead), resolved by the same `packages/time` rule.
    const paid = new Date('2026-12-04T10:00:00Z');
    const slot = { ...SLOT_ROW, dayOfWeek: SLOT_ROW.dayOfWeek as DayOfWeek };
    expect(firstOccurrenceAfter(slot, paid, 12).requestedLocalDate).toBe(
      world.inserted[0]?.quotedFirstSessionLocalDate,
    );
  });
});

// PR #165 r1, the owner's «موافق ب» (2026-12-02): the late turn-on reads Follow-up 1's checks through
// the same function as the step, and answers each as a state the teacher sees before a press.
describe('renewals.lateOpenOf: Follow-up 1’s states (the owner’s «موافق ب»)', () => {
  /** Ended a minute ago with its switch off: a late turn-on's candidate. */
  const ENDED_OFF: RenewalSource = { ...SOURCE, renewalEnabled: false };

  it.each([
    ['package_inactive', { packageGone: true }],
    ['payee_unverified', { payeeUnverified: true }],
    ['renewal_unavailable', { student: 'suspended' }],
    ['renewal_unavailable', { teacher: 'banned' }],
    ['renewal_unavailable', { gendersDiffer: true }],
  ] as const)('answers %s, the weekly time never read', async (state, world) => {
    const { calls, lateOpenOf } = worldOf(world as World);
    expect(await lateOpenOf(ENDED_OFF)).toMatchObject({ state, endedAt: ENDED_AT });
    expect(calls.some((call) => call.startsWith('slotTaken'))).toBe(false);
  });

  it('answers can_open with the checks passed and the time free, and time_taken with it taken', async () => {
    expect((await worldOf().lateOpenOf(ENDED_OFF))?.state).toBe('can_open');
    expect((await worldOf({ timeTaken: true }).lateOpenOf(ENDED_OFF))?.state).toBe('time_taken');
  });

  it('the same checks as the step: each read once, the package, the payee, both parties, then their genders', async () => {
    const { calls, lateOpenOf } = worldOf();
    await lateOpenOf(ENDED_OFF);
    const checks = calls
      .map((call) => call.replace(' BEFORE THE LOCKS', ''))
      .filter((call) =>
        ['package', 'payee', 'standing student', 'standing teacher', 'genders'].includes(call),
      );
    expect(checks).toEqual(['package', 'payee', 'standing student', 'standing teacher', 'genders']);
  });
});

// 006:T042 of specs/006-programme (B-MW lane e2; SRS DEC-124; FR-779 to FR-781; owner-decisions
// §C2 15 to 17, §C 25): the renewal opens with the next month's times: the ended enrollment's
// current times with its accepted next-month requests applied, cut at the recitation cap in week order
// from Saturday (logged, and one `times_cut_at_renewal` event per cut time), its count exactly four
// a time (§H 54); every time checked free; the open requests closed as refused (logged). A time the
// student marked leaving (`leaves_at`, §H 59 (1)) is not carried, so his kept choice wins the cut.
describe('006:T042 the renewal opens with the next month’s times', () => {
  /** Snapshot 9 with the paid assessment: the ended N is 8, at 250 EGP the 45 minutes. */
  const EIGHT = { underLocks: { snapshotSessionCount: 9 } } as const;

  it('an accepted add: Sunday, Tuesday and Monday, 8 → 12 sessions at 250 EGP, every slot locked in one call', async () => {
    const world = worldOf({
      ...EIGHT,
      current: [
        [SLOT, 1],
        [TUE, 2],
      ],
      accepted: [
        { requestId: REQUEST, kind: 'next_add', replacedSlotId: null, proposedSlotId: MON },
      ],
    });
    await expect(world.openAtEnd()).resolves.toBe('renewal_opened');
    expect(world.inserted[0]).toMatchObject({
      slotId: SLOT,
      times: [
        { slotId: SLOT, dayOfWeek: 0, position: 1 },
        { slotId: TUE, dayOfWeek: 2, position: 2 },
        { slotId: MON, dayOfWeek: 1, position: 3 },
      ],
      sessionCount: 12,
      total_piasters: piasters(300_000),
    });
    expect(world.calls).toContain(`lock:availability_slots:${[SLOT, TUE, MON].sort().join(',')}`);
  });

  it('an accepted swap: Tuesday becomes Thursday at its position, the count unchanged', async () => {
    const world = worldOf({
      ...EIGHT,
      current: [
        [SLOT, 1],
        [TUE, 2],
      ],
      accepted: [
        { requestId: REQUEST, kind: 'next_swap', replacedSlotId: TUE, proposedSlotId: THU },
      ],
    });
    await world.openAtEnd();
    expect(world.inserted[0]).toMatchObject({
      times: [
        { slotId: SLOT, position: 1 },
        { slotId: THU, position: 2 },
      ],
      sessionCount: 8,
    });
  });

  it('a cap lowered to 2: Saturday and Sunday kept in week order from Saturday, Tuesday cut and logged, 4 a time', async () => {
    const world = worldOf({
      ...EIGHT,
      cap: 2,
      current: [
        [SLOT, 1],
        [TUE, 2],
        [SAT, 3],
      ],
    });
    await expect(world.openAtEnd()).resolves.toBe('renewal_opened');
    expect(world.inserted[0]).toMatchObject({
      times: [
        { slotId: SLOT, position: 1 },
        { slotId: SAT, position: 2 },
      ],
      sessionCount: 8,
      // §H 59 (3) (red first): the cut written as events on the ended enrollment.
      cutSlotIds: [TUE],
    });
    expect(world.lines).toContainEqual({
      endedEnrollmentId: ENDED,
      enrollmentId: RENEWAL,
      cutSlotIds: [TUE],
      cap: 2,
      reason: 'times_cut_at_renewal',
    });
  });

  it('§H 59 (1): a time the student marked leaving is not carried; nothing cut, 4 a time', async () => {
    const world = worldOf({
      current: [
        [SLOT, 1],
        [TUE, 2, true],
        [SAT, 3],
      ],
    });
    await expect(world.openAtEnd()).resolves.toBe('renewal_opened');
    expect(world.inserted[0]).toMatchObject({
      times: [
        { slotId: SLOT, position: 1 },
        { slotId: SAT, position: 2 },
      ],
      sessionCount: 8,
      cutSlotIds: [],
    });
    expect(world.lines.some((line) => line.reason === 'times_cut_at_renewal')).toBe(false);
  });

  it('§H 59 (1): under a lowered cap the student’s kept choice wins the default cut', async () => {
    const world = worldOf({
      cap: 2,
      current: [
        [SLOT, 1],
        [TUE, 2],
        [SAT, 3, true],
      ],
    });
    await expect(world.openAtEnd()).resolves.toBe('renewal_opened');
    expect(world.inserted[0]).toMatchObject({
      times: [
        { slotId: SLOT, position: 1 },
        { slotId: TUE, position: 2 },
      ],
      cutSlotIds: [],
    });
  });

  it('the first weekly time moves to the first kept one when its own is cut', async () => {
    const world = worldOf({
      cap: 1,
      current: [
        [SLOT, 1],
        [SAT, 2],
      ],
    });
    await world.openAtEnd();
    expect(world.inserted[0]).toMatchObject({ slotId: SAT, times: [{ slotId: SAT, position: 1 }] });
  });

  it('quotes the earliest first session of the kept times: Friday 4 December', async () => {
    const world = worldOf({
      accepted: [
        { requestId: REQUEST, kind: 'next_add', replacedSlotId: null, proposedSlotId: FRI },
      ],
    });
    await world.openAtEnd();
    expect(world.inserted[0]?.quotedFirstSessionLocalDate).toBe('2026-12-04');
  });

  it('time_taken when another enrollment or hold took an added time: nothing written', async () => {
    const world = worldOf({
      accepted: [
        { requestId: REQUEST, kind: 'next_add', replacedSlotId: null, proposedSlotId: MON },
      ],
      openRequests: [REQUEST],
      takenSlots: [MON],
    });
    await expect(world.openAtEnd()).resolves.toBe('time_taken');
    expect(world.inserted).toEqual([]);
    expect(world.closed).toEqual([]);
  });

  it('closes the ended enrollment’s open requests as refused at the opening, locked after the enrollment, one line each', async () => {
    const world = worldOf({ openRequests: [REQUEST] });
    await expect(world.openAtEnd()).resolves.toBe('renewal_opened');
    // 006:T042 (§H 59 (2); red first): closed at the opening, its cause recorded.
    expect(world.closed).toEqual([
      [REQUEST, { state: 'refused', cause: 'closed_at_renewal', at: NOW }],
    ]);
    const locks = world.calls.filter((call) => call.startsWith('lock:'));
    expect(locks.at(-1)).toBe(`lock:enrollment_time_requests:${REQUEST}`);
    expect(world.lines).toContainEqual({
      endedEnrollmentId: ENDED,
      enrollmentId: RENEWAL,
      requestId: REQUEST,
      reason: 'closed_at_renewal',
    });
  });

  it('§C 25: opens on a weekly time the teacher deactivated during the month', async () => {
    const world = worldOf({ inactive: true });
    await expect(world.openAtEnd()).resolves.toBe('renewal_opened');
    expect(world.inserted[0]).toMatchObject({
      slotId: SLOT,
      times: [{ slotId: SLOT, position: 1 }],
    });
  });

  it('the late turn-on reads every kept time: time_taken on an added one', async () => {
    const world = worldOf({
      accepted: [
        { requestId: REQUEST, kind: 'next_add', replacedSlotId: null, proposedSlotId: MON },
      ],
      takenSlots: [MON],
    });
    expect((await world.lateOpenOf({ ...SOURCE, renewalEnabled: false }))?.state).toBe(
      'time_taken',
    );
  });
});

// 006:T047 (R4 lane B; SRS DEC-133; FR-754 as amended, FR-802): the renewal opens at the month's end,
// its last regular session's scheduled end, whatever make-ups the enrollment still waits for, and no
// later than the late-open days after it.
describe('006:T047 the renewal opens at the last regular session’s end', () => {
  const CONFIRMED = { status: 'confirmed' } as const;

  it('opens with the enrollment still confirmed, a make-up of the month still to come', async () => {
    const world = worldOf({ underLocks: CONFIRMED });
    await expect(world.openAtEnd()).resolves.toBe('renewal_opened');
    expect(world.inserted).toHaveLength(1);
  });

  it('opens at that instant itself, and not a millisecond before', async () => {
    const before = worldOf({ underLocks: CONFIRMED, endedAt: JUST_AFTER_NOW });
    await expect(before.openAtEnd()).resolves.toBe('month_not_ended');
    expect(before.inserted).toEqual([]);
    await expect(worldOf({ underLocks: CONFIRMED, endedAt: NOW }).openAtEnd()).resolves.toBe(
      'renewal_opened',
    );
  });

  it('a programme with no regular session ended no month', async () => {
    await expect(worldOf({ endedAt: null }).openAtEnd()).resolves.toBe('month_not_ended');
  });

  it('counts the 7 late-open days from that end: the last instant opens, a millisecond later does not', async () => {
    const last = new Date(addDays(ENDED_AT, 7));
    for (const status of ['confirmed', 'completed'] as const) {
      await expect(worldOf({ underLocks: { status }, now: last }).openAtEnd()).resolves.toBe(
        'renewal_opened',
      );
      const late = worldOf({ underLocks: { status }, now: JUST_PAST_THE_DAYS });
      await expect(late.openAtEnd()).resolves.toBe('late_open_passed');
      expect(late.inserted).toEqual([]);
    }
  });

  it('a month whose weekly time was given back opens none, the late turn-on alike', async () => {
    const world = worldOf({ underLocks: { ...CONFIRMED, slotReleasedAt: NOW } });
    await expect(world.openAtEnd()).resolves.toBe('late_open_passed');
    expect(world.inserted).toEqual([]);
    const off: RenewalSource = { ...SOURCE, renewalEnabled: false, slotReleasedAt: NOW };
    expect((await worldOf().lateOpenOf(off))?.state).toBe('late_open_passed');
  });

  it('turned on late, on day 6 or 7: the student has the full 5 days from that opening', async () => {
    for (const days of [6, 7]) {
      const now = new Date(addDays(ENDED_AT, days));
      const world = worldOf({ now });
      await world.openLate({ ...SOURCE, ...CONFIRMED, renewalEnabled: false });
      expect(world.inserted[0]).toMatchObject({
        openedAt: now,
        payByAt: new Date(addDays(now, 5)),
      });
    }
  });

  it('the ijazah track has no renewal at its end', async () => {
    const world = worldOf({ underLocks: { track: 'ijazah_track' } });
    await expect(world.openAtEnd()).resolves.toBe('month_not_ended');
    expect(world.inserted).toEqual([]);
  });

  it('the late turn-on reads it alike: none before the month’s end, can_open after it while confirmed', async () => {
    const off: RenewalSource = { ...SOURCE, ...CONFIRMED, renewalEnabled: false };
    expect((await worldOf().lateOpenOf(off))?.state).toBe('can_open');
    expect(await worldOf({ endedAt: JUST_AFTER_NOW }).lateOpenOf(off)).toBeNull();
    expect((await worldOf({ now: JUST_PAST_THE_DAYS }).lateOpenOf(off))?.state).toBe(
      'late_open_passed',
    );
  });
});
