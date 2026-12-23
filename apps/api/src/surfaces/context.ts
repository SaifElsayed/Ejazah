// T106: the request context, assembled on the server before any procedure runs (FR-046, R-GENDER-4,
// R-TIME-6, R-SEC-8; contracts/kernel.md "Request context").
//
// Every field comes from the server: identity, role, standing, gender and locale from the
// server-held session, the correlation identifier generated here, once per request. The factories
// take a session the server resolved and the process's logger, and nothing from the request but
// the client's address, so no client-supplied timestamp, identity, role or gender can be
// expressed, let alone trusted.
//
// ONE CORRELATION IDENTIFIER per request: generated here and handed to `requestLogger` (T100), so
// the context, every log record of the request and a reported error (T111) carry the same one.
//
// TWO CONTEXTS, because administrator and user authentication share no table, token or middleware
// (R-SEC-8): a user session yields an `AppContext`, an administrator session an `AdminContext`,
// and neither type is assignable to the other. The session is resolved by the resolver the HTTP
// application was built with (T017; specs/002-identity/contracts/kernel.md "Session resolution"):
// one call per request from the bearer token, standing read from the database every time, nothing
// cached across requests (FR-108). A resolver that yields null makes the request anonymous.
//
// THE SESSION CARRIES ONE ROLE AND THE ACCOUNT'S STANDING (T016, data-model §6): `role` replaced the
// `activeRoles` set (no procedure had read it, so the contract snapshot is unaffected),
// `accountStatus` is what the restricted-account rule reads, and a teacher's `teacher` block is what
// `teacherProcedure({ admits })` reads. The administrator session says whether this session's second
// factor was verified, which the administrator kind requires (FR-170).
//
// THE ADMINISTRATOR CONTEXT CARRIES WHAT AUDITING NEEDS (T108): the transactions of the process's
// client and the bound audit writer, so the administrator caller kind can run each call in one
// transaction and write its audit record there (FR-049). Both are handed in by the HTTP application,
// which `main.ts` builds with the admin module's writer.
//
// THE ADMINISTRATOR CONTEXT CARRIES THE ADMIN MODULE'S SERVICES (T067) through a port declared here,
// `AdminSurfaceServices`, in the contract's types: this file may not import `modules/admin`, not even
// a type (`boundaries/no-upward-admin-import`), so the admin module implements the port and `main.ts`
// binds it, as the audit writer is bound (owner's decision 2026-10-21 at the conflict check of B12b).
// A drift between the two fails the binding in `main.ts` at type-check time.
//
// BOTH CONTEXTS CARRY THE PROCESS'S RATE LIMITER (T170, T017): the caller kinds apply a procedure's
// declared limit from it, so a limit is declared on the procedure and never applied by hand. The
// administrator context gained it for `adminPublicProcedure`, the anonymous kind of that surface.
//
// BOTH CONTEXTS CARRY THE CLIENT'S ADDRESS (T017, kernel.md): the socket's peer, or, when
// `TRUSTED_PROXY` names the one proxy header to trust, that header's LAST hop — the one the trusted
// proxy appended, never the first, which the client writes itself. It is the subject of the
// anonymous paths that have no better one, and it reaches a log only reduced to its network
// (R-SEC-2: the logger does that for any address-named key).
//
// `RequesterGender` is minted here and nowhere else outside a spec file (R-GENDER-5): from the
// session's gender, never from input. A caller kind narrows this context; it never mints (T107).
//
// BOTH CONTEXTS CARRY THE REQUEST'S LIVE PUBLISHER (T063 of specs/004-sessions; research R-324,
// item 5): `live`, the request's own after-commit list over the process's bus, which the caller kind
// flushes once the call's work has committed and drops otherwise; the user context also carries the
// process's registry of open streams, `liveStreams`, which `live.events` opens a stream in. Both are
// the live channel `main.ts` hands the HTTP application; a context built without one carries a
// publisher that sends nowhere and no registry. The session's access-token expiry travels with the
// caller (`accessExpiresAt`), so a stream ends when the token it opened with does.
import { randomUUID } from 'node:crypto';
import type { SessionStatus } from '@ijazah/contracts';
import type {
  adminMeOutput,
  adminMfaRecoverOutput,
  adminMfaSetupBeginOutput,
  adminMfaSetupConfirmOutput,
  adminMfaVerifyOutput,
  adminCredentialCorrection,
  applicationsApproveInput,
  applicationsBanInput,
  applicationsGetOutput,
  applicationsListInput,
  applicationsListOutput,
  applicationsRecordCallInput,
  applicationsRejectInput,
  applicationsRequestInfoInput,
  documentsAcceptInput,
  documentsLinkOutput,
  documentsRequestAnotherInput,
  adminCredentialsApproveInput,
  adminCredentialsCorrectInput,
  adminCredentialsGetOutput,
  adminCredentialsListInput,
  adminCredentialsListOutput,
  adminCredentialsRejectInput,
  adminCredentialsRequestDocumentInput,
  adminCredentialsRiwayatOutput,
  adminCredentialTranscription,
  adminRecoveryCodesOutput,
  adminSignInOutput,
  adminsAddInput,
  adminsAddOutput,
  adminsListInput,
  adminsListOutput,
  auditGetOutput,
  auditListInput,
  auditListOutput,
  // T060.
  casesDecideComplaintInput,
  casesDecideComplaintOutput,
  casesDismissInput,
  casesDismissOutput,
  casesGetInput,
  casesGetOutput,
  casesListInput,
  casesListOutput,
  casesOpenManualInput,
  casesOpenManualOutput,
  casesResolveInput,
  casesResolveOutput,
  homeSummaryOutput,
  outagesListInput,
  outagesListOutput,
  outagesRecordInput,
  outagesRecordOutput,
  paymentsGetOutput,
  paymentsListInput,
  paymentsListOutput,
  sessionsCancelInput,
  sessionsCancelOutput,
  sessionsMonitorGetInput,
  sessionsMonitorGetOutput,
  sessionsMonitorListInput,
  sessionsMonitorListOutput,
  sessionsReviewGetInput,
  sessionsReviewGetOutput,
  sessionsReviewListInput,
  sessionsReviewListOutput,
  sessionsReviewResolveInput,
  sessionsReviewResolveOutput,
  disputesGetInput,
  disputesGetOutput,
  disputesListInput,
  disputesListOutput,
  disputesResolveInput,
  disputesResolveOutput,
  sessionsReviewReviseInput,
  sessionsReviewReviseOutput,
  disputesReviseInput,
  disputesReviseOutput,
  // T040 of specs/004-sessions: a deleted party's held files.
  disputesHeldFilesInput,
  disputesHeldFilesOutput,
  disputesHeldFileLinkInput,
  disputesHeldFileLinkOutput,
  disputesChatFileLinkInput,
  disputesChatFileLinkOutput,
  disputesChatInput,
  disputesChatOutput,
  // T061.
  sessionsRestoreInput,
  sessionsRestoreOutput,
  // T058.
  usersGetInput,
  usersGetOutput,
  usersListInput,
  usersListOutput,
  // T081 of specs/004-sessions: an administrator's deletion at the owner's request.
  usersDeleteInput,
  // T004 of specs/005-certification: an administrator sets a student's certificate name.
  usersSetCertificateNameInput,
  // R1 T206: an administrator cancels a pending deletion.
  usersCancelDeletionInput,
  // R1 T207: an administrator removes a linked sign-in.
  usersPhotoLinkInput,
  usersPhotoLinkOutput,
  usersRemovePhotoInput,
  usersSignOutEverywhereInput,
  usersRemoveSignInIdentityInput,
  // T070.
  enrollmentsReleaseSlotInput,
  enrollmentsReleaseSlotOutput,
  // 006:T041 (B-MW lane e1): an administrator's cancel and return of a time request.
  enrollmentsCancelTimeRequestInput,
  enrollmentsReturnTimeRequestInput,
  enrollmentsTimeRequestActionOutput,
  // 006:T045 (B-MW lane g): the administrator's read of an enrollment's times and requests.
  enrollmentsTimeRequestsInput,
  enrollmentsTimeRequestsOutput,
  // T072.
  banLiftEnrollment,
  // T077 of specs/004-sessions: a deleted teacher's kept data.
  teachersKeptDocumentLinkInput,
  teachersKeptDocumentLinkOutput,
  teachersKeptSignatureLinkInput,
  teachersKeptSignatureLinkOutput,
  teachersKeptEraseDateInput,
  teachersKeptEraseNowInput,
  // T082 of specs/004-sessions: an administrator's direct end of an enrollment.
  sessionsEndEnrollmentInput,
  sessionsEndEnrollmentOutput,
  // 005:T007 (B46, Q-C2 (a)): the administrators' review of an ijazah request.
  adminIjazahRequestsApproveInput,
  adminIjazahRequestsApproveOutput,
  adminIjazahRequestsGetInput,
  adminIjazahRequestsGetOutput,
  adminIjazahRequestsListInput,
  adminIjazahRequestsListOutput,
  adminIjazahRequestsRejectInput,
  // 005:T010 (B46, Q-E1 (a)): an administrator's ijazahs, their revocation and the bar.
  adminIjazahBarInput,
  adminIjazahsGetInput,
  adminIjazahsGetOutput,
  adminIjazahsListInput,
  adminIjazahsListOutput,
  adminIjazahsRevokeInput,
  // 005:T032 (B46): the sign-off and the re-render.
  adminIjazahsRerenderInput,
  adminIjazahsSignOffInput,
  // 005:T022 (B49, Q-P2 (b)): the barred list.
  adminIjazahsBarredInput,
  adminIjazahsBarredOutput,
  // 005:T013 to T015 (B47): the administrators' gender flags, the correction and the fraud ban.
  adminGenderFlagsCorrectInput,
  adminGenderFlagsDismissInput,
  adminGenderFlagsFraudBanInput,
  adminGenderFlagsGetInput,
  adminGenderFlagsGetOutput,
  adminGenderFlagsListInput,
  adminGenderFlagsListOutput,
  adminGenderFlagsRaiseInput,
  // 005:T024 (B49): the settings page's list and change.
  adminSettingsListOutput,
  adminSettingsUpdateInput,
  adminSettingsUpdateOutput,
} from '@ijazah/contracts/admin';
import type { z } from 'zod';
import type { AuditSnapshot, AuditWriter } from '../platform/audit/audit-writer.js';
import type { Transaction } from '../platform/db/prisma.repository.js';
import type { Transactions } from '../platform/db/transaction.repository.js';
// 002:T184 (R3): the build the phone sent, which the app kinds admit first.
import type { AppBuild } from '../platform/guards/app-build.guard.js';
import type { RateLimiter } from '../platform/guards/rate-limit.guard.js';
import { DEFAULT_LOCALE, type Locale } from '../platform/http/locale.js';
import type { Gender, RequesterGender } from '../platform/guards/requester-gender.js';
import type { LiveBus } from '../platform/live/live-bus.js';
import { type LivePublisher, RequestLive, unboundBus } from '../platform/live/live-publisher.js';
import type { LiveRegistry } from '../platform/live/live-registry.js';
import { type Logger, requestLogger } from '../platform/logging/logger.js';
import type { SettingsReader } from '../platform/settings/settings-reader.js';
import type { BookingServices, DiscoveryServices } from '../modules/booking/index.js';
// 006:T008 of specs/006-programme (Q-7 (a)): booking's `programmes.decide`.
import type { ProgrammeDecisions } from '../modules/booking/index.js';
// 006:T018 of specs/006-programme: booking's `programmes.queue` and `programmes.get`.
import type { ProgrammeAdminReads } from '../modules/booking/index.js';
// 006:T025 and T026 of specs/006-programme (B-FA; SRS DEC-115): booking's `freeOffers` (admin) and
// `booking.assessment` (the student's free booking and status).
import type { FreeAssessmentServices, FreeOfferAdmin } from '../modules/booking/index.js';
// 006:T028 of specs/006-programme (B-FA; SRS DEC-116): booking's `booking.programme.bookAgain`.
import type { BookAgainServices } from '../modules/booking/index.js';
import type { CatalogServices, SubjectsReader } from '../modules/catalog/index.js';
// T037 of specs/004-sessions.
import type { ChatServices } from '../modules/chat/index.js';
// R3 004:T094 (SRS DEC-137, FR-ADMIN-4 as amended): the administrator's reads and lift of a chat block.
import type { ChatBlockAdministration } from '../modules/chat/index.js';
// T006 of specs/005-certification (the owner's Q-A2 (a)): the ijazah request's services.
import type { CertificationServices } from '../modules/certification/index.js';
import type { IdentityServices } from '../modules/identity/index.js';
// 005:T011 (B47): `reports.create` and the administrators' `reports.*`, the moderation module's.
import type { AdminReports, ModerationServices } from '../modules/moderation/index.js';
import type { TeacherProfileServices } from '../modules/identity/index.js';
import type { CheckoutServices } from '../modules/payments/index.js';
// 003:T105: the teacher's «مستحقاتي» and the administrators' «تحويلات المعلمين», payments'.
// 005:T029: the notification centre.
import type { NotificationCentre } from '../modules/notifications/index.js';
import type { AdminPayouts, TeacherDues } from '../modules/payments/index.js';
// 006:T055 of specs/006-programme (SRS DEC-149): pricing's `exchangeRates`.
// 006:T056 (SRS DEC-147): the country a request claims, and pricing's `pricingCountries`.
import type {
  CountryClaim,
  DiscountAdministration,
  ExchangeRatesAdmin,
  PricingCountriesAdmin,
} from '../modules/pricing/index.js';
// 003:T110: `payments.caseAmount`, what a compensation case that closes an enrollment shows.
import type { paymentsCaseAmountOutput } from '@ijazah/contracts/admin';
import type { SessionsServices } from '../modules/sessions/index.js';
// 004:T090 (R3; the owner's B1 (a1) of 2026-12-14): an administrator's withdrawal and return of a
// move request.
import type { MoveRequestsAdmin } from '../modules/sessions/index.js';
import type { VerificationServices } from '../modules/verification/index.js';

