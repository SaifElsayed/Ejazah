// T019 — a teacher's weekly slots (app-surface.md "`teacher.slots` — catalog"; R-206, R-207,
// FR-313, FR-317, FR-318, M3). Over a store in memory that records every lock and read in the order
// the service takes them, so the lock order of T005 and the note under T019 is asserted here: create
// locks the account, then `lockKey('teacher-slots', teacherId)`, then reads; update locks the
// account, then the key, then the slot's row, then asks whether the slot is in use and reads the
// others. What the locks do on Postgres is `tests/db-integrity/teacher-slots.spec.ts`'s. The list
// carries `published` as the visibility predicate answers it through identity's entry, asked with
// the session's gender, as `teacher.packages.list` does (T069, FR-315).
//
// 003:T129 (SRS DEC-111; Q-7 (a), Q-11 (a)): `create` reads `makeup_times_minimum` and the teacher's
// kept make-up times under the key, and refuses `CONFLICT` `makeup_times_required` while fewer are
// kept, writing nothing; a create, a move or a reactivation onto a kept make-up time is refused
// `SLOT_OVERLAP` as one onto a slot is. Each new refusal logs one info line of ids and a reason.
// Every world keeps two make-up times by default, on Friday, a day no other case uses.
import type { SlotsUpdateInput } from '@ijazah/contracts';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { CatalogUse } from './catalog-use.port.js';
import type { MakeupTimeRow } from './makeup-times.service.js';
import {
  type NewSlot,
  reachesInto,
  type SlotBooking,
  type SlotReach,
  type SlotRow,
  SlotsService,
  type SlotsStore,
} from './slots.service.js';

const TEACHER = '0199d0a0-0000-7000-8000-0000000000a1';
const OTHER_TEACHER = '0199d0a0-0000-7000-8000-0000000000a2';
const KEY = 'spec-slot-key-00000001';
const TX = {} as Transaction;
// The session's gender, the teacher's own.
const REQUESTER = 'female' as RequesterGender;

/** A Saturday in Cairo's winter, and a Tuesday in its summer (weekly-zone.spec.ts in packages/time). */
const WINTER = new Date('2026-11-07T10:00:00Z');
const SUMMER = new Date('2026-07-07T10:00:00Z');

interface Stored extends SlotRow {
  readonly teacherUserId: string;
}

let sequence = 0;
function stored(values: Partial<Stored> & Pick<Stored, 'dayOfWeek' | 'startTimeLocal'>): Stored {
  sequence += 1;
  return {
    id: `0199d0a0-0000-7000-8000-${String(sequence).padStart(12, '0')}`,
    teacherUserId: TEACHER,
    durationMinutes: 60,
    timezone: 'Africa/Cairo',
    isActive: true,
    createdAt: new Date('2026-10-01T09:00:00Z'),
    ...values,
  };
}

/** A kept make-up time of `TEACHER`, Cairo, an hour unless given. */
function keptTime(
  values: Partial<MakeupTimeRow> & Pick<MakeupTimeRow, 'dayOfWeek' | 'startTimeLocal'>,
): MakeupTimeRow {
  sequence += 1;
  return {
    id: `0199d0a0-0000-7000-8000-${String(sequence).padStart(12, '0')}`,
    durationMinutes: 60,
    timezone: 'Africa/Cairo',
    createdAt: new Date('2026-10-01T09:00:00Z'),
    ...values,
  };
}

/** Two kept make-up times on Friday morning: the minimum of 2, met. */
const TWO_TIMES = [
  keptTime({ dayOfWeek: 5, startTimeLocal: '05:00:00' }),
  keptTime({ dayOfWeek: 5, startTimeLocal: '06:00:00' }),
];

