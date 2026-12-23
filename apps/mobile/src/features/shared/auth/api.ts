// T050 (FR-120 to FR-123, FR-129): the sign-in procedures of T048 as the screens call them. A
// session is stored and handed to the guard as `restoring`, which reads `account.me` for where to
// land (T052); an onboarding token starts the onboarding draft. R1 T207 (DEC-138): no answer names
// the method an address signs in with; the conflict sheet of FR-123 is removed.
//
// T097 (FR-155): a new account whose proved address or provider subject belongs to a banned
// person's deleted account is refused with `ACCOUNT_RESTRICTED` and no token; that refusal is the
// `banned` outcome, which lands on the signed-out banned state with nothing stored.
//
// 002:T285 (SRS DEC-190): while one device at a time is on, a right sign-in over an open device is held
// (`HeldSignIn`): it waits for that device's answer, or is refused. The wait is asked after by a key the
// phone makes for each sign-in and keeps in memory only.
import type { SessionOutput } from '@ijazah/contracts';
import { getRandomValues } from 'expo-crypto';
import { useMemo } from 'react';

import { useApi } from '../../../lib/api';
import { errorCodeOf } from '../../../lib/client';
import { retryAfterSecondsOf } from '../../../lib/error-message';
import { setSession } from '../../../lib/session';
import type { SessionStore } from '../../../lib/storage';
import { deviceTimeZone } from '../../../lib/time-zone';
import { startOnboarding } from '../onboarding/draft';
import { DEV_EMAIL, devIdentityToken } from './dev-sign-in';
import { clearPendingEmail } from './pending';
import { nativeIdentity } from './providers';

/** What a one-time code request answers: the whole seconds before the next one (T194). */
export interface CodeRequestAnswer {
  readonly retryAfterSeconds: number;
}

/** T285: a sign-in the account's other device holds: asked about it, or refused. */
export type HeldSignIn =
  | { readonly kind: 'waiting'; readonly attempt: string }
  /** The seconds before the other device may be asked again, when the server says them. */
  | { readonly kind: 'declined'; readonly againIn?: number | undefined }
  | { readonly kind: 'unanswered' }
  | { readonly kind: 'in_lesson' };

/** What a sign-in came to. */
export type SignInOutcome =
  | HeldSignIn
  | { readonly kind: 'session' }
  | { readonly kind: 'onboarding' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'banned' };

export type SignInProvider = 'google' | 'apple' | 'dev';

/** The signed-out banned state (T097). */
export const BANNED_ROUTE = '/(auth)/banned';

/** What EmailSignUp is told when the onboarding leads a breached password back to it (T137). */
export const PASSWORD_WEAK_PROBLEM = 'password_weak';

/** The way back to the sign-up password field from the onboarding's last step (T137). */
export const PASSWORD_WEAK_ROUTE = {
  pathname: '/(auth)/email-sign-up',
  params: { problem: PASSWORD_WEAK_PROBLEM },
} as const;

/**
 * What Welcome is told when the onboarding's last step answers ONBOARDING_TOKEN_INVALID (R1 T207,
 * the owner's Q3 (a)): the onboarding starts over there, saying so.
 */
export const ONBOARDING_RESTART_PROBLEM = 'onboarding_restart';

/** The way back to the welcome screen when the onboarding starts over (R1 T207). */
export const ONBOARDING_RESTART_ROUTE = {
  pathname: '/(auth)/welcome',
  params: { problem: ONBOARDING_RESTART_PROBLEM },
} as const;

/** True when a sign-up was refused as a banned person's (T097); the refusal carries no detail. */
export function isBannedRefusal(error: unknown): boolean {
  return errorCodeOf(error) === 'ACCOUNT_RESTRICTED';
}

const ATTEMPT_BYTES = 32;

