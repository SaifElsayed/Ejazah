// T017: the public profile's columns, `users.display_name`, `users.gender`, `users.photo_key` and
// `teacher_profiles.bio`, `qualification_summary` and `years_teaching` (FR-310, R-218; 002:T248).
// Queries only; the service decides what is answered. The write is one conditional `updateManyAndReturn` on the caller's approved
// profile: Postgres evaluates its condition on the row it locks, so no read decides it (T005's
// rule 1) and a profile whose approval ended is told so by a null, nothing written.
import type { Database } from '../../platform/db/prisma.repository.js';

type Client = Pick<Database, 'user' | 'teacherProfile'>;

/** What `teacher.profile.get` reads of a teacher's account and profile. */
export interface OwnProfileRow {
  readonly displayName: string;
  readonly gender: 'male' | 'female';
  readonly photoKey: string | null;
  readonly bio: string;
  readonly qualificationSummary: string;
  /** 002:T248: null while not stated. */
  readonly yearsTeaching: number | null;
}

/** What the teacher edits, as stored. */
export type ProfileFields = Pick<OwnProfileRow, 'bio' | 'qualificationSummary' | 'yearsTeaching'>;

/** An edit of them: absent years are left as they stand, null ones cleared (002:T248). */
export interface ProfileEdit {
  readonly bio: string;
  readonly qualificationSummary: string;
  readonly yearsTeaching: number | null | undefined;
}

export class TeacherProfileRepository {
  readonly #database: Client;

  constructor(database: Client) {
    this.#database = database;
  }

  /** The teacher's own profile; null when the account or its profile is gone. */
  async readOwn(teacherUserId: string): Promise<OwnProfileRow | null> {
    const row = await this.#database.user.findUnique({
      where: { id: teacherUserId },
      select: {
        displayName: true,
        gender: true,
        photoKey: true,
        teacherProfile: {
          select: { bio: true, qualificationSummary: true, yearsTeaching: true },
        },
      },
    });
    if (row?.teacherProfile == null) return null;
    return {
      // A live account keeps its name (ERD §15 rule 32).
      displayName: row.displayName ?? '',
      gender: row.gender,
      photoKey: row.photoKey,
      bio: row.teacherProfile.bio,
      qualificationSummary: row.teacherProfile.qualificationSummary,
      yearsTeaching: row.teacherProfile.yearsTeaching,
    };
  }

  /** Writes the edit on the teacher's approved profile and answers it as stored; null when there is none. */
  async write(
    teacherUserId: string,
    { bio, qualificationSummary, yearsTeaching }: ProfileEdit,
  ): Promise<ProfileFields | null> {
    const rows = await this.#database.teacherProfile.updateManyAndReturn({
      where: { userId: teacherUserId, verificationStatus: 'approved' },
      data: {
        bio,
        qualificationSummary,
        ...(yearsTeaching === undefined ? {} : { yearsTeaching }),
      },
      select: { bio: true, qualificationSummary: true, yearsTeaching: true },
    });
    return rows[0] ?? null;
  }
}
