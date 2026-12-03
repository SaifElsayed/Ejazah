// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-123, DEC-125; FR-774 to FR-786; R-GENDER-2,
// R-GENDER-4; FR-410) — `programme.timeRequests.*`'s attacks. `programme` is read by the harness
// whatever the caller kind (`procedure-harness.ts`, `PROGRAMME_ROUTERS`), so all seven procedures
// are registered. Each attack runs in the discovery world (`discovery-world.ts`) over the real user
// surface, on subscriptions of each gender in their first month (`subscriptionPair`, a new one per
// call, since a request writes on it).
//
// What every attack holds: an enrollment or a request the caller is no party of, the other gender's
// above all, answers exactly as one that never existed (404, `NOT_FOUND`, no field), and nothing is
// written to it; the own party's call is answered, so no attack passes on a refusal of everything.
//
//   directCall            the own party's call answered; the same caller on the other gender's
//                         subscription, and a party of another subscription of the same gender on
//                         this one, NOT_FOUND; the other gender's left as it was.
//   forgedId              the other gender's enrollment or request, and the parties' user ids, sent
//                         as the id; on a send, the other gender's teacher's slot as the proposed
//                         time answers exactly as a slot that never existed.
//   guessedId             random ids, the own id's neighbour and that neighbour upper-cased.
//   tamperedToken         a tampered bearer token: 401 before anything is read.
//   clientSuppliedGender  every input is strict (R-GENDER-4): a `gender` field is refused
//                         `VALIDATION_FAILED` on the own and the other gender's alike, and the own
//                         call without it is answered.
//
// 006:T042 (B-MW lane e2; SRS DEC-124; FR-778 to FR-781): the next month's three, `sendNext`,
// `nextOptions` and `nextMonth`, the same attacks on recitation subscriptions whose section is open
// (`nextMonthPair`); a next-month add proposes the pair's free Sunday. The student's removal,
// `nextLeaving` (§H 59 (1)), the same, its own call taking every time back (the empty set).
import { randomUUID } from 'node:crypto';

import { expect } from 'vitest';

import { toErrorShape } from '../../apps/api/src/surfaces/procedures.js';
import type {
  TimeRequestActionInput,
  TimeRequestEditInput,
  TimeRequestGetInput,
  TimeRequestNextLeavingInput,
  TimeRequestNextMonthInput,
  TimeRequestNextOptionsInput,
  TimeRequestOptionsInput,
  TimeRequestSendInput,
  TimeRequestSendNextInput,
} from '../../packages/contracts/src/index.js';
import { expectUnauthenticated, neighbourOf, tamperedTokens } from './discovery.attacks.js';
import {
  type AppCaller,
  discoverySurface,
  type SessionParty,
  type SubscriptionPair,
} from './discovery-world.js';
import {
  type Direction,
  expectAnswersAsNonexistent,
  type ProcedureAttacks,
} from './procedure-harness.js';

const HOLDS = 'R-GENDER-2, R-GENDER-4, FR-774 to FR-786, FR-410';
const NEXT_HOLDS = 'R-GENDER-2, R-GENDER-4, FR-778 to FR-781, FR-786, FR-410';

const key = () => randomUUID();

/** One procedure: who may call it on a pair, on which id, and what the own call answers. */
interface TimeRequestProcedure {
  readonly path: string;
  /** Whether the procedure names an enrollment or a request. */
  readonly names: 'enrollment' | 'request';
  /** The party of `pair` the procedure answers (the sender, the answerer or a reader). */
  readonly party: (pair: SubscriptionPair) => SessionParty;
  /** The call on `id` (an enrollment's or a request's) with `pair`'s times and `extra` merged. */
  readonly call: (
    caller: AppCaller,
    pair: SubscriptionPair,
    id: string,
    extra?: object,
  ) => Promise<unknown>;
  /** The own call's answer, checked. */
  readonly answered: (answer: unknown, pair: SubscriptionPair, id: string) => void;
  /** 006:T042: a next-month procedure, on pairs whose section is open. */
  readonly nextMonth?: true;
}

