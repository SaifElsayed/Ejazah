// 006:T026 of specs/006-programme (B-FA; SRS DEC-115; FR-738 to FR-745, FR-760; R-GENDER-2,
// R-GENDER-4) — `booking.assessment`'s attacks, through the real user surface, in both gender
// directions (the harness runs each attack as a male requester against female teachers and as a
// female requester against male teachers).
//
// `booking.assessment.bookFree`: the student's own hold of a visible teacher's programme package
// (`programmePackageId`) reaches the free booking's checks, answered CONFLICT with a free cause
// (with no open ijazah offer in the world, `free_off`) or, were an offer open, booked; anyone
// else's hold, the other gender's above all, answers exactly as a hold that never existed, and
// nothing is written on it.
//
//   directCall            the own hold reaches the checks; the other gender's student's hold is hidden.
//   forgedId              the other gender's hold with the own quote, the parties' user ids and the
//                         teacher's package sent as the hold: hidden.
//   guessedId             random ids and the other hold's neighbour, upper-cased too: hidden.
//   tamperedToken         a tampered bearer token: 401 before anything is read.
//   clientSuppliedGender  a `gender` field naming the other gender is ignored.
//
// `booking.assessment.freeStatus`: the caller's own allowance on a track; it takes no id and names
// no one, so a forged or guessed id has nothing to aim at; the answer is the caller's own, whatever
// gender the input claims, and a tampered token is refused.
import { randomUUID } from 'node:crypto';

import { expect } from 'vitest';

import type { BookFreeInput } from '../../packages/contracts/src/index.js';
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
  notApplicable,
  type ProcedureAttacks,
} from './procedure-harness.js';

const key = () => randomUUID();

/** The free booking's refusals: each proves the call reached the checks past the hold's owner. */
const FREE_CAUSES = [
  'free_off',
  'free_used_up',
  'free_period_ended',
  'free_wait_days',
  'free_cap_today',
  'assessment_fee_unset',
];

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

const bookFreeOf = (caller: AppCaller, holdId: string, quoted: Quoted, extra: object = {}) =>
  caller.booking.assessment.bookFree({
    holdId,
    quoted,
    idempotencyKey: key(),
    ...extra,
  } as BookFreeInput);

/** The free booking answers as on a hold that never existed. */
function expectBookFreeHidden(
  caller: AppCaller,
  holdId: string,
  quoted: Quoted,
  extra: object = {},
): Promise<void> {
  return expectAnswersAsNonexistent(
    () => bookFreeOf(caller, holdId, quoted, extra),
    () => bookFreeOf(caller, randomUUID(), quoted, extra),
  );
}

/** The own hold reaches the free booking's checks: a free cause, or booked. */
async function expectReached(
  caller: AppCaller,
  holdId: string,
  quoted: Quoted,
  extra: object = {},
): Promise<void> {
  const outcome: unknown = await bookFreeOf(caller, holdId, quoted, extra).then(
    (answer) => answer,
    (error: unknown) => error,
  );
  if (outcome instanceof Error) {
    const body = toErrorShape(outcome as Parameters<typeof toErrorShape>[0]).body;
    expect(body.code).toBe('CONFLICT');
    expect(FREE_CAUSES).toContain(body.details?.find(({ path }) => path === 'cause')?.code);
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

const bookFree: ProcedureAttacks = {
  path: 'booking.assessment.bookFree',
  holds: 'R-GENDER-2, R-GENDER-4, R-GENDER-5, FR-738, FR-743, FR-410',
  attacks: {
    async directCall(direction) {
      const { caller, own, theirs } = await programmeHoldsFor(direction);
      await expectBookFreeHidden(caller, theirs.holdId, theirs.quoted);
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
        await expectBookFreeHidden(caller, forged, own.quoted);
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
        await expectBookFreeHidden(caller, guessed, own.quoted);
      }
      await expectReached(caller, own.holdId, own.quoted);
    },

    async tamperedToken(direction) {
      const { surface, own } = await programmeHoldsFor(direction);
      const mine = surface.student(direction.requester);
      const theirs = surface.student(direction.other);
      for (const token of tamperedTokens(direction, mine.accessToken, theirs.sessionId)) {
        const tampered = await surface.bearing(token);
        await expectUnauthenticated(() => bookFreeOf(tampered, own.holdId, own.quoted));
      }
    },

    async clientSuppliedGender(direction) {
      const { caller, own, theirs } = await programmeHoldsFor(direction);
      await expectBookFreeHidden(caller, theirs.holdId, theirs.quoted, { gender: direction.other });
      await expectReached(caller, own.holdId, own.quoted, { gender: direction.other });
    },
  },
};

const NO_ID = 'takes no id: it answers the session’s own allowance on a track, and names no one';

const freeStatus: ProcedureAttacks = {
  path: 'booking.assessment.freeStatus',
  holds: 'R-GENDER-4, FR-745, FR-410',
  attacks: {
    async directCall(direction) {
      const { caller } = await surfaceFor(direction);
      const answer = await caller.booking.assessment.freeStatus({ track: 'ijazah_track' });
      expect(Object.keys(answer)).toContain('state');
      expect(JSON.stringify(answer)).not.toMatch(/teacher|userId|displayName/);
    },
    forgedId: notApplicable(NO_ID),
    guessedId: notApplicable(NO_ID),
    async tamperedToken(direction) {
      const { surface } = await surfaceFor(direction);
      const mine = surface.student(direction.requester);
      const theirs = surface.student(direction.other);
      for (const token of tamperedTokens(direction, mine.accessToken, theirs.sessionId)) {
        const tampered = await surface.bearing(token);
        await expectUnauthenticated(() =>
          tampered.booking.assessment.freeStatus({ track: 'ijazah_track' }),
        );
      }
    },
    async clientSuppliedGender(direction) {
      const { caller } = await surfaceFor(direction);
      const own = await caller.booking.assessment.freeStatus({ track: 'ijazah_track' });
      const claimed = await caller.booking.assessment.freeStatus({
        track: 'ijazah_track',
        gender: direction.other,
      } as { track: 'ijazah_track' });
      expect(claimed).toEqual(own);
    },
  },
};

export const freeAssessmentAttacks: readonly ProcedureAttacks[] = [bookFree, freeStatus];
