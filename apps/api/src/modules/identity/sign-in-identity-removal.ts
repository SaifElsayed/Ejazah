// R1 T207 (SRS DEC-138; ADR 0012 D3 as amended; FR-AUTH-13 as amended; the owner's Q4 of
// 2026-12-13): an administrator removes a linked sign-in (`auth_identities`) from a person's record,
// `users.removeSignInIdentity`, on the administrator kind's transaction and keyed there (`runOn`), as
// `users.cancelDeletion` is.
//
// THE ORDER (003:T005): the account's lock first (`lockAccount`, `FOR UPDATE` on the `users` row),
// then the account and its identities read under it, then the delete. A sign-in that links an
// identity takes the same lock (`sign-in.service.ts`, `#signInOver`), so a removal and a link never
// judge a stale count; the identity's own row needs no lock of its own.
//
// THE RULE. Never the account's only way to sign in: an account with no password and one identity is
// refused `CONFLICT` `identityId`/`only_sign_in_method` (the owner's Q4). An unknown or deleted
// account, or an identity not its own, is `NOT_FOUND`. A removal revokes every live session of the
// account, `admin_action`, at the database's clock (the owner's Q4); the person signs in again with
// what is left.
//
// The outcome, the provider and the instant it was linked, is stored with the key so a replay
// answers it as the first run did; the router audits the first run only. One info line of ids each,
// removed or refused (`sign_in_identity_removed`, `only_sign_in_method`).
import type { UsersRemoveSignInIdentityInput } from '@ijazah/contracts/admin';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { Logger } from '../../platform/logging/logger.js';
import { lockAccount } from './standing.repository.js';
import { UserSessionsRepository } from './user-sessions.repository.js';

/** What a removal took away, for the audit's `before`. */
export interface RemovedSignInIdentity {
  readonly provider: 'google' | 'apple';
  /** The instant the identity was linked (`auth_identities.created_at`), ISO. */
  readonly linkedAt: string;
}

export interface SignInIdentityRemoval {
  removeByAdministrator(
    tx: Transaction,
    adminId: string,
    input: UsersRemoveSignInIdentityInput,
  ): Promise<{ readonly replayed: boolean; readonly removed: RemovedSignInIdentity }>;
}

export interface SignInIdentityRemovalDependencies {
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'runOn'>;
  readonly log: Pick<Logger, 'info'>;
}

/** The fewest sign-in identities an account with no password keeps. */
const LAST_IDENTITY = 1;

export function createSignInIdentityRemoval({
  idempotency,
  log,
}: SignInIdentityRemovalDependencies): SignInIdentityRemoval {
  return {
    async removeByAdministrator(tx, adminId, { targetUserId, identityId, reason, idempotencyKey }) {
      const { outcome, replayed } = await idempotency.runOn(
        tx,
        {
          scope: 'users.removeSignInIdentity',
          key: idempotencyKey,
          actorId: adminId,
          input: { targetUserId, identityId, reason },
        },
        async (keyed) => {
          await lockAccount(keyed, targetUserId);
          const account = await keyed.user.findFirst({
            where: { id: targetUserId, deletedAt: null },
            select: {
              passwordHash: true,
              authIdentities: { select: { id: true, provider: true, createdAt: true } },
            },
          });
          const identity = account?.authIdentities.find(({ id }) => id === identityId);
          if (account === null || account === undefined || identity === undefined) {
            throw new DomainError('NOT_FOUND');
          }
          if (account.passwordHash === null && account.authIdentities.length <= LAST_IDENTITY) {
            log.info(
              { adminId, userId: targetUserId, identityId, reason: 'only_sign_in_method' },
              'An administrator removal of a sign-in was refused',
            );
            throw markRefusalLogged(
              new DomainError('CONFLICT', undefined, {
                details: [{ path: 'identityId', code: 'only_sign_in_method' }],
              }),
            );
          }
          await keyed.authIdentity.delete({ where: { id: identityId } });
          await new UserSessionsRepository(keyed).revokeAll(keyed, targetUserId, 'admin_action', {
            at: await clockTimestamp(keyed),
          });
          log.info(
            { adminId, userId: targetUserId, identityId, reason: 'sign_in_identity_removed' },
            'An administrator removed a sign-in',
          );
          return { provider: identity.provider, linkedAt: identity.createdAt.toISOString() };
        },
      );
      return { replayed, removed: outcome };
    },
  };
}
