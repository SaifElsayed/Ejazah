// T050: the piece the sign-in screens share: the wait before a new one-time code («إعادة الإرسال
// بعد {time}», an action once it ends). 002:T232: the error line under a field (EmailSignInError) left
// with the sign-in's banner above the fields.
//
// R1 T194 and T203 (SRS FR-AUTH-1, FR-AUTH-6, NFR-SEC-10 as amended, DEC-135): the wait is the
// server's, never the phone's own number. A sent code waits the `retryAfterSeconds` its request
// answered; a refused request (`RATE_LIMITED`) and the attempt that spent the code's last try
// (`CODE_INVALID` carrying the seconds) wait what their refusal carries, read with
// `retryAfterSecondsOf`, and say «يمكنك طلب رمز جديد بعد {time}». Every screen that asks for a code
// counts it here: the sign-up's, the reset's and the onboarding's email step.
import { addSeconds } from '@ijazah/time';
import { secondsUntil } from '@ijazah/time/calendar';
import { useEffect, useState } from 'react';

import { Text, TextLink } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../../../lib/client';
import { retryAfterSecondsOf } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';

const SECOND_MS = 1000;

/** The instant `seconds` from now at which a new code may be asked, kept beside a sent address. */
export function nextCodeAfter(seconds: number): string {
  return addSeconds(new Date(), seconds);
}

/**
 * Deep review 3, L6-6: the seconds left when a code request was refused for the wait between two
 * codes and nothing else (the refusal's `cause`, `resend_wait`): a code went out within the wait, so
 * its page opens all the same. Undefined for every other refusal: a rate limit, a lockout or a cap.
 * The server refuses alike with and without an account, so this tells nothing of the address.
 */
export function resendWaitOf(error: unknown): number | undefined {
  const isResendWait =
    errorCodeOf(error) === 'RATE_LIMITED' &&
    errorDetailsOf(error).some(({ path, code }) => path === 'cause' && code === 'resend_wait');
  return isResendWait ? retryAfterSecondsOf(error) : undefined;
}

/**
 * Why a new code waits: `sent`, the wait after a code went out; `refused`, the wait a refusal
 * carried (a request inside a wait, or the code's last attempt spent).
 */
export type CodeWaitKind = 'sent' | 'refused';

export interface CodeWait {
  /** Whole seconds before a new code may be asked; 0 once it may. */
  readonly left: number;
  readonly kind: CodeWaitKind;
  /** The code on screen was voided by its last attempt: nothing to confirm until a new one comes. */
  readonly spent: boolean;
  /** A code went out: its request's answer. */
  readonly sent: (answer: { readonly retryAfterSeconds: number }) => void;
  /**
   * A refusal of a code request or of a code: true when it carries a wait, which then runs. The
   * code's `CODE_INVALID` with a wait is its last attempt, so the code is spent.
   */
  readonly refused: (error: unknown) => boolean;
}

/** The wait before a new code, from `nextCodeAt` (the instant its request allowed) on. */
export function useCodeWait(nextCodeAt?: string): CodeWait {
  const [wait, setWait] = useState<{ readonly until: string; readonly kind: CodeWaitKind } | null>(
    nextCodeAt === undefined ? null : { until: nextCodeAt, kind: 'sent' },
  );
  const [spent, setSpent] = useState(false);
  const [left, setLeft] = useState(() =>
    wait === null ? 0 : secondsUntil(wait.until, new Date()),
  );
  useEffect(() => {
    if (wait === null) return undefined;
    const read = () => secondsUntil(wait.until, new Date());
    setLeft(read());
    const timer = setInterval(() => {
      const now = read();
      setLeft(now);
      if (now === 0) clearInterval(timer);
    }, SECOND_MS);
    return () => clearInterval(timer);
  }, [wait]);
  return {
    left,
    kind: wait?.kind ?? 'sent',
    spent,
    sent: ({ retryAfterSeconds }) => {
      setSpent(false);
      setWait({ until: nextCodeAfter(retryAfterSeconds), kind: 'sent' });
    },
    refused: (error) => {
      const code = errorCodeOf(error);
      const seconds = retryAfterSecondsOf(error);
      if ((code !== 'RATE_LIMITED' && code !== 'CODE_INVALID') || seconds === undefined) {
        return false;
      }
      if (code === 'CODE_INVALID') setSpent(true);
      setWait({ until: nextCodeAfter(seconds), kind: 'refused' });
      return true;
    },
  };
}

/** The wait as «1:59», then «إعادة الإرسال» once a new code may be asked. */
export function Resend({
  wait,
  onResend,
}: {
  readonly wait: Pick<CodeWait, 'left' | 'kind'>;
  readonly onResend: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  if (wait.left === 0) return <TextLink label={t('auth.otp.resend')} onPress={onResend} />;
  const time = format.countdown(wait.left);
  return (
    <Text variant="callout" tone="muted">
      {wait.kind === 'sent' ? t('auth.otp.resendIn', { time }) : t('auth.code.waitNew', { time })}
    </Text>
  );
}
