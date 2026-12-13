// T050: the address a code was sent to, between the screen that asked for it and the one that
// takes the code (EmailSignUp → Otp, ForgotPassword → ResetPassword), with the password EmailSignUp
// chose. It lives in memory only and goes nowhere else: not a route parameter, not the device's
// storage. R1 T194: with it, the instant a new code may be asked, from the request's answer.
interface Pending {
  readonly email: string;
  readonly password?: string;
  /** When a new code may be asked (`retryAfterSeconds` after the request), a UTC instant. */
  readonly nextCodeAt?: string;
}

let pending: Pending | null = null;

export function setPendingEmail(email: string, password?: string, nextCodeAt?: string): void {
  pending = {
    email,
    ...(password === undefined ? {} : { password }),
    ...(nextCodeAt === undefined ? {} : { nextCodeAt }),
  };
}

export function getPendingEmail(): Pending | null {
  return pending;
}

export function clearPendingEmail(): void {
  pending = null;
}
