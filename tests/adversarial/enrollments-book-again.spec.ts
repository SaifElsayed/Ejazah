// 006:T052 (SRS DEC-146; FR-803, FR-761, FR-791; R-GENDER-1, R-GENDER-5): `enrollments.list`'s
// `bookAgainOpen` on the student's ended tab, attacked in both directions, a male requester and a
// female requester, over the real tables.
//
// The list itself asks no visibility predicate: it names the party of an enrollment whatever their
// state is now. The flag does, so a teacher the student may no longer see must read `false`, as a
// teacher with nothing to book reads, and never say why:
//   - suspended, banned, at verification required, deleted, deletion asked for, not approved, the
//     payout account not verified, and one of the other gender (no such enrollment can be made; a row
//     forced into the table must still not open a door);
//   - a visible teacher with no programme package on the track, one only inactive, one only on the
//     other track, or one who never held an assessment with this student (though with another).
// A control teacher is open in every case, so none can pass on an answer that is always `false`.
//
// Each case runs in one transaction that always ends by throwing: nothing is left behind.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import {
  assessmentsHeldAmong,
  bookAgainOpenAmong,
  enrollmentListsStore,
  studentEnrollmentsOf,
} from '../../apps/api/src/modules/booking/index.js';
import { assessmentOutcome } from '../../apps/api/src/modules/sessions/index.js';
import {
  closeDatabase,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import {
  specDatabaseUrl,
  whenDatabaseSpecs,
} from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { toErrorShape } from '../../apps/api/src/surfaces/procedures.js';
import { enrollmentsListOutput } from '../../packages/contracts/src/index.js';
import { discoverySurface } from './discovery-world.js';
import { addDays, addMinutes, dateColumnOf, localDateIn } from '../../packages/time/src/index.js';
import { bindStandInEgpView } from '../db-integrity/pricing.fixtures.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindStandInEgpView();

const database = whenDatabaseSpecs(() =>
  openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 2,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  }),
);
afterAll(() => closeDatabase(database));

const ROLLBACK = new Error('rolled back on purpose: the case leaves no row behind');

async function inRollback(attack: (tx: Transaction) => Promise<void>): Promise<void> {
  try {
    await database.$transaction(
      async (tx) => {
        await attack(tx);
        throw ROLLBACK;
      },
      { timeout: 60_000 },
    );
  } catch (error: unknown) {
    if (error !== ROLLBACK) throw error;
  }
}

type Gender = 'male' | 'female';
type Track = 'recitation' | 'ijazah_track';

const NOW = new Date('2026-11-30T12:00:00Z');
const CAIRO = 'Africa/Cairo';
/** Monday 5 October 2026, 18:00 in Cairo (UTC+3). */
const FIRST_SESSION = new Date('2026-10-05T15:00:00Z');
const SETTINGS: Readonly<Record<string, unknown>> = {
  book_again_enabled: 1,
  ijazah_book_again_enabled: 1,
  recitation_assessment_price_egypt_usd_cents: 400,
  recitation_assessment_price_usd_cents: 400,
  assessment_price_egypt_usd_cents: 600,
  assessment_price_usd_cents: 600,
  recitation_assessment_duration_minutes: 30,
  assessment_duration_minutes: 30,
};
const settingsWith = (over: Readonly<Record<string, unknown>> = {}): SettingsReader => ({
  async read(key, schema) {
    return schema.parse({ ...SETTINGS, ...over }[key]);
  },
});

async function person(tx: Transaction, gender: Gender, role: 'student' | 'teacher') {
  const { id } = await tx.user.create({
    data: {
      email: `adversarial-${randomUUID()}@example.invalid`,
      gender,
      dateOfBirth: new Date('1990-04-12'),
      displayName: role === 'teacher' ? 'معلم التجربة' : 'طالب التجربة',
      preferredLanguage: 'ar',
      timezone: 'Africa/Cairo',
      accountStatus: 'active',
    },
    select: { id: true },
  });
  if (role === 'teacher') {
    await tx.teacherProfile.create({
      data: {
        chosenTracks: ['recitation', 'ijazah_track'],
        userId: id,
        bio: '',
        qualificationSummary: '',
        verificationStatus: 'approved',
        payoutVerifiedAt: new Date('2026-10-20T09:00:00Z'),
      },
    });
  }
  return id;
}

