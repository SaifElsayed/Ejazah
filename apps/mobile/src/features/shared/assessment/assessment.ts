// 006:T030 of specs/006-programme (B-FA; SRS DEC-118; FR-755 to FR-757; the owner's Q-10 (a), Q-s8 and
// the screen addition of 2026-12-01): what both roles' session screens show of a programme's
// assessment, from `sessions.get` alone (R-MOBILE-3); the server stays the guard of every action.
//
// - The postponement: only while `assessmentPostponeOpen` is true (the caller's party has not
//   postponed it) and the session is still scheduled; sent as today's postponement
//   (`shared/postponement`), the server applying the assessment's rules.
// - «الجلسة لم تتم»: on an assessment session (`assessmentPostponeOpen` present: its programme awaits
//   the offer) once its scheduled end passed by the phone's clock, unless it was postponed, cancelled
//   or withdrawn, or both parties already agreed it did not happen. The 48 hours are the server's
//   (`not_held_window_passed`): the phone reads no setting.
// - The student's line after the teacher postponed the assessment, while no new time is booked:
//   «لا يوجد موعد مناسب؟ تواصل مع المعلم ليضيف موعدًا», with the chat at hand.
//
// 006:T030, run 2 (the owner's words of 2026-12-01: the claim is a «طلب»; a small link «الجلسة لم
// تتم؟», never a prominent button; Q-p1 (a), Q-p2 (a), lane x's `notHeldClaim` and `noTimeCancelOpensAt`):
// - while a request waits (`notHeldClaim`), no new one: its sender reads until when the other party may
//   answer; the other party reads who sent it, why and until when, and agrees or does not
//   (`sessions.assessmentNotHeld.answer`, keyed), each refusal in its words (`not_held_offer_sent`, lane
//   k's, once the offer went: T029's amendment);
// - the student's cancel for no suitable time from `noTimeCancelOpensAt` on, never before.
//
// `sessions.assessmentNotHeld.claim` is keyed by the client as a cancellation request is
// (`../sessions/keyed-reason.ts`); after the server's answer the session's screens are read again.
//
// 002:T247's screens (the owner's yes, round 2, 2; SRS DEC-118 as amended; L6's server, 61cf8d11): the
// postponement names its new time in the same request. `sessions.assessmentPostponeOptions` lists the
// teacher's free make-up times inside the window, nearest first, with the window's days and the notice
// hours for the sheet's lines; `sessions.postpone` takes `makeupTimeId` and `localDate` with the
// reason, keyed per reason and time. A time no longer offered (`SLOT_NOT_OFFERED`, `MAKEUP_REFUSED`) is
// said in its words and the list read again; the other refusals as today's postponement says them.
// Batch DC-B (st63): «الحلقة لم تتم» asks for the redo's new time the same way, from
// `sessions.assessmentNotHeld.options`; with none to pick the request goes without one.
import type {
  AssessmentPostponeTime,
  SessionsAssessmentPostponeOptionsOutput,
  SessionsPostponeOutput,
  SessionStatus,
  SessionsAssessmentNotHeldAnswerOutput,
  SessionsAssessmentNotHeldClaimOutput,
  SessionsAssessmentNotHeldOptionsOutput,
  SessionsAssessmentNotHeldRefusalCause,
  SessionsGetOutput,
} from '@ijazah/contracts';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import type { MessageKey } from '../../../i18n';
import { useApi } from '../../../lib/api';
import { errorCodeOf, errorDetailsOf } from '../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../lib/error-message';
import { keyHoldsAny } from '../../../lib/live-channel';
import { postponementRefusal } from '../postponement/postponement';
import { useReadSessionAgain, useReasonKey } from '../sessions/keyed-reason';
import { participantReasonOf } from '../sessions/reason';

/** The statuses of a session that did not take place for another reason: no claim on them. */
const NOT_CLAIMABLE: ReadonlySet<SessionStatus> = new Set<SessionStatus>([
  'scheduled',
  'postponed',
  'cancelled_by_agreement',
  'cancelled_by_admin',
  'makeup_withdrawn',
]);

/** A programme's assessment awaiting its offer: `sessions.get` says whether it may be postponed. */
function isAssessment(session: SessionsGetOutput): boolean {
  return session.assessmentPostponeOpen !== undefined;
}

/** The postponement is offered: the caller's party may still postpone the scheduled assessment. */
export function assessmentPostponeShown(session: SessionsGetOutput): boolean {
  return session.assessmentPostponeOpen === true && session.status === 'scheduled';
}

/**
 * «الجلسة لم تتم؟» is offered on the assessment session at `now`: past its end, no request waiting, and
 * while the server would admit one (`notHeldClaimOpen`, Q-p10 (a): false past the 48 hours or after a
 * request was refused); with the field absent, these rules alone.
 */
