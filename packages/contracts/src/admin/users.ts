// T058 of specs/004-sessions (FR-481, FR-459, FR-451, FR-426; SRS FR-ADMIN-4; research R-318;
// contracts/admin-surface.md, "`users`"): the user directory, two reads in Phase 1's `users`
// namespace beside `users.requireIdentity`, served by the verification module over identity's and
// sessions' entries.
//
// `users.list`: every user, deleted ones included, newest first by the time-ordered id, in pages of
// `admin_list_page_size`; `name` is the start of a display name, folded (R-203), or of an e-mail
// address (the owner's choice of 2026-12-23; the field keeps its name, R-API-9). A deleted user has
// neither (FR-426: the panel shows its stand-in).
//
// `users.get`: FR-ADMIN-4's fields exactly. The person is `targetUserId`, not the contract's first
// `userId`: a `userId` key is refused in any input (R-GENDER-4, `no-authority-in-input`), as
// `users.requireIdentity`'s `targetUserId` is named (admin-surface.md:124). The date of birth never
// crosses: it is read only to derive `isMinor` (R-DB-4), the minor's data being sensitive (PDPL).
// `verificationStatus` is the teacher profile's, null for an account with none; `role` is null only
// for an account without its role row, which no account created through onboarding lacks (ERD §15
// rule 24). `repeatedAbsences` is a teacher's only: the enrollments FR-451 marks, with the count.
import { z } from 'zod';

import { accountStatus, certificateName, teacherVerificationStatus } from '../account.js';
import { authProvider } from '../auth.js';
import { enrollmentStatus } from '../checkout.js';
import { idempotencyKey } from '../idempotency-key.js';
import { gender, role } from '../onboarding.js';
import { packageTrack, riwayaSummary } from '../packages.js';
import { termsVersion } from '../platform.js';
import { remedyFallbackReason } from '../sessions.js';
import { credentialStatus } from '../teacher-credentials.js';
import { yearsTeaching } from '../teacher-profile.js';
import { adminReason, adminSearch, freshCode } from './admins.js';
import { documentsLinkOutput } from './documents.js';
import { monitorParty } from './sessions.js';

/** A page of the list starts after this user; users are listed newest first by their time-ordered id. */
export const usersListCursor = z.uuid();

export const usersListInput = z.strictObject({
  /** The start of the user's display name, folded (R-203), or of the user's e-mail address. */
  name: adminSearch.optional(),
  cursor: usersListCursor.optional(),
});

/** One user of the list. */
export const usersListItem = z.object({
  userId: z.uuid(),
  /** The display name; null for a deleted user (FR-426). */
  displayName: z.string().nullable(),
  deleted: z.boolean(),
  role: role.nullable(),
  accountStatus,
});

export const usersListOutput = z.object({
  items: z.array(usersListItem),
  /** Present while more users follow the page. */
  nextCursor: usersListCursor.optional(),
});

export const usersGetInput = z.strictObject({ targetUserId: z.uuid() });

/**
 * The profile details FR-ADMIN-4 names, as admin-surface.md reads them: no document and no date of
 * birth, and of the photo only whether there is one (`hasPhoto`; `users.photoLink` opens it).
 */
export const userProfile = z.object({
  /** Null for a deleted user (FR-426). */
  displayName: z.string().nullable(),
  email: z.string().nullable(),
  /** The account's sign-up instant (`users.created_at`). */
  joinedAt: z.iso.datetime(),
  deleted: z.boolean(),
  /**
   * A teacher's bio, qualification summary and, once stated (002:T248), years of teaching, for an
   * account with a teacher profile.
   */
  teacher: z
    .object({
      bio: z.string(),
      qualification: z.string(),
      yearsTeaching: yearsTeaching.optional(),
    })
    .optional(),
  /** L3-2: whether the account has a profile photo; never its key or a link. False once deleted. */
  hasPhoto: z.boolean().optional(),
});

/** An enrollment of the teacher's that FR-451 marks, with its student, its status and its count. */
export const userRepeatedAbsence = z.object({
  enrollmentId: z.uuid(),
  student: monitorParty,
  status: enrollmentStatus,
  teacherNoShows: z.int().nonnegative(),
});

/**
 * T077 of specs/004-sessions (FR-509; SRS FR-ADMIN-21, DEC-67): a document a deleted teacher once
 * approved keeps, by its metadata only: never its key or a link (PDPL minimisation); the link is
 * `teachers.keptData.documentLink`, one per press with a reason.
 */
export const userKeptDocument = z.object({
  id: z.uuid(),
  kind: z.enum(['national_id', 'passport', 'credential']),
  uploadedAt: z.iso.datetime(),
});

