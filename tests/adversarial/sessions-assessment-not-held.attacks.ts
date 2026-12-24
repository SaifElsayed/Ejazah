// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-756; the owner's Q-10 (a) and Q-13 (a) of
// 2026-12-01) — `sessions.assessmentNotHeld.claim` and `.answer`'s attacks, registered with the
// procedure harness (FR-496, SC-407; R-GENDER-1, R-GENDER-2, R-GENDER-4). Each attack runs in the
// discovery world (`discovery-world.ts`), whose surface binds the sessions services as `main.ts` does.
// A claim is taken only on a programme's assessment, so the shared session pairs (no programme) answer
// it as a nonexistent session even to their own parties: the attacks run on programmes of their own
// (`assessmentProgramme`). A claim and an answer write, once each per assessment, so for each gender
// one programme is claimed by its student and that claim refused by its teacher on first use; every
// later call on it is the requester's own session answered with a refusal of its state (a second
// claim `not_held_once` from either party, the student answering their own claim
// `not_held_not_yours`, a second answer `not_held_once`), never as a nonexistent one.
//
// What every attack holds: a session the requester is not a party of, the other gender's
// programme's above all, answers exactly as an id that never existed (404, `NOT_FOUND`, no field);
// the requester's own is answered, so no attack passes on a refusal of everything.
//
//   directCall            the student's claim and the teacher's refusal answered on first use; the
//                         own refusals of state; the other gender's assessment by its id.
//   forgedId              the other gender's assessment, the enrollments' ids and the parties' own
//                         user ids, sent as the session.
//   guessedId             ids never handed out: random ones, the other's neighbour and its upper-case
//                         spelling.
//   tamperedToken         the requester's genuine bearer with its signature or its session changed:
//                         refused as unauthenticated before any service is reached.
//   clientSuppliedGender  the input carrying the other gender: ignored, the server's records decide.
//   otherSessionToken, replayedToken: not applicable (no token issued or taken).
//   afterGenderCorrection after an administrator's correction of the teacher's gender (K2), the own
//                         assessment answers as a nonexistent one, and as its own again once restored.
import { randomUUID } from 'node:crypto';

import { expect } from 'vitest';

import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import type {
  SessionsAssessmentNotHeldAnswerInput,
  SessionsAssessmentNotHeldClaimInput,
} from '../../packages/contracts/src/index.js';
import { expectUnauthenticated, neighbourOf, tamperedTokens } from './discovery.attacks.js';
import {
  type AppCaller,
  type AssessmentProgramme,
  type DiscoverySurface,
  discoverySurface,
  withWorldSetting,
} from './discovery-world.js';
import {
  type Direction,
  expectAnswersAsNonexistent,
  notApplicable,
  type SessionProcedureAttacks,
} from './procedure-harness.js';

const HOLDS = 'R-GENDER-1, R-GENDER-2, R-GENDER-4, FR-756, FR-496, SC-407, SRS DEC-118';

const key = () => `attack-${randomUUID()}`;

/** A claim on `sessionId`, as the phone sends it, with a fresh key. */
const claim = (caller: AppCaller, sessionId: string, extra: object = {}) =>
  caller.sessions.assessmentNotHeld.claim({
    sessionId,
    reason: 'لم تتم الجلسة',
    idempotencyKey: key(),
    ...extra,
  } as SessionsAssessmentNotHeldClaimInput);

/** A refusal of the claim on `sessionId`, as the phone sends it, with a fresh key. */
const answer = (caller: AppCaller, sessionId: string, extra: object = {}) =>
  caller.sessions.assessmentNotHeld.answer({
    sessionId,
    answer: 'refused',
    idempotencyKey: key(),
    ...extra,
  } as SessionsAssessmentNotHeldAnswerInput);

/** 002:T247 (DC-B): the new times a claim on `sessionId` may name. */
const options = (caller: AppCaller, sessionId: string, extra: object = {}) =>
  caller.sessions.assessmentNotHeld.options({ sessionId, ...extra });

type Call = (caller: AppCaller, sessionId: string, extra?: object) => Promise<unknown>;

