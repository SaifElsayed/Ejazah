// 003:T129 — a teacher's make-up-only times (SRS DEC-111, FR-PROFILE-4 and FR-PROFILE-9 as amended;
// B-MK's conflict check §2.2, Q-1 (a), Q-7 (a), Q-11 (a)). Over a store in memory that records every
// lock and read in the order the service takes them, so kernel.md's make-up time's row is asserted
// here: every write locks the teacher's account, then `lockKey('teacher-slots', teacherId)`, then
// the teacher's kept make-up times' rows in id order, and reads them again under those locks before
// it decides. What the locks do on Postgres is `tests/db-integrity/makeup-times.spec.ts`'s.
//
// The refusals, each logged as one info line of ids and a reason: a create sharing a minute of the
// week with an active weekly slot or another kept make-up time `SLOT_OVERLAP`; a delete of a time a
// `scheduled` make-up names `CONFLICT` `makeup_time_booked`, one that would leave fewer than
// `makeup_times_minimum` `CONFLICT` `makeup_times_minimum`; another teacher's time, a deleted one or
// none `NOT_FOUND`, before any make-up time's row is locked. The teacher reads no busy reason.
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { MakeupTimeBookings } from './makeup-times.port.js';
import {
  type MakeupTimeRow,
  MakeupTimesService,
  type MakeupTimesStore,
  type NewMakeupTime,
} from './makeup-times.service.js';
import type { SlotRow } from './slots.service.js';

const TEACHER = '0199d0a0-0000-7000-8000-0000000000a1';
const OTHER_TEACHER = '0199d0a0-0000-7000-8000-0000000000a2';
const KEY = 'spec-makeup-key-00000001';
const TX = {} as Transaction;
const REQUESTER = 'male' as RequesterGender;
/** The database's clock under the locks: a Monday in Cairo's winter. */
const CLOCK = new Date('2026-11-30T16:00:00Z');

interface Stored extends MakeupTimeRow {
  readonly teacherUserId: string;
  readonly deletedAt: Date | null;
}

let sequence = 0;
const nextId = () => {
  sequence += 1;
  return `0199d0a0-0000-7000-8000-${String(sequence).padStart(12, '0')}`;
};

function time(values: Partial<Stored> & Pick<Stored, 'dayOfWeek' | 'startTimeLocal'>): Stored {
  return {
    id: nextId(),
    teacherUserId: TEACHER,
    durationMinutes: 60,
    timezone: 'Africa/Cairo',
    createdAt: new Date('2026-10-01T09:00:00Z'),
    deletedAt: null,
    ...values,
  };
}

function slot(values: Partial<SlotRow> & Pick<SlotRow, 'dayOfWeek' | 'startTimeLocal'>): SlotRow {
  return {
    id: nextId(),
    durationMinutes: 60,
    timezone: 'Africa/Cairo',
    isActive: true,
    createdAt: new Date('2026-10-01T09:00:00Z'),
    ...values,
  };
}

function recordingLog() {
  const lines: { readonly at: string; readonly fields: unknown; readonly message: string }[] = [];
  const at =
    (level: string) =>
    (fields: unknown, message: string): void =>
      void lines.push({ at: level, fields, message });
  const log = { info: at('info'), warn: at('warn'), error: at('error') } as unknown as Logger;
  return { log, lines };
}

const LOG = recordingLog().log;