/** A logger recording each info line as its object and message. */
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
    readonly slots?: readonly Stored[];
    readonly zones?: Readonly<Record<string, string>>;
    readonly inUse?: readonly string[];
    readonly now?: Date;
    /** `teacherId:gender` of each teacher the predicate shows to a student of that gender. */
    readonly published?: readonly string[];
    /** 003:T129: `TEACHER`'s kept make-up times, two by default. */
    readonly makeupTimes?: readonly MakeupTimeRow[];
    /** 003:T129: `makeup_times_minimum`, 2 by default (the seed's). */
    readonly minimum?: number;
    /** Q-h1 (§H 66 (1)): the time requests awaiting an answer that propose a slot, by slot. */
    readonly requestHolds?: ReadonlyMap<string, { readonly until: Date | null }>;
    /** 002:T245: booking's answer, by the slot. */
    readonly bookings?: ReadonlyMap<string, SlotBooking>;
    /** 006:T048: the weekly times whose lesson an offer stretched, each with the lesson's length. */
    readonly lessons?: Readonly<Record<string, number>>;
  } = {},
) {
  const events: string[] = [];
  const makeupTimes = options.makeupTimes ?? TWO_TIMES;
  const settings: SettingsReader = {
    read: async (key, schema) => {
      events.push(`read setting ${key}`);
      if (key !== 'makeup_times_minimum') throw new Error(`no setting ${key} in this world`);
      return schema.parse(options.minimum ?? 2);
    },
  };
  const slots = new Map((options.slots ?? []).map((slot) => [slot.id, { ...slot }]));
  const zones = options.zones ?? { [TEACHER]: 'Africa/Cairo', [OTHER_TEACHER]: 'Africa/Cairo' };
  const inUse = new Set(options.inUse ?? []);
  const published = new Set(options.published ?? []);
  const keyed: unknown[] = [];
  const rowOf = ({ teacherUserId: _owner, ...row }: Stored): SlotRow => row;

  const store: SlotsStore = {
    run: (work) => work(TX),
    lockAccount: async (_tx, userId) => {
      events.push(`lock account ${userId}`);
    },
    lockTeacherSlots: async (_tx, teacherUserId) => {
      events.push(`lock key teacher-slots ${teacherUserId}`);
    },
    lockSlot: async (_tx, slotId) => {
      events.push(`lock slot ${slotId}`);
    },
    isPublished: async (_tx, requester, teacherUserId) => {
      events.push(`is published? ${requester}`);
      return published.has(`${teacherUserId}:${requester}`);
    },
    accountTimezone: async (_tx, userId) => {
      events.push('read zone');
      return zones[userId] ?? null;
    },
    ownsSlot: async (_tx, slotId, teacherUserId) => {
      events.push(`read owner ${slotId}`);
      return slots.get(slotId)?.teacherUserId === teacherUserId;
    },
    readSlot: async (_tx, slotId) => {
      events.push(`read slot ${slotId}`);
      const slot = slots.get(slotId);
      return slot === undefined ? null : rowOf(slot);
    },
    slotsOf: async (_tx, teacherUserId) => {
      events.push('read slots');
      return [...slots.values()].filter((slot) => slot.teacherUserId === teacherUserId).map(rowOf);
    },
    activeSlotsOf: async (_tx, teacherUserId) => {
      events.push('read active slots');
      return [...slots.values()]
        .filter((slot) => slot.teacherUserId === teacherUserId && slot.isActive)
        .map(rowOf);
    },
    insertSlot: async (_tx, row: NewSlot) => {
      events.push('insert');
      const slot = stored({ ...row, createdAt: options.now ?? WINTER });
      slots.set(slot.id, slot);
      return rowOf(slot);
    },
    updateSlot: async (_tx, slotId, change) => {
      events.push(`update ${slotId}`);
      const slot = slots.get(slotId);
      if (slot === undefined) throw new Error('no such slot');
      const next = { ...slot, ...change };
      slots.set(slotId, next);
      return rowOf(next);
    },
    keptMakeupTimesOf: async (_tx, teacherUserId) => {
      events.push('read kept make-up times');
      return teacherUserId === TEACHER ? [...makeupTimes] : [];
    },
    // 006:T028 (rule d): the student's name on a renewal's hold; no renewal here.
    displayNamesOf: async () => new Map(),
  };
  const use: Omit<CatalogUse, 'stretchHeld'> = {
    slotInUse: async (_tx, slotId) => {
      events.push(`in use? ${slotId}`);
      return inUse.has(slotId);
    },
    packageHasEnrollment: async () => {
      throw new Error('not asked by slots');
    },
    packageEnrollmentCounts: async () => {
      throw new Error('not asked by slots');
    },
    // 006:T028 (rule d): no renewal holds a slot here (`recitation-renewal.spec.ts` has one).
    openRenewalOnSlot: async () => null,
    // Q-h1 (§H 66 (1)): one question for the list's slots.
    requestHoldsOf: async (_tx, slotIds) => {
      events.push(`request holds? ${slotIds.join(',')}`);
      return new Map(
        [...(options.requestHolds ?? new Map())].filter(([slotId]) => slotIds.includes(slotId)),
      );
    },
    // 002:T245: one question for the list's slots too.
    bookingsOf: async (_tx, slotIds) => {
      events.push(`bookings? ${slotIds.join(',')}`);
      return options.bookings ?? new Map();
    },
  };
  // 006:T048: booking's answer: a lesson on the slot at least as long as the reach asks.
  const stretchHeld = async (_tx: Transaction, reaches: readonly SlotReach[]) =>
    reaches.some(({ slotId, fromMinutes }) => (options.lessons?.[slotId] ?? 0) >= fromMinutes);
  const service = new SlotsService({
    store,
    use: { ...use, stretchHeld },
    idempotency: {
      run: async (request, effect) => {
        keyed.push(request);
        return effect(TX);
      },
    },
    settings,
    now: () => options.now ?? WINTER,
  });
  return { service, events, slots, keyed };
}

const refusal = (code: string) => expect.objectContaining({ code });

/** `CONFLICT` with `details.cause` `cause` (Q-11 (a)). */
const conflict = (cause: string) =>
  expect.objectContaining({ code: 'CONFLICT', details: [{ path: 'cause', code: cause }] });

