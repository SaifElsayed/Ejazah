// T018: the teacher's packages held in memory, for the service's spec. The store keeps what the
// queries keep (a package is read and changed only beside its teacher's id), the port answers from
// enrollments planted per package, and every lock and question is logged in the order it came, so
// the spec can assert lock-then-read; the real queries are `tests/db-integrity/packages.spec.ts`'s.
import { randomUUID } from 'node:crypto';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { PackageTrack } from '@ijazah/contracts';

import type { CatalogUse, PackageEnrollmentCounts } from './catalog-use.port.js';
import type { SlotBooking } from './slots.service.js';
import type {
  NewPackageRow,
  PackageChange,
  PackageIjazahRow,
  PeerPackageRow,
  PeerPackagesQuery,
  TeacherPackageRow,
} from './packages.repository.js';
import { usdPriceForLength } from './packages.repository.js';
import { LAUNCH_SUBJECT_ID, type PackagesStore } from './packages.service.js';

export const TEACHER = '0199d0a0-0000-7000-8000-0000000000d1';
export const OTHER_TEACHER = '0199d0a0-0000-7000-8000-0000000000d2';
/** 003:T135: the launch subject, which every new package is written on (DEC-131: all Quran). */
export const SUBJECT = {
  id: LAUNCH_SUBJECT_ID,
  nameAr: 'القرآن الكريم',
  nameEn: "Qur'an",
};
export const OTHER_SUBJECT = {
  id: '0199d0a0-0000-7000-8000-000000000062',
  nameAr: 'التجويد',
  nameEn: 'Tajweed',
};

function fail(reason: string): never {
  throw new Error(`packages fixture: ${reason}`);
}

/**
 * 003:T135: the approved ijazah `TEACHER` holds in every memory store, which an ijazah-track package
 * names (`withIjazah`); its riwaya is not listed.
 */
export const TEACHER_IJAZAH: PackageIjazahRow = {
  credentialId: '0199d0a0-0000-7000-8000-0000000000c0',
  riwaya: null,
};

/** 003:T135: a create's `credentialId`, `TEACHER_IJAZAH`'s on the ijazah track, none on recitation. */
export function withIjazah(track: PackageTrack): { readonly credentialId?: string } {
  return track === 'ijazah_track' ? { credentialId: TEACHER_IJAZAH.credentialId } : {};
}

/** Stands in for the call's transaction, which the memory store never reads. */
export const TX = {} as Transaction;

/** Every row held with its teacher. */
type Held = TeacherPackageRow & { readonly teacherUserId: string };

/**
 * A package as planted: either shape, without its id (006:T004); 003:T135: naming no ijazah unless
 * one is given.
 */
export type PlantedPackage = TeacherPackageRow extends infer Row
  ? Row extends TeacherPackageRow
    ? Omit<Row, 'id' | 'ijazah'> & { readonly ijazah?: PackageIjazahRow | null }
    : never
  : never;

