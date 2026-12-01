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
// AT THE END (`atEnd`). The close hook's `completed` close of a recitation programme whose package's
// renewal switch is on opens its renewal on the completion's transaction (the completion holds the
// ended enrollment). One info line of ids (`renewal_opened`).
//
// THE LATE OPEN (`lateOpen`, `teacher.packages.setRenewal` turned on; the caller holds the teacher's
// account). The package's recitation programmes ended (`completed`) and not renewed or booked again
// since (a package's own few; no other bound is stored or invented): within `renewal_late_open_days` of
// their end, each opens its renewal while its weekly time is free (no other enrollment awaiting payment
// or confirmed, no live hold), else `time_taken`; past them, `late_open_passed`. Locks, kernel.md's
// row: the students' `users` (one call, id order, after the teacher's), then per programme
// `availability_slots`, `slot_holds` (the live holds on it), `programmes`, `enrollments`, everything
// decided read again under them at the database's clock. Nothing of the outcome is stored; one info
// line per programme (`renewal_opened`, `late_open_passed`, `time_taken`).
//
// THE GUARD (addition 2). An open renewal (confirmed, `offered`, `none`, recitation, `pay_by_at` not
// passed) holds its weekly slot against a move or a deactivation (`renewal_open`) and its package's
// switch against a turn-off (`renewal_lock`); `openOnSlot` and `lockedUntil` answer them.
import {
  type SessionLengthMinutes,
  sessionLengthMinutes,
  teacherSharePercent,
} from '@ijazah/contracts';
import { programmeOfferAmounts } from '@ijazah/money';
import { addDays, type DayOfWeek, firstOccurrenceAfter } from '@ijazah/time';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockRows } from '../../platform/db/row-lock.js';
import type { Logger } from '../../platform/logging/logger.js';
import { assessmentTeacherSharePercent, positiveWhole } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { priceForLength, readSlot, teacherPackageOf } from '../catalog/index.js';
import { displayNamesOf } from '../identity/index.js';
import { offerSessionCountOf, type ProgrammeRates } from './programmes.repository.js';
import {
  activeHoldIdsOnSlot,
  endedProgrammesOf,
  insertRenewal,
  type OpenRenewal,
  openRenewalOnSlot,
  openRenewalsOfPackage,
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

/** The late open's answer (contracts' `packagesSetRenewalOutput.lateOpen`). */
export interface LateOpen {
  /** B-FA lane x (Q-p8): each names the teacher's own student (absent for an account with none). */
  readonly opened: {
    readonly endedEnrollmentId: string;
    readonly enrollmentId: string;
    readonly studentName?: string;
  }[];
  readonly notOpened: {
    readonly endedEnrollmentId: string;
    readonly cause: 'late_open_passed' | 'time_taken';
    readonly studentName?: string;
  }[];
}

export interface Renewals {
  /** The close hook's `completed` close: the renewal opened when the package's switch is on. */
  atEnd(tx: Transaction, endedEnrollmentId: string): Promise<void>;
  /** `setRenewal` turned on, the caller holding the teacher's account (this file's head). */
  lateOpen(
    tx: Transaction,
    teacherUserId: string,
    packageId: string,
    log: { info(fields: Readonly<Record<string, unknown>>, message: string): void },
  ): Promise<LateOpen>;
  /** The open renewal holding the slot now, or null (addition 2, `renewal_open`). */
  openOnSlot(tx: Transaction, slotId: string): Promise<OpenRenewal | null>;
  /** Of `packageIds`, the latest window's end of each one's open renewals (`renewal_lock`). */
  lockedUntil(tx: Transaction, packageIds: readonly string[]): Promise<ReadonlyMap<string, Date>>;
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
    const pkg = await teacherPackageOf(tx, source.teacherUserId, source.packageId);
    if (pkg === null || !pkg.isProgramme || pkg.track !== 'recitation') return null;
    if (whenSwitchOn && !pkg.renewalEnabled) return null;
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
    });
    return enrollmentId;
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

    lateOpen: async (tx, teacherUserId, packageId, requestLog) => {
      const lateDays = await settings.read(RENEWAL_LATE_OPEN_DAYS_SETTING, positiveWhole);
      const ended = await endedProgrammesOf(tx, packageId);
      const due = [];
      for (const one of ended) {
        if (!(await renewedAfter(tx, one, packageId, one.endedAt))) due.push(one);
      }
      const outcome: LateOpen = { opened: [], notOpened: [] };
      if (due.length === 0) return outcome;
      await lockRows(
        tx,
        'users',
        [...new Set(due.map(({ studentUserId }) => studentUserId))].sort(),
      );
      for (const one of due) {
        const ids = { teacherUserId, packageId, endedEnrollmentId: one.enrollmentId };
        const source = await renewalSourceOf(tx, one.enrollmentId);
        if (source === null) continue;
        const at = await clockTimestamp(tx);
        if (at.getTime() > new Date(addDays(one.endedAt, lateDays)).getTime()) {
          outcome.notOpened.push({
            endedEnrollmentId: one.enrollmentId,
            cause: 'late_open_passed',
          });
          requestLog.info({ ...ids, reason: 'late_open_passed' }, 'A late renewal was not opened');
          continue;
        }
        await lockRows(tx, 'availability_slots', [source.slotId]);
        const holds = await activeHoldIdsOnSlot(tx, source.slotId, at);
        if (holds.length > 0) await lockRows(tx, 'slot_holds', holds);
        await lockRows(tx, 'programmes', [one.enrollmentId]);
        await lockRows(tx, 'enrollments', [one.enrollmentId]);
        const under = await clockTimestamp(tx);
        if (await slotTakenExcept(tx, source.slotId, one.enrollmentId, under)) {
          outcome.notOpened.push({ endedEnrollmentId: one.enrollmentId, cause: 'time_taken' });
          requestLog.info({ ...ids, reason: 'time_taken' }, 'A late renewal was not opened');
          continue;
        }
        const enrollmentId = await openRenewal(tx, source, under, false);
        if (enrollmentId === null) continue;
        outcome.opened.push({ endedEnrollmentId: one.enrollmentId, enrollmentId });
        requestLog.info(
          { ...ids, enrollmentId, reason: 'renewal_opened' },
          'A late renewal was opened',
        );
      }
      // B-FA lane x (T030; Q-p8): the teacher's own students by name, one read for the package's few.
      const studentOf = new Map(due.map((one) => [one.enrollmentId, one.studentUserId]));
      const names = await displayNamesOf(tx, [...new Set(studentOf.values())]);
      const named = <T extends { readonly endedEnrollmentId: string }>(entry: T) => {
        const studentName = names.get(studentOf.get(entry.endedEnrollmentId) ?? '');
        return studentName === undefined ? entry : { ...entry, studentName };
      };
      return { opened: outcome.opened.map(named), notOpened: outcome.notOpened.map(named) };
    },

    openOnSlot: async (tx, slotId) => openRenewalOnSlot(tx, slotId, await clockTimestamp(tx)),

    lockedUntil: async (tx, packageIds) => {
      if (packageIds.length === 0) return new Map();
      const at = await clockTimestamp(tx);
      const locks = new Map<string, Date>();
      for (const packageId of packageIds) {
        for (const open of await openRenewalsOfPackage(tx, packageId, at)) {
          const held = locks.get(packageId);
          if (held === undefined || open.payByAt > held) locks.set(packageId, open.payByAt);
        }
      }
      return locks;
    },
  };
}
