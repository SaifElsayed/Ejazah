// 006:T028 amended (B-FA lane r2; SRS DEC-116's note of 2026-12-01; the owner's «لا انا عايز زر
// التجديد يكون لكل اشتراك», and his «موافق» on the teacher seeing a late turn-on's outcome before
// pressing): `programme.get`'s renewal fields over stores stood in memory.
//   - the teacher of a recitation programme reads its switch, the lock's end while its renewal is
//     open, and the late turn-on's outcome (state, end, last instant) while it ended with it off;
//   - the student reads none of them, and an ijazah-track programme carries none;
//   - another user is NOT_FOUND before the switch is read.
// Red first against M-r2-3, the switch never read (`renewal` always null), restored and `cmp`-checked.
import { piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { ProgrammeView } from './programmes.repository.js';
import {
  type ProgrammeReadPayments,
  type ProgrammeReadStore,
  readProgramme,
} from './programmes.service.js';
import type { RenewalSwitchView } from './renewals.service.js';

const tx = {} as Transaction;
const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ENROLLMENT = id(11);
const STUDENT = id(12);
const TEACHER = id(13);
const STRANGER = id(14);
const NOW = new Date('2026-12-05T10:00:00Z');
const ENDED = new Date('2026-11-30T16:00:00Z');
const UNTIL = new Date('2026-12-07T16:00:00Z');

const RECITATION: ProgrammeView = {
  enrollmentId: ENROLLMENT,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
  status: 'completed',
  state: 'closed',
  offerDueAt: null,
  // 006:T079 (rule d): its time open.
  offerClosesAt: null,
  payByAt: new Date('2026-08-04T07:00:00Z'),
  offer: null,
  plan: 'in_full',
  monthsPaid: 0,
  monthCount: null,
  pausedAt: null,
  closedAt: new Date('2026-11-30T16:00:00Z'),
  assessmentKind: 'paid',
  bookedAt: null,
  track: 'recitation',
};

function storeOf(view: ProgrammeView): ProgrammeReadStore {
  return {
    viewOf: async (_tx, enrollmentId) => (enrollmentId === ENROLLMENT ? view : null),
    sessionsOf: async () => [],
    payBlockedOpen: async () => false,
    standingOf: async () => ({
      accountStatus: 'active',
      teacher: { verificationStatus: 'approved', applicationStatus: 'approved' },
    }),
    clock: async () => NOW,
    openCaseOf: async () => null,
    assessmentOutcome: async () => ({ kind: 'delivered', endsAt: ENDED }),
    lastExtendedAt: async () => null,
    // 006:T079 (rule d): no item, no report.
    openNoOfferItem: async () => null,
    offerTermsOf: async () => Promise.reject(new Error('no offer form here')),
    stopRequestOpen: async () => false,
    refundRequestOpen: async () => false,
    // 006:T040 (rule d; §H 45): the offer swapped nothing.
    offerSwapsOf: async () => [],
    freeTimesOf: async () => [],
    // 006:T048 (rule d): no weekly time listed, nothing to stretch here.
    weeklyTimesOf: async () => [],
    stretchesOf: async () => new Map(),
    // 006:T049 (rule d; FR-801): the pair keeps no notes here.
    pairNotesOf: async () => null,
    lastStoodHidden: async () => false,
    // 006:T050 (rule d): no programme here closed.
    offerLapsed: async () => false,
  } as ProgrammeReadStore;
}

const payments: ProgrammeReadPayments = {
  payee: { unverifiedInLiveMode: async () => false },
  monthOrders: async () => Promise.reject(new Error('no month to pay here')),
  cardOf: async () => null,
  // B-MW lane h (Q-h2; rule d): the paid assessment's fee, 500 EGP.
  assessmentPaidOf: async () => piasters(50_000),
};

function readWith(view: ProgrammeView, userId: string, renewal: RenewalSwitchView | null) {
  const reads: string[] = [];
  const answer = readProgramme(tx, userId, ENROLLMENT, {
    payments,
    // B-MW lane h, round 7 (rule d): the read's log.
    log: { info: () => undefined },
    earlyDays: 3,
    stopDays: 7,
    reminderHours: 12,
    offerTiming: { offerHours: 24, limitHours: 0, quietDays: 7 },
    answerHours: { answer: 48, lead: 12 },
    store: storeOf(view),
    renewalSwitch: async (_tx, enrollmentId) => {
      reads.push(enrollmentId);
      return renewal;
    },
  });
  return { answer, reads };
}

describe('programme.get’s renewal switch (006:T028 amended)', () => {
  it('answers the teacher the switch and, while its renewal is open, the lock’s end', async () => {
    const { answer } = readWith(RECITATION, TEACHER, {
      renewalEnabled: true,
      lockedUntil: UNTIL,
      lateOpen: null,
    });
    const read = await answer;
    expect(read.renewalEnabled).toBe(true);
    expect(read.renewalLockedUntil).toBe(UNTIL.toISOString());
    expect(read).not.toHaveProperty('renewalLateOpen');
  });

  it('answers the teacher the late turn-on’s outcome before pressing, each of the three', async () => {
    for (const state of ['can_open', 'late_open_passed', 'time_taken'] as const) {
      const read = await readWith(RECITATION, TEACHER, {
        renewalEnabled: false,
        lockedUntil: null,
        lateOpen: { state, endedAt: ENDED, until: UNTIL },
      }).answer;
      expect(read.renewalEnabled).toBe(false);
      expect(read.renewalLateOpen).toStrictEqual({
        state,
        endedAt: ENDED.toISOString(),
        until: UNTIL.toISOString(),
      });
      expect(read).not.toHaveProperty('renewalLockedUntil');
    }
  });

  it('answers the student none of them, the switch never read for them', async () => {
    const { answer, reads } = readWith(RECITATION, STUDENT, {
      renewalEnabled: true,
      lockedUntil: UNTIL,
      lateOpen: { state: 'can_open', endedAt: ENDED, until: UNTIL },
    });
    const read = await answer;
    expect(read).not.toHaveProperty('renewalEnabled');
    expect(read).not.toHaveProperty('renewalLockedUntil');
    expect(read).not.toHaveProperty('renewalLateOpen');
    expect(reads).toEqual([]);
  });

  it('carries none on an ijazah-track programme', async () => {
    const { answer, reads } = readWith({ ...RECITATION, track: 'ijazah_track' }, TEACHER, {
      renewalEnabled: true,
      lockedUntil: null,
      lateOpen: null,
    });
    expect(await answer).not.toHaveProperty('renewalEnabled');
    expect(reads).toEqual([]);
  });

  it('answers anyone else NOT_FOUND before the switch is read', async () => {
    const { answer, reads } = readWith(RECITATION, STRANGER, {
      renewalEnabled: true,
      lockedUntil: null,
      lateOpen: null,
    });
    await expect(answer).rejects.toEqual(new DomainError('NOT_FOUND'));
    expect(reads).toEqual([]);
  });

  it('reads the teacher’s switch on the enrollment asked for', async () => {
    const { answer, reads } = readWith(RECITATION, TEACHER, {
      renewalEnabled: true,
      lockedUntil: null,
      lateOpen: null,
    });
    await answer;
    expect(reads).toEqual([ENROLLMENT]);
  });
});
