// T082 (FR-140 to FR-143, SC-111, ADR 0015 D1 to D4; the B16 check, decisions 1 to 6): the deletion
// of an account, in the app and on the web. The specs are T080's (deletion.service.spec.ts) and the
// composition's over the real tables (tests/db-integrity/account-deletion.spec.ts).
//
// - `deleteAccount` is `account.delete`. The typed word is the schema's (either language). The proof
//   is checked before any transaction opens (decision 5): a provider token whose nonce the server
//   minted, its single-use mark taken before the token is read, verified for the provider of each of
//   the caller's own `auth_identities` rows until one proves that row's subject; or the password
//   against the caller's own hash, a decoy hash where the caller has none. Anything else, another
//   person's valid proof included, is one answer, SIGN_IN_FAILED (not UNAUTHENTICATED, which would
//   sign the phone out), and changes nothing. Then the one transaction, keyed (decision 6, FR-106),
//   which since R1 T206 closes the account and leaves the erasure below to the sweep («THE GRACE»).
//   The key's stored input names the typed word and the proof's kind, and its stored outcome is
//   null: neither a password, a token, the address nor a grant outlives the deletion in the
//   kernel's table.
// - `requestWebCode` and `confirmWebDeletion` are the web pages' two steps (public-pages.md). The
//   first answers every address alike: a code (purpose `account_deletion`) for an account, whatever
//   its sign-in method, mailed after the commit and never awaited; one written and mailed to nobody
//   otherwise (R1 T206, T194's waited requests). The second consumes the code (one Argon2id
//   comparison on every path, `one-time-codes.ts`) and closes the account as `account.delete` does;
//   a wrong code answers null and closes nothing. A right code whose account is gone or closed
//   meanwhile was another deletion's: answered alike.
// - THE TRANSACTION (ADR 0015 D3 as amended): the address and Apple's grants read; for a banned
//   account, the keyed hashes of its address and provider identities kept in `banned_identifiers`
//   before they are erased, so the ban outlives the account (T097, FR-155, `banned-identifiers.ts`);
//   the row soft-deleted with its personal fields erased (conditional on the row still being live,
//   so of two deletions racing on one person exactly one erases and only that one does the work
//   after the commit), the identity rows deleted, every session revoked (`account_deleted`), the
//   push tokens removed, a teacher's bio, qualification summary and profile photo key erased; the
//   payout columns erased for a teacher never approved and kept, the profile marked `kept_at`, for
//   one ever approved (T076 of specs/004-sessions, FR-508; SRS FR-AUTH-14 as amended, DEC-67;
//   `eraseAccount`); then the consequences registry with `account_deleted` (FR-142, decision 2):
//   the verification module marks a teacher ever approved's identity and credential documents kept
//   there and every other document erased. T175 (R1a): after the erasure, the person's idempotency
//   keys removed through the kernel's `removeOfActor` (R1 T206: all of them, since the sweep, not a
//   call of the person's, erases). A throw anywhere rolls all of it back. The transaction is the
//   sweep's (`eraseDue`) or an administrator's (below).
// - AFTER THE COMMIT, outside the transaction and detached from the request: the photo's file
//   removed and only then its key cleared; each other module's files handed over (the verification
//   module's documents, decision 1); the Apple grant revoked through the port (decision 3); the
//   confirmation mailed. Each failure is reported and the deletion stands; the files are retried by
//   `erase-deleted-files`, and no log line names the address, a key or a token (R-SEC-2).
// - A HELD PERSON'S FILES (T004 of specs/004-sessions; FR-487, SRS FR-AUTH-14 as amended, R-327):
//   before the photo's removal and the other modules' erasures, the `FileHold` port is asked once
//   whether an open dispute, case or complaint of an enrollment of the person holds their files
//   (booking's `heldFileOwnersAmong`, bound in `main.ts`); a held person's files and keys stay, for
//   `erase-deleted-files` to remove once the last matter closes, while the grant's revocation and
//   the mail go on. A failed question is reported and removes nothing; the job asks again.
// - THE LIVE CHANNEL (T063, T066 of specs/004-sessions; FR-429; research R-324, item 6; the note
//   under T066, Q3 (a)). Each deletion keeps its own after-commit list (`RequestLive` over the
//   process's bus), bound to its transaction while it runs (`bindToTransaction`), so a consequence
//   handed only the transaction adds its events there through `publisherOn(tx)`: booking's
//   subscriber tells the other party of each enrollment the deletion ends. After the commit, the
//   person's `account` is published and the list sent; on a rollback the list is dropped. A replay
//   of the key runs no effect, so it adds and sends nothing.
// - NO DELETION WITH AN ONGOING ENROLLMENT (T080 of specs/004-sessions; FR-511; SRS FR-AUTH-14 as
//   amended, DEC-67; the note under T080, Q-R10 (a), Q-R11 (a), N4, N5). The person's own deletion,
//   in the app and on the web, takes the account's lock first (`lockAccount`, the account's place in
//   the one order, as `placeHold` and the restore take it), then asks the `OngoingEnrollments` port
//   on its transaction (booking's count, bound in `main.ts` as `FileHold` is): while the person has
//   an enrollment `pending_payment` or `confirmed`, or one closed by their own ban or revocation
//   whose slot is still held, the deletion is refused `CONFLICT` `active_enrollments`, naming the
//   count (R1 T206, the owner's Q5 (a): `{ path: 'count', code: '<n>' }` beside the cause, a
//   whole number as text; the same for the requests below), with one info line of ids and the
//   reason, and nothing is written (the key's claim rolls back with the transaction, so a retry
//   after the enrollments end deletes). On the web the code was spent before the refusal (N5).
// - AN ADMINISTRATOR'S DELETION (T081; FR-512; SRS FR-ADMIN-22; the notes under T081, Q-O2 (a),
//   N6, Q-R13 (a)). `users.delete` runs the same erasure on the administrator kind's transaction,
//   keyed there (`runOn`), without the re-authentication and without T080's count, the account's
//   lock still first, so T004's ending of live enrollments is reached on this path only; the
//   deleting administrator reaches the consequences as `actor`, so booking's subscriber closes a
//   paused enrollment's `teacher_suspended` case. It binds no list of its own: the kind already
//   bound its request's list to the transaction, so the consequences add their events there through
//   `publisherOn(tx)`, and the work after the commit (the person's `account`, the files, the grant,
//   the mail) is queued on it (`afterCommitDo`), run once the kind's transaction has committed and
//   dropped on a rollback. One info line of ids for the deletion, one for its `NOT_FOUND` refusal
//   (an unknown or already deleted account).
// - A TEACHER'S DELETION WAITS (005:T031 of specs/005-certification; FR-630; R-414; DEC-72; the note
//   under T031, Q-D1 (a)). The person's own, in the app and on the web, asks after T080's count the
//   `OpenIjazahRequests` port (certification's count of the teacher's requests `awaiting_student_name`
//   or `pending`, and `approved` ones whose ijazah is neither signed off nor revoked; none for a
//   student): above zero refuses `CONFLICT` `pending_ijazah_requests`. An administrator's reads the
//   live person's role after the account's lock; for a teacher it asks, in this order, `live` (an
//   enrollment `pending_payment` or `confirmed`, a paused one included), the same request count, and
//   the `OpenCases` port (the open compensation cases on the teacher's enrollments), refusing
//   `active_enrollments`, `pending_ijazah_requests` or `open_cases`; a student's is unchanged. Each
//   refusal writes nothing (the transaction rolls back with the key's claim) and logs one info line
//   of ids and its cause. THE RACE: every path that adds a request or a live enrollment locks the
//   teacher's `users` row first, so the counts read after `lockAccount` need no lock of their own;
//   but a direct end with `slot: 'hold'` (or a complaint decided, a fault confirmed) moves `confirmed`
//   to `cancelled` and opens a case in one transaction without that lock. `live` is read before the
//   open cases, so under READ COMMITTED a deletion either still sees the enrollment live or already
//   sees its case (`tests/db-integrity/teacher-deletion.spec.ts`, the race, red first with the two
//   reads swapped).
// - THE GRACE (R1 T206; SRS DEC-136; FR-AUTH-14, FR-AUTH-15, DEC-55 as amended; ADR 0015 as
//   amended). The person's own deletion, in the app and on the web, no longer erases: after the
//   account's lock and the two refusals above (unchanged), it CLOSES the account (`#closeOwn`): the
//   pending instant written on the database's clock (`users.deletion_requested_at`, once: a second
//   confirmation keeps the first), every session revoked (`account_deleted`), the push tokens
//   removed, one info line of the id and `deletion_requested`; after the commit the person's
//   `account` ends their streams. A teacher with the instant set is out of discovery and booking (the
//   visibility predicate, `visible-teachers.repository.ts`). A sign-in still succeeds, and its session
//   carries the pending deletion (`session.service.ts`), which every procedure but the one admitted
//   list refuses (surfaces/procedures.ts). «إلغاء الحذف» (`cancelOwn`, the person's;
//   `cancelByAdministrator`, keyed `users.cancelDeletion` on the kind's transaction, refused
//   `CONFLICT` `not_pending` when nothing is pending) clears the instant under the account's lock.
//   `eraseDue`, the sweep's call per account (`deletion.sweep.ts`) ⚠️ automatic and final, takes the
//   account's lock, reads the instant again under it and judges it on the database's clock: before
//   `account_deletion_grace_days` have passed it does nothing; after, it asks the two refusals again
//   (an enrollment restored meanwhile leaves the account pending, refused) and runs the erasure above
//   with its work after the commit. So a cancel and the sweep serialise on the lock: whichever takes
//   it first decides, and the other reads what it left. The email stays the account's until then.
//   The web's email step asks the waited code requests (T194's follow-up): `request` for an account,
//   `requestUnmailed` otherwise, so every address waits alike.
import type { DeleteAccountInput, DeletionCheckOutput } from '@ijazah/contracts';
import type { UsersDeleteInput } from '@ijazah/contracts/admin';
import { z } from 'zod';

