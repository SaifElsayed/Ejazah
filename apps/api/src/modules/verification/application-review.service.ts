// T068 (FR-160 to FR-162, FR-132, FR-166, ADR 0017 D5): the administrator's review of a teacher's
// application. The application is a state of identity's `teacher_profiles`, read and moved through
// identity's entry; its credentials are catalog's, read through catalog's entry; the identity
// document and an identity request are this module's own (R-121, R-API-6).
//
// The queue's three tabs (in review, waiting on the applicant, decided), oldest submission first,
// searched by the name or the email as typed; each row carries the current application's subjects
// (the credentials sent with it, which share the submission's instant), the minor flag computed on
// read (FR-132) and the call's day. The call is recorded by its day (owner's decision 2026-10-22):
// the panel names its zone, and a day after today there is refused. `approve` is refused with every
// reason that holds (FR-161: the call not recorded, a credential of the application undecided, none
// approved) and grants the approved credentials' subjects; `reject` ends an open application and
// closes its undecided credentials with the rejection's note (T122), `requestInfo` sets one in
// review waiting on the applicant, and `ban` is the standing's one function with the note the
// applicant sees (owner's decision 2026-10-22). An `unsuitable` call
// blocks nothing: the reviewer decides. Each decision writes the note the applicant sees and its
// moment. Every method runs on the administrator kind's transaction (`tx`).
//
// 002:T209 (the owner's Q-A2 (a) of 2026-12-14): an applicant who chose مسار الحفظ needs no
// approved ijazah (`none_approved` blocks مسار الإجازة alone), and every approval grants the
// launch subject «القرآن الكريم» besides the approved credentials' subjects, so a recitation
// teacher can publish a package; the detail answers the tracks chosen.
//
// 004:T100: the detail answers `runningEnrollments`, booking's confirmed enrollments of the applicant,
// which a revocation or a ban ends; read when the page opens, a count and never a condition.
import type {
  applicationsApproveInput,
  applicationsBanInput,
  applicationsGetOutput,
  applicationsListInput,
  applicationsListOutput,
  applicationsRecordCallInput,
  applicationsRejectInput,
  applicationsRequestInfoInput,
  openIdentityRequest,
} from '@ijazah/contracts/admin';
import { calendarDateOf, dateColumnOf, isMinorOn, localDateIn, TimeError } from '@ijazah/time';
import { z } from 'zod';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';

export type {
  ApplicantDetail,
  ApplicantRow,
  ApplicantsFilter,
  ApplicantStatus,
  ApplicationHistoryEntry,
  ApplicationHistoryRow,
  CallNotes,
  CallRecord,
} from '../identity/index.js';
import type {
  ApplicantDetail,
  ApplicantRow,
  ApplicantsFilter,
  ApplicantStatus,
  ApplicationHistoryEntry,
  ApplicationHistoryRow,
  CallNotes,
  CallRecord,
  TeacherTrack,
} from '../identity/index.js';

/** A rejected application's undecided credentials closed (T122), catalog's entry's shape. */
export type { CredentialClosure } from '../catalog/index.js';
import type { CredentialClosure } from '../catalog/index.js';
import { LAUNCH_SUBJECT_ID } from '../catalog/index.js';
// B42b, T075 of specs/004-sessions (Q-O2 (a)): the ban restore window's setting, read as sessions reads it.
import { BAN_RESTORE_WINDOW_SETTING, windowDaysOf } from '../sessions/index.js';

/** The admin lists' page size (the admin and catalog modules read the same key). */
export const LIST_PAGE_SIZE_SETTING = 'admin_list_page_size';

const positiveWhole = z.int().positive();

/** A decision on the application, from the state it moves (identity's `decideApplication`). */
export interface ApplicationDecision {
  readonly kind: 'approve' | 'reject' | 'request_info';
  readonly adminId: string;
  readonly at: Date;
  readonly note: string | null;
}

