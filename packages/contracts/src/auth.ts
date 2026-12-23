// T038: the `auth` namespace of the user surface (app-surface.md "`auth` — sign-in"; FR-120 to
// FR-123, FR-129, FR-135), contracts first so the phone foundation codes against them before T048
// implements. Every input is what a client sends and nothing it may not say: no gender, role or
// user id (R-GENDER-4), no timestamp (R-TIME-6). An instant in an output is an ISO-8601 string in
// UTC (contracts/README.md "Dates").
import { z } from 'zod';
import { emailAddress } from './platform.js';
import { password } from './password.js';

/** The providers a person may sign in with (ADR 0012 D2). */
export const authProvider = z.enum(['google', 'apple']);

// Every token a client sends is bounded (PR #80 review, finding 5): a provider's identity token is
// a JWT of a few kilobytes, an opaque token of this platform far less, a nonce or a code less still.
/** An identity token a provider issued to the device. */
export const identityToken = z.string().min(1).max(4096);
/** A nonce `auth.providerNonce` minted. */
export const nonce = z.string().min(1).max(256);
/** Apple's authorization code. */
export const authorizationCode = z.string().min(1).max(2048);
/** A token this platform issued: access, refresh or onboarding. */
export const platformToken = z.string().min(1).max(4096);

/**
 * 002:T285 (SRS DEC-190; FR-135 as amended): the key of one sign-in, made on the phone (32 random
 * bytes, in lower-case hexadecimal) and sent with it, so the phone, and nobody else, asks what became
 * of that sign-in while the account's open device answers. The server keeps its hash only. An old
 * build sends none.
 */
export const signInAttempt = z.string().regex(/^[0-9a-f]{64}$/);

/** A one-time code as the person types it: six digits (research R-104). */
export const oneTimeCode = z.string().regex(/^[0-9]{6}$/);

/** Where the app lands after a sign-in (FR-130, FR-137). */
export const landing = z.enum([
  'student_home',
  'teacher_application',
  'teacher_home',
  'restricted',
]);

/** A session: the two tokens and where to land. */
export const sessionOutput = z.object({
  accessToken: platformToken,
  refreshToken: platformToken,
  landing,
});

/** `auth.providerNonce` → the nonce the next provider sign-in must carry, and when it lapses. */
export const providerNonceOutput = z.object({
  nonce,
  expiresAt: z.iso.datetime(),
});

export const signInWithProviderInput = z.object({
  provider: authProvider,
  identityToken,
  nonce,
  /** Apple's authorization code, exchanged at once for the refresh token (TN3194). */
  authorizationCode: authorizationCode.optional(),
  /** 002:T285: what a sign-in kept waiting for the open device is asked after by. */
  attempt: signInAttempt.optional(),
});

/** What the provider offered, for the onboarding form to prefill; the email only when verified. */
export const signInPrefill = z.object({
  displayName: z.string().optional(),
  email: emailAddress.optional(),
  emailVerified: z.boolean(),
});

export const signInWithProviderOutput = z.discriminatedUnion('outcome', [
  sessionOutput.extend({ outcome: z.literal('session') }),
  z.object({
    outcome: z.literal('onboarding'),
    onboardingToken: platformToken,
    prefill: signInPrefill,
  }),
]);

/**
 * The password the person chose may come with the request (T137), so a breached one is told at the
 * step that holds its field; the bounds are onboarding's, and the breached check is the service's.
 */
export const requestSignUpCodeInput = z.object({
  email: emailAddress,
  password: password.optional(),
});

export const verifySignUpCodeInput = z.object({ email: emailAddress, code: oneTimeCode });

export const verifySignUpCodeOutput = z.object({ onboardingToken: platformToken });

export const emailSignInInput = z.object({
  email: emailAddress,
  password,
  /** 002:T285: what a sign-in kept waiting for the open device is asked after by. */
  attempt: signInAttempt.optional(),
});

export const requestPasswordResetInput = z.object({ email: emailAddress });

