// PUBLIC ENTRY of the certification module (T017). Other modules import this file and nothing below it (R-API-3).
//
// T006 of specs/005-certification (FR-603, FR-608, FR-627, FR-628; the note under T006): the ijazah
// request. Certification imports identity, catalog and booking through their entries (plan.md, the
// module graph); the three modules reach the request only through ports they declare, which
// `main.ts` binds to the service `createIjazahRequestService` builds (`docs/ARCHITECTURE.md:195`):
//   - identity's `AwaitingNameRelease` → `release`;
//   - catalog's `OpenRequestsRefreeze` → `refreeze`;
//   - booking's `EnrollmentIjazahRequests` → `of`;
//   - identity's `AccountConsequences` → `deletionConsequence()`, subscribed once.
import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import { drawRowId } from '../../platform/db/row-id.js';
import { transactionsOver } from '../../platform/db/transaction.repository.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { StoragePort } from '../../platform/ports/storage/storage.port.js';
import { ijazahEnrollmentOf } from '../booking/index.js';
import {
  approvedCredentialChainById,
  approvedCredentialChainOf,
  lockedCredentialChainOf,
  teacherSignatureOf,
} from '../catalog/index.js';
import { accountTimezone, certificateNameOf, readStanding } from '../identity/index.js';
import {
  closeOpen,
  hasOpenBar,
  hasOpenRequest,
  hasUnrevokedIjazah,
  insertRequest,
  latestRequestsAmong,
  lockAccounts,
  lockEnrollment,
  lockRequests,
  openRequestsOfCredential,
  openRequestsOfStudent,
  refreezeIjazahs,
  refreezeOpen,
  releaseAwaiting,
  renameIjazahs,
  unsignedIjazahsOfCredential,
  unsignedIjazahsOfStudent,
} from './ijazah-request.repository.js';
import {
  type CertificateNameNotices,
  type IjazahRequestLog,
  IjazahRequestService,
  type IjazahRequestStore,
} from './ijazah-request.service.js';
// 005:T036: the request's preview as the real certificate.
import {
  type CertificatePreviewDependencies,
  CertificatePreviewService,
} from './certificate-preview.service.js';
import { createPreviewSource } from './certificate-preview-source.js';
// 005:T007: the administrators' review.
import { hashLookupToken } from '../../platform/crypto/hashing.js';
import {
  generateCertificateNumber,
  generateVerificationToken,
} from '../../platform/guards/identifiers.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { subjectSummariesOf } from '../catalog/index.js';
import { sessionPartiesOf } from '../identity/index.js';
import {
  decisionRequestOf,
  ijazahOfRequest,
  insertIjazah,
  markApproved,
  markRejected,
  requestPage,
} from './ijazah-decision.repository.js';
import {
  type IjazahDecisionLog,
  IjazahDecisionService,
  type IjazahDecisionStore,
  type RenderQueue,
  type RequestDetail,
} from './ijazah-decision.service.js';
// 005:T009: the parties' certificates.
import { certificateById, certificatesOfParty } from './certificates.repository.js';
import {
  type CertificatesLog,
  CertificatesService,
  type CertificatesStore,
} from './certificates.service.js';
// 005:T010: an administrator's ijazahs, their revocation and the bar.
import {
  ijazahPage,
  ijazahRecordOf,
  insertBar,
  liftBar,
  lockIjazahs,
  markRerendered,
  markRevoked,
  markSignedOff,
  openBarOf,
  // 005:T022 (B49, Q-P2 (b)): the barred list.
  openBarPage,
} from './ijazahs.repository.js';
import {
  type IjazahsAdminNames,
  type IjazahsLog,
  IjazahsService,
  type IjazahsStore,
} from './ijazahs.service.js';

/**
 * The request's store: this module's rows and locks, and the reads of booking (the enrollment),
 * catalog (the credential's chain, the signature's row) and identity (the standing, the zone, the
 * certificate name) through their entries. Exported for the probe of its queries and locks
 * (`tests/db-integrity/ijazah-requests.spec.ts`).
 */
