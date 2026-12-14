// 003:T135 and 002:T209 (SRS DEC-131; the owner's Q-A2 (a), 2026-12-14, and «Approve all six», 1):
// the tracks a teacher is shown on, the one rule Explore (`discovery.service.ts`' listing, which adds
// "an active package of the track") and «مساراتك» (`teacher.profile.get`, through `main.ts`) share.
// مسار الحفظ when the teacher chose it; مسار الإجازة only while the teacher holds at least one approved
// ijazah, chosen or not: so a teacher who chose both and whose ijazah was rejected shows on مسار الحفظ
// only, and a recitation teacher whose later ijazah is approved gains مسار الإجازة. Reads only, no
// lock, on the client given.
import { type PackageTrack, packageTrack } from '@ijazah/contracts';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { chosenTracksOf } from '../identity/index.js';
import { approvedIjazahs } from './discovery.repository.js';

/** The tracks shown, in the contract's order, of a teacher who chose `chosen`. */
export function tracksShownOf(
  chosen: readonly PackageTrack[],
  holdsApprovedIjazah: boolean,
): PackageTrack[] {
  return packageTrack.options.filter((track) =>
    track === 'ijazah_track' ? holdsApprovedIjazah : chosen.includes(track),
  );
}

/** The tracks one teacher is shown on: the teacher's choice and approved ijazahs, read now. */
export async function teacherTracksOf(
  tx: Pick<Transaction, 'teacherProfile' | 'teacherCredential'>,
  teacherUserId: string,
): Promise<PackageTrack[]> {
  const [chosen, approved] = await Promise.all([
    chosenTracksOf(tx, [teacherUserId]),
    approvedIjazahs(tx, [teacherUserId]),
  ]);
  return tracksShownOf(chosen.get(teacherUserId) ?? [], approved.length > 0);
}
