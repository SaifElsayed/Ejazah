// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-754, FR-760; the conflict check's §2.4a; the
// owner's Q-r1 (a), additions 1 and 2, the amendment and «موافق عالكل» of 2026-12-01): a recitation
// package's renewal.
//
// THE RENEWAL (`openRenewal`). A new enrollment of the same student, teacher, package and weekly time,
// `confirmed` at its opening with no order, which holds the weekly time; its programme `offered` at
// once with `assessment_kind = 'none'` (no assessment, no session 1), the ended programme's count and
// length at the package's price for that length now (`packages/money`'s `programmeOfferAmounts`), its
// three texts copied, no month count (rule 92), the rates in force (FR-746), and `pay_by_at` = the
// opening + `renewal_pay_days` (5) whole days by `packages/time` (the amendment: from when it opens).
// Its sessions are generated only once `programme.pay` is paid in full (the confirm step, as the rest
// in full); unpaid at `pay_by_at`, today's sweep lapses it (`offer_lapsed`), the time freed, nothing
// owed. It writes no order: R-HONEST-1's gate names it among the no-order confirm paths.
//
// AT THE END (`atEnd`). The close hook's `completed` close of a recitation programme whose renewal
// switch is on (B-FA lane r2, 2026-12-01: the switch is each enrollment's, `programmes.renewal_enabled`,
// the owner's «لا انا عايز زر التجديد يكون لكل اشتراك») opens its renewal on the completion's
// transaction (the completion holds the ended enrollment). The renewal's programme copies the switch.
// One info line of ids (`renewal_opened`).
//
// THE LATE TURN-ON (`lateOpenOf`, `openLate`; `programme.setRenewal` turned on for an enrollment
// that ended with it off, and `programme.get`'s `renewalLateOpen` beforehand, the owner's «موافق»
// of 2026-12-01). One rule for both (`renewal-late-open.rules.ts`): a recitation enrollment
// `completed`, its switch off, not renewed or booked again since its end; within
// `renewal_late_open_days` of its end and with its weekly time free (no other enrollment awaiting
// payment or confirmed, no live hold) `can_open`; else `late_open_passed` or `time_taken`. The
// procedure decides it again under its locks (kernel.md's `programme.setRenewal` row) and opens the
// renewal (`openLate`); nothing of a refused outcome is stored.
//
// THE GUARD (addition 2). An open renewal (confirmed, `offered`, `none`, recitation, `pay_by_at` not
// passed) holds its weekly slot against a move or a deactivation (`renewal_open`, `openOnSlot`) and
// the switch of the enrollment it renews against a turn-off (`renewal_lock`, `lockedUntil`).
import {
  type SessionLengthMinutes,
  sessionLengthMinutes,
  teacherSharePercent,
} from '@ijazah/contracts';
import { programmeOfferAmounts } from '@ijazah/money';
import { addDays, type DayOfWeek, firstOccurrenceAfter } from '@ijazah/time';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Logger } from '../../platform/logging/logger.js';
import { assessmentTeacherSharePercent, positiveWhole } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { priceForLength, readSlot, teacherPackageOf } from '../catalog/index.js';
import { offerSessionCountOf, type ProgrammeRates } from './programmes.repository.js';
import { type RenewalLateOpen, renewalLateOpenOf } from './renewal-late-open.rules.js';
import {
  completedAtOf,
  insertRenewal,
  type OpenRenewal,
  openRenewalOf,
  openRenewalOnSlot,
  type RenewalSource,
  renewalSourceOf,
  renewedAfter,
  slotTakenExcept,
} from './renewals.repository.js';

/** §3.14 (2026-12-01): a renewal's days to pay from its opening (5), and the late open's days (7). */
export const RENEWAL_PAY_DAYS_SETTING = 'renewal_pay_days';
export const RENEWAL_LATE_OPEN_DAYS_SETTING = 'renewal_late_open_days';
const TEACHER_SHARE_SETTING = 'teacher_share_percent';
const ASSESSMENT_TEACHER_SHARE_SETTING = 'assessment_teacher_share_percent';

/** `programme.get`'s teacher fields of a recitation enrollment (B-FA lane r2). */
export interface RenewalSwitchView {
  readonly renewalEnabled: boolean;
  /** While its renewal is open: the window's end (`renewal_lock`). */
  readonly lockedUntil: Date | null;
  /** Ended with the switch off and not renewed since: the late turn-on's outcome now. */
  readonly lateOpen: RenewalLateOpen | null;
}

export interface Renewals {
  /** The close hook's `completed` close: the renewal opened when the enrollment's switch is on. */
  atEnd(tx: Transaction, endedEnrollmentId: string): Promise<void>;
  /** The late turn-on's outcome for `source` at `at` (this file's head), or null for none. */
  lateOpenOf(tx: Transaction, source: RenewalSource, at: Date): Promise<RenewalLateOpen | null>;
  /** The late renewal of `source` opened at `at`, its enrollment id; the caller decided `can_open`. */
  openLate(tx: Transaction, source: RenewalSource, at: Date): Promise<string>;
  /** The window's end of `source`'s open renewal at `at`, or null (`renewal_lock`). */
  lockedUntil(tx: Transaction, source: RenewalSource, at: Date): Promise<Date | null>;
  /** `programme.get`'s teacher fields, read with no lock; null for no recitation programme. */
  switchOf(tx: Transaction, enrollmentId: string): Promise<RenewalSwitchView | null>;
  /** The open renewal holding the slot now, or null (addition 2, `renewal_open`). */
  openOnSlot(tx: Transaction, slotId: string): Promise<OpenRenewal | null>;
}