import type { ColumnCipher } from '../../platform/crypto/encryption.js';
import { hashPassword, verifyPassword } from '../../platform/crypto/hashing.js';
import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { transactionsOver } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import { reportError } from '../../platform/errors/reporting.js';
import { generateSecretToken } from '../../platform/guards/identifiers.js';
import type { LiveBus } from '../../platform/live/live-bus.js';
import {
  bindToTransaction,
  publisherOn,
  RequestLive,
  unboundBus,
} from '../../platform/live/live-publisher.js';
import { removeOfActor } from '../../platform/idempotency/idempotency.repository.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { EmailPort } from '../../platform/ports/email/email.port.js';
import { IdentityTokenError, type SignInPort } from '../../platform/ports/sign-in/sign-in.port.js';
import type { StoragePort } from '../../platform/ports/storage/storage.port.js';
import type { SingleUseMarks } from '../../platform/redis/single-use-marks.js';
import { BannedIdentifiers } from './banned-identifiers.js';
import type { AccountConsequences, TerminationActor } from './consequences.js';
import type { PasswordHashing } from './email-auth.service.js';
import {
  AccountsRepository,
  DeletedPhotosRepository,
  type DeletionProof,
  eraseAccount,
  type ErasureSnapshot,
  readDeletionProof,
  readBannedSignIn,
  readErasureSnapshot,
  readLiveRole,
} from './identity.repository.js';
import { renderDeletionMail } from './mail/deletion-mail.js';
import {
  type CodeTurn,
  normalizeEmail,
  type OneTimeCodes,
  type WarningLog,
} from './one-time-codes.js';
import {
  closeAccount,
  DELETION_GRACE_SETTING,
  erasesAtOf,
  isDue,
  readPendingDeletion,
  reopenAccount,
} from './pending-deletion.repository.js';
import type { IdentityDependencies } from './session.service.js';
import { lockAccount } from './standing.repository.js';
import { UserSessionsRepository } from './user-sessions.repository.js';

