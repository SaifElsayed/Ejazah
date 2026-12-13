// 003:T142 (FR-419; SRS DEC-134, DEC-89 as amended): the read under «وصلك» over the real table,
// through the payments module's public entry (`payoutsStoreOver`'s `paidReleasesOf`, and
// `createPayouts`' `teacherDuesPaid`, which the paged procedure calls). One teacher's six releases
// on two enrollments: four marked paid, three of them at one instant (the tie) and one a day
// earlier, one unmarked, one cancelled excused (never marked, rule 94); another teacher's release
// marked paid at the same instant. Read two a page: the four paid ones newest first, the tie by id
// descending, each once across the pages; none unmarked, none cancelled, none of the other
// teacher's. Then 22 paid at one instant through the service: 20 and a cursor, then 2 and none.
// The owner's C1 (أ), 2026-12-13: the same read as the surface serves it, `createPayoutServices`'
// `teacher.paid` on a transaction of its own, for each of two teachers paid at one instant: each
// gets his own rows only. Each case builds its own rows, so specs running together never meet.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createPayouts,
  createPayoutServices,
  payoutsStoreOver,
} from '../../apps/api/src/modules/payments/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';

const store = payoutsStoreOver({ decrypt: () => '' });
const payouts = createPayouts({
  settings: { read: async (_key, schema) => schema.parse(72) },
  idempotency: {
    runOn: () => Promise.reject(new Error('the paged read writes nothing')),
  },
  store,
  log: { info: () => undefined },
});
type PaidCursor = { readonly markedAt: Date; readonly id: string };
const paidReleasesOfTeacher = (
  tx: Transaction,
  teacherUserId: string,
  page: { readonly after?: PaidCursor; readonly take: number },
) => store.paidReleasesOf(tx, teacherUserId, page);

const CAIRO = 'Africa/Cairo';
const TIE = new Date('2026-11-10T09:00:00Z');
const DAY_BEFORE = new Date('2026-11-09T09:00:00Z');
const DUE = new Date('2026-10-13T10:00:00Z');

let database: Database;

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await closeDatabase(database);
});

async function person(): Promise<string> {
  const { id } = await database.user.create({
    data: {
      email: `probe-${randomUUID()}@example.invalid`,
      gender: 'female',
      dateOfBirth: new Date('1990-01-01T00:00:00Z'),
      displayName: 'Probe person',
      preferredLanguage: 'ar',
      timezone: CAIRO,
      accountStatus: 'active',
    },
    select: { id: true },
  });
  return id;
}

/** A teacher's offer and one enrollment of a student with it. */
async function enrollmentOf(teacherId: string): Promise<string> {
  const { id: subjectId } = await database.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      sessionCount: 4,
      sessionDurationMinutes: 60,
      pricePiasters: 100_000n,
      isActive: true,
    },
    select: { id: true },
  });
  const { id: slotId } = await database.availabilitySlot.create({
    data: {
      teacherUserId: teacherId,
      dayOfWeek: 4,
      startTimeLocal: new Date('1970-01-01T09:00:00Z'),
      durationMinutes: 60,
      timezone: CAIRO,
      isActive: true,
    },
    select: { id: true },
  });
  const { id } = await database.enrollment.create({
    data: {
      studentUserId: await person(),
      teacherUserId: teacherId,
      packageId,
      slotId,
      snapshotPricePiasters: 100_000n,
      snapshotSessionCount: 4,
      snapshotDurationMinutes: 60,
      snapshotSubjectId: subjectId,
      snapshotSlotTimezone: CAIRO,
      status: 'pending_payment',
      purchasedAt: new Date('2026-10-01T08:00:00Z'),
      quotedFirstSessionLocalDate: new Date('2026-10-02T00:00:00Z'),
    },
    select: { id: true },
  });
  return id;
}

async function admin(): Promise<string> {
  const { id } = await database.adminUser.create({
    data: {
      email: `probe-admin-${randomUUID()}@example.invalid`,
      passwordHash: 'probe-hash',
      mfaSecretEncrypted: Buffer.from('probe'),
      displayName: 'Probe administrator',
      isActive: true,
    },
    select: { id: true },
  });
  return id;
}

/** Every milestone but the excused one, one release of each per enrollment (rule 62). */
const MILESTONES = [
  'recitation_end',
  'ijazah_half',
  'ijazah_end',
  'teacher_dropout',
  'student_complaint_close',
  'assessment',
  'programme_stopped',
  'direct_end',
] as const;

interface Release {
  readonly enrollmentId: string;
  readonly teacherUserId: string;
  readonly milestone: (typeof MILESTONES)[number] | 'dropout_excused';
  readonly amount: number;
  readonly markedAt?: Date;
  readonly cancelled?: true;
}

async function release(adminId: string, one: Release): Promise<string> {
  const { id } = await database.teacherShareRelease.create({
    data: {
      enrollmentId: one.enrollmentId,
      teacherUserId: one.teacherUserId,
      milestone: one.milestone,
      amountPiasters: BigInt(one.amount),
      dueAt: DUE,
      ...(one.markedAt === undefined ? {} : { markedAt: one.markedAt, markedByAdminId: adminId }),
      ...(one.cancelled === undefined
        ? {}
        : { cancelledAt: DUE, cancelledByAdminId: adminId, cancelReason: 'probe cancel' }),
    },
    select: { id: true },
  });
  return id;
}

