// R1 T206 (SRS DEC-136; FR-AUTH-14, FR-AUTH-15 as amended; ADR 0015 as amended; lane B6's Q3): the one
// composition of what a deletion does beyond identity's own tables, built by both entry points so they
// cannot drift: `main.ts` builds identity's services over it for `account.delete`, the web deletion
// pages and `users.delete`, and `worker.ts` for the `erase-deleted-accounts` sweep, whose erasure
// (`DeletionService.eraseDue`) runs the same consequences, file erasures and refusals.
//
// It is what `main.ts` built inline before (the lines at 9dda93e5: `:205-225`, `:269-283`,
// `:358-385`), moved unchanged. Every binding is a port another module declares, bound here to its
// owner's entry, so identity imports none of these modules (R-API-4); the order the consequences
// subscribe in is the order they run in (`consequences.ts`).
import * as booking from './modules/booking/index.js';
import * as catalog from './modules/catalog/index.js';
import * as certification from './modules/certification/index.js';
import * as identity from './modules/identity/index.js';
import * as moderation from './modules/moderation/index.js';
import * as payments from './modules/payments/index.js';
import * as verification from './modules/verification/index.js';
import type { ColumnCipher } from './platform/crypto/encryption.js';
import type { Database } from './platform/db/prisma.repository.js';
import type { Logger } from './platform/logging/logger.js';
import type { StoragePort } from './platform/ports/storage/storage.port.js';
import type { SettingsReader } from './platform/settings/settings-reader.js';

/** What the composition is built over: the process's own parts, each entry point's. */
export interface AccountDeletionDependencies {
  readonly database: Database;
  readonly settings: SettingsReader;
  /** The process's column cipher (`createColumnCipher`). */
  readonly cipher: ColumnCipher;
  /** The process's storage port (`selectPorts`). */
  readonly storage: StoragePort;
  /** The kernel's idempotency, for certification's request service. */
  readonly idempotency: certification.IjazahRequestServiceDependencies['idempotency'];
  readonly log: Logger;
  /** 005:T032: `render-certificate` enqueued after the caller's commit, on the process's queue. */
  readonly renders: certification.IjazahRequestServiceDependencies['renders'];
  /** 005:T047: the notifications module's writer, for the student asked for their name. */
  readonly nameNotices: NonNullable<certification.IjazahRequestServiceDependencies['nameNotices']>;
}

/** The composition: the registry, certification's request service, and identity's bindings. */
export interface AccountDeletion {
  /** The one registry of an account's end (FR-142), which the admin module's standing calls too. */
  readonly consequences: identity.AccountConsequences;
  /** The ijazah request's one service (T006 of specs/005-certification), built once here. */
  readonly ijazahRequests: certification.IjazahRequestService;
  /** What identity's services are built over for a deletion, spread into `createIdentityServices`. */
  readonly identity: Pick<
    identity.IdentityServiceDependencies,
    | 'consequences'
    | 'fileErasures'
    | 'fileHold'
    | 'ongoingEnrollments'
    | 'openIjazahRequests'
    | 'openCases'
  >;
}

export function composeAccountDeletion({
  database,
  settings,
  cipher,
  storage,
  idempotency,
  log,
  renders,
  nameNotices,
}: AccountDeletionDependencies): AccountDeletion {
  // The one registry of an account's end (FR-142): the admin module's standing actions and the
  // identity module's deletion call it, and the modules that keep what an account had subscribe to it
  // (B16 check, decision 2). The verification module subscribes the erasure of a deleted person's
  // documents, and its file erasure removes their files after the deletion's commit (decision 1).
  // Booking subscribes the release of the account's holds and the cancellation of their enrollments
  // awaiting payment (T041, R-219), over payments' order standing (R-208).
  const consequences = new identity.AccountConsequences();
  consequences.subscribe(verification.documentErasureConsequence());
  consequences.subscribe(
    booking.terminationSubscriber({
      orders: payments.orderStandingsOf,
      log,
      // 006:T008 (Q-2 (a)): the close hook's card entry, payments' (T013: the card row deleted).
      deleteProgrammeCard: payments.deleteProgrammeCard,
      // 006:T057: a closed programme's use of a limited discount given back.
      paidAdditions: payments.paidAdditionsOf,
    }),
  );
  // T174 of specs/002-identity (R1a; SRS DEC-97, FR-AUTH-14; the note under T174, (5)): catalog's
  // consequence, so no module reaches another's tables. The deletion of a teacher never approved
  // blanks their credentials' holder name, riwaya, tariq and review reason, deletes their chains and
  // erases the credentials' history; a teacher once approved keeps all of it.
  consequences.subscribe(catalog.catalogDeletionConsequence());
  // T006 of specs/005-certification (the note under T006, Q4 (a), Q14 (a)): the ijazah request's one
  // service. Certification's entry is bound to the three ports the other modules declare, so none of
  // them imports certification (`docs/ARCHITECTURE.md:195`): identity's `AwaitingNameRelease` and
  // `AccountConsequences` (a student's deletion closes their open requests and erases each copy after
  // the commit), booking's `EnrollmentIjazahRequests` and catalog's `OpenRequestsRefreeze` (`main.ts`).
  const ijazahRequests = certification.createIjazahRequestService({
    database,
    storage,
    idempotency,
    log,
    // 005:T032: the ports' re-freeze of an ijazah before its sign-off re-renders it after the commit.
    renders,
    nameNotices,
  });
  consequences.subscribe(ijazahRequests.deletionConsequence());

  return {
    consequences,
    ijazahRequests,
    identity: {
      consequences,
      fileErasures: [
        verification.createDocumentErasure({ database, cipher, storage }),
        // 005:T031 (B47, Q-D3 (a), Q-D4 (a)): a never-approved teacher's signature, erased after the
        // deletion's commit; an approved teacher's waits for the kept data's erasure (worker.ts).
        verification.createKeptSignatureErasure({ database, storage }),
      ],
      // T004 of specs/004-sessions (FR-487, R-327): identity's `FileHold` port, bound to booking's
      // entry, so identity imports no booking.
      fileHold: {
        filesHeld: async (userId) =>
          (await booking.heldFileOwnersAmong(database, [userId])).has(userId),
      },
      // T080 of specs/004-sessions (FR-511): the deletion's count of ongoing enrollments, booking's,
      // asked on the deletion's own transaction after the account's lock, so identity imports no
      // booking.
      ongoingEnrollments: booking.createOngoingEnrollments({ settings }),
      // 005:T031 (B47; FR-630; R-414; the note under T031, Q-D1 (a)): a teacher's deletion waits for
      // their open ijazah requests (certification's count) and, by an administrator, their open
      // compensation cases (booking's enrollment ids composed with moderation's count), on the
      // deletion's transaction after the account's lock; identity imports neither module.
      openIjazahRequests: { count: certification.openRequestCountOfTeacher },
      openCases: {
        count: async (tx, teacherUserId) =>
          moderation.openCompensationCasesAmong(
            tx,
            await booking.enrollmentIdsOfTeacher(tx, teacherUserId),
          ),
      },
    },
  };
}
