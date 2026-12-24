// T006 of specs/005-certification: the teacher's ijazah request (FR-603, FR-608, FR-627, FR-628;
// research R-403, R-404; P4 (a), DEC-72; the note under T006, Q1 to Q4, Q14, Q-A1 to Q-A4). The
// specs are ijazah-request.service.spec.ts's and tests/db-integrity/ijazah-requests.spec.ts's.
//
// SEND (`teacher.ijazahRequests.send`, keyed `run`, scope `teacher.ijazahRequests.send`):
//   1. a replay answers its stored outcome first (`completed`) and copies nothing;
//   2. the request's id is drawn and the teacher's current signature copied under
//      `ijazah-requests/<id>/signature.<ext>` through `StoragePort.read` and `put`, outside any
//      transaction, so no lock waits on the storage port (T003's precedent);
//   3. in the keyed transaction, the kernel row's order (specs/004-sessions/contracts/kernel.md, the
//      ijazah request's row): the enrollment read with no lock for its parties (they never change),
//      then `users` (the teacher and the student, one call, id order), then the enrollment, then the
//      credential (catalog's locked read), then the request's insert; lock, then read (rule 1): the
//      standing, the status, the bar, the name and the open requests are read under the locks.
//      FR-603's refusals, each one info line of ids and its reason, CONFLICT with its code:
//      `not_active`, `not_ijazah_track`, `not_completed` (005:T035, SRS DEC-141: the enrollment still
//      runs; Completed is 004's `completeIfDue`: every session settled, every make-up among them, no
//      remedy owed, the last window closed; no time limit after it), `student_barred`,
//      `no_credential` (PR #175 r1 D1: the enrollment's package names no ijazah, or one no longer
//      approved, whatever else the teacher holds), `no_signature`, `request_open`, `already_issued`; an enrollment not the
//      teacher's, not there, or neither confirmed nor completed answers NOT_FOUND; a completion date after the teacher's today in the teacher's
//      zone is VALIDATION_FAILED;
//   4. the freeze: the chain (generations origin first, the holder name appended, FR-ISNAD-7), the
//      holder name, the printed riwaya and tariq (Q5 (c)) and the copy's key; `awaiting_student_name`
//      while the student holds no certificate name, `pending` otherwise;
//   5. a refused transaction, its commit included, removes the copy; a concurrent duplicate that
//      committed first is answered from its row and this copy removed;
//   6. the live event `ijazahRequest` to both parties, after the commit (the request's list).
//
// PREVIEW and GET read with no lock. THE PORTS, each on the caller's transaction:
//   - `EnrollmentIjazahRequests.of` (booking's): every enrollment's latest request in one read;
//   - `AwaitingNameRelease.release` (identity's, the student's `users` row already locked): the
//     student's waiting requests locked, then moved to `pending`; T032: then the student's ijazahs
//     not yet signed off locked, their printed name re-frozen from the name now held; 005:T019
//     (Q-T1 (a)): each released request's `ijazahRequest` to its teacher and student through the
//     list the setter bound to the transaction (the student's own set binds the request's,
//     `certificate-name.service.ts`; the administrator kind binds its own), sent after the commit;
//     requests waiting and no list bound is a refusal before any write;
//   - `OpenRequestsRefreeze.refreeze` (catalog's, the credential's row held by the correction's
//     write): the credential's open requests locked, then re-frozen from it (P4 (a)); T032: then the
//     ijazahs of that credential not yet signed off locked, their chain, teacher's name, riwaya and
//     tariq re-frozen (DEC-72);
//   - T032 for both (FR-629, R-403): the kernel row's order (the caller's lock, the requests, then the
//     ijazahs); each re-frozen ijazah's generation raised and its rendering cleared on the caller's
//     transaction, `render-certificate` enqueued for the new generation only after the caller's commit
//     (the after-commit list it bound; none bound and an ijazah to re-freeze is a refusal). A signed-off
//     or revoked ijazah is never touched (SC-604). ⚠️ Automatic: the previous PDF is replaced;
//   - the deletion's consequence (identity's `AccountConsequences`, the student's row locked): the
//     student's open requests locked, closed and their copies' keys cleared on the transaction, each
//     file removed once after the commit, a failed removal logged by ids and left to the orphan sweep
//     (the follow-up under T003; Q14 (a)). ⚠️ Automatic and final.
// Every line names ids and a reason, never a name, the chain or a key (R-SEC-2).
import type {
  EnrollmentIjazahRequest,
  IdempotentProcedure,
  IjazahRequestsGetInput,
  IjazahRequestsGetOutput,
  IjazahRequestsPreviewInput,
  IjazahRequestsPreviewOutput,
  IjazahRequestsSendInput,
  IjazahRequestsSendOutput,
  IjazahRequestStatus,
} from '@ijazah/contracts';
import { dateColumnOf, localDateIn } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { type LivePublisher, onList, publisherOn } from '../../platform/live/live-publisher.js';
import type { StoragePort } from '../../platform/ports/storage/storage.port.js';
import type { CredentialChain, NamingPackage } from '../catalog/index.js';
import type { AccountConsequence } from '../identity/index.js';
import type { RenderQueue } from './ijazah-decision.service.js';
import { certificateWords, printedDate } from './template/certificate-words.js';

