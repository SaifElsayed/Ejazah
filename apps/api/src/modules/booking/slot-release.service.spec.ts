// T070 of specs/004-sessions (FR-503; SRS FR-CANCEL-9, DEC-69; contracts/admin-surface.md,
// `enrollments.releaseSlot`; contracts/kernel.md, the release's row) — an administrator releases the
// slot a closed enrollment holds through its window, over a recorded store. The locks in kernel.md's
// order (`lockKey('teacher-slots')`, the slot, the enrollment), the enrollment read again under them;
// a restorable closing inside its window released (`slot_released_at` and one `slot_released` row,
// both the database's instant), each closing's window read from its kind's setting; each refusal
// (`CONFLICT` `slot_not_held`: not closed, not restorable, the hold over, already released; and
// `NOT_FOUND`) writing nothing, with one info line of ids and a reason, never the administrator's
// text; the call keyed through `runOn` (scope `enrollments.releaseSlot`, the input without its key), a
// replay answered as recorded and writing nothing. The kernel's replay and `CONFLICT` on another
// input, and the race with a hold, are `tests/db-integrity/slot-hold.spec.ts`'.
import { addDays } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { EnrollmentCase } from '../moderation/index.js';
import type { RenewalSource } from './renewals.repository.js';
import {
  createHeldSlotRelease,
  type EndedMonthStore,
  type HeldEnrollment,
  releaseEndedMonth,
  releaseHeldSlot,
  type SlotReleaseStore,
} from './slot-release.service.js';

const tx = {} as Transaction;
const ADMIN = '0199d0a0-0000-7000-8000-0000000000a1';
const ENROLLMENT = '0199d0a0-0000-7000-8000-000000000e01';
const TEACHER = '0199d0a0-0000-7000-8000-000000000902';
const SLOT = '0199d0a0-0000-7000-8000-000000000903';
const CASE = '0199d0a0-0000-7000-8000-000000000c01';
const KEY = 'release-attempt-0000001';
const REASON = 'الطالب لن يعود، والموعد مطلوب لغيره';
/** The database's clock at the release. */
const NOW = new Date('2026-11-13T09:00:00Z');
const SETTINGS: Record<string, number> = {
  enrollment_restore_window_days: 14,
  ban_restore_window_days: 5,
};

const daysBefore = (days: number) => new Date(addDays(NOW, -days));

const enrollment = (overrides: Partial<HeldEnrollment> = {}): HeldEnrollment => ({
  id: ENROLLMENT,
  teacherUserId: TEACHER,
  slotId: SLOT,
  status: 'cancelled',
  confirmedAt: new Date('2026-10-01T09:00:00Z'),
  cancellationReason: 'admin',
  slotReleasedAt: null,
  programme: false,
  ...overrides,
});

const endCase = (
  reason: string,
  createdAt = daysBefore(3),
  status: EnrollmentCase['status'] = 'open',
): EnrollmentCase => ({ caseId: CASE, reason, status, createdAt });

interface WorldOptions {
  /** What the read with no lock sees; the read under the locks sees `locked` when given. */
  readonly seen?: HeldEnrollment | null;
  readonly locked?: HeldEnrollment | null;
  readonly cases?: readonly EnrollmentCase[];
  readonly replayed?: boolean;
}

