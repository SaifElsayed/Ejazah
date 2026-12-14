// 003:T137 RED STUB (FR-416): «معلمون متاحون هذا الأسبوع».
import type { DiscoveryAvailableOutput } from '@ijazah/contracts';

import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { discoveryStore } from '../catalog/index.js';
import { visibleTeachers } from '../identity/index.js';
import { type DiscoveryClock, nearestFreeSlots } from './nearest-slot.service.js';

/** The days «هذا الأسبوع» covers from now (a code constant, R12 (a)). */
export const AVAILABLE_WITHIN_DAYS = 7;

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

/** 003:T137 RED STUB. */
export async function availableTeachersOf(
  _tx: Transaction,
  _requester: RequesterGender,
  _clock: DiscoveryClock,
  _programmeMinMinutes: number | undefined,
  _reads: AvailableTeacherReads = availableTeacherReads,
): Promise<DiscoveryAvailableOutput> {
  return { teachers: [] } as never;
}

/** «معلمون متاحون هذا الأسبوع» as the discovery service asks it. */
export interface AvailableTeachers {
  of(requester: RequesterGender): Promise<DiscoveryAvailableOutput>;
}

/** 003:T137 RED STUB. */
export function createAvailableTeachers(_deps: {
  readonly database: Database;
  readonly settings: SettingsReader;
  readonly now?: () => Date;
  readonly reads?: AvailableTeacherReads;
}): AvailableTeachers {
  return { of: async () => ({ teachers: [] }) as never };
}