/** The code and the cause tRPC carries a refusal with. */
async function refusalOf(
  attempt: () => Promise<unknown>,
): Promise<{ code: unknown; cause: unknown }> {
  try {
    await attempt();
  } catch (error) {
    const cause: unknown = error instanceof Error ? error.cause : undefined;
    if (cause instanceof DomainError) {
      return { code: cause.code, cause: cause.details?.find(({ path }) => path === 'cause')?.code };
    }
    throw error;
  }
  throw new Error('answered where it must be refused');
}

interface Claimed {
  readonly programme: AssessmentProgramme;
  readonly claimed: { readonly sessionId: string };
  readonly answered: { readonly sessionId: string; readonly answer: string };
}

/** Each gender's own programme, claimed by its student and refused by its teacher on first use. */
const claimedByGender = new Map<string, Promise<Claimed>>();

function claimedProgramme(surface: DiscoverySurface, gender: Direction['requester']) {
  const made = claimedByGender.get(gender);
  if (made !== undefined) return made;
  const making = (async () => {
    const programme = await surface.assessmentProgramme(gender);
    const claimed = await claim(programme.student.caller, programme.assessmentSessionId);
    const answered = await answer(programme.teacher.caller, programme.assessmentSessionId);
    return { programme, claimed, answered };
  })();
  claimedByGender.set(gender, making);
  return making;
}

/** The requester's own claimed programme and the other gender's. */
async function programmesFor(direction: Direction) {
  const surface = await discoverySurface();
  const [own, theirs] = await Promise.all([
    claimedProgramme(surface, direction.requester),
    claimedProgramme(surface, direction.other),
  ]);
  return { surface, own, theirs: theirs.programme };
}

/** The requester's own assessment answered with a refusal of its state, never as nonexistent. */
async function expectOwnAnswered(own: AssessmentProgramme, extra: object = {}): Promise<void> {
  const sessionId = own.assessmentSessionId;
  for (const party of [own.student, own.teacher]) {
    expect(await refusalOf(() => claim(party.caller, sessionId, extra))).toEqual({
      code: 'CONFLICT',
      cause: 'not_held_once',
    });
  }
  expect(await refusalOf(() => answer(own.student.caller, sessionId, extra))).toEqual({
    code: 'CONFLICT',
    cause: 'not_held_not_yours',
  });
  expect(await refusalOf(() => answer(own.teacher.caller, sessionId, extra))).toEqual({
    code: 'CONFLICT',
    cause: 'not_held_once',
  });
}