function world(options: WorldOptions = {}) {
  const calls: string[] = [];
  const writes: unknown[][] = [];
  const lines: Record<string, unknown>[] = [];
  const keyed: unknown[] = [];
  const settingsRead: string[] = [];
  const seen = options.seen === undefined ? enrollment() : options.seen;
  const locked = options.locked === undefined ? seen : options.locked;
  let reads = 0;
  const store: SlotReleaseStore = {
    enrollmentOf: async (_tx, id) => {
      calls.push(`read ${id}`);
      reads += 1;
      return reads === 1 ? seen : locked;
    },
    lockTeacherSlots: async (_tx, teacherUserId) => void calls.push(`key ${teacherUserId}`),
    lockSlots: async (_tx, slotIds) => void calls.push(`slot ${slotIds.join(',')}`),
    lockEnrollment: async (_tx, id) => void calls.push(`enrollment ${id}`),
    casesOf: async (_tx, id) => {
      calls.push(`cases ${id}`);
      return [...(options.cases ?? [endCase('student_fault_confirmed')])];
    },
    markReleased: async (_tx, id, at) => {
      writes.push(['markReleased', id, at]);
      return true;
    },
    recordEvents: async (_tx, outcomes) => void writes.push(['recordEvents', outcomes]),
  };
  const settings: SettingsReader = {
    read: async (key, schema) => {
      settingsRead.push(key);
      return schema.parse(SETTINGS[key]);
    },
  };
  const release = createHeldSlotRelease({
    idempotency: {
      runOn: (async (
        _tx: Transaction,
        request: unknown,
        effect: (keyedTx: Transaction) => Promise<unknown>,
      ) => {
        keyed.push(request);
        if (options.replayed === true) {
          return {
            outcome: { enrollmentId: ENROLLMENT, slotReleasedAt: NOW.toISOString() },
            replayed: true,
          };
        }
        return { outcome: await effect(tx), replayed: false };
      }) as never,
    },
    settings,
    log: {
      info: ((fields: Record<string, unknown>, msg: string) =>
        void lines.push({ ...fields, msg })) as never,
    },
    clock: async () => NOW,
    store,
  });
  return {
    calls,
    writes,
    lines,
    keyed,
    settingsRead,
    store,
    releaseSlot: () =>
      release.releaseSlot(tx, ADMIN, {
        enrollmentId: ENROLLMENT,
        reason: REASON,
        idempotencyKey: KEY,
      }),
  };
}

async function refusalOf(call: Promise<unknown>): Promise<DomainError> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError)) throw new Error('expected a refusal');
  return thrown;
}

describe('enrollments.releaseSlot, the release (FR-503; SRS FR-CANCEL-9)', () => {
  it('locks the teacher’s slots key, the slot and the enrollment in that order, reads it again under them, and releases', async () => {
    const { calls, writes, lines, releaseSlot } = world();
    const { answer, replayed } = await releaseSlot();
    expect(replayed).toBe(false);
    expect(answer).toEqual({ enrollmentId: ENROLLMENT, slotReleasedAt: NOW.toISOString() });
    expect(calls).toEqual([
      `read ${ENROLLMENT}`,
      `key ${TEACHER}`,
      `slot ${SLOT}`,
      `enrollment ${ENROLLMENT}`,
      `read ${ENROLLMENT}`,
      `cases ${ENROLLMENT}`,
    ]);
    expect(writes).toEqual([
      ['markReleased', ENROLLMENT, NOW],
      ['recordEvents', [{ kind: 'slot_released', enrollmentId: ENROLLMENT, occurredAt: NOW }]],
    ]);
    expect(lines).toEqual([
      {
        adminId: ADMIN,
        enrollmentId: ENROLLMENT,
        caseId: CASE,
        kind: 'student_fault_confirmed',
        msg: 'A held slot was released',
      },
    ]);
    expect(JSON.stringify(lines)).not.toContain(REASON);
  });

  it.each<[string, HeldEnrollment, EnrollmentCase, string]>([
    [
      'a complaint’s',
      enrollment({ status: 'terminated_no_show', cancellationReason: null }),
      endCase('absence_termination', daysBefore(13)),
      'enrollment_restore_window_days',
    ],
    ['a ban’s', enrollment(), endCase('student_banned', daysBefore(4)), 'ban_restore_window_days'],
    [
      'a teacher’s ban or revocation',
      enrollment({ cancellationReason: 'teacher_suspended' }),
      endCase('teacher_ended', daysBefore(4)),
      'ban_restore_window_days',
    ],
  ])('releases %s closing inside its own window', async (_name, closed, closing, setting) => {
    const { writes, settingsRead, releaseSlot } = world({ seen: closed, cases: [closing] });
    await releaseSlot();
    expect(writes).toHaveLength(2);
    expect(settingsRead).toEqual([setting]);
  });

  it('keys the call through runOn on the call’s transaction, scope enrollments.releaseSlot, the input without its key', async () => {
    const { keyed, releaseSlot } = world();
    await releaseSlot();
    expect(keyed).toEqual([
      {
        scope: 'enrollments.releaseSlot',
        key: KEY,
        actorId: ADMIN,
        input: { enrollmentId: ENROLLMENT, reason: REASON },
      },
    ]);
  });

  it('answers a replay its recorded answer and writes nothing', async () => {
    const { writes, calls, releaseSlot } = world({ replayed: true });
    expect(await releaseSlot()).toEqual({
      answer: { enrollmentId: ENROLLMENT, slotReleasedAt: NOW.toISOString() },
      replayed: true,
    });
    expect(writes).toEqual([]);
    expect(calls).toEqual([]);
  });
});

