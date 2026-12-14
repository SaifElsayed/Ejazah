// T057: the teacher's credentials after approval (FR-153, FR-PROFILE-11, FR-ISNAD-5; app-surface.md
// "`teacher.credentials`"). The rows are the catalog module's, read and written through its entry;
// the documents and their links are this module's (R-121).
//
// `list` answers every credential of the teacher, oldest first, with its subject and its dates. The
// transcription an administrator wrote at approval (holder, riwaya, tariq, the chain origin first)
// is answered on an approved credential only (FR-ISNAD-5), the reviewer's reason while it waits on a
// document or after a rejection, and the PDF's size when its upload recorded one. `add` writes a
// pending credential for a subject that has none approved or waiting (a rejected one stays as
// history); the subject becomes the teacher's only on approval. `replaceDocument` takes a new PDF
// for a credential waiting on one; `documentLink` mints a signed, expiring link to the teacher's own
// PDF. Another teacher's credential is `NOT_FOUND`: a request names the caller's rows only.
//
// 002:T209 (SRS DEC-131; FR-153 as amended; the owner's Q-A1 (a), 2026-12-14): `add` takes an
// ijazah by its riwaya from the seeded list (`riwayaId`, `VALIDATION_FAILED` `required` or
// `unknown` otherwise) and one PDF, written on the launch subject; several ijazahs in the same riwaya
// are taken, up to `teacher_ijazahs_max` held (pending, waiting on a document or approved; a
// rejected one is history), read at the request after the account's lock, so two adds cannot both
// pass it; one more is `CONFLICT` `ijazahs_cap`, nothing written. `riwayat` answers the list and
// the cap the add action hides at. Every credential answers its listed riwaya.
import type {
  CredentialsAddInput,
  CredentialsRiwayatOutput,
  CredentialsReplaceDocumentInput,
  CredentialSummary,
} from '@ijazah/contracts';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { teacherIjazahsMax } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { LAUNCH_SUBJECT_ID } from '../catalog/index.js';
import type { CredentialRecord, VerificationStores } from './stores.js';
import type { DocumentLink, VerificationService } from './verification.service.js';

export interface CredentialsServiceDependencies {
  readonly stores: VerificationStores;
  readonly links: Pick<VerificationService, 'documentLinkFor'>;
  /** 002:T209: `teacher_ijazahs_max`, read at each request. */
  readonly settings: SettingsReader;
  readonly now?: () => Date;
}

/** 002:T209: the cap's setting; its shape is the registry's (a whole count from 1 to 10). */
export const IJAZAHS_MAX_SETTING = 'teacher_ijazahs_max';

/** 002:T209: `teacher_ijazahs_max` at the request. */
export function ijazahsMaxOf(settings: SettingsReader): Promise<number> {
  return settings.read(IJAZAHS_MAX_SETTING, teacherIjazahsMax);
}

const invalidRiwaya = (code: 'required' | 'unknown') =>
  new DomainError('VALIDATION_FAILED', undefined, { details: [{ path: 'riwayaId', code }] });

/** 002:T209: the statuses an ijazah counts toward the cap in (a rejected one is history). */
const HOLDING: ReadonlySet<CredentialRecord['status']> = new Set([
  'pending',
  'needs_document',
  'approved',
]);

function summaryOf(credential: CredentialRecord, sizeBytes: number | undefined): CredentialSummary {
  const approved = credential.status === 'approved';
  const noted = credential.status === 'needs_document' || credential.status === 'rejected';
  const present = <K extends string>(key: K, value: string | null) =>
    value === null ? {} : ({ [key]: value } as Record<K, string>);
  return {
    credentialId: credential.id,
    subject: credential.subject,
    status: credential.status,
    submittedAt: credential.createdAt.toISOString(),
    ...(credential.reviewedAt === null ? {} : { reviewedAt: credential.reviewedAt.toISOString() }),
    ...(approved ? present('riwaya', credential.riwaya) : {}),
    ...(approved ? present('tariq', credential.tariq) : {}),
    ...(approved ? present('holderName', credential.holderName) : {}),
    ...(approved && credential.chain.length > 0
      ? { chain: credential.chain.map(({ position, names }) => ({ position, names: [...names] })) }
      : {}),
    ...(noted ? present('note', credential.reviewReason) : {}),
    document: sizeBytes === undefined ? {} : { sizeBytes },
    ...(credential.listedRiwaya === null ? {} : { listedRiwaya: { ...credential.listedRiwaya } }),
  };
}