/**
 * T077: what a deleted teacher's profile keeps: the kept documents, whether the payout reference is
 * kept (never its value), the erasure date an administrator set (null for none) and the erasure
 * (null until it ran). A teacher never approved keeps nothing: no document, no payout.
 *
 * 005:T031 (FR-631; R-411; Q-D2 (a)): the kept signature image, by its upload instant only, never its
 * key or a link (`teachers.keptData.signatureLink` opens it); null when none is kept or once erased.
 */
export const userKeptData = z.object({
  documents: z.array(userKeptDocument),
  payoutKept: z.boolean(),
  eraseAt: z.iso.datetime().nullable(),
  erasedAt: z.iso.datetime().nullable(),
  signature: z.object({ uploadedAt: z.iso.datetime() }).nullable(),
});

/**
 * 003:T134 (SRS DEC-111, Q-9 (a); the owner's Q-p-3 (a) of 2026-11-29): a teacher's make-up-only
 * times on his record: how many he keeps, `makeup_times_minimum`, and the remedies of his sessions
 * that fell back from them to the proposal, offered since `since` (now − `makeup_fallback_lookback_days`),
 * newest first, at most a list page. Nothing of a student's other bookings.
 */
export const userMakeupTimes = z.object({
  kept: z.int().nonnegative(),
  minimum: z.int().positive(),
  fallbacks: z.object({
    since: z.iso.datetime(),
    /** Round 2 (the coordinator's fix, 2026-11-29): every fallback since `since`, never capped. */
    total: z.int().nonnegative(),
    items: z.array(
      z.object({
        remedyId: z.uuid(),
        sessionId: z.uuid(),
        enrollmentId: z.uuid(),
        reason: remedyFallbackReason,
        offeredAt: z.iso.datetime(),
      }),
    ),
  }),
});

/**
 * R1 T205 (SRS DEC-135, DEC-143; the owner's «موافق» on T205 Q2 (a)): one acceptance of the Terms
 * on the person's record: the version accepted and the instant (`terms_acceptances`).
 */
export const userTermsAcceptance = z.object({
  version: termsVersion,
  acceptedAt: z.iso.datetime(),
});

/**
 * R1 T206 (SRS DEC-136; FR-AUTH-14 as amended): a deletion its owner confirmed, pending on the
 * person's record: the instant asked and the instant the daily sweep may erase the account from,
 * `account_deletion_grace_days` later.
 */
export const userPendingDeletion = z.object({
  requestedAt: z.iso.datetime(),
  erasesAt: z.iso.datetime(),
});

/**
 * R1 T207 (SRS DEC-138; ADR 0012 D3 as amended; the owner's Q4 of 2026-12-13): a linked sign-in on
 * the person's record (`auth_identities`): its id, its provider and the instant it was linked.
 */
export const userSignInIdentity = z.object({
  identityId: z.uuid(),
  provider: authProvider,
  linkedAt: z.iso.datetime(),
});

/**
 * R3 integration, the owner's «Approve all six» item 4 (002:T209, 003:T135; FR-ADMIN-19 as amended):
 * one of a teacher's ijazahs on his record: its credential, its riwaya of the seeded list (absent on
 * an old row the administration has not set) and its status.
 */
export const userIjazah = z.object({
  credentialId: z.uuid(),
  riwaya: riwayaSummary.optional(),
  status: credentialStatus,
});

