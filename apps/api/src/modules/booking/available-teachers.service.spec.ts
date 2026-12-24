// 003:T137 (FR-416, new; the notes items 17, 18): «معلمون متاحون هذا الأسبوع» over its owners faked in
// memory. The teachers with an active package (catalog's offerings) each get their nearest free time
// by booking's own read (`nearestFreeSlots`, FR-335's rule: the predicate for booking with the
// requester's gender, R-201); those free within 7 days are kept, nearest first, ties by id, and 2 are
// answered (both code constants), each named through the predicate for discovery. None free this
// week: none, and the phone hides the section. The real predicate, in both gender directions, runs on
// the database in `tests/db-integrity/available-teachers.spec.ts`.
import { rateOfText } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { VisibleTeacher } from '../identity/index.js';
import {
  AVAILABLE_WITHIN_WEEKS,
  type AvailableTeacherReads,
  availableTeacherReads,
  availableTeachersOf,
  createAvailableTeachers,
} from './available-teachers.service.js';
import * as booking from './index.js';
import type { DiscoveryClock, NearestSlot } from './nearest-slot.service.js';
import { bindEgpView } from '../catalog/index.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindEgpView({
  database: {} as Transaction,
  rates: { ratesInForce: async () => new Map([['EGP', rateOfText('50')]]) },
  discounts: { discountOf: async () => null },
});

const tx = {} as Transaction;
const NOW = new Date('2026-12-14T10:00:00Z');
const CLOCK: DiscoveryClock = {
  now: NOW,
  leadHours: 12,
  bufferWeeks: async () => 1,
  windowDays: async () => 14,
};
const FEMALE = 'female' as RequesterGender;

const T1 = '0199d0a0-0000-7000-8000-0000000000c1';
const T2 = '0199d0a0-0000-7000-8000-0000000000c2';
const T3 = '0199d0a0-0000-7000-8000-0000000000c3';
const T4 = '0199d0a0-0000-7000-8000-0000000000c4';
const SUBJECT = '0199d0a0-0000-7000-8000-000000000051';

const slot = (startsAt: string): NearestSlot => ({ startsAt, timezone: 'Africa/Cairo' });

const visibleOf = (id: string, displayName: string): VisibleTeacher => ({
  id,
  displayName,
  gender: 'female',
  photoKey: null,
  bio: '',
  qualificationSummary: '',
  yearsTeaching: null,
  averageRating: null,
  reviewCount: 0,
});

function readsOf(nearest: Record<string, NearestSlot>, names: Record<string, string>) {
  const asked: { nearest: unknown[][]; visible: unknown[][] } = { nearest: [], visible: [] };
  const reads: AvailableTeacherReads = {
    // Two offerings of T1 (two tracks): one candidate.
    offerings: async () =>
      [T1, T1, T2, T3, T4].map((teacherUserId) => ({
        teacherUserId,
        subjectId: SUBJECT,
        track: 'recitation' as const,
        isProgramme: false,
      })),
    nearest: async (...args) => {
      asked.nearest.push(args.slice(1));
      return new Map(Object.entries(nearest));
    },
    visible: async (_tx, requester, query) => {
      asked.visible.push([requester, query]);
      return query.teacherIds.flatMap((id) =>
        names[id] === undefined ? [] : [visibleOf(id, names[id])],
      );
    },
  };
  return { reads, asked };
}

const NAMES = { [T1]: 'هدى', [T2]: 'مريم', [T3]: 'فاطمة', [T4]: 'زينب' };