export class CredentialsService {
  readonly #stores: VerificationStores;
  readonly #links: Pick<VerificationService, 'documentLinkFor'>;
  readonly #settings: SettingsReader;
  readonly #now: () => Date;

  constructor({ stores, links, settings, now = () => new Date() }: CredentialsServiceDependencies) {
    this.#stores = stores;
    this.#links = links;
    this.#settings = settings;
    this.#now = now;
  }

  /** 002:T209: the seeded riwayat list and the cap the add action hides at. */
  riwayat(): Promise<CredentialsRiwayatOutput> {
    return this.#stores.run(async (tx) => {
      const [riwayat, max] = await Promise.all([
        this.#stores.riwayat(tx),
        ijazahsMaxOf(this.#settings),
      ]);
      return { riwayat, ijazahsMax: max };
    });
  }

  list(userId: string): Promise<CredentialSummary[]> {
    return this.#stores.run(async (tx) => {
      const credentials = await this.#stores.credentialsOf(tx, userId);
      const sizes = await this.#stores.documentSizes(
        tx,
        credentials.map(({ documentId }) => documentId),
      );
      return credentials.map((credential) =>
        summaryOf(credential, sizes.get(credential.documentId)),
      );
    });
  }

  async add(userId: string, input: CredentialsAddInput): Promise<{ credentialId: string }> {
    const { riwayaId } = input;
    if (riwayaId === undefined) throw invalidRiwaya('required');
    return this.#stores.run(async (tx) => {
      // The account's lock first: two adds of one teacher read the held count one after the other.
      await this.#stores.lockAccount(tx, userId);
      if (!(await this.#stores.listedRiwayatAmong(tx, [riwayaId])).has(riwayaId)) {
        throw invalidRiwaya('unknown');
      }
      await this.#owned(tx, userId, input.documentId);
      const credentials = await this.#stores.credentialsOf(tx, userId);
      const held = credentials.filter(({ status }) => HOLDING.has(status)).length;
      if (held >= (await ijazahsMaxOf(this.#settings))) {
        throw new DomainError('CONFLICT', undefined, {
          details: [{ path: 'riwayaId', code: 'ijazahs_cap' }],
        });
      }
      const credentialId = await this.#stores.addCredential(tx, {
        teacherUserId: userId,
        subjectId: LAUNCH_SUBJECT_ID,
        riwayaId,
        documentId: input.documentId,
        submittedWithApplication: false,
        createdAt: this.#now(),
      });
      return { credentialId };
    });
  }

  replaceDocument(userId: string, input: CredentialsReplaceDocumentInput): Promise<void> {
    return this.#stores.run(async (tx) => {
      const credential = await this.#own(tx, userId, input.credentialId);
      if (credential.status !== 'needs_document') throw new DomainError('CONFLICT');
      await this.#owned(tx, userId, input.documentId);
      const replaced = await this.#stores.replaceCredentialDocument(tx, {
        credentialId: input.credentialId,
        teacherUserId: userId,
        documentId: input.documentId,
      });
      if (!replaced) throw new DomainError('CONFLICT');
    });
  }

  documentLink(userId: string, input: { credentialId: string }): Promise<DocumentLink> {
    return this.#stores.run(async (tx) => {
      const credential = await this.#own(tx, userId, input.credentialId);
      return this.#links.documentLinkFor(tx, credential.documentId, { kind: 'user', userId });
    });
  }

  /** The caller's own credential; another's, or none, is `NOT_FOUND`. */
  async #own(tx: Transaction, userId: string, credentialId: string): Promise<CredentialRecord> {
    const credentials = await this.#stores.credentialsOf(tx, userId);
    const credential = credentials.find(({ id }) => id === credentialId);
    if (credential === undefined) throw new DomainError('NOT_FOUND');
    return credential;
  }

  async #owned(tx: Transaction, userId: string, documentId: string): Promise<void> {
    const owned = await this.#stores.documentsOwnedAmong(tx, userId, [documentId]);
    if (!owned.has(documentId)) throw new DomainError('DOCUMENT_NOT_OWNED');
  }
}
