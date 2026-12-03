// 006:T044 (B-MW lane f; SRS DEC-124, DEC-125; FR-779, FR-782 to FR-786; owner-decisions §C2 16, §C3,
// §E 32): what the teacher's enrollment screen reads and sends of `programme.timeRequests`: the open
// request (`get`), the «الشهر القادم» section for the student's removal notice (`nextMonth`), and the
// keyed answers (`accept`, `refuse`) and the withdrawal of his own (`withdraw`). The reads' keys hold
// the enrollment's id, so the live channel's `enrollment` signal reads them again; each write takes
// one key per action and request, the same after a failure; after any answer every read of the
// enrollment is read again.
import type {
  TimeRequestGetOutput,
  TimeRequestNextMonthOutput,
  TimeRequestOutput,
} from '@ijazah/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useMemo, useRef } from 'react';

import { useApi } from '../../../lib/api';
import { errorCodeOf, errorDetailsOf } from '../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../lib/error-message';
import { keyHoldsAny } from '../../../lib/live-channel';

/** `programme.timeRequests.get` on the enrollment; idle until `enabled`. */
export function useTeacherTimeRequest(enrollmentId: string, enabled: boolean) {
  const { client } = useApi();
  return useQuery<TimeRequestGetOutput>({
    queryKey: ['teacher', 'timeRequests', 'get', enrollmentId],
    queryFn: () => client.api.programme.timeRequests.get.query({ enrollmentId }),
    enabled,
  });
}

/** `programme.timeRequests.nextMonth` on the enrollment; idle until `enabled`. */
export function useTeacherNextMonth(enrollmentId: string, enabled: boolean) {
  const { client } = useApi();
  return useQuery<TimeRequestNextMonthOutput>({
    queryKey: ['teacher', 'timeRequests', 'nextMonth', enrollmentId],
    queryFn: () => client.api.programme.timeRequests.nextMonth.query({ enrollmentId }),
    enabled,
  });
}

export type TeacherRequestAction = 'accept' | 'refuse' | 'withdraw';

/** The teacher's keyed answers and withdrawal on the enrollment's open request. */
export function useTeacherTimeRequestActions(
  enrollmentId: string,
): (action: TeacherRequestAction, requestId: string) => Promise<TimeRequestOutput> {
  const { client } = useApi();
  const queries = useQueryClient();
  const keyed = useRef<{ readonly input: string; readonly key: string } | null>(null);
  return useMemo(() => {
    const readAgain = () =>
      queries.invalidateQueries({
        predicate: (query) => keyHoldsAny(query.queryKey, [enrollmentId]),
      });
    return async (action, requestId) => {
      const written = `${action}:${requestId}`;
      if (keyed.current?.input !== written) {
        keyed.current = { input: written, key: Crypto.randomUUID() };
      }
      let answer: TimeRequestOutput;
      try {
        answer = await client.api.programme.timeRequests[action].mutate({
          requestId,
          idempotencyKey: keyed.current.key,
        });
      } catch (error) {
        if (errorCodeOf(error) !== undefined) await readAgain();
        throw error;
      }
      keyed.current = null;
      await readAgain();
      return answer;
    };
  }, [client, queries, enrollmentId]);
}

/** An answer's `CONFLICT` causes, each in its words (FR-782, FR-784). */
const REFUSAL: Readonly<Record<string, ErrorMessage['key']>> = {
  time_request_not_open: 'weeklyTimes.request.notOpen',
  time_request_expired: 'weeklyTimes.request.expired',
  swap_time_not_offered: 'weeklyTimes.request.unavailable',
  feature_off: 'weeklyTimes.request.featureOff',
};

/** The words for a refused answer: the rate limit's line (§G 35), a taken time, each cause its own. */
export function teacherRequestRefusalOf(caught: unknown): ErrorMessage {
  const code = errorCodeOf(caught);
  if (code === 'RATE_LIMITED') return { key: 'weeklyTimes.request.rateLimited' };
  if (code === 'SLOT_TAKEN') return { key: 'weeklyTimes.request.unavailable' };
  const cause = errorDetailsOf(caught).find(({ path }) => path === 'cause')?.code;
  const worded = cause === undefined ? undefined : REFUSAL[cause];
  return code === 'CONFLICT' && worded !== undefined
    ? { key: worded }
    : genericErrorKey(caught, 'common.state.actionError');
}
