// B-FA lane k (2026-12-01; the owner's «موافق على كله», typed in B-FA's implementing session; the
// review session's rule «adversarial for both new refusals and the word, in both gender directions
// plus a same-gender stranger, as the existing claim cases»; the owner's Q-p9 (a), «موافق»; SRS DEC-94's,
// DEC-116's and DEC-118's notes; FR-763, FR-756's note; R-GENDER-2, R-GENDER-4) — through the real
// surface against Postgres (`discovery-world.ts`), in both directions: a male requester and a female
// requester.
//
//   - `booking.programme.bookAgain` while its switch is off (FR-763; 006:T046, FR-793: the ijazah
//     track's own, `ijazah_book_again_enabled`): the student's own hold
//     reaches the checks and is refused by its cause (the world's programme package is an ijazah one,
//     so `assessment_needed` or `feature_off`); the other gender's student's hold and the own hold
//     named by a same-gender stranger answer as holds that never existed: the switch leaks nothing.
//   - `checkout.hold` while new bookings are off (002:T250, SRS DEC-165): refused by its cause and
//     switch the same on a teacher the student sees and on the other gender's, so the refusal says
//     nothing of the other gender's teacher.
//   - the «agreed» answer once the offer is sent (`not_held_offer_sent`, FR-756's note): the own
//     teacher is refused by that cause and nothing is written (a refusal is still taken); the other
//     gender's parties and a same-gender stranger naming the session answer as one that never existed.
//     The claim on the world's `done` assessment holds nothing, so the offer is sent while it waits.
//   - the lists' `notHeldAgreed` (Q-p9 (a)): the own agreed assessment carries it on the own
//     enrollment's sessions; the other gender's parties and a same-gender stranger read that enrollment
//     as one that never existed, and their own lists carry no `notHeldAgreed`.
//   - `sessions.get`'s `notHeldClaimOpen` (Q-p10 (a), the owner's «أيوة الاتنين»): each pair reads its own,
//     closed by its own claim only; the other gender's parties and a same-gender stranger read the
//     own session as one that never existed.
//   - The typed word of `settings.update` (FR-763) is the administrator surface's, which has no gender
//     direction: its refusals are `apps/api/src/modules/admin/settings.router.spec.ts`' and
//     `settings-top-switches.service.spec.ts`'.
//
// Not a registration of `registered-attacks.ts`: the procedures are registered there already
// (`booking.programme.bookAgain`, `sessions.assessmentNotHeld.*`, `enrollments.get`); this file holds
// the new refusals' and the new field's both-direction cases. Programmes are made for this file alone
// (`assessmentProgramme`, a new one per call).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import type { BookAgainInput } from '../../packages/contracts/src/index.js';
import {
  type AppCaller,
  type AssessmentProgramme,
  discoverySurface,
  visibleTo,
  withWorldSetting,
} from './discovery-world.js';
import { directions, expectAnswersAsNonexistent } from './procedure-harness.js';

const TIMEOUT_MS = 180_000;

const key = () => `top-switches-${randomUUID()}`;

/** The code and the cause a refusal carries through the surface. */
async function refusalOf(
  attempt: () => Promise<unknown>,
): Promise<{ code: unknown; cause: unknown }> {
  const thrown: unknown = await attempt().then(
    () => 'answered where it must be refused',
    (error: unknown) => error,
  );
  const cause: unknown = thrown instanceof Error ? thrown.cause : undefined;
  expect(cause).toBeInstanceOf(DomainError);
  const domain = cause as DomainError;
  return { code: domain.code, cause: domain.details?.find(({ path }) => path === 'cause')?.code };
}

const bookAgainOf = (caller: AppCaller, holdId: string, quoted: BookAgainInput['quoted']) =>
  caller.booking.programme.bookAgain({ holdId, quoted, idempotencyKey: key() });

const answerOf = (caller: AppCaller, sessionId: string, answer: 'agreed' | 'refused') =>
  caller.sessions.assessmentNotHeld.answer({ sessionId, answer, idempotencyKey: key() });

