// T067: the administrator surface's `audit` and `home` namespaces (admin-surface.md "`audit` and
// `home`"; FR-176, FR-180, FR-181). An entry carries the label stored at write time and, beside it,
// the target's name resolved at read time; neither list shows an action ending in `.read` (owner's
// decision 2026-10-21, T065).
import { z } from 'zod';

import { calendarDate, timeZone } from '../onboarding.js';
// 003:T109: the payment mode, as `platform.publicConfig` answers it.
import { paymentMode } from '../platform.js';
import { adminPage, adminSearch } from './admins.js';
import { homeExchangeRates } from './pricing.js';
import { programmesQueueFilter } from './programme.js';
import { settingUnit } from './settings.js';

/**
 * R1a (002:T174, SRS DEC-97, R-API-12, NFR-SEC-6, FR-ADMIN-17 as amended; the owner's Q-1 (a) of
 * 2026-11-22): the audit `reason` of a decision whose note or reason is held in the application's
 * or the credential's history. The entry records that a note was given, never its text; the panel
 * shows it in words, linked to its target.
 */
export const AUDIT_REASON_NOTE_GIVEN = 'note_given';

/** What an audit entry may point at in this phase (ADR 0021 D2). */
export const auditTargetType = z.enum([
  'user',
  'teacher_application',
  'credential',
  'document',
  'verification_request',
  'admin',
  'setting',
  /** A gateway order the payments monitor opened (T052). */
  'payment',
  /**
   * Phase 3 (T002 of specs/004-sessions, G3): an enrollment, a `disputes` row of any kind, a
   * session, and a video outage window.
   */
  'enrollment',
  'dispute',
  'session',
  'provider_outage',
  /** 005:T007 of B46 (Q-C3 (a)): an ijazah request by its id, an ijazah by its certificate number. */
  'ijazah_request',
  'ijazah',
  /** 005:T011 (B47; FR-612): a report by its id (`report.viewed`, `report.resolved`). */
  'user_report',
]);

/**
 * The log's filters. The date bounds are calendar days, both included, in the zone the panel names
 * (the browser's): a client sends a local date with its zone, never an instant (R-TIME-6), so the
 * zone is required with either bound.
 */
export const auditListInput = z
  .strictObject({
    /** Matched in the stored label and the reason, as the page's field says («رقم الهدف أو السبب»). */
    search: adminSearch.optional(),
    targetType: auditTargetType.optional(),
    targetId: z.string().min(1).max(200).optional(),
    from: calendarDate.optional(),
    to: calendarDate.optional(),
    timeZone: timeZone.optional(),
    page: adminPage,
  })
  .refine(
    (input) => (input.from === undefined && input.to === undefined) || input.timeZone !== undefined,
    { path: ['timeZone'], message: 'A date bound names its zone.' },
  );

export const auditRow = z.object({
  entryId: z.uuid(),
  occurredAt: z.iso.datetime(),
  adminName: z.string(),
  action: z.string(),
  targetLabel: z.string(),
  /** The target's current name; the role word for a deleted person; absent for a type with none. */
  targetName: z.string().optional(),
  targetType: auditTargetType,
  targetId: z.string(),
  reason: z.string().optional(),
});

export const auditListOutput = z.object({
  rows: z.array(auditRow),
  total: z.int().min(0),
  /** `admin_list_page_size`, so the panel's pager counts the pages (B14d, owner's decision). */
  pageSize: z.int().min(1),
});

export const auditGetInput = z.strictObject({ entryId: z.uuid() });

export const auditGetOutput = auditRow.extend({
  before: z.json().optional(),
  after: z.json().optional(),
  /** 002:T219: the Arabic name of each subject an approval's `subjectIds` holds, by its id. */
  subjectNames: z.record(z.string(), z.string()).optional(),
  /** 002:T219: the unit of a changed setting; absent for a key the registry no longer holds. */
  settingUnit: settingUnit.optional(),
});

/** 004:T102: one queue that waits for an administrator, and its oldest item's age; none when empty. */
const homeQueue = z.object({
  open: z.int().min(0),
  oldestAgeHours: z.int().min(0).optional(),
});

export const homeSummaryOutput = z.object({
  queues: z.object({
    applications: z.object({
      open: z.int().min(0),
      oldestAgeHours: z.int().min(0).optional(),
      waitingOnApplicant: z.int().min(0),
    }),
    credentials: z.object({
      open: z.int().min(0),
      /** The oldest waiting credential's age, as the applications card says its own (B14d). */
      oldestAgeHours: z.int().min(0).optional(),
      addedSubjects: z.int().min(0),
    }),
  }),
  /** The latest `admin_home_latest_actions` entries, newest first. */
  latestActions: z.array(auditRow),
  /** 006:T055 (SRS DEC-149): the exchange rates that wait for a decision or have gone stale. */
  exchangeRates: homeExchangeRates.optional(),
  /** 006:T065 (FR-813): the paid orders whose pounds an administrator has to record. */
  paymentsAwaitingEgp: z.int().min(0).optional(),
  /**
   * 004:T102 (decision 14): the other queues that wait. `cases` are the open cases and complaints;
   * `programmes` the open items, a paused programme waiting for its student; `ijazahRequests` those
   * waiting for a decision; `payouts` the releases written and not marked.
   */
  waiting: z
    .object({
      cases: homeQueue,
      disputes: homeQueue,
      reviews: homeQueue,
      reports: homeQueue,
      genderFlags: homeQueue,
      ijazahRequests: homeQueue,
      programmes: homeQueue.extend({
        /** The kind of the oldest open item, the tab the panel opens. */
        oldestKind: programmesQueueFilter.optional(),
      }),
      payouts: homeQueue,
    })
    .optional(),
  /**
   * 002:T284 (SRS DEC-188): whether an account is held to one device at a time; while it is not, the
   * home says so above everything, since the switch is off only until Google Play's review is over.
   */
  oneDevice: z.boolean().optional(),
  /** 003:T109 (SRS DEC-87): the server's payment mode; the console shows «نسخة تجريبية» in `test`. */
  paymentMode,
});
/** 004:T102: what `home.summary` answers. */
export type HomeSummaryOutput = z.infer<typeof homeSummaryOutput>;