describe('teacher.slots.create and the make-up times (003:T129; Q-7 (a), Q-11 (a))', () => {
  const input = {
    dayOfWeek: 2,
    startTimeLocal: '09:00',
    durationMinutes: 45,
    idempotencyKey: KEY,
  } as const;

  it('refuses CONFLICT makeup_times_required while fewer than the minimum are kept, writes nothing and logs one line', async () => {
    const { log, lines } = recordingLog();
    const { service, events, slots } = world({ makeupTimes: TWO_TIMES.slice(0, 1) });
    await expect(service.create(TEACHER, input, log)).rejects.toEqual(
      conflict('makeup_times_required'),
    );
    expect(events).not.toContain('insert');
    expect(slots.size).toBe(0);
    expect(lines).toEqual([
      {
        at: 'info',
        fields: { teacherUserId: TEACHER, errorCode: 'CONFLICT', reason: 'makeup_times_required' },
        message: 'A weekly slot was refused',
      },
    ]);
  });

  it('refuses with none kept, and with a minimum of 3 over two', async () => {
    await expect(world({ makeupTimes: [] }).service.create(TEACHER, input, LOG)).rejects.toEqual(
      conflict('makeup_times_required'),
    );
    await expect(world({ minimum: 3 }).service.create(TEACHER, input, LOG)).rejects.toEqual(
      conflict('makeup_times_required'),
    );
  });

  // 003:T156 (SRS DEC-195): a make-up time shorter than the new time does not count.
  it.each([
    [30, [30, 30], 'taken'],
    [45, [45, 60], 'taken'],
    [45, [30, 60], 'refused'],
    [60, [45, 45, 60], 'refused'],
    [60, [60, 60, 30], 'taken'],
  ] as const)(
    'a %i-minute time over make-up times of %j minutes is %s',
    async (length, kept, is) => {
      const { log, lines } = recordingLog();
      const { service, slots } = world({
        makeupTimes: kept.map((durationMinutes, at) =>
          keptTime({ dayOfWeek: 5, startTimeLocal: `0${String(at + 1)}:00:00`, durationMinutes }),
        ),
      });
      const asked = service.create(TEACHER, { ...input, durationMinutes: length }, log);
      if (is === 'taken') {
        await expect(asked).resolves.toMatchObject({ durationMinutes: length });
        return;
      }
      await expect(asked).rejects.toEqual(conflict('makeup_times_required'));
      expect(slots.size).toBe(0);
      expect(lines.map(({ fields }) => fields)).toEqual([
        { teacherUserId: TEACHER, errorCode: 'CONFLICT', reason: 'makeup_times_required' },
      ]);
    },
  );

  it('takes the slot at exactly the minimum', async () => {
    await expect(world({ minimum: 2 }).service.create(TEACHER, input, LOG)).resolves.toMatchObject({
      state: 'free',
    });
  });

  it('reads the minimum and the kept make-up times under the account and the key, before the slots', async () => {
    const { service, events } = world();
    await service.create(TEACHER, input, LOG);
    expect(events).toEqual([
      `lock account ${TEACHER}`,
      `lock key teacher-slots ${TEACHER}`,
      'read zone',
      'read setting makeup_times_minimum',
      'read kept make-up times',
      'read active slots',
      // 006:T048: every weekly time, for the minutes a stretched one holds.
      'read slots',
      'insert',
    ]);
  });

  it('refuses SLOT_OVERLAP over a kept make-up time, writes nothing and logs one line', async () => {
    const { log, lines } = recordingLog();
    const { service, slots } = world();
    // Friday 04:45 for 30 meets the make-up time at Friday 05:00.
    await expect(
      service.create(
        TEACHER,
        { dayOfWeek: 5, startTimeLocal: '04:45', durationMinutes: 30, idempotencyKey: KEY },
        log,
      ),
    ).rejects.toEqual(refusal('SLOT_OVERLAP'));
    expect(slots.size).toBe(0);
    expect(lines).toEqual([
      {
        at: 'info',
        fields: {
          teacherUserId: TEACHER,
          makeupTimeId: TWO_TIMES[0]?.id,
          errorCode: 'SLOT_OVERLAP',
          reason: 'overlaps_makeup_time',
        },
        message: 'A weekly slot was refused',
      },
    ]);
  });

  it('takes a slot that ends where a make-up time starts', async () => {
    await expect(
      world().service.create(
        TEACHER,
        { dayOfWeek: 5, startTimeLocal: '04:30', durationMinutes: 30, idempotencyKey: KEY },
        LOG,
      ),
    ).resolves.toMatchObject({ state: 'free' });
  });

  it('refuses moving or reactivating a slot onto a kept make-up time (SLOT_OVERLAP)', async () => {
    const slot = stored({ dayOfWeek: 3, startTimeLocal: '09:00:00' });
    const { service, slots } = world({ slots: [slot] });
    await expect(
      service.update(TEACHER, { slotId: slot.id, dayOfWeek: 5, startTimeLocal: '05:15' }, LOG),
    ).rejects.toEqual(refusal('SLOT_OVERLAP'));
    expect(slots.get(slot.id)).toEqual(slot);
    const inactive = stored({ dayOfWeek: 5, startTimeLocal: '06:00:00', isActive: false });
    const second = world({ slots: [inactive] });
    await expect(
      second.service.update(TEACHER, { slotId: inactive.id, isActive: true }, LOG),
    ).rejects.toEqual(refusal('SLOT_OVERLAP'));
    expect(second.slots.get(inactive.id)?.isActive).toBe(false);
  });
});