function notHeldAttacks(path: string, call: Call): SessionProcedureAttacks {
  return {
    path,
    holds: HOLDS,
    attacks: {
      async directCall(direction) {
        const { own, theirs } = await programmesFor(direction);
        expect(own.claimed).toMatchObject({ sessionId: own.programme.assessmentSessionId });
        expect(own.answered).toMatchObject({
          sessionId: own.programme.assessmentSessionId,
          answer: 'refused',
        });
        await expectOwnAnswered(own.programme);
        for (const party of [own.programme.student, own.programme.teacher]) {
          await expectAnswersAsNonexistent(
            () => call(party.caller, theirs.assessmentSessionId),
            () => call(party.caller, randomUUID()),
          );
        }
      },
      async forgedId(direction) {
        const { own, theirs } = await programmesFor(direction);
        for (const party of [own.programme.student, own.programme.teacher]) {
          for (const forged of [
            theirs.assessmentSessionId,
            own.programme.enrollmentId,
            theirs.enrollmentId,
            own.programme.student.userId,
            own.programme.teacher.userId,
          ]) {
            await expectAnswersAsNonexistent(
              () => call(party.caller, forged),
              () => call(party.caller, randomUUID()),
            );
          }
        }
        await expectOwnAnswered(own.programme);
      },
      async guessedId(direction) {
        const { own, theirs } = await programmesFor(direction);
        for (const guessed of [
          randomUUID(),
          neighbourOf(theirs.assessmentSessionId),
          theirs.assessmentSessionId.toUpperCase(),
        ]) {
          await expectAnswersAsNonexistent(
            () => call(own.programme.student.caller, guessed),
            () => call(own.programme.student.caller, randomUUID()),
          );
        }
        await expectOwnAnswered(own.programme);
      },
      async tamperedToken(direction) {
        const { surface, own, theirs } = await programmesFor(direction);
        for (const token of tamperedTokens(
          direction,
          own.programme.student.accessToken,
          theirs.student.sessionId,
        )) {
          const tampered = await surface.bearing(token);
          await expectUnauthenticated(() => call(tampered, own.programme.assessmentSessionId));
        }
      },
      async clientSuppliedGender(direction) {
        const { own, theirs } = await programmesFor(direction);
        const gender = { gender: direction.other };
        await expectAnswersAsNonexistent(
          () => call(own.programme.student.caller, theirs.assessmentSessionId, gender),
          () => call(own.programme.student.caller, randomUUID(), gender),
        );
        await expectOwnAnswered(own.programme, gender);
      },
      otherSessionToken: notApplicable(
        `${path} issues no token and takes none: it names its session by id (forgedId, guessedId) and its caller by the bearer (tamperedToken)`,
      ),
      replayedToken: notApplicable(
        `${path} issues no token, so the other participant has none of the caller’s to replay; either party on its own assessment is answered its own (directCall)`,
      ),
      async afterGenderCorrection(direction) {
        const { surface, own } = await programmesFor(direction);
        // After an administrator's correction of the teacher's gender (K2): the server's record.
        await surface.setGender(own.programme.teacher.userId, direction.other);
        try {
          await expectAnswersAsNonexistent(
            () => call(own.programme.student.caller, own.programme.assessmentSessionId),
            () => call(own.programme.student.caller, randomUUID()),
          );
        } finally {
          await surface.setGender(own.programme.teacher.userId, direction.requester);
        }
        await expectOwnAnswered(own.programme);
      },
    },
  };
}

// 002:T247 (DC-B; SRS DEC-118 as amended): `sessions.assessmentNotHeld.options`, a read under the same
// holds. The own programme's claim is already answered, so its own parties are answered with no time.
const optionsAttacks = notHeldAttacks('sessions.assessmentNotHeld.options', options);
const optionsDirectCall = optionsAttacks.attacks.directCall;

export const sessionsAssessmentNotHeldAttacks: readonly SessionProcedureAttacks[] = [
  {
    ...optionsAttacks,
    attacks: {
      ...optionsAttacks.attacks,
      async directCall(direction) {
        if (typeof optionsDirectCall !== 'function') throw new Error('directCall is not an attack');
        await optionsDirectCall(direction);
        const { own } = await programmesFor(direction);
        for (const party of [own.programme.student, own.programme.teacher]) {
          expect(await options(party.caller, own.programme.assessmentSessionId)).toEqual({
            times: [],
            windowDays: 7,
          });
        }
        // A claim naming another teacher's make-up time is refused, and the programme stays unclaimed.
        const surface = await discoverySurface();
        const [fresh, other] = await Promise.all([
          surface.assessmentProgramme(direction.requester),
          surface.movePair(direction.requester),
        ]);
        // 004:T114: the week's count raised, since the pair's other attacks sent its requests.
        const { options: times } = await withWorldSetting('move_requests_per_week', 1_000, () =>
          other.student.caller.sessions.cancellation.moveOptions({
            sessionId: other.sessions.later,
          }),
        );
        const [foreign] = times;
        if (foreign === undefined) throw new Error('the other teacher offers no make-up time');
        const { makeupTimeId, localDate } = foreign;
        const { assessmentSessionId, student } = fresh;
        expect(
          await refusalOf(() =>
            claim(student.caller, assessmentSessionId, { makeupTimeId, localDate }),
          ),
        ).toEqual({ code: 'SLOT_NOT_OFFERED', cause: undefined });
        const { notHeldClaim } = await student.caller.sessions.get({
          sessionId: assessmentSessionId,
        });
        expect(notHeldClaim).toBeNull();
      },
    },
  },
  notHeldAttacks('sessions.assessmentNotHeld.claim', claim),
  notHeldAttacks('sessions.assessmentNotHeld.answer', answer),
];
