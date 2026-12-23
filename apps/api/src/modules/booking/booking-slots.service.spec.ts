// T032 — `booking.slots`, the booking sheet's slots of one package (R-205, R-209, FR-350, FR-386).
//
// Over a store of fakes standing for catalog's, identity's and sessions' entries and T026's
// occupancy: the predicate asked first and NOT_FOUND with nothing else read; the slots of exactly the
// package's length; occupancy; the student's and the teacher's own sessions overlapping any of a
// slot's sessions, read once over the window they span (T033, the check the hold shares); the
// lead at its boundary; the last session the package's count of weeks on; Cairo's 2026 April gap
// and October change; the zone the teacher's line is labelled with. Over the real tables,
// `tests/db-integrity/booking-slots.spec.ts`, which also holds the previews against T034's
// generation for the same instant.
import { piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { BookablePackage, OfferedSlot, ProgrammeAvailability } from '../catalog/index.js';
import type { SessionTime } from '../sessions/index.js';
import {
  type BookingSlotsStore,
  type BookingStudent,
  bookingSlotsOf,
} from './booking-slots.service.js';
import type { DiscoveryClock } from './nearest-slot.service.js';
import type { WeeklyTimesRule } from './holds.service.js';
import type { SlotOccupancy } from './slot-occupancy.service.js';

const TEACHER = '0199d0a0-0000-7000-8000-0000000000d1';
const STUDENT = '0199d0a0-0000-7000-8000-0000000000d2';
const PACKAGE = '0199d0a0-0000-7000-8000-0000000000d3';
const CAIRO = 'Africa/Cairo';
const RIYADH = 'Asia/Riyadh';
const LEAD = 24;

const tx = {} as Transaction;
const female = 'female' as RequesterGender;
const male = 'male' as RequesterGender;
const student: BookingStudent = { userId: STUDENT, gender: female };

let sequence = 0;
function slot(values: Partial<OfferedSlot> & Pick<OfferedSlot, 'dayOfWeek' | 'startTimeLocal'>) {
  sequence += 1;
  return {
    id: `0199d0a0-0000-7000-8000-${String(sequence).padStart(12, '0')}`,
    teacherUserId: TEACHER,
    durationMinutes: 60,
    timezone: CAIRO,
    ...values,
  } satisfies OfferedSlot;
}

const sixtyMinutes: BookablePackage = {
  id: PACKAGE,
  teacherUserId: TEACHER,
  isProgramme: false,
  sessionCount: 4,
  sessionDurationMinutes: 60,
};

/** 006:T005: a programme package, booked as its assessment (R-504). */
const programmePackage: BookablePackage = {
  id: PACKAGE,
  teacherUserId: TEACHER,
  isProgramme: true,
  // 006:T028 (rule d): whose switch, fee and length the booking reads.
  track: 'ijazah_track',
  // 006:T058 (rule d): no price, which no booking reads from the package here.
};

/** The programme open, its assessment 45 minutes at 200 EGP. */
const OPEN: ProgrammeAvailability = {
  open: true,
  assessmentPrice_piasters: piasters(20_000),
  assessmentDurationMinutes: 45,
};

interface World {
  readonly pkg?: BookablePackage | null;
  readonly bookable?: boolean;
  readonly slots?: readonly OfferedSlot[];
  readonly occupancy?: ReadonlyMap<string, SlotOccupancy>;
  readonly sessions?: readonly SessionTime[];
  readonly accountZone?: string | null;
}

/** A store answering `world`, recording each read with what it was asked. */
function storeOf(world: World) {
  const reads: unknown[][] = [];
  const store: BookingSlotsStore = {
    packageOf: async (_tx, packageId) => {
      reads.push(['packageOf', packageId]);
      return world.pkg === undefined ? sixtyMinutes : world.pkg;
    },
    bookable: async (_tx, requester, teacherUserId) => {
      reads.push(['bookable', requester, teacherUserId]);
      return world.bookable ?? true;
    },
    offeredSlotsOf: async (_tx, teacherIds, programmeMinMinutes) => {
      reads.push(['offeredSlotsOf', teacherIds, programmeMinMinutes]);
      return [...(world.slots ?? [])];
    },
    occupancyOf: async (_tx, slotIds) => {
      reads.push(['occupancyOf', slotIds]);
      return world.occupancy ?? new Map();
    },
    sessionsBetween: async (_tx, parties, window) => {
      reads.push(['sessionsBetween', parties, window.from.toISOString(), window.to.toISOString()]);
      return world.sessions ?? [];
    },
    teacherTimezone: async (_tx, teacherUserId) => {
      reads.push(['teacherTimezone', teacherUserId]);
      return world.accountZone === undefined ? CAIRO : world.accountZone;
    },
  };
  return { store, reads };
}

const clockAt = (now: string, bufferWeeks = 0): DiscoveryClock => ({
  now: new Date(now),
  leadHours: LEAD,
  bufferWeeks: async () => bufferWeeks,
  // T070 (rule d): the windows a closing's hold reads; the fake occupancy reads none.
  windowDays: async () => 14,
});

/** Tuesday 2026-11-03, 10:00 in Cairo (+02:00 since the October change). */
const TUESDAY = '2026-11-03T08:00:00Z';

const ask = (
  world: World,
  now = TUESDAY,
  who: BookingStudent = student,
  programme: ProgrammeAvailability = OPEN,
) => {
  const { store, reads } = storeOf(world);
  return {
    reads,
    answer: bookingSlotsOf(tx, store, who, { packageId: PACKAGE }, clockAt(now), async () => {
      reads.push(['programme']);
      return programme;
    }),
  };
};

const session = (startsAt: string, endsAt: string): SessionTime => ({
  startsAt: new Date(startsAt),
  endsAt: new Date(endsAt),
});

describe('the predicate first (R-GENDER-2, R-201)', () => {
  it('answers NOT_FOUND for an unknown or inactive package, reading nothing after it', async () => {
    const { answer, reads } = ask({
      pkg: null,
      slots: [slot({ dayOfWeek: 4, startTimeLocal: '09:00:00' })],
    });
    await expect(answer).rejects.toEqual(new DomainError('NOT_FOUND'));
    expect(reads).toEqual([['packageOf', PACKAGE]]);
  });

  it('answers NOT_FOUND for a teacher the predicate does not admit, reading nothing after it, in both directions', async () => {
    for (const gender of [female, male]) {
      const { answer, reads } = ask(
        { bookable: false, slots: [slot({ dayOfWeek: 4, startTimeLocal: '09:00:00' })] },
        TUESDAY,
        { userId: STUDENT, gender },
      );
      await expect(answer).rejects.toEqual(new DomainError('NOT_FOUND'));
      expect(reads).toEqual([
        ['packageOf', PACKAGE],
        ['bookable', gender, TEACHER],
      ]);
    }
  });

  it("asks the predicate of the package's teacher with the session's gender before the slots", async () => {
    const { answer, reads } = ask({ slots: [] }, TUESDAY, { userId: STUDENT, gender: male });
    await answer;
    expect(reads.slice(0, 3)).toEqual([
      ['packageOf', PACKAGE],
      ['bookable', male, TEACHER],
      ['offeredSlotsOf', [TEACHER], undefined],
    ]);
  });
});

describe('the offerable slots (FR-350, R-205)', () => {
  it("offers only the slots of exactly the package's length", async () => {
    const sixty = slot({ dayOfWeek: 4, startTimeLocal: '09:00:00' });
    const fortyFive = slot({ dayOfWeek: 4, startTimeLocal: '11:00:00', durationMinutes: 45 });
    const { answer, reads } = ask({ slots: [sixty, fortyFive] });
    expect((await answer).slots.map(({ slotId }) => slotId)).toEqual([sixty.id]);
    expect(reads).toContainEqual(['occupancyOf', [sixty.id]]);
  });

  it('leaves out a slot an active hold or an enrollment awaiting payment takes', async () => {
    const taken = slot({ dayOfWeek: 4, startTimeLocal: '09:00:00' });
    const free = slot({ dayOfWeek: 6, startTimeLocal: '10:00:00' });
    const { answer } = ask({
      slots: [taken, free],
      occupancy: new Map([[taken.id, { kind: 'taken' }]]),
    });
    expect((await answer).slots.map(({ slotId }) => slotId)).toEqual([free.id]);
  });

  it('offers a confirmed enrollment’s slot only from its release, the week after the final session (FR-394)', async () => {
    const thursday = slot({ dayOfWeek: 4, startTimeLocal: '09:00:00' });
    const until = new Map<string, SlotOccupancy>([
      [thursday.id, { kind: 'until', releasedOn: '2026-11-12', timezone: CAIRO }],
    ]);
    // On Tuesday the first session would be Thursday 11-05, before the release.
    expect((await ask({ slots: [thursday], occupancy: until }).answer).slots).toEqual([]);
    // On Wednesday 11-04 at noon, 24 hours on is past Thursday 09:00, so 11-12: released.
    const { answer } = ask({ slots: [thursday], occupancy: until }, '2026-11-04T10:00:00Z');
    expect((await answer).slots.map(({ firstSession }) => firstSession.localDate)).toEqual([
      '2026-11-12',
    ]);
  });

  it('answers the soonest first session first, each with its start as HH:MM and the package length', async () => {
    const saturday = slot({ dayOfWeek: 6, startTimeLocal: '10:00:00' });
    const thursday = slot({ dayOfWeek: 4, startTimeLocal: '09:30:00' });
    const { answer } = ask({ slots: [saturday, thursday] });
    expect((await answer).slots).toEqual([
      {
        slotId: thursday.id,
        dayOfWeek: 4,
        startTimeLocal: '09:30',
        durationMinutes: 60,
        firstSession: { localDate: '2026-11-05', startsAt: '2026-11-05T07:30:00Z' },
        lastSession: { localDate: '2026-11-26', startsAt: '2026-11-26T07:30:00Z' },
      },
      {
        slotId: saturday.id,
        dayOfWeek: 6,
        startTimeLocal: '10:00',
        durationMinutes: 60,
        firstSession: { localDate: '2026-11-07', startsAt: '2026-11-07T08:00:00Z' },
        lastSession: { localDate: '2026-11-28', startsAt: '2026-11-28T08:00:00Z' },
      },
    ]);
  });

  it('answers an empty list, with the teacher’s zone, when nothing is offerable', async () => {
    const { answer, reads } = ask({ slots: [] });
    expect(await answer).toEqual({ teacherTimezone: CAIRO, slots: [], maxWeeklyTimes: 0 });
    expect(reads.map(([name]) => name)).not.toContain('sessionsBetween');
  });
});

describe("the student's and the teacher's own sessions (R-205, FR-351, FR-BOOK-5; T033)", () => {
  const thursday = () => slot({ dayOfWeek: 4, startTimeLocal: '09:00:00' });
  const saturday = () => slot({ dayOfWeek: 6, startTimeLocal: '10:00:00' });

  it('reads them over the window every session of the package spans, by the session’s student and the package’s teacher', async () => {
    const { answer, reads } = ask({ slots: [thursday(), saturday()] });
    await answer;
    expect(reads).toContainEqual([
      'sessionsBetween',
      { studentUserId: STUDENT, teacherUserId: TEACHER },
      '2026-11-05T07:00:00.000Z',
      '2026-11-28T09:00:00.000Z',
    ]);
  });

  it('leaves out a slot whose third session overlaps one of them, not only its first (T033)', async () => {
    const overlapped = thursday();
    const free = saturday();
    const { answer } = ask({
      slots: [overlapped, free],
      sessions: [session('2026-11-19T07:30:00Z', '2026-11-19T08:30:00Z')],
    });
    expect((await answer).slots.map(({ slotId }) => slotId)).toEqual([free.id]);
  });

  it('leaves out a slot whose first session overlaps one of them, by a minute', async () => {
    const overlapped = thursday();
    const free = saturday();
    const { answer } = ask({
      slots: [overlapped, free],
      sessions: [session('2026-11-05T07:59:00Z', '2026-11-05T08:59:00Z')],
    });
    expect((await answer).slots.map(({ slotId }) => slotId)).toEqual([free.id]);
  });

  it('keeps a slot whose first session only touches one, end to start', async () => {
    const before = thursday();
    const { answer } = ask({
      slots: [before],
      sessions: [
        session('2026-11-05T06:00:00Z', '2026-11-05T07:00:00Z'),
        session('2026-11-05T08:00:00Z', '2026-11-05T09:00:00Z'),
      ],
    });
    expect((await answer).slots.map(({ slotId }) => slotId)).toEqual([before.id]);
  });
});

describe('the previews by FR-368’s rule from now (R-209, FR-386)', () => {
  const thursday = () => slot({ dayOfWeek: 4, startTimeLocal: '09:00:00' });

  it('takes an occurrence exactly the lead away, and the week after once the lead passes it', async () => {
    const one = thursday();
    // Wednesday 11-04 09:00 in Cairo: Thursday 09:00 is exactly 24 hours away.
    const exact = ask({ slots: [one] }, '2026-11-04T07:00:00Z');
    expect((await exact.answer).slots[0]?.firstSession).toEqual({
      localDate: '2026-11-05',
      startsAt: '2026-11-05T07:00:00Z',
    });
    const late = ask({ slots: [one] }, '2026-11-04T07:00:01Z');
    expect((await late.answer).slots[0]?.firstSession).toEqual({
      localDate: '2026-11-12',
      startsAt: '2026-11-12T07:00:00Z',
    });
  });

  it("dates the last session the package's count of weeks on, across Cairo's October change", async () => {
    const one = thursday();
    // Monday 2026-10-12 10:00 in Cairo (+03:00): the first Thursday is 10-15, the fourth 11-05.
    const { answer } = ask({ slots: [one] }, '2026-10-12T07:00:00Z');
    expect((await answer).slots[0]).toMatchObject({
      firstSession: { localDate: '2026-10-15', startsAt: '2026-10-15T06:00:00Z' },
      lastSession: { localDate: '2026-11-05', startsAt: '2026-11-05T07:00:00Z' },
    });
  });

  it("keeps the requested Friday 00:30 across Cairo's 2026 April gap, at the instant it lands on", async () => {
    const friday = slot({ dayOfWeek: 5, startTimeLocal: '00:30:00' });
    const twoWeeks = { ...sixtyMinutes, sessionCount: 2 };
    // Thursday 2026-04-23 00:30 in Cairo (+02:00); 24 hours on is Friday 01:30 (+03:00), where
    // the gap lands the requested 00:30, so that occurrence is exactly the lead away.
    const exact = ask({ pkg: twoWeeks, slots: [friday] }, '2026-04-22T22:30:00Z');
    expect((await exact.answer).slots[0]).toMatchObject({
      startTimeLocal: '00:30',
      firstSession: { localDate: '2026-04-24', startsAt: '2026-04-23T22:30:00Z' },
      lastSession: { localDate: '2026-05-01', startsAt: '2026-04-30T21:30:00Z' },
    });
    const late = ask({ pkg: twoWeeks, slots: [friday] }, '2026-04-22T22:30:01Z');
    expect((await late.answer).slots[0]?.firstSession).toEqual({
      localDate: '2026-05-01',
      startsAt: '2026-04-30T21:30:00Z',
    });
  });
});

describe('the zones (R-TIME-6, ADR 0009 D5)', () => {
  it('dates each slot in its own zone and labels the teacher’s line with the zone the slots share', async () => {
    const riyadh = slot({ dayOfWeek: 4, startTimeLocal: '09:00:00', timezone: RIYADH });
    const { answer, reads } = ask({ slots: [riyadh], accountZone: CAIRO });
    expect(await answer).toEqual({
      teacherTimezone: RIYADH,
      slots: [
        expect.objectContaining({
          startTimeLocal: '09:00',
          firstSession: { localDate: '2026-11-05', startsAt: '2026-11-05T06:00:00Z' },
        }),
      ],
      // 006:T039 (rule d): a package that is no programme's has one weekly time.
      maxWeeklyTimes: 1,
    });
    expect(reads.map(([name]) => name)).not.toContain('teacherTimezone');
  });

  it("labels it with the teacher's current zone when the slots answered do not share one", async () => {
    const riyadh = slot({ dayOfWeek: 4, startTimeLocal: '09:00:00', timezone: RIYADH });
    const cairo = slot({ dayOfWeek: 6, startTimeLocal: '10:00:00' });
    const { answer, reads } = ask({ slots: [riyadh, cairo], accountZone: CAIRO });
    expect((await answer).teacherTimezone).toBe(CAIRO);
    expect(reads).toContainEqual(['teacherTimezone', TEACHER]);
  });
});

describe('a programme package, booked as its assessment (006:T005; FR-701, R-504, Q-5 (a))', () => {
  const thirty = () => slot({ dayOfWeek: 4, startTimeLocal: '09:00:00', durationMinutes: 30 });
  const fortyFive = () => slot({ dayOfWeek: 5, startTimeLocal: '09:00:00', durationMinutes: 45 });
  const sixty = () => slot({ dayOfWeek: 6, startTimeLocal: '10:00:00', durationMinutes: 60 });

  it('offers every weekly time at least the assessment’s length, each with its own length and its one session', async () => {
    const short = thirty();
    const middle = fortyFive();
    const long = sixty();
    const { answer, reads } = ask({ pkg: programmePackage, slots: [short, middle, long] });
    expect((await answer).slots).toEqual([
      {
        slotId: middle.id,
        dayOfWeek: 5,
        startTimeLocal: '09:00',
        durationMinutes: 45,
        firstSession: { localDate: '2026-11-06', startsAt: '2026-11-06T07:00:00Z' },
        lastSession: { localDate: '2026-11-06', startsAt: '2026-11-06T07:00:00Z' },
      },
      {
        slotId: long.id,
        dayOfWeek: 6,
        startTimeLocal: '10:00',
        durationMinutes: 60,
        firstSession: { localDate: '2026-11-07', startsAt: '2026-11-07T08:00:00Z' },
        lastSession: { localDate: '2026-11-07', startsAt: '2026-11-07T08:00:00Z' },
      },
    ]);
    expect(reads).toContainEqual(['offeredSlotsOf', [TEACHER], 45]);
  });

  it('checks the one session at the assessment’s length, not the weekly time’s', async () => {
    const long = sixty();
    const { answer, reads } = ask({
      pkg: programmePackage,
      slots: [long],
      // From 08:50 (after the 45 minutes from 08:00 end), so the assessment does not overlap it.
      sessions: [session('2026-11-07T08:50:00Z', '2026-11-07T09:30:00Z')],
    });
    expect((await answer).slots.map(({ slotId }) => slotId)).toEqual([long.id]);
    expect(reads).toContainEqual([
      'sessionsBetween',
      { studentUserId: STUDENT, teacherUserId: TEACHER },
      '2026-11-07T08:00:00.000Z',
      '2026-11-07T08:45:00.000Z',
    ]);
  });

  it('offers nothing while the switch is off or the fee is unset, reading no slot', async () => {
    for (const refusal of ['programme_disabled', 'assessment_fee_unset'] as const) {
      const { answer, reads } = ask({ pkg: programmePackage, slots: [sixty()] }, TUESDAY, student, {
        open: false,
        refusal,
      });
      expect(await answer).toEqual({ teacherTimezone: CAIRO, slots: [], maxWeeklyTimes: 0 });
      expect(reads.map(([name]) => name)).not.toContain('offeredSlotsOf');
    }
  });

  it('reads no programme setting for a package with a count and a length', async () => {
    const { answer, reads } = ask({ slots: [slot({ dayOfWeek: 4, startTimeLocal: '09:00:00' })] });
    await answer;
    expect(reads.map(([name]) => name)).not.toContain('programme');
    expect(reads).toContainEqual(['offeredSlotsOf', [TEACHER], undefined]);
  });
});

// 006:T039 (B-MW lane c1; SRS DEC-121; FR-766, FR-767): the sheet answers the most weekly times the
// student may pick: the track's cap while the switch is on (one while off, one for a package that
// is no programme's), never more than the distinct days of the times it offers, 0 with none.
describe('the most weekly times the sheet offers (006:T039)', () => {
  const at = (dayOfWeek: number, startTimeLocal = '09:00:00') =>
    slot({ dayOfWeek, startTimeLocal, durationMinutes: 60 });
  const askWeekly = (
    world: World,
    rule: WeeklyTimesRule,
    programme: ProgrammeAvailability = OPEN,
  ) => {
    const { store, reads } = storeOf(world);
    return {
      reads,
      answer: bookingSlotsOf(
        tx,
        store,
        student,
        { packageId: PACKAGE },
        clockAt(TUESDAY),
        async () => programme,
        async (track) => {
          reads.push(['weeklyTimes', track]);
          return rule;
        },
      ),
    };
  };
  const ON = { enabled: true, cap: 7 };

  it('answers the distinct days of the offered times under the cap: three times on two days is 2', async () => {
    const { answer, reads } = askWeekly(
      { pkg: programmePackage, slots: [at(0), at(0, '18:00:00'), at(2)] },
      ON,
    );
    expect((await answer).maxWeeklyTimes).toBe(2);
    expect(reads).toContainEqual(['weeklyTimes', 'ijazah_track']);
  });

  it('answers the track’s cap when the days are more: cap 2 over three days is 2', async () => {
    const { answer } = askWeekly(
      { pkg: programmePackage, slots: [at(0), at(2), at(4), at(6)] },
      { enabled: true, cap: 2 },
    );
    expect((await answer).maxWeeklyTimes).toBe(2);
  });

  it('answers 1 while the switch is off', async () => {
    const { answer } = askWeekly(
      { pkg: programmePackage, slots: [at(0), at(2), at(4)] },
      { enabled: false, cap: 7 },
    );
    expect((await answer).maxWeeklyTimes).toBe(1);
  });

  it('answers 1 for a package that is no programme’s, reading no weekly setting', async () => {
    const { answer, reads } = askWeekly({ slots: [at(0), at(2), at(4)] }, ON);
    expect((await answer).maxWeeklyTimes).toBe(1);
    expect(reads.map(([name]) => name)).not.toContain('weeklyTimes');
  });

  it('answers 0 when the programme is closed, and when no time is free', async () => {
    const closed = askWeekly({ pkg: programmePackage, slots: [at(0)] }, ON, {
      open: false,
      refusal: 'programme_disabled',
    });
    expect((await closed.answer).maxWeeklyTimes).toBe(0);
    const none = askWeekly({ pkg: programmePackage, slots: [] }, ON);
    expect((await none.answer).maxWeeklyTimes).toBe(0);
  });
});

// 002:T235 (st43; the owner, 2026-12-19): the hours the teacher has to send the offer, which the
// book-again sheet says («… خلال {hours} ساعة»).
describe('the offer’s hours on a programme package (002:T235)', () => {
  const askHours = (pkg: BookablePackage, limitHours = 36) => {
    const { store } = storeOf({ pkg, slots: [slot({ dayOfWeek: 0, startTimeLocal: '09:00:00' })] });
    const reads: string[] = [];
    return {
      reads,
      answer: bookingSlotsOf(
        tx,
        store,
        student,
        { packageId: PACKAGE },
        clockAt(TUESDAY),
        async () => OPEN,
        async () => ({ enabled: true, cap: 7 }),
        async () => {
          reads.push('programme_offer_limit_hours');
          return limitHours;
        },
      ),
    };
  };

  // 006:T079 (SRS DEC-183): the offer's limit; none while its time is open.
  it('answers the offer’s limit on a programme package', async () => {
    const { answer, reads } = askHours(programmePackage);
    expect((await answer).offerHours).toBe(36);
    expect(reads).toEqual(['programme_offer_limit_hours']);
  });

  it('answers none on a programme package while the offer’s time is open', async () => {
    const { answer } = askHours(programmePackage, 0);
    expect(await answer).not.toHaveProperty('offerHours');
  });

  it('answers none, reading nothing, on a package that is no programme’s', async () => {
    const { answer, reads } = askHours(sixtyMinutes);
    expect(await answer).not.toHaveProperty('offerHours');
    expect(reads).toEqual([]);
  });
});
