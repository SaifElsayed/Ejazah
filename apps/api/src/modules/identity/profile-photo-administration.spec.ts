// L3-2 of the third review (the owner's choice of 2026-12-23): an administrator opens a person's
// profile photo and takes it off, on the administrator kind's transaction (`users.photoLink`,
// `users.removePhoto`). The link lives `document_link_ttl_seconds`; the removal is keyed there, goes
// through the person's own `replacePhotoKey(userId, null)`, and removes the file only once the
// transaction has committed, never after a rollback or a replay. `CONFLICT` `photo`/`no_photo` with no
// photo, `NOT_FOUND` for an unknown or deleted account. No line ever carries the photo's key.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { addSeconds } from '@ijazah/time';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDatabase, type Transaction } from '../../platform/db/prisma.repository.js';
import { IdempotencyRepository } from '../../platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { bindToTransaction, RequestLive } from '../../platform/live/live-publisher.js';
import {
  buildIdentity,
  createAccount,
  openSpecDatabase,
  rowsOf,
  SpecStorage,
} from './__fixtures__/identity.js';
import { createProfilePhotoAdministration } from './profile-photo-administration.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

const ADMIN = '0199d0a0-0000-7000-8000-0000000ad302';
const reason = 'بلاغ من طالب عن الصورة';
const TTL = 300;
const identity = buildIdentity(database, {
  settings: { idempotency_key_ttl_hours: 24, document_link_ttl_seconds: TTL },
});
const lines: { fields: unknown; message: string }[] = [];
const say = (fields: unknown, message = '') => void lines.push({ fields, message });
let storage = new SpecStorage();
beforeEach(() => {
  lines.length = 0;
  storage = new SpecStorage();
});

const photos = () =>
  createProfilePhotoAdministration({
    storage,
    settings: identity.settings,
    idempotency: new IdempotencyService<Transaction>({
      store: new IdempotencyRepository(database),
      settings: identity.settings,
      clock: identity.clock.now,
    }),
    log: { info: say, warn: say },
  });

const key = () => `remove-photo-${randomUUID()}`;
/** As the administrator kind runs a call: its after-commit list on the transaction, flushed once it commits. */
async function asAdministrator<T>(act: (tx: Transaction) => Promise<T>): Promise<T> {
  const live = new RequestLive({ publish: () => undefined }, { warn: say });
  const answer = await database.$transaction(async (tx) => {
    const release = bindToTransaction(tx, live);
    try {
      return await act(tx);
    } finally {
      release();
    }
  });
  live.flush();
  await new Promise((resolve) => setImmediate(resolve));
  return answer;
}
const link = (targetUserId: string) =>
  asAdministrator((tx) => photos().link(tx, ADMIN, { targetUserId, reason }));
const remove = (targetUserId: string, idempotencyKey = key()) =>
  asAdministrator((tx) => photos().remove(tx, ADMIN, { targetUserId, reason, idempotencyKey }));

/** An account with a photo stored under its own key. */
async function pictured() {
  const { userId } = await createAccount(database);
  const photoKey = `photos/${userId}/${randomUUID()}.jpg`;
  await rowsOf(database).setPhotoKey(userId, photoKey);
  return { userId, photoKey };
}
const photoOf = async (userId: string) =>
  (await rowsOf(database).deletedUser(userId))?.photoKey ?? null;

const NO_PHOTO = { code: 'CONFLICT', details: [{ path: 'photo', code: 'no_photo' }] };

describe('the link to a profile photo (L3-2)', () => {
  it('signs the photo for the documents’ lifetime, and changes nothing', async () => {
    const { userId, photoKey } = await pictured();
    const answer = await link(userId);
    expect(answer.url).toBe(await storage.temporaryLink(photoKey, TTL));
    // The database's clock is not the spec's: twice the lifetime is room enough.
    expect(new Date(answer.expiresAt) > new Date()).toBe(true);
    expect(new Date(answer.expiresAt) <= new Date(addSeconds(new Date(), 2 * TTL))).toBe(true);
    expect(await photoOf(userId)).toBe(photoKey);
    expect(lines).toEqual([]);
  });

  it('refuses an account with no photo, in one line of ids', async () => {
    const { userId } = await createAccount(database);
    await expect(link(userId)).rejects.toMatchObject(NO_PHOTO);
    expect(lines.map(({ fields }) => fields)).toEqual([
      { adminId: ADMIN, userId, reason: 'no_photo' },
    ]);
  });

  it('answers NOT_FOUND for an unknown account, and for a deleted one whose photo is still kept', async () => {
    await expect(link(randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const { userId } = await pictured();
    await rowsOf(database).softDelete(userId);
    await expect(link(userId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('the removal of a profile photo (L3-2)', () => {
  it('takes the photo off the account and its file from the storage', async () => {
    const { userId, photoKey } = await pictured();
    expect(await remove(userId)).toEqual({ replayed: false });
    expect(await photoOf(userId)).toBeNull();
    expect(storage.removed).toEqual([photoKey]);
    expect(lines.map(({ fields }) => fields)).toEqual([
      { adminId: ADMIN, userId, reason: 'photo_removed' },
    ]);
    expect(JSON.stringify(lines)).not.toContain(photoKey);
  });

  it('leaves the photo and its file where the transaction rolls back', async () => {
    const { userId, photoKey } = await pictured();
    await expect(
      asAdministrator(async (tx) => {
        await photos().remove(tx, ADMIN, { targetUserId: userId, reason, idempotencyKey: key() });
        expect(storage.removed).toEqual([]);
        throw new Error('the audit entry failed');
      }),
    ).rejects.toThrow('the audit entry failed');
    expect(await photoOf(userId)).toBe(photoKey);
    expect(storage.removed).toEqual([]);
  });

  it('answers a replay of the key replayed, and leaves the photo added since', async () => {
    const { userId, photoKey } = await pictured();
    const idempotencyKey = key();
    await remove(userId, idempotencyKey);
    const next = `photos/${userId}/${randomUUID()}.jpg`;
    await rowsOf(database).setPhotoKey(userId, next);
    expect(await remove(userId, idempotencyKey)).toEqual({ replayed: true });
    expect(await photoOf(userId)).toBe(next);
    expect(storage.removed).toEqual([photoKey]);
  });

  it('refuses an account with no photo, and a deleted or unknown account, removing nothing', async () => {
    const { userId } = await createAccount(database);
    await expect(remove(userId)).rejects.toMatchObject(NO_PHOTO);
    const deleted = await pictured();
    await rowsOf(database).softDelete(deleted.userId);
    await expect(remove(deleted.userId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(remove(randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await photoOf(deleted.userId)).toBe(deleted.photoKey);
    expect(storage.removed).toEqual([]);
  });

  it('stands where the storage does not remove the file, named by its owner alone', async () => {
    const { userId, photoKey } = await pictured();
    storage.fails = true;
    expect(await remove(userId)).toEqual({ replayed: false });
    expect(await photoOf(userId)).toBeNull();
    expect(lines.at(-1)?.fields).toEqual({ userId, reason: 'Error' });
    expect(JSON.stringify(lines)).not.toContain(photoKey);
  });

  it('refuses to run where nothing would remove the file after the commit', async () => {
    const { userId, photoKey } = await pictured();
    await expect(
      database.$transaction((tx) =>
        photos().remove(tx, ADMIN, { targetUserId: userId, reason, idempotencyKey: key() }),
      ),
    ).rejects.toThrow('after-commit list');
    expect(await photoOf(userId)).toBe(photoKey);
  });
});