// The request's language and the client's address are the kernel's (`platform/http/`, PR #79
// review, finding 1: `platform` depends on nothing above it); they are re-exported here for the
// surfaces and the application, which read them through the context.
export {
  bearerOf,
  clientAddressOf,
  type PeerSource,
  UNKNOWN_CLIENT_ADDRESS,
} from '../platform/http/client-address.js';
export { DEFAULT_LOCALE, type Locale } from '../platform/http/locale.js';

/** The roles a user may hold (ERD §2, `user_roles.role`); one per account (ADR 0016 D3). */
export type Role = 'student' | 'teacher';

/** The account's standing (ERD §2, `users.account_status`). */
export type AccountStatus = 'active' | 'suspended' | 'verification_required' | 'banned';

/** ERD §2, `teacher_profiles.verification_status`. */
export type TeacherVerificationStatus =
  'pending' | 'approved' | 'rejected' | 'suspended' | 'banned' | 'revoked';

/** ERD §2, `teacher_profiles.application_status` (data-model §3). */
export type TeacherApplicationStatus =
  'in_review' | 'needs_document' | 'rejected' | 'banned' | 'approved';

/** What the session reads of a teacher's profile, for the teacher kind's `admits` (R-106). */
export interface TeacherStanding {
  readonly verificationStatus: TeacherVerificationStatus;
  /** Whether the payout account is verified: `payout_verified_at` is set. */
  readonly payoutVerified: boolean;
  readonly applicationStatus: TeacherApplicationStatus;
}

