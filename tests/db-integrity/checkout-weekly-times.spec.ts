// 002:T236 (the owner's round 2, 1; R-API-9) — the checkout read's added fields over the real
// tables as the application role, the world committed and removed afterwards through an OWNER
// connection: a hold of two weekly times on a programme package answers both times, in the order
// the student chose them, each with its slot's day and start and its next start on that weekday
// and time in the slot's zone, and the assessment, the one session both previews name. The terms
// are passed as `weekly-times-holds.spec.ts` passes them (no setting read), so it passes on any
// weekday.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  currentHoldOf,
  holdsStore,
  type HoldTerms,
  placeHold,
} from '../../apps/api/src/modules/booking/index.js';
import { orderStandingsOf } from '../../apps/api/src/modules/payments/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import { piasters } from '../../packages/money/src/index.js';
import { secondsUntil } from '../../packages/time/src/calendar.js';
import { bindStandInEgpView } from './pricing.fixtures.js';

bindStandInEgpView();

const NO_PUSH = { record: async () => undefined };
const CAIRO = 'Africa/Cairo';
const HOUR_S = 3_600;
const WEEK_S = 7 * 24 * HOUR_S;

let database: Database;
const users: string[] = [];
const subjects: string[] = [];

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await closeDatabase(database);
  if (users.length === 0) return;
  const owner = new pg.Client({
    connectionString: specDatabaseUrl('DATABASE_URL_OWNER'),
    connectionTimeoutMillis: 5_000,
  });
  await owner.connect();
  try {
    await owner.query('BEGIN');
    await owner.query(
      'DELETE FROM "slot_holds" WHERE student_user_id = ANY($1) OR slot_id IN (SELECT id FROM "availability_slots" WHERE teacher_user_id = ANY($1))',
      [users],
    );
    await owner.query('DELETE FROM "availability_slots" WHERE teacher_user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "packages" WHERE teacher_user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "teacher_profiles" WHERE user_id = ANY($1)', [users]);
    await owner.query('DELETE FROM "subjects" WHERE id = ANY($1)', [subjects]);
    await owner.query('DELETE FROM "users" WHERE id = ANY($1)', [users]);
    await owner.query('COMMIT');
  } finally {
    await owner.end();
  }
});

async function person(): Promise<string> {
  const { id } = await database.user.create({
    data: {
      email: `checkout-times-${randomUUID()}@example.invalid`,
      gender: 'female',
      dateOfBirth: new Date('1990-01-01T00:00:00Z'),
      displayName: 'Probe person',
      preferredLanguage: 'ar',
      timezone: CAIRO,
      accountStatus: 'active',
    },
    select: { id: true },
  });
  users.push(id);
  return id;
}

/** An approved teacher with an ijazah programme package and two weekly times (Tuesday, Saturday). */
async function world() {
  const teacherId = await person();
  await database.teacherProfile.create({
    data: {
      chosenTracks: ['ijazah_track'],
      userId: teacherId,
      bio: 'Probe',
      qualificationSummary: 'Probe',
      verificationStatus: 'approved',
      applicationStatus: 'approved',
      payoutVerifiedAt: new Date('2026-10-01T00:00:00Z'),
    },
  });
  const { id: subjectId } = await database.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  subjects.push(subjectId);
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      track: 'ijazah_track',
      isProgramme: true,
      price30UsdCents: 500n,
      price45UsdCents: 600n,
      price60UsdCents: 700n,
      isActive: true,
    },
    select: { id: true },
  });
  const slot = async (dayOfWeek: number, startTimeLocal: Date) =>
    (
      await database.availabilitySlot.create({
        data: {
          teacherUserId: teacherId,
          dayOfWeek,
          startTimeLocal,
          durationMinutes: 60,
          timezone: CAIRO,
          isActive: true,
        },
        select: { id: true },
      })
    ).id;
  return {
    packageId,
    tuesday: await slot(2, new Date('1970-01-01T16:00:00Z')),
    saturday: await slot(6, new Date('1970-01-01T10:00:00Z')),
  };
}

async function termsNow(): Promise<HoldTerms> {
  const [row] = await database.$queryRaw<{ at: Date }[]>`SELECT clock_timestamp() AS at`;
  if (row === undefined) throw new Error('no clock');
  return {
    now: row.at,
    ttlMinutes: 10,
    graceMinutes: 5,
    leadHours: 24,
    bufferWeeks: async () => 0,
    windowDays: async () => 14,
    programme: async () => ({
      open: true,
      assessmentPrice_piasters: piasters(20_000),
      assessmentDurationMinutes: 30,
    }),
    weeklyTimes: async () => ({ enabled: true, cap: 7 }),
  };
}

/** The weekday (0 = Sunday) and `HH:MM` of `instant` in Cairo. */
function cairoOf(instant: string): { dayOfWeek: number; time: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: CAIRO,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const part = (type: string) => parts.find((one) => one.type === type)?.value ?? '';
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return { dayOfWeek: days.indexOf(part('weekday')), time: `${part('hour')}:${part('minute')}` };
}

describe('checkout.current’s weekly times and assessment (002:T236)', () => {
  it('answers both held times in the order chosen, each next start on its day and time, and the assessment', async () => {
    const on = await world();
    const student = await person();
    const studentOf = { userId: student, gender: 'female' as RequesterGender };
    const terms = await termsNow();
    await database.$transaction(
      (tx: Transaction) =>
        placeHold(
          tx,
          studentOf,
          { packageId: on.packageId, slotIds: [on.saturday, on.tuesday] },
          { terms, orders: orderStandingsOf, notices: NO_PUSH, store: holdsStore },
        ),
      { timeout: 30_000 },
    );
    const read = await termsNow();
    const held = await database.$transaction((tx: Transaction) =>
      currentHoldOf(tx, studentOf, read),
    );
    expect(held?.weeklyTimes?.map(({ slotId }) => slotId)).toEqual([on.saturday, on.tuesday]);
    expect(
      held?.weeklyTimes?.map(({ dayOfWeek, startTimeLocal }) => [dayOfWeek, startTimeLocal]),
    ).toEqual([
      [6, '10:00'],
      [2, '16:00'],
    ]);
    for (const time of held?.weeklyTimes ?? []) {
      expect(cairoOf(time.startsAt)).toEqual({
        dayOfWeek: time.dayOfWeek,
        time: time.startTimeLocal,
      });
      const ahead = secondsUntil(time.startsAt, read.now);
      expect(ahead).toBeGreaterThanOrEqual(24 * HOUR_S);
      expect(ahead).toBeLessThan(24 * HOUR_S + WEEK_S);
    }
    expect(held?.assessment).toEqual(held?.firstSession);
    expect(held?.assessment?.startsAt).toBe(held?.weeklyTimes?.[0]?.startsAt);
  });
});