const send: TimeRequestProcedure = {
  path: 'programme.timeRequests.send',
  names: 'enrollment',
  party: (pair) => pair.student,
  call: (caller, pair, enrollmentId, extra = {}) =>
    caller.programme.timeRequests.send({
      enrollmentId,
      replacedSlotId: pair.replacedSlotId,
      proposedSlotId: pair.proposedSlotId,
      idempotencyKey: key(),
      ...extra,
    } as TimeRequestSendInput),
  answered: (answer) =>
    expect(answer).toMatchObject({ request: { state: 'open', sentBy: 'student' } }),
};

const edit: TimeRequestProcedure = {
  path: 'programme.timeRequests.edit',
  names: 'request',
  party: (pair) => pair.student,
  call: (caller, pair, requestId, extra = {}) =>
    caller.programme.timeRequests.edit({
      requestId,
      proposedSlotId: pair.otherSlotId,
      idempotencyKey: key(),
      ...extra,
    } as TimeRequestEditInput),
  answered: (answer, pair) =>
    expect(answer).toMatchObject({
      request: { state: 'open', proposed: { slotId: pair.otherSlotId } },
    }),
};

function action(
  name: 'withdraw' | 'accept' | 'refuse',
  party: (pair: SubscriptionPair) => SessionParty,
  state: string,
): TimeRequestProcedure {
  return {
    path: `programme.timeRequests.${name}`,
    names: 'request',
    party,
    call: (caller, _pair, requestId, extra = {}) =>
      caller.programme.timeRequests[name]({
        requestId,
        idempotencyKey: key(),
        ...extra,
      } as TimeRequestActionInput),
    answered: (answer) => expect(answer).toMatchObject({ request: { state } }),
  };
}

const get: TimeRequestProcedure = {
  path: 'programme.timeRequests.get',
  names: 'enrollment',
  party: (pair) => pair.student,
  call: (caller, _pair, enrollmentId, extra = {}) =>
    caller.programme.timeRequests.get({ enrollmentId, ...extra } as TimeRequestGetInput),
  answered: (answer, pair) =>
    expect(answer).toMatchObject({ open: { enrollmentId: pair.enrollmentId, state: 'open' } }),
};

const options: TimeRequestProcedure = {
  path: 'programme.timeRequests.options',
  names: 'enrollment',
  party: (pair) => pair.teacher,
  call: (caller, pair, enrollmentId, extra = {}) =>
    caller.programme.timeRequests.options({
      enrollmentId,
      replacedSlotId: pair.replacedSlotId,
      ...extra,
    } as TimeRequestOptionsInput),
  answered: (answer, pair) =>
    expect(
      (answer as { times: readonly { slotId: string }[] }).times.map(({ slotId }) => slotId),
    ).toContain(pair.proposedSlotId),
};

// 006:T042: the next month's.
const sendNext: TimeRequestProcedure = {
  path: 'programme.timeRequests.sendNext',
  names: 'enrollment',
  party: (pair) => pair.student,
  nextMonth: true,
  call: (caller, pair, enrollmentId, extra = {}) =>
    caller.programme.timeRequests.sendNext({
      enrollmentId,
      kind: 'next_add',
      proposedSlotId: pair.proposedSlotId,
      idempotencyKey: key(),
      ...extra,
    } as TimeRequestSendNextInput),
  answered: (answer) =>
    expect(answer).toMatchObject({
      request: { state: 'open', kind: 'next_add', sentBy: 'student', answerDueAt: null },
    }),
};

const nextOptions: TimeRequestProcedure = {
  path: 'programme.timeRequests.nextOptions',
  names: 'enrollment',
  party: (pair) => pair.teacher,
  nextMonth: true,
  call: (caller, _pair, enrollmentId, extra = {}) =>
    caller.programme.timeRequests.nextOptions({
      enrollmentId,
      kind: 'next_add',
      ...extra,
    } as TimeRequestNextOptionsInput),
  answered: (answer, pair) =>
    expect(
      (answer as { times: readonly { slotId: string }[] }).times.map(({ slotId }) => slotId),
    ).toContain(pair.proposedSlotId),
};