/** What a server-held user session records about its holder (data-model §6). */
export interface UserSession {
  readonly userId: string;
  readonly sessionId: string;
  readonly role: Role;
  readonly gender: Gender;
  readonly preferredLanguage: Locale;
  readonly accountStatus: AccountStatus;
  /** R1 T206: a confirmed deletion waiting for its erasure; absent otherwise. */
  readonly pendingDeletion?: { readonly erasesAt: string };
  /** Present for a teacher-role holder: the standing the teacher kind narrows by. */
  readonly teacher?: TeacherStanding;
  /**
   * When the access token this request came with expires (T063): identity's resolver always says;
   * a live stream ends then, and is not opened for a session that does not say.
   */
  readonly accessExpiresAt?: Date;
}

/** What a server-held administrator session records. A different principal, not a user role. */
export interface AdminSession {
  readonly adminId: string;
  /** The session the bearer names, so `auth.signOut` ends this one (T061, T066). */
  readonly sessionId: string;
  /** Whether the second factor was verified on this session (`mfa_verified_at` set, FR-170). */
  readonly mfaVerified: boolean;
}

/** The authenticated user making the request. */
export interface UserCaller {
  readonly userId: string;
  readonly sessionId: string;
  readonly role: Role;
  readonly accountStatus: AccountStatus;
  /** R1 T206: the pending deletion, as the session says; the same lock reads it. */
  readonly pendingDeletion?: { readonly erasesAt: string };
  readonly gender: RequesterGender;
  readonly teacher?: TeacherStanding;
  /** When the access token this request came with expires (T063), as the session says. */
  readonly accessExpiresAt?: Date;
}

/** The authenticated administrator making the request. */
export interface AdministratorCaller {
  readonly adminId: string;
  readonly sessionId: string;
  readonly mfaVerified: boolean;
}

/**
 * Resolves the session a bearer token points at, or null: a bad, expired or revoked token is an
 * anonymous request, never a throw (kernel.md "Session resolution"). The identity module's and the
 * admin module's public entries provide the two; `main.ts` hands them to the HTTP application.
 */
export type SessionResolver<TSession> = (bearer: string) => Promise<TSession | null>;

export interface SessionResolvers {
  readonly user: SessionResolver<UserSession>;
  readonly admin: SessionResolver<AdminSession>;
}

/**
 * What a user-surface procedure reads beyond its caller (T038): bound once by `main.ts` and
 * carried by every request, so a router stays a static value the contract snapshot reads. A member
 * joins here with the task whose procedure first reads it.
 */
export interface AppServices {
  /** Every operational number a procedure reads (FR-034). */
  readonly settings: SettingsReader;
  /**
   * `platform.publicConfig`: the support address from the configuration (FR-145), and (003:T109,
   * track 2) the payment mode, which `main.ts` always sets from `PAYMENT_MODE`; a surface that never
   * answers `platform.publicConfig` may leave it out, and the procedure then fails closed.
   */
  readonly publicConfig: {
    readonly supportEmail: string;
    readonly paymentMode?: 'test' | 'live';
  };
  /** `catalog.subjects.list`: the catalog module's subjects read (FR-182). */
  readonly subjects: SubjectsReader;
  /** `auth.*`, `onboarding.*` and `account.*`: the identity module's services (T048, T049). */
  readonly identity: IdentityServices;
  /** `teacher.application.*` and `teacher.credentials.*`: the verification module's services (T056, T057). */
  readonly verification: VerificationServices;
  /**
   * `teacher.packages.*` and `teacher.slots.*`: the catalog module's services (T020), built over the
   * `CatalogUse` port `main.ts` binds to booking's entry (R-207); T018 and T019 fill it.
   */
  readonly catalog: CatalogServices;
  /** `teacher.profile.*`: the identity module's profile service (T017, FR-310). */
  readonly teacherProfile: TeacherProfileServices;
  /**
   * `discovery.*`: catalog's cards composed with booking's nearest free slot on booking's router
   * (T026, R-205).
   */
  readonly discovery: DiscoveryServices;
  /**
   * `booking.*`: the booking sheet's slots on booking's router (T032, R-205); `enrollments.*`,
   * `teacher.students.*` and `teacher.today`, the lists on booking's routers (T049).
   */
  readonly booking: BookingServices;
  /** `checkout.*`: the payments module's checkout over booking's holds and enrollments (T036, R-208). */
  readonly checkout: CheckoutServices;
  /** `sessions.get` and `sessions.join`: the sessions module's services (T011 of specs/004-sessions). */
  readonly sessions: SessionsServices;
  /** T037 of specs/004-sessions: `chat.list` and `chat.send`, the chat module's services. */
  readonly chat: ChatServices;
  /**
   * T006 of specs/005-certification (the owner's Q-A2 (a)): `teacher.ijazahRequests.*`, the
   * certification module's request service, built once by `main.ts`.
   */
  readonly certification: CertificationServices;
  /**
   * 005:T011 (B47; FR-611, R-408): `reports.create`, the moderation module's report service, built
   * once by `main.ts` over the `Pairings` it binds to sessions' and booking's entries.
   */
  readonly moderation: ModerationServices;
  /**
   * 003:T105 (SRS DEC-89): `teacher.dues.get`, the teacher's own releases, payments' read on a
   * transaction of its own, which `main.ts` always sets; a surface built without it (the specs'
   * fixtures) leaves it out, and the procedure then fails closed (003:T109's `paymentMode` precedent).
   */
  readonly teacherDues?: TeacherDues;
  /**
   * 005:T029 (SRS DEC-142): `notifications.*`, the notification centre, which `main.ts` always sets; a
   * surface built without it leaves it out, and the procedures then fail closed (`teacherDues`'
   * precedent).
   */
  readonly notifications?: NotificationCentre;
  /**
   * 006:T026 (B-FA; SRS DEC-115; FR-738 to FR-745): `booking.assessment.bookFree` and `.freeStatus`,
   * booking's, which `main.ts` always sets; a surface built without it (the specs' fixtures) leaves
   * it out, and the procedures then fail closed (`teacherDues`' precedent).
   */
  readonly freeAssessment?: FreeAssessmentServices;
  /**
   * 006:T028 (B-FA; SRS DEC-116; FR-761): `booking.programme.bookAgain`, booking's, which `main.ts`
   * always sets; a surface built without it leaves it out, and the procedure then fails closed.
   */
  readonly bookAgain?: BookAgainServices;
}

