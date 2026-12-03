// 006:T043 (B-MW lane f; SRS DEC-123 to DEC-125; FR-774 to FR-786; owner-decisions §C, §E): what the
// student's enrollment screen reads and sends of `programme.timeRequests`: the open request and the
// student's own wait (`get`), the «الشهر القادم» section (`nextMonth`), the times a request may
// propose (`options`, `nextOptions`), and the keyed writes (`edit`, `withdraw`, `accept`, `refuse`,
// `sendNext`, `nextLeaving`). The reads' keys hold the enrollment's id, so the live channel's
// `enrollment` signal reads them again (lib/live-channel.ts `keyHoldsAny`). Each write takes one key
// per action and input, the same after a failure and a new one once it went through; after any answer
// of the server the enrollment's reads are read again. The refusals' words are `requestRefusalOf`'s.
import type {
  TimeRequestGetOutput,
  TimeRequestNextMonthOutput,
  TimeRequestOptionsOutput,
  TimeRequestOutput,
} from '@ijazah/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useMemo, useRef } from 'react';

import { useApi } from '../../../lib/api';
import { errorCodeOf, errorDetailsOf } from '../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../lib/error-message';
import { keyHoldsAny } from '../../../lib/live-channel';
import { usePublicConfig } from '../checkout/outcome-api';

export const timeRequestQueryKey = (enrollmentId: string) =>
  ['student', 'timeRequests', 'get', enrollmentId] as const;
export const nextMonthQueryKey = (enrollmentId: string) =>
  ['student', 'timeRequests', 'nextMonth', enrollmentId] as const;

/** `programme.timeRequests.get`: the open request and the student's wait; idle until `enabled`. */
export function useTimeRequest(enrollmentId: string, enabled: boolean) {
  const { client } = useApi();
  return useQuery<TimeRequestGetOutput>({
    queryKey: timeRequestQueryKey(enrollmentId),
    queryFn: () => client.api.programme.timeRequests.get.query({ enrollmentId }),
    enabled,
  });
}

/** `programme.timeRequests.nextMonth`: the «الشهر القادم» section; idle until `enabled`. */
export function useNextMonth(enrollmentId: string, enabled: boolean) {
  const { client } = useApi();
  return useQuery<TimeRequestNextMonthOutput>({
    queryKey: nextMonthQueryKey(enrollmentId),
    queryFn: () => client.api.programme.timeRequests.nextMonth.query({ enrollmentId }),
    enabled,
  });
}

/** What a request may propose: a swap of a current time, or a next-month add or swap. */
export type OptionsOf =
  | { readonly kind: 'swap'; readonly replacedSlotId: string }
  | { readonly kind: 'next_add' }
  | { readonly kind: 'next_swap'; readonly replacedSlotId: string };

/** The times `of` may propose, only those that pass every rule (FR-786); idle while `of` is null. */
export function useTimeOptions(enrollmentId: string, of: OptionsOf | null) {
  const { client } = useApi();
  return useQuery<TimeRequestOptionsOutput>({
    queryKey: ['student', 'timeRequests', 'options', enrollmentId, of],
    queryFn: () => {
      if (of === null) return Promise.resolve({ times: [] });
      return of.kind === 'swap'
        ? client.api.programme.timeRequests.options.query({
            enrollmentId,
            replacedSlotId: of.replacedSlotId,
          })
        : client.api.programme.timeRequests.nextOptions.query({ enrollmentId, ...of });
    },
    enabled: of !== null,
  });
}

export interface TimeRequestActions {
  send(replacedSlotId: string, proposedSlotId: string): Promise<TimeRequestOutput>;
  edit(requestId: string, proposedSlotId: string): Promise<TimeRequestOutput>;
  withdraw(requestId: string): Promise<TimeRequestOutput>;
  accept(requestId: string): Promise<TimeRequestOutput>;
  refuse(requestId: string): Promise<TimeRequestOutput>;
  sendNext(
    of: Exclude<OptionsOf, { kind: 'swap' }>,
    proposedSlotId: string,
  ): Promise<TimeRequestOutput>;
  /** §H 67: back to an accepted next-month swap's old time (`proposedSlotId`). */
  sendReturn(returnsRequestId: string, proposedSlotId: string): Promise<TimeRequestOutput>;
  leaveNext(leavingSlotIds: readonly string[]): Promise<unknown>;
}

