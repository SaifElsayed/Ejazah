// T041 of specs/004-sessions (FR-456, FR-458; SRS FR-CANCEL-1, FR-CANCEL-4; the note under T041,
// Q2 (a)): asking to cancel a session, the same for both roles (R-MOBILE-3). `sessions.get` answers
// no field allowing a request, so the control is shown from what it does answer: the session
// `scheduled`, no `pending` request on it, and the phone's clock before `startsAt`, read through
// `secondsUntil` (R-TIME-1) and drawn again when the start comes. Display only (R-MOBILE-12): the
// server decides (`CANCELLATION_PENDING`, `CANCELLATION_EXPIRED`, R-MOBILE-13).
//
// 004:T090 (SRS DEC-132; FR-456 to FR-459, FR-495 as amended, FR-515): the request is the move
// request. `sessions.cancellation.request` is keyed by the client: the sheet mints one key per opening
// and per time picked, kept for that pick's retry (the make-up list's pattern, `MakeupTimes`). The
// student's request names the picked time, the teacher's none; no reason is sent. An answer from the
// server, a request or a refusal, reads the session's screens again, as a refused answer does
// (`cancellation.ts`); a request that never reached it reads nothing again. A refusal's words:
// `CANCELLATION_PENDING`, `CANCELLATION_EXPIRED`, the move's `CONFLICT` causes
// (`sessionsMoveRefusalCause`, read from `details.cause`) and a time no longer free
// (`SLOT_NOT_OFFERED`, or the database's `MAKEUP_REFUSED`), which also drops the pick.
import type {
  SessionsCancellationRequestOutput,
  SessionsGetOutput,
  SessionsMoveRefusalCause,
} from '@ijazah/contracts';
import { secondsUntil } from '@ijazah/time/calendar';
import { useEffect, useState } from 'react';

import type { MessageKey } from '../../../i18n';
import { useApi } from '../../../lib/api';
import { errorCodeOf, errorDetailsOf } from '../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../lib/error-message';
import { type AnswerCancellation, useAnswerCancellation } from './cancellation';
import { useReadSessionAgain } from './keyed-reason';
import type { MoveTime } from './move-request';

const SECOND_MS = 1_000;
/** The longest single wait for the start: setTimeout overflows past 24.8 days. */
const LONGEST_WAIT_MS = 60_000;

/** What the control is decided on, from `sessions.get`'s answer. */
export type RequestableSession = Pick<SessionsGetOutput, 'status' | 'startsAt'> & {
  readonly cancellation?:
    Pick<NonNullable<SessionsGetOutput['cancellation']>, 'status'> | undefined;
};

/** Whether the request control is shown at `now`: scheduled, no pending request, before the start. */
export function cancellationRequestShown(session: RequestableSession, now: Date): boolean {
  return (
    session.status === 'scheduled' &&
    session.cancellation?.status !== 'pending' &&
    secondsUntil(session.startsAt, now) > 0
  );
}

type Cancellation = NonNullable<SessionsGetOutput['cancellation']>;

/**
 * Whether the accept and decline are offered: to the counterparty, on a pending request (FR-456).
 * Display only; the server decides who may answer.
 */
export function cancellationAnswerShown(
  cancellation: Pick<Cancellation, 'status' | 'requestedByMe'>,
): boolean {
  return cancellation.status === 'pending' && !cancellation.requestedByMe;
}

/**
 * 004:T090 (Q2 (أ)): the words telling the requester that the other party declined, naming that party
 * by the viewer's own gender: the student's name the teacher, the teacher's the student.
 */
export function declinedByKey(
  viewer: 'student' | 'teacher',
): 'session.cancellation.declinedByTeacher' | 'session.cancellation.declinedByStudent' {
  return viewer === 'student'
    ? 'session.cancellation.declinedByTeacher'
    : 'session.cancellation.declinedByStudent';
}

export type SettledRequestKey =
  | 'session.cancellation.accepted'
  | 'session.cancellation.declined'
  | 'session.cancellation.declinedOnly'
  | 'session.cancellation.expired'
  | 'session.cancellation.over';

/**
 * The words of a request no longer waiting for its answer (FR-458, FR-495); undefined while it
 * waits. «The session stands» only while the session is `scheduled`: `sessions.get` answers a
 * pending request `expired` once its session is not (an administrator's cancel, a suspension, a
 * deletion; `cancellationViewOf`), and then the words say only that the request ended (PR #136,
 * Saif r1's Minor 1).
 */