export const ijazahRequestStore: IjazahRequestStore = {
  enrollmentOf: ijazahEnrollmentOf,
  standingOf: readStanding,
  timezoneOf: accountTimezone,
  chainOf: approvedCredentialChainOf,
  lockedChainOf: lockedCredentialChainOf,
  chainById: approvedCredentialChainById,
  certificateNameOf,
  signatureKeyOf: async (tx, teacherUserId) =>
    (await teacherSignatureOf(tx, teacherUserId))?.storageKey ?? null,
  // 005:T036: what words the certificate, read as the render reads it.
  gendersOf: async (tx, userIds) =>
    new Map([...(await sessionPartiesOf(tx, userIds))].map(([id, { gender }]) => [id, gender])),
  subjectNameOf: async (tx, subjectId) =>
    (await subjectSummariesOf(tx, [subjectId])).get(subjectId)?.nameAr ?? null,
  lockAccounts,
  lockEnrollment,
  lockRequests,
  hasOpenBar,
  hasOpenRequest,
  hasUnrevokedIjazah,
  insert: insertRequest,
  latestAmong: latestRequestsAmong,
  openOfStudent: openRequestsOfStudent,
  openOfCredential: openRequestsOfCredential,
  releaseAwaiting,
  refreezeOpen,
  closeOpen,
  // 005:T032: the two ports reach the ijazahs not yet signed off, after the requests.
  unsignedIjazahsOfCredential,
  unsignedIjazahsOfStudent,
  lockIjazahs,
  refreezeIjazahs,
  renameIjazahs,
};

/** What the request's service is built over, bound once by `main.ts`. */
export interface IjazahRequestServiceDependencies {
  readonly database: Database;
  readonly storage: Pick<StoragePort, 'read' | 'put' | 'remove'>;
  /** The kernel's idempotency: `send` is keyed in its own transaction (`run`). */
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run' | 'completed'>;
  readonly log: IjazahRequestLog;
  /**
   * 005:T032: `render-certificate` for an ijazah the ports re-froze, enqueued after the caller's
   * commit (`main.ts`'s queue, as `ijazahRenders` is bound for the admin module).
   */
  readonly renders: RenderQueue;
  /** 005:T047: the notifications module's writer, for the student asked for their name. */
  readonly nameNotices?: CertificateNameNotices;
}

/**
 * The request's service, built once by `main.ts`: `teacher.ijazahRequests.*` through
 * `CertificationServices`, and the four bindings this file's head names.
 */
export function createIjazahRequestService({
  database,
  storage,
  idempotency,
  log,
  renders,
  nameNotices,
}: IjazahRequestServiceDependencies): IjazahRequestService {
  return new IjazahRequestService({
    transactions: transactionsOver(database),
    store: ijazahRequestStore,
    storage,
    idempotency,
    drawId: () => drawRowId(database),
    clock: clockTimestamp,
    log,
    renders,
    ...(nameNotices === undefined ? {} : { nameNotices }),
  });
}
export type { IjazahRequestService };

/**
 * The certification module's services on the user surface: `teacher.ijazahRequests.*` (T006) and,
 * 005:T009, `certificates.*` (the owner's answer to lane D's point 2, (a): the member sits here, so
 * `surfaces/context.ts` is unchanged).
 */
export interface CertificationServices {
  readonly ijazahRequests: Pick<IjazahRequestService, 'preview' | 'send' | 'get'>;
  readonly certificates: Pick<CertificatesService, 'list' | 'link'>;
  /** 005:T036: `teacher.ijazahRequests.previewImage`, over `createCertificatePreviewService`. */
  readonly certificatePreviews: Pick<CertificatePreviewService, 'image'>;
}

/** 005:T036: the read that waits for the worker's picture, built once by `main.ts`. */
export function createCertificatePreviewService(
  dependencies: CertificatePreviewDependencies,
): CertificatePreviewService {
  return new CertificatePreviewService(dependencies);
}

/** 005:T036: what the worker's `render-certificate-preview` prints, read when it draws. */
export function createCertificatePreviewSource(
  database: Database,
): ReturnType<typeof createPreviewSource> {
  return createPreviewSource(transactionsOver(database), ijazahRequestStore);
}
export type { PreviewQueue } from './certificate-preview.service.js';
export type { PreviewSource } from './certificate-preview-source.js';

/** The `teacher.ijazahRequests` namespace, mounted by `app.router.ts`. */
export { ijazahRequestsRouter } from './ijazah-requests.router.js';