/** The context of the user surface. `caller` is null for an anonymous request. */
export interface AppContext {
  /** Which surface this is; never 'admin', so an administrator context cannot stand in (T162, R-SEC-8). */
  readonly surface: 'app';
  readonly caller: UserCaller | null;
  readonly locale: Locale;
  readonly correlationId: string;
  readonly log: Logger;
  /** The process's limiter, which the caller kinds apply a declared rate limit from (T170). */
  readonly rateLimiter: RateLimiter;
  /** The client's address as `clientAddressOf` read it; a subject for anonymous limits, never logged whole. */
  readonly clientAddress: string;
  /** The services the surface's procedures read (T038). */
  readonly services: AppServices;
  /** The request's after-commit live events, flushed by the caller kind (T063). */
  readonly live: RequestLive;
  /** The process's open streams, which `live.events` opens one in; null without a channel (T063). */
  readonly liveStreams: LiveRegistry | null;
  /**
   * 002:T184 (R3, DEC-99): the build number of `x-app-build` as `readAppBuild` read it; null with no
   * header. Only this surface reads it: the administrator surface never does.
   */
  readonly appBuild: AppBuild;
  /**
   * 006:T056 (SRS DEC-147; ADR 0031 D3): the country `x-pricing-country` claims, as
   * `readCountryClaim` read it; null with none. A claim of this request alone: never logged, never
   * kept on a row of the user.
   */
  readonly countryClaim: CountryClaim | null;
}

/** The process's live channel (T063): the bus a request's events go out on, and its streams. */
export interface LiveChannel {
  readonly bus: LiveBus;
  readonly registry: LiveRegistry;
}

/** What the administrator caller kind needs to audit every call (T108). */
export interface Administration {
  /** Opens the one transaction each administrative call runs in. */
  readonly transactions: Transactions;
  /** Writes the call's audit records on that transaction; the admin module's, bound in main.ts. */
  readonly auditWriter: AuditWriter;
}

/** What a service answers: the value its procedure's output schema parses. */
type Answer<TSchema extends z.ZodType> = Promise<z.input<TSchema>>;

/** What an action moved, as its audit entry's `before` and `after` hold it (T116). */
type Move = Promise<{ readonly before: AuditSnapshot; readonly after: AuditSnapshot }>;

/**
 * T072 of specs/004-sessions: a ban's or a revocation's lift, keyed through `runOn` on the call's
 * transaction; its move carries each enrollment's result for the audit entry and the answer.
 */
type KeyedLift = (
  tx: Transaction,
  actorId: string,
  request: {
    readonly scope: 'students.liftBan' | 'teachers.liftBan' | 'teachers.liftRevocation';
    readonly userId: string;
    readonly reason: string;
    readonly idempotencyKey: string;
  },
) => Promise<{
  readonly move: {
    readonly before: AuditSnapshot;
    readonly after: AuditSnapshot;
    readonly enrollments: readonly z.input<typeof banLiftEnrollment>[];
  };
  readonly replayed: boolean;
}>;

/**
 * The admin module's services as the administrator surface's procedures call them (T067): the port
 * this file declares and `modules/admin` implements, bound once by `main.ts`. Each administrator
 * kind's call hands in its own transaction (`tx`) and, where the action is someone's, the acting
 * administrator from the session, never from the input.
 */
