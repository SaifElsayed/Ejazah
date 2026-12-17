// T056: the `teacher.application` namespace of the user surface (app-surface.md "`teacher.application`
// — applying"; FR-150, FR-152, FR-155).
//
// The application collects the subjects from the admin's list, a qualification sentence, one
// identity document and one ijazah PDF per chosen subject, each a document the applicant uploaded
// first (`POST /uploads/documents`) and names here by its id. No field of any schema here names a
// payout, bank, wallet or account (FR-VERIFY-11, FR-PAYG-12): payout is set up after approval, by
// its own namespace. `submit` is keyed (`idempotent-procedures.ts`), so it carries the kernel's
// idempotency key; `reapply` is the same application from `rejected`, which a retry cannot repeat
// (the state has moved), so it is not keyed.
import { z } from 'zod';

import { identityDocumentType } from './account.js';
import { idempotencyKey } from './idempotency-key.js';
import { packageTrack } from './packages.js';
import { typedText } from './text.js';

/** How many subjects one application may choose (app-surface.md: 1 to 10). */
export const APPLICATION_SUBJECTS_MAX = 10;

/** The longest qualification sentence the form takes, in characters. */
export const QUALIFICATION_MAX_LENGTH = 500;

/** The kernel's idempotency key (FR-106); kept exported from here, where it was first published. */
export { idempotencyKey };

/** Deprecated (002:T209, SRS DEC-131): the launch has two tracks and no subjects; unread. */
const subjectIds = z.array(z.uuid()).min(1).max(APPLICATION_SUBJECTS_MAX);

/**
 * 002:T209 (FR-150 as amended): «ما المسارات التي تدرّسها؟», one or both tracks, each once; the
 * service requires it.
 */
export const applicationTracks = z.array(packageTrack).min(1).max(2);

const application = {
  subjectIds: subjectIds.optional(),
  tracks: applicationTracks.optional(),
  qualificationSummary: typedText({ min: 1, max: QUALIFICATION_MAX_LENGTH }),
  /**
   * 002:T209 (the owner's «Approve all six», 2, 2026-12-14): the type is optional, the application
   * asks no type (one upload, «وثيقة هويتك»); an older build's type is still read.
   */
  identityDocument: z.object({ type: identityDocumentType.optional(), documentId: z.uuid() }),
  /**
   * 002:T209: the ijazahs, each a riwaya from the seeded list (`riwayaId`) and one PDF, up to
   * `teacher_ijazahs_max`; at least one with مسار الإجازة, none with مسار الحفظ alone. `subjectId`
   * is deprecated and unread.
   */
  credentials: z
    .array(
      z.object({
        subjectId: z.uuid().optional(),
        riwayaId: z.uuid().optional(),
        documentId: z.uuid(),
      }),
    )
    .max(APPLICATION_SUBJECTS_MAX)
    .optional(),
};

export const applicationSubmitInput = z.object({ ...application, idempotencyKey });

export const applicationReapplyInput = z.object(application);

/** What `needs_document` asked for, replaced: the identity document, ijazah PDFs, or both. */
export const applicationResubmitInput = z
  .object({
    identityDocumentId: z.uuid().optional(),
    credentials: z
      .array(z.object({ credentialId: z.uuid(), documentId: z.uuid() }))
      .min(1)
      .max(APPLICATION_SUBJECTS_MAX)
      .optional(),
  })
  .refine((input) => input.identityDocumentId !== undefined || input.credentials !== undefined, {
    message: 'Name the identity document or a credential to replace.',
  });

export const applicationStatus = z.enum([
  'not_started',
  'in_review',
  'needs_document',
  'rejected',
  'approved',
]);

/**
 * `teacher.application.get`: the status screen in every drawn state. The reviewer's note and the
 * moment of the decision that wrote it are answered while the screen shows them (`needs_document`,
 * `rejected`); `decidedAt` also dates an approval.
 */
export const applicationGetOutput = z.object({
  status: applicationStatus,
  submittedAt: z.iso.datetime().optional(),
  subjectCount: z.int().min(1).max(APPLICATION_SUBJECTS_MAX).optional(),
  note: z.string().optional(),
  callRecorded: z.boolean(),
  decidedAt: z.iso.datetime().optional(),
  approvedShown: z.boolean(),
});

export type ApplicationSubmitInput = z.infer<typeof applicationSubmitInput>;
export type ApplicationReapplyInput = z.infer<typeof applicationReapplyInput>;
export type ApplicationResubmitInput = z.infer<typeof applicationResubmitInput>;
export type ApplicationStatus = z.infer<typeof applicationStatus>;
export type ApplicationGetOutput = z.infer<typeof applicationGetOutput>;