// 005:T008 (B46, lane B; Q-B1 (a), the owner's word of 2026-11-17): the certificate's rendering,
// for the worker's `render-certificate` job. The render store over `ijazahs` and `ijazah_requests`
// (the source read outside a transaction, the mark on the job's transaction under the ijazah's
// lock), and the template's case and its one render call through the kernel's Typst runner.
export {
  type MarkOutcome,
  markRendered,
  type RenderedMark,
  type RenderSource,
  renderSourceOf,
} from './certificate-render.repository.js';
export {
  CERTIFICATE_PAGE_TYPE,
  certificatePageKey,
  certificatePageKeys,
} from './certificate-pages.js';
export { printedDate } from './template/certificate-words.js';
export {
  type CertificateCase,
  type CertificateGender,
  type CertificateLanguage,
  type PrintedDate,
  renderCertificatePdf,
  // 005:T036, 002:T240: the same certificate as pictures, before the request is sent and once issued.
  renderCertificatePages,
  type SignatureImage,
  UnsupportedSignatureType,
} from './template/certificate-case.js';

// 005:T007 (B46, lane C; the note under T007, Q7 (a), Q10 (a), Q15 (a)): the administrators' review
// of a request, `ijazahRequests.*` on the administrator surface. Its store reads this module's rows
// and, through their entries, identity's parties and certificate name and catalog's subjects; the
// number and the token are the kernel's (`platform/guards/identifiers.ts`, R-DB-6), the token hashed
// at once (`hashLookupToken`, R-DB-7). `main.ts` binds `renders` to the queue's `render-certificate`
// (`RENDER_CERTIFICATE`, `renderCertificatePayload(ijazahId, generation)`, job id
// `${ijazahId}-${generation}`: BullMQ refuses a `:` in a custom id); the admin module composes it,
// `get` with the standing's reason from its audit log (Q10 (a)).
export const ijazahDecisionStore: IjazahDecisionStore = {
  requestOf: decisionRequestOf,
  page: requestPage,
  ijazahOf: ijazahOfRequest,
  partiesOf: sessionPartiesOf,
  subjectsOf: subjectSummariesOf,
  certificateNameOf,
  lockAccounts,
  lockRequests,
  hasOpenBar,
  insertIjazah,
  markApproved,
  markRejected,
};

/** What the review's service is built over, bound once by `main.ts` through the admin module. */
export interface IjazahDecisionServiceDependencies {
  readonly storage: Pick<StoragePort, 'temporaryLink' | 'remove'>;
  readonly settings: SettingsReader;
  /** The kernel's idempotency, keyed on the administrator kind's transaction (`runOn`). */
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'runOn'>;
  /** `render-certificate`, enqueued after the approval's commit (contracts/jobs.md). */
  readonly renders: RenderQueue;
  readonly log: IjazahDecisionLog;
}

/** The review's service (T007): `ijazahRequests.list`, `.approve`, `.reject` and `get`'s half. */
export function createIjazahDecisionService({
  storage,
  settings,
  idempotency,
  renders,
  log,
}: IjazahDecisionServiceDependencies): IjazahDecisionService {
  return new IjazahDecisionService({
    store: ijazahDecisionStore,
    storage,
    settings,
    idempotency,
    renders,
    mint: {
      certificateNumber: generateCertificateNumber,
      verificationToken: generateVerificationToken,
      hashToken: hashLookupToken,
    },
    drawId: (tx) => drawRowId(tx),
    clock: clockTimestamp,
    log,
  });
}
export type { IjazahDecisionService, RenderQueue, RequestDetail };

/** 005:T007: the `ijazahRequests` namespace of the administrator surface, mounted by `admin.router.ts`. */
export { ijazahRequestsAdminRouter } from './ijazah-requests-admin.router.js';

// 005:T009 (B46, lane D; FR-607, FR-609; R-412; the note under T009, Q9 (a)): the parties'
// certificates, `certificates.list` and `.link` on the user surface. Its store reads this module's
// `ijazahs` and catalog's subject names through its entry; the link is the storage port's signed
// link under `document_link_ttl_seconds`. `main.ts` builds it once and hands it to `AppServices`
// as `certification.certificates`.
export const certificatesStore: CertificatesStore = {
  ofParty: certificatesOfParty,
  byId: certificateById,
  subjectsOf: subjectSummariesOf,
};

/** What the parties' certificates are built over, bound once by `main.ts`. */
export interface CertificatesServiceDependencies {
  readonly database: Database;
  readonly storage: Pick<StoragePort, 'temporaryLink' | 'exists'>;
  readonly settings: SettingsReader;
  readonly log: CertificatesLog;
}