describe('each refusal writes nothing (CONFLICT slot_not_held, NOT_FOUND)', () => {
  it.each<[string, string, WorldOptions]>([
    [
      'a confirmed enrollment',
      'not_closed',
      { seen: enrollment({ status: 'confirmed', cancellationReason: null }) },
    ],
    [
      'a cancellation no payment confirmed',
      'not_closed',
      { seen: enrollment({ confirmedAt: null, cancellationReason: 'payment_expired' }) },
    ],
    [
      'a completed enrollment',
      'not_closed',
      { seen: enrollment({ status: 'completed', cancellationReason: null }) },
    ],
    [
      'a deletion’s closing',
      'not_restorable',
      {
        seen: enrollment({ cancellationReason: 'account_deleted' }),
        cases: [endCase('teacher_ended')],
      },
    ],
    [
      'a gender correction’s closing',
      'not_restorable',
      {
        seen: enrollment({ cancellationReason: 'gender_correction' }),
        cases: [endCase('teacher_ended')],
      },
    ],
    [
      'a closing whose case is closed',
      'not_restorable',
      { cases: [endCase('student_fault_confirmed', daysBefore(1), 'dismissed')] },
    ],
    ['a closing with no end case', 'not_restorable', { cases: [] }],
    // 004:T098 (SRS DEC-155): a programme's end holds nothing, so there is nothing to release.
    [
      'a programme a ban ended',
      'not_restorable',
      { seen: enrollment({ programme: true }), cases: [endCase('student_banned', daysBefore(1))] },
    ],
    [
      'a fault’s closing past its window',
      'hold_over',
      { cases: [endCase('student_fault_confirmed', daysBefore(14))] },
    ],
    [
      'a ban’s closing past the ban window',
      'hold_over',
      { cases: [endCase('student_banned', daysBefore(5))] },
    ],
    [
      'a slot already released',
      'already_released',
      { seen: enrollment({ slotReleasedAt: daysBefore(1) }) },
    ],
    [
      'a slot released while the call waited on the locks (read again under them)',
      'already_released',
      { seen: enrollment(), locked: enrollment({ slotReleasedAt: NOW }) },
    ],
  ])('refuses %s CONFLICT slot_not_held (%s)', async (_name, reason, options) => {
    const { writes, lines, releaseSlot } = world(options);
    const refusal = await refusalOf(releaseSlot());
    expect(refusal.code).toBe('CONFLICT');
    expect(refusal.details).toEqual([{ path: 'cause', code: 'slot_not_held' }]);
    expect(writes).toEqual([]);
    expect(lines).toEqual([
      {
        adminId: ADMIN,
        enrollmentId: ENROLLMENT,
        errorCode: 'CONFLICT',
        cause: 'slot_not_held',
        reason,
        msg: 'A held slot release was refused',
      },
    ]);
  });

  it('refuses an enrollment that does not exist NOT_FOUND, locking and writing nothing', async () => {
    const { writes, lines, calls, releaseSlot } = world({ seen: null });
    expect((await refusalOf(releaseSlot())).code).toBe('NOT_FOUND');
    expect(calls).toEqual([`read ${ENROLLMENT}`]);
    expect(writes).toEqual([]);
    expect(lines).toEqual([
      {
        adminId: ADMIN,
        enrollmentId: ENROLLMENT,
        errorCode: 'NOT_FOUND',
        cause: 'not_found',
        msg: 'A held slot release was refused',
      },
    ]);
  });
});