export type { CredentialChain };

/** The enrollment as the request reads it (booking's entry). */
export interface IjazahEnrollment {
  readonly id: string;
  readonly teacherUserId: string;
  readonly studentUserId: string;
  readonly packageId: string;
  readonly subjectId: string;
  readonly track: 'recitation' | 'ijazah_track';
  readonly status: string;
}

/** A person's standing as identity reads it (`readStanding`). */
export interface RequestStanding {
  readonly accountStatus: string;
  readonly teacher: { readonly verificationStatus: string } | null;
}

/** A request as it is written at send. */
export interface NewIjazahRequest {
  readonly id: string;
  readonly enrollmentId: string;
  readonly teacherUserId: string;
  readonly studentUserId: string;
  readonly subjectId: string;
  readonly completionDate: string;
  readonly language: 'ar' | 'en';
  status: IjazahRequestStatus;
  chainSnapshot: readonly (readonly string[])[];
  teacherNamePrinted: string;
  riwayaPrinted: string;
  tariqPrinted: string | null;
  signatureStorageKey: string | null;
}

/** What a re-freeze writes on an open request. */
export type RequestRefreeze = Pick<
  NewIjazahRequest,
  'chainSnapshot' | 'teacherNamePrinted' | 'riwayaPrinted' | 'tariqPrinted'
>;

/** A request as a party reads it. */
export interface RequestRead {
  readonly id: string;
  readonly enrollmentId: string;
  readonly status: IjazahRequestStatus;
  /** 002:T240: the riwaya as printed, the ijazah's once there is one. */
  readonly riwayaPrinted: string;
  readonly reason: string | null;
  readonly ijazahId: string | null;
  /** 005:T010 (Q-E2 (a)): the approved request's ijazah was revoked. */
  readonly revoked: boolean;
}

/** An open request, its enrollment and teacher, and its copy's key. */
export interface OpenRequest {
  readonly id: string;
  /** 005:T019 (Q-T1): the release's event names the enrollment, to its teacher and student. */
  readonly enrollmentId: string;
  readonly teacherUserId: string;
  readonly status: IjazahRequestStatus;
  readonly signatureStorageKey: string | null;
}

/**
 * 005:T047 (decision 11): where a request that waits for the student's name records their push, on
 * the send's transaction (R-HONEST-5: the enrollment's id alone); `main.ts` binds the one writer.
 */
export interface CertificateNameNotices {
  record(
    tx: Transaction,
    notice: {
      readonly userId: string;
      readonly type: 'certificate_name_requested';
      readonly payload: { readonly enrollmentId: string };
    },
  ): Promise<unknown>;
}

