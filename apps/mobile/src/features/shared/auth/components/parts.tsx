// T050: two pieces the sign-in screens share: the announced error line under a field
// (EmailSignInError: `.field__error` with the alert icon, `role="alert"`), and the wait before a
// new one-time code («إعادة الإرسال بعد {time}», an action once it ends).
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
import { View } from 'react-native';

import { Icon, Text, TextLink } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { errorCodeOf } from '../../../../lib/client';
import { retryAfterSecondsOf } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';

/** The error line under a field, read out as soon as it appears. */
export function FieldAlert({ message }: { readonly message: string }) {
  return (
    <View
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['2'] }}
    >
      <Icon name="alert-circle" size="sm" tone="danger" />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="caption" tone="danger">
          {message}
        </Text>
      </View>
    </View>
  );
}

const SECOND_MS = 1000;

/** The instant `seconds` from now at which a new code may be asked, kept beside a sent address. */
export function nextCodeAfter(seconds: number): string {
  return addSeconds(new Date(), seconds);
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
    <Text variant="caption" tone="muted" align="center">
      {wait.kind === 'sent' ? t('auth.otp.resendIn', { time }) : t('auth.code.waitNew', { time })}
    </Text>
  );
}