// T082 of specs/004-sessions (the note under T082, Q-R15 (a)): the release's core, exported for a
// direct end's `slot: 'release'` in the same transaction, with no key, audit, limit or log of its
// own, as `restoreClosed` is to `sessions.restore`: the same locks (all held by its caller), the same
// checks and the same writes; a refusal answered as its reason, nothing written.
describe('releaseHeldSlot, the release’s core (T082, Q-R15 (a))', () => {
  const windowDays = async (setting: string) => SETTINGS[setting] ?? 0;

  it('releases a direct end’s admin_ended closing at the database’s instant, keying and logging nothing', async () => {
    const one = world({ cases: [endCase('admin_ended', NOW)] });
    expect(
      await releaseHeldSlot(tx, ENROLLMENT, {
        windowDays,
        clock: async () => NOW,
        store: one.store,
      }),
    ).toEqual({ released: true, at: NOW, caseId: CASE, kind: 'admin_ended' });
    expect(one.calls).toEqual([
      `read ${ENROLLMENT}`,
      `key ${TEACHER}`,
      `slot ${SLOT}`,
      `enrollment ${ENROLLMENT}`,
      `read ${ENROLLMENT}`,
      `cases ${ENROLLMENT}`,
    ]);
    expect(one.writes).toEqual([
      ['markReleased', ENROLLMENT, NOW],
      ['recordEvents', [{ kind: 'slot_released', enrollmentId: ENROLLMENT, occurredAt: NOW }]],
    ]);
    expect(one.keyed).toEqual([]);
    expect(one.lines).toEqual([]);
  });

  it.each<[string, WorldOptions, string]>([
    ['an enrollment that does not exist', { seen: null }, 'not_found'],
    [
      'an enrollment not closed',
      { seen: enrollment({ status: 'confirmed', cancellationReason: null }) },
      'not_closed',
    ],
    [
      'a closing whose case is closed',
      { cases: [endCase('admin_ended', NOW, 'dismissed')] },
      'not_restorable',
    ],
    [
      'a slot already released',
      { seen: enrollment({ slotReleasedAt: NOW }), cases: [endCase('admin_ended', NOW)] },
      'already_released',
    ],
  ])('answers %s as its reason, writing nothing', async (_name, options, reason) => {
    const one = world(options);
    expect(
      await releaseHeldSlot(tx, ENROLLMENT, {
        windowDays,
        clock: async () => NOW,
        store: one.store,
      }),
    ).toEqual({ released: false, reason });
    expect(one.writes).toEqual([]);
    expect(one.lines).toEqual([]);
  });
});

// 004:T098 (SRS DEC-155, FR-513 as amended): a direct end records a programme's release, though its end
// holds nothing for anyone else to release.
describe('releaseHeldSlot of a direct end on a programme (004:T098)', () => {
  it.each([
    [true, { released: true, at: NOW, caseId: CASE, kind: 'admin_ended' }],
    [false, { released: false, reason: 'not_restorable' }],
  ])('ofDirectEnd %s', async (ofDirectEnd, outcome) => {
    const one = world({
      seen: enrollment({ programme: true }),
      cases: [endCase('admin_ended', NOW)],
    });
    expect(
      await releaseHeldSlot(tx, ENROLLMENT, {
        windowDays: async (setting) => SETTINGS[setting] ?? 0,
        ofDirectEnd,
        clock: async () => NOW,
        store: one.store,
      }),
    ).toEqual(outcome);
    expect(one.writes.length > 0).toBe(ofDirectEnd);
  });
});

// 006:T039 of specs/006-programme (ADR 0028 D1, D6; SRS DEC-121, FR-BOOK-10 as amended): the release
// frees every weekly time the closed enrollment holds, so it locks all of them in one call.
describe('enrollments.releaseSlot over N weekly times (006:T039; ADR 0028 D6)', () => {
  const SECOND = '0199d0a0-0000-7000-8000-000000000904';
  const THIRD = '0199d0a0-0000-7000-8000-000000000905';

  it('locks every time the enrollment holds in one call, between the key and the enrollment', async () => {
    const { calls, releaseSlot } = world({
      seen: enrollment({ slotIds: [SLOT, THIRD, SECOND] }),
    });
    await releaseSlot();
    expect(calls.slice(0, 4)).toEqual([
      `read ${ENROLLMENT}`,
      `key ${TEACHER}`,
      `slot ${[SLOT, THIRD, SECOND].join(',')}`,
      `enrollment ${ENROLLMENT}`,
    ]);
  });
});