/**
 * T194 (SRS FR-AUTH-1, FR-AUTH-6, §3.14 «Wait between one-time codes»): what a code request
 * answers, the same for every address: the whole seconds before the next code may be asked, so the
 * phone counts it down. A refused request carries the same count as T062's `retryAfterSeconds`.
 */
export const oneTimeCodeRequestOutput = z.object({ retryAfterSeconds: z.int().positive() });

export const resetPasswordInput = z.object({
  email: emailAddress,
  code: oneTimeCode,
  newPassword: password,
});

/**
 * R1 T202 (SRS FR-AUTH-6 as amended, DEC-135): the reset in two steps. The code step spends the
 * code and answers a short-lived permit, the same for every address; the password step uses the
 * permit once. `resetPasswordInput`, the one call, stays for old builds.
 */
export const verifyResetCodeInput = z.object({ email: emailAddress, code: oneTimeCode });

export const verifyResetCodeOutput = z.object({ resetToken: platformToken });

export const setNewPasswordInput = z.object({ resetToken: platformToken, newPassword: password });

export const refreshInput = z.object({ refreshToken: platformToken });

export const refreshOutput = z.object({
  accessToken: platformToken,
  refreshToken: platformToken,
});

/**
 * 002:T284 (SRS DEC-188; FR-135 as amended): why a refused `auth.refresh` says the session ended, in
 * its `details` under `session`, and only for this: the account was signed in on another device while
 * the one-device switch was on. Every other refusal still says nothing of why.
 */
export const sessionEnd = z.enum(['signed_in_elsewhere']);
export type SessionEnd = z.infer<typeof sessionEnd>;

/**
 * 002:T285 (SRS DEC-190; FR-135 as amended): `auth.signInRequest`, while one device at a time is on.
 * A sign-in refused `SIGN_IN_WAITING` waits for the account's open device; `wait` and `cancel` name it
 * by its own key.
 */
export const signInAttemptInput = z.object({ attempt: signInAttempt });

/**
 * Why a waiting sign-in did not go in: the open device refused it, or did not answer; the account is in
 * a lesson on a device whose app is no longer open; or the request is over (cancelled, replaced by a later sign-in, its time gone,
 * or the account's sessions ended meanwhile), and the person signs in again.
 */
export const signInWaitRefusal = z.enum(['declined', 'unanswered', 'in_lesson', 'ended']);

/** `auth.signInRequest.wait` → still waiting, the session, or why there is none. */
export const signInWaitOutput = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('waiting'), secondsLeft: z.int().nonnegative() }),
  sessionOutput.extend({ outcome: z.literal('session') }),
  z.object({
    outcome: z.literal('refused'),
    reason: signInWaitRefusal,
    /** After `declined`: the whole seconds before the open device may be asked again. */
    retryAfterSeconds: z.int().positive().optional(),
  }),
]);

/** What the open device is asked: the sign-in waiting on it now. */
export const signInRequest = z.object({
  requestId: z.uuid(),
  /** Whole seconds before it ends unanswered. */
  secondsLeft: z.int().nonnegative(),
});

/** `auth.signInRequest.pending` → the sign-in this device is asked about, or none. */
export const pendingSignInRequestOutput = z.object({ request: signInRequest.nullable() });

export const answerSignInRequestInput = z.object({ requestId: z.uuid(), allow: z.boolean() });

/** `auth.signInRequest.answer` → whether the answer counted; false once the request was over. */
export const answerSignInRequestOutput = z.object({ counted: z.boolean() });

export type SignInWaitRefusal = z.infer<typeof signInWaitRefusal>;
export type SignInWaitOutput = z.infer<typeof signInWaitOutput>;
export type SignInRequest = z.infer<typeof signInRequest>;

export type AuthProvider = z.infer<typeof authProvider>;
export type Landing = z.infer<typeof landing>;
export type SessionOutput = z.infer<typeof sessionOutput>;
export type SignInWithProviderOutput = z.infer<typeof signInWithProviderOutput>;
