// T043 of specs/004-sessions (FR-463 to FR-466; contracts/app-surface.md, "`sessions.remedy`";
// R-320): the student's remedy procedures. Each answer is the remedy as `sessions.get` shows it, put
// in the session's read, then the session's and the enrollment's screens are read again, so the
// panel draws what the server holds. A refusal reads them again too and rejects, as T065's
// cancellation answer does (`features/shared/sessions/cancellation.ts`); an answer that never
// reached the server reads nothing again. The counter options are read each time the counter sheet
// opens (H4: read again for each counter-proposal).
//
// 003:T133 of specs/003-booking (SRS DEC-111, FR-MAKEUP-3 as amended): a remedy on the teacher's
// make-up times reads its occurrences (`sessions.remedy.makeupOptions`) each time the panel shows
// them, and books one at once (`sessions.remedy.book`, keyed). The booking answers only the make-up's
// id, so the session's and the enrollment's screens are read again, the options among them (their key
// holds the session's id); a refusal reads them again too and rejects. A refusal that the time is no
// longer free (`SLOT_NOT_OFFERED`, or the database's `MAKEUP_REFUSED`) is told apart for its words.
import type {
  CounterOption,
  MakeupOption,
  RemedyView,
  SessionsGetOutput,
  SessionsRemedyBookOutput,
  SessionsRemedyCounterOptionsOutput,
  SessionsRemedyMakeupOptionsOutput,
} from '@ijazah/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { useApi } from '../../../lib/api';
import { errorCodeOf } from '../../../lib/client';
import { keyHoldsAny } from '../../../lib/live-channel';
import { sessionQueryKey } from '../../shared/room';

export const counterOptionsQueryKey = (sessionId: string) =>
  ['sessions', 'remedy', 'counterOptions', sessionId] as const;

/** `sessions.remedy.counterOptions`, read again on every opening of the sheet. */
export function useCounterOptions(sessionId: string) {
  const { client } = useApi();
  return useQuery<SessionsRemedyCounterOptionsOutput>({
    queryKey: counterOptionsQueryKey(sessionId),
    queryFn: () => client.api.sessions.remedy.counterOptions.query({ sessionId }),
    refetchOnMount: 'always',
  });
}

export const makeupOptionsQueryKey = (sessionId: string) =>
  ['sessions', 'remedy', 'makeupOptions', sessionId] as const;

/** 003:T133: `sessions.remedy.makeupOptions`, read again each time the panel shows them. */
export function useMakeupOptions(sessionId: string) {
  const { client } = useApi();
  return useQuery<SessionsRemedyMakeupOptionsOutput>({
    queryKey: makeupOptionsQueryKey(sessionId),
    queryFn: () => client.api.sessions.remedy.makeupOptions.query({ sessionId }),
    refetchOnMount: 'always',
  });
}

const NO_LONGER_FREE: ReadonlySet<string> = new Set(['SLOT_NOT_OFFERED', 'MAKEUP_REFUSED']);

/** 003:T133: whether `book` was refused because the time is no longer free. */
export function isNoLongerFree(error: unknown): boolean {
  const code = errorCodeOf(error);
  return code !== undefined && NO_LONGER_FREE.has(code);
}

/** The student's remedy actions: a make-up only, no refund (T111 of specs/003-booking, DEC-84). */
export interface RemedyActions {
  /** `sessions.remedy.accept`: the proposal booked, a pending counter withdrawn. */
  accept(): Promise<RemedyView>;
  /** `sessions.remedy.counter` naming `option`, under the action's own key. */
  counter(option: CounterOption, idempotencyKey: string): Promise<RemedyView>;
  /** 003:T133: `sessions.remedy.book` of `option`, a free occurrence, under the action's own key. */
  book(option: MakeupOption, idempotencyKey: string): Promise<SessionsRemedyBookOutput>;
}

/** The student's remedy procedures for `session`, its screens read again after each answer. */
export function useRemedyActions(session: {
  readonly sessionId: string;
  readonly enrollmentId: string;
}): RemedyActions {
  const { client } = useApi();
  const queries = useQueryClient();
  const { sessionId, enrollmentId } = session;
  const readAgain = () =>
    queries.invalidateQueries({
      predicate: (query) => keyHoldsAny(query.queryKey, [sessionId, enrollmentId]),
    });
  async function settle(call: () => Promise<RemedyView>): Promise<RemedyView> {
    let answer: RemedyView;
    try {
      answer = await call();
    } catch (error) {
      if (errorCodeOf(error) !== undefined) await readAgain();
      throw error;
    }
    queries.setQueryData<SessionsGetOutput>(sessionQueryKey(sessionId), (read) =>
      read === undefined ? read : { ...read, remedy: answer },
    );
    void readAgain();
    return answer;
  }
  const remedy = client.api.sessions.remedy;
  return {
    accept: () => settle(() => remedy.accept.mutate({ sessionId })),
    counter: (option, idempotencyKey) =>
      settle(() =>
        remedy.counter.mutate({
          sessionId,
          slotId: option.slotId,
          localDate: option.localDate,
          idempotencyKey,
        }),
      ),
    book: async (option, idempotencyKey) => {
      let answer: SessionsRemedyBookOutput;
      try {
        answer = await remedy.book.mutate({
          sessionId,
          makeupTimeId: option.makeupTimeId,
          localDate: option.localDate,
          idempotencyKey,
        });
      } catch (error) {
        if (errorCodeOf(error) !== undefined) await readAgain();
        throw error;
      }
      void readAgain();
      return answer;
    },
  };
}