async function subjectOf(tx: Transaction): Promise<string> {
  const { id } = await tx.subject.create({
    data: { nameAr: 'مادة التجربة', nameEn: `Probe ${randomUUID()}`, isActive: true },
    select: { id: true },
  });
  return id;
}

interface EndedOptions {
  readonly track?: Track;
  /** The package's own track and state now; the enrollment's track keeps its snapshot's. */
  readonly packageTrack?: Track;
  readonly packageActive?: boolean;
  readonly programmePackage?: boolean;
  /** Session 1's status; none, no session at all. */
  readonly assessment?: 'done' | 'cancelled_by_agreement' | null;
}

/** An ended programme of the pair: the teacher's programme package, completed, its assessment held. */
async function ended(
  tx: Transaction,
  subjectId: string,
  studentUserId: string,
  teacherUserId: string,
  {
    track = 'recitation',
    packageTrack = track,
    packageActive = true,
    programmePackage = true,
    assessment = 'done',
  }: EndedOptions = {},
): Promise<string> {
  const { id: packageId } = await tx.package.create({
    data: {
      teacherUserId,
      subjectId,
      track: packageTrack,
      isActive: packageActive,
      isProgramme: programmePackage,
      ...(programmePackage
        ? { price30UsdCents: 200n, price45UsdCents: 300n, price60UsdCents: 400n }
        : { sessionCount: 4, sessionDurationMinutes: 30, pricePiasters: 40_000n }),
    },
    select: { id: true },
  });
  // A slot of its own: one teacher may hold several of them here.
  const dayOfWeek = await tx.availabilitySlot.count({ where: { teacherUserId } });
  const { id: slotId } = await tx.availabilitySlot.create({
    data: {
      teacherUserId,
      dayOfWeek,
      startTimeLocal: new Date('1970-01-01T18:00:00Z'),
      durationMinutes: 30,
      timezone: 'Africa/Cairo',
      isActive: true,
    },
    select: { id: true },
  });
  const { id: enrollmentId } = await tx.enrollment.create({
    data: {
      studentUserId,
      teacherUserId,
      packageId,
      slotId,
      snapshotPricePiasters: 40_000n,
      snapshotSessionCount: 4,
      snapshotDurationMinutes: 30,
      snapshotSubjectId: subjectId,
      snapshotSlotTimezone: 'Africa/Cairo',
      snapshotTrack: track,
      status: 'completed',
      confirmedAt: new Date('2026-10-01T09:00:00Z'),
      purchasedAt: new Date('2026-10-01T09:00:00Z'),
      quotedFirstSessionLocalDate: new Date('2026-10-05T00:00:00Z'),
    },
    select: { id: true },
  });
  await tx.programme.create({
    data: {
      enrollmentId,
      state: 'closed',
      closedAt: new Date('2026-11-25T09:00:00Z'),
      track,
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: track === 'ijazah_track' ? 25 : null,
    },
  });
  if (assessment !== null) await sessionOf(tx, enrollmentId, 1, assessment);
  return enrollmentId;
}

/** A session of the enrollment, 30 minutes, each on a later day than the pair's sessions so far. */
async function sessionOf(
  tx: Transaction,
  enrollmentId: string,
  number: number,
  status: 'done' | 'cancelled_by_agreement' | 'both_no_show' | 'scheduled' | 'student_no_show',
  makeupForSessionId: string | null = null,
): Promise<string> {
  const { studentUserId, teacherUserId } = await tx.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
    select: { studentUserId: true, teacherUserId: true },
  });
  // Drawn from the pair's count, so no two sessions of one person overlap.
  const before = await tx.session.count({
    where: { OR: [{ studentUserId }, { teacherUserId }] },
  });
  const startsAt = new Date(addDays(FIRST_SESSION, before));
  const { id } = await tx.session.create({
    data: {
      enrollmentId,
      studentUserId,
      teacherUserId,
      sequenceNumber: number,
      status,
      makeupForSessionId,
      scheduledDateLocal: dateColumnOf(localDateIn(startsAt, CAIRO)),
      scheduledStartTimeLocal: new Date('1970-01-01T18:00:00Z'),
      timezone: 'Africa/Cairo',
      scheduledStartAt: startsAt,
      scheduledEndAt: new Date(addMinutes(startsAt, 30)),
    },
    select: { id: true },
  });
  return id;
}

