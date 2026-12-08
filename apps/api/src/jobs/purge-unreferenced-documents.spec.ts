// T093 — the `purge-unreferenced-documents` sweep (PR #80 review, finding 9; owner's decision
// 2026-10-19; R-API-14).
//
// A document is uploaded before the submission that points at it (`teacher.application.submit`,
// `teacher.credentials.add`, `account.identityVerification.submit`), so an upload nobody submits
// would stay in storage for ever. The sweep deletes every document uploaded longer ago than
// `document_unreferenced_purge_after_hours` that no row points at, and its object, through the
// verification module's store, reading the window on every run (FR-034). The store answers a page
// of candidates and removes a row only while nothing points at it, the object inside that removal,
// so a document pointed at in between is kept whole; one that cannot be removed is logged and
// skipped (T150). Its
// double-run assertion calls the handler directly over an in-memory store: two runs leave what one
// run leaves.
import { describe, expect, it, vi } from 'vitest';

import { SettingError, type SettingsReader } from '../platform/settings/settings-reader.js';
import { runOnceAndTwice } from './double-run.js';
import {
  DOCUMENT_UNREFERENCED_PURGE_AFTER_HOURS_SETTING,
  purgeUnreferencedDocuments,
  type UnreferencedDocumentStore,
} from './purge-unreferenced-documents.js';

const NOW = new Date('2026-10-20T09:00:00Z');

/** For the cases that expect no line: one fails them. */
const log = {
  error: (...line: unknown[]) => {
    throw new Error(`an unexpected line: ${JSON.stringify(line)}`);
  },
};

interface Row {
  readonly id: string;
  readonly uploadedAt: Date;
  /** Whether a row of any module points at it. */
  referenced: boolean;
}

function row(id: string, uploadedAt: string, referenced = false): Row {
  return { id, uploadedAt: new Date(uploadedAt), referenced };
}

function storeOf(rows: readonly Row[]) {
  const objects = new Set(rows.map(({ id }) => `documents/${id}.pdf`));
  const store: UnreferencedDocumentStore & { rows: Row[] } = {
    rows: [...rows],
    async listUnreferencedUploadedBefore(uploadedBefore, after, limit) {
      const candidates = this.rows
        .filter(({ id, uploadedAt }) => uploadedAt < uploadedBefore && (after ?? '') < id)
        .sort((one, other) => (one.id < other.id ? -1 : 1))
        .slice(0, limit);
      const next = candidates.length < limit ? undefined : candidates.at(-1)?.id;
      return {
        documents: candidates
          .filter(({ referenced }) => !referenced)
          .map(({ id }) => ({ id, storageKeyEncrypted: Buffer.from(`documents/${id}.pdf`) })),
        ...(next === undefined ? {} : { next }),
      };
    },
    async removeUnreferenced({ id, storageKeyEncrypted }, removeObject) {
      const found = this.rows.find((each) => each.id === id);
      if (found === undefined || found.referenced) return false;
      await removeObject(Buffer.from(storageKeyEncrypted).toString());
      this.rows = this.rows.filter((each) => each.id !== id);
      return true;
    },
  };
  const storage = {
    removed: [] as string[],
    async remove(key: string) {
      this.removed.push(key);
      objects.delete(key);
    },
  };
  return { store, storage, objects };
}

function settingsOf(hours: unknown): SettingsReader & { keys: string[] } {
  return {
    keys: [],
    async read(key, schema) {
      this.keys.push(key);
      if (key !== DOCUMENT_UNREFERENCED_PURGE_AFTER_HOURS_SETTING) {
        throw new SettingError(key, 'missing');
      }
      const parsed = schema.safeParse(hours);
      if (!parsed.success) throw new SettingError(key, 'invalid');
      return parsed.data;
    },
  };
}

function world() {
  const { store, storage, objects } = storeOf([
    row('old-unreferenced', '2026-10-17T08:59:59Z'),
    row('old-referenced', '2026-10-17T08:00:00Z', true),
    row('at-the-window', '2026-10-17T09:00:00Z'),
    row('recent', '2026-10-20T08:00:00Z'),
  ]);
  const settings = settingsOf(72);
  const job = purgeUnreferencedDocuments({ store, storage, settings, log, clock: () => NOW });
  return { store, storage, objects, settings, job };
}