describe('paidReleasesOfTeacher: «وصلك» over the real table (003:T142)', () => {
  it('pages the teacher’s paid releases newest first, the tie by id, each once, none of another’s', async () => {
    const adminId = await admin();
    const teacher = await person();
    const other = await person();
    const [first, second, others] = await Promise.all([
      enrollmentOf(teacher),
      enrollmentOf(teacher),
      enrollmentOf(other),
    ]);
    const paid = await Promise.all([
      release(adminId, {
        enrollmentId: first,
        teacherUserId: teacher,
        milestone: 'ijazah_half',
        amount: 175_000,
        markedAt: TIE,
      }),
      release(adminId, {
        enrollmentId: first,
        teacherUserId: teacher,
        milestone: 'ijazah_end',
        amount: 525_000,
        markedAt: TIE,
      }),
      release(adminId, {
        enrollmentId: second,
        teacherUserId: teacher,
        milestone: 'recitation_end',
        amount: 700_000,
        markedAt: TIE,
      }),
      release(adminId, {
        enrollmentId: second,
        teacherUserId: teacher,
        milestone: 'assessment',
        amount: 20_000,
        markedAt: DAY_BEFORE,
      }),
    ]);
    await Promise.all([
      release(adminId, {
        enrollmentId: first,
        teacherUserId: teacher,
        milestone: 'direct_end',
        amount: 1_000,
      }),
      release(adminId, {
        enrollmentId: second,
        teacherUserId: teacher,
        milestone: 'dropout_excused',
        amount: 2_000,
        cancelled: true,
      }),
      release(adminId, {
        enrollmentId: others,
        teacherUserId: other,
        milestone: 'recitation_end',
        amount: 3_000,
        markedAt: TIE,
      }),
    ]);
    const tied = paid.slice(0, 3).sort().reverse();
    const expected = [...tied, paid[3]];

    const read = (after?: PaidCursor) =>
      database.$transaction((tx) =>
        paidReleasesOfTeacher(tx, teacher, { ...(after === undefined ? {} : { after }), take: 2 }),
      );
    const one = await read();
    const lastOfOne = one.at(-1)!;
    const two = await read({ markedAt: lastOfOne.markedAt, id: lastOfOne.id });
    const lastOfTwo = two.at(-1)!;
    const three = await read({ markedAt: lastOfTwo.markedAt, id: lastOfTwo.id });

    expect([...one, ...two].map(({ id }) => id)).toEqual(expected);
    expect(three).toEqual([]);
    expect(one.map(({ markedAt }) => markedAt)).toEqual([TIE, TIE]);
    expect(two.map(({ markedAt }) => markedAt)).toEqual([TIE, DAY_BEFORE]);
    expect([...one, ...two].every((row) => row.teacherUserId === teacher)).toBe(true);
    expect(two[1]).toMatchObject({ milestone: 'assessment', amount_piasters: 20_000 });
  });

  it('answers nothing for a teacher with nothing paid', async () => {
    const teacher = await person();
    await expect(
      database.$transaction((tx) => paidReleasesOfTeacher(tx, teacher, { take: 21 })),
    ).resolves.toEqual([]);
  });

  it('pages 22 paid at one instant through the service: 20 and a cursor, then 2 and none, each once', async () => {
    const adminId = await admin();
    const teacher = await person();
    const enrollments = await Promise.all([1, 2, 3].map(() => enrollmentOf(teacher)));
    await Promise.all(
      enrollments
        .flatMap((enrollmentId) => MILESTONES.map((milestone) => ({ enrollmentId, milestone })))
        .slice(0, 22)
        .map(({ enrollmentId, milestone }, index) =>
          release(adminId, {
            enrollmentId,
            teacherUserId: teacher,
            milestone,
            amount: 10_000 + index,
            markedAt: TIE,
          }),
        ),
    );

    const first = await database.$transaction((tx) => payouts.teacherDuesPaid(tx, teacher, {}));
    const second = await database.$transaction((tx) =>
      payouts.teacherDuesPaid(tx, teacher, { cursor: first.nextCursor ?? '' }),
    );

    expect(first.items).toHaveLength(20);
    expect(first.nextCursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(second.items).toHaveLength(2);
    expect(second).not.toHaveProperty('nextCursor');
    const amounts = [...first.items, ...second.items].map(({ amount_piasters }) => amount_piasters);
    expect(new Set(amounts).size).toBe(22);
    expect(
      [...first.items, ...second.items].every(({ paidAt }) => paidAt === TIE.toISOString()),
    ).toBe(true);
  });

  it('answers each teacher his own page through the surface’s service, never the other’s', async () => {
    const adminId = await admin();
    const [one, two] = await Promise.all([person(), person()]);
    const [ofOne, ofTwo] = await Promise.all([enrollmentOf(one), enrollmentOf(two)]);
    await Promise.all([
      release(adminId, {
        enrollmentId: ofOne,
        teacherUserId: one,
        milestone: 'recitation_end',
        amount: 11_000,
        markedAt: TIE,
      }),
      release(adminId, {
        enrollmentId: ofTwo,
        teacherUserId: two,
        milestone: 'recitation_end',
        amount: 22_000,
        markedAt: TIE,
      }),
    ]);
    const surface = createPayoutServices({
      database,
      settings: { read: async (_key, schema) => schema.parse(72) },
      idempotency: {
        runOn: () => Promise.reject(new Error('the paged read writes nothing')),
      },
      cipher: { decrypt: () => '' },
      log: { info: () => undefined },
    }).teacher;

    const [pageOfOne, pageOfTwo] = await Promise.all([
      surface.paid(one, {}),
      surface.paid(two, {}),
    ]);

    expect(pageOfOne).toEqual({
      items: [{ part: 'recitation_end', amount_piasters: 11_000, paidAt: TIE.toISOString() }],
    });
    expect(pageOfTwo).toEqual({
      items: [{ part: 'recitation_end', amount_piasters: 22_000, paidAt: TIE.toISOString() }],
    });
  });
});