export function notHeldClaimShown(session: SessionsGetOutput, now: Date): boolean {
  return (
    isAssessment(session) &&
    session.notHeldClaimOpen !== false &&
    (session.notHeldAgreed ?? null) === null &&
    (session.notHeldClaim ?? null) === null &&
    !NOT_CLAIMABLE.has(session.status) &&
    Date.parse(session.endsAt) <= now.getTime()
  );
}

/** The teacher postponed the assessment and no new time is booked yet (Q-s8). */
export function noSuitableTimeShown(session: SessionsGetOutput): boolean {
  return (
    isAssessment(session) &&
    session.status === 'postponed' &&
    session.postponement?.by === 'teacher' &&
    session.remedy?.status !== 'booked'
  );
}

/** The request waiting on a session, as `sessions.get` answers it. */
export type WaitingClaim = NonNullable<SessionsGetOutput['notHeldClaim']>;

/** The request waiting on the session, by whom as the viewer sees it; undefined while none waits. */
export function waitingClaimOf(
  session: SessionsGetOutput,
  viewer: 'student' | 'teacher',
): { readonly claim: WaitingClaim; readonly mine: boolean } | undefined {
  const claim = session.notHeldClaim ?? null;
  return claim === null ? undefined : { claim, mine: claim.by === viewer };
}

/** The student's cancel for no suitable time is admitted at `now` (`noTimeCancelOpensAt`, Q-p2). */
export function noTimeCancelShown(session: SessionsGetOutput, now: Date): boolean {
  const opensAt = session.noTimeCancelOpensAt ?? null;
  return noSuitableTimeShown(session) && opensAt !== null && Date.parse(opensAt) <= now.getTime();
}

const CLAIM_REFUSAL: Readonly<
  Record<
    Exclude<SessionsAssessmentNotHeldRefusalCause, 'not_held_not_yours' | 'not_held_offer_sent'>,
    MessageKey
  >
> = {
  not_held_window_passed: 'session.assessment.notHeld.refused.windowPassed',
  not_held_once: 'session.assessment.notHeld.refused.once',
  not_held_dispute_open: 'session.assessment.notHeld.refused.disputeOpen',
};

function isClaimRefusal(cause: string): cause is keyof typeof CLAIM_REFUSAL {
  return Object.hasOwn(CLAIM_REFUSAL, cause);
}

/** The words for a refused claim, by its `details.cause`; any other failure the generic one. */
export function notHeldClaimRefusal(error: unknown): ErrorMessage {
  // 002:T247: the new time picked is no longer offered.
  if (postponeTimeGone(error)) return { key: 'session.cancellation.refused.taken' };
  const cause = errorDetailsOf(error).find(({ path }) => path === 'cause')?.code;
  if (errorCodeOf(error) === 'CONFLICT' && cause !== undefined && isClaimRefusal(cause)) {
    return { key: CLAIM_REFUSAL[cause] };
  }
  return genericErrorKey(error, 'common.state.actionError');
}

export interface ClaimNotHeld {
  /**
   * The claim with `text` trimmed and, when one was picked, its new `time` (002:T247); undefined,
   * nothing sent, when it is not a reason.
   */
  claim(
    text: string,
    time?: AssessmentPostponeTime,
  ): Promise<SessionsAssessmentNotHeldClaimOutput | undefined>;
}

/** 002:T247: the new times a claim on `sessionId` may ask for, read again each time the sheet opens. */
export function useNotHeldOptions(sessionId: string) {
  const { client } = useApi();
  return useQuery<SessionsAssessmentNotHeldOptionsOutput>({
    queryKey: ['sessions', 'assessmentNotHeldOptions', sessionId],
    queryFn: () => client.api.sessions.assessmentNotHeld.options.query({ sessionId }),
    refetchOnMount: 'always',
  });
}

/** One key per reason and time: a retry of the same sends the same key. */
const keyedBy = (reason: string, time: AssessmentPostponeTime) =>
  `${reason}\u0000${time.makeupTimeId}\u0000${time.localDate}`;

/** «الجلسة لم تتم» on `session`, keyed, its screens read again after the server's answer. */
export function useClaimNotHeld(session: {
  readonly sessionId: string;
  readonly enrollmentId: string;
}): ClaimNotHeld {
  const { client } = useApi();
  const key = useReasonKey();
  const readAgain = useReadSessionAgain(session);
  return {
    async claim(text, time) {
      const reason = participantReasonOf(text);
      if (reason === undefined) return undefined;
      let answer: SessionsAssessmentNotHeldClaimOutput;
      try {
        answer = await client.api.sessions.assessmentNotHeld.claim.mutate({
          sessionId: session.sessionId,
          reason,
          ...(time === undefined
            ? {}
            : { makeupTimeId: time.makeupTimeId, localDate: time.localDate }),
          idempotencyKey: key.keyFor(time === undefined ? reason : keyedBy(reason, time)),
        });
      } catch (error) {
        if (errorCodeOf(error) !== undefined) await readAgain();
        throw error;
      }
      key.done();
      await readAgain();
      return answer;
    },
  };
}