// 006:T047 (14) (R4 lane B; SRS FR-BOOK-10 as amended 2026-12-12; FR-802): the sweep's step that gives
// an ended recitation month's weekly time back, over a recorded store: the renewal's own locks, the
// decision read again under them, the one write, its event and its line; nothing otherwise.
describe('006:T047 releaseEndedMonth: an ended month’s weekly time', () => {
  const STUDENT = '0199d0a0-0000-7000-8000-000000000901';
  const OTHER_SLOT = '0199d0a0-0000-7000-8000-000000000904';
  const REQUEST = '0199d0a0-0000-7000-8000-000000000d01';
  /** Thursday 5 November 2026, 18:00 to 18:45 in Cairo (UTC+2). */
  const ENDED = new Date('2026-11-05T16:45:00Z');
  const LAST_OPENING = new Date(addDays(ENDED, 7));
  /** A millisecond after it: `addDays` counts whole seconds. */
  const AFTER = new Date('2026-11-12T16:45:00.001Z');

  const SOURCE: RenewalSource = {
    enrollmentId: ENROLLMENT,
    studentUserId: STUDENT,
    teacherUserId: TEACHER,
    packageId: '0199d0a0-0000-7000-8000-000000000f01',
    slotId: SLOT,
    subjectId: '0199d0a0-0000-7000-8000-000000000f02',
    timezone: 'Africa/Cairo',
    snapshotSessionCount: 4,
    durationMinutes: 45,
    assessmentKind: 'none',
    assessmentNotes: null,
    track: 'recitation',
    status: 'confirmed',
    renewalEnabled: true,
  };
  const session = (dateLocal: string, endsAt: Date, isMakeup: boolean) => ({
    id: `${dateLocal}-${String(isMakeup)}`,
    programmeMonth: 1,
    sequenceNumber: isMakeup ? 5 : 4,
    dateLocal,
    startTimeLocal: '18:00:00' as const,
    startsAt: endsAt,
    endsAt,
    status: 'scheduled',
    isMakeup,
    createdAt: ENDED,
  });

  function month({
    now = AFTER,
    source = {},
    held = {},
    renewals = [],
    renewalsUnderLocks = renewals,
    times = [SLOT],
    requests = [],
    buffer = 0,
  }: {
    readonly now?: Date;
    readonly source?: Partial<RenewalSource>;
    readonly held?: Partial<HeldEnrollment>;
    readonly renewals?: Awaited<ReturnType<EndedMonthStore['enrollmentsSince']>>;
    readonly renewalsUnderLocks?: Awaited<ReturnType<EndedMonthStore['enrollmentsSince']>>;
    readonly times?: readonly string[];
    readonly requests?: readonly string[];
    readonly buffer?: number;
  } = {}) {
    const calls: string[] = [];
    const writes: unknown[][] = [];
    const lines: Record<string, unknown>[] = [];
    const locked = () => calls.some((call) => call.startsWith('lock enrollments'));
    const store: EndedMonthStore = {
      sourceOf: async () => ({ ...SOURCE, ...source }),
      lockRows: async (_tx, table, ids) => {
        calls.push(`lock ${table} ${ids.join(',')}`);
      },
      activeHoldIdsOnSlot: async () => [],
      slotIdsOf: async () => times,
      openRequestIdsOf: async () => requests,
      clock: async () => now,
      heldOf: async () => enrollment({ status: 'confirmed', cancellationReason: null, ...held }),
      // A make-up of the month is still to come, a fortnight after its last regular session.
      sessionsOf: async () => [
        session('2026-11-05', ENDED, false),
        session('2026-11-19', new Date(addDays(ENDED, 14)), true),
      ],
      enrollmentsSince: async () => (locked() ? renewalsUnderLocks : renewals),
      markReleased: async (_tx, id, at) => {
        writes.push(['released', id, at]);
        return true;
      },
      recordEvents: async (_tx, outcomes) => {
        writes.push(['events', ...outcomes]);
      },
      closeRequest: async (_tx, id, close) => {
        writes.push(['request', id, close.state, close.cause]);
        return true;
      },
    };
    const settings: SettingsReader = {
      read: async (key, schema) =>
        schema.parse({ renewal_late_open_days: 7, slot_release_buffer_weeks: buffer }[key]),
    };
    return {
      calls,
      writes,
      lines,
      run: () =>
        releaseEndedMonth(tx, ENROLLMENT, {
          settings,
          log: { info: (fields) => lines.push(fields) },
          store,
        }),
    };
  }
  const renewal = (programmeState: 'offered' | 'active', slotIds: readonly string[] = [SLOT]) => ({
    status: 'confirmed' as const,
    programmeState,
    slotIds,
  });

  it('releases it once, a make-up of the month still booked: one write, one event, one line', async () => {
    const world = month();
    await expect(world.run()).resolves.toBe('slot_released');
    expect(world.writes).toEqual([
      ['released', ENROLLMENT, AFTER],
      ['events', { kind: 'slot_released', enrollmentId: ENROLLMENT, occurredAt: AFTER }],
    ]);
    expect(world.lines).toEqual([
      {
        enrollmentId: ENROLLMENT,
        slotIds: [SLOT],
        reason: 'slot_released',
        cause: 'not_renewed',
      },
    ]);
  });

  it('takes the renewal’s locks in its order before the write', async () => {
    const world = month();
    await world.run();
    expect(world.calls).toEqual([
      `lock users ${[TEACHER, STUDENT].sort().join(',')}`,
      `lock availability_slots ${SLOT}`,
      'lock slot_holds ',
      `lock programmes ${ENROLLMENT}`,
      `lock enrollments ${ENROLLMENT}`,
    ]);
  });

  it('not due: no lock taken and nothing written', async () => {
    for (const [change, reason] of [
      [{ now: LAST_OPENING }, 'may_still_open'],
      [{ buffer: 1 }, 'before_date'],
      [{ renewals: [renewal('offered')] }, 'renewal_open'],
      [{ renewals: [renewal('active')] }, 'renewed'],
      [{ held: { slotReleasedAt: NOW } }, 'already_released'],
      [{ source: { track: 'ijazah_track' } }, 'not_recitation'],
      [{ source: { status: 'cancelled' } }, 'not_recitation'],
      [{ now: new Date('2026-11-05T16:44:59.999Z') }, 'month_not_ended'],
    ] as const) {
      const world = month(change);
      await expect(world.run()).resolves.toBe(reason);
      expect(world.calls).toEqual([]);
      expect(world.writes).toEqual([]);
    }
  });

  it('a renewal that opened while it waited for the locks: nothing written', async () => {
    const world = month({ renewalsUnderLocks: [renewal('offered')] });
    await expect(world.run()).resolves.toBe('renewal_open');
    expect(world.writes).toEqual([]);
    expect(world.lines).toEqual([]);
  });

  it('a renewal that lapsed unpaid: released on the date; a paid one without a time: at once', async () => {
    const lapsed = month({
      renewals: [{ status: 'cancelled', programmeState: 'closed', slotIds: [SLOT] }],
    });
    await expect(lapsed.run()).resolves.toBe('slot_released');
    expect(lapsed.lines[0]).toMatchObject({ cause: 'renewal_lapsed' });
    const dropped = month({
      now: new Date(addDays(ENDED, 1)),
      times: [SLOT, OTHER_SLOT],
      renewals: [renewal('active')],
    });
    await expect(dropped.run()).resolves.toBe('slot_released');
    expect(dropped.lines[0]).toMatchObject({ cause: 'time_not_carried' });
  });

  it('closes the open time requests with it, one line each', async () => {
    const world = month({ requests: [REQUEST] });
    await world.run();
    expect(world.writes).toContainEqual(['request', REQUEST, 'refused', 'closed_enrollment_ended']);
    expect(world.lines[0]).toEqual({
      enrollmentId: ENROLLMENT,
      requestId: REQUEST,
      reason: 'closed_enrollment_ended',
    });
  });
});