describe('003:T137: «معلمون متاحون هذا الأسبوع» (FR-416)', () => {
  it('answers the two nearest free this week, nearest first, each with its time and zone', async () => {
    const { reads } = readsOf(
      {
        [T1]: slot('2026-12-17T08:00:00.000Z'),
        [T2]: slot('2026-12-15T08:00:00.000Z'),
        [T3]: slot('2026-12-16T08:00:00.000Z'),
      },
      NAMES,
    );
    expect(await availableTeachersOf(tx, FEMALE, CLOCK, undefined, reads)).toEqual({
      teachers: [
        { teacherId: T2, displayName: 'مريم', nearestSlot: slot('2026-12-15T08:00:00.000Z') },
        { teacherId: T3, displayName: 'فاطمة', nearestSlot: slot('2026-12-16T08:00:00.000Z') },
      ],
    });
  });

  it('keeps only a time within the 7 days from now, and none past it', async () => {
    expect(AVAILABLE_WITHIN_WEEKS).toBe(1);
    const { reads } = readsOf(
      {
        [T1]: slot('2026-12-21T09:59:00.000Z'),
        // Exactly 7 days on: next week.
        [T2]: slot('2026-12-21T10:00:00.000Z'),
      },
      NAMES,
    );
    const { teachers } = await availableTeachersOf(tx, FEMALE, CLOCK, undefined, reads);
    expect(teachers.map(({ teacherId }) => teacherId)).toEqual([T1]);
  });

  it('answers none when no teacher is free this week, so the section is hidden', async () => {
    const { reads } = readsOf({ [T1]: slot('2026-12-28T08:00:00.000Z') }, NAMES);
    expect(await availableTeachersOf(tx, FEMALE, CLOCK, undefined, reads)).toEqual({
      teachers: [],
    });
  });

  it('breaks a tie by the teacher’s id', async () => {
    const same = slot('2026-12-15T08:00:00.000Z');
    const { reads } = readsOf({ [T3]: same, [T1]: same, [T2]: same }, NAMES);
    const { teachers } = await availableTeachersOf(tx, FEMALE, CLOCK, undefined, reads);
    expect(teachers.map(({ teacherId }) => teacherId)).toEqual([T1, T2]);
  });

  it('asks the nearest times of each offering’s teacher once, with the requester’s gender, the clock and the programme’s floor', async () => {
    const { reads, asked } = readsOf({}, NAMES);
    await availableTeachersOf(tx, FEMALE, CLOCK, 60, reads);
    expect(asked.nearest).toEqual([[FEMALE, [T1, T2, T3, T4], CLOCK, 60]]);
  });

  it('names only the chosen, through the predicate for discovery with the requester’s gender', async () => {
    const { reads, asked } = readsOf(
      { [T1]: slot('2026-12-15T08:00:00.000Z'), [T2]: slot('2026-12-16T08:00:00.000Z') },
      NAMES,
    );
    await availableTeachersOf(tx, FEMALE, CLOCK, undefined, reads);
    expect(asked.visible).toEqual([[FEMALE, { purpose: 'discover', teacherIds: [T1, T2] }]]);
  });

  it('leaves out a chosen teacher the predicate no longer admits, never another in their place', async () => {
    const { reads } = readsOf(
      { [T1]: slot('2026-12-15T08:00:00.000Z'), [T2]: slot('2026-12-16T08:00:00.000Z') },
      { [T2]: 'مريم' },
    );
    const { teachers } = await availableTeachersOf(tx, FEMALE, CLOCK, undefined, reads);
    expect(teachers.map(({ teacherId }) => teacherId)).toEqual([T2]);
  });

  it('asks nothing more when no teacher has an active package', async () => {
    const { reads, asked } = readsOf({}, NAMES);
    const none: AvailableTeacherReads = { ...reads, offerings: async () => [] };
    expect(await availableTeachersOf(tx, FEMALE, CLOCK, undefined, none)).toEqual({ teachers: [] });
    expect(asked.nearest).toEqual([]);
    expect(asked.visible).toEqual([]);
  });
});