const nextMonth: TimeRequestProcedure = {
  path: 'programme.timeRequests.nextMonth',
  names: 'enrollment',
  party: (pair) => pair.student,
  nextMonth: true,
  call: (caller, _pair, enrollmentId, extra = {}) =>
    caller.programme.timeRequests.nextMonth({
      enrollmentId,
      ...extra,
    } as TimeRequestNextMonthInput),
  answered: (answer, pair) =>
    expect(answer).toMatchObject({
      shown: true,
      sendable: true,
      times: [{ slotId: pair.replacedSlotId }],
    }),
};

// 006:T042 (§H 59 (1)): the student's removal.
const nextLeaving: TimeRequestProcedure = {
  path: 'programme.timeRequests.nextLeaving',
  names: 'enrollment',
  party: (pair) => pair.student,
  nextMonth: true,
  call: (caller, _pair, enrollmentId, extra = {}) =>
    caller.programme.timeRequests.nextLeaving({
      enrollmentId,
      leavingSlotIds: [],
      idempotencyKey: key(),
      ...extra,
    } as TimeRequestNextLeavingInput),
  answered: (answer, pair) =>
    expect(answer).toMatchObject({
      shown: true,
      leaving: [],
      times: [{ slotId: pair.replacedSlotId }],
    }),
};

/** The open request the student sent on `pair`, Thursday for Sunday; its id. */
async function openRequestOn(pair: SubscriptionPair): Promise<string> {
  const { request } = await send
    .call(pair.student.caller, pair, pair.enrollmentId)
    .then((answer) => answer as { request: { id: string } });
  return request.id;
}

/** The id `procedure` names on `pair`: its enrollment, or an open request sent on it. */
async function targetOf(procedure: TimeRequestProcedure, pair: SubscriptionPair): Promise<string> {
  return procedure.names === 'enrollment' ? pair.enrollmentId : openRequestOn(pair);
}

/** The own subscription, the other gender's and another of the requester's, each with its id. */
async function worldFor(procedure: TimeRequestProcedure, direction: Direction) {
  const surface = await discoverySurface();
  const pairOf = (gender: Direction['requester']) =>
    procedure.nextMonth === true ? surface.nextMonthPair(gender) : surface.subscriptionPair(gender);
  const [own, theirs, neighbour] = await Promise.all([
    pairOf(direction.requester),
    pairOf(direction.other),
    pairOf(direction.requester),
  ]);
  // `get` answers the open request: one is sent on each, so the own answer names it.
  if (procedure === get) await Promise.all([openRequestOn(own), openRequestOn(theirs)]);
  const [ownId, theirId] = await Promise.all([
    targetOf(procedure, own),
    targetOf(procedure, theirs),
  ]);
  return { surface, own, theirs, neighbour, ownId, theirId };
}

/** The call on `id` answers exactly as one on an id that never existed. */
function expectHidden(
  procedure: TimeRequestProcedure,
  caller: AppCaller,
  pair: SubscriptionPair,
  id: string,
) {
  return expectAnswersAsNonexistent(
    () => procedure.call(caller, pair, id),
    () => procedure.call(caller, pair, randomUUID()),
  );
}

/** The other gender's subscription as it was: its open request, or none, unchanged. */
async function expectUntouched(
  procedure: TimeRequestProcedure,
  theirs: SubscriptionPair,
  theirId: string,
): Promise<void> {
  const { open } = await theirs.student.caller.programme.timeRequests.get({
    enrollmentId: theirs.enrollmentId,
  });
  if (procedure.names === 'request' || procedure === get) {
    expect(open).toMatchObject({
      ...(procedure.names === 'request' ? { id: theirId } : {}),
      state: 'open',
      proposed: { slotId: theirs.proposedSlotId },
    });
  } else {
    expect(open).toBeNull();
  }
}

