// T067: the administrator surface's `admins` namespace (admin-surface.md "`admins` — the admins
// page"; FR-173, FR-174). A destructive action's reason is mandatory (screens.md §24, "Dialog
// variants"), and every list is a page of `admin_list_page_size` rows.
import { z } from 'zod';

import { displayName } from '../onboarding.js';
import { emailAddress } from '../platform.js';
import { totpCode } from './auth.js';
import { typedLine, typedText } from '../text.js';

/** Why an administrator acted, typed in the dialog; it reaches the audit log as written. */
export const adminReason = typedText({ min: 1, max: 1000 });

/** 002:T218: a reason as an answer carries it, whatever was stored. */
export const storedReason = z.string().trim().min(1).max(1000);

/** A list's search, matched as typed text, never a pattern (`%` and `_` are plain characters). */
export const adminSearch = typedLine({ min: 1, max: 100 });

/** A list's page, the first being 1. */
export const adminPage = z.int().min(1);

export const adminsTab = z.enum(['active', 'disabled']);

export const adminsListInput = z.strictObject({
  tab: adminsTab,
  search: adminSearch.optional(),
  page: adminPage,
});

export const adminsListRow = z.object({
  adminId: z.uuid(),
  displayName: z.string(),
  email: z.string(),
  /** The row is the reading administrator's own, which the page does not offer to disable. */
  self: z.boolean(),
  mfaEnrolled: z.boolean(),
  lastSignInAt: z.iso.datetime().optional(),
  invitedAt: z.iso.datetime().optional(),
  invitedByName: z.string().optional(),
  recoveryCodesLeft: z.int().min(0),
  disabledAt: z.iso.datetime().optional(),
});

export const adminsListOutput = z.object({
  rows: z.array(adminsListRow),
  total: z.int().min(0),
  /** `admin_list_page_size`, so the panel's pager counts the pages (B14d, owner's decision). */
  pageSize: z.int().min(1),
});

/**
 * A current code of the caller's own second factor (T149). Optional, since a published input gains no
 * required field (R-API-9): the server refuses the action without it, as it refuses a wrong one.
 * 002:T230: `users.delete` asks it too.
 */
export const freshCode = totpCode.optional();

export const adminsAddInput = z.strictObject({ displayName, email: emailAddress, code: freshCode });

export const adminsAddOutput = z.object({ adminId: z.uuid() });

export const adminsDisableInput = z.strictObject({
  adminId: z.uuid(),
  reason: adminReason,
  code: freshCode,
});

/**
 * `admins.reinvite` (003:T148, SRS DEC-159): a new invitation for a lost password or an expired one. A new
 * procedure, so the fresh code is required.
 */
export const adminsReinviteInput = z.strictObject({
  adminId: z.uuid(),
  reason: adminReason,
  code: totpCode,
});

/**
 * 003:T148: `admins.disable` and `admins.reinvite` refused because the caller can no longer sign in: a
 * CONFLICT detail on the path `adminId`, nothing written.
 */
export const adminActorRefusal = z.enum(['caller_not_active']);

export const adminsResetMfaInput = z.strictObject({
  adminId: z.uuid(),
  reason: adminReason,
  code: freshCode,
});