const claimOf = (caller: AppCaller, sessionId: string) =>
  caller.sessions.assessmentNotHeld.claim({
    sessionId,
    reason: 'لم تتم الجلسة',
    idempotencyKey: key(),
  });

const offerOf = (programme: AssessmentProgramme) =>
  programme.teacher.caller.programme.offer({
    enrollmentId: programme.enrollmentId,
    assessmentNotes: 'يحفظ جزء عم',
    durationMinutes: 45,
    sessionCount: 40,
    idempotencyKey: key(),
  });

describe.each(directions)(
  'the top switches and the «did not happen» answer, $name',
  { timeout: TIMEOUT_MS },
  ({ requester, other }) => {
    it('bookAgain while its switch is off: the own hold refused by its cause, the other gender’s and a stranger’s hidden', async () => {
      const surface = await discoverySurface();
      await Promise.all([surface.endHolds(requester), surface.endHolds(other)]);
      const holdOf = async (gender: typeof requester) => {
        const teacher = visibleTo(surface.world, gender)[0];
        if (teacher === undefined) throw new Error('no visible teacher');
        const held = await surface.student(gender).caller.checkout.hold({
          packageId: teacher.programmePackageId,
          slotId: teacher.slotId,
          idempotencyKey: key(),
        });
        const { price_piasters, sessionCount, sessionDurationMinutes, track } = held.summary;
        return {
          holdId: held.holdId,
          quoted: { price_piasters, sessionCount, sessionDurationMinutes, track },
        };
      };
      const own = await holdOf(requester);
      const theirs = await holdOf(other);
      const stranger = await surface.assessmentProgramme(requester);
      const mine = surface.student(requester).caller;
      try {
        // 006:T046 (rule d; FR-793): the world's programme package is an ijazah one, so its own switch.
        await withWorldSetting('ijazah_book_again_enabled', 0, async () => {
          const reached = await refusalOf(() => bookAgainOf(mine, own.holdId, own.quoted));
          expect(reached.code).toBe('CONFLICT');
          expect(['assessment_needed', 'feature_off']).toContain(reached.cause);
          await expectAnswersAsNonexistent(
            () => bookAgainOf(mine, theirs.holdId, theirs.quoted),
            () => bookAgainOf(mine, randomUUID(), theirs.quoted),
          );
          await expectAnswersAsNonexistent(
            () => bookAgainOf(stranger.student.caller, own.holdId, own.quoted),
            () => bookAgainOf(stranger.student.caller, randomUUID(), own.quoted),
          );
        });
      } finally {
        await Promise.all([surface.endHolds(requester), surface.endHolds(other)]);
      }
    });

    it('checkout.hold while new bookings are off: one refusal for a visible teacher, the other gender’s and one that never existed', async () => {
      const surface = await discoverySurface();
      await surface.endHolds(requester);
      const mine = surface.student(requester).caller;
      const [own, theirs] = [
        visibleTo(surface.world, requester)[0],
        visibleTo(surface.world, other)[0],
      ];
      if (own === undefined || theirs === undefined) throw new Error('no visible teacher');
      const holdOf = (packageId: string, slotId: string) => () =>
        mine.checkout.hold({ packageId, slotId, idempotencyKey: key() });
      await withWorldSetting('new_bookings_enabled', 0, async () => {
        for (const attempt of [
          holdOf(own.programmePackageId, own.slotId),
          holdOf(theirs.programmePackageId, theirs.slotId),
          holdOf(randomUUID(), randomUUID()),
        ]) {
          expect(await refusalOf(attempt)).toEqual({ code: 'CONFLICT', cause: 'feature_off' });
        }
      });
    });

    it('the «agreed» answer once the offer is sent: not_held_offer_sent to its teacher, hidden from the other gender and a stranger', async () => {
      const surface = await discoverySurface();
      const own = await surface.assessmentProgramme(requester);
      const theirs = await surface.assessmentProgramme(other);
      const stranger = await surface.assessmentProgramme(requester);
      await claimOf(own.student.caller, own.assessmentSessionId);
      // The world's assessment is `done`: the claim holds nothing, so the offer is sent.
      await expect(offerOf(own)).resolves.toBeDefined();
      expect(
        await refusalOf(() => answerOf(own.teacher.caller, own.assessmentSessionId, 'agreed')),
      ).toEqual({ code: 'CONFLICT', cause: 'not_held_offer_sent' });
      for (const party of [theirs.student, theirs.teacher, stranger.student, stranger.teacher]) {
        await expectAnswersAsNonexistent(
          () => answerOf(party.caller, own.assessmentSessionId, 'agreed'),
          () => answerOf(party.caller, randomUUID(), 'agreed'),
        );
      }
      await expect(
        answerOf(own.teacher.caller, own.assessmentSessionId, 'refused'),
      ).resolves.toMatchObject({ answer: 'refused' });
    });

    it('the lists’ notHeldAgreed reaches the own pair only, and never another pair’s list', async () => {
      const surface = await discoverySurface();
      const own = await surface.assessmentProgramme(requester);
      const theirs = await surface.assessmentProgramme(other);
      const stranger = await surface.assessmentProgramme(requester);
      await claimOf(own.student.caller, own.assessmentSessionId);
      await answerOf(own.teacher.caller, own.assessmentSessionId, 'agreed');
      const sessionsOf = async (caller: AppCaller, enrollmentId: string) =>
        (await caller.enrollments.get({ enrollmentId })).sessions;
      const agreed = (await sessionsOf(own.student.caller, own.enrollmentId)).find(
        ({ sessionId }) => sessionId === own.assessmentSessionId,
      );
      expect(agreed?.notHeldAgreed).toBe(true);
      for (const party of [theirs.student, stranger.student]) {
        await expectAnswersAsNonexistent(
          () => party.caller.enrollments.get({ enrollmentId: own.enrollmentId }),
          () => party.caller.enrollments.get({ enrollmentId: randomUUID() }),
        );
      }
      for (const pair of [theirs, stranger]) {
        const listed = await sessionsOf(pair.student.caller, pair.enrollmentId);
        expect(listed.some(({ notHeldAgreed }) => notHeldAgreed !== undefined)).toBe(false);
        const active = await pair.student.caller.enrollments.list({ tab: 'active' });
        expect(JSON.stringify(active)).not.toContain('notHeldAgreed');
        expect(JSON.stringify(active)).not.toContain(own.enrollmentId);
      }
    });

    it('sessions.get’s notHeldClaimOpen answers each pair its own, never another pair’s session', async () => {
      const surface = await discoverySurface();
      const own = await surface.assessmentProgramme(requester);
      const theirs = await surface.assessmentProgramme(other);
      const stranger = await surface.assessmentProgramme(requester);
      const openOf = async (caller: AppCaller, sessionId: string) =>
        (await caller.sessions.get({ sessionId })).notHeldClaimOpen;
      for (const pair of [own, theirs, stranger]) {
        for (const party of [pair.student, pair.teacher]) {
          expect(await openOf(party.caller, pair.assessmentSessionId)).toBe(true);
        }
      }
      await claimOf(own.student.caller, own.assessmentSessionId);
      for (const party of [own.student, own.teacher]) {
        expect(await openOf(party.caller, own.assessmentSessionId)).toBe(false);
      }
      for (const pair of [theirs, stranger]) {
        for (const party of [pair.student, pair.teacher]) {
          expect(await openOf(party.caller, pair.assessmentSessionId)).toBe(true);
          await expectAnswersAsNonexistent(
            () => party.caller.sessions.get({ sessionId: own.assessmentSessionId }),
            () => party.caller.sessions.get({ sessionId: randomUUID() }),
          );
        }
      }
    });
  },
);
