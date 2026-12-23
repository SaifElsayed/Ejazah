// L3-2 of the third review (the owner's choice of 2026-12-23; SRS DEC-172 gave the person a way to
// take the photo off, and the administrator had none): from a person's record an administrator opens
// the profile photo and takes it off, on the administrator kind's transaction.
//
// THE LINK (`users.photoLink`). One signed link per press, valid `document_link_ttl_seconds`, as the
// kept signature's (`teachers.keptData.signatureLink`); the router audits it with the reason. The
// record itself answers only whether there is a photo.
//
// THE REMOVAL (`users.removePhoto`), keyed on the call's transaction (`runOn`): the account's lock
// first (`lockAccount`, 003:T005), then the person's own path (`replacePhotoKey(userId, null)`), and
// the file removed once the transaction has committed (`afterCommitDo`), so a rollback never leaves
// an account whose photo's file is gone. The person may add another photo later, and is not told.
//
// An unknown or deleted account is `NOT_FOUND`; one with no photo is `CONFLICT` `photo`/`no_photo`.
// The photo's key and its link reach no log line and no audit entry (R-SEC-2): a file the storage does
// not remove is named by its owner alone, as `AccountService.removePhoto` names it.
import type { UsersPhotoLinkInput, UsersRemovePhotoInput } from '@ijazah/contracts/admin';
import { addSeconds } from '@ijazah/time';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { publisherOn } from '../../platform/live/live-publisher.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { StoragePort } from '../../platform/ports/storage/storage.port.js';
import { DOCUMENT_LINK_TTL_SETTING, documentLinkTtl } from '../../platform/settings/keys.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { lockAccount } from './standing.repository.js';
import { photoKeyOf, UsersRepository } from './users.repository.js';

export interface ProfilePhotoAdministration {
  /** One short-lived link to the person's photo. */
  link(
    tx: Transaction,
    adminId: string,
    input: UsersPhotoLinkInput,
  ): Promise<{ readonly url: string; readonly expiresAt: string }>;
  /** Takes the photo off the account, its file with it once committed. */
  remove(
    tx: Transaction,
    adminId: string,
    input: UsersRemovePhotoInput,
  ): Promise<{ readonly replayed: boolean }>;
}

export interface ProfilePhotoAdministrationDependencies {
  readonly storage: Pick<StoragePort, 'temporaryLink' | 'remove'>;
  readonly settings: SettingsReader;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'runOn'>;
  readonly log: Pick<Logger, 'info' | 'warn'>;
}

export function createProfilePhotoAdministration({
  storage,
  settings,
  idempotency,
  log,
}: ProfilePhotoAdministrationDependencies): ProfilePhotoAdministration {
  /** Refuses an account with no photo, in one line of ids. */
  const noPhoto = (adminId: string, userId: string) => {
    log.info({ adminId, userId, reason: 'no_photo' }, 'An act on a profile photo was refused');
    return markRefusalLogged(
      new DomainError('CONFLICT', undefined, { details: [{ path: 'photo', code: 'no_photo' }] }),
    );
  };

  return {
    async link(tx, adminId, { targetUserId }) {
      const key = await photoKeyOf(tx, targetUserId);
      if (key === undefined) throw new DomainError('NOT_FOUND');
      if (key === null) throw noPhoto(adminId, targetUserId);
      const ttl = await settings.read(DOCUMENT_LINK_TTL_SETTING, documentLinkTtl);
      return {
        url: await storage.temporaryLink(key, ttl),
        expiresAt: addSeconds(await clockTimestamp(tx), ttl),
      };
    },

    async remove(tx, adminId, { targetUserId, reason, idempotencyKey }) {
      const list = publisherOn(tx);
      if (list?.afterCommitDo === undefined) {
        throw new Error(
          'An administrator takes a photo off on a transaction its caller kind bound an after-commit list to, so its file goes only once that has committed.',
        );
      }
      const { replayed } = await idempotency.runOn(
        tx,
        {
          scope: 'users.removePhoto',
          key: idempotencyKey,
          actorId: adminId,
          input: { targetUserId, reason },
        },
        async (keyed) => {
          await lockAccount(keyed, targetUserId);
          const removed = await new UsersRepository(keyed).replacePhotoKey(targetUserId, null);
          if (removed === null) throw noPhoto(adminId, targetUserId);
          list.afterCommitDo?.(() => {
            void storage.remove(removed).catch((error: unknown) => {
              log.warn(
                { userId: targetUserId, reason: error instanceof Error ? error.name : 'unknown' },
                'A removed photo could not be removed from storage',
              );
            });
          });
          log.info(
            { adminId, userId: targetUserId, reason: 'photo_removed' },
            'An administrator removed a profile photo',
          );
          return null;
        },
      );
      return { replayed };
    },
  };
}