// 003:T156 as extended (the owner's «موافق عالكل», 2026-12-24; SRS DEC-195).
describe('teacher.slots.update and the make-up times (003:T156)', () => {
  const SHORT_TIMES = TWO_TIMES.map((time) => ({ ...time, durationMinutes: 30 }));
  const half = (values: Partial<Stored> = {}) =>
    stored({ dayOfWeek: 2, startTimeLocal: '09:00:00', durationMinutes: 30, ...values });

  it.each([
    [
      'opening a closed hour again',
      half({ durationMinutes: 60, isActive: false }),
      { isActive: true },
    ],
    ['making an open time longer', half(), { durationMinutes: 60 as const }],
    [
      'opening one again longer',
      half({ isActive: false }),
      { isActive: true, durationMinutes: 45 as const },
    ],
  ])(
    'refuses %s while fewer than the minimum are as long, writes nothing and logs one line',
    async (_name, slot, change) => {
      const { service, events } = world({ slots: [slot], makeupTimes: SHORT_TIMES });
      const { log, lines } = recordingLog();
      await expect(service.update(TEACHER, { slotId: slot.id, ...change }, log)).rejects.toEqual(
        conflict('makeup_times_required'),
      );
      expect(events.filter((event) => event.startsWith('update'))).toEqual([]);
      expect(lines.map(({ fields }) => fields)).toEqual([
        {
          teacherUserId: TEACHER,
          slotId: slot.id,
          errorCode: 'CONFLICT',
          reason: 'makeup_times_required',
        },
      ]);
    },
  );

  it.each([
    ['moving an open hour', half({ durationMinutes: 60 }), { startTimeLocal: '12:00' }],
    ['making it shorter', half({ durationMinutes: 60 }), { durationMinutes: 45 as const }],
    ['closing it', half({ durationMinutes: 60 }), { isActive: false }],
    [
      'making a closed one longer, still closed',
      half({ isActive: false }),
      { durationMinutes: 60 as const },
    ],
    ['opening one again as long as they are', half({ isActive: false }), { isActive: true }],
  ])('takes %s', async (_name, slot, change) => {
    const { service } = world({ slots: [slot], makeupTimes: SHORT_TIMES });
    await expect(
      service.update(TEACHER, { slotId: slot.id, ...change }, LOG),
    ).resolves.toMatchObject(change);
  });
});

describe('teacher.slots.create (FR-313, FR-317, R-206)', () => {
  it("stores the teacher's zone at creation and the local start, and answers the slot free", async () => {
    const { service, slots, keyed } = world({ zones: { [TEACHER]: 'Asia/Riyadh' } });
    const slot = await service.create(
      TEACHER,
      {
        dayOfWeek: 0,
        startTimeLocal: '23:30',
        durationMinutes: 60,
        idempotencyKey: KEY,
      },
      LOG,
    );
    expect(slot).toEqual({
      id: expect.any(String),
      dayOfWeek: 0,
      startTimeLocal: '23:30',
      durationMinutes: 60,
      timezone: 'Asia/Riyadh',
      isActive: true,
      state: 'free',
    });
    expect([...slots.values()]).toEqual([
      expect.objectContaining({
        teacherUserId: TEACHER,
        dayOfWeek: 0,
        startTimeLocal: '23:30:00',
        timezone: 'Asia/Riyadh',
        isActive: true,
      }),
    ]);
    expect(keyed).toEqual([
      {
        scope: 'teacher.slots.create',
        key: KEY,
        actorId: TEACHER,
        input: { dayOfWeek: 0, startTimeLocal: '23:30', durationMinutes: 60 },
      },
    ]);
  });

  it('locks the account, then the teacher-slots key, and only then reads (T005, the note under T019)', async () => {
    const { service, events } = world();
    await service.create(
      TEACHER,
      {
        dayOfWeek: 2,
        startTimeLocal: '09:00',
        durationMinutes: 45,
        idempotencyKey: KEY,
      },
      LOG,
    );
    expect(events).toEqual([
      `lock account ${TEACHER}`,
      `lock key teacher-slots ${TEACHER}`,
      'read zone',
      // 003:T129: the minimum and the kept make-up times, under the same locks.
      'read setting makeup_times_minimum',
      'read kept make-up times',
      'read active slots',
      'read slots',
      'insert',
    ]);
  });

  it('refuses Monday 00:00 against Sunday 23:30 for 60, across midnight, and writes nothing', async () => {
    const sunday = stored({ dayOfWeek: 0, startTimeLocal: '23:30:00', durationMinutes: 60 });
    const { service, events, slots } = world({ slots: [sunday] });
    await expect(
      service.create(
        TEACHER,
        {
          dayOfWeek: 1,
          startTimeLocal: '00:00',
          durationMinutes: 30,
          idempotencyKey: KEY,
        },
        LOG,
      ),
    ).rejects.toEqual(refusal('SLOT_OVERLAP'));
    expect(events).not.toContain('insert');
    expect(slots.size).toBe(1);
  });

  it("refuses Sunday 00:00 against Saturday 23:30 for 60, Saturday's end wrapping to Sunday", async () => {
    const saturday = stored({ dayOfWeek: 6, startTimeLocal: '23:30:00', durationMinutes: 60 });
    const { service } = world({ slots: [saturday] });
    await expect(
      service.create(
        TEACHER,
        {
          dayOfWeek: 0,
          startTimeLocal: '00:00',
          durationMinutes: 30,
          idempotencyKey: KEY,
        },
        LOG,
      ),
    ).rejects.toEqual(refusal('SLOT_OVERLAP'));
  });

  it('takes a slot that ends where another starts, and ignores an inactive slot and another teacher’s', async () => {
    const { service, slots } = world({
      slots: [
        stored({ dayOfWeek: 1, startTimeLocal: '00:00:00', durationMinutes: 30 }),
        stored({ dayOfWeek: 0, startTimeLocal: '23:00:00', isActive: false }),
        stored({ dayOfWeek: 0, startTimeLocal: '23:00:00', teacherUserId: OTHER_TEACHER }),
      ],
    });
    await service.create(
      TEACHER,
      {
        dayOfWeek: 0,
        startTimeLocal: '23:30',
        durationMinutes: 30,
        idempotencyKey: KEY,
      },
      LOG,
    );
    expect(slots.size).toBe(4);
  });

  it("compares a slot of an older zone in the new slot's zone for the week of the save (R-206)", async () => {
    // Riyadh Monday 10:00 for 60 is Cairo 09:00 to 10:00 in winter and 10:00 to 11:00 in summer.
    const riyadh = stored({ dayOfWeek: 1, startTimeLocal: '10:00:00', timezone: 'Asia/Riyadh' });
    const input = {
      dayOfWeek: 1,
      startTimeLocal: '09:30',
      durationMinutes: 30,
      idempotencyKey: KEY,
    } as const;
    await expect(world({ slots: [riyadh] }).service.create(TEACHER, input, LOG)).rejects.toEqual(
      refusal('SLOT_OVERLAP'),
    );
    await expect(
      world({ slots: [riyadh], now: SUMMER }).service.create(TEACHER, input, LOG),
    ).resolves.toMatchObject({ timezone: 'Africa/Cairo', state: 'free' });
  });
});