export function settledRequestKey(
  sessionStatus: SessionsGetOutput['status'],
  requestStatus: Cancellation['status'],
  shownExpired: boolean,
): SettledRequestKey | undefined {
  const stands = sessionStatus === 'scheduled';
  if (shownExpired) return stands ? 'session.cancellation.expired' : 'session.cancellation.over';
  if (requestStatus === 'accepted') return 'session.cancellation.accepted';
  if (requestStatus === 'pending') return undefined;
  return stands ? 'session.cancellation.declined' : 'session.cancellation.declinedOnly';
}

/** The same, hidden by itself when the phone's clock reaches the start, the screen left open. */
export function useCancellationRequestShown(session: RequestableSession): boolean {
  const { status, startsAt } = session;
  const pending = session.cancellation?.status === 'pending';
  const [shown, setShown] = useState(() => cancellationRequestShown(session, new Date()));
  useEffect(() => {
    const view: RequestableSession = {
      status,
      startsAt,
      ...(pending ? { cancellation: { status: 'pending' as const } } : {}),
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const follow = () => {
      const now = new Date();
      const visible = cancellationRequestShown(view, now);
      setShown(visible);
      if (!visible) return;
      timer = setTimeout(
        follow,
        Math.min(secondsUntil(startsAt, now) * SECOND_MS, LONGEST_WAIT_MS),
      );
    };
    follow();
    return () => clearTimeout(timer);
  }, [status, startsAt, pending]);
  return shown;
}

const MOVE_CAUSE_WORDS: Readonly<Record<SessionsMoveRefusalCause, MessageKey>> = {
  no_makeup_time: 'session.cancellation.unavailable',
  weekly_limit: 'session.cancellation.refused.weeklyLimit',
  feature_off: 'session.cancellation.refused.off',
};

function isMoveCause(cause: string | undefined): cause is SessionsMoveRefusalCause {
  return cause !== undefined && Object.hasOwn(MOVE_CAUSE_WORDS, cause);
}

const TAKEN: ReadonlySet<string> = new Set(['SLOT_NOT_OFFERED', 'MAKEUP_REFUSED']);

/** 004:T090: whether the request or the answer was refused because the time is no longer free. */
export function moveTimeTaken(error: unknown): boolean {
  const code = errorCodeOf(error);
  return code !== undefined && TAKEN.has(code);
}

/**
 * The words for a refused request or answer: `CANCELLATION_PENDING`, `CANCELLATION_EXPIRED`, the
 * move's causes and a time no longer free in the screen's own words; every other failure through
 * `genericErrorKey` (T065).
 */
export function cancellationRefusal(error: unknown): ErrorMessage {
  const code = errorCodeOf(error);
  if (code === 'CANCELLATION_PENDING') return { key: 'session.cancellation.refused.pending' };
  if (code === 'CANCELLATION_EXPIRED') return { key: 'session.cancellation.refused.expired' };
  if (moveTimeTaken(error)) return { key: 'session.cancellation.refused.taken' };
  if (code === 'CONFLICT') {
    const cause = errorDetailsOf(error).find(({ path }) => path === 'cause')?.code;
    if (isMoveCause(cause)) return { key: MOVE_CAUSE_WORDS[cause] };
  }
  return genericErrorKey(error, 'common.state.actionError');
}

/**
 * The counterparty's answer through T065's `useAnswerCancellation` (a refusal reads the screens
 * again there), and the screens read again once the server took it, so the answer shows.
 */
export function useAnswerRequest(session: {
  readonly sessionId: string;
  readonly enrollmentId: string;
}): AnswerCancellation {
  const answers = useAnswerCancellation(session);
  const readAgain = useReadSessionAgain(session);
  return {
    async answer(requestId, accept, time) {
      const answer = await answers.answer(requestId, accept, time);
      await readAgain();
      return answer;
    },
  };
}

export interface RequestCancellation {
  /**
   * `sessions.cancellation.request` under `idempotencyKey`, naming `time` on the student's request and
   * nothing on the teacher's.
   */
  request(
    time: MoveTime | undefined,
    idempotencyKey: string,
  ): Promise<SessionsCancellationRequestOutput>;
}

/** Asks to move `session`, its screens read again after the server's answer. */
export function useRequestCancellation(session: {
  readonly sessionId: string;
  readonly enrollmentId: string;
}): RequestCancellation {
  const { client } = useApi();
  const readAgain = useReadSessionAgain(session);
  return {
    async request(time, idempotencyKey) {
      let answer: SessionsCancellationRequestOutput;
      try {
        answer = await client.api.sessions.cancellation.request.mutate({
          sessionId: session.sessionId,
          ...(time === undefined
            ? {}
            : { makeupTimeId: time.makeupTimeId, localDate: time.localDate }),
          idempotencyKey,
        });
      } catch (error) {
        if (errorCodeOf(error) !== undefined) await readAgain();
        throw error;
      }
      await readAgain();
      return answer;
    },
  };
}