describe('purge-unreferenced-documents (T093)', () => {
  it('deletes each document older than the window that nothing points at, and its object', async () => {
    const { store, storage, objects, job } = world();
    await job.handle({});
    expect(store.rows.map(({ id }) => id)).toEqual(['old-referenced', 'at-the-window', 'recent']);
    expect(storage.removed).toEqual(['documents/old-unreferenced.pdf']);
    expect(objects.has('documents/old-unreferenced.pdf')).toBe(false);
  });

  it('keeps a document pointed at after it was listed, and its object', async () => {
    const { store, storage, job } = world();
    const listed = store.listUnreferencedUploadedBefore.bind(store);
    store.listUnreferencedUploadedBefore = async (before, after, limit) => {
      const candidates = await listed(before, after, limit);
      for (const each of store.rows) each.referenced = true;
      return candidates;
    };
    await job.handle({});
    expect(store.rows).toHaveLength(4);
    expect(storage.removed).toEqual([]);
  });

  it('skips a document it cannot remove, logs its id and goes on to the others (T150)', async () => {
    const { store, storage } = storeOf([
      row('a-bad', '2026-10-01T00:00:00Z'),
      row('b-good', '2026-10-01T00:00:00Z'),
      row('c-good', '2026-10-01T00:00:00Z'),
    ]);
    const failure = new Error('storage unreachable');
    const remove = storage.remove.bind(storage);
    storage.remove = async (key) => {
      if (key === 'documents/a-bad.pdf') throw failure;
      await remove(key);
    };
    const error = vi.fn();
    const report = vi.fn();
    const job = purgeUnreferencedDocuments({
      store,
      storage,
      settings: settingsOf(72),
      log: { error },
      report,
      clock: () => NOW,
    });
    await job.handle({});
    expect(store.rows.map(({ id }) => id)).toEqual(['a-bad']);
    expect(error.mock.calls).toEqual([
      [{ documentId: 'a-bad', reason: 'Error' }, 'An unreferenced document could not be removed'],
    ]);
    expect(report.mock.calls).toEqual([[failure]]);
  });

  it('reads a page at a time, past a page whose documents are all pointed at (T150)', async () => {
    const { store, storage } = storeOf([
      row('a', '2026-10-01T00:00:00Z', true),
      row('b', '2026-10-01T00:00:00Z', true),
      row('c', '2026-10-01T00:00:00Z'),
      row('d', '2026-10-01T00:00:00Z'),
      row('e', '2026-10-01T00:00:00Z'),
    ]);
    const list = vi.spyOn(store, 'listUnreferencedUploadedBefore');
    const job = purgeUnreferencedDocuments({
      store,
      storage,
      settings: settingsOf(72),
      log,
      clock: () => NOW,
      pageSize: 2,
    });
    await job.handle({});
    expect(list.mock.calls.map(([, after, limit]) => [after, limit])).toEqual([
      [undefined, 2],
      ['b', 2],
      ['d', 2],
    ]);
    expect(store.rows.map(({ id }) => id)).toEqual(['a', 'b']);
  });

  it('reads its window through the settings reader on every run, and fails closed without it', async () => {
    const { settings, job } = world();
    await job.handle({});
    await job.handle({});
    expect(settings.keys).toEqual([
      DOCUMENT_UNREFERENCED_PURGE_AFTER_HOURS_SETTING,
      DOCUMENT_UNREFERENCED_PURGE_AFTER_HOURS_SETTING,
    ]);
    for (const hours of [undefined, 0]) {
      const { store, storage } = storeOf([row('old', '2026-10-01T00:00:00Z')]);
      const job = purgeUnreferencedDocuments({
        store,
        storage,
        settings: settingsOf(hours),
        log,
        clock: () => NOW,
      });
      await expect(job.handle({})).rejects.toBeInstanceOf(SettingError);
      expect(store.rows).toHaveLength(1);
    }
  });

  it('runs on a schedule, with no payload', () => {
    const { job } = world();
    expect(job.name).toBe('purge-unreferenced-documents');
    expect(job.schedule).toEqual(expect.any(String));
  });

  it('leaves after two runs what it leaves after one (R-API-14)', async () => {
    const { once, twice } = await runOnceAndTwice({
      world,
      run: async ({ job }) => job.handle({}),
      observe: ({ store, objects }) => ({
        rows: store.rows.map(({ id }) => id),
        objects: [...objects].sort(),
      }),
    });
    expect(once).toEqual({
      rows: ['old-referenced', 'at-the-window', 'recent'],
      objects: [
        'documents/at-the-window.pdf',
        'documents/old-referenced.pdf',
        'documents/recent.pdf',
      ],
    });
    expect(twice).toEqual(once);
  });
});
