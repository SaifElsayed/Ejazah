// 003:T137 (FR-416, new; the notes items 17, 18): «معلمون متاحون هذا الأسبوع» on the student's
// first-time home. The candidates are the teachers with an active package (catalog's offerings,
// through its entry, R-API-6); each one's nearest free time is booking's own read for the discovery
// card (`nearestFreeSlots`, FR-335's rule), which admits only the teachers the predicate allows for
// booking with the requester's gender (R-201, R-GENDER-5). Those free before `AVAILABLE_WITHIN_WEEKS`
// from now are kept, nearest first, ties by id, and `AVAILABLE_TEACHERS_SHOWN` are named through the
// predicate for discovery; one it no longer admits is left out, never replaced. None: an empty list,
// and the phone hides the section. Read-only, one transaction, no lock (T005's rule 1).
//
// SCALE: the read weighs every teacher with an active package, as one discovery page weighs its
// teachers; the nearest-slot read is three statements whatever their number (the predicate, the
// slots, their occupancy). A wider catalogue would bound it by a page of candidates.
import { AVAILABLE_TEACHERS_SHOWN, type DiscoveryAvailableOutput } from '@ijazah/contracts';
import { addWeeks } from '@ijazah/time';

import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import { transactionsOver } from '../../platform/db/transaction.repository.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { discoveryStore, programmeAvailabilityOf } from '../catalog/index.js';
import { visibleTeachers } from '../identity/index.js';
import { windowDaysOf } from '../sessions/index.js';
import {
  type DiscoveryClock,
  FIRST_SESSION_LEAD_SETTING,
  firstSessionLeadHours,
  nearestFreeSlots,
  programmeFloorOf,
} from './nearest-slot.service.js';
import { SLOT_RELEASE_BUFFER_SETTING, slotReleaseBufferWeeks } from './slot-occupancy.service.js';

/**
 * The weeks «هذا الأسبوع» covers from now, one week of seven days (a code constant, R12 (a)); the
 * unit lives in `@ijazah/time` (the magic-number gate, FR-034).
 */
export const AVAILABLE_WITHIN_WEEKS = 1;

/** What the read asks of its owners: catalog's offerings, booking's nearest slots, the predicate. */
export interface AvailableTeacherReads {
  readonly offerings: typeof discoveryStore.offerings;
  readonly nearest: typeof nearestFreeSlots;
  readonly visible: typeof visibleTeachers;
}

export const availableTeacherReads: AvailableTeacherReads = {
  offerings: (tx, subjectId) => discoveryStore.offerings(tx, subjectId),
  nearest: nearestFreeSlots,
  visible: visibleTeachers,
};

/** The teachers free this week, nearest first, on the caller's transaction (this file's head). */
export async function availableTeachersOf(
  tx: Transaction,
  requester: RequesterGender,
  clock: DiscoveryClock,
  programmeMinMinutes: number | undefined,
  reads: AvailableTeacherReads = availableTeacherReads,
): Promise<DiscoveryAvailableOutput> {
  const offerings = await reads.offerings(tx);
  const candidates = [...new Set(offerings.map(({ teacherUserId }) => teacherUserId))];
  if (candidates.length === 0) return { teachers: [] };
  const nearest = await reads.nearest(tx, requester, candidates, clock, programmeMinMinutes);
  const weekEnds = Date.parse(addWeeks(clock.now, AVAILABLE_WITHIN_WEEKS));
  const chosen = [...nearest]
    .filter(([, slot]) => Date.parse(slot.startsAt) < weekEnds)
    .sort(
      ([a, one], [b, other]) =>
        Date.parse(one.startsAt) - Date.parse(other.startsAt) || a.localeCompare(b),
    )
    .slice(0, AVAILABLE_TEACHERS_SHOWN);
  if (chosen.length === 0) return { teachers: [] };
  const named = await reads.visible(tx, requester, {
    purpose: 'discover',
    teacherIds: chosen.map(([id]) => id),
  });
  const names = new Map(named.map(({ id, displayName }) => [id, displayName]));
  return {
    teachers: chosen.flatMap(([teacherId, slot]) => {
      const displayName = names.get(teacherId);
      return displayName === undefined
        ? []
        : [
            {
              teacherId,
              displayName,
              nearestSlot: { startsAt: slot.startsAt, timezone: slot.timezone },
            },
          ];
    }),
  };
}

/** «معلمون متاحون هذا الأسبوع» as the discovery service asks it. */
export interface AvailableTeachers {
  of(requester: RequesterGender): Promise<DiscoveryAvailableOutput>;
}

/**
 * Over the process's client, as `createNearestSlots`: the lead and the programme's floor read first,
 * the buffer and the windows only when a confirmed enrollment or a closing's hold needs them.
 */
export function createAvailableTeachers({
  database,
  settings,
  now = () => new Date(),
  reads = availableTeacherReads,
}: {
  readonly database: Database;
  readonly settings: SettingsReader;
  readonly now?: () => Date;
  /** The owners' reads; a spec may stand one in. */
  readonly reads?: AvailableTeacherReads;
}): AvailableTeachers {
  const transactions = transactionsOver(database);
  return {
    of: async (requester) => {
      const leadHours = await settings.read(FIRST_SESSION_LEAD_SETTING, firstSessionLeadHours);
      const clock: DiscoveryClock = {
        now: now(),
        leadHours,
        bufferWeeks: () => settings.read(SLOT_RELEASE_BUFFER_SETTING, slotReleaseBufferWeeks),
        windowDays: windowDaysOf(settings),
      };
      const floor = programmeFloorOf(await programmeAvailabilityOf(settings));
      return transactions.run((tx) => availableTeachersOf(tx, requester, clock, floor, reads));
    },
  };
}