/** What the request reads, locks and writes, each on the call's transaction. */
export interface IjazahRequestStore {
  enrollmentOf(tx: Transaction, enrollmentId: string): Promise<IjazahEnrollment | null>;
  standingOf(tx: Transaction, userId: string): Promise<RequestStanding | null>;
  timezoneOf(tx: Transaction, userId: string): Promise<string | null>;
  /** The approved credential the enrollment's package names, with no lock (the preview). */
  chainOf(tx: Transaction, naming: NamingPackage): Promise<CredentialChain | null>;
  /** The same, locked FOR UPDATE and read under the lock (the send). */
  lockedChainOf(tx: Transaction, naming: NamingPackage): Promise<CredentialChain | null>;
  chainById(tx: Transaction, credentialId: string): Promise<CredentialChain | null>;
  certificateNameOf(tx: Transaction, studentUserId: string): Promise<string | null>;
  signatureKeyOf(tx: Transaction, teacherUserId: string): Promise<string | null>;
  /** 005:T036: the declared gender of each account read; a deleted one is absent. */
  gendersOf(
    tx: Transaction,
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, 'male' | 'female'>>;
  /** 005:T036: the subject's Arabic name, as the certificate prints it. */
  subjectNameOf(tx: Transaction, subjectId: string): Promise<string | null>;
  lockAccounts(tx: Transaction, userIds: readonly string[]): Promise<void>;
  lockEnrollment(tx: Transaction, enrollmentId: string): Promise<void>;
  lockRequests(tx: Transaction, ids: readonly string[]): Promise<void>;
  hasOpenBar(tx: Transaction, userId: string): Promise<boolean>;
  hasOpenRequest(tx: Transaction, enrollmentId: string): Promise<boolean>;
  hasUnrevokedIjazah(tx: Transaction, enrollmentId: string): Promise<boolean>;
  insert(tx: Transaction, row: NewIjazahRequest): Promise<void>;
  latestAmong(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, RequestRead>>;
  openOfStudent(tx: Transaction, studentUserId: string): Promise<readonly OpenRequest[]>;
  /** The open requests on packages that name the credential. */
  openOfCredential(tx: Transaction, credentialId: string): Promise<readonly string[]>;
  releaseAwaiting(tx: Transaction, ids: readonly string[]): Promise<void>;
  refreezeOpen(tx: Transaction, ids: readonly string[], refreeze: RequestRefreeze): Promise<void>;
  closeOpen(tx: Transaction, ids: readonly string[]): Promise<void>;
  // 005:T032: the ports reach the ijazahs not yet signed off.
  unsignedIjazahsOfCredential(tx: Transaction, credentialId: string): Promise<readonly string[]>;
  unsignedIjazahsOfStudent(tx: Transaction, studentUserId: string): Promise<readonly string[]>;
  lockIjazahs(tx: Transaction, ids: readonly string[]): Promise<void>;
  refreezeIjazahs(
    tx: Transaction,
    ids: readonly string[],
    refreeze: RequestRefreeze,
  ): Promise<readonly RerenderedIjazah[]>;
  renameIjazahs(
    tx: Transaction,
    ids: readonly string[],
    studentNamePrinted: string,
  ): Promise<readonly RerenderedIjazah[]>;
}

/** 005:T032: an ijazah re-frozen and the generation its render is enqueued for. */
export interface RerenderedIjazah {
  readonly id: string;
  readonly generation: number;
}

/** The lines the request writes: ids and a reason. */
export interface IjazahRequestLog {
  info(fields: Readonly<Record<string, unknown>>, message: string): void;
  warn(fields: Readonly<Record<string, unknown>>, message: string): void;
}

export interface IjazahRequestDependencies {
  readonly transactions: Transactions;
  readonly store: IjazahRequestStore;
  readonly storage: Pick<StoragePort, 'read' | 'put' | 'remove'>;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run' | 'completed'>;
  /** A new row's id, drawn by the database before the copy is stored (`row-id.ts`). */
  readonly drawId: () => Promise<string>;
  /** The database's clock on the transaction: the teacher's today. */
  readonly clock: (tx: Transaction) => Promise<Date>;
  readonly log: IjazahRequestLog;
  /** 005:T032: `render-certificate`, enqueued after the caller's commit for a re-frozen ijazah. */
  readonly renders: RenderQueue;
  /** 005:T047: none bound, none told. */
  readonly nameNotices?: CertificateNameNotices;
}

/** 005:T032: the caller's after-commit list, its `afterCommitDo` present. */
interface RerenderList {
  afterCommitDo(action: () => void): void;
}

/** An after-commit list a deletion binds to its transaction (`publisherOn`). */
export type AfterCommitList = Pick<LivePublisher, 'afterCommitDo'>;

const SEND_SCOPE: IdempotentProcedure = 'teacher.ijazahRequests.send';

/** The two types a signature is, and the copy's extension (T003's kind). */
const EXTENSION_OF: Readonly<Record<string, string>> = { 'image/png': 'png', 'image/jpeg': 'jpg' };

/** The enrollment states a request is answered on: `confirmed` by its refusal (005:T035; R-404). */
const ANSWERED: ReadonlySet<string> = new Set(['confirmed', 'completed']);

type Refusal =
  | 'not_active'
  | 'not_ijazah_track'
  | 'not_completed'
  | 'no_credential'
  | 'no_signature'
  | 'student_barred'
  | 'request_open'
  | 'already_issued';

/** The copy stored before the transaction. */
interface StoredCopy {
  readonly key: string;
}

export class IjazahRequestService {
  readonly #dependencies: IjazahRequestDependencies;

  constructor(dependencies: IjazahRequestDependencies) {
    this.#dependencies = dependencies;
  }

  /** `teacher.ijazahRequests.preview`: the certificate as it will be filled (FR-IJAZAH-15). */
  async preview(
    teacherUserId: string,
    input: IjazahRequestsPreviewInput,
  ): Promise<IjazahRequestsPreviewOutput> {
    const { transactions, store } = this.#dependencies;
    return transactions.run(async (tx) => {
      const enrollment = await this.#teachersEnrollment(tx, teacherUserId, input.enrollmentId);
      const ids = { teacherUserId, enrollmentId: enrollment.id };
      const issueDate = await this.#checkedDate(tx, teacherUserId, input.completionDate, ids);
      if (enrollment.track !== 'ijazah_track') throw this.#refused(ids, 'not_ijazah_track');
      if (enrollment.status !== 'completed') throw this.#refused(ids, 'not_completed');
      const chain = await store.chainOf(tx, enrollment);
      if (chain === null) throw this.#refused(ids, 'no_credential');
      const genders = await store.gendersOf(tx, [teacherUserId, enrollment.studentUserId]);
      const teacherGender = genders.get(teacherUserId);
      const studentGender = genders.get(enrollment.studentUserId);
      const subjectName = await store.subjectNameOf(tx, enrollment.subjectId);
      // A deleted student's ended enrollment has no certificate to word.
      if (teacherGender === undefined || studentGender === undefined || subjectName === null) {
        throw this.#notFound(ids, 'party_missing');
      }
      // 005:T036: the sentences the certificate prints, for the text shown without its picture.
      const generations = frozenChainOf(chain);
      const { chainLine, beforeName, afterName } = certificateWords({
        teacherGender,
        studentGender,
        subjectName,
        riwaya: chain.riwaya,
        tariq: chain.tariq,
        generations,
        completionDate: printedDate(dateColumnOf(input.completionDate), 'ar'),
        issued: null,
      });
      return {
        words: { chainLine, beforeName, afterName },
        chain: generations.map((names) => [...names]),
        teacherName: chain.holderName,
        riwaya: chain.riwaya,
        tariq: chain.tariq,
        // Review 3, L3-1 (the owner, 2026-12-23): after a gender correction the request stays open to
        // the teacher, with no name of the student (R-GENDER-1).
        ...(teacherGender === studentGender
          ? { studentName: await store.certificateNameOf(tx, enrollment.studentUserId) }
          : { studentName: null, studentNameWithheld: true as const }),
        dates: { completionDate: input.completionDate, issueDate },
      };
    });
  }

  /**
   * 005:T036: what `previewImage` asks before anything is queued: the send's own refusals, in its
   * order, with no lock and nothing written. Its transaction has ended when it answers, so none is
   * open while the picture is waited for. The send decides again under its locks.
   */
  async checkPreview(teacherUserId: string, input: IjazahRequestsPreviewInput): Promise<void> {
    const { transactions, store } = this.#dependencies;
    await transactions.run(async (tx) => {
      const enrollment = await this.#teachersEnrollment(tx, teacherUserId, input.enrollmentId);
      const ids = { teacherUserId, enrollmentId: enrollment.id };
      await this.#checkedDate(tx, teacherUserId, input.completionDate, ids);
      if (!isActiveTeacher(await store.standingOf(tx, teacherUserId))) {
        throw this.#refused(ids, 'not_active');
      }
      if (enrollment.track !== 'ijazah_track') throw this.#refused(ids, 'not_ijazah_track');
      if (enrollment.status !== 'completed') throw this.#refused(ids, 'not_completed');
      if (await store.hasOpenBar(tx, enrollment.studentUserId)) {
        throw this.#refused(ids, 'student_barred');
      }
      if ((await store.chainOf(tx, enrollment)) === null) {
        throw this.#refused(ids, 'no_credential');
      }
      if ((await store.signatureKeyOf(tx, teacherUserId)) === null) {
        throw this.#refused(ids, 'no_signature');
      }
      if (await store.hasOpenRequest(tx, enrollment.id)) throw this.#refused(ids, 'request_open');
      if (await store.hasUnrevokedIjazah(tx, enrollment.id)) {
        throw this.#refused(ids, 'already_issued');
      }
    });
  }

  /** `teacher.ijazahRequests.send`: the request, frozen (this file's head, SEND). */
  async send(
    teacherUserId: string,
    { idempotencyKey, ...input }: IjazahRequestsSendInput,
    live: LivePublisher,
  ): Promise<IjazahRequestsSendOutput> {
    const { idempotency, drawId, nameNotices } = this.#dependencies;
    const request = { scope: SEND_SCOPE, key: idempotencyKey, actorId: teacherUserId, input };
    const replayed = await idempotency.completed<IjazahRequestsSendOutput>(request);
    if (replayed !== undefined) return replayed;
    const requestId = await drawId();
    const copy = await this.#copySignature(teacherUserId, requestId);
    let outcome: IjazahRequestsSendOutput;
    try {
      outcome = await idempotency.run(request, async (tx) => {
        const sent = await this.#sendLocked(tx, teacherUserId, input, requestId, copy);
        if (sent.status === 'awaiting_student_name') {
          // 005:T047: the student's account is held by the send's own locks.
          await onList(tx, live, async () =>
            nameNotices?.record(tx, {
              userId: sent.studentUserId,
              type: 'certificate_name_requested',
              payload: { enrollmentId: input.enrollmentId },
            }),
          );
        }
        live.afterCommit([teacherUserId, sent.studentUserId], {
          type: 'ijazahRequest',
          enrollmentId: input.enrollmentId,
        });
        return { requestId, status: sent.status };
      });
    } catch (error: unknown) {
      await this.#removeCopy(copy, { teacherUserId, requestId });
      throw error;
    }
    // A concurrent duplicate committed first: its request is the answer, this copy is unused.
    if (outcome.requestId !== requestId) await this.#removeCopy(copy, { teacherUserId, requestId });
    return outcome;
  }

  /** `teacher.ijazahRequests.get`: the enrollment's latest request, or null. */
  async get(
    teacherUserId: string,
    { enrollmentId }: IjazahRequestsGetInput,
  ): Promise<IjazahRequestsGetOutput> {
    const { transactions, store } = this.#dependencies;
    return transactions.run(async (tx) => {
      const enrollment = await store.enrollmentOf(tx, enrollmentId);
      if (enrollment === null || enrollment.teacherUserId !== teacherUserId) {
        throw new DomainError('NOT_FOUND');
      }
      const latest = (await store.latestAmong(tx, [enrollmentId])).get(enrollmentId);
      return { request: latest === undefined ? null : { requestId: latest.id, ...readOf(latest) } };
    });
  }

  /** `EnrollmentIjazahRequests.of` (booking's port): each enrollment's latest request, one read. */
  async of(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, EnrollmentIjazahRequest>> {
    if (enrollmentIds.length === 0) return new Map();
    const latest = await this.#dependencies.store.latestAmong(tx, enrollmentIds);
    return new Map([...latest].map(([enrollmentId, read]) => [enrollmentId, readOf(read)]));
  }

  /** 005:T047: `EnrollmentIjazahRequests.awaitingName` (booking's port): the student's oldest. */
  async awaitingName(
    tx: Transaction,
    studentUserId: string,
  ): Promise<{ readonly enrollmentId: string; readonly teacherUserId: string } | null> {
    const open = await this.#dependencies.store.openOfStudent(tx, studentUserId);
    const waiting = open.find(({ status }) => status === 'awaiting_student_name');
    return waiting === undefined
      ? null
      : { enrollmentId: waiting.enrollmentId, teacherUserId: waiting.teacherUserId };
  }

  /** `AwaitingNameRelease.release` (identity's port): the student's account is already locked. */
  async release(tx: Transaction, studentUserId: string): Promise<void> {
    const { store } = this.#dependencies;
    const awaiting = (await store.openOfStudent(tx, studentUserId)).filter(
      ({ status }) => status === 'awaiting_student_name',
    );
    const waiting = awaiting.map(({ id }) => id);
    // 005:T032: the student's ijazahs not yet signed off, re-frozen after the requests.
    const issued = await store.unsignedIjazahsOfStudent(tx, studentUserId);
    const list = this.#rerenderListFor(tx, issued, { studentUserId });
    const live = this.#releaseListFor(tx, waiting, studentUserId);
    if (live !== null) {
      await store.lockRequests(tx, waiting);
      await store.releaseAwaiting(tx, waiting);
      // 005:T019 (Q-T1 (a)): each released request's parties read it again once the setter commits.
      for (const { enrollmentId, teacherUserId } of awaiting) {
        live.afterCommit([teacherUserId, studentUserId], { type: 'ijazahRequest', enrollmentId });
      }
    }
    if (list === null) return;
    const name = await store.certificateNameOf(tx, studentUserId);
    // The setter wrote the name on this transaction, so a student with no name has nothing to print.
    if (name === null) return;
    await store.lockIjazahs(tx, issued);
    this.#rerenderAfterCommit(list, await store.renameIjazahs(tx, issued, name), 'name_refrozen');
  }

  /** `OpenRequestsRefreeze.refreeze` (catalog's port): the credential's row is already held. */
  async refreeze(tx: Transaction, credentialId: string): Promise<void> {
    const { store } = this.#dependencies;
    const chain = await store.chainById(tx, credentialId);
    if (chain === null) return;
    const open = await store.openOfCredential(tx, credentialId);
    // 005:T032: the credential's ijazahs not yet signed off, re-frozen after the requests (DEC-72).
    const issued = await store.unsignedIjazahsOfCredential(tx, credentialId);
    const list = this.#rerenderListFor(tx, issued, { credentialId });
    if (open.length > 0) {
      await store.lockRequests(tx, open);
      await store.refreezeOpen(tx, open, frozenOf(chain));
    }
    if (list === null) return;
    await store.lockIjazahs(tx, issued);
    this.#rerenderAfterCommit(
      list,
      await store.refreezeIjazahs(tx, issued, frozenOf(chain)),
      'chain_refrozen',
    );
  }

  /**
   * 005:T032: the caller's after-commit list when there are ijazahs to re-freeze, null when there are
   * none; refused before any write when the caller bound none, so a re-render is never lost silently.
   */
  #rerenderListFor(
    tx: Transaction,
    issued: readonly string[],
    ids: Readonly<Record<string, string>>,
  ): RerenderList | null {
    if (issued.length === 0) return null;
    const list = publisherOn(tx);
    if (list?.afterCommitDo === undefined) {
      this.#dependencies.log.info(
        { ...ids, reason: 'no_after_commit_list' },
        'An ijazah re-freeze was refused',
      );
      throw new Error(
        'An ijazah is re-frozen on a transaction its caller bound an after-commit list to (T032, R-API-13), so its new generation is rendered only once the re-freeze has committed.',
      );
    }
    return { afterCommitDo: list.afterCommitDo.bind(list) };
  }