export interface RenewalDependencies {
  readonly settings: SettingsReader;
  readonly log?: Pick<Logger, 'info'>;
}

const SILENT: Pick<Logger, 'info'> = { info: () => undefined };

/** The renewals over booking's rows and catalog's package and slot (this file's head). */
export function createRenewals({ settings, log = SILENT }: RenewalDependencies): Renewals {
  const ratesInForce = async (): Promise<ProgrammeRates> => {
    const [share, assessment] = await Promise.all([
      settings.read(TEACHER_SHARE_SETTING, teacherSharePercent),
      settings.read(ASSESSMENT_TEACHER_SHARE_SETTING, assessmentTeacherSharePercent),
    ]);
    return {
      teacherSharePercent: share,
      assessmentTeacherPercent: assessment,
      halfReleasePercent: null,
    };
  };

  /** Writes the renewal of `source` opened at `at`; its enrollment id, or null when none is due. */
  const openRenewal = async (
    tx: Transaction,
    source: RenewalSource,
    at: Date,
    whenSwitchOn: boolean,
  ): Promise<string | null> => {
    if (source.track !== 'recitation') return null;
    if (whenSwitchOn && !source.renewalEnabled) return null;
    const pkg = await teacherPackageOf(tx, source.teacherUserId, source.packageId);
    if (pkg === null || !pkg.isProgramme || pkg.track !== 'recitation') return null;
    const slot = await readSlot(tx, source.slotId);
    // `enrollments.slot_id` is a foreign key to the slot (ERD `enrollments`).
    if (slot === null) throw new Error('renewal: an ended enrollment without its slot');
    const length: SessionLengthMinutes = sessionLengthMinutes.parse(source.durationMinutes);
    const sessionCount = offerSessionCountOf(source.snapshotSessionCount, source.assessmentKind);
    const amounts = programmeOfferAmounts(priceForLength(pkg.prices, length), sessionCount);
    const [payDays, rates] = await Promise.all([
      settings.read(RENEWAL_PAY_DAYS_SETTING, positiveWhole),
      ratesInForce(),
    ]);
    const payByAt = new Date(addDays(at, payDays));
    const first = firstOccurrenceAfter(
      // `availability_slots.day_of_week` is 0 to 6 by its check (ERD §15 rule 37).
      { ...slot, dayOfWeek: slot.dayOfWeek as DayOfWeek },
      payByAt,
      0,
    );
    const enrollmentId = await insertRenewal(tx, {
      source,
      sessionCount,
      total_piasters: amounts.total_piasters,
      openedAt: at,
      payByAt,
      quotedFirstSessionLocalDate: first.requestedLocalDate,
      rates,
      renewalEnabled: source.renewalEnabled,
    });
    return enrollmentId;
  };

  /** The late turn-on's one rule over `source`'s rows at `at` (this file's head). */
  const lateOpenOf = async (
    tx: Transaction,
    source: RenewalSource,
    at: Date,
  ): Promise<RenewalLateOpen | null> => {
    if (source.track !== 'recitation' || source.status !== 'completed' || source.renewalEnabled) {
      return null;
    }
    const endedAt = await completedAtOf(tx, source.enrollmentId);
    if (endedAt === null) return null;
    if (await renewedAfter(tx, source, source.packageId, endedAt)) return null;
    return renewalLateOpenOf({
      endedAt,
      at,
      lateDays: await settings.read(RENEWAL_LATE_OPEN_DAYS_SETTING, positiveWhole),
      timeTaken: () => slotTakenExcept(tx, source.slotId, source.enrollmentId, at),
    });
  };

  return {
    atEnd: async (tx, endedEnrollmentId) => {
      const source = await renewalSourceOf(tx, endedEnrollmentId);
      if (source === null) return;
      const at = await clockTimestamp(tx);
      const enrollmentId = await openRenewal(tx, source, at, true);
      if (enrollmentId === null) return;
      log.info(
        { endedEnrollmentId, enrollmentId, packageId: source.packageId, reason: 'renewal_opened' },
        'A recitation renewal was opened at the package’s end',
      );
    },

    lateOpenOf,

    openLate: async (tx, source, at) => {
      const enrollmentId = await openRenewal(tx, { ...source, renewalEnabled: true }, at, false);
      // A recitation programme's package stays a programme one (R-503: never edited back).
      if (enrollmentId === null)
        throw new Error('renewal: a late renewal with no programme package');
      return enrollmentId;
    },

    lockedUntil: async (tx, source, at) => (await openRenewalOf(tx, source, at))?.payByAt ?? null,

    switchOf: async (tx, enrollmentId) => {
      const source = await renewalSourceOf(tx, enrollmentId);
      if (source === null || source.track !== 'recitation') return null;
      const at = await clockTimestamp(tx);
      const [lockedUntil, lateOpen] = await Promise.all([
        openRenewalOf(tx, source, at),
        lateOpenOf(tx, source, at),
      ]);
      return {
        renewalEnabled: source.renewalEnabled,
        lockedUntil: lockedUntil?.payByAt ?? null,
        lateOpen,
      };
    },

    openOnSlot: async (tx, slotId) => openRenewalOnSlot(tx, slotId, await clockTimestamp(tx)),
  };
}