export interface AdminSurfaceServices {
  /** The sign-in, the second factor and the password-set link: the anonymous kind's (FR-170 to FR-172). */
  readonly auth: {
    signIn(email: string, password: string): Answer<typeof adminSignInOutput>;
    verifyMfa(sessionToken: string, code: string): Answer<typeof adminMfaVerifyOutput>;
    recover(sessionToken: string, recoveryCode: string): Answer<typeof adminMfaRecoverOutput>;
    beginSetup(sessionToken: string): Answer<typeof adminMfaSetupBeginOutput>;
    confirmSetup(sessionToken: string, code: string): Answer<typeof adminMfaSetupConfirmOutput>;
    setPassword(inviteToken: string, password: string): Promise<void>;
  };
  /** `auth.signOut`: ends the one session the request came on (T061). */
  readonly sessions: {
    signOut(sessionId: string, tx: Transaction): Promise<void>;
  };
  /** `auth.me` and the admins page (FR-173, FR-174). */
  readonly admins: {
    me(tx: Transaction, adminId: string): Answer<typeof adminMeOutput>;
    list(
      tx: Transaction,
      readerId: string,
      query: z.output<typeof adminsListInput>,
    ): Answer<typeof adminsListOutput>;
    add(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminsAddInput>,
    ): Answer<typeof adminsAddOutput>;
    disable(tx: Transaction, actorId: string, adminId: string, code?: string): Promise<void>;
    reinvite(
      tx: Transaction,
      actorId: string,
      adminId: string,
      code: string,
    ): Promise<{ readonly passwordSet: boolean }>;
    resetMfa(tx: Transaction, actorId: string, adminId: string, code?: string): Promise<void>;
    regenerateRecoveryCodes(
      tx: Transaction,
      adminId: string,
      code: string,
    ): Answer<typeof adminRecoveryCodesOutput>;
  };
  /** The audit log page and the home (FR-176, FR-181; T065). */
  readonly audit: {
    list(tx: Transaction, query: z.output<typeof auditListInput>): Answer<typeof auditListOutput>;
    get(tx: Transaction, entryId: string): Answer<typeof auditGetOutput>;
  };
  readonly home: {
    summary(tx: Transaction): Answer<typeof homeSummaryOutput>;
  };
  /**
   * The credential review (FR-163, FR-164; T069), the catalog module's, composed into the admin
   * module's services. Approval answers the transcription and a correction the transcription before
   * and after, for the call's audit entry; a request for another document the application it set
   * waiting on the applicant, if any (T155).
   */
  readonly credentials: {
    list(
      tx: Transaction,
      query: z.output<typeof adminCredentialsListInput>,
    ): Answer<typeof adminCredentialsListOutput>;
    get(tx: Transaction, credentialId: string): Answer<typeof adminCredentialsGetOutput>;
    approve(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminCredentialsApproveInput>,
    ): Promise<{
      readonly before: AuditSnapshot;
      readonly after: z.input<typeof adminCredentialTranscription>;
    }>;
    reject(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminCredentialsRejectInput>,
    ): Promise<void>;
    requestDocument(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminCredentialsRequestDocumentInput>,
    ): Promise<{ readonly before?: AuditSnapshot; readonly after?: AuditSnapshot }>;
    correct(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminCredentialsCorrectInput>,
    ): Answer<typeof adminCredentialCorrection>;
    /** 002:T209 (R3): the seeded riwayat list, for the approval's and the correction's choice. */
    riwayat(tx: Transaction): Answer<typeof adminCredentialsRiwayatOutput>;
  };
  /**
   * The verification queue (FR-160 to FR-162; T068), the verification module's. An approval answers
   * the subjects it granted, for the call's audit entry.
   */
  readonly applications: {
    list(
      tx: Transaction,
      query: z.output<typeof applicationsListInput>,
    ): Answer<typeof applicationsListOutput>;
    get(tx: Transaction, teacherUserId: string): Answer<typeof applicationsGetOutput>;
    recordCall(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof applicationsRecordCallInput>,
    ): Move;
    approve(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof applicationsApproveInput>,
    ): Promise<{
      readonly before: AuditSnapshot;
      readonly after: AuditSnapshot;
      readonly subjectIds: string[];
    }>;
    reject(tx: Transaction, actorId: string, input: z.output<typeof applicationsRejectInput>): Move;
    requestInfo(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof applicationsRequestInfoInput>,
    ): Move;
    ban(tx: Transaction, actorId: string, input: z.output<typeof applicationsBanInput>): Move;
  };
  /** The document viewer and the identity requests (FR-160, FR-166; T068), the verification module's. */
  readonly documents: {
    link(tx: Transaction, actorId: string, documentId: string): Answer<typeof documentsLinkOutput>;
    requireIdentity(
      tx: Transaction,
      actorId: string,
      input: { readonly userId: string; readonly reason: string },
    ): Promise<{ readonly requestId: string }>;
    accept(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof documentsAcceptInput>,
    ): Promise<unknown>;
    requestAnother(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof documentsRequestAnotherInput>,
    ): Promise<{ readonly requestId: string; readonly documentId: string }>;
  };
  /**
   * The payments monitor (FR-400 to FR-402; T052), the payments module's: two reads on the call's
   * transaction, and nothing written but the call's audit entry (FR-401).
   */
  readonly payments: {
    list(
      tx: Transaction,
      query: z.output<typeof paymentsListInput>,
    ): Answer<typeof paymentsListOutput>;
    get(tx: Transaction, paymentId: string): Answer<typeof paymentsGetOutput>;
    // 003:T110 (ADR 0025 D4): the case's amount, a third read on the call's transaction.
    caseAmount(tx: Transaction, caseId: string): Answer<typeof paymentsCaseAmountOutput>;
  };
  /** An approved teacher's standing (FR-165; T068), the identity module's. */
  readonly teachers: {
    suspend(tx: Transaction, actorId: string, teacherUserId: string): Move;
    revokeApproval(tx: Transaction, actorId: string, teacherUserId: string, reason: string): Move;
    ban(tx: Transaction, actorId: string, teacherUserId: string): Move;
    reinstate(tx: Transaction, actorId: string, teacherUserId: string): Move;
    /** T072: `teachers.liftBan` and `teachers.liftRevocation`. */
    keyedLift: KeyedLift;
    /** T077: `teachers.keptData.*`, verification's kept-data service. */
    keptData: {
      documentLink(
        tx: Transaction,
        actorId: string,
        input: z.output<typeof teachersKeptDocumentLinkInput>,
      ): Answer<typeof teachersKeptDocumentLinkOutput>;
      // 005:T031 (B47, Q-D2 (a)): the kept signature, one signed link per press, with a reason.
      signatureLink(
        tx: Transaction,
        actorId: string,
        input: z.output<typeof teachersKeptSignatureLinkInput>,
      ): Answer<typeof teachersKeptSignatureLinkOutput>;
      setEraseDate(
        tx: Transaction,
        actorId: string,
        input: z.output<typeof teachersKeptEraseDateInput>,
      ): Promise<{
        readonly before: string | null;
        readonly after: string | null;
        readonly replayed: boolean;
      }>;
      eraseNow(
        tx: Transaction,
        actorId: string,
        input: z.output<typeof teachersKeptEraseNowInput>,
      ): Promise<{
        readonly documents: number;
        readonly payout: boolean;
        readonly replayed: boolean;
      }>;
    };
  };
  /** A student's standing (FR-421, FR-486; T005 of specs/004-sessions), the identity module's. */
  readonly students: {
    suspendStudent(tx: Transaction, actorId: string, userId: string): Move;
    banStudent(tx: Transaction, actorId: string, userId: string): Move;
    reinstateStudent(tx: Transaction, actorId: string, userId: string): Move;
    /** T072: `students.liftBan`. */
    keyedLift: KeyedLift;
  };
  /**
   * The provider outage windows (FR-445, R-307; T016 of specs/004-sessions), the sessions module's,
   * composed by the admin module: a window recorded on the call's transaction with its sessions'
   * reclassification, and a page of the windows recorded.
   */
  readonly outages: {
    record(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof outagesRecordInput>,
    ): Answer<typeof outagesRecordOutput>;
    list(
      tx: Transaction,
      input: z.output<typeof outagesListInput>,
    ): Answer<typeof outagesListOutput>;
  };
  /**
   * An administrator's cancellation of a session not yet settled (FR-460; T023 of
   * specs/004-sessions), the sessions module's, composed by the admin module: the session
   * `cancelled_by_admin` on the call's transaction under the enrollment's and the session's locks,
   * its enrollment's `admin_cancellation` case opened or joined.
   */
  readonly sessionCancel: {
    cancel(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof sessionsCancelInput>,
    ): Answer<typeof sessionsCancelOutput>;
  };
  /**
   * The enrollment and session monitor (FR-479; T024 of specs/004-sessions), the sessions module's,
   * composed by the admin module: two reads on the call's transaction, nothing written but the
   * call's audit entry.
   */
  readonly monitor: {
    list(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof sessionsMonitorListInput>,
    ): Answer<typeof sessionsMonitorListOutput>;
    get(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof sessionsMonitorGetInput>,
    ): Answer<typeof sessionsMonitorGetOutput>;
  };
  /**
   * The compensation-case queue (FR-478, FR-422; T035 and T036 of specs/004-sessions), the sessions
   * module's, composed by the admin module: two reads and the two closings on the call's
   * transaction, a `student_suspended` case's closing carrying its effect (T036).
   */
  readonly cases: {
    list(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof casesListInput>,
    ): Answer<typeof casesListOutput>;
    get(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof casesGetInput>,
    ): Answer<typeof casesGetOutput>;
    resolve(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof casesResolveInput>,
    ): Answer<typeof casesResolveOutput>;
    dismiss(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof casesDismissInput>,
    ): Answer<typeof casesDismissOutput>;
    /**
     * T064: an administrator's manual case, keyed on the call's transaction; whether the answer
     * was replayed from its key's row, for the kind to record no second entry.
     */
    openManual(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof casesOpenManualInput>,
    ): Promise<{
      readonly answer: z.input<typeof casesOpenManualOutput>;
      readonly replayed: boolean;
    }>;
    // T060: an open complaint of a teacher's absence decided on the call's transaction.
    decideComplaint(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof casesDecideComplaintInput>,
    ): Answer<typeof casesDecideComplaintOutput>;
  };
  /**
   * The review queue (FR-446, FR-450, FR-477; T033 of specs/004-sessions), the sessions module's,
   * composed by the admin module: the queue and a session's telemetry read, and an outcome written
   * on the call's transaction under the enrollment's and the session's locks.
   */
  readonly review: {
    list(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof sessionsReviewListInput>,
    ): Answer<typeof sessionsReviewListOutput>;
    get(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof sessionsReviewGetInput>,
    ): Answer<typeof sessionsReviewGetOutput>;
    resolve(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof sessionsReviewResolveInput>,
    ): Promise<{
      readonly answer: z.input<typeof sessionsReviewResolveOutput>;
      /** 002:T219: the status it found, for the audit entry; no caller reads it. */
      readonly previousStatus: SessionStatus;
    }>;
    /** T059: the correction, keyed on the call's transaction; `replayed` from the key's row. */
    revise(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof sessionsReviewReviseInput>,
      // 003:T131 (Q-s2-3 (a)): the request's after-commit list, for a withdrawn make-up's signals.
      live?: LivePublisher,
    ): Promise<{
      readonly outcome: z.input<typeof sessionsReviewReviseOutput>;
      readonly replayed: boolean;
    }>;
  };
  /**
   * The disputes queue and its resolution (FR-421, FR-474 to FR-476; T034 of specs/004-sessions),
   * the sessions module's over moderation's rows, composed by the admin module with identity's
   * standing for a `party_*` ruling.
   */
  readonly disputes: {
    list(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof disputesListInput>,
    ): Answer<typeof disputesListOutput>;
    get(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof disputesGetInput>,
    ): Answer<typeof disputesGetOutput>;
    resolve(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof disputesResolveInput>,
      // 003:T131 (Q-s2-3 (a)).
      live?: LivePublisher,
    ): Answer<typeof disputesResolveOutput>;
    /** T059: a ruling's revision, keyed on the call's transaction; `replayed` from the key's row. */
    revise(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof disputesReviseInput>,
      // 003:T131 (Q-s2-3 (a)).
      live?: LivePublisher,
    ): Promise<{
      readonly outcome: z.input<typeof disputesReviseOutput>;
      readonly replayed: boolean;
    }>;
    /** T040: a deleted party's held files inside the open matter, metadata only (FR-487, R-327). */
    heldFiles(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof disputesHeldFilesInput>,
    ): Answer<typeof disputesHeldFilesOutput>;
    /** T040: one signed link to one of them, per press. */
    heldFileLink(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof disputesHeldFileLinkInput>,
    ): Answer<typeof disputesHeldFileLinkOutput>;
    /** T040: a page of the enrollment's chat inside the open matter, and its enrollment. */
    chat(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof disputesChatInput>,
    ): Promise<{
      readonly enrollmentId: string;
      readonly page: z.input<typeof disputesChatOutput>;
    }>;
    /** T088: one signed link to a message's file inside the open matter, and its enrollment. */
    chatFileLink(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof disputesChatFileLinkInput>,
    ): Promise<{
      readonly enrollmentId: string;
      readonly link: z.input<typeof disputesChatFileLinkOutput>;
    }>;
  };
  /**
   * T061 of specs/004-sessions (FR-454, FR-455): an administrator's restore, the sessions module's,
   * keyed on the call's transaction; `replayed` from the key's row.
   */
  readonly restore: {
    restore(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof sessionsRestoreInput>,
    ): Promise<{
      readonly answer: z.input<typeof sessionsRestoreOutput>;
      readonly replayed: boolean;
    }>;
  };
  /**
   * T058 of specs/004-sessions (FR-481, FR-459; SRS FR-ADMIN-4): the user directory, the
   * verification module's over identity's and sessions' entries, composed by the admin module: two
   * reads on the call's transaction, nothing written but the call's audit entry.
   */
  readonly users: {
    list(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof usersListInput>,
    ): Answer<typeof usersListOutput>;
    get(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof usersGetInput>,
    ): Answer<typeof usersGetOutput>;
    /** T081 (FR-512): `users.delete`, identity's deletion keyed on the call's transaction. ⚠️ Irreversible. */
    delete(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof usersDeleteInput>,
    ): Promise<{ readonly replayed: boolean }>;
    /**
     * T004 of specs/005-certification (FR-602): `users.setCertificateName`, identity's service keyed
     * on the call's transaction; the student's requests awaiting the name are released on it.
     */
    setCertificateName(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof usersSetCertificateNameInput>,
    ): Promise<{ readonly replayed: boolean }>;
    /** R1 T206 (SRS DEC-136): `users.cancelDeletion`, identity's cancel keyed on the call's transaction. */
    cancelDeletion(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof usersCancelDeletionInput>,
    ): Promise<{ readonly replayed: boolean }>;
    /**
     * R1 T207 (the owner's Q4 of 2026-12-13): `users.removeSignInIdentity`, identity's removal keyed
     * on the call's transaction; what it removed, for the audit.
     */
    removeSignInIdentity(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof usersRemoveSignInIdentityInput>,
    ): Promise<{
      readonly replayed: boolean;
      readonly removed: { readonly provider: 'google' | 'apple'; readonly linkedAt: string };
    }>;
    /** L3-2: `users.photoLink`, one short-lived link to the person's profile photo, identity's. */
    photoLink(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof usersPhotoLinkInput>,
    ): Answer<typeof usersPhotoLinkOutput>;
    /** L3-2: `users.removePhoto`, identity's removal keyed on the call's transaction. */
    removePhoto(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof usersRemovePhotoInput>,
    ): Promise<{ readonly replayed: boolean }>;
    /** 002:T285 (SRS FR-ADMIN-23): `users.signOutEverywhere`, identity's, keyed on the call's transaction. */
    signOutEverywhere(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof usersSignOutEverywhereInput>,
    ): Promise<{ readonly replayed: boolean }>;
  };
  /** T070 of specs/004-sessions: an administrator releases a held slot (`enrollments.releaseSlot`). */
  readonly enrollments: {
    releaseSlot(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof enrollmentsReleaseSlotInput>,
    ): Promise<{
      readonly answer: z.input<typeof enrollmentsReleaseSlotOutput>;
      readonly replayed: boolean;
    }>;
  };
  // 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-125; owner-decisions §C3 23): an
  // administrator cancels an open time request or returns a closed one to its sender's count, keyed on
  // the call's transaction (`enrollments.cancelTimeRequest`, `.returnTimeRequest`).
  readonly enrollmentTimeRequests: {
    // 006:T045 (B-MW lane g; FR-785): the enrollment's times and every request
    // (`enrollments.timeRequests`), read on the call's transaction.
    timeRequests(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof enrollmentsTimeRequestsInput>,
    ): Promise<z.input<typeof enrollmentsTimeRequestsOutput>>;
    cancelTimeRequest(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof enrollmentsCancelTimeRequestInput>,
      live: LivePublisher,
    ): Promise<{
      readonly answer: z.input<typeof enrollmentsTimeRequestActionOutput>;
      readonly replayed: boolean;
    }>;
    returnTimeRequest(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof enrollmentsReturnTimeRequestInput>,
      live: LivePublisher,
    ): Promise<{
      readonly answer: z.input<typeof enrollmentsTimeRequestActionOutput>;
      readonly replayed: boolean;
    }>;
  };
  /**
   * 004:T090 of specs/004-sessions (R3; the owner's B1 (a1) of 2026-12-14): `sessions.moveRequests
   * .withdraw` and `.return`, keyed on the call's transaction.
   */
  readonly moveRequestsAdmin: MoveRequestsAdmin;
  /** T082 of specs/004-sessions (FR-513): an administrator's direct end, keyed on the call's transaction. */
  readonly enrollmentEnd: {
    endEnrollment(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof sessionsEndEnrollmentInput>,
    ): Promise<{
      readonly answer: z.input<typeof sessionsEndEnrollmentOutput>;
      readonly replayed: boolean;
    }>;
  };
  /**
   * 005:T007 (B46, Q-C2 (a); FR-604, FR-605, FR-628): the administrators' review of an ijazah
   * request, certification's, composed by the admin module (`get` with the teacher's standing reason
   * from its audit log, Q10 (a)); the two decisions keyed on the call's transaction.
   */
  readonly ijazahRequests: {
    list(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminIjazahRequestsListInput>,
    ): Answer<typeof adminIjazahRequestsListOutput>;
    get(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminIjazahRequestsGetInput>,
    ): Answer<typeof adminIjazahRequestsGetOutput>;
    approve(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminIjazahRequestsApproveInput>,
    ): Promise<{
      readonly answer: z.input<typeof adminIjazahRequestsApproveOutput>;
      readonly replayed: boolean;
    }>;
    reject(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminIjazahRequestsRejectInput>,
    ): Promise<{ readonly replayed: boolean }>;
  };
  /**
   * 005:T010 (B46, Q-E1 (a); FR-609, FR-610; R-412): an administrator's ijazahs, certification's,
   * composed by the admin module; the revocation and the bar keyed on the call's transaction.
   */
  readonly ijazahs: {
    list(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminIjazahsListInput>,
    ): Answer<typeof adminIjazahsListOutput>;
    get(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminIjazahsGetInput>,
    ): Answer<typeof adminIjazahsGetOutput>;
    revoke(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminIjazahsRevokeInput>,
    ): Promise<{ readonly certificateNumber: string; readonly replayed: boolean }>;
    bar(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminIjazahBarInput>,
    ): Promise<{ readonly replayed: boolean }>;
    liftBar(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminIjazahBarInput>,
    ): Promise<{ readonly replayed: boolean }>;
    // 005:T032 (B46; FR-629, R-402): the sign-off and the re-render, keyed on the call's transaction.
    signOff(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminIjazahsSignOffInput>,
    ): Promise<{ readonly certificateNumber: string; readonly replayed: boolean }>;
    rerender(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminIjazahsRerenderInput>,
    ): Promise<{ readonly certificateNumber: string; readonly replayed: boolean }>;
    // 005:T022 (B49, Q-P2 (b)): the open bars, newest first, on the call's transaction.
    barred(
      tx: Transaction,
      actorId: string,
      input: z.output<typeof adminIjazahsBarredInput>,
    ): Answer<typeof adminIjazahsBarredOutput>;
  };
  /**
   * 005:T011 (B47; FR-612; contracts/admin-surface.md, `reports.*`): the administrators' queue of
   * reports, the same moderation service as `AppServices.moderation`, on the kind's transaction.
   */
  readonly reports: AdminReports;
  /**
   * 003:T105 (SRS DEC-89): `payouts.*`, the releases of the teachers' shares, their detail and the
   * mark, payments' on the kind's transaction.
   */
  readonly payouts: AdminPayouts;
  /**
   * 005:T013 to T015 (B47; FR-614 to FR-617; R-409; Q-G1 (a)): the administrators' gender flags,
   * the admin module's decisions over moderation's flag rows, on the kind's transaction.
   */
  readonly genderFlags: {
    list(
      tx: Transaction,
      adminId: string,
      input: z.output<typeof adminGenderFlagsListInput>,
    ): Answer<typeof adminGenderFlagsListOutput>;
    get(
      tx: Transaction,
      adminId: string,
      input: z.output<typeof adminGenderFlagsGetInput>,
    ): Answer<typeof adminGenderFlagsGetOutput>;
    raise(
      tx: Transaction,
      adminId: string,
      input: z.output<typeof adminGenderFlagsRaiseInput>,
    ): Promise<{ readonly flagId: string; readonly replayed: boolean }>;
    dismiss(
      tx: Transaction,
      adminId: string,
      input: z.output<typeof adminGenderFlagsDismissInput>,
    ): Promise<{ readonly flaggedUserId: string; readonly replayed: boolean }>;
    correct(
      tx: Transaction,
      adminId: string,
      input: z.output<typeof adminGenderFlagsCorrectInput>,
    ): Promise<
      | { readonly replayed: true; readonly endedEnrollments: number }
      | {
          readonly replayed: false;
          readonly flaggedUserId: string;
          readonly from: Gender;
          readonly to: Gender;
          readonly endedEnrollments: number;
        }
    >;
    fraudBan(
      tx: Transaction,
      adminId: string,
      input: z.output<typeof adminGenderFlagsFraudBanInput>,
    ): Promise<
      | { readonly replayed: true }
      | {
          readonly replayed: false;
          readonly flaggedUserId: string;
          readonly from: Gender;
          readonly to: Gender;
          readonly accountStatus: string;
        }
    >;
  };
  /** 005:T024 (B49; FR-624; R-410): the panel's settings, the admin module's, on the kind's transaction. */
  readonly settings: {
    list(tx: Transaction, adminId: string): Answer<typeof adminSettingsListOutput>;
    update(
      tx: Transaction,
      adminId: string,
      input: z.output<typeof adminSettingsUpdateInput>,
    ): Promise<{
      readonly key: string;
      readonly before: z.input<typeof adminSettingsUpdateOutput>['value'];
      readonly after: z.input<typeof adminSettingsUpdateOutput>['value'];
      readonly replayed: boolean;
    }>;
  };
  /**
   * 006:T008 of specs/006-programme (Q-7 (a); contracts/admin-surface.md `programmes.decide`): an
   * administrator's decision on a programme's item, booking's, keyed on the kind's transaction.
   * 006:T018 (FR-727): and the two reads, `programmes.queue` and `programmes.get`, on the call's
   * transaction.
   */
  readonly programmes: ProgrammeDecisions & ProgrammeAdminReads;
  /**
   * 006:T025 (B-FA; SRS DEC-115; FR-735 to FR-737, FR-759): `freeOffers.*`, a track's free offer and
   * an allowance's correction, booking's on the kind's transaction; `main.ts` always sets it, a
   * surface built for a spec may leave it out, and the procedures then fail closed.
   */
  readonly freeOffers?: FreeOfferAdmin;
  /**
   * R3 004:T094 (SRS DEC-137, FR-ADMIN-4 as amended): `chatBlocks.*`, a user's or an enrollment's
   * chat blocks and their lift, chat's; `main.ts` always sets it, a surface built for a spec may leave
   * it out, and the procedures then fail closed.
   */
  readonly chatBlocks?: ChatBlockAdministration;
  /**
   * 006:T055 (SRS DEC-149; FR-809): `exchangeRates.*`, the rates and their decisions, pricing's;
   * `main.ts` always sets it, a surface built for a spec may leave it out, and the procedures then
   * fail closed.
   */
  readonly exchangeRates?: ExchangeRatesAdmin;
  /** 006:T056 (FR-805, FR-806): `pricingCountries.*`, left out as `exchangeRates` is. */
  readonly pricingCountries?: PricingCountriesAdmin;
  /** 006:T057 (FR-810, FR-814): `discounts.*`, left out as `exchangeRates` is. */
  readonly countryDiscounts?: DiscountAdministration;
}