/** The ended tab as the student reads it: each enrollment's flag, through the contract's output. */
async function flagsOf(
  tx: Transaction,
  studentUserId: string,
  gender: Gender,
  settings: SettingsReader = settingsWith(),
): Promise<ReadonlyMap<string, boolean | undefined>> {
  // A spec file may mint the requester's gender; the request context is the only other place.
  const student = { userId: studentUserId, gender: gender as RequesterGender };
  const answer = enrollmentsListOutput.parse(
    await studentEnrollmentsOf(
      tx,
      {
        ...enrollmentListsStore,
        ijazahRequestsOf: async () => new Map(),
        awaitingNameOf: async () => null,
        programmesOf: async () => new Map(),
        monthPaymentsOf: async () => new Map(),
      },
      studentUserId,
      { tab: 'ended' },
      { now: NOW, pageSize: 20 },
      async () => 14,
      (on, pairs) => bookAgainOpenAmong(on, student, pairs, settings),
    ),
  );
  return new Map(
    answer.items.map(({ enrollmentId, bookAgainOpen }) => [enrollmentId, bookAgainOpen]),
  );
}

const DIRECTIONS: readonly {
  readonly name: string;
  readonly own: Gender;
  readonly other: Gender;
}[] = [
  { name: 'a male requester', own: 'male', other: 'female' },
  { name: 'a female requester', own: 'female', other: 'male' },
];

describe.each(DIRECTIONS)('enrollments.list’s bookAgainOpen, $name', ({ own, other }) => {
  it('is false for every teacher the student may no longer see, and true for the one visible', async () => {
    await inRollback(async (tx) => {
      const subject = await subjectOf(tx);
      const student = await person(tx, own, 'student');
      const visible = await ended(tx, subject, student, await person(tx, own, 'teacher'));
      const hidden: Record<string, string> = {};
      const gone = async (name: string, change: (teacherId: string) => Promise<unknown>) => {
        const teacher = await person(tx, own, 'teacher');
        hidden[name] = await ended(tx, subject, student, teacher);
        await change(teacher);
      };
      for (const accountStatus of ['suspended', 'banned', 'verification_required'] as const) {
        await gone(accountStatus, (id) =>
          tx.user.update({ where: { id }, data: { accountStatus } }),
        );
      }
      await gone('deletion requested', (id) =>
        tx.user.update({ where: { id }, data: { deletionRequestedAt: NOW } }),
      );
      await gone('not approved', (userId) =>
        tx.teacherProfile.update({ where: { userId }, data: { verificationStatus: 'suspended' } }),
      );
      await gone('payout not verified', (userId) =>
        tx.teacherProfile.update({ where: { userId }, data: { payoutVerifiedAt: null } }),
      );
      // The account deleted as the erasure leaves it: its row kept, its person gone.
      await gone('deleted', (id) =>
        tx.user.update({
          where: { id },
          data: { deletedAt: NOW, email: null, displayName: null },
        }),
      );
      const flags = await flagsOf(tx, student, own);
      expect(flags.get(visible)).toBe(true);
      expect(
        Object.fromEntries(Object.entries(hidden).map(([name, id]) => [name, flags.get(id)])),
      ).toEqual(Object.fromEntries(Object.keys(hidden).map((name) => [name, false])));
    });
  });

  it('never opens a teacher of the other gender, whatever the rows say', async () => {
    await inRollback(async (tx) => {
      const subject = await subjectOf(tx);
      const student = await person(tx, own, 'student');
      const teacher = await person(tx, own, 'teacher');
      await ended(tx, subject, student, teacher);
      const pair = [{ teacherUserId: teacher, track: 'recitation' as const }];
      const asked = (gender: Gender) =>
        bookAgainOpenAmong(
          tx,
          { userId: student, gender: gender as RequesterGender },
          pair,
          settingsWith(),
        );
      const asOwn = await asked(own);
      const asOther = await asked(other);
      expect(pair.map((one) => asOwn.has(one))).toEqual([true]);
      expect(pair.map((one) => asOther.has(one))).toEqual([false]);
    });
  });

  it('needs an active programme package on the enrollment’s own track', async () => {
    await inRollback(async (tx) => {
      const subject = await subjectOf(tx);
      const student = await person(tx, own, 'student');
      const of = async (options: EndedOptions) =>
        ended(tx, subject, student, await person(tx, own, 'teacher'), options);
      const cases = {
        open: await of({}),
        inactive: await of({ packageActive: false }),
        onTheOtherTrack: await of({ packageTrack: 'ijazah_track' }),
        oldStyle: await of({ programmePackage: false }),
      };
      const flags = await flagsOf(tx, student, own);
      expect(
        Object.fromEntries(Object.entries(cases).map(([name, id]) => [name, flags.get(id)])),
      ).toEqual({ open: true, inactive: false, onTheOtherTrack: false, oldStyle: false });
    });
  });

  it('needs this student’s own assessment; another student’s says nothing', async () => {
    await inRollback(async (tx) => {
      const subject = await subjectOf(tx);
      const teacher = await person(tx, own, 'teacher');
      const assessed = await person(tx, own, 'student');
      const theirs = await ended(tx, subject, assessed, teacher);
      const never = await person(tx, own, 'student');
      const mine = await ended(tx, subject, never, teacher, {
        assessment: 'cancelled_by_agreement',
      });
      expect((await flagsOf(tx, assessed, own)).get(theirs)).toBe(true);
      const flags = await flagsOf(tx, never, own);
      expect([...flags]).toEqual([[mine, false]]);
    });
  });

  it('is closed on the track whose switch is off, the other track’s open', async () => {
    await inRollback(async (tx) => {
      const subject = await subjectOf(tx);
      const student = await person(tx, own, 'student');
      const recitation = await ended(tx, subject, student, await person(tx, own, 'teacher'));
      const ijazah = await ended(tx, subject, student, await person(tx, own, 'teacher'), {
        track: 'ijazah_track',
      });
      const both = async (over: Readonly<Record<string, unknown>>) => {
        const flags = await flagsOf(tx, student, own, settingsWith(over));
        return [flags.get(recitation), flags.get(ijazah)];
      };
      expect(await both({})).toEqual([true, true]);
      expect(await both({ book_again_enabled: 0 })).toEqual([false, true]);
      expect(await both({ ijazah_book_again_enabled: 0 })).toEqual([true, false]);
    });
  });
});