function world(
  options: {
    readonly times?: readonly Stored[];
    readonly slots?: readonly SlotRow[];
    /** The local date of each time's earliest scheduled make-up. */
    readonly booked?: Readonly<Record<string, string>>;
    readonly minimum?: number;
    readonly zone?: string;
    readonly published?: boolean;
    /** 006:T048: the weekly times whose lesson an offer stretched, each with the lesson's length. */
    readonly lessons?: Readonly<Record<string, number>>;
    /** T048's follow-up (3): the weekly times a student holds. */
    readonly inUse?: readonly string[];
  } = {},
) {
  const events: string[] = [];
  const times = new Map((options.times ?? []).map((row) => [row.id, { ...row }]));
  const booked = options.booked ?? {};
  const keyed: unknown[] = [];
  const rowOf = ({ teacherUserId: _t, deletedAt: _d, ...row }: Stored): MakeupTimeRow => row;
  const kept = (teacherUserId: string) =>
    [...times.values()]
      .filter((row) => row.teacherUserId === teacherUserId && row.deletedAt === null)
      .sort((a, b) => (a.id < b.id ? -1 : 1));

  const store: MakeupTimesStore = {
    run: (work) => work(TX),
    lockAccount: async (_tx, userId) => void events.push(`lock account ${userId}`),
    lockTeacherSlots: async (_tx, teacherUserId) =>
      void events.push(`lock key teacher-slots ${teacherUserId}`),
    lockMakeupTimes: async (_tx, ids) => void events.push(`lock make-up times ${ids.join(',')}`),
    isPublished: async (_tx, requester) => {
      events.push(`is published? ${requester}`);
      return options.published ?? false;
    },
    accountTimezone: async () => {
      events.push('read zone');
      return options.zone ?? 'Africa/Cairo';
    },
    clock: async () => {
      events.push('read clock');
      return CLOCK;
    },
    keptMakeupTimesOf: async (_tx, teacherUserId) => {
      events.push('read kept make-up times');
      return kept(teacherUserId).map(rowOf);
    },
    ownsKeptMakeupTime: async (_tx, makeupTimeId, teacherUserId) => {
      events.push(`read owner ${makeupTimeId}`);
      const row = times.get(makeupTimeId);
      return row?.teacherUserId === teacherUserId && row.deletedAt === null;
    },
    // 006:T048: a deactivated time keeps its lessons.
    slotsOf: async () => {
      events.push('read slots');
      return [...(options.slots ?? [])];
    },
    activeSlotsOf: async () => {
      events.push('read active slots');
      return [...(options.slots ?? [])].filter((row) => row.isActive);
    },
    insertMakeupTime: async (_tx, row: NewMakeupTime) => {
      events.push('insert');
      const inserted = time({ ...row, createdAt: CLOCK });
      times.set(inserted.id, inserted);
      return rowOf(inserted);
    },
    softDeleteMakeupTime: async (_tx, makeupTimeId, at) => {
      events.push(`soft-delete ${makeupTimeId}`);
      const row = times.get(makeupTimeId);
      if (row === undefined || row.deletedAt !== null) return false;
      times.set(makeupTimeId, { ...row, deletedAt: at });
      return true;
    },
  };
  const bookings: MakeupTimeBookings = {
    nextBookedOf: async (_tx, ids) => {
      events.push(`booked? ${ids.join(',')}`);
      return new Map(ids.flatMap((id) => (booked[id] === undefined ? [] : [[id, booked[id]]])));
    },
  };
  const settings: SettingsReader = {
    read: async (key, schema) => {
      events.push(`read setting ${key}`);
      if (key !== 'makeup_times_minimum') throw new Error(`no setting ${key} in this world`);
      return schema.parse(options.minimum ?? 2);
    },
  };
  const service = new MakeupTimesService({
    store,
    bookings,
    use: {
      slotInUse: async (_tx, slotId) => (options.inUse ?? []).includes(slotId),
      stretchHeld: async (_tx, reaches) =>
        reaches.some(({ slotId, fromMinutes }) => (options.lessons?.[slotId] ?? 0) >= fromMinutes),
    },
    settings,
    idempotency: {
      run: async (request, effect) => {
        keyed.push(request);
        return effect(TX);
      },
    },
  });
  return { service, events, times, keyed };
}

const refusal = (code: string) => expect.objectContaining({ code });
const conflict = (cause: string) =>
  expect.objectContaining({ code: 'CONFLICT', details: [{ path: 'cause', code: cause }] });

