// T093: the `purge-unreferenced-documents` sweep (PR #80 review, finding 9; owner's decision
// 2026-10-19; ARCHITECTURE §5 jobs).
//
// A document is uploaded before the submission that points at it, so an upload nobody submits
// would stay in storage, an identity document among them, for ever. The sweep deletes every
// `verification_documents` row uploaded longer ago than `document_unreferenced_purge_after_hours`
// that no `teacher_profiles.identity_document_id`, `teacher_credentials.document_id` or
// `verification_requests.document_id` points at, and its object through the storage port. The rows
// are reached through the verification module's store (R-API-6), which reads the two other
// modules' pointers through their entries and decrypts each candidate's storage key for the one
// `remove`. The store removes a row only while nothing points at it and
// removes the object inside that removal, so a document pointed at after it was listed is kept,
// row and object, and an object that cannot be removed keeps its row for the next run.
//
// The window is read through the settings reader on every run (FR-034). Idempotent by
// construction: a second run finds nothing more to delete, and removing an absent object is not an
// error (R-API-14). It runs every hour.
//
// T150: it reads a page at a time (`UNREFERENCED_PAGE_SIZE`), in id order after the last row read,
// and a document that cannot be removed is logged by its id and skipped, so one failure stops
// neither its page nor the run; the next run meets it again.
import { z } from 'zod';

import { reportError } from '../platform/errors/reporting.js';
import type { Logger } from '../platform/logging/logger.js';
import type { StoragePort } from '../platform/ports/storage/storage.port.js';
import type { SettingsReader } from '../platform/settings/settings-reader.js';
import { defineJob, type Job } from './job.js';
import { instantBefore, SECONDS_PER_HOUR } from './window.js';

/** The settings key of how long an upload may wait for its submission (data-model.md §4). */
export const DOCUMENT_UNREFERENCED_PURGE_AFTER_HOURS_SETTING =
  'document_unreferenced_purge_after_hours';

const hours = z.int().positive();

/** How many candidates each of the sweep's pages reads (as `ERASE_PAGE_SIZE`, B16). */
export const UNREFERENCED_PAGE_SIZE = 100;

/** A document nothing points at, its storage key as its column holds it. */
export interface UnreferencedDocument {
  readonly id: string;
  readonly storageKeyEncrypted: Uint8Array;
}

/** A page of them. */
export interface UnreferencedDocumentPage {
  readonly documents: readonly UnreferencedDocument[];
  /** The id the next page starts after; absent on the last page. */
  readonly next?: string;
}

/** What the sweep asks of the verification module. */
export interface UnreferencedDocumentStore {
  /**
   * The documents uploaded before `uploadedBefore` that no row of any module points at, among the
   * next `limit` candidates in id order after `after`.
   */
  listUnreferencedUploadedBefore(
    uploadedBefore: Date,
    after: string | undefined,
    limit: number,
  ): Promise<UnreferencedDocumentPage>;
  /**
   * Deletes the row while nothing points at it, calling `removeObject` with its key inside that
   * deletion; whether it was deleted. A failing `removeObject`, or a key that cannot be decrypted,
   * keeps the row.
   */
  removeUnreferenced(
    document: UnreferencedDocument,
    removeObject: (storageKey: string) => Promise<void>,
  ): Promise<boolean>;
}

export interface PurgeUnreferencedDocumentsOptions {
  readonly store: UnreferencedDocumentStore;
  readonly storage: Pick<StoragePort, 'remove'>;
  readonly settings: SettingsReader;
  /** The line of each document that could not be removed: its id and a reason. */
  readonly log: Pick<Logger, 'error'>;
  /** Where that failure is reported; the error tracker unless a spec sets one. */
  readonly report?: (error: unknown) => void;
  /** The clock; the system clock unless a spec sets one. */
  readonly clock?: () => Date;
  readonly pageSize?: number;
}

export function purgeUnreferencedDocuments({
  store,
  storage,
  settings,
  log,
  report = reportError,
  clock = () => new Date(),
  pageSize = UNREFERENCED_PAGE_SIZE,
}: PurgeUnreferencedDocumentsOptions): Job {
  const remove = async (document: UnreferencedDocument) => {
    try {
      await store.removeUnreferenced(document, (storageKey) => storage.remove(storageKey));
    } catch (error: unknown) {
      log.error(
        { documentId: document.id, reason: error instanceof Error ? error.name : 'unknown' },
        'An unreferenced document could not be removed',
      );
      report(error);
    }
  };
  return defineJob({
    name: 'purge-unreferenced-documents',
    payload: z.object({}),
    schedule: '50 * * * *',
    run: async () => {
      const window = await settings.read(DOCUMENT_UNREFERENCED_PURGE_AFTER_HOURS_SETTING, hours);
      const uploadedBefore = instantBefore(clock(), window * SECONDS_PER_HOUR);
      let after: string | undefined;
      do {
        const page = await store.listUnreferencedUploadedBefore(uploadedBefore, after, pageSize);
        for (const document of page.documents) await remove(document);
        after = page.next;
      } while (after !== undefined);
    },
  });
}