/** The column Apple's grant is encrypted under, bound to its identity row (R-DB-8). */
const GRANT_COLUMN = 'auth_identities.provider_refresh_token_encrypted';

/** Another module's files of a deleted person, removed after the commit (the verification module's documents). */
export interface FileErasure {
  /** Removes the person's erased files, each key cleared once its file is gone; throws if one could not be. */
  eraseFilesOf(userId: string): Promise<void>;
}

/**
 * Whether an open matter holds a deleted person's files (T004 of specs/004-sessions, FR-487):
 * booking's `heldFileOwnersAmong`, bound in `main.ts`, since identity importing booking would close
 * a cycle (ARCHITECTURE §4).
 */
export interface FileHold {
  filesHeld(userId: string): Promise<boolean>;
}

/**
 * How many ongoing enrollments an account has (R1 T206: the refusal names it), asked on the
 * deletion's transaction after the account's lock (T080 of specs/004-sessions, FR-511; the note
 * under T080, Q-R11 (a), N4): booking's
 * `createOngoingEnrollments`, bound in `main.ts` as `FileHold` is, since identity importing booking
 * would close a cycle (ARCHITECTURE §4, the twelfth dependency handed in against the arrows).
 */
export interface OngoingEnrollments {
  count(tx: Transaction, userId: string): Promise<number>;
  /**
   * 005:T031 (FR-630; R-414; the note under T031): whether the account has an enrollment
   * `pending_payment` or `confirmed` (one paused by a suspension is `confirmed`), as student or
   * teacher, with no closing counted; asked by an administrator's deletion of a teacher, before
   * the open cases (the line's race: a direct end opens a case without the teacher's lock).
   */
  live(tx: Transaction, userId: string): Promise<boolean>;
}

/**
 * 005:T031 (FR-630; R-414; DEC-72; the note under T031): how many of a teacher's ijazah requests are
 * undecided, `awaiting_student_name` or `pending`, or `approved` with an ijazah neither signed off
 * nor revoked, asked on the deletion's transaction after the account's lock: certification's count,
 * bound by `main.ts` as `OngoingEnrollments` is bound to booking (identity imports no module,
 * `docs/ARCHITECTURE.md:183`). Every path that adds such a request locks the teacher's `users` row
 * first (the send, the approval), so the count needs no lock of its own.
 */
export interface OpenIjazahRequests {
  count(tx: Transaction, teacherUserId: string): Promise<number>;
}