describe('teacher.makeupTimes.create (Q-1 (a), FR-PROFILE-4 as amended)', () => {
  const input = {
    dayOfWeek: 3,
    startTimeLocal: '20:00',
    durationMinutes: 60,
    idempotencyKey: KEY,
  } as const;

  it("stores the teacher's zone at creation and the local start, keyed, and answers it with no booking", async () => {
    const { service, times, keyed } = world({ zone: 'Asia/Riyadh' });
    await expect(service.create(TEACHER, input, LOG)).resolves.toEqual({
      id: expect.any(String),
      dayOfWeek: 3,
      startTimeLocal: '20:00',
      durationMinutes: 60,
      timezone: 'Asia/Riyadh',
      nextBooked: null,
    });
    expect([...times.values()]).toEqual([
      expect.objectContaining({
        teacherUserId: TEACHER,
        dayOfWeek: 3,
        startTimeLocal: '20:00:00',
        durationMinutes: 60,
        timezone: 'Asia/Riyadh',
      }),
    ]);
    expect(keyed).toEqual([
      {
        scope: 'teacher.makeupTimes.create',
        key: KEY,
        actorId: TEACHER,
        input: { dayOfWeek: 3, startTimeLocal: '20:00', durationMinutes: 60 },
      },
    ]);
  });

  it('locks the account, the key, then the kept times in id order, and reads them again under the locks', async () => {
    const a = time({ dayOfWeek: 6, startTimeLocal: '16:00:00' });
    const b = time({ dayOfWeek: 1, startTimeLocal: '16:00:00' });
    const { service, events } = world({ times: [b, a] });
    await service.create(TEACHER, input, LOG);
    expect(events).toEqual([
      `lock account ${TEACHER}`,
      `lock key teacher-slots ${TEACHER}`,
      'read zone',
      'read kept make-up times',
      `lock make-up times ${[a.id, b.id].sort().join(',')}`,
      'read kept make-up times',
      'read active slots',
      'read clock',
      // 006:T048: every weekly time, for the minutes a stretched one holds.
      'read slots',
      'insert',
    ]);
  });

  it('refuses a deactivated weekly time’s minutes while a student holds it, and takes them once free (T048’s follow-up (3))', async () => {
    const closed = slot({
      dayOfWeek: 3,
      startTimeLocal: '20:30:00',
      durationMinutes: 30,
      isActive: false,
    });
    const { log, lines } = recordingLog();
    const held = world({ slots: [closed], inUse: [closed.id] });
    await expect(held.service.create(TEACHER, input, log)).rejects.toMatchObject({
      code: 'SLOT_OVERLAP',
      details: [{ path: 'cause', code: 'overlaps_time_in_use' }],
    });
    expect(held.times.size).toBe(0);
    expect(lines).toEqual([
      {
        at: 'info',
        fields: {
          teacherUserId: TEACHER,
          slotId: closed.id,
          errorCode: 'SLOT_OVERLAP',
          reason: 'overlaps_time_in_use',
        },
        message: 'A make-up time was refused',
      },
    ]);
    const free = world({ slots: [closed] });
    await free.service.create(TEACHER, input, LOG);
    expect(free.times.size).toBe(1);
  });

  it('refuses SLOT_OVERLAP over an active weekly slot, writes nothing and logs one line', async () => {
    const weekly = slot({ dayOfWeek: 3, startTimeLocal: '20:30:00', durationMinutes: 30 });
    const { log, lines } = recordingLog();
    const { service, times, events } = world({ slots: [weekly] });
    await expect(service.create(TEACHER, input, log)).rejects.toEqual(refusal('SLOT_OVERLAP'));
    expect(times.size).toBe(0);
    expect(events).not.toContain('insert');
    expect(lines).toEqual([
      {
        at: 'info',
        fields: {
          teacherUserId: TEACHER,
          slotId: weekly.id,
          errorCode: 'SLOT_OVERLAP',
          reason: 'overlaps_weekly_slot',
        },
        message: 'A make-up time was refused',
      },
    ]);
  });

  // 006:T048 (R4; SRS DEC-139; FR-799): Wednesday 19:30 for 30 minutes, its lesson an hour.
  it.each([true, false])(
    'refuses SLOT_OVERLAP over a stretched weekly time’s minutes (the time active: %s), and logs one line',
    async (isActive) => {
      const weekly = slot({
        dayOfWeek: 3,
        startTimeLocal: '19:30:00',
        durationMinutes: 30,
        isActive,
      });
      const { log, lines } = recordingLog();
      const { service, times } = world({ slots: [weekly], lessons: { [weekly.id]: 60 } });
      await expect(service.create(TEACHER, input, log)).rejects.toEqual(refusal('SLOT_OVERLAP'));
      expect(times.size).toBe(0);
      expect(lines).toEqual([
        {
          at: 'info',
          fields: {
            teacherUserId: TEACHER,
            errorCode: 'SLOT_OVERLAP',
            reason: 'overlaps_stretched_time',
          },
          message: 'A make-up time was refused',
        },
      ]);
      await expect(world({ slots: [weekly] }).service.create(TEACHER, input, LOG)).resolves.toEqual(
        expect.objectContaining({ startTimeLocal: '20:00' }),
      );
    },
  );

  it('refuses SLOT_OVERLAP over another kept make-up time, across midnight, and logs it', async () => {
    const saturday = time({ dayOfWeek: 6, startTimeLocal: '23:30:00' });
    const { log, lines } = recordingLog();
    const { service, times } = world({ times: [saturday] });
    await expect(
      service.create(
        TEACHER,
        { dayOfWeek: 0, startTimeLocal: '00:00', durationMinutes: 30, idempotencyKey: KEY },
        log,
      ),
    ).rejects.toEqual(refusal('SLOT_OVERLAP'));
    expect(times.size).toBe(1);
    expect(lines).toEqual([
      {
        at: 'info',
        fields: {
          teacherUserId: TEACHER,
          makeupTimeId: saturday.id,
          errorCode: 'SLOT_OVERLAP',
          reason: 'overlaps_makeup_time',
        },
        message: 'A make-up time was refused',
      },
    ]);
  });

  it('takes a time ending where a slot starts, and ignores an inactive slot, a deleted time and another teacher’s', async () => {
    const { service, times } = world({
      slots: [
        slot({ dayOfWeek: 3, startTimeLocal: '21:00:00' }),
        slot({ dayOfWeek: 3, startTimeLocal: '20:00:00', isActive: false }),
      ],
      times: [
        time({ dayOfWeek: 3, startTimeLocal: '20:00:00', deletedAt: CLOCK }),
        time({ dayOfWeek: 3, startTimeLocal: '20:00:00', teacherUserId: OTHER_TEACHER }),
      ],
    });
    await expect(service.create(TEACHER, input, LOG)).resolves.toMatchObject({ nextBooked: null });
    expect(times.size).toBe(3);
  });

  it('needs no minimum to add a time: the first one is taken', async () => {
    await expect(world({ minimum: 7 }).service.create(TEACHER, input, LOG)).resolves.toMatchObject({
      dayOfWeek: 3,
    });
  });
});