// Over the process's client, as `createNearestSlots`: the lead read first, the programme's floor
// handed to the nearest-slot read, everything on one transaction.
describe('003:T137: createAvailableTeachers', () => {
  it('reads the lead and the programme’s floor, and runs the read on one transaction', async () => {
    const TX = { tx: 'the read’s' } as unknown as Transaction;
    const database = {
      $transaction: (work: (on: unknown) => unknown) => work(TX),
    } as unknown as Database;
    const stored: Record<string, unknown> = {
      first_session_lead_hours: 12,
      assessment_price_egypt_usd_cents: 1_000,
      assessment_price_usd_cents: 1_000,
      assessment_duration_minutes: 45,
      recitation_assessment_price_egypt_usd_cents: 500,
      recitation_assessment_price_usd_cents: 500,
      recitation_assessment_duration_minutes: 30,
    };
    const settings: SettingsReader = {
      read: async (key, schema) => {
        if (!(key in stored)) throw new Error(`no setting ${key} in this spec`);
        return schema.parse(stored[key]);
      },
    };
    const { reads, asked } = readsOf({ [T1]: slot('2026-12-15T08:00:00.000Z') }, NAMES);
    const seen: unknown[] = [];
    const available = createAvailableTeachers({
      database,
      settings,
      now: () => NOW,
      reads: {
        ...reads,
        offerings: async (on) => {
          seen.push(on);
          return reads.offerings(on);
        },
      },
    });
    const answer = await available.of(FEMALE);
    expect(seen).toEqual([TX]);
    expect(asked.nearest).toEqual([
      [
        FEMALE,
        [T1, T2, T3, T4],
        expect.objectContaining({ now: NOW, leadHours: 12 }),
        { ijazah_track: 45, recitation: 30 },
      ],
    ]);
    expect(answer.teachers.map(({ teacherId }) => teacherId)).toEqual([T1]);
  });
});

// 003:T137's wiring (R3 integration, lane D's items 1 and 2; Q-D2): booking's entry exports the read,
// its owners' reads and its factory (the held probe `tests/db-integrity/available-teachers.spec.ts`
// reads them there), and `createDiscoveryServices`, which `main.ts` calls, binds the factory over the
// process's client into the discovery services' `available`.
describe('003:T137: booking’s entry and the discovery services', () => {
  it('exports the read, its owners’ reads and its factory from booking’s entry', () => {
    expect(booking.availableTeachersOf).toBe(availableTeachersOf);
    expect(booking.availableTeacherReads).toBe(availableTeacherReads);
    expect(booking.createAvailableTeachers).toBe(createAvailableTeachers);
  });

  it('binds `available` in the discovery services over the process’s client, with the requester’s gender', async () => {
    const TX = { tx: 'the read’s' } as unknown as Transaction;
    const database = {
      $transaction: (work: (on: unknown) => unknown) => work(TX),
    } as unknown as Database;
    const stored: Record<string, unknown> = {
      first_session_lead_hours: 12,
      assessment_price_egypt_usd_cents: 1_000,
      assessment_price_usd_cents: 1_000,
      assessment_duration_minutes: 45,
      recitation_assessment_price_egypt_usd_cents: 500,
      recitation_assessment_price_usd_cents: 500,
      recitation_assessment_duration_minutes: 30,
    };
    const settings: SettingsReader = {
      read: async (key, schema) => {
        if (!(key in stored)) throw new Error(`no setting ${key} in this spec`);
        return schema.parse(stored[key]);
      },
    };
    const { reads, asked } = readsOf({ [T2]: slot('2026-12-15T08:00:00.000Z') }, NAMES);
    const services = booking.createDiscoveryServices({
      catalog: {} as booking.DiscoveryCatalog,
      database,
      settings,
      now: () => NOW,
      availableReads: reads,
    });
    const answer = await services.available(FEMALE);
    expect(answer.teachers.map(({ teacherId }) => teacherId)).toEqual([T2]);
    expect(asked.nearest).toEqual([
      [
        FEMALE,
        [T1, T2, T3, T4],
        expect.objectContaining({ now: NOW, leadHours: 12 }),
        { ijazah_track: 45, recitation: 30 },
      ],
    ]);
  });
});
