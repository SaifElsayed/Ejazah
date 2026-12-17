// T013 of specs/005-certification: the administrator surface's `genderFlags` namespace
// (contracts/admin-surface.md, `genderFlags.*`; FR-614, FR-615; SRS FR-GENDER-3, FR-GENDER-4,
// FR-ADMIN-8; research R-409; the note under T013, Q-G1 (a)).
//
// The queue lists flags by status, the open ones unless said, a flag id as the cursor (a UUIDv7, so
// the order is the order of raising). `get` adds the raiser's reason, the resolution once there is
// one, and the enrollments a correction would end now (a preview: their count and one line each,
// composed by the admin module from booking's, catalog's and identity's entries, R-409; 005:T023,
// Q-G1 (b)). `raise` flags a person from a report (its id stored)
// or on the administrator's own initiative; `dismiss` closes an open flag with a reason. Every
// mutation is keyed (`idempotencyKey`) and refused `already_resolved` once the flag is not open, or
// `open_exists` while the person has an open flag. The person is named `targetUserId`, never
// `userId` (the no-authority-in-input lint; `admin/documents.ts`'s precedent). The list's people
// are ids only. `get` answers the flagged person's name, role and declared gender (V2, 2026-12-17;
// 005:T041), and `correct` and `fraudBan` may carry the gender seen, `seenDeclared`, which sets
// nothing. Additive only once merged (R-API-9).
import { z } from 'zod';

import { subjectSummary } from '../catalog.js';
import { idempotencyKey } from '../idempotency-key.js';
import { gender } from '../onboarding.js';
import { packageTrack, riwayaSummary } from '../packages.js';
import { adminReason } from './admins.js';

/** A flag's state (`gender_flag_status`, ERD §10). */
export const genderFlagStatus = z.enum(['open', 'corrected', 'fraud_ban', 'dismissed']);

/** How an open flag is closed (FR-615). */
export const genderFlagOutcome = z.enum(['corrected', 'fraud_ban', 'dismissed']);

/**
 * The administrators' refusals, CONFLICT with this code (FR-614, FR-615): `report_target_mismatch`
 * (path `reportId`) when the report a flag is raised from is about another person; an administrator
 * sees every report, so the refusal says why rather than hiding it (an unknown report is NOT_FOUND).
 */
export const genderFlagDecisionRefusal = z.enum([
  'already_resolved',
  'open_exists',
  'report_target_mismatch',
  // 005:T015 (Q-G5 (b)): an applicant's fraud ban without the note the applicant sees.
  'applicant_note_required',
  // 005:T041 (V2): the declared gender is no longer the one the administrator saw.
  'gender_changed',
]);

export const adminGenderFlagsListInput = z.strictObject({
  /** The queue's open flags unless said. */
  status: genderFlagStatus.default('open'),
  /** The last flag id of the previous page. */
  cursor: z.uuid().optional(),
});

export const adminGenderFlagsListItem = z.object({
  flagId: z.uuid(),
  flaggedUserId: z.uuid(),
  /** Null when an administrator raised it (FR-GENDER-3). */
  raisedByUserId: z.uuid().nullable(),
  /** The report an administrator raised it from; null otherwise. */
  reportId: z.uuid().nullable(),
  status: genderFlagStatus,
  createdAt: z.iso.datetime(),
});

export const adminGenderFlagsListOutput = z.object({
  items: z.array(adminGenderFlagsListItem),
  nextCursor: z.uuid().optional(),
});

export const adminGenderFlagsGetInput = z.strictObject({ flagId: z.uuid() });

/** A flag's closing: the outcome, the administrator's reason, when and by whom (FR-615). */
export const genderFlagResolution = z.object({
  outcome: genderFlagOutcome,
  note: z.string().nullable(),
  resolvedAt: z.iso.datetime(),
  resolvedByAdminId: z.uuid(),
});

/** A party of an enrollment; the name is null once the account is deleted (`admin/ijazahs.ts`'s shape). */
const party = z.object({ userId: z.uuid(), displayName: z.string().nullable() });

/**
 * 005:T023 (Q-G1 (b)): one enrollment a correction would end: its subject, its sessions (the
 * package's count) and its other party, relative to the flagged person.
 */
export const genderCorrectionLine = z.object({
  enrollmentId: z.uuid(),
  /** Deprecated (003:T135): the panel names the package by `track` and `riwaya`. */
  subject: subjectSummary,
  /**
   * R3 integration, the owner's «Approve all six» item 5 (003:T135, FR-358 as amended): the
   * package's track at purchase; optional so a line of before reads as it did. Additive (R-API-9).
   */
  track: packageTrack.optional(),
  /** R3, item 5: the riwaya of the list of the approved ijazah the package names; else absent. */
  riwaya: riwayaSummary.optional(),
  sessions: z.int().min(1),
  counterpart: party,
});

/**
 * The confirmed enrollments a correction would end now (admin-surface.md:22: a preview count and one
 * line per enrollment, B49's Q-G1 (b)); the count is the number of lines. `enrollmentIds`, the
 * field this preview had before the lines, stays: an output field is never removed (R-API-9); it
 * is the lines' ids, in their order.
 */