describe('teacher.makeupTimes.delete (Q-11 (a))', () => {
  it('soft-deletes a free time above the minimum at the database’s clock, after the locks and the re-reads', async () => {
    const a = time({ dayOfWeek: 1, startTimeLocal: '16:00:00' });
    const b = time({ dayOfWeek: 3, startTimeLocal: '20:00:00' });
    const c = time({ dayOfWeek: 6, startTimeLocal: '16:00:00' });
    const { service, events, times } = world({ times: [a, b, c] });
    await expect(service.delete(TEACHER, { id: b.id }, LOG)).resolves.toEqual({});
    expect(times.get(b.id)?.deletedAt).toEqual(CLOCK);
    expect(events).toEqual([
      `lock account ${TEACHER}`,
      `lock key teacher-slots ${TEACHER}`,
      `read owner ${b.id}`,
      'read kept make-up times',
      `lock make-up times ${[a.id, b.id, c.id].sort().join(',')}`,
      'read kept make-up times',
      `booked? ${b.id}`,
      'read setting makeup_times_minimum',
      'read active slots',
      'read clock',
      `soft-delete ${b.id}`,
    ]);
  });

  it('refuses CONFLICT makeup_time_booked while a scheduled make-up names the time, writes nothing and logs one line', async () => {
    const a = time({ dayOfWeek: 1, startTimeLocal: '16:00:00' });
    const b = time({ dayOfWeek: 3, startTimeLocal: '20:00:00' });
    const c = time({ dayOfWeek: 6, startTimeLocal: '16:00:00' });
    const { log, lines } = recordingLog();
    const { service, times, events } = world({
      times: [a, b, c],
      booked: { [b.id]: '2026-12-02' },
    });
    await expect(service.delete(TEACHER, { id: b.id }, log)).rejects.toEqual(
      conflict('makeup_time_booked'),
    );
    expect(times.get(b.id)?.deletedAt).toBeNull();
    expect(events).not.toContain(`soft-delete ${b.id}`);
    expect(lines).toEqual([
      {
        at: 'info',
        fields: {
          teacherUserId: TEACHER,
          makeupTimeId: b.id,
          errorCode: 'CONFLICT',
          reason: 'makeup_time_booked',
        },
        message: 'A make-up time was refused',
      },
    ]);
  });

  it('refuses CONFLICT makeup_times_minimum when fewer than the minimum would stay, and logs one line', async () => {
    const a = time({ dayOfWeek: 1, startTimeLocal: '16:00:00' });
    const b = time({ dayOfWeek: 3, startTimeLocal: '20:00:00' });
    const { log, lines } = recordingLog();
    const { service, times } = world({ times: [a, b] });
    await expect(service.delete(TEACHER, { id: a.id }, log)).rejects.toEqual(
      conflict('makeup_times_minimum'),
    );
    expect(times.get(a.id)?.deletedAt).toBeNull();
    expect(lines).toEqual([
      {
        at: 'info',
        fields: {
          teacherUserId: TEACHER,
          makeupTimeId: a.id,
          errorCode: 'CONFLICT',
          reason: 'makeup_times_minimum',
        },
        message: 'A make-up time was refused',
      },
    ]);
  });

  it('counts the minimum as the setting is: with 3 kept and a minimum of 3 the delete is refused, of 2 it is taken', async () => {
    const kept = () => [
      time({ dayOfWeek: 1, startTimeLocal: '16:00:00' }),
      time({ dayOfWeek: 3, startTimeLocal: '20:00:00' }),
      time({ dayOfWeek: 6, startTimeLocal: '16:00:00' }),
    ];
    const three = kept();
    await expect(
      world({ times: three, minimum: 3 }).service.delete(TEACHER, { id: three[0]?.id ?? '' }, LOG),
    ).rejects.toEqual(conflict('makeup_times_minimum'));
    const two = kept();
    await expect(
      world({ times: two, minimum: 2 }).service.delete(TEACHER, { id: two[0]?.id ?? '' }, LOG),
    ).resolves.toEqual({});
  });

  // 003:T156 (SRS DEC-195): the minimum is kept for each open weekly time by its own length.
  it('refuses CONFLICT makeup_times_for_weekly where an open weekly time would lose its minimum of long enough ones', async () => {
    const long = time({ dayOfWeek: 1, startTimeLocal: '16:00:00' });
    const long2 = time({ dayOfWeek: 3, startTimeLocal: '20:00:00' });
    const short = time({ dayOfWeek: 6, startTimeLocal: '16:00:00', durationMinutes: 30 });
    const weekly = slot({ dayOfWeek: 0, startTimeLocal: '09:00:00', durationMinutes: 45 });
    const { log, lines } = recordingLog();
    const { service, times } = world({ times: [long, long2, short], slots: [weekly] });
    await expect(service.delete(TEACHER, { id: long.id }, log)).rejects.toEqual(
      conflict('makeup_times_for_weekly'),
    );
    expect(times.get(long.id)?.deletedAt).toBeNull();
    expect(lines.map(({ fields }) => fields)).toEqual([
      {
        teacherUserId: TEACHER,
        makeupTimeId: long.id,
        slotId: weekly.id,
        errorCode: 'CONFLICT',
        reason: 'makeup_times_for_weekly',
      },
    ]);
    // The short one serves no 45-minute time: deleted.
    await expect(service.delete(TEACHER, { id: short.id }, LOG)).resolves.toEqual({});
  });

  it('a weekly time with too few long enough already blocks no deletion', async () => {
    const kept = [
      time({ dayOfWeek: 1, startTimeLocal: '16:00:00' }),
      time({ dayOfWeek: 3, startTimeLocal: '20:00:00', durationMinutes: 45 }),
      time({ dayOfWeek: 6, startTimeLocal: '16:00:00', durationMinutes: 45 }),
    ];
    const { service } = world({
      times: kept,
      slots: [slot({ dayOfWeek: 0, startTimeLocal: '09:00:00', durationMinutes: 60 })],
    });
    await expect(service.delete(TEACHER, { id: kept[0]?.id ?? '' }, LOG)).resolves.toEqual({});
  });

  it("answers another teacher's time, a deleted one and an unknown id NOT_FOUND, locking no make-up time", async () => {
    const theirs = time({
      dayOfWeek: 3,
      startTimeLocal: '20:00:00',
      teacherUserId: OTHER_TEACHER,
    });
    const gone = time({ dayOfWeek: 2, startTimeLocal: '20:00:00', deletedAt: CLOCK });
    for (const id of [theirs.id, gone.id, '0199d0a0-0000-7000-8000-00000000ffff']) {
      const { log, lines } = recordingLog();
      const { service, events } = world({ times: [theirs, gone] });
      await expect(service.delete(TEACHER, { id }, log)).rejects.toEqual(refusal('NOT_FOUND'));
      expect(events).toEqual([
        `lock account ${TEACHER}`,
        `lock key teacher-slots ${TEACHER}`,
        `read owner ${id}`,
      ]);
      expect(lines).toEqual([
        {
          at: 'info',
          fields: {
            teacherUserId: TEACHER,
            makeupTimeId: id,
            errorCode: 'NOT_FOUND',
            reason: 'not_found',
          },
          message: 'A make-up time was refused',
        },
      ]);
    }
  });
});

