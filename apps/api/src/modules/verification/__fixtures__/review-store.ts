// T062: the application review's store held in memory, for `application-review.service.spec.ts`.
// It keeps the database's rules (a decision moves only the state it names, approval only with the
// call recorded), so the service's own rules are what the spec proves; the real queries are probed
// in `tests/db-integrity/application-review.spec.ts`.
import { randomUUID } from 'node:crypto';

import type { Transaction } from '../../../platform/db/prisma.repository.js';
import type {
  ApplicantDetail,
  ApplicantStatus,
  ApplicantsFilter,
  ApplicationReviewStore,
  ApplicationDecision,
  ApplicationHistoryEntry,
  ApplicationHistoryRow,
  CallNotes,
  CallRecord,
  CredentialClosure,
  CredentialOfApplicant,
  OpenIdentityRequest,
} from '../application-review.service.js';

export const ADMIN = '0199d0a0-0000-7000-8000-0000000000a1';
/** R1a (002:T174): `ADMIN`'s display name, as the history reads it. */
export const ADMIN_NAME = 'أ. سعاد';
export const SUBMITTED = new Date('2026-10-18T09:00:00Z');
export const HAFS = { id: '0199d0a0-0000-7000-8000-000000000051', nameAr: 'حفص', nameEn: 'Hafs' };
/** 002:T209: the launch subject every approval grants (catalog's `LAUNCH_SUBJECT_ID`). */
export const LAUNCH_SUBJECT_ID = '01a1231c-0000-7000-8000-000000000101';
export const WARSH = { id: '0199d0a0-0000-7000-8000-000000000052', nameAr: 'ورش', nameEn: 'Warsh' };

/** Stands in for the call's transaction, which the memory store never reads. */
export const TX = {} as Transaction;

type Status = CredentialOfApplicant['status'];

interface Held extends ApplicantDetail {
  /** R1b (002:T186): `approved_at`, set by an approval and never cleared. */
  approvedAt: Date | null;
  approvedBy: string | null;
  decidedBy: string | null;
  decidedAt: Date | null;
}

export class MemoryReviewStore implements ApplicationReviewStore {
  readonly #applicants = new Map<string, Held>();
  readonly #credentials: CredentialOfApplicant[] = [];
  readonly #requests = new Map<string, OpenIdentityRequest>();
  readonly granted: { userId: string; subjectIds: readonly string[] }[] = [];
  /** 002:T209 (Q-A2 (a)): each applicant's chosen tracks, both unless planted otherwise. */
  readonly #tracks = new Map<string, readonly ('recitation' | 'ijazah_track')[]>();
  /** Each credential's review as a closure wrote it (T122): the reason, the reviewer, the moment. */
  readonly reviews = new Map<string, Omit<CredentialClosure, 'credentialIds'>>();
  /**
   * Each lock and each read of an applicant, in order: `lock-account:<id>` (the account's row),
   * `lock:<id>` (the application's, T126), `read:<id>`, and `call-notes:<id>` (R1b, 002:T186).
   */
  readonly journal: string[] = [];
  /** R1a (002:T174): each row the review wrote to the application's history, in order. */
  readonly history: ApplicationHistoryEntry[] = [];
  /** R1b round 2 (002:T186): the id `recordHistory` answered for each row, in the same order. */
  readonly historyIds: string[] = [];