  /**
   * 005:T019 (Q-T1 (a)): the setter's list when requests wait for the name, null when none do;
   * refused before any write when the caller bound none, so a released request's event is never
   * lost silently (as `#rerenderListFor`).
   */
  #releaseListFor(
    tx: Transaction,
    waiting: readonly string[],
    studentUserId: string,
  ): Pick<LivePublisher, 'afterCommit'> | null {
    if (waiting.length === 0) return null;
    const list = publisherOn(tx);
    if (list === undefined) {
      this.#dependencies.log.info(
        { studentUserId, reason: 'no_after_commit_list' },
        'An ijazah request release was refused',
      );
      throw new Error(
        "A student's waiting ijazah requests are released on a transaction its caller bound an after-commit list to (T019, Q-T1), so each request's parties hear of it once the name has committed.",
      );
    }
    return list;
  }

  /** 005:T032: each re-frozen ijazah logged, its new generation enqueued once the caller commits. */
  #rerenderAfterCommit(
    list: RerenderList,
    rerendered: readonly RerenderedIjazah[],
    reason: 'chain_refrozen' | 'name_refrozen',
  ): void {
    const { renders, log } = this.#dependencies;
    for (const { id, generation } of rerendered) {
      log.info({ ijazahId: id, generation, reason }, 'An ijazah was re-frozen');
    }
    if (rerendered.length === 0) return;
    list.afterCommitDo(() => {
      void Promise.all(
        rerendered.map(async ({ id, generation }) => {
          try {
            await renders.enqueue(id, generation);
          } catch {
            // A lost enqueue leaves the ijazah unrendered and visible as such; `ijazahs.rerender` fixes it.
            log.warn(
              { ijazahId: id, generation, reason: 'enqueue_failed' },
              "A re-frozen ijazah's rendering could not be queued",
            );
          }
        }),
      );
    });
  }

  /**
   * The deletion's consequence (identity's `AccountConsequences`): a deleted student's open
   * requests closed. ⚠️ Automatic and final (this file's head).
   */
  deletionConsequence(): AccountConsequence {
    return async (tx, userId, cause) => {
      if (cause !== 'account_deleted') return;
      await this.closeOfDeletedStudent(tx, userId, publisherOn(tx));
    };
  }

  /** Closes the student's open requests on `tx`; each copy removed once `list` runs its work. */
  async closeOfDeletedStudent(
    tx: Transaction,
    studentUserId: string,
    list: AfterCommitList | undefined,
  ): Promise<void> {
    const { store, log } = this.#dependencies;
    const open = await store.openOfStudent(tx, studentUserId);
    if (open.length === 0) return;
    if (list?.afterCommitDo === undefined) {
      log.info(
        { studentUserId, reason: 'no_after_commit_list' },
        'An ijazah request close was refused',
      );
      throw new Error(
        "A deleted student's ijazah requests close on a transaction its caller bound an after-commit list to (T006, Q14), so each copy is removed only once the closing has committed.",
      );
    }
    const ids = open.map(({ id }) => id);
    await store.lockRequests(tx, ids);
    // Read again under the locks: a request decided meanwhile keeps its copy and its state.
    const closing = (await store.openOfStudent(tx, studentUserId)).filter(({ id }) =>
      ids.includes(id),
    );
    await store.closeOpen(
      tx,
      closing.map(({ id }) => id),
    );
    for (const { id } of closing) {
      log.info(
        { requestId: id, studentUserId, reason: 'student_deleted' },
        'An ijazah request was closed',
      );
    }
    list.afterCommitDo(() => {
      void this.#removeClosedCopies(closing, studentUserId);
    });
  }

  async #removeClosedCopies(closed: readonly OpenRequest[], studentUserId: string): Promise<void> {
    const { storage, log } = this.#dependencies;
    await Promise.all(
      closed.map(async ({ id, signatureStorageKey }) => {
        if (signatureStorageKey === null) return;
        try {
          await storage.remove(signatureStorageKey);
        } catch {
          log.warn(
            { requestId: id, studentUserId },
            "A closed ijazah request's signature copy could not be removed",
          );
        }
      }),
    );
  }

  /** The locked part of a send (this file's head, SEND, step 3 and 4). */
  async #sendLocked(
    tx: Transaction,
    teacherUserId: string,
    input: IjazahRequestsPreviewInput,
    requestId: string,
    copy: StoredCopy | null,
  ): Promise<{
    readonly status: 'awaiting_student_name' | 'pending';
    readonly studentUserId: string;
  }> {
    const { store } = this.#dependencies;
    const seen = await this.#teachersEnrollment(tx, teacherUserId, input.enrollmentId);
    const ids = { teacherUserId, enrollmentId: seen.id };
    await this.#checkedDate(tx, teacherUserId, input.completionDate, ids);
    await store.lockAccounts(tx, [seen.teacherUserId, seen.studentUserId]);
    await store.lockEnrollment(tx, seen.id);
    const enrollment = await this.#teachersEnrollment(tx, teacherUserId, seen.id);
    if (!isActiveTeacher(await store.standingOf(tx, teacherUserId))) {
      throw this.#refused(ids, 'not_active');
    }
    if (enrollment.track !== 'ijazah_track') throw this.#refused(ids, 'not_ijazah_track');
    if (enrollment.status !== 'completed') throw this.#refused(ids, 'not_completed');
    if (await store.hasOpenBar(tx, enrollment.studentUserId)) {
      throw this.#refused(ids, 'student_barred');
    }
    const chain = await store.lockedChainOf(tx, enrollment);
    if (chain === null) throw this.#refused(ids, 'no_credential');
    if (copy === null) throw this.#refused(ids, 'no_signature');
    if (await store.hasOpenRequest(tx, enrollment.id)) throw this.#refused(ids, 'request_open');
    if (await store.hasUnrevokedIjazah(tx, enrollment.id)) {
      throw this.#refused(ids, 'already_issued');
    }
    const named = (await store.certificateNameOf(tx, enrollment.studentUserId)) !== null;
    const status = named ? 'pending' : 'awaiting_student_name';
    await store.insert(tx, {
      id: requestId,
      enrollmentId: enrollment.id,
      teacherUserId,
      studentUserId: enrollment.studentUserId,
      subjectId: enrollment.subjectId,
      completionDate: input.completionDate,
      // T038 (SRS DEC-141; FR-LOC-4 as amended): certificates are Arabic only; the column keeps it.
      language: 'ar',
      status,
      ...frozenOf(chain),
      signatureStorageKey: copy.key,
    });
    this.#dependencies.log.info({ ...ids, requestId, status }, 'An ijazah request was sent');
    return { status, studentUserId: enrollment.studentUserId };
  }

  /** The teacher's own enrollment, confirmed or completed; NOT_FOUND otherwise, logged. */
  async #teachersEnrollment(
    tx: Transaction,
    teacherUserId: string,
    enrollmentId: string,
  ): Promise<IjazahEnrollment> {
    const enrollment = await this.#dependencies.store.enrollmentOf(tx, enrollmentId);
    if (enrollment === null || enrollment.teacherUserId !== teacherUserId) {
      throw this.#notFound({ teacherUserId, enrollmentId }, 'not_found');
    }
    if (!ANSWERED.has(enrollment.status)) {
      throw this.#notFound({ teacherUserId, enrollmentId }, 'enrollment_not_requestable');
    }
    return enrollment;
  }

  /** The teacher's today in the teacher's zone, refusing a completion date after it. */
  async #checkedDate(
    tx: Transaction,
    teacherUserId: string,
    completionDate: string,
    ids: Readonly<Record<string, string>>,
  ): Promise<string> {
    const { store, clock, log } = this.#dependencies;
    const timezone = await store.timezoneOf(tx, teacherUserId);
    // A signed-in teacher's account is live (the caller kind read it on this request).
    if (timezone === null)
      throw new Error('ijazah request: a signed-in teacher without an account');
    const today = localDateIn(await clock(tx), timezone);
    if (completionDate > today) {
      log.info({ ...ids, reason: 'completion_in_future' }, 'An ijazah request was refused');
      throw markRefusalLogged(
        new DomainError('VALIDATION_FAILED', undefined, {
          details: [{ path: 'completionDate', code: 'in_future' }],
        }),
      );
    }
    return today;
  }

  /** The signature's copy, stored outside any transaction; null without a signature. */
  async #copySignature(teacherUserId: string, requestId: string): Promise<StoredCopy | null> {
    const { transactions, store, storage } = this.#dependencies;
    const current = await transactions.run((tx) => store.signatureKeyOf(tx, teacherUserId));
    if (current === null) return null;
    const { body, contentType } = await storage.read(current);
    const extension = EXTENSION_OF[contentType];
    if (extension === undefined) {
      throw new Error('ijazah request: a stored signature that is neither a PNG nor a JPEG');
    }
    const key = `ijazah-requests/${requestId}/signature.${extension}`;
    await storage.put(key, body, contentType);
    return { key };
  }

  async #removeCopy(
    copy: StoredCopy | null,
    ids: { readonly teacherUserId: string; readonly requestId: string },
  ): Promise<void> {
    if (copy === null) return;
    try {
      await this.#dependencies.storage.remove(copy.key);
    } catch {
      this.#dependencies.log.warn(
        ids,
        "A refused ijazah request's signature copy could not be removed",
      );
    }
  }

  #refused(ids: Readonly<Record<string, string>>, reason: Refusal): DomainError {
    this.#dependencies.log.info({ ...ids, reason }, 'An ijazah request was refused');
    return markRefusalLogged(
      new DomainError('CONFLICT', undefined, { details: [{ path: 'enrollmentId', code: reason }] }),
    );
  }

  #notFound(ids: Readonly<Record<string, string>>, reason: string): DomainError {
    this.#dependencies.log.info({ ...ids, reason }, 'An ijazah request was refused');
    return markRefusalLogged(new DomainError('NOT_FOUND'));
  }
}