describe('teacher.makeupTimes.list', () => {
  it('answers the kept times with their next booked date, the minimum and published, taking no lock', async () => {
    const a = time({ dayOfWeek: 1, startTimeLocal: '16:00:00', durationMinutes: 30 });
    const b = time({ dayOfWeek: 3, startTimeLocal: '20:00:00' });
    const gone = time({ dayOfWeek: 4, startTimeLocal: '20:00:00', deletedAt: CLOCK });
    const { service, events } = world({
      times: [a, b, gone],
      booked: { [b.id]: '2026-12-02' },
      minimum: 3,
      published: true,
    });
    await expect(service.list(TEACHER, REQUESTER)).resolves.toEqual({
      times: [
        {
          id: a.id,
          dayOfWeek: 1,
          startTimeLocal: '16:00',
          durationMinutes: 30,
          timezone: 'Africa/Cairo',
          nextBooked: null,
        },
        {
          id: b.id,
          dayOfWeek: 3,
          startTimeLocal: '20:00',
          durationMinutes: 60,
          timezone: 'Africa/Cairo',
          nextBooked: '2026-12-02',
        },
      ],
      minimum: 3,
      published: true,
    });
    expect(events.filter((event) => event.startsWith('lock'))).toEqual([]);
  });

  it('answers an empty week with the minimum, so the screen can warn', async () => {
    await expect(world().service.list(TEACHER, REQUESTER)).resolves.toEqual({
      times: [],
      minimum: 2,
      published: false,
    });
  });
});
