// 006:T019 (app-surface.md `programme.*`): what the student's programme panel reads and sends.
// `programme.get` under a key holding the enrollment's id, so the live channel's `enrollment` signal
// reads it again (lib/live-channel.ts `keyHoldsAny`). Each action is keyed (the kernel's
// idempotency key): one key per action and input, the same after a failure, a new one once it went
// through, as `checkout.pay` keys its quoted summary. After any answer of the server the
// enrollment's screens are read again. A payment's answer is the gateway's hosted page, which the
// caller opens through the checkout's `hosted.ts`.
import type {
  ProgrammeActionOutput,
  ProgrammeAssessmentEndOutput,
  ProgrammeCheckoutOutput,
  ProgrammeGetOutput,
  ProgrammeReportLateOfferOutput,
} from '@ijazah/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useMemo, useRef } from 'react';

import { ME_QUERY_KEY } from '../../../lib/account';
import { useApi } from '../../../lib/api';
import { errorCodeOf, errorDetailsOf } from '../../../lib/client';
import { readAgainAfterAct } from '../../../lib/live-channel';
import { PUBLIC_CONFIG_QUERY_KEY } from '../checkout/outcome-api';
import type { CardChoice, payInputOf } from './gates';

export const programmeQueryKey = (enrollmentId: string) =>
  ['student', 'programme', enrollmentId] as const;

/** `programme.get` on `enrollmentId`; idle until `enabled`. */
export function useProgramme(enrollmentId: string, enabled: boolean) {
  const { client } = useApi();
  return useQuery<ProgrammeGetOutput>({
    queryKey: programmeQueryKey(enrollmentId),
    queryFn: () => client.api.programme.get.query({ enrollmentId }),
    enabled,
  });
}

export interface ProgrammeActions {
  pay(input: ReturnType<typeof payInputOf>): Promise<ProgrammeCheckoutOutput>;
  renew(input: CardChoice): Promise<ProgrammeCheckoutOutput>;
  autoRenewOff(): Promise<ProgrammeActionOutput>;
  cancel(): Promise<ProgrammeActionOutput>;
  /** 006:T079 (SRS DEC-183): the late offer reported to the administration, the teacher reminded. */
  reportLateOffer(): Promise<ProgrammeReportLateOfferOutput>;
  /** 006:T030 (FR-757, FR-758): the student's end of an assessment that will not happen. */
  noSuitableTime(): Promise<ProgrammeAssessmentEndOutput>;
  requestRefund(): Promise<ProgrammeAssessmentEndOutput>;
  /** The enrollment's screens read again (after the hosted page closes). */
  readAgain(): Promise<void>;
}

/** The student's actions on the programme of `enrollmentId`. */
export function useProgrammeActions(enrollmentId: string): ProgrammeActions {
  const { client } = useApi();
  const queries = useQueryClient();
  const keyed = useRef<{ readonly input: string; readonly key: string } | null>(null);
  return useMemo(() => {
    const readAgain = () => readAgainAfterAct(queries, [enrollmentId]);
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
        // 006:T051: the Terms were raised since they were read: their version is read again, which
        // unticks both ticks (`AutoRenewConsent.tsx`).
        if (errorDetailsOf(error).some(({ code }) => code === 'consent_outdated')) {
          await Promise.all(
            [PUBLIC_CONFIG_QUERY_KEY, ME_QUERY_KEY].map((queryKey) =>
              queries.invalidateQueries({ queryKey }),
            ),
          );
        }
        throw error;
      }
      keyed.current = null;
      await readAgain();
      return answer;
    }
    return {
      pay: (input) =>
        run({ action: 'pay', ...input }, (idempotencyKey) =>
          client.api.programme.pay.mutate({ enrollmentId, ...input, idempotencyKey }),
        ),
      renew: (input) =>
        run({ action: 'renew', ...input }, (idempotencyKey) =>
          client.api.programme.renew.mutate({ enrollmentId, ...input, idempotencyKey }),
        ),
      autoRenewOff: () =>
        run({ action: 'autoRenewOff' }, (idempotencyKey) =>
          client.api.programme.autoRenewOff.mutate({ enrollmentId, idempotencyKey }),
        ),
      cancel: () =>
        run({ action: 'cancel' }, (idempotencyKey) =>
          client.api.programme.cancel.mutate({ enrollmentId, idempotencyKey }),
        ),
      reportLateOffer: () =>
        run({ action: 'reportLateOffer' }, (idempotencyKey) =>
          client.api.programme.reportLateOffer.mutate({ enrollmentId, idempotencyKey }),
        ),
      noSuitableTime: () =>
        run({ action: 'noSuitableTime' }, (idempotencyKey) =>
          client.api.programme.noSuitableTime.mutate({ enrollmentId, idempotencyKey }),
        ),
      requestRefund: () =>
        run({ action: 'requestRefund' }, (idempotencyKey) =>
          client.api.programme.requestRefund.mutate({ enrollmentId, idempotencyKey }),
        ),
      readAgain,
    };
  }, [client, queries, enrollmentId]);
}