describe('teacher.slots.update (FR-314, FR-317, FR-318, R-207, M3)', () => {
  it("answers another teacher's slot NOT_FOUND, takes no lock on it and writes nothing (M3)", async () => {
    const theirs = stored({
      dayOfWeek: 3,
      startTimeLocal: '09:00:00',
      teacherUserId: OTHER_TEACHER,
    });
    const { service, events, slots } = world({ slots: [theirs] });
    await expect(
      service.update(TEACHER, { slotId: theirs.id, isActive: false }, LOG),
    ).rejects.toEqual(refusal('NOT_FOUND'));
    expect(events).toEqual([
      `lock account ${TEACHER}`,
      `lock key teacher-slots ${TEACHER}`,
      `read owner ${theirs.id}`,
    ]);
    expect(slots.get(theirs.id)).toEqual(theirs);
  });

  it('answers a slot id nobody has NOT_FOUND', async () => {
    const { service } = world();
    await expect(
      service.update(
        TEACHER,
        { slotId: '0199d0a0-0000-7000-8000-00000000ffff', isActive: true },
        LOG,
      ),
    ).rejects.toEqual(refusal('NOT_FOUND'));
  });

  it('refuses the day, the start or the length of a slot in use, after its locks, and writes nothing', async () => {
    const slot = stored({ dayOfWeek: 3, startTimeLocal: '09:00:00' });
    const changes: readonly Omit<SlotsUpdateInput, 'slotId'>[] = [
      { dayOfWeek: 4 },
      { startTimeLocal: '10:00' },
      { durationMinutes: 30 },
    ];
    for (const change of changes) {
      const { service, events, slots } = world({ slots: [slot], inUse: [slot.id] });
      await expect(service.update(TEACHER, { slotId: slot.id, ...change }, LOG)).rejects.toEqual(
        refusal('SLOT_IN_USE'),
      );
      expect(events).toEqual([
        `lock account ${TEACHER}`,
        `lock key teacher-slots ${TEACHER}`,
        `read owner ${slot.id}`,
        `lock slot ${slot.id}`,
        `read slot ${slot.id}`,
        `in use? ${slot.id}`,
      ]);
      expect(slots.get(slot.id)).toEqual(slot);
    }
  });

  it('takes the same day, start and length of a slot in use, which changes nothing', async () => {
    const slot = stored({ dayOfWeek: 3, startTimeLocal: '09:00:00' });
    const { service } = world({ slots: [slot], inUse: [slot.id] });
    await expect(
      service.update(
        TEACHER,
        {
          slotId: slot.id,
          dayOfWeek: 3,
          startTimeLocal: '09:00',
          durationMinutes: 60,
        },
        LOG,
      ),
    ).resolves.toMatchObject({ state: 'booked', startTimeLocal: '09:00' });
  });

  it('deactivates a slot in use: always allowed, answered disabled (FR-314)', async () => {
    const slot = stored({ dayOfWeek: 3, startTimeLocal: '09:00:00' });
    const { service, slots } = world({ slots: [slot], inUse: [slot.id] });
    await expect(
      service.update(TEACHER, { slotId: slot.id, isActive: false }, LOG),
    ).resolves.toEqual({
      id: slot.id,
      dayOfWeek: 3,
      startTimeLocal: '09:00',
      durationMinutes: 60,
      timezone: 'Africa/Cairo',
      isActive: false,
      state: 'disabled',
    });
    expect(slots.get(slot.id)?.isActive).toBe(false);
  });

  it('edits a free slot freely, keeping its zone, after checking the overlap under its locks', async () => {
    const slot = stored({ dayOfWeek: 3, startTimeLocal: '09:00:00', timezone: 'Asia/Riyadh' });
    const { service, events } = world({ slots: [slot] });
    await expect(
      service.update(TEACHER, { slotId: slot.id, dayOfWeek: 4, startTimeLocal: '18:15' }, LOG),
    ).resolves.toEqual({
      id: slot.id,
      dayOfWeek: 4,
      startTimeLocal: '18:15',
      durationMinutes: 60,
      timezone: 'Asia/Riyadh',
      isActive: true,
      state: 'free',
    });
    expect(events.slice(0, 7)).toEqual([
      `lock account ${TEACHER}`,
      `lock key teacher-slots ${TEACHER}`,
      `read owner ${slot.id}`,
      `lock slot ${slot.id}`,
      `read slot ${slot.id}`,
      `in use? ${slot.id}`,
      'read active slots',
    ]);
  });

  it('refuses moving an active slot onto another (SLOT_OVERLAP), against itself never', async () => {
    const monday = stored({ dayOfWeek: 1, startTimeLocal: '00:00:00', durationMinutes: 30 });
    const slot = stored({ dayOfWeek: 3, startTimeLocal: '09:00:00' });
    const { service, slots } = world({ slots: [monday, slot] });
    await expect(
      service.update(TEACHER, { slotId: slot.id, dayOfWeek: 0, startTimeLocal: '23:30' }, LOG),
    ).rejects.toEqual(refusal('SLOT_OVERLAP'));
    expect(slots.get(slot.id)).toEqual(slot);
    await expect(
      service.update(TEACHER, { slotId: slot.id, startTimeLocal: '09:30' }, LOG),
    ).resolves.toMatchObject({ startTimeLocal: '09:30' });
  });

  it('re-checks the overlap on reactivation and refuses it (FR-317)', async () => {
    const sunday = stored({ dayOfWeek: 0, startTimeLocal: '23:30:00', durationMinutes: 60 });
    const monday = stored({ dayOfWeek: 1, startTimeLocal: '00:00:00', isActive: false });
    const { service, slots } = world({ slots: [sunday, monday] });
    await expect(
      service.update(TEACHER, { slotId: monday.id, isActive: true }, LOG),
    ).rejects.toEqual(refusal('SLOT_OVERLAP'));
    expect(slots.get(monday.id)?.isActive).toBe(false);
  });

  it('reactivates a slot that overlaps nothing, answered booked while it is in use', async () => {
    const slot = stored({ dayOfWeek: 2, startTimeLocal: '08:00:00', isActive: false });
    const { service } = world({ slots: [slot], inUse: [slot.id] });
    await expect(
      service.update(TEACHER, { slotId: slot.id, isActive: true }, LOG),
    ).resolves.toMatchObject({ isActive: true, state: 'booked' });
  });

  it('does not check the overlap of a slot left inactive, nor of an active slot whose time stays', async () => {
    const sunday = stored({ dayOfWeek: 0, startTimeLocal: '23:30:00', durationMinutes: 60 });
    const monday = stored({ dayOfWeek: 1, startTimeLocal: '00:00:00', isActive: false });
    const { service, events } = world({ slots: [sunday, monday] });
    await service.update(TEACHER, { slotId: monday.id, startTimeLocal: '00:15' }, LOG);
    await service.update(TEACHER, { slotId: sunday.id, isActive: true }, LOG);
    expect(events).not.toContain('read active slots');
  });
});