/**
 * 005:T031 (FR-630; R-414; the note under T031, Q-D1 (a)): how many compensation cases are open on a
 * teacher's enrollments, asked by an administrator's deletion of a teacher after `live`: `main.ts`
 * composes booking's teacher enrollment ids with moderation's `openCompensationCasesAmong`.
 */
export interface OpenCases {
  count(tx: Transaction, teacherUserId: string): Promise<number>;
}

/** Where the deletion writes its lines: a refusal's at info, a mail it could not hand over at warn. */
export interface DeletionLog extends WarningLog {
  info(entry: object, message?: string): void;
}

/** What the deletion is built over, beside the module's own dependencies. */
export interface DeletionDependencies extends IdentityDependencies {
  /** The process's column cipher: Apple's grant read under the previous key too while a rotation runs (T134). */
  readonly cipher: Pick<ColumnCipher, 'decrypt'>;
  readonly consequences: AccountConsequences;
  /** The provider nonce's single-use mark (`auth.providerNonce`). */
  readonly marks: Pick<SingleUseMarks, 'take'>;
  readonly signIn: Pick<SignInPort, 'verifyIdentityToken' | 'revoke'>;
  readonly email: EmailPort;
  readonly storage: Pick<StoragePort, 'remove'>;
  /** `account.delete` is keyed (FR-106). */
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run' | 'runOn'>;
  /** The web's `account_deletion` codes, shared with the email account's codes (T194's waits). */
  readonly codes: Pick<OneTimeCodes, 'request' | 'requestUnmailed' | 'verify'>;
  /**
   * Where a mail that could not be handed over is told, never naming the address; and (T080) a
   * refused deletion's one info line of ids and the reason.
   */
  readonly log: DeletionLog;
  /** The other modules' files of a deleted person, composed by `main.ts`. */
  readonly fileErasures?: readonly FileErasure[] | undefined;
  /** Asked before the files are removed; none held when absent. */
  readonly fileHold?: FileHold | undefined;
  /** T080: asked after the account's lock, by the person's own deletion only. */
  readonly ongoingEnrollments: OngoingEnrollments;
  /** 005:T031: asked after the account's lock by every deletion of a teacher, the person's own included. */
  readonly openIjazahRequests: OpenIjazahRequests;
  /** 005:T031: asked by an administrator's deletion of a teacher, after `live`. */
  readonly openCases: OpenCases;
  /** Where a failure after the commit is reported; the error tracker unless a spec sets one. */
  readonly report?: ((error: unknown) => void) | undefined;
  /** Where the work after the commit is left to run; detached unless a spec collects it. */
  readonly defer?: (work: Promise<void>) => void;
  readonly passwords?: PasswordHashing;
  /**
   * The process's live bus (T063 of specs/004-sessions, FR-429): the deleted person's `account`,
   * sent after the commit, ends their live streams. Bound by `main.ts`; nothing is sent without it.
   */
  readonly live?: Pick<LiveBus, 'publish'>;
}

type Reauth = DeleteAccountInput['reauth'];

const proofRefused = () => new DomainError('SIGN_IN_FAILED');

/** 005:T031: the causes a deletion is refused by while a matter of the person is open. */
type OpenMatterCause = 'active_enrollments' | 'pending_ijazah_requests' | 'open_cases';

/** The person's own refusal by its cause and how many (R1 T206; 002:T234's read answers it). */
type OwnRefusal = NonNullable<DeletionCheckOutput['refusal']>;

/** R1 T206: the web's confirm step closed the account (or found it closed): the grace's days. */
export interface WebDeletion {
  readonly graceDays: number;
}

/** R1 T206: `users.cancelDeletion`'s input (the same shape as `users.delete`'s). */
export interface CancelDeletionInput {
  readonly targetUserId: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}

const graceDaysSchema = z.int().positive();

export class DeletionService {
  readonly #dependencies: DeletionDependencies;
  readonly #accounts: AccountsRepository;
  readonly #sessions: UserSessionsRepository;
  readonly #photos: DeletedPhotosRepository;
  readonly #banned: BannedIdentifiers;
  readonly #transactions;
  readonly #cipher: Pick<ColumnCipher, 'decrypt'>;
  readonly #passwords: PasswordHashing;
  readonly #report: (error: unknown) => void;
  readonly #defer: (work: Promise<void>) => void;
  readonly #now: () => Date;
  /** The hash a caller without a password is verified against, made once. */
  readonly #decoy: Promise<string>;

  constructor(dependencies: DeletionDependencies) {
    this.#dependencies = dependencies;
    this.#accounts = new AccountsRepository(dependencies.database);
    this.#sessions = new UserSessionsRepository(dependencies.database);
    this.#photos = new DeletedPhotosRepository(dependencies.database);
    this.#banned = new BannedIdentifiers(dependencies);
    this.#transactions = transactionsOver(dependencies.database);
    this.#cipher = dependencies.cipher;
    this.#passwords = dependencies.passwords ?? { hash: hashPassword, verify: verifyPassword };
    this.#report = dependencies.report ?? reportError;
    this.#defer = dependencies.defer ?? ((work) => void work);
    this.#now = dependencies.now ?? (() => new Date());
    this.#decoy = this.#passwords.hash(generateSecretToken());
    // Handled here so a failure is never unhandled; the proof awaits it and meets the failure there.
    this.#decoy.catch(() => undefined);
  }