/** An approved teacher whose account is active (R-404; FR-627: «only by a teacher who is active»). */
function isActiveTeacher(standing: RequestStanding | null): boolean {
  return (
    standing?.accountStatus === 'active' && standing.teacher?.verificationStatus === 'approved'
  );
}

/** The chain as printed: the credential's generations, origin first, the holder appended. */
export function frozenChainOf(chain: CredentialChain): readonly (readonly string[])[] {
  return [...chain.generations, [chain.holderName]];
}

function frozenOf(chain: CredentialChain): RequestRefreeze {
  return {
    chainSnapshot: frozenChainOf(chain),
    teacherNamePrinted: chain.holderName,
    riwayaPrinted: chain.riwaya,
    tariqPrinted: chain.tariq,
  };
}

/**
 * A request as a party reads it: the reason once rejected, the ijazah once approved, and (005:T010,
 * Q-E2 (a), R-HONEST-6) `revoked` once that ijazah is revoked, never the revocation's reason.
 */
function readOf(read: RequestRead): EnrollmentIjazahRequest {
  return {
    status: read.status,
    riwaya: read.riwayaPrinted,
    ...(read.reason === null ? {} : { reason: read.reason }),
    ...(read.ijazahId === null ? {} : { ijazahId: read.ijazahId }),
    ...(read.revoked ? { revoked: true as const } : {}),
  };
}