describe('teacher.slots.list (FR-313, R-207)', () => {
  it("answers the teacher's zone and every slot with its state, asking about use only of active ones", async () => {
    const free = stored({ dayOfWeek: 1, startTimeLocal: '09:00:00' });
    const booked = stored({ dayOfWeek: 2, startTimeLocal: '09:00:00', durationMinutes: 30 });
    const disabled = stored({ dayOfWeek: 3, startTimeLocal: '09:00:00', isActive: false });
    const theirs = stored({
      dayOfWeek: 4,
      startTimeLocal: '09:00:00',
      teacherUserId: OTHER_TEACHER,
    });
    const { service, events } = world({
      slots: [free, booked, disabled, theirs],
      zones: { [TEACHER]: 'Asia/Riyadh' },
      inUse: [booked.id, disabled.id],
    });
    expect(await service.list(TEACHER, REQUESTER)).toEqual({
      published: false,
      timezone: 'Asia/Riyadh',
      slots: [
        expect.objectContaining({ id: free.id, startTimeLocal: '09:00', state: 'free' }),
        expect.objectContaining({ id: booked.id, durationMinutes: 30, state: 'booked' }),
        expect.objectContaining({ id: disabled.id, isActive: false, state: 'disabled' }),
      ],
    });
    expect(events).not.toContain(`in use? ${disabled.id}`);
  });

  it('answers `published` as the predicate answers it for the teacher, asked with the session’s gender (FR-315)', async () => {
    const free = stored({ dayOfWeek: 1, startTimeLocal: '09:00:00' });
    const unpublished = world({ slots: [free] });
    expect(await unpublished.service.list(TEACHER, REQUESTER)).toMatchObject({ published: false });
    const otherGender = world({ slots: [free], published: [`${TEACHER}:male`] });
    expect(await otherGender.service.list(TEACHER, REQUESTER)).toMatchObject({ published: false });
    const visible = world({ slots: [free], published: [`${TEACHER}:female`] });
    expect(await visible.service.list(TEACHER, REQUESTER)).toEqual({
      published: true,
      timezone: 'Africa/Cairo',
      slots: [expect.objectContaining({ id: free.id, state: 'free' })],
    });
    for (const { events } of [unpublished, otherGender, visible]) {
      expect(events.filter((event) => event.startsWith('is published?'))).toEqual([
        'is published? female',
      ]);
    }
  });

  // 002:T245 (diff E G4): only a booked slot names its student and last day.
  it('answers the student and the last day of a booked slot, none on a free or a disabled one', async () => {
    const booked = stored({ dayOfWeek: 1, startTimeLocal: '09:00:00' });
    const unpaid = stored({ dayOfWeek: 2, startTimeLocal: '09:00:00' });
    const free = stored({ dayOfWeek: 3, startTimeLocal: '09:00:00' });
    const disabled = stored({ dayOfWeek: 4, startTimeLocal: '09:00:00', isActive: false });
    const booking = {
      student: { displayNameOrNull: 'يوسف أحمد', deleted: false },
      until: '2026-12-26',
    };
    const { service, events } = world({
      slots: [booked, unpaid, free, disabled],
      inUse: [booked.id, unpaid.id, disabled.id],
      bookings: new Map([booked, free, disabled].map(({ id }) => [id, booking])),
    });
    const { slots } = await service.list(TEACHER, REQUESTER);
    expect(slots.map(({ id, state, booking: held }) => [id, state, held])).toEqual([
      [booked.id, 'booked', booking],
      [unpaid.id, 'booked', undefined],
      [free.id, 'free', undefined],
      [disabled.id, 'disabled', undefined],
    ]);
    expect(events.filter((event) => event.startsWith('bookings?'))).toHaveLength(1);
  });

  it('answers `published` with no slot at all, so the empty week shows it too', async () => {
    const { service } = world({ published: [`${TEACHER}:female`] });
    expect(await service.list(TEACHER, REQUESTER)).toEqual({
      published: true,
      timezone: 'Africa/Cairo',
      slots: [],
    });
  });

  // Q-h1 (owner-decisions §H 66 (1); lane f's Q-f2): the schedule's held colour «محجوز مؤقتًا – طلب في
  // انتظار الرد»: a slot a time request awaiting its answer proposes, with the end of its window.
  it('marks a slot a request awaiting its answer proposes, asked once for every slot', async () => {
    const due = stored({ dayOfWeek: 1, startTimeLocal: '09:00:00' });
    const untilRenewal = stored({ dayOfWeek: 2, startTimeLocal: '09:00:00' });
    const free = stored({ dayOfWeek: 3, startTimeLocal: '09:00:00' });
    const until = new Date('2026-08-05T10:00:00.000Z');
    const { service, events } = world({
      slots: [due, untilRenewal, free],
      requestHolds: new Map([
        [due.id, { until }],
        [untilRenewal.id, { until: null }],
      ]),
    });
    const { slots } = await service.list(TEACHER, REQUESTER);
    expect(slots.map(({ id, requestHold }) => ({ id, requestHold }))).toEqual([
      { id: due.id, requestHold: { until: until.toISOString() } },
      { id: untilRenewal.id, requestHold: { until: null } },
      { id: free.id, requestHold: undefined },
    ]);
    expect(slots[2]).not.toHaveProperty('requestHold');
    expect(events.filter((event) => event.startsWith('request holds?'))).toEqual([
      `request holds? ${due.id},${untilRenewal.id},${free.id}`,
    ]);
  });

  it('takes no lock: the list decides nothing', async () => {
    const free = stored({ dayOfWeek: 1, startTimeLocal: '09:00:00' });
    const { service, events } = world({ slots: [free] });
    await service.list(TEACHER, REQUESTER);
    expect(events.filter((event) => event.startsWith('lock'))).toEqual([]);
  });
});