/** A credential of an applicant, as the queue reads it. */
export interface CredentialOfApplicant {
  readonly credentialId: string;
  readonly teacherUserId: string;
  readonly subject: { readonly id: string; readonly nameAr: string; readonly nameEn: string };
  readonly status: 'pending' | 'needs_document' | 'approved' | 'rejected';
  readonly documentId: string;
  readonly submittedWithApplication: boolean;
  readonly createdAt: Date;
  /** 002:T209 (Q-A2-3): the riwaya of the list; null on an old row not set yet. */
  readonly listedRiwaya: {
    readonly id: string;
    readonly nameAr: string;
    readonly nameEn: string;
  } | null;
}

export type OpenIdentityRequest = z.input<typeof openIdentityRequest>;

/** What the review reads and writes, each on the call's transaction (`stores.ts`). */
export interface ApplicationReviewStore {
  page(
    tx: Transaction,
    filter: ApplicantsFilter,
    skip: number,
    take: number,
  ): Promise<ApplicantRow[]>;
  count(tx: Transaction, filter: ApplicantsFilter): Promise<number>;
  /** Locks the account's `users` row until the transaction ends, identity's (T164). */
  lockAccount(tx: Transaction, userId: string): Promise<void>;
  /** Locks the application's row until the transaction ends, identity's (T126). */
  lockApplication(tx: Transaction, userId: string): Promise<void>;
  read(tx: Transaction, userId: string): Promise<ApplicantDetail | null>;
  credentialsOf(tx: Transaction, userIds: readonly string[]): Promise<CredentialOfApplicant[]>;
  documentUploadedAt(tx: Transaction, documentId: string): Promise<Date | null>;
  openRequestOf(tx: Transaction, userId: string): Promise<OpenIdentityRequest | null>;
  /**
   * R1b (002:T186): the call's notes a new record replaces and whether the teacher was ever
   * approved, identity's; read under the application's lock.
   */
  callNotesOf(tx: Transaction, userId: string): Promise<CallNotes | null>;
  recordCall(tx: Transaction, userId: string, call: CallRecord): Promise<boolean>;
  decide(tx: Transaction, userId: string, decision: ApplicationDecision): Promise<boolean>;
  grantSubjects(tx: Transaction, userId: string, subjectIds: readonly string[]): Promise<void>;
  /** 002:T209 (Q-A2 (a)): the tracks each applicant chose, identity's. */
  chosenTracksOf(
    tx: Transaction,
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly TeacherTrack[]>>;
  /** 004:T100: the applicant's confirmed enrollments, as student or teacher, booking's entry. */
  confirmedEnrollmentsOf(tx: Transaction, userId: string): Promise<readonly unknown[]>;
  /** Rejects those still `pending` or `needs_document` (catalog's entry, T122); how many it moved. */
  closeCredentials(tx: Transaction, closure: CredentialClosure): Promise<number>;
  /**
   * R1a (002:T174): one row of the application's history, identity's entry, on the profile the
   * decision holds locked; the row's id (R1b round 2, 002:T186).
   */
  recordHistory(tx: Transaction, entry: ApplicationHistoryEntry): Promise<string>;
  /** R1a (002:T174): the application's history, oldest first, identity's entry. */
  historyOf(tx: Transaction, userId: string): Promise<ApplicationHistoryRow[]>;
}

/** The standing's ban, identity's (`standing.service.ts`): the application status it moved from. */
export interface ApplicantBan {
  ban(
    tx: Transaction,
    adminId: string,
    userId: string,
    applicant?: { readonly applicantNote: string },
  ): Promise<{ readonly applicationStatus: ApplicantStatus | null }>;
}

/** A decision's application status before and after, for its audit entry (T116). */
export interface DecisionMove {
  readonly before: { readonly status: ApplicantStatus | null };
  readonly after: { readonly status: ApplicantStatus };
}

export interface ApplicationReviewDependencies {
  readonly store: ApplicationReviewStore;
  readonly standing: ApplicantBan;
  readonly settings: SettingsReader;
  readonly now?: () => Date;
}

type ListRow = z.input<typeof applicationsListOutput>['rows'][number];

/** The call's day and outcome, as the audit entry holds them; null for none recorded. */
type CallState = { readonly completedOn: string | null; readonly outcome: string | null };

/**
 * A recorded call before and after, for the audit entry (T116); `after` names the `call_replaced`
 * history row by its id when the record wrote one, and has no such field otherwise (R1b round 2,
 * 002:T186, the owner's «موافق» of 2026-11-23: ids only).
 */
export interface CallMove {
  readonly before: CallState;
  readonly after: CallState & { readonly historyId?: string };
}

export class ApplicationReviewService {
  readonly #store: ApplicationReviewStore;
  readonly #standing: ApplicantBan;
  readonly #settings: SettingsReader;
  readonly #now: () => Date;

