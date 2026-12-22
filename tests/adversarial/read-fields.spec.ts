// B-FA lane x (T030; the owner's approval of lane p's questions, «موافق», review session, 2026-12-01;
// the review session's condition «for each new student or teacher field, an adversarial case in both
// gender directions: another student or teacher reading it gets nothing») — the read fields the
// phone's screens gained, through the real surface against Postgres (`discovery-world.ts`), in both
// directions: a male requester and a female requester.
//
//   - `sessions.get`'s `notHeldClaim` (Q-p1): a waiting claim reaches both parties of the assessment;
//     the other gender's parties and a stranger of the same gender read the session as one that
//     never existed (404, `NOT_FOUND`, no field).
//   - `sessions.get`'s `noTimeCancelOpensAt` (Q-p2): the own student reads the instant (the teacher
//     postponed Monday 2026-11-30 10:00 Cairo, 3 days: Thursday 00:00 Cairo), the teacher null; no
//     one else reaches it.
//   - `programme.get`'s `assessmentKind` and `refundRequestOpen` (Q-p3), and the teacher's `offerTerms`
//     the slot and the prices only (Q-p5's track and fee removed, B-FA lane k, the owner's «شيل الخمسة»):
//     each party its own; the other gender's parties and a stranger answered as a nonexistent programme.
//   - 006:T046: `programme.get`'s `offer.assessmentNotes`, both parties alike; no one else reaches it.
//   - `discovery.teacher`'s `bookAgainOpen` (Q-p4): 006:T046 (FR-791, rule d) true on the ijazah
//     programme package for the student this teacher assessed on that track, false for a student of
//     the same gender she never assessed; the other gender's student reads no profile at all.
//   (Q-p8, `teacher.packages.setRenewal`'s late lists' `studentName`, went with the package's switch:
//   B-FA lane r2, 2026-12-01; the switch is each enrollment's, `programme-renewal-switch.spec.ts`.)
//
// Not a registration of `registered-attacks.ts`: these are fields of procedures registered there
// already (`sessions.get`, `programme.get`, `discovery.teacher`); this file is the fields' own
// both-direction cases beside them. The claim and the postponement are written on programmes made
// for this file alone (`assessmentProgramme`, a new one per call).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import {
  closeDatabase,
  type Database,
  openDatabase,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import {
  specDatabaseUrl,
  whenDatabaseSpecs,
} from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { type AppCaller, discoverySurface } from './discovery-world.js';
import { directions, expectAnswersAsNonexistent } from './procedure-harness.js';

const TIMEOUT_MS = 180_000;

const database = whenDatabaseSpecs(() =>
  openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 2,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  }),
);

afterAll(async () => {
  if (database !== undefined) await closeDatabase(database);
});

/** Monday 2026-11-30 10:00 Cairo; 3 days on, the cancel is admitted from Thursday 00:00 Cairo. */
const POSTPONED = new Date('2026-11-30T08:00:00Z');
const OPENS_AT = '2026-12-02T22:00:00.000Z';

const sessionOf = (caller: AppCaller, sessionId: string) => caller.sessions.get({ sessionId });
const programmeOf = (caller: AppCaller, enrollmentId: string) =>
  caller.programme.get({ enrollmentId });