// The page's one read against `bookAgain`'s own, which asks sessions an enrollment at a time.
it('assessmentsHeldAmong says «held» exactly where sessions’ assessmentOutcome says delivered', async () => {
  await inRollback(async (tx) => {
    const subject = await subjectOf(tx);
    const student = await person(tx, 'female', 'student');
    const chain = async (
      ...statuses: readonly ('done' | 'both_no_show' | 'cancelled_by_agreement' | 'scheduled')[]
    ) => {
      const teacher = await person(tx, 'female', 'teacher');
      const id = await ended(tx, subject, student, teacher, { assessment: null });
      let last: string | null = null;
      for (const [index, status] of statuses.entries()) {
        last = await sessionOf(tx, id, index === 0 ? 1 : index + 10, status, last);
      }
      return id;
    };
    const ids = [
      await chain(),
      await chain('done'),
      await chain('scheduled'),
      await chain('cancelled_by_agreement'),
      await chain('cancelled_by_agreement', 'done'),
      await chain('both_no_show'),
      await chain('both_no_show', 'both_no_show'),
      await chain('cancelled_by_agreement', 'scheduled'),
    ];
    const one: boolean[] = [];
    for (const id of ids) one.push((await assessmentOutcome(tx, id)).kind === 'delivered');
    const held = await assessmentsHeldAmong(tx, ids);
    expect(ids.map((id) => held.has(id))).toEqual(one);
    expect(one).toEqual([false, true, false, false, true, false, true, false]);
  });
});

// The whole path: the procedure as a phone calls it, the gender the session's alone.
describe.each(DIRECTIONS)('enrollments.list through the surface, $name', ({ own, other }) => {
  it('answers the own student open whatever gender the input claims, and closed once the teacher is suspended', async () => {
    const surface = await discoverySurface();
    const pair = await surface.assessmentProgramme(own);
    const { enrollmentId } = pair;
    await database.programme.update({
      where: { enrollmentId },
      data: { state: 'closed', closedAt: new Date() },
    });
    await database.enrollment.update({
      where: { id: enrollmentId },
      data: { status: 'completed' },
    });
    const flag = async (extra: Readonly<Record<string, unknown>> = {}) =>
      (await pair.student.caller.enrollments.list({ tab: 'ended', ...extra } as never)).items.find(
        (item) => item.enrollmentId === enrollmentId,
      )?.bookAgainOpen;
    expect(await flag()).toBe(true);
    expect(await flag({ gender: other })).toBe(true);
    await database.user.update({
      where: { id: pair.teacher.userId },
      data: { accountStatus: 'suspended' },
    });
    expect(await flag()).toBe(false);
  }, 180_000);
});

