// T014 of specs/005-certification (FR-616, FR-617, FR-618; SRS FR-GENDER-4, FR-GENDER-5; research
// R-409): `users.gender`, the declared gender, after the account's creation. Queries only, each on
// the caller's transaction. The one writer is administrators-only: the admin module's correction
// (T014) and fraud ban (T015) call it, under the person's `users` lock they take first; no user
// procedure reaches it (R-GENDER-6, the surfaces' CI test). The write is one conditional update from
// the gender read under that lock, so it never writes over a value it did not read.
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';

type Client = Pick<Transaction, 'user'>;

/** A declared gender (`gender`, ERD §1). */
export type DeclaredGender = 'male' | 'female';

/** The live person's declared gender; null for none or a deleted one. No lock. */
export async function declaredGenderOf(tx: Client, userId: string): Promise<DeclaredGender | null> {
  const row = await tx.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: { gender: true },
  });
  return row?.gender ?? null;
}

/** 005:T041: a gender flag's person as the administrator reads them. */
export interface FlaggedPerson {
  /** Null once the account is deleted. */
  readonly displayName: string | null;
  /** Null for an account without its role row. */
  readonly role: 'student' | 'teacher' | null;
  readonly declaredGender: DeclaredGender;
}

/**
 * 005:T041: the person a gender flag names. On `database.includeDeleted`, deleted or not, a deleted
 * one's name left out (FR-426); on a transaction, a live one only (`soft-delete.repository.ts`).
 * Null for no such account. One read by the primary key, no lock.
 */
export async function flaggedPersonOf(
  client: Pick<Database['includeDeleted'], 'user'> | Client,
  userId: string,
): Promise<FlaggedPerson | null> {
  // One call for the two clients, which answer the same row; their generic types do not unite.
  const user = await (client as Client).user.findUnique({
    where: { id: userId },
    select: { displayName: true, gender: true, deletedAt: true, roles: { select: { role: true } } },
  });
  if (user === null) return null;
  return {
    displayName: user.deletedAt === null ? user.displayName : null,
    role: user.roles[0]?.role ?? null,
    declaredGender: user.gender,
  };
}

/**
 * Writes the live person's declared gender `to` while the row still holds `from`; whether it did.
 * The caller holds the person's `users` row (`lockAccount`) and read `from` under it.
 */
export async function setDeclaredGender(
  tx: Client,
  userId: string,
  from: DeclaredGender,
  to: DeclaredGender,
): Promise<boolean> {
  const { count } = await tx.user.updateMany({
    where: { id: userId, deletedAt: null, gender: from },
    data: { gender: to },
  });
  return count === 1;
}
