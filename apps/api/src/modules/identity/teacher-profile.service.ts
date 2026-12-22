// T017 (FR-310, FR-PROFILE-1, R-GENDER-6, research R-218): the approved teacher's own public
// profile. The specs are teacher-profile.service.spec.ts (over the database) and the router's
// refusals (teacher-profile.router.spec.ts).
//
// - `get` answers the display name, the photo as a signed link that lapses after
//   `document_link_ttl_seconds` (never the storage key, `users.photo_key`, which only
//   `POST /uploads/photos` writes), the bio, the qualification summary, the gender of the account,
//   and `published`: the visibility predicate's answer for this teacher as a same-gender student
//   would get it (FR-315), asked of the predicate itself with the session's gender
//   (`isPublishedTeacher`, which `teacher.packages.list` asks too), so it holds exactly when
//   discovery would show the teacher.
// - 002:T209 (the owner's «Approve all six», 1, 2026-12-14): `get` also answers `tracks`, «مساراتك»
//   on «إجازاتي»: the tracks the teacher is shown on, by catalog's one rule (`teacherTracksOf`,
//   bound as `tracksOf` by `main.ts`; identity never reads catalog's rows): مسار الحفظ when chosen,
//   مسار الإجازة only with an approved ijazah.
// - 002:T248 (SRS DEC-163): both answer «سنوات التدريس» once stated. `update` takes them optionally:
//   absent keeps what is stored (an installed app sends none), null clears them.
// - `update` writes those three and nothing else: the display name stays
//   `account.updateProfile`'s (T158), the photo the upload route's, and no input names the gender
//   (R-GENDER-6). One conditional statement on the approved profile, no lock: no read decides it
//   (T005's rule 1), and it holds no lock but its own row's, so no order is at stake (rule 2).
import type {
  PackageTrack,
  TeacherProfileGetOutput,
  TeacherProfileUpdateInput,
  TeacherProfileUpdateOutput,
} from '@ijazah/contracts';

import type { Database } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { StoragePort } from '../../platform/ports/storage/storage.port.js';
import { DOCUMENT_LINK_TTL_SETTING, documentLinkTtl } from '../../platform/settings/keys.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { type OwnProfileRow, TeacherProfileRepository } from './teacher-profile.repository.js';
import { isPublishedTeacher } from './visible-teachers.repository.js';

/** What the profile is built over. */
export interface TeacherProfileDependencies {
  readonly database: Pick<Database, 'user' | 'teacherProfile'>;
  readonly settings: SettingsReader;
  readonly storage: Pick<StoragePort, 'temporaryLink'>;
  /** 002:T209: the tracks the teacher is shown on, catalog's `teacherTracksOf`. */
  readonly tracksOf: (teacherUserId: string) => Promise<readonly PackageTrack[]>;
}

/** The years of teaching once stated, and no field before (002:T248). */
function yearsOf({ yearsTeaching }: Pick<OwnProfileRow, 'yearsTeaching'>) {
  return yearsTeaching === null ? {} : { yearsTeaching };
}

export class TeacherProfileService {
  readonly #profiles: TeacherProfileRepository;
  readonly #dependencies: TeacherProfileDependencies;

  constructor(dependencies: TeacherProfileDependencies) {
    this.#dependencies = dependencies;
    this.#profiles = new TeacherProfileRepository(dependencies.database);
  }

  /** The teacher's own profile; `requester` is the session's gender, the teacher's own. */
  async get(teacherUserId: string, requester: RequesterGender): Promise<TeacherProfileGetOutput> {
    const [row, published, tracks] = await Promise.all([
      this.#profiles.readOwn(teacherUserId),
      isPublishedTeacher(this.#dependencies.database, requester, teacherUserId),
      this.#dependencies.tracksOf(teacherUserId),
    ]);
    if (row === null) throw new DomainError('FORBIDDEN');
    const photoUrl = await this.#photoUrl(row.photoKey);
    return {
      displayName: row.displayName,
      ...(photoUrl === undefined ? {} : { photoUrl }),
      bio: row.bio,
      qualificationSummary: row.qualificationSummary,
      ...yearsOf(row),
      gender: row.gender,
      published,
      tracks: [...tracks],
    };
  }

  /** The bio, the qualification summary and the years; FORBIDDEN, nothing written, without an approved profile. */
  async update(
    teacherUserId: string,
    input: TeacherProfileUpdateInput,
  ): Promise<TeacherProfileUpdateOutput> {
    const { bio, qualificationSummary, yearsTeaching } = input;
    const edit = { bio, qualificationSummary, yearsTeaching };
    const stored = await this.#profiles.write(teacherUserId, edit);
    if (stored === null) throw new DomainError('FORBIDDEN');
    return {
      bio: stored.bio,
      qualificationSummary: stored.qualificationSummary,
      ...yearsOf(stored),
    };
  }

  async #photoUrl(photoKey: string | null): Promise<string | undefined> {
    if (photoKey === null) return undefined;
    const seconds = await this.#dependencies.settings.read(
      DOCUMENT_LINK_TTL_SETTING,
      documentLinkTtl,
    );
    return this.#dependencies.storage.temporaryLink(photoKey, seconds);
  }
}