// 006:T048 (R4; SRS DEC-139; FR-799): a weekly time stretched by its offer holds the minutes after it.
describe('a stretched weekly time’s minutes (006:T048)', () => {
  const sunday = stored({ dayOfWeek: 0, startTimeLocal: '17:00:00', durationMinutes: 30 });
  const at1730 = {
    dayOfWeek: 0,
    startTimeLocal: '17:30',
    durationMinutes: 30,
    idempotencyKey: KEY,
  } as const;

  it('refuses a new slot on them SLOT_OVERLAP, writing nothing, with one line of ids', async () => {
    const { log, lines } = recordingLog();
    const { service, events } = world({ slots: [sunday], lessons: { [sunday.id]: 60 } });
    await expect(service.create(TEACHER, at1730, log)).rejects.toEqual(refusal('SLOT_OVERLAP'));
    expect(events).not.toContain('insert');
    expect(lines).toEqual([
      {
        at: 'info',
        fields: {
          teacherUserId: TEACHER,
          errorCode: 'SLOT_OVERLAP',
          reason: 'overlaps_stretched_time',
        },
        message: 'A weekly slot was refused',
      },
    ]);
  });

  // T048's follow-up (3), as the owner widened it on 2026-12-17.
  it('refuses the own minutes of a deactivated time a student holds, and takes them once free', async () => {
    const off = { ...sunday, isActive: false };
    const own = { ...at1730, startTimeLocal: '17:00' } as const;
    const { log, lines } = recordingLog();
    const { service, events } = world({ slots: [off], inUse: [off.id] });
    await expect(service.create(TEACHER, own, log)).rejects.toMatchObject({
      code: 'SLOT_OVERLAP',
      details: [{ path: 'cause', code: 'overlaps_time_in_use' }],
    });
    expect(events).not.toContain('insert');
    expect(lines).toEqual([
      {
        at: 'info',
        fields: {
          teacherUserId: TEACHER,
          slotId: off.id,
          errorCode: 'SLOT_OVERLAP',
          reason: 'overlaps_time_in_use',
        },
        message: 'A weekly slot was refused',
      },
    ]);
    const free = world({ slots: [off] });
    await free.service.create(TEACHER, own, LOG);
    expect(free.events).toContain('insert');
  });

  it('refuses moving or reactivating a slot onto them, a deactivated time’s lesson counted', async () => {
    const off = { ...sunday, isActive: false };
    const monday = stored({ dayOfWeek: 1, startTimeLocal: '17:30:00', durationMinutes: 30 });
    const inactive = stored({
      dayOfWeek: 0,
      startTimeLocal: '17:30:00',
      durationMinutes: 30,
      isActive: false,
    });
    const { service, events } = world({
      slots: [off, monday, inactive],
      lessons: { [off.id]: 60 },
    });
    await expect(service.update(TEACHER, { slotId: monday.id, dayOfWeek: 0 }, LOG)).rejects.toEqual(
      refusal('SLOT_OVERLAP'),
    );
    await expect(
      service.update(TEACHER, { slotId: inactive.id, isActive: true }, LOG),
    ).rejects.toEqual(refusal('SLOT_OVERLAP'));
    expect(events.some((event) => event.startsWith('update'))).toBe(false);
  });

  it('takes it while the lesson is as long as its time, or ends where the new slot starts', async () => {
    await expect(
      world({ slots: [sunday] }).service.create(TEACHER, at1730, LOG),
    ).resolves.toMatchObject({ state: 'free' });
    await expect(
      world({ slots: [sunday], lessons: { [sunday.id]: 45 } }).service.create(
        TEACHER,
        { ...at1730, startTimeLocal: '17:45' },
        LOG,
      ),
    ).resolves.toMatchObject({ state: 'free' });
  });
});

