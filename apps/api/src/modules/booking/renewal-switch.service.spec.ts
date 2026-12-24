// 006:T028 amended (B-FA lane r2; SRS DEC-116's note, FR-754's note of 2026-12-01; the owner's «لا انا
// عايز زر التجديد يكون لكل اشتراك», «ايوة», and his «موافق» on the outcome shown before pressing):
// `programme.setRenewal`, the teacher's renewal switch of one recitation enrollment, over a store and
// the renewals stood in. Red first against a stub that writes nothing and answers `{ renewalEnabled:
// false }`.
//   - the caller's own enrollment only: another teacher's or an unknown one NOT_FOUND, nothing locked
//     beyond the read and nothing written;
//   - an ijazah-track programme `CONFLICT` `not_recitation_programme`, nothing written;
//   - off: refused `renewal_lock` (with the window's end) while that enrollment's renewal is open;
//     written once it is paid or lapsed (no open renewal);
//   - on for a running enrollment: written, no late open;
//   - on for an ended one (late): `can_open` writes the switch, opens the renewal and answers it;
//     `late_open_passed` (with its last instant) and `time_taken` refused, nothing written;
//   - the locks in kernel.md's order: the users (teacher and student, id order), the weekly slot, its
//     live holds, the programme, the enrollment; the late outcome decided after them.
import { describe, expect, it } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { publisherOn } from '../../platform/live/live-publisher.js';
import type { RenewalLateOpen } from './renewal-late-open.rules.js';
import { createRenewalSwitch, type RenewalSwitchStore } from './renewal-switch.service.js';
import type { RenewalSource } from './renewals.repository.js';

const tx = {} as Transaction;
const TEACHER = '0199d0a0-0000-7000-8000-00000000b001';
const STUDENT = '0199d0a0-0000-7000-8000-00000000a001';
const OTHER_TEACHER = '0199d0a0-0000-7000-8000-00000000b002';
const ENROLLMENT = '0199d0a0-0000-7000-8000-00000000e001';
const RENEWAL = '0199d0a0-0000-7000-8000-00000000e002';
const SLOT = '0199d0a0-0000-7000-8000-00000000c001';
const HOLD = '0199d0a0-0000-7000-8000-00000000d001';
const NOW = new Date('2026-12-05T10:00:00Z');
const ENDED = new Date('2026-11-30T16:00:00Z');
const UNTIL = new Date('2026-12-07T16:00:00Z');
const KEY = 'renewal-switch-0199d0a0';

const SOURCE: RenewalSource = {
  enrollmentId: ENROLLMENT,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
  packageId: '0199d0a0-0000-7000-8000-00000000f001',
  slotId: SLOT,
  subjectId: '0199d0a0-0000-7000-8000-00000000f002',
  timezone: 'Africa/Cairo',
  snapshotSessionCount: 13,
  durationMinutes: 45,
  assessmentKind: 'paid',
  // 006:T046 (rule d): the notes in place of the three.
  assessmentNotes: null,
  track: 'recitation',
  status: 'confirmed',
  renewalEnabled: true,
};

interface World {
  readonly source?: RenewalSource | null;
  readonly lockedUntil?: Date | null;
  readonly late?: RenewalLateOpen | null;
  /** The enrollment as read again under the locks, when it moved since the first read. */
  readonly underLocks?: RenewalSource;
  /** 005:T054: the work fails after the opening queued its push; or the key was used before. */
  readonly fails?: boolean;
  readonly replayed?: boolean;
}

function worldOf({
  source = SOURCE,
  lockedUntil = null,
  late = null,
  underLocks,
  fails = false,
  replayed = false,
}: World = {}) {
  const calls: string[] = [];
  const writes: boolean[] = [];
  const opened: RenewalSource[] = [];
  const lines: Record<string, unknown>[] = [];
  const queued: string[] = [];
  let committed = false;
  const store: RenewalSwitchStore = {
    sourceOf: async (_tx, enrollmentId) => {
      const locked = calls.some((call) => call.startsWith('lock:'));
      calls.push(`read:${enrollmentId}`);
      if (enrollmentId !== ENROLLMENT) return null;
      return locked && underLocks !== undefined ? underLocks : source;
    },
    lockRows: async (_tx, table, ids) => {
      calls.push(`lock:${table}:${ids.join(',')}`);
    },
    activeHoldIdsOnSlot: async () => [HOLD],
    // 006:T042 (rule d): the renewal's other weekly times and the open requests, none here.
    slotIdsOf: async () => [],
    openRequestIdsOf: async () => [],
    clock: async () => NOW,
    writeSwitch: async (_tx, enrollmentId, on) => {
      calls.push(`write:${enrollmentId}:${String(on)}`);
      writes.push(on);
    },
  };
  const service = createRenewalSwitch({
    idempotency: {
      run: async (request, effect) => {
        calls.push(`key:${request.scope}:${request.actorId}`);
        if (replayed) return { renewalEnabled: true } as never;
        const answer = await effect(tx);
        if (fails) throw new Error('rolled back');
        committed = true;
        return answer;
      },
    },
    renewals: {
      lockedUntil: async () => lockedUntil,
      lateOpenOf: async () => {
        calls.push('decide');
        return late;
      },
      openLate: async (on, opening) => {
        calls.push('open');
        // 005:T054: what the notifications' writer does with the list bound to its transaction.
        publisherOn(on)?.afterCommitDo?.(() =>
          queued.push(committed ? 'after the commit' : 'BEFORE THE COMMIT'),
        );
        opened.push(opening);
        return RENEWAL;
      },
    },
    store,
  });
  const log = { info: (fields: Record<string, unknown>) => lines.push(fields) };
  const set = (on: boolean, teacher = TEACHER, enrollmentId = ENROLLMENT) =>
    service.setRenewal(teacher, { enrollmentId, on, idempotencyKey: KEY }, log);
  return { set, calls, writes, opened, lines, queued };
}