// 006:T050 (R4; the owner's approval of 2026-12-15): `programme.get` says to the student alone that the
// offer lapsed unpaid, with the same rule's answer on booking again; of every other closing it says
// only that the programme closed. The reasons name an administrator's or an account's matter
// (`teacher_suspended`, `gender_correction`, `account_deleted`), so none may be read or guessed.
describe.each(DIRECTIONS)(
  'programme.get’s offerLapsed through the surface, $name',
  ({ own, other }) => {
    const OTHER_REASONS = [
      'offer_declined',
      'assessment_refused',
      'programme_stopped',
      'assessment_not_suitable',
      'admin',
      'gender_correction',
      'teacher_suspended',
      'account_deleted',
    ] as const;

    it('says the lapse to the own student only, and no other reason to anyone', async () => {
      const surface = await discoverySurface();
      const pair = await surface.offeredProgramme(own);
      const { enrollmentId } = pair;
      await database.programme.update({
        where: { enrollmentId },
        data: { state: 'closed', closedAt: new Date() },
      });
      const closedFor = (cancellationReason: 'offer_lapsed' | (typeof OTHER_REASONS)[number]) =>
        database.enrollment.update({
          where: { id: enrollmentId },
          data: { status: 'cancelled', cancellationReason },
        });
      const asStudent = () => pair.student.caller.programme.get({ enrollmentId });

      await closedFor('offer_lapsed');
      const lapsed = (await asStudent()) as { readonly offerLapsed?: unknown };
      expect(lapsed.offerLapsed).toEqual({ bookAgainOpen: true });
      const teacherRead = await pair.teacher.caller.programme.get({ enrollmentId });
      expect(teacherRead).not.toHaveProperty('offerLapsed');
      for (const gender of [own, other]) {
        const stranger = await surface.offeredProgramme(gender);
        for (const { caller } of [stranger.student, stranger.teacher]) {
          const refusal: unknown = await caller.programme
            .get({ enrollmentId })
            .catch((error: unknown) => error);
          expect(toErrorShape(refusal as Parameters<typeof toErrorShape>[0]).body).toEqual({
            code: 'NOT_FOUND',
            message: 'Not found.',
          });
        }
      }

      // Every other closing reads the same to the student, whatever its reason.
      const answers = new Set<string>();
      for (const reason of OTHER_REASONS) {
        await closedFor(reason);
        const answer = await asStudent();
        expect(answer).not.toHaveProperty('offerLapsed');
        expect(JSON.stringify(answer)).not.toContain(reason);
        answers.add(JSON.stringify(answer));
      }
      expect(answers.size).toBe(1);
    }, 180_000);

    it('closes booking again, the lapse still said, once the teacher is suspended or of the other gender', async () => {
      const surface = await discoverySurface();
      const pair = await surface.offeredProgramme(own);
      const { enrollmentId } = pair;
      await database.programme.update({
        where: { enrollmentId },
        data: { state: 'closed', closedAt: new Date() },
      });
      await database.enrollment.update({
        where: { id: enrollmentId },
        data: { status: 'cancelled', cancellationReason: 'offer_lapsed' },
      });
      const said = async () =>
        ((await pair.student.caller.programme.get({ enrollmentId })) as { offerLapsed?: unknown })
          .offerLapsed;
      expect(await said()).toEqual({ bookAgainOpen: true });
      await surface.setGender(pair.teacher.userId, other);
      expect(await said()).toEqual({ bookAgainOpen: false });
      await surface.setGender(pair.teacher.userId, own);
      await database.user.update({
        where: { id: pair.teacher.userId },
        data: { accountStatus: 'suspended' },
      });
      expect(await said()).toEqual({ bookAgainOpen: false });
    }, 180_000);
  },
);
