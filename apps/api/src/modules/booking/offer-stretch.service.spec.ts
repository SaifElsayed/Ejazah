// 006:T048 (R4; SRS DEC-139, FR-BOOK-14's note; FR-799): what blocks the stretch of a weekly time, over
// the teacher's week as read: another of his used times, a make-up time, the student's own other
// time; across midnight and the week's end; a release date; and a week in which the clocks change.
// And the offer form's read, each time with its longer lengths and whose halaqa stands in the way.
// The races and the real rows are `tests/db-integrity/offer-stretch.spec.ts`'s.
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SlotRow } from '../catalog/index.js';
import {
  addedMinutesOf,
  blockOf,
  lessonsFrom,
  offerStretchesOf,
  type StretchReadStore,
  type TeacherWeek,
} from './offer-stretch.service.js';

const id = (n: number) => `0199d0a0-0000-7000-8000-0000000f${String(n).padStart(4, '0')}`;
const CAIRO = 'Africa/Cairo';
/** Tuesday 2026-12-15, 10:00Z. */
const AT = new Date('2026-12-15T10:00:00Z');
const TAKEN = { kind: 'taken' as const };
const LEAD = 12;

const slot = (
  n: number,
  dayOfWeek: number,
  startTimeLocal: string,
  durationMinutes = 30,
): SlotRow => ({
  id: id(n),
  dayOfWeek,
  startTimeLocal,
  durationMinutes,
  timezone: CAIRO,
  isActive: true,
  createdAt: new Date('2026-11-01T00:00:00Z'),
});

const SUNDAY = slot(1, 0, '17:00:00');

const weekOf = (
  slots: readonly SlotRow[],
  used: readonly SlotRow[] = [],
  makeupTimes: readonly SlotRow[] = [],
): TeacherWeek => ({
  slots,
  occupancy: new Map(used.map(({ id: one }) => [one, TAKEN])),
  makeupTimes,
});

const ask = (
  time: SlotRow,
  durationMinutes: number,
  own: readonly SlotRow[] = [time],
  from = AT,
  count = 4,
) => ({
  slot: time,
  durationMinutes,
  own,
  weeks: lessonsFrom(time, durationMinutes, from, { leadHours: LEAD, count }),
  at: from,
});

describe('blockOf (006:T048)', () => {
  const at1730 = slot(2, 0, '17:30:00');
  const at1745 = slot(3, 0, '17:45:00', 45);
  const at1800 = slot(4, 0, '18:00:00');

  it('lets a time stretch to the next one exactly, and no minute over it', () => {
    const week = weekOf([SUNDAY, at1745], [at1745]);
    expect(blockOf(week, ask(SUNDAY, 45))).toBeNull();
    expect(blockOf(week, ask(SUNDAY, 60))).toEqual({ kind: 'weekly', time: at1745 });
    expect(blockOf(weekOf([SUNDAY, at1800], [at1800]), ask(SUNDAY, 60))).toBeNull();
  });

  it('is not blocked by a weekly time nobody uses: the stretch covers it', () => {
    expect(blockOf(weekOf([SUNDAY, at1730]), ask(SUNDAY, 60))).toBeNull();
  });

  it('is blocked by a make-up time, and by the student’s own other time', () => {
    expect(blockOf(weekOf([SUNDAY], [], [at1730]), ask(SUNDAY, 60))?.kind).toBe('makeup');
    expect(blockOf(weekOf([SUNDAY, at1730]), ask(SUNDAY, 60, [SUNDAY, at1730]))).toEqual({
      kind: 'own',
      time: at1730,
    });
  });

  it('names the nearest of two', () => {
    const week = weekOf([SUNDAY, at1745], [at1745], [at1730]);
    expect(blockOf(week, ask(SUNDAY, 60))).toEqual({ kind: 'makeup', time: at1730 });
  });

  it('reaches into the next day, and from Saturday night into Sunday', () => {
    const night = slot(5, 2, '23:30:00');
    const wednesday = slot(6, 3, '00:15:00');
    const nights = weekOf([night, wednesday], [wednesday]);
    expect(blockOf(nights, ask(night, 45))).toBeNull();
    expect(blockOf(nights, ask(night, 60))?.kind).toBe('weekly');
    const saturday = slot(7, 6, '23:30:00');
    const dawn = slot(8, 0, '00:00:00');
    expect(blockOf(weekOf([saturday, dawn], [dawn]), ask(saturday, 45))?.kind).toBe('weekly');
  });

  // Egypt's clocks move from 00:00 to 01:00 on Friday 2027-04-30: Thursday 23:30 for an hour then runs
  // to 01:30, over a time at Friday 01:00 that is half an hour clear of it in every other week.
  it('is blocked by a time the clock change brings next to it, in that week alone', () => {
    const thursday = slot(9, 4, '23:30:00');
    const friday = slot(10, 5, '01:00:00');
    const week = weekOf([thursday, friday], [friday]);
    const from = new Date('2027-04-12T10:00:00Z');
    // Thursdays 15 and 22 April, then 29 April.
    expect(blockOf(week, ask(thursday, 60, [thursday], from, 2))).toBeNull();
    expect(blockOf(week, ask(thursday, 60, [thursday], from, 3))).toEqual({
      kind: 'weekly',
      time: friday,
    });
  });
});

