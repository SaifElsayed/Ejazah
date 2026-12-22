// T016: the `teacher.profile` namespace of the user surface (specs/003-booking/contracts/
// app-surface.md "`teacher.profile` — identity"; FR-310, FR-PROFILE-1, FR-PROFILE-7).
//
// `update` writes the bio, the qualification summary and the years of teaching (002:T248) only: the
// display name stays
// `account.updateProfile`'s (T158) and the photo `POST /uploads/photos`'. The gender is shown on
// `get` and named by no input (R-GENDER-6). `published` is the visibility predicate's answer for
// this teacher as a same-gender student would get it (FR-315).
import { z } from 'zod';

import { gender } from './onboarding.js';
import { packageTrack } from './packages.js';
import { QUALIFICATION_MAX_LENGTH } from './teacher-application.js';
import { typedText } from './text.js';

/** The longest bio the profile takes, in characters. Empty is allowed: the column holds `''`. */
export const BIO_MAX_LENGTH = 1000;

/** 002:T248 (SRS DEC-163): the most years of teaching the profile takes; the least is 0 (ERD §15 rule 126). */
export const YEARS_TEACHING_MAX = 60;

/** «سنوات التدريس»: whole years, as the teacher states them. */
export const yearsTeaching = z.int().min(0).max(YEARS_TEACHING_MAX);

/** `teacher.profile.get`'s answer. */
export const teacherProfileGetOutput = z.object({
  displayName: z.string(),
  /** A signed, expiring link to the profile photo, when one is set. */
  photoUrl: z.string().optional(),
  bio: z.string(),
  qualificationSummary: z.string(),
  /** 002:T248: absent while the teacher has not stated them. Optional, additive. */
  yearsTeaching: yearsTeaching.optional(),
  gender,
  published: z.boolean(),
  /**
   * 002:T209 (the owner's «Approve all six», 1, 2026-12-14): «مساراتك» on «إجازاتي», the tracks the
   * teacher is shown on (مسار الحفظ when chosen; مسار الإجازة only with an approved ijazah).
   * Optional, additive.
   */
  tracks: z.array(packageTrack).max(2).optional(),
});

/** The qualification has the application form's bound: the same column (FR-150). */
export const teacherProfileUpdateInput = z.object({
  bio: typedText({ max: BIO_MAX_LENGTH }),
  qualificationSummary: typedText({ min: 1, max: QUALIFICATION_MAX_LENGTH }),
  /** 002:T248: absent keeps what is stored (an installed app sends none), null clears it. */
  yearsTeaching: yearsTeaching.nullable().optional(),
});

export const teacherProfileUpdateOutput = z.object({
  bio: z.string(),
  qualificationSummary: z.string(),
  /** 002:T248: as stored after the write; absent while there are none. */
  yearsTeaching: yearsTeaching.optional(),
});

export type TeacherProfileGetOutput = z.infer<typeof teacherProfileGetOutput>;
export type TeacherProfileUpdateInput = z.infer<typeof teacherProfileUpdateInput>;
export type TeacherProfileUpdateOutput = z.infer<typeof teacherProfileUpdateOutput>;
