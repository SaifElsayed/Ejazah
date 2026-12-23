// 002:T285 (SRS FR-ADMIN-23, DEC-190; the owner, 2026-12-24: «موافق عالباقي»): an administrator signs a
// person out of every device, `users.signOutEverywhere`, on the administrator kind's transaction and
// keyed there (`runOn`), as `users.removeSignInIdentity` is. For the owner of an account without a
// password whom another device refused, who has no reset to end that device's session with; it works
// whether one device at a time is on or off.
//
// THE ORDER (003:T005): the account's lock first, then the account read under it (`NOT_FOUND` for an
// unknown or deleted one), then every live session revoked `admin_action` at the database's clock and
// the push tokens removed. Nothing else of the account changes: its owner signs in again at once, since
// a refusal holds only while the session that gave it lives. The live channel is told once the
// transaction has committed (`account`), so an open app leaves then and not at its next request.
//
// An account with no live session is answered the same, with nothing to end. The router audits the
// first run of a key only. One info line of ids.
import type { UsersSignOutEverywhereInput } from '@ijazah/contracts/admin';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { publisherOn } from '../../platform/live/live-publisher.js';
import type { Logger } from '../../platform/logging/logger.js';
import { removePushTokensOf } from './push-tokens.repository.js';
import { accountSignIns } from './sign-in-identities.repository.js';
import { lockAccount } from './standing.repository.js';
import { UserSessionsRepository } from './user-sessions.repository.js';

export interface SignOutEverywhere {
  signOutByAdministrator(
    tx: Transaction,
    adminId: string,
    input: UsersSignOutEverywhereInput,
  ): Promise<{ readonly replayed: boolean }>;
}

export interface SignOutEverywhereDependencies {
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'runOn'>;
  readonly log: Pick<Logger, 'info'>;
}

export function createSignOutEverywhere({
  idempotency,
  log,
}: SignOutEverywhereDependencies): SignOutEverywhere {
  return {
    async signOutByAdministrator(tx, adminId, { targetUserId, reason, idempotencyKey }) {
      const { replayed } = await idempotency.runOn(
        tx,
        {
          scope: 'users.signOutEverywhere',
          key: idempotencyKey,
          actorId: adminId,
          input: { targetUserId, reason },
        },
        async (keyed) => {
          await lockAccount(keyed, targetUserId);
          if ((await accountSignIns(keyed, targetUserId)) === null) {
            throw new DomainError('NOT_FOUND');
          }
          await new UserSessionsRepository(keyed).revokeAll(keyed, targetUserId, 'admin_action', {
            at: await clockTimestamp(keyed),
          });
          await removePushTokensOf(keyed, targetUserId);
          log.info(
            { adminId, userId: targetUserId, reason: 'signed_out_everywhere' },
            'An administrator signed a person out of every device',
          );
          return {};
        },
      );
      if (!replayed) publisherOn(tx)?.afterCommit([targetUserId], { type: 'account' });
      return { replayed };
    },
  };
}