/**
 * The context of the administrator surface. No locale: the admin application's language is the
 * browser's, not a session's. `administrator` is null for an unauthenticated request.
 */
export interface AdminContext {
  /** Which surface this is; never 'app', so a user context cannot stand in (T162, R-SEC-8). */
  readonly surface: 'admin';
  readonly administrator: AdministratorCaller | null;
  readonly correlationId: string;
  readonly log: Logger;
  readonly administration: Administration;
  /** The admin module's services, bound once by `main.ts` (T067). */
  readonly services: AdminSurfaceServices;
  /** The process's limiter: the anonymous kind's limits (T017) and the administrator kind's (T062). */
  readonly rateLimiter: RateLimiter;
  readonly clientAddress: string;
  /** The request's after-commit live events, flushed once the call's transaction commits (T063). */
  readonly live: RequestLive;
}

export interface ContextSource<TSession> {
  /** The session the server resolved for this request, or null when there is none. */
  readonly session: TSession | null;
  /** The process's logger; the context derives the request's own from it. */
  readonly log: Logger;
  /** The process's rate limiter (T103), built in main.ts. */
  readonly rateLimiter: RateLimiter;
  /** The client's address, from `clientAddressOf`. */
  readonly clientAddress: string;
  /** The process's live channel (T063), bound in main.ts; absent, events go nowhere. */
  readonly live?: LiveChannel;
}