/** The student's keyed writes on the enrollment's time requests. */
export function useTimeRequestActions(enrollmentId: string): TimeRequestActions {
  const { client } = useApi();
  const queries = useQueryClient();
  const keyed = useRef<{ readonly input: string; readonly key: string } | null>(null);
  return useMemo(() => {
    const readAgain = () =>
      queries.invalidateQueries({
        predicate: (query) => keyHoldsAny(query.queryKey, [enrollmentId]),
      });
    async function run<Answer>(input: object, send: (key: string) => Promise<Answer>) {
      const written = JSON.stringify(input);
      if (keyed.current?.input !== written) {
        keyed.current = { input: written, key: Crypto.randomUUID() };
      }
      let answer: Answer;
      try {
        answer = await send(keyed.current.key);
      } catch (error) {
        if (errorCodeOf(error) !== undefined) await readAgain();
        throw error;
      }
      keyed.current = null;
      await readAgain();
      return answer;
    }
    const requests = client.api.programme.timeRequests;
    return {
      send: (replacedSlotId, proposedSlotId) =>
        run({ action: 'send', replacedSlotId, proposedSlotId }, (idempotencyKey) =>
          requests.send.mutate({ enrollmentId, replacedSlotId, proposedSlotId, idempotencyKey }),
        ),
      edit: (requestId, proposedSlotId) =>
        run({ action: 'edit', requestId, proposedSlotId }, (idempotencyKey) =>
          requests.edit.mutate({ requestId, proposedSlotId, idempotencyKey }),
        ),
      withdraw: (requestId) =>
        run({ action: 'withdraw', requestId }, (idempotencyKey) =>
          requests.withdraw.mutate({ requestId, idempotencyKey }),
        ),
      accept: (requestId) =>
        run({ action: 'accept', requestId }, (idempotencyKey) =>
          requests.accept.mutate({ requestId, idempotencyKey }),
        ),
      refuse: (requestId) =>
        run({ action: 'refuse', requestId }, (idempotencyKey) =>
          requests.refuse.mutate({ requestId, idempotencyKey }),
        ),
      sendNext: (of, proposedSlotId) =>
        run({ action: 'sendNext', ...of, proposedSlotId }, (idempotencyKey) =>
          requests.sendNext.mutate({ enrollmentId, ...of, proposedSlotId, idempotencyKey }),
        ),
      sendReturn: (returnsRequestId, proposedSlotId) =>
        run({ action: 'sendReturn', returnsRequestId, proposedSlotId }, (idempotencyKey) =>
          requests.sendNext.mutate({
            enrollmentId,
            kind: 'next_return',
            returnsRequestId,
            proposedSlotId,
            idempotencyKey,
          }),
        ),
      leaveNext: (leavingSlotIds) =>
        run({ action: 'nextLeaving', leavingSlotIds }, (idempotencyKey) =>
          requests.nextLeaving.mutate({
            enrollmentId,
            leavingSlotIds: [...leavingSlotIds],
            idempotencyKey,
          }),
        ),
    };
  }, [client, queries, enrollmentId]);
}

/** A request's `CONFLICT` causes, each in its words (FR-782 to FR-784, FR-790). */
const REFUSAL: Readonly<Record<string, ErrorMessage['key']>> = {
  time_request_open: 'weeklyTimes.request.openAlready',
  // PR #167 r1 Minor 1 (§H 77): the time is replaced by an accepted next-month swap.
  open_matter: 'weeklyTimes.request.nextSwapAccepted',
  swap_time_not_offered: 'weeklyTimes.request.unavailable',
  feature_off: 'weeklyTimes.request.featureOff',
  time_request_grace_passed: 'weeklyTimes.request.gracePassed',
  time_request_expired: 'weeklyTimes.request.expired',
  time_request_not_open: 'weeklyTimes.request.notOpen',
  next_month_cutoff_passed: 'weeklyTimes.nextMonth.cutoffPassed',
  weekly_times_same_day: 'weeklyTimes.booking.sameDay',
  weekly_times_above_cap: 'weeklyTimes.booking.aboveCap',
};

/**
 * The words for a refused request: the rate limit's line «حاولت عدة مرات، حاول بعد قليل»
 * (`RATE_LIMITED`, §G 35); a taken time «الموعد لم يعد متاحًا»; the count's wait with the date the
 * server names (`nextAllowedAt`, in the student's zone); each other cause its own, or the caller's own
 * words for it (`causes`; §H 67: the return's R5 and R6); else the generic.
 */
export function requestRefusalOf(
  caught: unknown,
  dateOf: (instant: string) => string,
  causes: Readonly<Record<string, ErrorMessage>> = {},
): ErrorMessage {
  const code = errorCodeOf(caught);
  if (code === 'RATE_LIMITED') return { key: 'weeklyTimes.request.rateLimited' };
  if (code === 'SLOT_TAKEN') return { key: 'weeklyTimes.request.unavailable' };
  const details = errorDetailsOf(caught);
  const cause = details.find(({ path }) => path === 'cause')?.code;
  if (code === 'CONFLICT' && cause === 'time_request_wait') {
    const at = details.find(({ path }) => path === 'nextAllowedAt')?.code;
    if (at !== undefined) return { key: 'weeklyTimes.request.nextAllowed', values: { date: dateOf(at) } };
  }
  const own = cause === undefined ? undefined : causes[cause];
  if (code === 'CONFLICT' && own !== undefined) return own;
  const worded = cause === undefined ? undefined : REFUSAL[cause];
  return code === 'CONFLICT' && worded !== undefined
    ? { key: worded }
    : genericErrorKey(caught, 'common.state.actionError');
}

/** The weekly times' four switches (`platform.publicConfig.weeklyTimes`). */
export interface WeeklySwitches {
  readonly multiple: boolean;
  readonly add: boolean;
  readonly swap: boolean;
  readonly remove: boolean;
}

const ALL_ON: WeeklySwitches = { multiple: true, add: true, swap: true, remove: true };

/**
 * Q-f5 (owner-decisions §H 63: off = hidden): the four switches as `platform.publicConfig` answers
 * them. Unread, or an older server that sends none, every action shows and the server's refusal
 * (`feature_off`, `weekly_times_disabled`) is said in its words.
 */
export function useWeeklySwitches(): WeeklySwitches {
  const config = usePublicConfig().data;
  return config?.weeklyTimes ?? ALL_ON;
}