/** The parties' certificates (T009): `certificates.list` and `certificates.link`. */
export function createCertificatesService({
  database,
  storage,
  settings,
  log,
}: CertificatesServiceDependencies): CertificatesService {
  return new CertificatesService({
    transactions: transactionsOver(database),
    store: certificatesStore,
    storage,
    settings,
    log,
  });
}
export type { CertificatesService };

/** The `certificates` namespace, mounted by `app.router.ts`. */
export { certificatesRouter } from './certificates.router.js';

/**
 * The student's public credentials (FR-IJAZAH-4, the note under T009): the ijazahs signed off and
 * unrevoked only. No v1.0 surface reads it; the public page is T028 (v1.1).
 */
export { type PublicCredential, publicCredentialsOf } from './certificates.repository.js';

// 005:T010 (B46, lane E; FR-609, FR-610; R-412; the note under T010, Q12 (a)): an administrator's
// ijazahs, their revocation and the bar, `ijazahs.*` on the administrator surface. Its store reads
// and locks this module's `ijazahs` and `ijazah_bars`, the parties through identity's entry and the
// subjects through catalog's; the admin module composes it, `main.ts` binding it once.
export const ijazahsStore: IjazahsStore = {
  ijazahOf: ijazahRecordOf,
  page: ijazahPage,
  partiesOf: sessionPartiesOf,
  subjectsOf: subjectSummariesOf,
  lockAccounts,
  lockIjazahs,
  markRevoked,
  openBarOf,
  insertBar,
  liftBar,
  // 005:T032: the sign-off and the re-render.
  hasOpenBar,
  markSignedOff,
  markRerendered,
  // 005:T022 (B49, Q-P2 (b)): the open bars, newest first.
  openBars: openBarPage,
};

/** What the ijazahs' service is built over, bound once by `main.ts` through the admin module. */
export interface IjazahsServiceDependencies {
  readonly storage: Pick<StoragePort, 'temporaryLink'>;
  readonly settings: SettingsReader;
  /** The kernel's idempotency, keyed on the administrator kind's transaction (`runOn`). */
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'runOn'>;
  readonly log: IjazahsLog;
  /** 005:T032: `render-certificate`, enqueued after a re-render's commit (the approval's queue). */
  readonly renders: RenderQueue;
  /**
   * 005:T022 (B49, Q-P2 (b)): the barred list's administrators' names, the admin module's
   * `readAdministratorNames` (`admin_users` is its table, R-API-6), handed in against the arrows.
   */
  readonly adminNames: IjazahsAdminNames;
}

/**
 * The ijazahs' service (T010): `ijazahs.list`, `.get`, `.revoke`, `.bar`, `.liftBar`; T032 adds
 * `.signOff` and `.rerender`; 005:T022 (B49) adds `.barred`.
 */
export function createIjazahsService({
  storage,
  settings,
  idempotency,
  log,
  renders,
  adminNames,
}: IjazahsServiceDependencies): IjazahsService {
  return new IjazahsService({
    store: ijazahsStore,
    storage,
    settings,
    idempotency,
    drawId: (tx) => drawRowId(tx),
    clock: clockTimestamp,
    log,
    renders,
    adminNames,
  });
}
export type { IjazahsService };

/** 005:T010: the `ijazahs` namespace of the administrator surface, mounted by `admin.router.ts`. */
export { ijazahsAdminRouter } from './ijazahs-admin.router.js';

// ---------------------------------------------------------------------------------------------
// 005:T031 of specs/005-certification (FR-630; R-414; DEC-72; the note under T031): a teacher's
// undecided ijazah requests, which `main.ts` binds to identity's `OpenIjazahRequests` port (a
// teacher's own deletion and an administrator's are refused while one is open), as
// `OngoingEnrollments` is bound to booking.
export { openRequestCountOfTeacher } from './ijazah-request.repository.js';

// ---------------------------------------------------------------------------------------------
// 005:T014 (B47; Q-G4 (a); SC-604): a party's unsigned ijazahs re-rendered after a change of their
// declared gender, last on the correction's (T014) and the fraud ban's (T015) transaction, enqueued
// after the commit. The admin module builds it over `main.ts`'s `ijazahRenders`.
export {
  createPartyRerender,
  type PartyRerender,
  type PartyRerenderDependencies,
  type PartyRerenderStore,
  partyRerenderStore,
} from './party-rerender.service.js';

// 004:T102: the admin home's counts of this module's queues, read on the home's transaction.
export { readIjazahRequestQueue } from './ijazah-decision.repository.js';
