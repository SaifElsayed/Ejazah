// 002:T209 and 003:T135 (the owner's Q-A2 (a) and «Approve all six», 1, 2026-12-14): the tracks a
// teacher is shown on, one rule for Explore and «مساراتك». مسار الحفظ when the teacher chose it;
// مسار الإجازة only while the teacher holds at least one approved ijazah, chosen or not: a pending
// or rejected one opens nothing, and a recitation teacher whose later ijazah is approved gains it.
// The acceptance case: a teacher who chose both and whose ijazah was rejected shows on مسار الحفظ
// only. `teacherTracksOf` reads the chosen tracks (identity's `chosenTracksOf`) and the approved
// ijazahs (`approvedIjazahs`) of the one teacher; discovery adds its own "an active package of the
// track" on top of the same rule (discovery-tracks.service.spec.ts).
import type { PackageTrack } from '@ijazah/contracts';
import { describe, expect, it } from 'vitest';

import { teacherTracksOf, tracksShownOf } from './teacher-tracks.js';

const TEACHER = '0193a6f0-0000-7000-8000-00000000e001';
const OTHER = '0193a6f0-0000-7000-8000-00000000e002';

type Status = 'pending' | 'needs_document' | 'approved' | 'rejected' | 'revoked';

/** The two tables as the read asks them, each `where` honoured. */
function tablesOf(
  chosen: Readonly<Record<string, readonly PackageTrack[]>>,
  ijazahs: readonly { readonly teacherUserId: string; readonly status: Status }[],
) {
  return {
    teacherProfile: {
      findMany: async ({ where }: { where: { userId: { in: string[] } } }) =>
        Object.entries(chosen)
          .filter(([userId]) => where.userId.in.includes(userId))
          .map(([userId, chosenTracks]) => ({ userId, chosenTracks })),
    },
    teacherCredential: {
      findMany: async ({
        where,
      }: {
        where: { teacherUserId: { in: string[] }; status: Status };
      }) =>
        ijazahs
          .filter(
            (row) => where.teacherUserId.in.includes(row.teacherUserId) && row.status === where.status,
          )
          .map((row, index) => ({
            id: `c${index}`,
            teacherUserId: row.teacherUserId,
            listedRiwaya: null,
          })),
    },
  } as never;
}

describe('tracksShownOf, the rule', () => {
  it('shows مسار الحفظ when chosen, مسار الإجازة only with an approved ijazah', () => {
    expect(tracksShownOf(['recitation'], false)).toEqual(['recitation']);
    expect(tracksShownOf(['recitation', 'ijazah_track'], true)).toEqual([
      'recitation',
      'ijazah_track',
    ]);
    expect(tracksShownOf(['ijazah_track'], true)).toEqual(['ijazah_track']);
  });

  it('never shows مسار الإجازة without an approved ijazah, even when chosen', () => {
    expect(tracksShownOf(['ijazah_track'], false)).toEqual([]);
    expect(tracksShownOf(['recitation', 'ijazah_track'], false)).toEqual(['recitation']);
  });

  it('opens مسار الإجازة for a recitation teacher once an ijazah is approved', () => {
    expect(tracksShownOf(['recitation'], true)).toEqual(['recitation', 'ijazah_track']);
  });
});

describe("teacherTracksOf, the one teacher's tracks", () => {
  it('chose both, the ijazah rejected: مسار الحفظ only (the acceptance case)', async () => {
    const tables = tablesOf({ [TEACHER]: ['recitation', 'ijazah_track'] }, [
      { teacherUserId: TEACHER, status: 'rejected' },
    ]);
    expect(await teacherTracksOf(tables, TEACHER)).toEqual(['recitation']);
  });

  it('chose مسار الإجازة alone with the ijazah still pending: no track', async () => {
    const tables = tablesOf({ [TEACHER]: ['ijazah_track'] }, [
      { teacherUserId: TEACHER, status: 'pending' },
      { teacherUserId: TEACHER, status: 'needs_document' },
    ]);
    expect(await teacherTracksOf(tables, TEACHER)).toEqual([]);
  });

  it('a recitation teacher with a later approved ijazah: both', async () => {
    const tables = tablesOf({ [TEACHER]: ['recitation'] }, [
      { teacherUserId: TEACHER, status: 'rejected' },
      { teacherUserId: TEACHER, status: 'approved' },
    ]);
    expect(await teacherTracksOf(tables, TEACHER)).toEqual(['recitation', 'ijazah_track']);
  });

  it("counts the teacher's own ijazahs only, never another teacher's", async () => {
    const tables = tablesOf({ [TEACHER]: ['recitation', 'ijazah_track'], [OTHER]: ['recitation'] }, [
      { teacherUserId: OTHER, status: 'approved' },
    ]);
    expect(await teacherTracksOf(tables, TEACHER)).toEqual(['recitation']);
  });

  it('answers none for a teacher with no profile', async () => {
    expect(await teacherTracksOf(tablesOf({}, []), TEACHER)).toEqual([]);
  });
});