export class MemoryPackages implements PackagesStore, CatalogUse {
  /** Every lock and question, in order: `lockAccount:<id>`, `holdsSubject`, `packageOf`, … */
  readonly log: string[] = [];
  readonly #rows = new Map<string, Held>();
  readonly #subjects = new Set<string>();
  readonly #enrollments = new Map<string, PackageEnrollmentCounts>();
  readonly #published = new Set<string>();
  /** 003:T135: each teacher's approved ijazahs, by credential id, with their riwaya. */
  readonly #ijazahs = new Map<string, { teacherUserId: string; ijazah: PackageIjazahRow }>([
    [TEACHER_IJAZAH.credentialId, { teacherUserId: TEACHER, ijazah: TEACHER_IJAZAH }],
  ]);

  /** 003:T135: an approved ijazah of the teacher, with its riwaya from the list or none. */
  approveIjazah(teacherUserId: string, ijazah: PackageIjazahRow): void {
    this.#ijazahs.set(ijazah.credentialId, { teacherUserId, ijazah });
  }

  /** Makes the predicate show the teacher to a student of `gender`. */
  publish(teacherUserId: string, gender: 'male' | 'female'): void {
    this.#published.add(`${teacherUserId}:${gender}`);
  }

  /** Makes `subject` one of the teacher's `teacher_subjects`. */
  grant(teacherUserId: string, subject: { readonly id: string }): void {
    this.#subjects.add(`${teacherUserId}:${subject.id}`);
  }

  /** A package of the teacher, as written; its id. */
  plant(teacherUserId: string, row: PlantedPackage): string {
    const id = randomUUID();
    this.#rows.set(id, { ...row, ijazah: row.ijazah ?? null, id, teacherUserId } as Held);
    return id;
  }

  /** Enrollments on the package: `total` of any status, `active` of them confirmed. */
  enrol(packageId: string, counts: PackageEnrollmentCounts): void {
    this.#enrollments.set(packageId, counts);
  }

  /** The row as held, its teacher included; throws for an id never planted. */
  held(packageId: string): Held {
    const row = this.#rows.get(packageId);
    if (row === undefined) throw new Error(`no package ${packageId}`);
    return row;
  }

  /** Every row held. */
  all(): readonly Held[] {
    return [...this.#rows.values()];
  }

  async lockAccount(_tx: Transaction, userId: string): Promise<void> {
    this.log.push(`lockAccount:${userId}`);
  }

  async lockApplication(_tx: Transaction, userId: string): Promise<void> {
    this.log.push(`lockApplication:${userId}`);
  }

  /**
   * 006:T004 (Q-D1 (a)): the programme switch's advisory key; 006:T028 (FR-752): the recitation
   * track's logged with its track.
   */
  async lockProgrammeSwitch(_tx: Transaction, track?: PackageTrack): Promise<void> {
    this.log.push(
      track === 'recitation' ? 'lockProgrammeSwitch:recitation' : 'lockProgrammeSwitch',
    );
  }

  async isPublished(
    _tx: Transaction,
    requester: RequesterGender,
    teacherUserId: string,
  ): Promise<boolean> {
    this.log.push(`isPublished:${requester}`);
    return this.#published.has(`${teacherUserId}:${requester}`);
  }

  async holdsSubject(_tx: Transaction, teacherUserId: string, subjectId: string): Promise<boolean> {
    this.log.push('holdsSubject');
    return this.#subjects.has(`${teacherUserId}:${subjectId}`);
  }

  async packagesOf(_tx: Transaction, teacherUserId: string): Promise<TeacherPackageRow[]> {
    this.log.push('packagesOf');
    return this.all()
      .filter((row) => row.teacherUserId === teacherUserId)
      .map(({ teacherUserId: _teacher, ...row }) => row);
  }

  async packageOf(
    _tx: Transaction,
    teacherUserId: string,
    packageId: string,
  ): Promise<TeacherPackageRow | null> {
    this.log.push('packageOf');
    const row = this.#rows.get(packageId);
    if (row === undefined || row.teacherUserId !== teacherUserId) return null;
    const { teacherUserId: _teacher, ...rest } = row;
    return rest;
  }

  async insert(_tx: Transaction, row: NewPackageRow): Promise<TeacherPackageRow | null> {
    this.log.push('insert');
    const subject = [SUBJECT, OTHER_SUBJECT].find(({ id }) => id === row.subjectId);
    if (subject === undefined) throw new Error(`no subject ${row.subjectId}`);
    const { subjectId: _subject, teacherUserId, credentialId, ...rest } = row;
    // 003:T135: as the query, nothing written unless the ijazah is the teacher's approved one.
    let ijazah: PackageIjazahRow | null = null;
    if (credentialId !== null) {
      const held = this.#ijazahs.get(credentialId);
      if (held === undefined || held.teacherUserId !== teacherUserId) return null;
      ijazah = held.ijazah;
    }
    // 006:T004: either shape, as written.
    const id = this.plant(teacherUserId, {
      ...rest,
      ...(rest.isProgramme ? { oldPrices: null } : {}),
      subject,
      ijazah,
    } as PlantedPackage);
    const { teacherUserId: _teacher, ...written } = this.held(id);
    return written;
  }

  async change(
    _tx: Transaction,
    teacherUserId: string,
    packageId: string,
    change: PackageChange,
  ): Promise<boolean> {
    this.log.push('change');
    const row = this.#rows.get(packageId);
    if (row === undefined || row.teacherUserId !== teacherUserId) return false;
    // 006:T004: `isProgramme` turns the package into a programme one, the old three dropped.
    // 006:T058: the dollar prices, which drop the EGP ones of before.
    const { isProgramme, usdPrices, ...fields } = change;
    if (isProgramme === true || row.isProgramme) {
      const { id, subject, isActive, teacherUserId: teacher } = row;
      const ijazah = row.ijazah ?? null;
      const kept = row.isProgramme
        ? () => ({ usdPrices: row.usdPrices, oldPrices: row.oldPrices })
        : () => fail('a programme package with no prices');
      this.#rows.set(packageId, {
        id,
        subject,
        teacherUserId: teacher,
        // 006:T028 (FR-752): the track the edit leaves, either one.
        track: fields.track ?? row.track,
        isProgramme: true,
        ...(usdPrices === undefined ? kept() : { usdPrices, oldPrices: null }),
        isActive: fields.isActive ?? isActive,
        // 003:T135: an edit never changes the ijazah a package names.
        ijazah,
      });
      return true;
    }
    this.#rows.set(packageId, { ...row, ...fields } as Held);
    return true;
  }

  /** 003:T113: the other teachers' active packages on the track and length, as the query reads them. */
  async peerPackages(_tx: Transaction, query: PeerPackagesQuery): Promise<PeerPackageRow[]> {
    this.log.push('peerPackages');
    return this.all()
      .filter(
        (row) =>
          row.isActive &&
          row.track === query.track &&
          row.isProgramme &&
          row.teacherUserId !== query.viewer,
      )
      .map((row): PeerPackageRow => {
        // 006:T058: an active programme package is in dollars (rule 121), and alone counted.
        if (!row.isProgramme || row.usdPrices === null) return fail('an active package in EGP');
        return {
          teacherUserId: row.teacherUserId,
          sessionPrice_usd_cents: usdPriceForLength(row.usdPrices, query.sessionDurationMinutes),
        };
      });
  }

  /** 003:T113: those of `teacherIds` the predicate shows a student of `requester`'s gender. */
  async visibleTeacherIds(
    _tx: Transaction,
    requester: RequesterGender,
    teacherIds: readonly string[],
  ): Promise<string[]> {
    this.log.push(`visibleTeacherIds:${requester}`);
    return teacherIds.filter((id) => this.#published.has(`${id}:${requester}`));
  }

  async openRenewalOnSlot(): Promise<null> {
    return null;
  }

  // B-MW lane h, Q-h1 (rule d): no time request proposes a slot in the packages specs.
  async requestHoldsOf(): Promise<ReadonlyMap<string, { readonly until: Date | null }>> {
    return new Map();
  }

  // 002:T245 (rule d): no slot is listed in the packages specs.
  async bookingsOf(): Promise<ReadonlyMap<string, SlotBooking>> {
    return new Map();
  }

  // 006:T048 (rule d): no weekly time in the packages specs, so none stretched.
  async stretchHeld(): Promise<boolean> {
    throw new Error('no slot in the packages spec');
  }

  async slotInUse(): Promise<boolean> {
    throw new Error('no slot in the packages spec');
  }

  async packageHasEnrollment(_tx: Transaction, packageId: string): Promise<boolean> {
    this.log.push('packageHasEnrollment');
    return (this.#enrollments.get(packageId)?.total ?? 0) > 0;
  }

  async packageEnrollmentCounts(
    _tx: Transaction,
    packageIds: readonly string[],
  ): Promise<ReadonlyMap<string, PackageEnrollmentCounts>> {
    this.log.push('packageEnrollmentCounts');
    const counts = new Map<string, PackageEnrollmentCounts>();
    for (const id of packageIds) {
      const held = this.#enrollments.get(id);
      if (held !== undefined) counts.set(id, held);
    }
    return counts;
  }
}