function correlated(log: Logger, clientAddress: string): { correlationId: string; log: Logger } {
  const correlationId = randomUUID();
  // The logger writes an address-named key reduced to its network (R-SEC-2), never the address.
  return { correlationId, log: requestLogger(log, correlationId).child({ clientAddress }) };
}

export interface AppContextSource extends ContextSource<UserSession> {
  readonly services: AppServices;
  /** 002:T184 (R3): the request's `x-app-build`, read by `readAppBuild`; absent, no header (null). */
  readonly appBuild?: AppBuild;
  /** 006:T056: the request's `x-pricing-country`, read by `readCountryClaim`; absent, none. */
  readonly countryClaim?: CountryClaim | null;
}

/** The user surface's context for one request. */
export function createAppContext({
  session,
  log,
  rateLimiter,
  clientAddress,
  services,
  live,
  appBuild = null,
  countryClaim = null,
}: AppContextSource): AppContext {
  const caller: UserCaller | null =
    session === null
      ? null
      : {
          userId: session.userId,
          sessionId: session.sessionId,
          role: session.role,
          accountStatus: session.accountStatus,
          // R1 T206: the pending deletion, as the session says.
          ...(session.pendingDeletion === undefined
            ? {}
            : { pendingDeletion: session.pendingDeletion }),
          // The one place outside a spec file where a requester's gender is minted (R-GENDER-5).
          gender: session.gender as RequesterGender,
          ...(session.teacher === undefined ? {} : { teacher: session.teacher }),
          ...(session.accessExpiresAt === undefined
            ? {}
            : { accessExpiresAt: session.accessExpiresAt }),
        };
  const request = correlated(log, clientAddress);
  return {
    surface: 'app',
    caller,
    locale: session?.preferredLanguage ?? DEFAULT_LOCALE,
    ...request,
    rateLimiter,
    clientAddress,
    services,
    live: new RequestLive(live?.bus ?? unboundBus, request.log),
    liveStreams: live?.registry ?? null,
    appBuild,
    countryClaim,
  };
}

export interface AdminContextSource extends ContextSource<AdminSession> {
  readonly administration: Administration;
  readonly services: AdminSurfaceServices;
}

/** The administrator surface's context for one request. */
export function createAdminContext({
  session,
  log,
  administration,
  services,
  rateLimiter,
  clientAddress,
  live,
}: AdminContextSource): AdminContext {
  const request = correlated(log, clientAddress);
  return {
    surface: 'admin',
    administrator:
      session === null
        ? null
        : {
            adminId: session.adminId,
            sessionId: session.sessionId,
            mfaVerified: session.mfaVerified,
          },
    ...request,
    administration,
    services,
    rateLimiter,
    clientAddress,
    live: new RequestLive(live?.bus ?? unboundBus, request.log),
  };
}