describe('the lessons and the minutes they add (006:T048)', () => {
  it('resolves each lesson on its own date and takes the minutes after the weekly time', () => {
    const weeks = lessonsFrom(SUNDAY, 60, AT, { leadHours: LEAD, count: 2 });
    const instants = (runs: typeof weeks) =>
      runs.map(({ startsAt, endsAt }) => [Date.parse(startsAt), Date.parse(endsAt)]);
    expect(instants(weeks)).toEqual([
      [Date.parse('2026-12-20T15:00:00Z'), Date.parse('2026-12-20T16:00:00Z')],
      [Date.parse('2026-12-27T15:00:00Z'), Date.parse('2026-12-27T16:00:00Z')],
    ]);
    expect(instants(addedMinutesOf(weeks, 30))).toEqual([
      [Date.parse('2026-12-20T15:30:00Z'), Date.parse('2026-12-20T16:00:00Z')],
      [Date.parse('2026-12-27T15:30:00Z'), Date.parse('2026-12-27T16:00:00Z')],
    ]);
  });
});

describe('offerStretchesOf (006:T048)', () => {
  const STUDENT = id(101);
  const OTHER = id(102);
  const TUESDAY = slot(21, 2, '17:00:00', 45);
  const HOUR = slot(22, 3, '17:00:00', 60);
  const NEXT = slot(23, 0, '17:30:00');
  const asked = {
    enrollmentId: id(100),
    studentUserId: STUDENT,
    teacherUserId: id(103),
    ownSlotIds: [SUNDAY.id, HOUR.id],
    freeSlotIds: [TUESDAY.id],
  };
  const occupancy = { bufferWeeks: async () => 0, windowDays: async () => 14 } as never;

  function storeOf(change: Partial<StretchReadStore> = {}, used: readonly SlotRow[] = []) {
    const reads: string[] = [];
    const store: StretchReadStore = {
      teacherSlotsOf: async () => [SUNDAY, TUESDAY, HOUR, NEXT],
      keptMakeupTimesOf: async () => [],
      occupancyOf: async (_tx, _slots, _reads, except) => {
        reads.push(`occupancy except ${except ?? 'none'}`);
        return new Map(used.map(({ id: one }) => [one, TAKEN]));
      },
      studentsOnTimes: async () => new Map([[NEXT.id, OTHER]]),
      namesOf: async (_tx, ids) =>
        new Map(ids.map((one) => [one, one === OTHER ? 'أحمد' : 'محمد'])),
      busyTimesOf: async (_tx, _parties, _window, except) => {
        reads.push(`busy except ${except}`);
        return [];
      },
      ...change,
    };
    return { store, reads };
  }
  const readOf = (store: StretchReadStore) =>
    offerStretchesOf({} as Transaction, asked, { occupancy, at: AT, leadHours: LEAD }, store);

  it('answers each longer length of every time, none for an hour, over one read of each kind', async () => {
    const { store, reads } = storeOf();
    const stretches = await readOf(store);
    expect(stretches.get(SUNDAY.id)).toEqual([
      { durationMinutes: 45, addedMinutes: 15, free: true, blockedBy: null },
      { durationMinutes: 60, addedMinutes: 30, free: true, blockedBy: null },
    ]);
    expect(stretches.get(TUESDAY.id)).toEqual([
      { durationMinutes: 60, addedMinutes: 15, free: true, blockedBy: null },
    ]);
    expect(stretches.has(HOUR.id)).toBe(false);
    expect(reads).toEqual([
      `occupancy except ${asked.enrollmentId}`,
      `busy except ${asked.enrollmentId}`,
    ]);
  });

  it('names the student whose halaqa follows, with its day and start', async () => {
    const { store } = storeOf({}, [NEXT]);
    expect((await readOf(store)).get(SUNDAY.id)?.[1]).toEqual({
      durationMinutes: 60,
      addedMinutes: 30,
      free: false,
      blockedBy: { studentName: 'أحمد', dayOfWeek: 0, startTimeLocal: '17:30' },
    });
  });

  it('gives no name for a booking not paid yet or a make-up time', async () => {
    const held = storeOf({ studentsOnTimes: async () => new Map() }, [NEXT]);
    expect((await readOf(held.store)).get(SUNDAY.id)?.[1]?.blockedBy).toEqual({
      studentName: null,
      dayOfWeek: 0,
      startTimeLocal: '17:30',
    });
    const makeup = storeOf({ keptMakeupTimesOf: async () => [{ ...NEXT, id: id(24) }] });
    expect((await readOf(makeup.store)).get(SUNDAY.id)?.[0]).toMatchObject({
      free: false,
      blockedBy: { studentName: null },
    });
  });

  it('says a party’s session is in the way and describes nothing of it', async () => {
    const { store } = storeOf({
      busyTimesOf: async () => [
        { startsAt: new Date('2026-12-27T15:45:00Z'), endsAt: new Date('2026-12-27T16:15:00Z') },
      ],
    });
    expect((await readOf(store)).get(SUNDAY.id)).toEqual([
      { durationMinutes: 45, addedMinutes: 15, free: true, blockedBy: null },
      { durationMinutes: 60, addedMinutes: 30, free: false, blockedBy: null },
    ]);
  });
});