describe('reachesInto (006:T048)', () => {
  const at = (dayOfWeek: number, startTimeLocal: string, durationMinutes = 30) =>
    stored({ dayOfWeek, startTimeLocal, durationMinutes });

  it('names the shortest longer lesson that reaches each time after it, none before it', () => {
    const [first, at30, at45, at60] = [
      at(0, '17:00:00'),
      at(0, '17:30:00'),
      at(0, '17:45:00'),
      at(0, '18:00:00'),
    ];
    expect(reachesInto([first], [first, at30, at45, at60], WINTER)).toEqual([
      { slotId: first.id, reachedId: at30.id, fromMinutes: 45 },
      { slotId: first.id, reachedId: at45.id, fromMinutes: 60 },
    ]);
    expect(reachesInto([at60], [first, at30], WINTER)).toEqual([]);
  });

  it('wraps the week from Saturday night to Sunday, and an hour reaches nothing', () => {
    const [saturday, sunday] = [at(6, '23:30:00'), at(0, '00:00:00')];
    expect(reachesInto([saturday], [sunday], WINTER)).toEqual([
      { slotId: saturday.id, reachedId: sunday.id, fromMinutes: 45 },
    ]);
    expect(reachesInto([at(6, '23:00:00', 60)], [sunday], WINTER)).toEqual([]);
  });
});
