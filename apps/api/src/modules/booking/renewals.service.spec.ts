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
import type { NewRenewal, RenewalSource } from './renewals.repository.js';
import { createRenewals, type RenewalStore } from './renewals.service.js';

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
  level: 'يحفظ جزء عم',
  readiness: null,
  expectedLength: null,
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

const SETTINGS: Record<string, unknown> = {
  renewal_pay_days: 5,
  renewal_late_open_days: 7,
  first_session_lead_hours: 12,
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 70,
};
const settings: SettingsReader = {
  read: async (key, schema) => schema.parse(SETTINGS[key]),
};

interface World {
  /** The ended enrollment as read again under the locks; the first read is `SOURCE`. */
  readonly underLocks?: Partial<RenewalSource> | null;
  readonly renewedSince?: boolean;
  readonly packageActive?: boolean;
  readonly payeeUnverified?: boolean;
  readonly student?: 'active' | 'suspended';
  readonly teacher?: 'active' | 'banned';
  readonly timeTaken?: boolean;
}

function worldOf({
  underLocks = {},
  renewedSince = false,
  packageActive = true,
  payeeUnverified = false,
  student = 'active',
  teacher = 'active',
  timeTaken = false,
}: World = {}) {
  const calls: string[] = [];
  const inserted: NewRenewal[] = [];
  const lines: Record<string, unknown>[] = [];
  const locked = () => calls.includes('lock:enrollments:' + ENDED);
  const read = (what: string) => calls.push(locked() ? what : `${what} BEFORE THE LOCKS`);
  const store: RenewalStore = {
    sourceOf: async () => {
      calls.push(locked() ? 'source' : 'source (no lock)');
      if (!locked()) return SOURCE;
      return underLocks === null ? null : { ...SOURCE, ...underLocks };
    },
    lockRows: async (_tx, table, ids) => {
      calls.push(`lock:${table}:${ids.join(',')}`);
    },
    activeHoldIdsOnSlot: async () => [HOLD],
    clock: async () => NOW,
    completedAtOf: async () => {
      read('completedAt');
      return ENDED_AT;
    },
    renewedAfter: async () => {
      read('renewedAfter');
      return renewedSince;
    },
    slotTakenExcept: async () => {
      read('slotTaken');
      return timeTaken;
    },
    packageOf: async () => {
      read('package');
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
    slotOf: async () => SLOT_ROW,
    standingOf: async (_tx, userId) => {
      read(`standing ${userId === STUDENT ? 'student' : 'teacher'}`);
      return {
        accountStatus: userId === STUDENT ? student : teacher,
        teacher: null,
      };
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
  });
  return {
    calls,
    inserted,
    lines,
    openAtEnd: () => renewals.openAtEnd(tx, ENDED),
    lateOpenOf: (source: RenewalSource) => renewals.lateOpenOf(tx, source, NOW),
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
        'completedAt',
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
    [
      'not_completed: no longer completed under the locks',
      { underLocks: { status: 'confirmed' } },
      'not_completed',
    ],
    ['not_completed: gone under the locks', { underLocks: null }, 'not_completed'],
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
    ['package_inactive (Follow-up 1)', { packageActive: false }, 'package_inactive'],
    ['payee_unverified (Follow-up 1)', { payeeUnverified: true }, 'payee_unverified'],
    ['party_suspended: the student (Follow-up 1)', { student: 'suspended' }, 'party_suspended'],
    ['party_suspended: the teacher (Follow-up 1)', { teacher: 'banned' }, 'party_suspended'],
    [
      'time_taken: another enrollment of the weekly time (the one-minute gap)',
      { timeTaken: true },
      'time_taken',
    ],
  ] as const)('%s: nothing written, no line of its own', async (_name, world, reason) => {
    const { inserted, lines, openAtEnd } = worldOf(world as World);
    await expect(openAtEnd()).resolves.toBe(reason);
    expect(inserted).toEqual([]);
    expect(lines).toEqual([]);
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
    ['package_inactive', { packageActive: false }],
    ['payee_unverified', { payeeUnverified: true }],
    ['renewal_unavailable', { student: 'suspended' }],
    ['renewal_unavailable', { teacher: 'banned' }],
  ] as const)('answers %s, the weekly time never read', async (state, world) => {
    const { calls, lateOpenOf } = worldOf(world as World);
    expect(await lateOpenOf(ENDED_OFF)).toMatchObject({ state, endedAt: ENDED_AT });
    expect(calls.some((call) => call.startsWith('slotTaken'))).toBe(false);
  });

  it('answers can_open with the checks passed and the time free, and time_taken with it taken', async () => {
    expect((await worldOf().lateOpenOf(ENDED_OFF))?.state).toBe('can_open');
    expect((await worldOf({ timeTaken: true }).lateOpenOf(ENDED_OFF))?.state).toBe('time_taken');
  });

  it('the same checks as the step: each read once, the package, the payee, then both parties', async () => {
    const { calls, lateOpenOf } = worldOf();
    await lateOpenOf(ENDED_OFF);
    const checks = calls
      .map((call) => call.replace(' BEFORE THE LOCKS', ''))
      .filter((call) =>
        ['package', 'payee', 'standing student', 'standing teacher'].includes(call),
      );
    expect(checks).toEqual(['package', 'payee', 'standing student', 'standing teacher']);
  });
});