  /** An application in `status`, sent with a credential per subject in `credentials`; its user id. */
  plant(
    values: {
      status?: ApplicantStatus;
      displayName?: string;
      email?: string;
      dateOfBirth?: Date;
      submittedAt?: Date;
      callRecorded?: boolean;
      /** R1b (002:T186): a teacher once approved, as a reapplication after a revocation leaves one. */
      approvedAt?: Date;
      accountStatus?: ApplicantDetail['accountStatus'];
      credentials?: readonly {
        subject: typeof HAFS;
        status: Status;
        /** 002:T209 (Q-A2-3): the riwaya of the list; none on an old row. */
        listedRiwaya?: CredentialOfApplicant['listedRiwaya'];
      }[];
      /** 002:T209. */
      tracks?: readonly ('recitation' | 'ijazah_track')[];
    } = {},
  ): string {
    const userId = randomUUID();
    const submittedAt = values.submittedAt ?? SUBMITTED;
    this.#tracks.set(userId, values.tracks ?? ['recitation', 'ijazah_track']);
    this.#applicants.set(userId, {
      userId,
      displayName: values.displayName ?? 'عمر فاروق',
      email: values.email ?? `${userId}@example.invalid`,
      gender: 'male',
      dateOfBirth: values.dateOfBirth ?? new Date('1990-04-12T00:00:00Z'),
      submittedAt,
      status: values.status ?? 'in_review',
      callCompletedOn: values.callRecorded === true ? new Date('2026-10-20T00:00:00Z') : null,
      qualificationSummary: 'إجازة في حفص',
      timezone: 'Africa/Cairo',
      accountStatus: values.accountStatus ?? 'active',
      identityDocumentId: randomUUID(),
      identityDocumentType: 'national_id',
      callOutcome: values.callRecorded === true ? 'suitable' : null,
      callNotes: values.callRecorded === true ? 'تحقّقت من الهوية' : null,
      note: null,
      approvedAt: values.approvedAt ?? null,
      approvedBy: null,
      decidedBy: null,
      decidedAt: null,
    });
    for (const credential of values.credentials ?? [{ subject: HAFS, status: 'approved' }]) {
      this.#credentials.push({
        credentialId: randomUUID(),
        teacherUserId: userId,
        subject: credential.subject,
        status: credential.status,
        documentId: randomUUID(),
        submittedWithApplication: true,
        createdAt: submittedAt,
        listedRiwaya: credential.listedRiwaya ?? null,
      });
    }
    return userId;
  }

  /** A credential of the applicant that is not the current application's: added, or an older one; its id. */
  plantOther(userId: string, status: Status, submittedWithApplication: boolean): string {
    const credentialId = randomUUID();
    this.#credentials.push({
      credentialId,
      teacherUserId: userId,
      subject: WARSH,
      status,
      documentId: randomUUID(),
      submittedWithApplication,
      createdAt: new Date('2026-09-01T09:00:00Z'),
      listedRiwaya: null,
    });
    return credentialId;
  }

  openRequest(userId: string, request: Omit<OpenIdentityRequest, 'requestId'>): string {
    const requestId = randomUUID();
    this.#requests.set(userId, { requestId, ...request });
    return requestId;
  }

  held(userId: string): Held {
    const applicant = this.#applicants.get(userId);
    if (applicant === undefined) throw new Error(`no applicant ${userId}`);
    return applicant;
  }

  #matching(filter: ApplicantsFilter): Held[] {
    const statuses: Record<ApplicantsFilter['tab'], readonly ApplicantStatus[]> = {
      in_review: ['in_review'],
      waiting: ['needs_document'],
      decided: ['rejected', 'banned', 'approved'],
    };
    const search = filter.search?.toLowerCase();
    return [...this.#applicants.values()]
      .filter(
        (row) =>
          statuses[filter.tab].includes(row.status) &&
          (search === undefined ||
            row.displayName.toLowerCase().includes(search) ||
            row.email.toLowerCase().includes(search)),
      )
      .sort((a, b) => a.submittedAt.toISOString().localeCompare(b.submittedAt.toISOString()));
  }

  async page(_tx: Transaction, filter: ApplicantsFilter, skip: number, take: number) {
    return this.#matching(filter).slice(skip, skip + take);
  }

  async count(_tx: Transaction, filter: ApplicantsFilter): Promise<number> {
    return this.#matching(filter).length;
  }

  async lockAccount(_tx: Transaction, userId: string): Promise<void> {
    this.journal.push(`lock-account:${userId}`);
  }

  async lockApplication(_tx: Transaction, userId: string): Promise<void> {
    this.journal.push(`lock:${userId}`);
  }

  async read(_tx: Transaction, userId: string): Promise<ApplicantDetail | null> {
    this.journal.push(`read:${userId}`);
    return this.#applicants.get(userId) ?? null;
  }

  async credentialsOf(
    _tx: Transaction,
    userIds: readonly string[],
  ): Promise<CredentialOfApplicant[]> {
    return this.#credentials.filter((credential) => userIds.includes(credential.teacherUserId));
  }

  async documentUploadedAt(_tx: Transaction, _documentId: string): Promise<Date | null> {
    return SUBMITTED;
  }

  async openRequestOf(_tx: Transaction, userId: string): Promise<OpenIdentityRequest | null> {
    return this.#requests.get(userId) ?? null;
  }

  /** R1b (002:T186): the call's notes and whether the teacher was ever approved, as identity reads them. */
  async callNotesOf(_tx: Transaction, userId: string): Promise<CallNotes | null> {
    this.journal.push(`call-notes:${userId}`);
    const applicant = this.#applicants.get(userId);
    if (applicant === undefined) return null;
    return { everApproved: applicant.approvedAt !== null, notes: applicant.callNotes };
  }

  async recordCall(_tx: Transaction, userId: string, call: CallRecord): Promise<boolean> {
    const applicant = this.#applicants.get(userId);
    if (applicant === undefined) return false;
    if (applicant.status !== 'in_review' && applicant.status !== 'needs_document') return false;
    Object.assign(applicant, {
      callCompletedOn: call.completedOn,
      callOutcome: call.outcome,
      callNotes: call.notes,
    });
    return true;
  }

  async decide(_tx: Transaction, userId: string, decision: ApplicationDecision): Promise<boolean> {
    const applicant = this.#applicants.get(userId);
    if (applicant === undefined) return false;
    const from: Record<ApplicationDecision['kind'], readonly ApplicantStatus[]> = {
      approve: ['in_review'],
      reject: ['in_review', 'needs_document'],
      request_info: ['in_review'],
    };
    if (!from[decision.kind].includes(applicant.status)) return false;
    if (decision.kind === 'approve' && applicant.callCompletedOn === null) return false;
    const to: Record<ApplicationDecision['kind'], ApplicantStatus> = {
      approve: 'approved',
      reject: 'rejected',
      request_info: 'needs_document',
    };
    Object.assign(applicant, {
      status: to[decision.kind],
      note: decision.note,
      decidedBy: decision.adminId,
      decidedAt: decision.at,
      ...(decision.kind === 'approve'
        ? { approvedBy: decision.adminId, approvedAt: decision.at }
        : {}),
    });
    return true;
  }

  /** Rejects those of the credentials still pending or waiting on a document; how many it moved. */
  async closeCredentials(_tx: Transaction, closure: CredentialClosure): Promise<number> {
    const { credentialIds, ...review } = closure;
    let moved = 0;
    for (const credential of this.#credentials) {
      if (!credentialIds.includes(credential.credentialId)) continue;
      if (credential.status !== 'pending' && credential.status !== 'needs_document') continue;
      Object.assign(credential, { status: 'rejected' });
      this.reviews.set(credential.credentialId, review);
      moved += 1;
    }
    return moved;
  }

  async recordHistory(_tx: Transaction, entry: ApplicationHistoryEntry): Promise<string> {
    const id = randomUUID();
    this.history.push(entry);
    this.historyIds.push(id);
    return id;
  }

  /** The applicant's rows as identity reads them: oldest first, each with its administrator's name. */
  async historyOf(_tx: Transaction, userId: string): Promise<ApplicationHistoryRow[]> {
    return this.history
      .filter((entry) => entry.teacherUserId === userId)
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .map(({ action, note, adminId, at }) => ({
        action,
        note,
        adminName: adminId === ADMIN ? ADMIN_NAME : 'مشرف آخر',
        at,
      }));
  }

  async chosenTracksOf(
    _tx: Transaction,
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly ('recitation' | 'ijazah_track')[]>> {
    this.journal.push(...userIds.map((id) => `tracks:${id}`));
    return new Map(
      userIds.flatMap((id) => {
        const tracks = this.#tracks.get(id);
        return tracks === undefined ? [] : [[id, tracks] as const];
      }),
    );
  }

  /** 004:T100: booking's confirmed enrollments of the applicant, two. */
  async confirmedEnrollmentsOf(_tx: Transaction, userId: string): Promise<readonly string[]> {
    return [`${userId}-a`, `${userId}-b`];
  }

  async grantSubjects(
    _tx: Transaction,
    userId: string,
    subjectIds: readonly string[],
  ): Promise<void> {
    this.granted.push({ userId, subjectIds: [...subjectIds] });
  }
}