export const usersGetOutput = z.object({
  userId: z.uuid(),
  profile: userProfile,
  role: role.nullable(),
  /** The gender the person declared (FR-AUTH-3). */
  gender,
  /** Derived from the date of birth when read, never stored (R-DB-4). */
  isMinor: z.boolean(),
  /** The teacher profile's `verification_status`; null for an account with no teacher profile. */
  verificationStatus: teacherVerificationStatus.nullable(),
  accountStatus,
  /** FR-459: the cancellation requests the user made, `recent` within `cancellation_requests_recent_days`. */
  cancellationRequests: z.object({
    total: z.int().nonnegative(),
    recent: z.int().nonnegative(),
  }),
  /**
   * 004:T100: the person's confirmed enrollments now, as student or teacher, which a ban, a
   * revocation or a student's deletion ends; always sent, optional so an answer of before reads as
   * it did. Additive (R-API-9).
   */
  runningEnrollments: z.int().nonnegative().optional(),
  /**
   * 005:T042 (V8): a student's name on the ijazah (`users.certificate_name`), null while none is
   * held; absent for anyone else. Additive (R-API-9).
   */
  certificateName: z.string().nullable().optional(),
  /** A teacher's only (FR-451, SRS FR-ADMIN-4 as amended on 2026-11-05). */
  repeatedAbsences: z.array(userRepeatedAbsence).optional(),
  /**
   * T072 of specs/004-sessions (FR-502, FR-503; SRS DEC-69; the note under T072, Q9 (a)): the latest
   * hold end among the enrollments the account's ban or revocation closed whose slot is still held
   * (their case open, not released), each the closing case's opening plus `ban_restore_window_days`
   * through the one closing rule; it may already have passed. Null for none.
   */
  enrollmentsSlotHeldUntil: z.iso.datetime().nullable(),
  /**
   * B42b, T075 of specs/004-sessions (the note under T075, Q-O2 (a)): `ban_restore_window_days`,
   * the days a ban's or a revocation's closing holds its slot (DEC-66, DEC-69), for the panel's
   * `{days}` in the student's ban and the lifts. Additive (R-API-9).
   */
  banRestoreWindowDays: z.int().positive(),
  /**
   * T077 of specs/004-sessions (FR-509; SRS FR-ADMIN-21; the note under T077, N3): a deleted
   * teacher's kept data (`userKeptData`); absent for anyone else. Additive (R-API-9).
   */
  keptData: userKeptData.optional(),
  /**
   * T077 (SRS FR-ADMIN-21, Q-E (a)): for a live teacher, whether a deleted teacher's kept profile
   * holds the payout account this teacher registered; absent for anyone else. Additive (R-API-9).
   */
  payoutKeptOnDeletedTeacher: z.boolean().optional(),
  /** 003:T134 (Q-p-3 (a)): a teacher's make-up times; absent for anyone else. Additive (R-API-9). */
  makeupTimes: userMakeupTimes.optional(),
  /**
   * R1 T205 (the owner's «موافق» on T205 Q2 (a)): each Terms acceptance, newest first; always sent
   * by the server, optional so a panel fixture of before reads as it did. Additive (R-API-9).
   */
  termsAcceptances: z.array(userTermsAcceptance).optional(),
  /**
   * R1 T206 (SRS DEC-136): the pending deletion, null when none is pending (a deleted account's
   * included); always sent by the server, optional so a panel fixture of before reads as it did.
   * Additive (R-API-9).
   */
  pendingDeletion: userPendingDeletion.nullable().optional(),
  /**
   * R1 T207 (the owner's Q4 of 2026-12-13): each linked sign-in, oldest first; always sent by the
   * server, optional so a panel fixture of before reads as it did. Additive (R-API-9).
   */
  signInIdentities: z.array(userSignInIdentity).optional(),
  /**
   * R1 T205 as amended (the reviewer's refinements (2) of 2026-12-13): the Terms notice last mailed,
   * its version and its instant; null when none was. Always sent by the server, optional so a panel
   * fixture of before reads as it did. Additive (R-API-9).
   */
  termsNotice: z
    .object({ version: z.string().min(1), mailedAt: z.iso.datetime() })
    .nullable()
    .optional(),
  /**
   * R3 integration, the owner's «Approve all six» item 4 (002:T209 Q-A2 (a), 003:T135): a teacher's
   * tracks as Explore shows them (مسار الحفظ when chosen, مسار الإجازة while an ijazah is approved),
   * in the contract's order; absent for anyone else. Additive (R-API-9).
   */
  tracks: z.array(packageTrack).optional(),
  /** R3, item 4: each of a teacher's ijazahs, oldest first; absent for anyone else. Additive (R-API-9). */
  ijazahs: z.array(userIjazah).optional(),
});

// T081 of specs/004-sessions (FR-512; SRS FR-ADMIN-22; contracts/admin-surface.md, `users.delete`):
// an administrator deletes an account only at its owner's request through support ⚠️ irreversible.
// The reason records that request (the procedure cannot verify it); the call is keyed under the
// administrator's idempotency key and answers nothing. `NOT_FOUND` for an unknown or already deleted
// account. It is the person's own deletion without the re-authentication and without T080's refusal
// for an ongoing enrollment, so the enrollments end as FR-AUTH-14 says for this case.
// 002:T230 (FR-ADMIN-22 as amended 2026-12-18): for a current code of the caller's own second factor,
// as `admins.disable` asks it; optional in the contract (R-API-9), its absence refused as a wrong one.
export const usersDeleteInput = z.strictObject({
  targetUserId: z.uuid(),
  reason: adminReason,
  idempotencyKey,
  code: freshCode,
});