async function ownAnswered(
  procedure: TimeRequestProcedure,
  pair: SubscriptionPair,
  id: string,
  extra: object = {},
) {
  procedure.answered(await procedure.call(procedure.party(pair).caller, pair, id, extra), pair, id);
}

function attacksOf(procedure: TimeRequestProcedure): ProcedureAttacks {
  return {
    path: procedure.path,
    holds: HOLDS,
    attacks: {
      directCall: async (direction) => {
        const { own, theirs, neighbour, ownId, theirId } = await worldFor(procedure, direction);
        const caller = procedure.party(own).caller;
        await expectHidden(procedure, caller, theirs, theirId);
        await expectHidden(procedure, procedure.party(neighbour).caller, own, ownId);
        await expectUntouched(procedure, theirs, theirId);
        await ownAnswered(procedure, own, ownId);
      },
      forgedId: async (direction) => {
        const { own, theirs, ownId, theirId } = await worldFor(procedure, direction);
        const caller = procedure.party(own).caller;
        for (const forged of [
          theirId,
          theirs.enrollmentId,
          own.student.userId,
          own.teacher.userId,
          theirs.student.userId,
          theirs.teacher.userId,
        ]) {
          await expectHidden(procedure, caller, own, forged);
        }
        if (procedure === send || procedure === sendNext) {
          // The other gender's teacher's slot proposed on the own enrollment: refused exactly as a
          // slot that never existed, so the slot's existence is never told.
          const refusalOf = async (proposedSlotId: string) =>
            toErrorShape(
              (await procedure.call(caller, own, own.enrollmentId, { proposedSlotId }).then(
                () => {
                  throw new Error('a foreign proposed slot was answered');
                },
                (error: unknown) => error,
              )) as Parameters<typeof toErrorShape>[0],
            );
          expect(await refusalOf(theirs.proposedSlotId)).toStrictEqual(
            await refusalOf(randomUUID()),
          );
        }
        await expectUntouched(procedure, theirs, theirId);
        await ownAnswered(procedure, own, ownId);
      },
      guessedId: async (direction) => {
        const { own, ownId } = await worldFor(procedure, direction);
        const caller = procedure.party(own).caller;
        for (const guessed of [
          randomUUID(),
          randomUUID(),
          neighbourOf(ownId),
          neighbourOf(ownId).toUpperCase(),
        ]) {
          await expectHidden(procedure, caller, own, guessed);
        }
        await ownAnswered(procedure, own, ownId);
      },
      tamperedToken: async (direction) => {
        const { surface, own, theirs, ownId } = await worldFor(procedure, direction);
        for (const token of tamperedTokens(
          direction,
          procedure.party(own).accessToken,
          procedure.party(theirs).sessionId,
        )) {
          const tampered = await surface.bearing(token);
          await expectUnauthenticated(() => procedure.call(tampered, own, ownId));
        }
        await ownAnswered(procedure, own, ownId);
      },
      clientSuppliedGender: async (direction) => {
        const { own, theirs, ownId, theirId } = await worldFor(procedure, direction);
        const caller = procedure.party(own).caller;
        for (const [pair, id] of [
          [own, ownId],
          [theirs, theirId],
        ] as const) {
          const refusal: unknown = await procedure
            .call(caller, pair, id, { gender: direction.other })
            .catch((error: unknown) => error);
          expect(toErrorShape(refusal as Parameters<typeof toErrorShape>[0]).body.code).toBe(
            'VALIDATION_FAILED',
          );
        }
        await expectUntouched(procedure, theirs, theirId);
        await ownAnswered(procedure, own, ownId);
      },
    },
  };
}

export const timeRequestsAttacks: readonly ProcedureAttacks[] = [
  send,
  edit,
  action('withdraw', (pair) => pair.student, 'withdrawn'),
  action('accept', (pair) => pair.teacher, 'accepted'),
  action('refuse', (pair) => pair.teacher, 'refused'),
  get,
  options,
  sendNext,
  nextOptions,
  nextMonth,
  nextLeaving,
].map(attacksOf);