  constructor(dependencies: ApplicationReviewDependencies) {
    this.#store = dependencies.store;
    this.#standing = dependencies.standing;
    this.#settings = dependencies.settings;
    this.#now = dependencies.now ?? (() => new Date());
  }

  /** `applications.list`: one page of a tab, how many the tab and the search admit, and the page size. */
  async list(
    tx: Transaction,
    query: z.output<typeof applicationsListInput>,
  ): Promise<z.input<typeof applicationsListOutput>> {
    const size = await this.#settings.read(LIST_PAGE_SIZE_SETTING, positiveWhole);
    const filter: ApplicantsFilter = { tab: query.tab, search: query.search };
    // One after the other: a transaction is one connection, which runs one query at a time.
    const rows = await this.#store.page(tx, filter, (query.page - 1) * size, size);
    const total = await this.#store.count(tx, filter);
    const credentials = await this.#store.credentialsOf(
      tx,
      rows.map((row) => row.userId),
    );
    // R3 integration, the owner's «Approve all six» item 5 (002:T209 Q-A2 (a)): the tracks each
    // applicant chose, the queue's column, one read for the page.
    const tracks = await this.#store.chosenTracksOf(
      tx,
      rows.map((row) => row.userId),
    );
    return {
      rows: rows.map((row) => {
        const chosen = tracks.get(row.userId);
        return {
          ...this.#rowOf(row, ofApplication(row, credentials)),
          ...(chosen === undefined ? {} : { tracks: [...chosen] }),
        };
      }),
      total,
      pageSize: size,
    };
  }

  /**
   * `applications.get`: the detail. B42b, T075 (Q-O2 (a)): also `banRestoreWindowDays`, the
   * `ban_restore_window_days` setting (R-MONEY-12), the panel's `{days}` in an approved teacher's
   * ban. R1a (002:T174, DEC-97): the decision history is `history`, read from the application's
   * history, oldest first; the audit log keeps the entries without the text.
   */
  async get(tx: Transaction, userId: string): Promise<z.input<typeof applicationsGetOutput>> {
    const applicant = await this.#readOrRefuse(tx, userId);
    const credentials = ofApplication(applicant, await this.#store.credentialsOf(tx, [userId]));
    const documentId = applicant.identityDocumentId;
    const uploadedAt =
      documentId === null ? null : await this.#store.documentUploadedAt(tx, documentId);
    const request = await this.#store.openRequestOf(tx, userId);
    const banRestoreWindowDays = await windowDaysOf(this.#settings)(BAN_RESTORE_WINDOW_SETTING);
    const history = await this.#store.historyOf(tx, userId);
    const tracks = (await this.#store.chosenTracksOf(tx, [userId])).get(userId);
    const running = await this.#store.confirmedEnrollmentsOf(tx, userId);
    return {
      ...this.#rowOf(applicant, credentials),
      qualificationSummary: applicant.qualificationSummary,
      timezoneCity: applicant.timezone,
      accountStatus: applicant.accountStatus,
      // A submitted application always names its identity document (T056).
      identityDocument: {
        documentId: documentId ?? '',
        type: applicant.identityDocumentType ?? 'national_id',
        uploadedAt: (uploadedAt ?? applicant.submittedAt).toISOString(),
      },
      credentials: credentials.map(
        ({ credentialId, subject, status, documentId: pdf, listedRiwaya }) => ({
          credentialId,
          subject,
          status,
          documentId: pdf,
          // 002:T209 (Q-A2-3): read with the credentials, in the same one query.
          ...(listedRiwaya === null ? {} : { listedRiwaya: { ...listedRiwaya } }),
        }),
      ),
      call: {
        ...(applicant.callCompletedOn === null
          ? {}
          : { completedOn: calendarDateOf(applicant.callCompletedOn) }),
        ...(applicant.callOutcome === null ? {} : { outcome: applicant.callOutcome }),
        ...(applicant.callNotes === null ? {} : { notes: applicant.callNotes }),
      },
      ...(applicant.note === null ? {} : { note: applicant.note }),
      ...(request === null ? {} : { identityRequest: request }),
      banRestoreWindowDays,
      runningEnrollments: running.length,
      ...(tracks === undefined ? {} : { tracks: [...tracks] }),
      history: history.map(({ action, note, adminName, at }) => ({
        action,
        ...(note === null ? {} : { note }),
        adminName,
        at: at.toISOString(),
      })),
    };
  }

  /**
   * `applications.recordCall`: the call's day, outcome and notes on an open application; answers the
   * day and the outcome before and after it, notes left out as the entry leaves them (T116). An
   * ever-approved teacher's earlier notes are first kept in the history (R1b, 002:T186).
   */
  async recordCall(
    tx: Transaction,
    adminId: string,
    input: z.output<typeof applicationsRecordCallInput>,
  ): Promise<CallMove> {
    let today: string;
    try {
      today = localDateIn(this.#now(), input.timeZone);
    } catch (error: unknown) {
      if (error instanceof TimeError) throw invalid('timeZone', 'unknown');
      throw error;
    }
    // ISO calendar dates order as strings do.
    if (input.completedOn > today) throw invalid('completedOn', 'future');
    // The transaction's first statement (T126): the call read as `before` is the one this replaces.
    await this.#store.lockApplication(tx, input.teacherUserId);
    const { callCompletedOn, callOutcome } = await this.#readOrRefuse(tx, input.teacherUserId);
    const before = {
      completedOn: callCompletedOn === null ? null : calendarDateOf(callCompletedOn),
      outcome: callOutcome,
    };
    const historyId = await this.#keepEarlierCallNotes(tx, adminId, input.teacherUserId);
    const written = await this.#store.recordCall(tx, input.teacherUserId, {
      completedOn: dateColumnOf(input.completedOn),
      outcome: input.outcome,
      notes: input.notes,
    });
    if (!written) await this.#refuseMoved(tx, input.teacherUserId);
    return {
      before,
      after: {
        completedOn: input.completedOn,
        outcome: input.outcome,
        ...(historyId === null ? {} : { historyId }),
      },
    };
  }

  /** `applications.approve`: refused with every blocking reason; the approved subjects granted. */
  async approve(
    tx: Transaction,
    adminId: string,
    input: z.output<typeof applicationsApproveInput>,
  ): Promise<DecisionMove & { readonly subjectIds: string[] }> {
    // Under the application's lock (T164), the call and the status read are the ones approved. The
    // account's lock comes first, the order a ban takes them (the owner's decision of 2026-11-01):
    // the grant's `teacher_subjects` row references the teacher's `users` row, so holding only the
    // application, the grant would wait on a ban holding the account while the ban waits on it.
    await this.#store.lockAccount(tx, input.teacherUserId);
    await this.#store.lockApplication(tx, input.teacherUserId);
    const applicant = await this.#readOrRefuse(tx, input.teacherUserId);
    if (applicant.status !== 'in_review') throw conflict(applicant.status);
    const credentials = ofApplication(
      applicant,
      await this.#store.credentialsOf(tx, [applicant.userId]),
    );
    const approved = credentials.filter((credential) => credential.status === 'approved');
    const tracks = (await this.#store.chosenTracksOf(tx, [applicant.userId])).get(applicant.userId);
    const recitation = tracks?.includes('recitation') ?? false;
    const reasons = [
      ...(applicant.callCompletedOn === null ? ['call_not_recorded'] : []),
      ...(credentials.some(({ status }) => status === 'pending' || status === 'needs_document')
        ? ['credential_undecided']
        : []),
      ...(approved.length === 0 && !recitation ? ['none_approved'] : []),
    ];
    if (reasons.length > 0) {
      throw new DomainError('APPROVAL_BLOCKED', undefined, {
        details: reasons.map((code) => ({ path: 'approval', code })),
      });
    }
    const decision = {
      kind: 'approve' as const,
      adminId,
      at: this.#now(),
      note: input.note ?? null,
    };
    if (!(await this.#store.decide(tx, applicant.userId, decision))) {
      await this.#refuseMoved(tx, applicant.userId);
    }
    await this.#store.recordHistory(tx, {
      teacherUserId: applicant.userId,
      action: 'approve',
      note: decision.note,
      adminId,
      at: decision.at,
    });
    const subjectIds = [
      ...new Set([LAUNCH_SUBJECT_ID, ...approved.map((credential) => credential.subject.id)]),
    ];
    await this.#store.grantSubjects(tx, applicant.userId, subjectIds);
    return { before: { status: 'in_review' }, after: { status: 'approved' }, subjectIds };
  }

  /**
   * `applications.reject`: an open application, with the note the applicant sees. Once the decision
   * lands, the application's credentials still undecided are rejected with the same note, admin and
   * moment (T122), so none stays «قيد المراجعة» after the application is closed. Answers the status
   * it moved from, read before the decision with the application its credentials need (T116).
   */
  async reject(
    tx: Transaction,
    adminId: string,
    input: z.output<typeof applicationsRejectInput>,
  ): Promise<DecisionMove> {
    // Under the application's lock (T126), the status read as `before` is the one rejected.
    await this.#store.lockApplication(tx, input.teacherUserId);
    const applicant = await this.#readOrRefuse(tx, input.teacherUserId);
    const move: DecisionMove = {
      before: { status: applicant.status },
      after: { status: 'rejected' },
    };
    const at = this.#now();
    await this.#decide(tx, adminId, input.teacherUserId, 'reject', input.note, at);
    const undecided = ofApplication(
      applicant,
      await this.#store.credentialsOf(tx, [applicant.userId]),
    ).filter(({ status }) => status === 'pending' || status === 'needs_document');
    if (undecided.length > 0) {
      await this.#store.closeCredentials(tx, {
        credentialIds: undecided.map(({ credentialId }) => credentialId),
        reason: input.note,
        adminId,
        at,
      });
    }
    return move;
  }

  /**
   * `applications.requestInfo`: an application in review waits on the applicant (`needs_document`).
   * The decision moves only from `in_review`, so a landed one moved from it (T116).
   */
  async requestInfo(
    tx: Transaction,
    adminId: string,
    input: z.output<typeof applicationsRequestInfoInput>,
  ): Promise<DecisionMove> {
    await this.#store.lockApplication(tx, input.teacherUserId);
    // PR #157's review, round 1, Major 1 (T174; T005 rule 1): read again under the lock, as `reject`
    // does, so a deleted applicant is `NOT_FOUND` and keeps no note, history row or audit entry.
    await this.#readOrRefuse(tx, input.teacherUserId);
    await this.#decide(tx, adminId, input.teacherUserId, 'request_info', input.note);
    return { before: { status: 'in_review' }, after: { status: 'needs_document' } };
  }

  /**
   * `applications.ban`: the standing's one ban, the note written to the application; the status it
   * moved from is the one the standing read (T116) under the account's lock and then the
   * application's (T164).
   */
  async ban(
    tx: Transaction,
    adminId: string,
    input: z.output<typeof applicationsBanInput>,
  ): Promise<DecisionMove> {
    const { applicationStatus } = await this.#standing.ban(tx, adminId, input.teacherUserId, {
      applicantNote: input.note,
    });
    return { before: { status: applicationStatus }, after: { status: 'banned' } };
  }

  /**
   * A rejection or a request for information, then its one row of the application's history
   * (R1a, 002:T174), once the decision has landed; a rejection's closed credentials write none.
   */
  async #decide(
    tx: Transaction,
    adminId: string,
    userId: string,
    kind: 'reject' | 'request_info',
    note: string,
    at: Date = this.#now(),
  ): Promise<void> {
    const written = await this.#store.decide(tx, userId, { kind, adminId, at, note });
    if (!written) await this.#refuseMoved(tx, userId);
    await this.#store.recordHistory(tx, { teacherUserId: userId, action: kind, note, adminId, at });
  }

  /**
   * R1b (002:T186; SRS DEC-97; the note under T186, (2) and (3)): a teacher once approved keeps the
   * call's notes with no end date, so before a new call replaces them they are written to the
   * application's history as one `call_replaced` row, by the recording administrator, now. Read
   * under the application's lock the record already holds, so two records at once each keep the
   * notes the other left; an insert referencing only the profile, so no new lock. A refused record
   * rolls the row back with its transaction. None for an applicant never approved, none without notes.
   * The row's id, for the audit entry (round 2); null when none was written.
   */
  async #keepEarlierCallNotes(
    tx: Transaction,
    adminId: string,
    userId: string,
  ): Promise<string | null> {
    const call = await this.#store.callNotesOf(tx, userId);
    if (call === null || !call.everApproved || call.notes === null) return null;
    return this.#store.recordHistory(tx, {
      teacherUserId: userId,
      action: 'call_replaced',
      note: call.notes,
      adminId,
      at: this.#now(),
    });
  }

  #rowOf(row: ApplicantRow, credentials: readonly CredentialOfApplicant[]): ListRow {
    return {
      teacherUserId: row.userId,
      displayName: row.displayName,
      email: row.email,
      gender: row.gender,
      // A live person's date of birth is set (rule 32); the day today is the UTC one.
      isMinor:
        row.dateOfBirth !== null &&
        isMinorOn(calendarDateOf(row.dateOfBirth), calendarDateOf(this.#now())),
      subjects: credentials.map(({ subject }) => ({ ...subject })),
      ...(row.callCompletedOn === null
        ? {}
        : { callRecordedOn: calendarDateOf(row.callCompletedOn) }),
      submittedAt: row.submittedAt.toISOString(),
      status: row.status,
    };
  }

  async #readOrRefuse(tx: Transaction, userId: string): Promise<ApplicantDetail> {
    const applicant = await this.#store.read(tx, userId);
    if (applicant === null) throw new DomainError('NOT_FOUND');
    return applicant;
  }

  /** A conditional write that did not land: NOT_FOUND, or CONFLICT naming the status now. */
  async #refuseMoved(tx: Transaction, userId: string): Promise<never> {
    throw conflict((await this.#readOrRefuse(tx, userId)).status);
  }
}

/** The current application's credentials: those sent with it, which share its submission's instant. */
function ofApplication(
  applicant: Pick<ApplicantRow, 'userId' | 'submittedAt'>,
  credentials: readonly CredentialOfApplicant[],
): CredentialOfApplicant[] {
  const submitted = applicant.submittedAt.toISOString();
  return credentials.filter(
    (credential) =>
      credential.teacherUserId === applicant.userId &&
      credential.submittedWithApplication &&
      credential.createdAt.toISOString() === submitted,
  );
}

function conflict(status: string): DomainError {
  return new DomainError('CONFLICT', undefined, {
    details: [{ path: 'teacherUserId', code: status }],
  });
}

function invalid(path: string, code: string): DomainError {
  return new DomainError('VALIDATION_FAILED', undefined, { details: [{ path, code }] });
}
