// 002:T209 (the owner's «Approve all six», 1, 2026-12-14; Q-A2 (a)): `teacher.profile.get` answers
// «مساراتك», the tracks the teacher is shown on, as catalog's rule decides them (`tracksOf`, bound to
// catalog's `teacherTracksOf` by `main.ts`): the service asks it for the caller's own id and answers
// what it says, nothing added and nothing dropped. Over a database double: what the profile reads of
// the database is teacher-profile.service.spec.ts's (over the spec database).
import type { PackageTrack } from '@ijazah/contracts';
import { describe, expect, it } from 'vitest';

import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import { createTeacherProfileService } from './index.js';

const TEACHER = '0193a6f0-0000-7000-8000-00000000d001';
/** The session's gender, as the guard brands it. */
const FEMALE = 'female' as RequesterGender;

/** The database as the profile reads it: one approved teacher, not published. */
const database = {
  user: {
    findUnique: async () => ({
      displayName: 'سارة عادل',
      gender: 'female' as const,
      photoKey: null,
      teacherProfile: { bio: '', qualificationSummary: 'إجازة برواية حفص' },
    }),
    findMany: async () => [],
  },
  teacherProfile: {},
} as never;

function serviceOver(tracks: readonly PackageTrack[], asked: string[]) {
  return createTeacherProfileService({
    database,
    settings: { read: async () => Promise.reject(new Error('no setting is read here')) },
    storage: { temporaryLink: async () => Promise.reject(new Error('no photo here')) },
    tracksOf: async (teacherUserId: string) => {
      asked.push(teacherUserId);
      return tracks;
    },
  });
}

describe('teacher.profile.get, «مساراتك»', () => {
  it("answers the tracks catalog's rule gives for the caller's own id", async () => {
    const asked: string[] = [];
    const answer = await serviceOver(['recitation'], asked).get(TEACHER, FEMALE);
    expect(answer.tracks).toEqual(['recitation']);
    expect(asked).toEqual([TEACHER]);
  });

  it('answers both, and none, as the rule says', async () => {
    expect(
      (await serviceOver(['ijazah_track', 'recitation'], []).get(TEACHER, FEMALE)).tracks,
    ).toEqual(['ijazah_track', 'recitation']);
    expect((await serviceOver([], []).get(TEACHER, FEMALE)).tracks).toEqual([]);
  });
});