export const genderCorrectionPreview = z
  .object({
    count: z.int().nonnegative(),
    enrollmentIds: z.array(z.uuid()),
    lines: z.array(genderCorrectionLine),
  })
  .refine(({ count, lines }) => count === lines.length, {
    message: 'The count is the number of lines',
    path: ['count'],
  })
  .refine(
    ({ enrollmentIds, lines }) =>
      enrollmentIds.length === lines.length &&
      lines.every(({ enrollmentId }, index) => enrollmentIds[index] === enrollmentId),
    { message: "enrollmentIds are the lines' ids, in their order", path: ['enrollmentIds'] },
  );

/**
 * 005:T041 (V2): who is flagged: the name (null once the account is deleted), the role (null for an
 * account without its role row) and the gender declared now.
 */
export const genderFlagPerson = z.object({
  displayName: z.string().nullable(),
  role: z.enum(['student', 'teacher']).nullable(),
  declaredGender: gender,
});

export const adminGenderFlagsGetOutput = adminGenderFlagsListItem.extend({
  /** 005:T041: always sent; optional so an answer of before reads as it did (R-API-9). */
  flagged: genderFlagPerson.optional(),
  /** The raiser's words, free text. */
  reason: z.string(),
  resolution: genderFlagResolution.nullable(),
  correctionWouldEnd: genderCorrectionPreview,
});

export const adminGenderFlagsRaiseInput = z.strictObject({
  targetUserId: z.uuid(),
  reason: adminReason,
  /** The report the flag is raised from; its reported user is `targetUserId`. */
  reportId: z.uuid().optional(),
  idempotencyKey,
});

export const adminGenderFlagsRaiseOutput = z.object({ flagId: z.uuid() });

export const adminGenderFlagsDismissInput = z.strictObject({
  flagId: z.uuid(),
  reason: adminReason,
  idempotencyKey,
});

export type GenderFlagStatus = z.infer<typeof genderFlagStatus>;
export type GenderFlagOutcome = z.infer<typeof genderFlagOutcome>;
export type GenderFlagDecisionRefusal = z.infer<typeof genderFlagDecisionRefusal>;
export type AdminGenderFlagsListInput = z.infer<typeof adminGenderFlagsListInput>;
export type AdminGenderFlagsListItem = z.infer<typeof adminGenderFlagsListItem>;
export type AdminGenderFlagsListOutput = z.infer<typeof adminGenderFlagsListOutput>;
export type AdminGenderFlagsGetInput = z.infer<typeof adminGenderFlagsGetInput>;
export type AdminGenderFlagsGetOutput = z.infer<typeof adminGenderFlagsGetOutput>;
export type GenderCorrectionLine = z.infer<typeof genderCorrectionLine>;
export type AdminGenderFlagsRaiseInput = z.infer<typeof adminGenderFlagsRaiseInput>;
export type AdminGenderFlagsRaiseOutput = z.infer<typeof adminGenderFlagsRaiseOutput>;
export type AdminGenderFlagsDismissInput = z.infer<typeof adminGenderFlagsDismissInput>;

// 005:T014 (FR-616; SRS FR-GENDER-7; research R-409; the note under T014): the correction of an
// honest error. It takes the flag, a reason and a key, never a gender: the person's declared gender
// becomes the other one, the server's reading of the flag (no administrator types a gender, the
// R-GENDER-6 CI test). It answers how many confirmed enrollments it ended (never restorable,
// DEC-69). ⚠️ Irreversible ends.
/**
 * 005:T041 (V2): the gender the administrator saw on the flag. Compared with the stored one under the
 * person's lock and refused `gender_changed` when it differs; it sets nothing, the new gender is
 * still the other of the stored one.
 */
const seenDeclared = gender.optional();

export const adminGenderFlagsCorrectInput = z.strictObject({
  flagId: z.uuid(),
  reason: adminReason,
  seenDeclared,
  idempotencyKey,
});

export const adminGenderFlagsCorrectOutput = z.object({
  endedEnrollments: z.int().nonnegative(),
});

export type AdminGenderFlagsCorrectInput = z.infer<typeof adminGenderFlagsCorrectInput>;
export type AdminGenderFlagsCorrectOutput = z.infer<typeof adminGenderFlagsCorrectOutput>;

// 005:T015 (FR-617; SRS FR-GENDER-6; research R-409; the note under T015, Q-G5 (b)): the fraud ban.
// It takes the flag, a reason, a key and, for an applicant, the note the applicant sees
// (`applications.ban`'s `note`, `admin/applications.ts`): required when the person is an
// applicant, refused CONFLICT `applicant_note_required` otherwise, writing nothing. Never a gender:
// the declared gender becomes the other one, the server's reading of the flag. It answers nothing.
// ⚠️ A ban, liftable with every pairing checked against the corrected genders (DEC-69).
export const adminGenderFlagsFraudBanInput = z.strictObject({
  flagId: z.uuid(),
  reason: adminReason,
  applicantNote: adminReason.optional(),
  /** 005:T041: as the correction's. */
  seenDeclared,
  idempotencyKey,
});

export type AdminGenderFlagsFraudBanInput = z.infer<typeof adminGenderFlagsFraudBanInput>;