/** T285: a sign-in's own key, 32 bytes of the platform's secure generator in hexadecimal. */
function newAttempt(): string {
  return Array.from(getRandomValues(new Uint8Array(ATTEMPT_BYTES)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

/** T285: how the sign-in that sent `attempt` is held, when that is what refused it. */
function heldBy(error: unknown, attempt: string): HeldSignIn | null {
  switch (errorCodeOf(error)) {
    case 'SIGN_IN_WAITING':
      return { kind: 'waiting', attempt };
    case 'SIGN_IN_DECLINED':
      return { kind: 'declined', againIn: retryAfterSecondsOf(error) };
    case 'SIGN_IN_IN_LESSON':
      return { kind: 'in_lesson' };
    default:
      return null;
  }
}

/** Stores the session's tokens and lets the guard land it (`account.me`, T052). */
export async function beginSession(
  sessions: SessionStore,
  session: Pick<SessionOutput, 'accessToken' | 'refreshToken'>,
): Promise<void> {
  await sessions.write({ accessToken: session.accessToken, refreshToken: session.refreshToken });
  setSession({ kind: 'restoring' });
}

export function useAuthApi() {
  const { client, sessions } = useApi();
  return useMemo(() => {
    const { api } = client;

    return {
      /** Google, Apple or, in development, the stand-in. */
      async withProvider(provider: SignInProvider): Promise<SignInOutcome> {
        const { nonce } = await api.auth.providerNonce.mutate({});
        const identity =
          provider === 'dev'
            ? { identityToken: devIdentityToken(nonce), email: DEV_EMAIL }
            : await nativeIdentity(provider, nonce);
        if (identity === null) return { kind: 'cancelled' };
        const attempt = newAttempt();
        try {
          const answer = await api.auth.signInWithProvider.mutate({
            provider: provider === 'apple' ? 'apple' : 'google',
            identityToken: identity.identityToken,
            nonce,
            ...('authorizationCode' in identity && identity.authorizationCode !== undefined
              ? { authorizationCode: identity.authorizationCode }
              : {}),
            attempt,
          });
          if (answer.outcome === 'session') {
            await beginSession(sessions, answer);
            return { kind: 'session' };
          }
          startOnboarding({
            onboardingToken: answer.onboardingToken,
            identity: 'provider',
            emailVerified: answer.prefill.emailVerified,
            email: answer.prefill.email,
            displayName: answer.prefill.displayName,
            timezone: deviceTimeZone(),
          });
          return { kind: 'onboarding' };
        } catch (error: unknown) {
          if (isBannedRefusal(error)) return { kind: 'banned' };
          const held = heldBy(error, attempt);
          if (held !== null) return held;
          // R1 T207: no answer names a method; a conflict reads as any failed sign-in.
          throw error;
        }
      },

      /** The session stored, or how the account's other device holds the sign-in (T285). */
      async emailSignIn(
        email: string,
        password: string,
      ): Promise<HeldSignIn | { readonly kind: 'session' }> {
        const attempt = newAttempt();
        try {
          const session = await api.auth.email.signIn.mutate({ email, password, attempt });
          await beginSession(sessions, session);
          return { kind: 'session' };
        } catch (error: unknown) {
          const held = heldBy(error, attempt);
          if (held === null) throw error;
          return held;
        }
      },

      /**
       * T285: what became of the sign-in that waits; its session is stored at once. A look that
       * failed (no connection, a limit) tells nothing of it, so it still waits.
       */
      async answerTo(
        attempt: string,
      ): Promise<'waiting' | 'session' | 'ended' | Exclude<HeldSignIn, { kind: 'waiting' }>> {
        try {
          const answer = await api.auth.signInRequest.wait.mutate({ attempt });
          if (answer.outcome === 'waiting') return 'waiting';
          if (answer.outcome === 'refused') {
            const { reason, retryAfterSeconds } = answer;
            if (reason === 'ended') return 'ended';
            return reason === 'declined'
              ? { kind: reason, againIn: retryAfterSeconds }
              : { kind: reason };
          }
          await beginSession(sessions, answer);
          return 'session';
        } catch {
          return 'waiting';
        }
      },

      /** T285: the waiting sign-in taken back; one that cannot be told lapses by itself. */
      async stopWaiting(attempt: string): Promise<void> {
        await api.auth.signInRequest.cancel.mutate({ attempt }).catch(() => undefined);
      },

      /**
       * With the chosen password, the server refuses a breached one before any code (T137). The
       * answer is the wait before the next code (T194).
       */
      async requestSignUpCode(email: string, password?: string): Promise<CodeRequestAnswer> {
        return api.auth.email.requestSignUpCode.mutate(
          password === undefined ? { email } : { email, password },
        );
      },

      /** The code proves the address; the account is created at the end of the onboarding. */
      async verifySignUpCode(
        email: string,
        code: string,
        password: string,
      ): Promise<SignInOutcome> {
        try {
          const { onboardingToken } = await api.auth.email.verifySignUpCode.mutate({ email, code });
          startOnboarding({
            onboardingToken,
            identity: 'email',
            emailVerified: true,
            email,
            password,
            timezone: deviceTimeZone(),
          });
          // The draft holds the password now; nothing else keeps it (review of B10b, round 1).
          clearPendingEmail();
          return { kind: 'onboarding' };
        } catch (error: unknown) {
          if (isBannedRefusal(error)) {
            // Nothing of the refused sign-up stays on the device, its password included.
            clearPendingEmail();
            return { kind: 'banned' };
          }
          throw error;
        }
      },

      async requestPasswordReset(email: string): Promise<CodeRequestAnswer> {
        return api.auth.email.requestPasswordReset.mutate({ email });
      },

      /**
       * R1 T202 (SRS FR-AUTH-6 as amended): the code spent for a short-lived permit, the same
       * answer for every address. The caller keeps the permit in memory only.
       */
      async verifyResetCode(email: string, code: string): Promise<string> {
        const { resetToken } = await api.auth.email.verifyResetCode.mutate({ email, code });
        return resetToken;
      },

      /** R1 T202: the permit used once with the new password; the session it answers is stored. */
      async setNewPassword(resetToken: string, newPassword: string): Promise<void> {
        const session = await api.auth.email.setNewPassword.mutate({ resetToken, newPassword });
        clearPendingEmail();
        await beginSession(sessions, session);
      },
    };
  }, [client, sessions]);
}