// R1 T206 (SRS DEC-136; the administrator can cancel a pending deletion, audited): the person, the
// reason the audit records and the administrator's key (`users.cancelDeletion`, keyed by identity's
// deletion on the kind's transaction). `CONFLICT` `deletion`/`not_pending` when none is pending.
export const usersCancelDeletionInput = z.strictObject({
  targetUserId: z.uuid(),
  reason: adminReason,
  idempotencyKey,
});

// R1 T207 (SRS DEC-138; the owner's Q4 of 2026-12-13): an administrator removes a linked sign-in
// (`users.removeSignInIdentity`, keyed by identity on the kind's transaction): the person, the
// identity, the reason the audit records and the administrator's key. `CONFLICT`
// `identityId`/`only_sign_in_method` when it is the account's only way to sign in; `NOT_FOUND` for an
// unknown or deleted account or an identity not its own. Every session of the account is revoked.
export const usersRemoveSignInIdentityInput = z.strictObject({
  targetUserId: z.uuid(),
  identityId: z.uuid(),
  reason: adminReason,
  idempotencyKey,
});

// 002:T285 (SRS DEC-190; FR-ADMIN-23): an administrator signs a person out of every device
// (`users.signOutEverywhere`, keyed by identity on the kind's transaction): the person, the reason the
// audit records and the administrator's key. Whether one device at a time is on or off. `NOT_FOUND`
// for an unknown or deleted account; an account signed in nowhere is answered as one that was.
export const usersSignOutEverywhereInput = z.strictObject({
  targetUserId: z.uuid(),
  reason: adminReason,
  idempotencyKey,
});

// L3-2 of the third review (the owner's choice of 2026-12-23): the person's profile photo, from the
// record. `users.photoLink` answers one signed link per press, valid `document_link_ttl_seconds`, with a
// mandatory reason, as `teachers.keptData.signatureLink` does; audited `user.photo_viewed` on the person,
// under `rate_limit_kept_document_link`. `users.removePhoto` takes the photo off the account and its file
// from the storage, keyed by identity on the kind's transaction; audited `user.photo_removed`. For
// both, `CONFLICT` `photo`/`no_photo` when there is none, `NOT_FOUND` for an unknown or deleted account.
export const usersPhotoLinkInput = z.strictObject({
  targetUserId: z.uuid(),
  reason: adminReason,
});

export const usersPhotoLinkOutput = documentsLinkOutput;

export const usersRemovePhotoInput = z.strictObject({
  targetUserId: z.uuid(),
  reason: adminReason,
  idempotencyKey,
});

export type UsersPhotoLinkInput = z.infer<typeof usersPhotoLinkInput>;
export type UsersRemovePhotoInput = z.infer<typeof usersRemovePhotoInput>;
export type UsersDeleteInput = z.infer<typeof usersDeleteInput>;
export type UsersRemoveSignInIdentityInput = z.infer<typeof usersRemoveSignInIdentityInput>;
export type UsersSignOutEverywhereInput = z.infer<typeof usersSignOutEverywhereInput>;
export type UserSignInIdentity = z.infer<typeof userSignInIdentity>;
export type UsersCancelDeletionInput = z.infer<typeof usersCancelDeletionInput>;
export type UserPendingDeletion = z.infer<typeof userPendingDeletion>;
export type UsersListInput = z.infer<typeof usersListInput>;
export type UsersListItem = z.infer<typeof usersListItem>;
export type UsersListOutput = z.infer<typeof usersListOutput>;
export type UsersGetInput = z.infer<typeof usersGetInput>;
export type UsersGetOutput = z.infer<typeof usersGetOutput>;
export type UserRepeatedAbsence = z.infer<typeof userRepeatedAbsence>;
export type UserMakeupTimes = z.infer<typeof userMakeupTimes>;
export type UserKeptData = z.infer<typeof userKeptData>;
export type UserTermsAcceptance = z.infer<typeof userTermsAcceptance>;
export type UserIjazah = z.infer<typeof userIjazah>;

// T004 of specs/005-certification (FR-602; ADR 0019 D1; admin-surface.md, `users.setCertificateName`;
// the note under T004, Q4 (a)): an administrator sets or changes a student's certificate name at the
// student's request, with a mandatory reason. Keyed under the administrator's idempotency key; answers
// nothing; audited `user.certificate_name_set` with no name in the entry. The person is
// `targetUserId`, as `users.delete`'s is (a `userId` key is refused in any input, R-GENDER-4).
// `NOT_FOUND` for an unknown or deleted account, or one that is not a student's.
export const usersSetCertificateNameInput = z.strictObject({
  targetUserId: z.uuid(),
  name: certificateName,
  reason: adminReason,
  idempotencyKey,
});

export type UsersSetCertificateNameInput = z.infer<typeof usersSetCertificateNameInput>;
