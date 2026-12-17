// T069: the administrator surface's `credentials` namespace (admin-surface.md "`credentials` — the
// credential review"; FR-163, FR-164). One ijazah PDF per subject, reviewed beside the transcription
// form: the holder's name as on the PDF, the riwaya, the tariq where there is one, and the chain
// origin first as generations of one or more names, with no limit on the generations (ADR 0017 D1,
// ADR 0019 D1). The chain is the administrator's alone; a correction needs a reason (FR-ISNAD-4).
// T174 (SRS DEC-97): the name and the chain before and after, and every note and reason, are held in
// the credential's history, which `credentials.get` answers; the audit entry holds neither. The
// list's search is the teacher's name as typed (screens.md `AdminCredentials`: «اسم المعلم»).
import { z } from 'zod';

import { subjectSummary } from '../catalog.js';
import { riwayaSummary } from '../packages.js';
import { chainGeneration, credentialStatus, riwayaListItem } from '../teacher-credentials.js';
import { adminPage, adminReason, adminSearch } from './admins.js';
import { typedLine } from '../text.js';

/** A transcribed field, Arabic as typed. */
const transcribed = typedLine({ min: 1, max: 200 });

/** The most names one generation holds (T154); the generations have no maximum (FR-ISNAD-3). */
const GENERATION_NAMES_MAX = 20;

/** One generation as the form sends it: its names, in the chain's order (origin first). */
export const chainGenerationInput = z.strictObject({
  names: z.array(transcribed).min(1).max(GENERATION_NAMES_MAX),
});

/** The chain as the form sends it, origin first; the holder is not a generation of it. */
export const chainInput = z.array(chainGenerationInput).min(1);

/** Whether the credential came with the application or was added after approval (FR-PROFILE-11). */
export const credentialOrigin = z.enum(['application', 'added']);

export const adminCredentialsTab = credentialStatus;

const teacherRef = z.object({ userId: z.uuid(), displayName: z.string() });

export const adminCredentialsListInput = z.strictObject({
  tab: adminCredentialsTab,
  search: adminSearch.optional(),
  page: adminPage,
});

export const adminCredentialsListRow = z.object({
  credentialId: z.uuid(),
  teacher: teacherRef,
  subject: subjectSummary,
  origin: credentialOrigin,
  submittedAt: z.iso.datetime(),
  status: credentialStatus,
  /** When it was decided: the decided tabs' «وُثّقت» column (B14c, owner's decision). */
  reviewedAt: z.iso.datetime().optional(),
  /** 002:T209: the riwaya of the list; absent on an old row the administration has not set. */
  listedRiwaya: riwayaSummary.optional(),
});

export const adminCredentialsListOutput = z.object({
  rows: z.array(adminCredentialsListRow),
  total: z.int().min(0),
  /** `admin_list_page_size`, so the panel's pager counts the pages (B14c, owner's decision). */
  pageSize: z.int().min(1),
});

export const adminCredentialsGetInput = z.strictObject({ credentialId: z.uuid() });

/**
 * A credential's transcription: the approval's after, a correction's before and after (FR-164), as
 * the credential's history holds them (T174). A chain's generations carry their positions, origin
 * first.
 */
export const adminCredentialTranscription = z.object({
  holderName: z.string(),
  riwaya: z.string(),
  tariq: z.string().nullable(),
  chain: z.array(chainGeneration),
});

/** What the credential's history records (T174, ERD `teacher_credential_history`). */
export const adminCredentialHistoryAction = z.enum([
  'approve',
  'reject',
  'request_document',
  'correct',
]);

/**
 * One row of the credential's history, oldest first (T174; admin-surface.md:70): a decision's note,
 * or a correction's `reason`; the name and the chain `before` a correction and `after` an approval
 * and a correction; who decided and when.
 */
export const adminCredentialHistoryItem = z.object({
  action: adminCredentialHistoryAction,
  note: z.string().optional(),
  reason: z.string().optional(),
  before: adminCredentialTranscription.optional(),
  after: adminCredentialTranscription.optional(),
  adminName: z.string(),
  at: z.iso.datetime(),
});

export const adminCredentialsGetOutput = adminCredentialsListRow.extend({
  documentId: z.uuid(),
  holderName: z.string().optional(),
  riwaya: z.string().optional(),
  tariq: z.string().optional(),
  chain: z.array(chainGeneration).optional(),
  reviewReason: z.string().optional(),
  reviewedByName: z.string().optional(),
  /** T174: every decision and correction, oldest first (PR #154's review, round 4, N9). */
  history: z.array(adminCredentialHistoryItem),
});

export const adminCredentialsApproveInput = z.strictObject({
  credentialId: z.uuid(),
  holderName: transcribed,
  riwaya: transcribed,
  tariq: transcribed.optional(),
  chain: chainInput,
  /** 002:T209: the riwaya of the list, set or corrected at the approval; the uploaded one otherwise. */
  riwayaId: z.uuid().optional(),
  /** The reviewer's own note; it reaches neither the teacher nor the audit log: the history holds it (T174). */
  note: adminReason.optional(),
});

export const adminCredentialsRejectInput = z.strictObject({
  credentialId: z.uuid(),
  reason: adminReason,
});

export const adminCredentialsRequestDocumentInput = z.strictObject({
  credentialId: z.uuid(),
  reason: adminReason,
});

export const adminCredentialsCorrectInput = z
  .strictObject({
    credentialId: z.uuid(),
    holderName: transcribed.optional(),
    riwaya: transcribed.optional(),
    tariq: transcribed.optional(),
    chain: chainInput.optional(),
    /** 002:T209: the riwaya of the list; its name becomes the transcription's riwaya unless one is typed. */
    riwayaId: z.uuid().optional(),
    reason: adminReason,
  })
  .refine(
    ({ holderName, riwaya, tariq, chain, riwayaId }) =>
      [holderName, riwaya, tariq, chain, riwayaId].some((field) => field !== undefined),
    { message: 'A correction changes at least one field.', path: ['chain'] },
  );

/** A correction's transcription before and after, as the service answers it (FR-164). */
export const adminCredentialCorrection = z.object({
  before: adminCredentialTranscription,
  after: adminCredentialTranscription,
});

/**
 * 002:T209 (Q-A2-1): `credentials.riwayat`, the seeded list (20 rows, in its order) the panel's
 * riwaya choice reads at the approval and at the correction.
 */
export const adminCredentialsRiwayatOutput = z.object({
  riwayat: z.array(riwayaListItem),
});
