// R1 T207 (SRS DEC-138; ADR 0012 D3 as amended; the owner's Q4 of 2026-12-13): the queries behind an
// administrator's removal of a linked sign-in (`sign-in-identity-removal.ts`), on identity's tables
// (`users`, `auth_identities`), which only identity's repositories reach (R-API-6; PR #172, the
// type-aware lint). The caller holds the account's lock (`lockAccount`) before either.
import type { Transaction } from '../../platform/db/prisma.repository.js';

/** One provider identity linked to an account. */
export interface LinkedSignIn {
  readonly id: string;
  readonly provider: 'google' | 'apple';
  /** `auth_identities.created_at`, the instant it was linked. */
  readonly createdAt: Date;
}

/** How a live account signs in: whether it has a password, and its linked identities. */
export interface AccountSignIns {
  readonly hasPassword: boolean;
  readonly identities: readonly LinkedSignIn[];
}

/**
 * The live account's ways to sign in, or null for an unknown or deleted account. Bounded: one row,
 * and its identities, at most one per provider.
 */
export async function accountSignIns(
  tx: Transaction,
  userId: string,
): Promise<AccountSignIns | null> {
  const account = await tx.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: {
      passwordHash: true,
      authIdentities: { select: { id: true, provider: true, createdAt: true } },
    },
  });
  if (account === null) return null;
  return { hasPassword: account.passwordHash !== null, identities: account.authIdentities };
}

/** Removes one provider identity by its id. */
export async function removeSignIn(tx: Transaction, identityId: string): Promise<void> {
  await tx.authIdentity.delete({ where: { id: identityId } });
}