/**
 * An answer's refusals, by `details.cause`: the offer already sent (`not_held_offer_sent`, lane k's
 * cause of T029's amendment), its window passed, or already answered.
 */
const ANSWER_REFUSAL: Readonly<Record<string, MessageKey>> = {
  not_held_offer_sent: 'session.assessment.notHeld.answer.refused.offerSent',
  not_held_window_passed: 'session.assessment.notHeld.answer.refused.windowPassed',
  not_held_once: 'session.assessment.notHeld.answer.refused.once',
};

/** The words for a refused answer, by its `details.cause`; any other failure the generic one. */
export function notHeldAnswerRefusal(error: unknown): ErrorMessage {
  const cause = errorDetailsOf(error).find(({ path }) => path === 'cause')?.code;
  if (
    errorCodeOf(error) === 'CONFLICT' &&
    cause !== undefined &&
    Object.hasOwn(ANSWER_REFUSAL, cause)
  ) {
    return { key: ANSWER_REFUSAL[cause] as MessageKey };
  }
  return genericErrorKey(error, 'common.state.actionError');
}

export interface AnswerNotHeld {
  answer(answer: 'agreed' | 'refused'): Promise<SessionsAssessmentNotHeldAnswerOutput>;
}

/** The other party's answer to the request on `session`, keyed per answer, its screens read again. */
export function useAnswerNotHeld(session: {
  readonly sessionId: string;
  readonly enrollmentId: string;
}): AnswerNotHeld {
  const { client } = useApi();
  const key = useReasonKey();
  const readAgain = useReadSessionAgain(session);
  return {
    async answer(answer) {
      let written: SessionsAssessmentNotHeldAnswerOutput;
      try {
        written = await client.api.sessions.assessmentNotHeld.answer.mutate({
          sessionId: session.sessionId,
          answer,
          idempotencyKey: key.keyFor(answer),
        });
      } catch (error) {
        if (errorCodeOf(error) !== undefined) await readAgain();
        throw error;
      }
      key.done();
      await readAgain();
      return written;
    },
  };
}

// ---- 002:T247: the postponement with its new time --------------------------------------------

export const assessmentPostponeOptionsKey = (enrollmentId: string) =>
  ['sessions', 'assessmentPostponeOptions', enrollmentId] as const;

/** The free times the assessment may move to, read again each time the sheet opens. */
export function useAssessmentPostponeOptions(enrollmentId: string) {
  const { client } = useApi();
  return useQuery<SessionsAssessmentPostponeOptionsOutput>({
    queryKey: assessmentPostponeOptionsKey(enrollmentId),
    queryFn: () => client.api.sessions.assessmentPostponeOptions.query({ enrollmentId }),
    refetchOnMount: 'always',
  });
}

/** Whether a refusal says the time picked is no longer offered: the pick is dropped. */
export function postponeTimeGone(error: unknown): boolean {
  const code = errorCodeOf(error);
  return code === 'SLOT_NOT_OFFERED' || code === 'MAKEUP_REFUSED';
}

/** The words for a refused postponement with its time. */
export function assessmentPostponeRefusal(error: unknown): ErrorMessage {
  if (postponeTimeGone(error)) return { key: 'session.cancellation.refused.taken' };
  return postponementRefusal(error);
}

export interface AssessmentPostpone {
  /** `sessions.postpone` with `text` trimmed and `time`; undefined, nothing sent, with no reason. */
  postpone(text: string, time: AssessmentPostponeTime): Promise<SessionsPostponeOutput | undefined>;
}

/** Postpones the assessment of `enrollmentId` to `time`, its screens read again after the answer. */
export function useAssessmentPostpone(enrollmentId: string): AssessmentPostpone {
  const { client } = useApi();
  const key = useReasonKey();
  const queries = useQueryClient();
  const readAgain = (ids: readonly string[]) =>
    queries.invalidateQueries({ predicate: (query) => keyHoldsAny(query.queryKey, ids) });
  return {
    async postpone(text, time) {
      const reason = participantReasonOf(text);
      if (reason === undefined) return undefined;
      let answer: SessionsPostponeOutput;
      try {
        answer = await client.api.sessions.postpone.mutate({
          enrollmentId,
          reason,
          makeupTimeId: time.makeupTimeId,
          localDate: time.localDate,
          idempotencyKey: key.keyFor(keyedBy(reason, time)),
        });
      } catch (error) {
        if (errorCodeOf(error) !== undefined) await readAgain([enrollmentId]);
        throw error;
      }
      key.done();
      await readAgain([enrollmentId, ...answer.sessionIds]);
      return answer;
    },
  };
}
