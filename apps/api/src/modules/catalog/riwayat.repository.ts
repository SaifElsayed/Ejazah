// 002:T209 (SRS DEC-131; ERD §4 `riwayat`; the owner's Q1 (أ) and «في الـmigration», 2026-12-14):
// the seeded list of the 20 riwayat of the ten readings, as the upload's picker, the application and
// the administration's correction read it. The rows are written once, by the migration
// `20261214100000_riwayat`; nothing here writes. Queries only, each on the caller's transaction.
// It returns no teacher, so it is outside the gender suite as `credentials*` is.
import type { RiwayaListItem } from '@ijazah/contracts';

import type { Transaction } from '../../platform/db/prisma.repository.js';

type Client = Pick<Transaction, 'riwayat'>;

/** The 20 riwayat in the list's order (`sort_order`, 1 to 20). */
export function listRiwayat(tx: Client): Promise<RiwayaListItem[]> {
  return tx.riwayat.findMany({
    orderBy: { sortOrder: 'asc' },
    select: { id: true, nameAr: true, nameEn: true, readingAr: true, readingEn: true },
  });
}

/** Of `ids`, those on the list. */
export async function listedRiwayatAmong(
  tx: Client,
  ids: readonly string[],
): Promise<ReadonlySet<string>> {
  if (ids.length === 0) return new Set();
  const rows = await tx.riwayat.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true },
  });
  return new Set(rows.map(({ id }) => id));
}

/** A riwaya of the list by its id, as the review writes and answers it; null when not on the list. */
export function listedRiwayaById(
  tx: Client,
  id: string,
): Promise<{ id: string; nameAr: string; nameEn: string } | null> {
  return tx.riwayat.findUnique({
    where: { id },
    select: { id: true, nameAr: true, nameEn: true },
  });
}
