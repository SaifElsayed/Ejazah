# Phase 1 Contracts

**Feature**: `specs/002-identity/` · **Date**: 2026-10-17

The first product procedures, the two new ports, the public pages and the
changes to the kernel's contract. Every procedure here is additive-only from
the moment it is merged (R-API-9); every one is declared through a caller kind
with its input and output schema (T169) and, where public, its rate limit
(T170); every output is the fields its schema names and nothing the handler
happened to return (R-HONEST-4).

| Document                               | Contract                                                                                                                                                                                               |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [app-surface.md](./app-surface.md)     | The user surface: sign-in, onboarding, sessions, account, deletion, the teacher application, credentials, payout, the public configuration                                                             |
| [admin-surface.md](./admin-surface.md) | The administrator surface: sign-in with the second factor, applications, credentials, documents, teachers, admins, the audit log                                                                       |
| [ports.md](./ports.md)                 | The sign-in port and the email port, and the payment port's recipient operations as this phase calls them                                                                                              |
| [public-pages.md](./public-pages.md)   | The routes the API serves to a browser: the Terms, the deletion flow, the uploads route, the design assets                                                                                             |
| [kernel.md](./kernel.md)               | What changes in the kernel's contract: session resolution, the teacher kind's `admits`, the restricted-account rule, the admin public kind, the idempotency actor, the leak test, the R-MOBILE-13 gate |

## Conventions

- **Names.** Procedures are `namespace.verb` in camelCase; namespaces mirror
  the owning module (`auth`, `onboarding`, `account`, `teacher.application`,
  `teacher.credentials`, `teacher.payout`, `catalog.subjects`, `platform` on the
  user surface; `auth`, `applications`, `credentials`, `documents`, `teachers`,
  `users`, `admins`, `audit`, `home` on the administrator surface).
- **Errors.** One shape (`contracts/kernel.md` of Phase 0). The codes this phase
  adds, each a stable string: `UNAUTHENTICATED`, `FORBIDDEN`,
  `ACCOUNT_RESTRICTED` (with `status` in details), `EMAIL_IN_USE_BY_OTHER_METHOD`
  (with `method` in details: `google`, `apple` or `email`; no longer thrown since R1
  T207, 2026-12-13: a method is never disclosed, and the code stays defined for builds
  already out), `SIGN_IN_WAITING`, `SIGN_IN_DECLINED` and `SIGN_IN_IN_LESSON` (T285,
  2026-12-24: a proven sign-in the account's other device holds; app-surface.md), `SIGN_IN_FAILED`
  (one message for a wrong email or password), `CODE_INVALID` (wrong, expired or
  spent; one message), `ONBOARDING_TOKEN_INVALID`, `PASSWORD_WEAK` (too short,
  too long, or breached; one message), `ADMIN_SIGN_IN_FAILED` (wrong
  credentials or locked; one message, one timing), `MFA_REQUIRED`,
  `MFA_SETUP_REQUIRED`, `INVITE_INVALID` (an administrator's password-set link
  altered, expired, used, or for a disabled account; T066), `APPROVAL_BLOCKED` (with the blocking reasons in details:
  `call_not_recorded`, `credential_undecided`, `no_approved_credential`),
  `APPLICATION_INCOMPLETE`, `DOCUMENT_NOT_OWNED`, `CONFLICT`,
  `UPDATE_REQUIRED` (a build below the floor; T184).
  R1 adds, additively: a code request refused before `otp_resend_wait_seconds` is
  `RATE_LIMITED` with `details: [{ path: 'retryAfterSeconds', code: '<n>' }]` (T194),
  and for that wait alone `{ path: 'cause', code: 'resend_wait' }` beside it, alike for
  every address (T274),
  and `CODE_INVALID` carries the same detail from the last attempt on and while the
  lockout holds (T203), the whole seconds as text, as Phase 4's T062 shape; the three
  code requests answer `{ retryAfterSeconds }` (T194; the owner's R1 Q6 (a)); and
  `ACCOUNT_RESTRICTED` with `details: [{ path: 'terms', code: 'to_accept' }]` refuses
  everything but the procedures admitted while the Terms in force wait (T205).
- **Dates.** Instants cross the wire as ISO-8601 strings in UTC; a date of birth
  as a calendar date `YYYY-MM-DD`; nothing client-supplied is a timestamp
  (R-TIME-6).
- **Identifiers.** UUIDs as strings; a document id is the one `POST
/uploads/documents` returned and the caller owns.
- **Rate limits.** Every public procedure names its settings key; the keys of
  this phase are the four of Phase 0 plus `rate_limit_public_page`, `rate_limit_upload`, `rate_limit_token_refresh` and `rate_limit_provider_nonce`; T133 adds `rate_limit_provider_nonce_budget`, `rate_limit_admin_authentication` and `rate_limit_admin_authentication_budget`.
- **What is not here.** No discovery, profile, package, availability, booking,
  payment order, session, notification or certificate procedure; no procedure
  that returns another user's teacher data to a user (the first is Phase 2's).