async function refusalOf(call: Promise<unknown>): Promise<DomainError> {
  const thrown: unknown = await call.then(
    () => new Error('answered instead of refused'),
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError)) throw thrown;
  return thrown;
}

describe('programme.setRenewal: whose (R-GENDER-2)', () => {
  it('answers another teacher’s enrollment and an unknown one NOT_FOUND, nothing written', async () => {
    const world = worldOf();
    expect((await refusalOf(world.set(true, OTHER_TEACHER))).code).toBe('NOT_FOUND');
    expect((await refusalOf(world.set(true, TEACHER, RENEWAL))).code).toBe('NOT_FOUND');
    expect(world.writes).toEqual([]);
    expect(world.calls.filter((call) => call.startsWith('lock:'))).toEqual([]);
  });

  it('is keyed under `programme.setRenewal` with the caller as actor', async () => {
    const world = worldOf();
    await world.set(false);
    expect(world.calls[0]).toBe(`key:programme.setRenewal:${TEACHER}`);
  });
});

describe('programme.setRenewal: recitation only', () => {
  it('refuses an ijazah-track programme `not_recitation_programme`, nothing written', async () => {
    const world = worldOf({ source: { ...SOURCE, track: 'ijazah_track' } });
    const refusal = await refusalOf(world.set(false));
    expect(refusal.code).toBe('CONFLICT');
    expect(refusal.details).toEqual([{ path: 'cause', code: 'not_recitation_programme' }]);
    expect(world.writes).toEqual([]);
    expect(world.lines).toContainEqual(
      expect.objectContaining({ enrollmentId: ENROLLMENT, cause: 'not_recitation_programme' }),
    );
  });
});

describe('programme.setRenewal: off', () => {
  it('is refused `renewal_lock` with the window’s end while this enrollment’s renewal is open', async () => {
    const world = worldOf({ source: { ...SOURCE, status: 'completed' }, lockedUntil: UNTIL });
    const refusal = await refusalOf(world.set(false));
    expect(refusal.details).toEqual([
      { path: 'cause', code: 'renewal_lock' },
      { path: 'until', code: UNTIL.toISOString() },
    ]);
    expect(world.writes).toEqual([]);
  });

  it('is written once the renewal is paid or lapsed (none open)', async () => {
    const world = worldOf({ source: { ...SOURCE, status: 'completed' } });
    await expect(world.set(false)).resolves.toStrictEqual({ renewalEnabled: false });
    expect(world.writes).toEqual([false]);
  });
});

