// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-761, FR-760; R-GENDER-2, R-GENDER-4) —
// `booking.programme.bookAgain`'s attacks, through the real user surface, in both gender directions
// (the harness runs each attack as a male requester against female teachers and as a female
// requester against male teachers).
//
// The student's own hold of a visible teacher's programme package (`programmePackageId`, the ijazah
// track's in the world, with no earlier assessment) reaches `bookAgain`'s checks, answered CONFLICT
// `assessment_needed` (or `feature_off`); anyone else's hold, the other gender's above all,
// answers exactly as a hold that never existed, and nothing is written on it. 006:T046 (B-MW;
// FR-791, FR-793): the ijazah track now books again behind its own switch, so these attacks are the
// ijazah track's path in both directions.
//
//   directCall            the own hold reaches the checks; the other gender's student's hold is hidden.
//   forgedId              the other gender's hold with the own quote, the parties' user ids and the
//                         teacher's package sent as the hold: hidden.
//   guessedId             random ids and the other hold's neighbour, upper-cased too: hidden.
//   tamperedToken         a tampered bearer token: 401 before anything is read.
//   clientSuppliedGender  a `gender` field naming the other gender is ignored.
import { randomUUID } from 'node:crypto';

import { expect } from 'vitest';

import type { BookAgainInput } from '../../packages/contracts/src/index.js';
import { toErrorShape } from '../../apps/api/src/surfaces/procedures.js';
import {
  expectUnauthenticated,
  neighbourOf,
  surfaceFor,
  tamperedTokens,
} from './discovery.attacks.js';
import type { AppCaller, SeededTeacher } from './discovery-world.js';
import {
  type Direction,
  expectAnswersAsNonexistent,
  type ProcedureAttacks,
} from './procedure-harness.js';

const key = () => randomUUID();

/** `bookAgain`'s refusals: each proves the call reached the checks past the hold's owner. */
// 006:T034 (B-FA lane k, rule d; FR-764): the creation switch closes no booking.
const BOOK_AGAIN_CAUSES = ['assessment_needed', 'feature_off'];

/** The requester's hold of the teacher's programme package: the hold and the summary it showed. */
async function programmeHeldBy(caller: AppCaller, teacher: SeededTeacher | undefined) {
  if (teacher === undefined) throw new Error('no visible teacher');
  const held = await caller.checkout.hold({
    packageId: teacher.programmePackageId,
    slotId: teacher.slotId,
    idempotencyKey: key(),
  });
  const { summary } = held;
  return {
    holdId: held.holdId,
    quoted: {
      price_piasters: summary.price_piasters,
      sessionCount: summary.sessionCount,
      sessionDurationMinutes: summary.sessionDurationMinutes,
      track: summary.track,
    },
  };
}

type Quoted = Awaited<ReturnType<typeof programmeHeldBy>>['quoted'];

const bookAgainOf = (caller: AppCaller, holdId: string, quoted: Quoted, extra: object = {}) =>
  caller.booking.programme.bookAgain({
    holdId,
    quoted,
    idempotencyKey: key(),
    ...extra,
  } as BookAgainInput);

/** `bookAgain` answers as on a hold that never existed. */
function expectHidden(
  caller: AppCaller,
  holdId: string,
  quoted: Quoted,
  extra: object = {},
): Promise<void> {
  return expectAnswersAsNonexistent(
    () => bookAgainOf(caller, holdId, quoted, extra),
    () => bookAgainOf(caller, randomUUID(), quoted, extra),
  );
}

/** The own hold reaches `bookAgain`'s checks: one of its causes, or booked. */
async function expectReached(
  caller: AppCaller,
  holdId: string,
  quoted: Quoted,
  extra: object = {},
): Promise<void> {
  const outcome: unknown = await bookAgainOf(caller, holdId, quoted, extra).then(
    (answer) => answer,
    (error: unknown) => error,
  );
  if (outcome instanceof Error) {
    const body = toErrorShape(outcome as Parameters<typeof toErrorShape>[0]).body;
    expect(body.code).toBe('CONFLICT');
    expect(BOOK_AGAIN_CAUSES).toContain(body.details?.find(({ path }) => path === 'cause')?.code);
  } else {
    expect(outcome).toMatchObject({ enrollmentId: expect.any(String) });
  }
}

/** Each student holds a visible teacher's programme package of their own gender. */
async function programmeHoldsFor(direction: Direction) {
  const found = await surfaceFor(direction);
  const other = found.surface.student(direction.other);
  const otherVisible = found.excluded.filter(
    ({ gender, state }) => gender === direction.other && state === 'plainName',
  );
  const [own, theirs] = await Promise.all([
    programmeHeldBy(found.caller, found.visible[0]),
    programmeHeldBy(other.caller, otherVisible[0]),
  ]);
  return { ...found, own, theirs, theirTeacher: otherVisible[0] };
}

const bookAgain: ProcedureAttacks = {
  path: 'booking.programme.bookAgain',
  holds: 'R-GENDER-2, R-GENDER-4, R-GENDER-5, FR-761, FR-410',
  attacks: {
    async directCall(direction) {
      const { caller, own, theirs } = await programmeHoldsFor(direction);
      await expectHidden(caller, theirs.holdId, theirs.quoted);
      await expectReached(caller, own.holdId, own.quoted);
    },

    async forgedId(direction) {
      const { surface, caller, own, theirs, theirTeacher } = await programmeHoldsFor(direction);
      for (const forged of [
        theirs.holdId,
        surface.student(direction.other).userId,
        theirTeacher?.id ?? randomUUID(),
        theirTeacher?.programmePackageId ?? randomUUID(),
      ]) {
        await expectHidden(caller, forged, own.quoted);
      }
      await expectReached(caller, own.holdId, own.quoted);
    },

    async guessedId(direction) {
      const { caller, own, theirs } = await programmeHoldsFor(direction);
      for (const guessed of [
        randomUUID(),
        neighbourOf(theirs.holdId),
        neighbourOf(theirs.holdId).toUpperCase(),
      ]) {
        await expectHidden(caller, guessed, own.quoted);
      }
      await expectReached(caller, own.holdId, own.quoted);
    },

    async tamperedToken(direction) {
      const { surface, own } = await programmeHoldsFor(direction);
      const mine = surface.student(direction.requester);
      const theirs = surface.student(direction.other);
      for (const token of tamperedTokens(direction, mine.accessToken, theirs.sessionId)) {
        const tampered = await surface.bearing(token);
        await expectUnauthenticated(() => bookAgainOf(tampered, own.holdId, own.quoted));
      }
    },

    async clientSuppliedGender(direction) {
      const { caller, own, theirs } = await programmeHoldsFor(direction);
      await expectHidden(caller, theirs.holdId, theirs.quoted, { gender: direction.other });
      await expectReached(caller, own.holdId, own.quoted, { gender: direction.other });
    },
  },
};

export const bookAgainAttacks: readonly ProcedureAttacks[] = [bookAgain];