  /** `account.delete`: the caller's own account, closed until the sweep erases it (R1 T206). */
  async deleteAccount(userId: string, input: DeleteAccountInput): Promise<void> {
    await this.#prove(userId, input.reauth);
    // What the transaction did, kept in this call only: a replayed key runs no effect, so it ends
    // no stream after the commit either (the first call did).
    const call = { closed: false };
    await this.#dependencies.idempotency.run(
      {
        scope: 'account.delete',
        key: input.idempotencyKey,
        actorId: userId,
        input: { confirmation: input.confirmation, reauth: input.reauth.kind },
      },
      async (tx) => {
        call.closed = await this.#closeOwn(tx, userId);
        return null;
      },
    );
    if (call.closed) this.#endLiveStreams(userId);
  }

  /**
   * 002:T234 (frames st119, st121): `account.deletionCheck`, the deletion page's read before any
   * typing: what `account.delete` would refuse by now (`#openMatterOwn`, its rules), and the instant
   * the account would be erased if closed now, on the database's clock. No lock and no write: the
   * deletion asks again under the account's lock, so a matter opened meanwhile still refuses it.
   */
  async deletionCheck(userId: string): Promise<DeletionCheckOutput> {
    const graceDays = await this.graceDays();
    return this.#transactions.run(async (tx) => ({
      refusal: await this.#openMatterOwn(tx, userId),
      erasesAt: erasesAtOf(await clockTimestamp(tx), graceDays),
    }));
  }

  /** R1 T206: «إلغاء الحذف», the person's own: the pending instant cleared under the account's lock. */
  async cancelOwn(userId: string): Promise<void> {
    const reopened = await this.#transactions.run(async (tx) => {
      await lockAccount(tx, userId);
      return reopenAccount(tx, userId);
    });
    if (reopened) {
      this.#dependencies.log.info(
        { userId, reason: 'deletion_cancelled' },
        'A deletion was cancelled',
      );
    }
  }

  /**
   * R1 T206: an administrator's «إلغاء الحذف», on the administrator kind's transaction, keyed there
   * (`runOn`, `users.cancelDeletion`); the account's lock first. Refused `CONFLICT` `not_pending`,
   * one info line of ids and the reason, when no deletion is pending (an unknown or erased account
   * included); the router audits it on its first run only.
   */
  async cancelByAdministrator(
    tx: Transaction,
    adminId: string,
    { targetUserId, reason, idempotencyKey }: CancelDeletionInput,
  ): Promise<{ readonly replayed: boolean }> {
    const { replayed } = await this.#dependencies.idempotency.runOn(
      tx,
      {
        scope: 'users.cancelDeletion',
        key: idempotencyKey,
        actorId: adminId,
        input: { targetUserId, reason },
      },
      async (keyed) => {
        await lockAccount(keyed, targetUserId);
        if (!(await reopenAccount(keyed, targetUserId))) {
          this.#dependencies.log.info(
            { adminId, userId: targetUserId, reason: 'not_pending' },
            'An administrator cancellation of a deletion was refused',
          );
          throw markRefusalLogged(
            new DomainError('CONFLICT', undefined, {
              details: [{ path: 'deletion', code: 'not_pending' }],
            }),
          );
        }
        this.#dependencies.log.info(
          { adminId, userId: targetUserId },
          'An administrator cancelled a deletion',
        );
        return null;
      },
    );
    return { replayed };
  }

  /**
   * R1 T206: the sweep's call for one account ⚠️ automatic and final. Under the account's lock, the
   * pending instant read again and judged on the database's clock; once the grace has passed, the
   * two refusals asked again and the erasure run, its work after the commit as the person's own
   * deletion's was. Whether it erased.
   */
  async eraseDue(userId: string): Promise<boolean> {
    const graceDays = await this.graceDays();
    const at = this.#now();
    const live = this.#liveList();
    let erased: ErasureSnapshot | null;
    try {
      erased = await this.#transactions.run(async (tx) => {
        const unbind = bindToTransaction(tx, live);
        try {
          await lockAccount(tx, userId);
          const requestedAt = await readPendingDeletion(tx, userId);
          const now = await clockTimestamp(tx);
          if (requestedAt === null || !isDue(requestedAt, graceDays, now)) return null;
          await this.#refuseOpenMatterOwn(tx, userId);
          return await this.#eraseLocked(tx, userId, at);
        } finally {
          unbind();
        }
      });
    } catch (error: unknown) {
      live.drop();
      throw error;
    }
    if (erased === null) {
      live.drop();
      return false;
    }
    this.#afterCommitOwn(userId, erased, live);
    return true;
  }

  /** L8-4: read by the web page's first step too, which names the days before anything is asked. */
  async graceDays(): Promise<number> {
    return this.#dependencies.settings.read(DELETION_GRACE_SETTING, graceDaysSchema);
  }

  /**
   * T081 of specs/004-sessions (FR-512; SRS FR-ADMIN-22; the notes under T081): `users.delete`, on
   * the administrator kind's transaction, keyed there (`runOn`), without the re-authentication and
   * without T080's count. The account's lock first, then the erasure with the administrator as
   * `actor` (N6). The kind's own list is reused (`publisherOn(tx)`), never a second one bound: the
   * consequences add their events to it, and the work after the commit is queued on it (Q-O2 (a)).
   */
  async deleteByAdministrator(
    tx: Transaction,
    adminId: string,
    { targetUserId, reason, idempotencyKey }: UsersDeleteInput,
  ): Promise<{ readonly replayed: boolean }> {
    const list = publisherOn(tx);
    if (list?.afterCommitDo === undefined) {
      throw new Error(
        'An administrator deletion runs on a transaction its caller kind bound an after-commit list to (T081).',
      );
    }
    const { replayed } = await this.#dependencies.idempotency.runOn(
      tx,
      {
        scope: 'users.delete',
        key: idempotencyKey,
        actorId: adminId,
        input: { targetUserId, reason },
      },
      async (keyed) => {
        await lockAccount(keyed, targetUserId);
        // 005:T031: a teacher's open matters, read under the account's lock (this file's head).
        if ((await readLiveRole(keyed, targetUserId)) === 'teacher') {
          const cause = await this.#openMatterOfTeacher(keyed, targetUserId);
          if (cause !== null)
            throw this.#refusedOpenMatter({ adminId, userId: targetUserId }, cause);
        }
        const erased = await this.#eraseLocked(keyed, targetUserId, this.#now(), {
          actor: { adminId },
        });
        if (erased === null) throw this.#notFound(adminId, targetUserId);
        list.afterCommitDo?.(() => {
          this.#endLiveStreams(targetUserId);
          this.#afterCommit(targetUserId, erased);
        });
        this.#dependencies.log.info(
          { adminId, userId: targetUserId },
          'An administrator deleted an account',
        );
        return null;
      },
    );
    return { replayed };
  }

  /**
   * 005:T031: the first open matter of a teacher an administrator's deletion is refused by, or null:
   * `live` first, then the requests, then the open cases (this file's head, «THE RACE»).
   */
  async #openMatterOfTeacher(tx: Transaction, userId: string): Promise<OpenMatterCause | null> {
    if (await this.#dependencies.ongoingEnrollments.live(tx, userId)) return 'active_enrollments';
    if ((await this.#dependencies.openIjazahRequests.count(tx, userId)) > 0) {
      return 'pending_ijazah_requests';
    }
    if ((await this.#dependencies.openCases.count(tx, userId)) > 0) return 'open_cases';
    return null;
  }

  /** 005:T031: an administrator's deletion refused, after its one info line of ids and the cause. */
  #refusedOpenMatter(
    ids: { readonly adminId: string; readonly userId: string },
    cause: OpenMatterCause,
  ): DomainError {
    this.#dependencies.log.info({ ...ids, reason: cause }, 'An administrator deletion was refused');
    return conflictOf(cause);
  }

  /** T081 (Q-R13 (a)): an unknown or already deleted account, after its one info line of ids. */
  #notFound(adminId: string, userId: string): DomainError {
    this.#dependencies.log.info(
      { adminId, userId, reason: 'not_found' },
      'An administrator deletion was refused',
    );
    return markRefusalLogged(new DomainError('NOT_FOUND'));
  }

  /**
   * The web's email step: the same answer and work for every address (public-pages.md), through
   * T194's waited requests (R1 T206, the follow-up under T194): a code mailed for an account, one
   * written and mailed to nobody otherwise; RATE_LIMITED with the wait alike for both.
   */
  async requestWebCode(email: string): Promise<CodeTurn> {
    const address = normalizeEmail(email);
    const owner = await this.#accounts.findByEmail(address);
    return owner === null
      ? this.#dependencies.codes.requestUnmailed(address, 'account_deletion')
      : this.#dependencies.codes.request(address, 'account_deletion');
  }

  /**
   * The web's confirm step: null when the code was wrong; otherwise the account is closed, as
   * `account.delete` closes it (R1 T206), and the grace's days are answered for the page. A right
   * code whose account is gone or already closed meanwhile was another deletion's: answered alike.
   */
  async confirmWebDeletion(email: string, code: string): Promise<WebDeletion | null> {
    const address = normalizeEmail(email);
    try {
      await this.#dependencies.codes.verify(address, 'account_deletion', code);
    } catch (error: unknown) {
      if (error instanceof DomainError && error.code === 'CODE_INVALID') return null;
      throw error;
    }
    const graceDays = await this.graceDays();
    const owner = await this.#accounts.findByEmail(address);
    if (owner === null) return { graceDays };
    const closed = await this.#transactions.run((tx) => this.#closeOwn(tx, owner.userId));
    if (closed) this.#endLiveStreams(owner.userId);
    return { graceDays };
  }

  /** T066: this deletion's after-commit list, over the process's bus (none bound: nowhere). */
  #liveList(): RequestLive {
    return new RequestLive(this.#dependencies.live ?? unboundBus, this.#dependencies.log);
  }

  /**
   * R1 T206: the person's own deletion's transaction, in the app and on the web: the account's lock
   * first, then the two refusals, then the closure (this file's head, «THE GRACE»); whether it
   * closed the account now (false when it was already closed or is gone).
   */
  async #closeOwn(tx: Transaction, userId: string): Promise<boolean> {
    await lockAccount(tx, userId);
    await this.#refuseOpenMatterOwn(tx, userId);
    const at = await clockTimestamp(tx);
    if (!(await closeAccount(tx, userId, at))) return false;
    await this.#sessions.revokeAll(tx, userId, 'account_deleted', { at });
    this.#dependencies.log.info(
      { userId, reason: 'deletion_requested' },
      'An account was closed until its deletion',
    );
    return true;
  }

  /**
   * T080: an ongoing enrollment refuses the person's own deletion, then (005:T031) a teacher's
   * undecided ijazah request; asked under the account's lock its caller holds.
   */
  async #refuseOpenMatterOwn(tx: Transaction, userId: string): Promise<void> {
    const open = await this.#openMatterOwn(tx, userId);
    if (open !== null) throw this.#refusedOwn(userId, open.cause, open.count);
  }

  /**
   * T080, 005:T031: the open matter that refuses the person's own deletion, by its cause and count,
   * or null; an ongoing enrollment first, then a teacher's undecided ijazah requests (none for a
   * student). 002:T234: `deletionCheck` reads the same, so the page and the deletion never disagree.
   */
  async #openMatterOwn(tx: Transaction, userId: string): Promise<OwnRefusal | null> {
    const ongoing = await this.#dependencies.ongoingEnrollments.count(tx, userId);
    if (ongoing > 0) return { cause: 'active_enrollments', count: ongoing };
    const requests = await this.#dependencies.openIjazahRequests.count(tx, userId);
    if (requests > 0) return { cause: 'pending_ijazah_requests', count: requests };
    return null;
  }

  /**
   * T080: the refusal, after its one info line of ids and the reason. 005:T031: the same shape for a
   * teacher's undecided ijazah requests. R1 T206 (the owner's Q5 (a) of 2026-12-13, replacing
   * Q-J (a)'s «no count»): the count beside the cause, a whole number written as text.
   */
  #refusedOwn(userId: string, cause: OwnRefusal['cause'], count: number): DomainError {
    this.#dependencies.log.info({ userId, reason: cause }, 'An account deletion was refused');
    return markRefusalLogged(
      new DomainError('CONFLICT', undefined, {
        details: [
          { path: 'cause', code: cause },
          { path: 'count', code: String(count) },
        ],
      }),
    );
  }

  /**
   * The erasure under the account's lock (ADR 0015 D3); null when the person was already deleted.
   * `actor`, an administrator's deletion's (T081, N6), reaches every consequence. T175: the person's
   * idempotency keys removed after the erasure (R1 T206: no call of the person's runs then, since the
   * sweep erases; an administrator's key is the administrator's own).
   */
  async #eraseLocked(
    tx: Transaction,
    userId: string,
    at: Date,
    { actor }: { readonly actor?: TerminationActor } = {},
  ): Promise<ErasureSnapshot | null> {
    const snapshot = await readErasureSnapshot(tx, userId);
    if (snapshot === null) return null;
    const banned = await readBannedSignIn(tx, userId);
    // Before the erasure, which takes the address and the identities with it (T097). Of two
    // deletions racing on one person both may keep the hashes; a hash kept twice stays one row.
    if (banned !== null) await this.#banned.keep(tx, banned);
    if (!(await eraseAccount(tx, userId, at))) return null;
    await removeOfActor(tx, userId);
    await this.#sessions.revokeAll(tx, userId, 'account_deleted', { at });
    await this.#dependencies.consequences.onAccountTerminated(tx, userId, 'account_deleted', actor);
    return snapshot;
  }

  /** The proof, before any transaction (decision 5); SIGN_IN_FAILED for anything it refuses. */
  async #prove(userId: string, reauth: Reauth): Promise<void> {
    if (reauth.kind === 'provider') {
      // The mark is taken first, so a captured token and nonce replay nothing, refused or not.
      if (!(await this.#takeNonce(reauth.nonce))) throw proofRefused();
      const proof = await readDeletionProof(this.#dependencies.database, userId);
      if (proof === null || !(await this.#provesIdentity(proof, reauth))) throw proofRefused();
      return;
    }
    const proof = await readDeletionProof(this.#dependencies.database, userId);
    const stored = proof?.passwordHash ?? (await this.#decoy);
    const { valid } = await this.#passwords.verify(reauth.password, stored);
    if (!valid || proof?.passwordHash == null) throw proofRefused();
  }

  /** Whether the token proves one of the caller's own identities. */
  async #provesIdentity(
    proof: DeletionProof,
    reauth: Extract<Reauth, { kind: 'provider' }>,
  ): Promise<boolean> {
    for (const identity of proof.identities) {
      try {
        const proven = await this.#dependencies.signIn.verifyIdentityToken({
          provider: identity.provider,
          token: reauth.identityToken,
          nonce: reauth.nonce,
        });
        if (proven.provider === identity.provider && proven.subject === identity.subject) {
          return true;
        }
      } catch (error: unknown) {
        if (!(error instanceof IdentityTokenError)) throw error;
      }
    }
    return false;
  }

  async #takeNonce(nonce: string): Promise<boolean> {
    try {
      return await this.#dependencies.marks.take('provider-nonce', nonce);
    } catch (error: unknown) {
      // A nonce of a shape no mark can have was never minted (`sign-in.service.ts`).
      if (error instanceof TypeError) return false;
      throw error;
    }
  }

  /**
   * The person's own deletion's work after its commit: the person's `account`, then what the
   * consequences added to the deletion's own list (T066), then the rest.
   */
  #afterCommitOwn(userId: string, erased: ErasureSnapshot, live: RequestLive): void {
    this.#endLiveStreams(userId);
    // T066: what the consequences added on the deletion's transaction, now that it has committed.
    live.flush();
    this.#afterCommit(userId, erased);
  }

  /**
   * The work after the commit, each part on its own, detached from the request; an administrator's
   * deletion runs it from the kind's list (T081), the person's `account` first.
   */
  #afterCommit(userId: string, { email, grants }: ErasureSnapshot): void {
    // Through a resolved promise, so a part that throws before it returns one (the grant's
    // decryption) is reported like a rejection and never escapes into the answered request.
    const reported = (work: () => Promise<void>) =>
      Promise.resolve()
        .then(work)
        .catch((error: unknown) => this.#report(error));
    const files = this.#dependencies.fileErasures ?? [];
    const hold = this.#dependencies.fileHold;
    this.#defer(
      Promise.all([
        reported(async () => {
          if (hold !== undefined && (await hold.filesHeld(userId))) return;
          await Promise.all([
            reported(() => this.#removePhoto(userId)),
            ...files.map((erasure) => reported(() => erasure.eraseFilesOf(userId))),
          ]);
        }),
        ...grants.map(({ identityId, refreshTokenEncrypted }) =>
          reported(() =>
            this.#dependencies.signIn.revoke({
              provider: 'apple',
              refreshToken: this.#cipher.decrypt(refreshTokenEncrypted, GRANT_COLUMN, identityId),
            }),
          ),
        ),
        this.#mail(email),
      ]).then(() => undefined),
    );
  }

  /**
   * The person's `account`, after the commit (T063; research R-324, item 6): their streams read
   * `account.me` and end. A publish that fails loses a hint only: logged without its payload, never
   * retried; the stream still ends at its access token's expiry.
   */
  #endLiveStreams(userId: string): void {
    try {
      this.#dependencies.live?.publish({ to: [userId], event: { type: 'account' } });
    } catch (error: unknown) {
      this.#dependencies.log.warn(
        { eventType: 'account', errorName: error instanceof Error ? error.name : 'unknown' },
        'A live event could not be published; it is not retried',
      );
    }
  }

  /** The photo's file removed, and its key cleared only once it is gone. */
  async #removePhoto(userId: string): Promise<void> {
    const photo = await this.#photos.heldOf(userId);
    if (photo === null) return;
    await this.#dependencies.storage.remove(photo.storageKey);
    await this.#photos.clear(photo);
  }

  async #mail(email: string | null): Promise<void> {
    if (email === null) return;
    try {
      await this.#dependencies.email.deliver({ to: email, ...renderDeletionMail() });
    } catch (error: unknown) {
      this.#dependencies.log.warn(
        { err: error instanceof Error ? error.name : 'unknown', mail: 'account_deleted' },
        'A deletion confirmation mail could not be delivered',
      );
    }
  }
}

/** The refusal of a deletion while a matter of the person is open: `CONFLICT` naming its cause, no count. */
function conflictOf(cause: OpenMatterCause): DomainError {
  return markRefusalLogged(
    new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] }),
  );
}