describe('programme.setRenewal: on', () => {
  it('writes the switch of a running enrollment, no late open', async () => {
    const world = worldOf({ source: { ...SOURCE, renewalEnabled: false } });
    await expect(world.set(true)).resolves.toStrictEqual({ renewalEnabled: true });
    expect(world.writes).toEqual([true]);
    expect(world.calls).not.toContain('open');
  });

  it('late, can open: the switch written, the renewal opened and answered', async () => {
    const world = worldOf({
      source: { ...SOURCE, status: 'completed', renewalEnabled: false },
      late: { state: 'can_open', endedAt: ENDED, until: UNTIL },
    });
    await expect(world.set(true)).resolves.toStrictEqual({
      renewalEnabled: true,
      lateOpen: { outcome: 'opened', enrollmentId: RENEWAL },
    });
    expect(world.writes).toEqual([true]);
    expect(world.opened).toHaveLength(1);
  });

  // 005:T054 (SRS DEC-201): `programme.setRenewal` has no request's list, so the turn-on has its own.
  it('late, can open: a push is queued once, after the commit; none of a rollback or a replay', async () => {
    const ended = {
      source: { ...SOURCE, status: 'completed', renewalEnabled: false } as RenewalSource,
      late: { state: 'can_open', endedAt: ENDED, until: UNTIL } as RenewalLateOpen,
    };
    const opened = worldOf(ended);
    await opened.set(true);
    expect(opened.queued).toEqual(['after the commit']);
    expect(publisherOn(tx)).toBeUndefined();

    const rolledBack = worldOf({ ...ended, fails: true });
    await expect(rolledBack.set(true)).rejects.toThrow('rolled back');
    expect(rolledBack.calls).toContain('open');
    expect(rolledBack.queued).toEqual([]);

    const again = worldOf({ ...ended, replayed: true });
    await again.set(true);
    expect(again.queued).toEqual([]);
  });

  it('late, the days passed: refused `late_open_passed` with its last instant, nothing written', async () => {
    const world = worldOf({
      source: { ...SOURCE, status: 'completed', renewalEnabled: false },
      late: { state: 'late_open_passed', endedAt: ENDED, until: UNTIL },
    });
    const refusal = await refusalOf(world.set(true));
    expect(refusal.code).toBe('CONFLICT');
    expect(refusal.details).toEqual([
      { path: 'cause', code: 'late_open_passed' },
      { path: 'until', code: UNTIL.toISOString() },
    ]);
    expect(world.writes).toEqual([]);
    expect(world.calls).not.toContain('open');
  });

  it('late, the time taken: refused `time_taken`, nothing written', async () => {
    const world = worldOf({
      source: { ...SOURCE, status: 'completed', renewalEnabled: false },
      late: { state: 'time_taken', endedAt: ENDED, until: UNTIL },
    });
    const refusal = await refusalOf(world.set(true));
    expect(refusal.details).toEqual([{ path: 'cause', code: 'time_taken' }]);
    expect(world.writes).toEqual([]);
    expect(world.calls).not.toContain('open');
  });

  // PR #165 r1, the owner's «موافق ب» (2026-12-02): Follow-up 1's three, decided under the locks.
  // The review session (2026-12-02): the wire names no party (`renewal_unavailable`); the log line
  // keeps the internal cause.
  it.each([
    ['package_inactive', 'package_inactive'],
    ['payee_unverified', 'payee_unverified'],
    ['renewal_unavailable', 'party_suspended'],
  ] as const)(
    'late, %s: refused with that cause and nothing else, nothing written, one line of ids and the cause %s',
    async (state, cause) => {
      const world = worldOf({
        source: { ...SOURCE, status: 'completed', renewalEnabled: false },
        late: { state, endedAt: ENDED, until: UNTIL, cause },
      });
      const refusal = await refusalOf(world.set(true));
      expect([refusal.code, refusal.details]).toEqual([
        'CONFLICT',
        [{ path: 'cause', code: state }],
      ]);
      expect(world.writes).toEqual([]);
      expect(world.calls).not.toContain('open');
      expect(world.lines).toEqual([{ teacherUserId: TEACHER, enrollmentId: ENROLLMENT, cause }]);
    },
  );

  it('takes kernel.md’s locks in order before deciding a late turn-on', async () => {
    const world = worldOf({
      source: { ...SOURCE, status: 'completed', renewalEnabled: false },
      late: { state: 'can_open', endedAt: ENDED, until: UNTIL },
    });
    await world.set(true);
    const locks = world.calls.filter((call) => call.startsWith('lock:') || call === 'decide');
    expect(locks).toEqual([
      `lock:users:${[TEACHER, STUDENT].sort().join(',')}`,
      `lock:availability_slots:${SLOT}`,
      `lock:slot_holds:${HOLD}`,
      `lock:programmes:${ENROLLMENT}`,
      `lock:enrollments:${ENROLLMENT}`,
      'decide',
    ]);
  });

  it('takes the same locks for a running enrollment, so one that ends before them is decided under them', async () => {
    const world = worldOf({
      source: { ...SOURCE, status: 'confirmed', renewalEnabled: false },
      underLocks: { ...SOURCE, status: 'completed', renewalEnabled: false },
      late: { state: 'can_open', endedAt: ENDED, until: UNTIL },
    });
    await world.set(true);
    const locks = world.calls.filter((call) => call.startsWith('lock:') || call === 'decide');
    expect(locks).toEqual([
      `lock:users:${[TEACHER, STUDENT].sort().join(',')}`,
      `lock:availability_slots:${SLOT}`,
      `lock:slot_holds:${HOLD}`,
      `lock:programmes:${ENROLLMENT}`,
      `lock:enrollments:${ENROLLMENT}`,
      'decide',
    ]);
  });
});