describe.each(directions)(
  'the read fields, $name',
  { timeout: TIMEOUT_MS },
  ({ requester, other }) => {
    it('sessions.get’s waiting claim reaches both parties, and no one else reaches the session', async () => {
      const surface = await discoverySurface();
      const own = await surface.assessmentProgramme(requester);
      const theirs = await surface.assessmentProgramme(other);
      await own.teacher.caller.sessions.assessmentNotHeld.claim({
        sessionId: own.assessmentSessionId,
        reason: 'لم يحضر الطالب',
        idempotencyKey: `read-fields-${randomUUID()}`,
      });
      for (const party of [own.student, own.teacher]) {
        expect((await sessionOf(party.caller, own.assessmentSessionId)).notHeldClaim).toMatchObject(
          {
            by: 'teacher',
            reason: 'لم يحضر الطالب',
          },
        );
      }
      for (const stranger of [theirs.student, theirs.teacher, surface.student(requester)]) {
        await expectAnswersAsNonexistent(
          () => sessionOf(stranger.caller, own.assessmentSessionId),
          () => sessionOf(stranger.caller, randomUUID()),
        );
      }
    });

    it('sessions.get’s noTimeCancelOpensAt: the own student the instant, the teacher null, no one else', async () => {
      const surface = await discoverySurface();
      const own = await surface.assessmentProgramme(requester);
      const theirs = await surface.assessmentProgramme(other);
      // The teacher's postponement as `sessions.postpone` leaves it (rule 91's column), in this spec.
      await database?.programme.update({
        where: { enrollmentId: own.enrollmentId },
        data: { teacherPostponedAt: POSTPONED },
      });
      expect(
        (await sessionOf(own.student.caller, own.assessmentSessionId)).noTimeCancelOpensAt,
      ).toBe(OPENS_AT);
      expect(
        (await sessionOf(own.teacher.caller, own.assessmentSessionId)).noTimeCancelOpensAt,
      ).toBeNull();
      for (const stranger of [theirs.student, theirs.teacher, surface.student(requester)]) {
        await expectAnswersAsNonexistent(
          () => sessionOf(stranger.caller, own.assessmentSessionId),
          () => sessionOf(stranger.caller, randomUUID()),
        );
      }
    });

    it('programme.get’s assessment kind, refund request and offer terms: each party its own, no one else', async () => {
      const surface = await discoverySurface();
      const own = await surface.assessmentProgramme(requester);
      const theirs = await surface.assessmentProgramme(other);
      const student = await programmeOf(own.student.caller, own.enrollmentId);
      expect(student).toMatchObject({
        assessmentKind: 'paid',
        refundRequestOpen: false,
        offerTerms: null,
      });
      const teacher = await programmeOf(own.teacher.caller, own.enrollmentId);
      expect(teacher).toMatchObject({ assessmentKind: 'paid', refundRequestOpen: false });
      // 006:T035 (FR-765): and the offer's cap, the teacher's own.
      expect(Object.keys(teacher.offerTerms ?? {}).sort()).toEqual([
        // 006:T040 (2026-12-03, FR-771, §H 45 and 52): the enrollment's times, the teacher's own free times
        // for a swap and the student's preferences, all on the teacher's own offer.
        'freeTimes',
        // 006:T049 (rule d; FR-796 as amended): the pair's notes, on every offer's form; null with none.
        'lastNotes',
        'maxSessionCount',
        'preferences',
        'prices',
        'slotMinutes',
        'times',
      ]);
      for (const stranger of [theirs.student, theirs.teacher, surface.student(requester)]) {
        await expectAnswersAsNonexistent(
          () => programmeOf(stranger.caller, own.enrollmentId),
          () => programmeOf(stranger.caller, randomUUID()),
        );
      }
    });

    // 006:T046 (SRS DEC-128; FR-794, FR-795): the offer's «ملاحظات التقييم» reach the programme's two
    // parties; the other gender's parties and a stranger of the same gender read no programme.
    it('programme.get’s offer.assessmentNotes: both parties read the notes sent; no one else reaches them', async () => {
      const surface = await discoverySurface();
      const own = await surface.assessmentProgramme(requester);
      const theirs = await surface.assessmentProgramme(other);
      const notes = 'يحفظ جزء عم، وتجويده يحتاج إلى مراجعة';
      await own.teacher.caller.programme.offer({
        enrollmentId: own.enrollmentId,
        assessmentNotes: notes,
        durationMinutes: 45,
        sessionCount: 40,
        idempotencyKey: randomUUID(),
      });
      for (const party of [own.student, own.teacher]) {
        expect((await programmeOf(party.caller, own.enrollmentId)).offer).toMatchObject({
          assessmentNotes: notes,
        });
      }
      for (const stranger of [theirs.student, theirs.teacher, surface.student(requester)]) {
        await expectAnswersAsNonexistent(
          () => programmeOf(stranger.caller, own.enrollmentId),
          () => programmeOf(stranger.caller, randomUUID()),
        );
      }
    });

    // PR #183 r1 M2 (002:T248, SRS DEC-163): the years of teaching on the public page.
    it('discovery.teacher’s yearsTeaching: read by a student of the teacher’s gender; the other gender reads no profile', async () => {
      const surface = await discoverySurface();
      const own = await surface.assessmentProgramme(requester);
      const theirs = await surface.assessmentProgramme(other);
      if (database === undefined) throw new Error('no database');
      await database.teacherProfile.update({
        where: { userId: own.teacher.userId },
        data: { yearsTeaching: 12 },
      });
      const teacherId = own.teacher.userId;
      const profile = await own.student.caller.discovery.teacher({ teacherId });
      expect(profile.yearsTeaching).toBe(12);
      await expectAnswersAsNonexistent(
        () => theirs.student.caller.discovery.teacher({ teacherId }),
        () => theirs.student.caller.discovery.teacher({ teacherId: randomUUID() }),
      );
    });

    it('discovery.teacher’s bookAgainOpen: true on the ijazah package for the assessed student (006:T046), false for another; the other gender reads no profile', async () => {
      const surface = await discoverySurface();
      const own = await surface.assessmentProgramme(requester);
      const theirs = await surface.assessmentProgramme(other);
      const profile = await own.student.caller.discovery.teacher({ teacherId: own.teacher.userId });
      const programmes = profile.packages.filter((one) => one.isProgramme === true);
      expect(programmes.length).toBeGreaterThan(0);
      for (const one of programmes) {
        expect(one).toMatchObject({ track: 'ijazah_track', bookAgainOpen: true });
      }
      const stranger = await surface.student(requester).caller.discovery.teacher({
        teacherId: own.teacher.userId,
      });
      for (const one of stranger.packages.filter((each) => each.isProgramme === true)) {
        expect(one).toMatchObject({ track: 'ijazah_track', bookAgainOpen: false });
      }
      await expectAnswersAsNonexistent(
        () => theirs.student.caller.discovery.teacher({ teacherId: own.teacher.userId }),
        () => theirs.student.caller.discovery.teacher({ teacherId: randomUUID() }),
      );
    });
  },
);
